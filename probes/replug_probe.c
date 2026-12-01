/*
 * replug_probe: day-1 QNX 8.0 probe for the Replug deadline design.
 * See docs/day1-probes.md for what each step proves and what a FAIL changes.
 *
 * Steps 1-7 run as threads in one process. Step 8 runs after every thread is
 * joined and forks two short-lived children (fork is only safe from a
 * single-threaded process). Prints one PASS / FAIL / WARN line per step, plus
 * INFO lines that count toward nothing, and keeps going after a FAIL.
 * Exit code is the number of FAILs (0 = all good).
 *
 *   1  slog2 register (WARN, not FAIL, on ENOENT)
 *   2  MsgSend round trip x1000: p50 / p99
 *   3  TimerTimeout on MsgSend, normal server: ETIMEDOUT at 3.0 s
 *   4  TimerTimeout when the server sets _NTO_CHF_UNBLOCK and ignores the
 *      unblock pulse: the client stays blocked past the timeout
 *   5  evccd-style deadline: timer_create + SIGEV_PULSE at 3.0 s, late plan
 *      gets MsgError(ETIME) and "AI late, using table"; fast plan accepted
 *   6  thread priorities 40 (evccd) and 10 (planner)
 *   7  name_attach / name_open lookup
 *   8  planner killed while REPLY-blocked on an _NTO_CHF_UNBLOCK channel:
 *      (a) INFO: ignoring the unblock pulse keeps the dead child unreaped;
 *      (b) answering it with MsgError(EINTR) lets the child be reaped in 1 s
 *
 * Build (Windows host, QNX SDP 8.0 env sourced): make qnx
 * This file uses QNX-only headers and is not part of the Mac C gate.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <sys/dispatch.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>
#include <sys/slog2.h>
#include <sys/wait.h>

#define MS 1000000ULL
#define SEC 1000000000ULL

/* The retry deadline evccd arms: inside the 4 s minimum B1 dwell, 1 s to apply the plan. */
#define DEADLINE_NS (3000 * MS)
/* Allowed deadline error. 50 ms is 5% of the 1 s margin left in the dwell. */
#define TOLERANCE_NS (50 * MS)
#define RTT_N 1000
/* p99 bound: a few ms would still fit the 1 s margin; 1 ms flags a badly behaved VM early. */
#define RTT_P99_MAX_NS (1 * MS)
#define PRIO_EVCCD 40
#define PRIO_PLANNER 10

enum {
    MSG_PING = 0x4001, /* above _IO_MAX so it never collides with resmgr messages */
    MSG_QUIT,
    MSG_HOLD,
    MSG_GET_JOB,
    MSG_SET_PLAN,
};
#define PULSE_DEADLINE (_PULSE_CODE_MINAVAIL + 1)

struct probe_msg {
    uint16_t type;
    uint16_t pad;
    uint32_t epoch;
};

union rx {
    uint16_t type;
    struct _pulse pulse;
    struct probe_msg m;
};

static int g_pass, g_fail, g_warn;
static slog2_buffer_t g_log;
static int g_log_ok;

static uint64_t now_ns(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * SEC + (uint64_t)ts.tv_nsec;
}

static double ms_of(uint64_t ns) { return (double)ns / 1e6; }

static void sleep_ns(uint64_t ns)
{
    struct timespec ts = {.tv_sec = (time_t)(ns / SEC), .tv_nsec = (long)(ns % SEC)};
    while (nanosleep(&ts, &ts) == -1 && errno == EINTR) {
    }
}

static void result(const char *kind, int step, const char *fmt, ...) __attribute__((format(printf, 3, 4)));
static void result(const char *kind, int step, const char *fmt, ...)
{
    char line[256];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(line, sizeof line, fmt, ap);
    va_end(ap);
    printf("%s step %d: %s\n", kind, step, line);
    fflush(stdout);
    if (strcmp(kind, "PASS") == 0) ++g_pass;
    else if (strcmp(kind, "FAIL") == 0) ++g_fail;
    else if (strcmp(kind, "INFO") != 0) ++g_warn; /* INFO reports a fact and counts toward nothing */
    if (g_log_ok) slog2f(g_log, 0, kind[0] == 'F' ? SLOG2_ERROR : SLOG2_INFO, "%s step %d: %s", kind, step, line);
}

static int send_type(int coid, uint16_t type, uint32_t epoch, struct probe_msg *reply)
{
    struct probe_msg m = {.type = type, .epoch = epoch};
    struct probe_msg r;
    return MsgSend(coid, &m, sizeof m, reply ? reply : &r, sizeof r);
}

static int set_prio(pthread_t t, int prio)
{
    struct sched_param sp = {.sched_priority = prio};
    return pthread_setschedparam(t, SCHED_RR, &sp);
}

/* ---- step 1 ------------------------------------------------------------ */
static void step1_slog2(void)
{
    slog2_buffer_set_config_t cfg;
    memset(&cfg, 0, sizeof cfg);
    cfg.buffer_set_name = "replug_probe";
    cfg.num_buffers = 1;
    cfg.verbosity_level = SLOG2_INFO;
    cfg.buffer_config[0].buffer_name = "probe";
    cfg.buffer_config[0].num_pages = 4;
    if (slog2_register(&cfg, &g_log, 0) == -1) {
        if (errno == ENOENT) {
            result("WARN", 1, "slog2 not running (ENOENT); continuing with stdout only");
        } else {
            result("FAIL", 1, "slog2_register: %s", strerror(errno));
        }
        return;
    }
    g_log_ok = 1;
    slog2_set_default_buffer(g_log);
    result("PASS", 1, "slog2 registered; check with: slog2info -b replug_probe");
}

/* ---- step 2 ------------------------------------------------------------ */
struct chan_arg {
    int chid;
};

static void *echo_server(void *p)
{
    struct chan_arg *a = p;
    for (;;) {
        union rx buf;
        long rcvid = MsgReceive(a->chid, &buf, sizeof buf, NULL);
        if (rcvid <= 0) continue; /* pulses or errors: not used here */
        MsgReply(rcvid, EOK, &buf.m, sizeof buf.m);
        if (buf.type == MSG_QUIT) return NULL;
    }
}

static int cmp_u64(const void *a, const void *b)
{
    uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b;
    return x < y ? -1 : x > y;
}

static void step2_rtt(void)
{
    static uint64_t rtt[RTT_N];
    struct chan_arg a = {.chid = ChannelCreate(0)};
    if (a.chid == -1) { result("FAIL", 2, "ChannelCreate: %s", strerror(errno)); return; }
    pthread_t th;
    pthread_create(&th, NULL, echo_server, &a);
    int coid = ConnectAttach(0, 0, a.chid, _NTO_SIDE_CHANNEL, 0);
    int bad = 0;
    for (int i = 0; i < RTT_N; ++i) {
        uint64_t t0 = now_ns();
        if (send_type(coid, MSG_PING, (uint32_t)i, NULL) == -1) ++bad;
        rtt[i] = now_ns() - t0;
    }
    send_type(coid, MSG_QUIT, 0, NULL);
    pthread_join(th, NULL);
    ConnectDetach(coid);
    ChannelDestroy(a.chid);
    qsort(rtt, RTT_N, sizeof rtt[0], cmp_u64);
    uint64_t p50 = rtt[RTT_N / 2], p99 = rtt[(RTT_N * 99) / 100];
    if (bad == 0 && p99 < RTT_P99_MAX_NS) {
        result("PASS", 2, "%d round trips, p50 %.1f us, p99 %.1f us", RTT_N, (double)p50 / 1e3, (double)p99 / 1e3);
    } else {
        result("FAIL", 2, "%d failed sends, p50 %.1f us, p99 %.1f us (limit %.0f us)", bad, (double)p50 / 1e3,
               (double)p99 / 1e3, (double)RTT_P99_MAX_NS / 1e3);
    }
}

/* ---- steps 3 and 4 ------------------------------------------------------ */
struct hold_arg {
    int chid;
    int ignore_unblock;    /* step 4: receive the unblock pulse and do nothing */
    uint64_t client_t0;    /* set by the client just before MsgSend */
    uint64_t pulse_at;     /* when the unblock pulse arrived (0 = never) */
    int late_reply_status; /* step 3: result of replying after the client left */
};

/* Receive one HOLD message and do not reply to it. */
static void *hold_server(void *p)
{
    struct hold_arg *a = p;
    union rx buf;
    long held = -1; /* rcvids are 64-bit in QNX 7.1+; long holds them on x86_64 */
    while (held <= 0) held = MsgReceive(a->chid, &buf, sizeof buf, NULL);

    if (a->ignore_unblock) {
        /* Bound the wait so a missing pulse cannot hang the probe. */
        struct sigevent ev;
        SIGEV_UNBLOCK_INIT(&ev);
        uint64_t limit = DEADLINE_NS + 3 * SEC;
        TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, &ev, &limit, NULL);
        if (MsgReceive(a->chid, &buf, sizeof buf, NULL) == 0 && buf.pulse.code == _PULSE_CODE_UNBLOCK) {
            a->pulse_at = now_ns();
        }
        /* Ignore it. Free the client only 2 s past its timeout. */
        uint64_t free_at = a->client_t0 + DEADLINE_NS + 2 * SEC;
        uint64_t t = now_ns();
        if (free_at > t) sleep_ns(free_at - t);
        MsgReply(held, EOK, NULL, 0);
        return NULL;
    }

    /* Step 3: wait for the client to give up, then show the rcvid is dead. */
    for (;;) {
        long rcvid = MsgReceive(a->chid, &buf, sizeof buf, NULL);
        if (rcvid > 0 && buf.type == MSG_QUIT) {
            a->late_reply_status = MsgReply(held, EOK, NULL, 0) == -1 ? errno : EOK;
            MsgReply(rcvid, EOK, NULL, 0);
            return NULL;
        }
    }
}

static void step34_timertimeout(int step, unsigned chflags)
{
    struct hold_arg a = {.chid = ChannelCreate(chflags), .ignore_unblock = (chflags & _NTO_CHF_UNBLOCK) != 0};
    if (a.chid == -1) { result("FAIL", step, "ChannelCreate: %s", strerror(errno)); return; }
    pthread_t th;
    pthread_create(&th, NULL, hold_server, &a);
    int coid = ConnectAttach(0, 0, a.chid, _NTO_SIDE_CHANNEL, 0);

    struct sigevent ev;
    SIGEV_UNBLOCK_INIT(&ev);
    uint64_t timeout = DEADLINE_NS;
    a.client_t0 = now_ns();
    TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_SEND | _NTO_TIMEOUT_REPLY, &ev, &timeout, NULL);
    struct probe_msg m = {.type = MSG_HOLD};
    int rc = MsgSend(coid, &m, sizeof m, NULL, 0);
    int err = errno;
    uint64_t dt = now_ns() - a.client_t0;

    if (step == 3) {
        send_type(coid, MSG_QUIT, 0, NULL);
        pthread_join(th, NULL);
        int64_t off = (int64_t)dt - (int64_t)DEADLINE_NS;
        if (rc == -1 && err == ETIMEDOUT && llabs(off) <= (int64_t)TOLERANCE_NS) {
            result("PASS", 3, "MsgSend timed out at %.1f ms (ETIMEDOUT); late MsgReply got %s", ms_of(dt),
                   a.late_reply_status == EOK ? "EOK" : strerror(a.late_reply_status));
        } else {
            result("FAIL", 3, "MsgSend rc %d errno %s after %.1f ms; want ETIMEDOUT at 3000 +/- 50 ms", rc,
                   strerror(err), ms_of(dt));
        }
    } else {
        pthread_join(th, NULL);
        int stayed = rc != -1 && dt >= DEADLINE_NS + 2 * SEC - TOLERANCE_NS;
        double pulse_ms = a.pulse_at ? ms_of(a.pulse_at - a.client_t0) : -1.0;
        if (stayed) {
            result("PASS", 4, "client stayed blocked %.1f ms past a 3000 ms timeout; unblock pulse at %.1f ms was "
                   "ignored; only the server's reply freed it", ms_of(dt) - 3000.0, pulse_ms);
        } else {
            result("FAIL", 4, "client freed after %.1f ms (rc %d, errno %s): rewrite the TimerTimeout note in "
                   "docs/design.md", ms_of(dt), rc, strerror(err));
        }
    }
    ConnectDetach(coid);
    ChannelDestroy(a.chid);
}

/* ---- step 5 ------------------------------------------------------------ */
#define ROUNDS 2
static const uint64_t PLANNER_DELAY_NS[ROUNDS] = {4000 * MS, 500 * MS}; /* slow, then fast */

struct deadline_arg {
    int chid;
    int self_coid;
    int prio_ok[2]; /* [0] evccd at 40, [1] planner at 10 */
    uint64_t pulse_off_ns[ROUNDS];
    int printed_late[ROUNDS];
    int plan_accepted[ROUNDS];
    int stray_pulse; /* a pulse after the fast plan was accepted */
    int planner_errno[ROUNDS];
};

static void *planner_thread(void *p)
{
    struct deadline_arg *a = p;
    a->prio_ok[1] = set_prio(pthread_self(), PRIO_PLANNER) == EOK;
    int coid = ConnectAttach(0, 0, a->chid, _NTO_SIDE_CHANNEL, 0);
    for (int r = 0; r < ROUNDS; ++r) {
        struct probe_msg job;
        if (send_type(coid, MSG_GET_JOB, 0, &job) == -1) { a->planner_errno[r] = errno; continue; }
        sleep_ns(PLANNER_DELAY_NS[r]); /* "thinking" */
        a->planner_errno[r] = send_type(coid, MSG_SET_PLAN, job.epoch, NULL) == -1 ? errno : EOK;
    }
    ConnectDetach(coid);
    return NULL;
}

static void *evccd_thread(void *p)
{
    struct deadline_arg *a = p;
    a->prio_ok[0] = set_prio(pthread_self(), PRIO_EVCCD) == EOK;

    struct sigevent ev;
    SIGEV_PULSE_INIT(&ev, a->self_coid, SIGEV_PULSE_PRIO_INHERIT, PULSE_DEADLINE, 0);
    timer_t timer;
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer) == -1) {
        printf("evccd: timer_create: %s\n", strerror(errno));
        return NULL;
    }
    struct itimerspec arm = {.it_value = {.tv_sec = (time_t)(DEADLINE_NS / SEC), .tv_nsec = (long)(DEADLINE_NS % SEC)}};
    struct itimerspec disarm;
    memset(&disarm, 0, sizeof disarm);

    for (uint32_t r = 0; r < ROUNDS; ++r) {
        union rx buf;
        long job_rcvid;
        do {
            job_rcvid = MsgReceive(a->chid, &buf, sizeof buf, NULL);
        } while (job_rcvid <= 0 || buf.type != MSG_GET_JOB);

        /* A retryable failure happens now: arm the deadline, then hand out the job. */
        uint32_t epoch = r + 1;
        int expired = 0;
        uint64_t t_fail = now_ns();
        timer_settime(timer, 0, &arm, NULL);
        struct probe_msg job = {.type = MSG_GET_JOB, .epoch = epoch};
        MsgReply(job_rcvid, EOK, &job, sizeof job);

        for (;;) {
            long rcvid = MsgReceive(a->chid, &buf, sizeof buf, NULL);
            if (rcvid == 0 && buf.pulse.code == PULSE_DEADLINE) {
                a->pulse_off_ns[r] = now_ns() - t_fail;
                expired = 1;
                printf("evccd: AI late, using table (epoch %u)\n", epoch);
                if (g_log_ok) slog2f(g_log, 0, SLOG2_WARNING, "AI late, using table (epoch %u)", epoch);
                a->printed_late[r] = 1;
                continue;
            }
            if (rcvid > 0 && buf.type == MSG_SET_PLAN) {
                if (expired || buf.m.epoch != epoch) {
                    MsgError(rcvid, ETIME);
                } else {
                    timer_settime(timer, 0, &disarm, NULL);
                    MsgReply(rcvid, EOK, NULL, 0);
                    a->plan_accepted[r] = 1;
                }
                break;
            }
        }
    }

    /* After the fast plan, no deadline pulse may arrive. Wait past where it would have. */
    struct sigevent ub;
    SIGEV_UNBLOCK_INIT(&ub);
    uint64_t quiet = DEADLINE_NS + 500 * MS;
    union rx buf;
    TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, &ub, &quiet, NULL);
    if (MsgReceive(a->chid, &buf, sizeof buf, NULL) == 0 && buf.pulse.code == PULSE_DEADLINE) a->stray_pulse = 1;
    timer_delete(timer);
    return NULL;
}

static void step5_deadline(struct deadline_arg *a)
{
    memset(a, 0, sizeof *a);
    a->chid = ChannelCreate(0);
    if (a->chid == -1) { result("FAIL", 5, "ChannelCreate: %s", strerror(errno)); return; }
    a->self_coid = ConnectAttach(0, 0, a->chid, _NTO_SIDE_CHANNEL, 0);
    pthread_t srv, cli;
    pthread_create(&srv, NULL, evccd_thread, a);
    pthread_create(&cli, NULL, planner_thread, a);
    pthread_join(cli, NULL);
    pthread_join(srv, NULL);
    ConnectDetach(a->self_coid);
    ChannelDestroy(a->chid);

    int64_t off = (int64_t)a->pulse_off_ns[0] - (int64_t)DEADLINE_NS;
    int on_time = a->pulse_off_ns[0] != 0 && llabs(off) <= (int64_t)TOLERANCE_NS;
    int late_ok = a->printed_late[0] && !a->plan_accepted[0] && a->planner_errno[0] == ETIME;
    int fast_ok = a->plan_accepted[1] && a->planner_errno[1] == EOK && !a->printed_late[1] && !a->stray_pulse;
    if (on_time && late_ok && fast_ok) {
        result("PASS", 5, "deadline pulse at %.1f ms (error %+.1f ms); late plan got ETIME; fast plan accepted, "
               "no stray pulse", ms_of(a->pulse_off_ns[0]), (double)off / 1e6);
    } else {
        result("FAIL", 5, "pulse at %.1f ms (on time %d); late: printed %d, planner errno %s; fast: accepted %d, "
               "planner errno %s, stray pulse %d", ms_of(a->pulse_off_ns[0]), on_time, a->printed_late[0],
               strerror(a->planner_errno[0]), a->plan_accepted[1], strerror(a->planner_errno[1]), a->stray_pulse);
    }
}

/* ---- step 6 ------------------------------------------------------------ */
static void *prio_thread(void *p)
{
    int *got = p;
    struct sched_param sp;
    int pol;
    if (set_prio(pthread_self(), PRIO_EVCCD) != EOK) { *got = -1; return NULL; }
    pthread_getschedparam(pthread_self(), &pol, &sp);
    *got = sp.sched_priority;
    return NULL;
}

static void step6_priorities(const struct deadline_arg *d)
{
    int got40 = 0;
    pthread_t th;
    pthread_create(&th, NULL, prio_thread, &got40);
    pthread_join(th, NULL);

    struct sched_param sp, saved;
    int pol, saved_pol;
    pthread_getschedparam(pthread_self(), &saved_pol, &saved);
    int rc = set_prio(pthread_self(), PRIO_PLANNER);
    pthread_getschedparam(pthread_self(), &pol, &sp);
    int got10 = rc == EOK ? sp.sched_priority : -1;
    pthread_setschedparam(pthread_self(), saved_pol, &saved);

    if (got40 == PRIO_EVCCD && got10 == PRIO_PLANNER) {
        result("PASS", 6, "read back %d and %d; step 5 threads set: evccd %d, planner %d", got40, got10,
               d->prio_ok[0], d->prio_ok[1]);
    } else {
        result("FAIL", 6, "read back %d (want %d) and %d (want %d): check abilities / run as root", got40,
               PRIO_EVCCD, got10, PRIO_PLANNER);
    }
}

/* ---- step 7 ------------------------------------------------------------ */
static void *named_server(void *p)
{
    name_attach_t *att = p;
    for (;;) {
        union rx buf;
        long rcvid = MsgReceive(att->chid, &buf, sizeof buf, NULL);
        if (rcvid == 0) continue; /* disconnect and other pulses */
        if (rcvid < 0) return NULL;
        if (buf.type == _IO_CONNECT) { MsgReply(rcvid, EOK, NULL, 0); continue; }
        if (buf.type >= _IO_BASE && buf.type <= _IO_MAX) { MsgError(rcvid, ENOSYS); continue; }
        struct probe_msg r = {.type = MSG_PING, .epoch = buf.m.epoch + 1};
        MsgReply(rcvid, EOK, &r, sizeof r);
        if (buf.type == MSG_PING) return NULL;
    }
}

static void step7_names(void)
{
    name_attach_t *att = name_attach(NULL, "replug_probe", 0);
    if (!att) { result("FAIL", 7, "name_attach: %s", strerror(errno)); return; }
    pthread_t th;
    pthread_create(&th, NULL, named_server, att);
    int coid = name_open("replug_probe", 0);
    if (coid == -1) {
        result("FAIL", 7, "name_open: %s", strerror(errno));
        pthread_cancel(th);
        pthread_join(th, NULL);
        name_detach(att, 0);
        return;
    }
    struct probe_msg r = {0};
    int rc = send_type(coid, MSG_PING, 41, &r);
    pthread_join(th, NULL);
    name_close(coid);
    name_detach(att, 0);
    if (rc != -1 && r.epoch == 42) result("PASS", 7, "name_open found replug_probe and the message round-tripped");
    else result("FAIL", 7, "MsgSend rc %d errno %s reply %u", rc, strerror(errno), (unsigned)r.epoch);
}

/* ---- step 8 ------------------------------------------------------------ */
/* How long the control case ignores the unblock pulse, and the window the fix
 * has to free the child. 1 s is far above a reap (microseconds) and far below
 * how long a planner restart may take in the demo. */
#define UNBLOCK_WAIT_NS (1 * SEC)

static long receive_bounded(int chid, union rx *buf, uint64_t ns)
{
    struct sigevent ev;
    SIGEV_UNBLOCK_INIT(&ev);
    TimerTimeout(CLOCK_MONOTONIC, _NTO_TIMEOUT_RECEIVE, &ev, &ns, NULL);
    return MsgReceive(chid, buf, sizeof *buf, NULL);
}

/* 1 once waitpid has collected the child (or it is already gone), else 0. */
static int reaped_within(pid_t pid, uint64_t ns)
{
    uint64_t end = now_ns() + ns;
    do {
        pid_t r = waitpid(pid, NULL, WNOHANG);
        if (r == pid || (r == -1 && errno == ECHILD)) return 1;
        sleep_ns(10 * MS);
    } while (now_ns() < end);
    return 0;
}

/* Fork a child that sends HOLD to our channel, take the message without
 * replying, then SIGKILL the child. Returns 1 if the unblock pulse came within
 * UNBLOCK_WAIT_NS, 0 if not, -1 if the child's message never arrived. */
static int hold_and_kill(int chid, pid_t *pid, long *held)
{
    fflush(stdout); /* the child must not inherit unprinted output */
    *pid = fork();
    if (*pid == -1) return -1;
    if (*pid == 0) {
        /* Children inherit neither channels nor connections: attach to the parent's channel by pid. */
        int coid = ConnectAttach(0, getppid(), chid, _NTO_SIDE_CHANNEL, 0);
        if (coid == -1) _exit(2);
        struct probe_msg m = {.type = MSG_HOLD};
        MsgSend(coid, &m, sizeof m, NULL, 0);
        _exit(0);
    }
    union rx buf;
    uint64_t end = now_ns() + 2 * SEC;
    *held = -1;
    while (*held <= 0 && now_ns() < end) {
        long rcvid = receive_bounded(chid, &buf, end - now_ns());
        if (rcvid > 0 && buf.type == MSG_HOLD) *held = rcvid;
        else if (rcvid > 0) MsgError(rcvid, ENOSYS);
    }
    if (*held <= 0) {
        kill(*pid, SIGKILL);
        reaped_within(*pid, UNBLOCK_WAIT_NS);
        return -1;
    }
    kill(*pid, SIGKILL);
    end = now_ns() + UNBLOCK_WAIT_NS;
    while (now_ns() < end) {
        long rcvid = receive_bounded(chid, &buf, end - now_ns());
        if (rcvid == 0 && buf.pulse.code == _PULSE_CODE_UNBLOCK) return 1;
        if (rcvid > 0) MsgError(rcvid, ENOSYS);
    }
    return 0;
}

static void step8_killed_client(void)
{
    int chid = ChannelCreate(_NTO_CHF_UNBLOCK);
    if (chid == -1) { result("FAIL", 8, "ChannelCreate: %s", strerror(errno)); return; }
    pid_t pid;
    long held;

    /* (a) Control: a server with no unblock handler. */
    int pulse = hold_and_kill(chid, &pid, &held);
    if (pulse < 0) {
        result("FAIL", 8, "control child's message never arrived (fork or ConnectAttach failed)");
        ChannelDestroy(chid);
        return;
    }
    sleep_ns(UNBLOCK_WAIT_NS); /* ignore the pulse */
    int hung = waitpid(pid, NULL, WNOHANG) == 0;
    MsgReply(held, EOK, NULL, 0); /* release it so the probe leaves nothing behind */
    int freed = !hung || reaped_within(pid, 2 * SEC);
    result("INFO", 8, "hang without handler: %s (unblock pulse %s; child %s after the late reply)", hung ? "yes" : "no",
           pulse ? "seen" : "not seen", freed ? "reaped" : "still not reaped");

    /* (b) Fix: answer the unblock pulse with MsgError(EINTR), as evccd's io_unblock does. */
    pulse = hold_and_kill(chid, &pid, &held);
    if (pulse < 0) {
        result("FAIL", 8, "second child's message never arrived (fork or ConnectAttach failed)");
    } else if (!pulse) {
        MsgReply(held, EOK, NULL, 0);
        reaped_within(pid, 2 * SEC);
        result("FAIL", 8, "no unblock pulse within %.0f ms of SIGKILL", ms_of(UNBLOCK_WAIT_NS));
    } else {
        uint64_t t0 = now_ns();
        int rc = MsgError(held, EINTR);
        int reaped = reaped_within(pid, UNBLOCK_WAIT_NS);
        double dt = ms_of(now_ns() - t0);
        if (reaped) {
            result("PASS", 8, "killed child reaped %.1f ms after MsgError(EINTR) on the unblock pulse", dt);
        } else {
            result("FAIL", 8, "killed child not reaped %.0f ms after MsgError(EINTR) (MsgError rc %d)", dt, rc);
            MsgReply(held, EOK, NULL, 0);
            reaped_within(pid, 2 * SEC);
        }
    }
    ChannelDestroy(chid);
}

int main(void)
{
    printf("replug_probe: QNX day-1 checks (deadline %.0f ms, tolerance %.0f ms)\n", ms_of(DEADLINE_NS),
           ms_of(TOLERANCE_NS));
    struct deadline_arg d;
    step1_slog2();
    step2_rtt();
    step34_timertimeout(3, 0);
    step34_timertimeout(4, _NTO_CHF_UNBLOCK);
    step5_deadline(&d);
    step6_priorities(&d);
    step7_names();
    step8_killed_client(); /* last: it forks, so every thread above must be joined */
    printf("replug_probe: %d PASS, %d FAIL, %d WARN\n", g_pass, g_fail, g_warn);
    return g_fail;
}
