/*
 * evccd: the Replug retry daemon. Resource manager at /dev/evcc.
 *
 * It owns the retry decision. All logic lives in the evcc state machine
 * (target/evcc/evcc.h); this file feeds it events and carries out what each
 * event returns (evcc_out): log lines to slog2, history lines to
 * /var/evcc/chargers, the deadline timer, replies to the planner, and the
 * start of the next attempt.
 *
 * Threads:
 *   dispatch (main)  /dev/evcc messages: write "plug", DCMD_EVCC_GET_JOB,
 *                    DCMD_EVCC_SET_PLAN, the unblock pulse of a planner that
 *                    is signaled or killed, and the deadline timer pulse.
 *   session          waits until an attempt is due, runs it through cp-hal
 *                    (DCMD_CP_SESSION to /dev/cp0) and feeds the result back.
 * One mutex (g_lock) guards the state. Every event call and the carrying out
 * of its evcc_out (apply_out) happen under it. It is never held across the
 * devctl to cp-hal, which takes as long as the session does.
 *
 * Usage: evccd [-c /var/evcc/evcc.conf] [-v]
 *   -c  config file (evcc_config_parse format)
 *   -v  also print every log line to stderr
 *
 * Start cp_hal first: evccd opens /dev/cp0 at startup.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <sched.h>
#include <stdarg.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include <unistd.h>

#include <devctl.h>
#include <sys/iofunc.h>
#include <sys/dispatch.h>
#include <sys/neutrino.h>
#include <sys/procmgr.h>
#include <sys/slog2.h>

#include "evcc_devctl.h"

#define MS 1000000ULL
#define SEC 1000000000ULL

#define DEFAULT_CONF "/var/evcc/evcc.conf"
/* evcc.conf is 13 short key lines plus comments; 4 KB leaves plenty of room. */
#define CONF_MAX 4096
/* Tail of a history file read at the first result: EVCC_HISTORY_LINES lines of
 * up to EVCC_LINE_MAX bytes, each with the 11-byte "YYYY-MM-DD " prefix. */
#define HIST_TAIL_MAX (EVCC_HISTORY_LINES * (EVCC_LINE_MAX + 11))
/* EVCC_HISTORY_DIR + '/' + a file name made from an EVSE id of at most EVCC_EVSE_ID_MAX bytes. */
#define HIST_PATH_MAX 128
/* One log line; the longest evcc log line is a driver message (140 chars) plus its prefix. */
#define LOG_LINE_MAX 256
/* The longest write we accept is "plug\n" (5 bytes). */
#define WRITE_MAX 8

static evcc_state g_st;
static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t g_cond;   /* CLOCK_MONOTONIC; wakes the session thread */
static int g_attempt_due;       /* an attempt is scheduled at g_due_ns */
static uint64_t g_due_ns;
static uint64_t g_fail_ns;      /* when the latest failing result arrived */
static int g_history_loaded;    /* this episode's charger history is loaded */
static rp_source g_last_source; /* source of the episode's latest decision */
static int g_last_ok;           /* the episode's latest session charged */
static char g_hist_path[HIST_PATH_MAX];

static slog2_buffer_t g_log;
static int g_log_ok;
static int g_verbose;

static dispatch_t *g_dpp;
static int g_cp_fd = -1;
static int g_timer_coid = -1;
static int g_pulse_code = -1;
static timer_t g_timer;
static int g_timer_ok;

static iofunc_attr_t g_attr;
static resmgr_connect_funcs_t g_cfuncs;
static resmgr_io_funcs_t g_iofuncs;

static uint64_t now_ns(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (uint64_t)ts.tv_sec * SEC + (uint64_t)ts.tv_nsec;
}

static void log_line(const char *fmt, ...) __attribute__((format(printf, 1, 2)));
static void log_line(const char *fmt, ...)
{
    char line[LOG_LINE_MAX];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(line, sizeof line, fmt, ap);
    va_end(ap);
    if (g_log_ok) slog2f(g_log, 0, SLOG2_INFO, "%s", line);
    if (g_verbose || !g_log_ok) fprintf(stderr, "evccd: %s\n", line);
}

/* One slog2f call per '\n'-terminated line of an evcc_out.log. */
static void log_block(const char *text)
{
    while (*text) {
        const char *nl = strchr(text, '\n');
        int n = nl ? (int)(nl - text) : (int)strlen(text);
        log_line("%.*s", n, text);
        text += n + (nl ? 1 : 0);
    }
}

static int set_prio(int prio)
{
    struct sched_param sp = {.sched_priority = prio};
    return pthread_setschedparam(pthread_self(), SCHED_RR, &sp);
}

/* ---- deadline timer ------------------------------------------------------ */

/* The pulse value is fixed when a timer is created, so every ARM makes a new
 * timer whose pulse carries this epoch. A pulse the old timer already queued
 * still carries the old epoch, and evcc_on_deadline ignores a stale epoch. */
static int timer_arm(uint32_t ms, uint32_t epoch)
{
    if (g_timer_ok) {
        timer_delete(g_timer);
        g_timer_ok = 0;
    }
    struct sigevent ev;
    /* Priority 40: the deadline is handled at evccd's priority, not the planner's. */
    SIGEV_PULSE_INIT(&ev, g_timer_coid, EVCC_PRIO_EVCCD, g_pulse_code, (uintptr_t)epoch);
    if (timer_create(CLOCK_MONOTONIC, &ev, &g_timer) == -1) return -1;
    g_timer_ok = 1;
    struct itimerspec its;
    memset(&its, 0, sizeof its); /* it_interval 0: one-shot */
    its.it_value.tv_sec = (time_t)(ms / 1000u);
    its.it_value.tv_nsec = (long)(ms % 1000u) * 1000000L;
    return timer_settime(g_timer, 0, &its, NULL);
}

static void timer_disarm(void)
{
    if (!g_timer_ok) return;
    struct itimerspec zero;
    memset(&zero, 0, sizeof zero);
    timer_settime(g_timer, 0, &zero, NULL);
}

/* ---- history ------------------------------------------------------------- */

static void history_set_path(const char *evse_id)
{
    char name[HIST_PATH_MAX - sizeof EVCC_HISTORY_DIR]; /* the directory, '/' and the name fit g_hist_path */
    g_hist_path[0] = '\0';
    if (evcc_history_file_name(evse_id, name, sizeof name) < 0) {
        log_line("history: bad charger id");
        return;
    }
    snprintf(g_hist_path, sizeof g_hist_path, "%s/%s", EVCC_HISTORY_DIR, name);
}

/* Hand the planner the last EVCC_HISTORY_LINES lines. A missing file means a new charger. */
static void history_load(void)
{
    static char buf[HIST_TAIL_MAX + 1];
    if (!g_hist_path[0]) return;
    int fd = open(g_hist_path, O_RDONLY);
    if (fd == -1) {
        if (errno != ENOENT) log_line("history: %s: %s", g_hist_path, strerror(errno));
        evcc_load_history(&g_st, "", 0);
        return;
    }
    off_t size = lseek(fd, 0, SEEK_END);
    off_t from = size > (off_t)HIST_TAIL_MAX ? size - (off_t)HIST_TAIL_MAX : 0;
    ssize_t n = -1;
    if (size >= 0 && lseek(fd, from, SEEK_SET) == from) n = read(fd, buf, HIST_TAIL_MAX);
    close(fd);
    if (n < 0) {
        log_line("history: %s: read failed", g_hist_path);
        return;
    }
    buf[n] = '\0';
    const char *p = buf;
    if (from > 0) { /* started mid-line: drop the partial first line */
        const char *nl = strchr(buf, '\n');
        p = nl ? nl + 1 : buf + n;
    }
    evcc_load_history(&g_st, p, (size_t)(buf + n - p));
}

/* Append each line with the local date in front. */
static void history_append(const char *text)
{
    if (!g_hist_path[0]) {
        log_line("history: no charger id yet, lines dropped");
        return;
    }
    int fd = open(g_hist_path, O_WRONLY | O_CREAT | O_APPEND, 0644);
    if (fd == -1) {
        log_line("history: %s: %s", g_hist_path, strerror(errno));
        return;
    }
    char date[16];
    time_t t = time(NULL);
    struct tm tm;
    localtime_r(&t, &tm);
    strftime(date, sizeof date, "%Y-%m-%d ", &tm);
    while (*text) {
        const char *nl = strchr(text, '\n');
        size_t n = nl ? (size_t)(nl - text) + 1 : strlen(text);
        char line[EVCC_LINE_MAX + 16];
        int len = snprintf(line, sizeof line, "%s%.*s", date, (int)n, text);
        if (len > 0 && (size_t)len < sizeof line && write(fd, line, (size_t)len) != len) {
            log_line("history: write failed: %s", strerror(errno));
        }
        text += n;
    }
    close(fd);
}

/* ---- carrying out an evcc_out (g_lock held) ------------------------------ */

static void send_reply(const evcc_out *o)
{
    struct _io_devctl_reply hdr; /* the reply half of io_devctl_t (sys/iomsg.h) */
    memset(&hdr, 0, sizeof hdr);
    switch (o->reply) {
    case EVCC_REPLY_JOB: {
        static evcc_job_msg jm; /* only touched under g_lock */
        size_t len = 0;
        const char *text = evcc_job_text(&g_st, &len);
        if (len > sizeof jm.text) len = sizeof jm.text;
        jm.epoch = g_st.epoch;
        jm.len = (uint32_t)len;
        memcpy(jm.text, text, len);
        hdr.nbytes = (uint32_t)(offsetof(evcc_job_msg, text) + len);
        iov_t iov[2];
        SETIOV(&iov[0], &hdr, sizeof hdr);
        SETIOV(&iov[1], &jm, offsetof(evcc_job_msg, text) + len);
        if (MsgReplyv(o->rcvid, EOK, iov, 2) == -1) log_line("job reply: %s", strerror(errno));
        break;
    }
    case EVCC_REPLY_OK:
        if (MsgReply(o->rcvid, EOK, &hdr, sizeof hdr) == -1) log_line("reply: %s", strerror(errno));
        break;
    case EVCC_REPLY_ERROR:
        if (MsgError(o->rcvid, o->err) == -1) log_line("error reply: %s", strerror(errno));
        break;
    case EVCC_REPLY_NONE:
    case EVCC_REPLY_BLOCK: /* the sender stays REPLY-blocked; evcc_state saved its rcvid */
        break;
    }
}

/* Shared by the dispatch thread and the session thread. */
static void apply_out(const evcc_out *o)
{
    log_block(o->log);
    if (o->history_text[0]) history_append(o->history_text);
    if (o->timer == EVCC_TIMER_ARM) {
        if (timer_arm(o->timer_ms, o->timer_epoch) == -1) log_line("deadline timer: %s", strerror(errno));
    } else if (o->timer == EVCC_TIMER_DISARM) {
        timer_disarm();
    }
    send_reply(o);
    if (o->start_attempt) {
        /* wait_ms 0 is the first attempt of a plug-in; any other wait counts from the failure. */
        g_due_ns = (o->wait_ms ? g_fail_ns : now_ns()) + (uint64_t)o->wait_ms * MS;
        g_attempt_due = 1;
        pthread_cond_signal(&g_cond);
    }
    if (o->decided) g_last_source = g_st.decision.source;
    if (o->done) {
        g_attempt_due = 0;
        /* The same summary line the host twin (evcc_demo) prints. */
        log_line("RESULT source=%s ok=%d attempts=%u", rp_source_name(g_last_source), g_last_ok ? 1 : 0,
                 (unsigned)g_st.attempts);
    }
}

/* No evcc event ends an episode from outside, so restart the state machine.
 * A planner blocked in GET_JOB is kept: it must still get the next job. The
 * epoch is kept too, so a deadline pulse already queued for the old episode
 * cannot match a job of the next one. */
static void end_episode(void)
{
    long waiter = g_st.waiter;
    uint32_t epoch = g_st.epoch;
    evcc_config cfg = g_st.cfg;
    evcc_init(&g_st, &cfg);
    g_st.waiter = waiter;
    g_st.epoch = epoch;
    timer_disarm();
    g_attempt_due = 0;
    g_history_loaded = 0;
    log_line("episode ended");
}

/* ---- session thread ------------------------------------------------------ */

static void *session_thread(void *arg)
{
    (void)arg;
    static cp_session_msg msg;
    static evcc_result res;
    set_prio(EVCC_PRIO_EVCCD);
    pthread_mutex_lock(&g_lock);
    for (;;) {
        if (!g_attempt_due) {
            pthread_cond_wait(&g_cond, &g_lock);
            continue;
        }
        if (now_ns() < g_due_ns) {
            struct timespec ts = {.tv_sec = (time_t)(g_due_ns / SEC), .tv_nsec = (long)(g_due_ns % SEC)};
            pthread_cond_timedwait(&g_cond, &g_lock, &ts);
            continue; /* re-check: the attempt may have been rescheduled or cancelled */
        }
        g_attempt_due = 0;
        evcc_out out = evcc_begin_attempt(&g_st);
        apply_out(&out);
        int n = evcc_session_request(&g_st, msg.text, sizeof msg.text);
        if (n < 0) {
            log_line("session failed: request does not fit");
            end_episode();
            continue;
        }
        msg.len = (uint32_t)n;

        pthread_mutex_unlock(&g_lock);
        int rc = devctl(g_cp_fd, DCMD_CP_SESSION, &msg, sizeof msg, NULL);
        uint64_t arrived = now_ns();
        char err[128] = "";
        int prc = -1;
        if (rc == EOK && msg.len <= sizeof msg.text) {
            prc = evcc_result_parse(msg.text, msg.len, &res, err, sizeof err);
        } else if (rc == EOK) {
            snprintf(err, sizeof err, "result length %u too long", (unsigned)msg.len);
        }
        pthread_mutex_lock(&g_lock);

        if (rc != EOK) {
            log_line("session failed: cp-hal: %s", strerror(rc));
            end_episode();
            continue;
        }
        if (prc != 0) {
            log_line("session failed: %s: %s", prc == 1 ? "simulator error" : "bad result", err);
            end_episode();
            continue;
        }
        if (!g_history_loaded) {
            history_set_path(res.evse_id);
            history_load();
            g_history_loaded = 1;
        }
        g_fail_ns = arrived;
        g_last_ok = res.ok;
        out = evcc_on_result(&g_st, &res);
        apply_out(&out);
    }
    return NULL;
}

/* ---- /dev/evcc handlers (dispatch thread) -------------------------------- */

/* Payload bytes that arrived in the receive buffer after the devctl header. */
static size_t devctl_payload_bytes(const resmgr_context_t *ctp, const io_devctl_t *msg)
{
    size_t got = (size_t)ctp->info.msglen;
    return got > sizeof msg->i ? got - sizeof msg->i : 0;
}

static int io_devctl(resmgr_context_t *ctp, io_devctl_t *msg, RESMGR_OCB_T *ocb)
{
    int status = iofunc_devctl_default(ctp, msg, ocb);
    if (status != _RESMGR_DEFAULT) return status;

    evcc_out out;
    switch (msg->i.dcmd) {
    case DCMD_EVCC_GET_JOB:
        if (msg->i.nbytes < sizeof(evcc_job_msg)) return EINVAL; /* the reply would not fit */
        pthread_mutex_lock(&g_lock);
        out = evcc_on_get_job(&g_st, (long)ctp->rcvid);
        apply_out(&out); /* REPLY_JOB, REPLY_ERROR (EBUSY), or REPLY_BLOCK: deferred */
        pthread_mutex_unlock(&g_lock);
        return _RESMGR_NOREPLY;
    case DCMD_EVCC_SET_PLAN: {
        const size_t head = offsetof(evcc_plan_msg, text);
        size_t avail = devctl_payload_bytes(ctp, msg);
        if (msg->i.nbytes < avail) avail = msg->i.nbytes;
        if (avail < head) return EINVAL;
        const evcc_plan_msg *pm = _DEVCTL_DATA(msg->i);
        if (pm->len > EVCC_PLAN_TEXT_MAX || head + pm->len > avail) return EINVAL;
        pthread_mutex_lock(&g_lock);
        out = evcc_on_set_plan(&g_st, (long)ctp->rcvid, pm->epoch, pm->text, pm->len);
        apply_out(&out); /* REPLY_OK, or REPLY_ERROR with ETIME / EINVAL */
        pthread_mutex_unlock(&g_lock);
        return _RESMGR_NOREPLY;
    }
    default:
        return ENOSYS;
    }
}

/* The resource-manager channel has _NTO_CHF_UNBLOCK, so a planner that is
 * signaled or killed while REPLY-blocked in GET_JOB stays blocked until we
 * reply. The library turns the kernel's unblock pulse into this call, with
 * ctp->rcvid naming the blocked client (8.0 "Handling client unblocking due to
 * signals or timeouts" checks MsgInfo(ctp->rcvid, ...) the same way). */
static int io_unblock(resmgr_context_t *ctp, io_pulse_t *msg, RESMGR_OCB_T *ocb)
{
    struct _msg_info info;
    /* Already answered (a stale pulse): nothing to do. If MsgInfo fails the
     * client is gone; still let the state clear its saved rcvid. */
    if (MsgInfo(ctp->rcvid, &info) != -1 && !(info.flags & _NTO_MI_UNBLOCK_REQ)) return _RESMGR_NOREPLY;
    pthread_mutex_lock(&g_lock);
    evcc_out out = evcc_on_unblock(&g_st, (long)ctp->rcvid);
    if (out.reply == EVCC_REPLY_NONE) {
        pthread_mutex_unlock(&g_lock);
        return iofunc_unblock_default(ctp, msg, ocb);
    }
    apply_out(&out); /* MsgError(rcvid, EINTR); the state cleared the waiter */
    pthread_mutex_unlock(&g_lock);
    return _RESMGR_NOREPLY;
}

/* "plug" (newline optional) starts a plug-in episode: echo plug > /dev/evcc */
static int io_write(resmgr_context_t *ctp, io_write_t *msg, RESMGR_OCB_T *ocb)
{
    int nonblock = 0;
    int status = iofunc_write_verify(ctp, msg, ocb, &nonblock);
    if (status != EOK) return status;
    if ((msg->i.xtype & _IO_XTYPE_MASK) != _IO_XTYPE_NONE) return ENOSYS;
    size_t n = _IO_WRITE_GET_NBYTES(msg);
    char buf[WRITE_MAX];
    if (n == 0 || n >= sizeof buf) return EINVAL;
    if (resmgr_msgread(ctp, buf, n, sizeof msg->i) != (ssize_t)n) return EIO;
    buf[n] = '\0';
    if (strcmp(buf, "plug") != 0 && strcmp(buf, "plug\n") != 0) return EINVAL;

    pthread_mutex_lock(&g_lock);
    evcc_out out = evcc_plug_in(&g_st);
    if (out.start_attempt) { /* a new episode: its first result names the charger */
        g_history_loaded = 0;
        g_hist_path[0] = '\0';
        g_last_source = RP_SRC_NONE;
        g_last_ok = 0;
    }
    apply_out(&out);
    pthread_mutex_unlock(&g_lock);
    _IO_SET_WRITE_NBYTES(ctp, n);
    return EOK;
}

static int deadline_pulse(message_context_t *ctp, int code, unsigned flags, void *handle)
{
    (void)code;
    (void)flags;
    (void)handle;
    /* The epoch is in the low 32 bits of the pulse value (x86_64 is little-endian). */
    uint32_t epoch = (uint32_t)ctp->msg->pulse.value.sival_int;
    pthread_mutex_lock(&g_lock);
    evcc_out out = evcc_on_deadline(&g_st, epoch);
    apply_out(&out);
    pthread_mutex_unlock(&g_lock);
    return 0;
}

/* ---- startup ------------------------------------------------------------- */

static int load_config(const char *path, evcc_config *cfg)
{
    static char text[CONF_MAX];
    int fd = open(path, O_RDONLY);
    if (fd == -1) {
        fprintf(stderr, "evccd: %s: %s\n", path, strerror(errno));
        return -1;
    }
    ssize_t n = read(fd, text, sizeof text - 1);
    close(fd);
    if (n < 0 || (size_t)n == sizeof text - 1) {
        fprintf(stderr, "evccd: %s: unreadable or larger than %d bytes\n", path, CONF_MAX - 1);
        return -1;
    }
    char err[128];
    if (evcc_config_parse(text, (size_t)n, cfg, err, sizeof err) != 0) {
        fprintf(stderr, "evccd: %s: %s\n", path, err);
        return -1;
    }
    return 0;
}

static void slog_register(void)
{
    slog2_buffer_set_config_t cfg;
    memset(&cfg, 0, sizeof cfg);
    cfg.buffer_set_name = "evccd";
    cfg.num_buffers = 1;
    cfg.verbosity_level = SLOG2_INFO;
    cfg.buffer_config[0].buffer_name = "evccd";
    cfg.buffer_config[0].num_pages = 4; /* 16 KB: a whole demo run of log lines */
    if (slog2_register(&cfg, &g_log, 0) == -1) {
        fprintf(stderr, "evccd: slog2_register: %s; logging to stderr\n", strerror(errno));
        return;
    }
    g_log_ok = 1;
}

/* After startup the loop only receives, replies, re-creates and arms its own
 * timer (no ability needed: 8.0 timer_create page; the pulse goes to our own
 * process), writes to the already-mapped slog2 buffer, and opens history files
 * under /var/evcc/chargers. Opening a file connects to the filesystem server's
 * channel, which needs channel_connect when that server has a type, so
 * channel_connect is the one ability kept (the secpol limits which types it
 * reaches). Everything else is denied and locked for root and non-root:
 * pathspace (resmgr_attach is done), public_channel (dispatch_create is done),
 * priority (40 is under the unprivileged cap anyway), spawn, fork and the rest. */
static void drop_abilities(void)
{
    int rc = procmgr_ability(0,
                             PROCMGR_ADN_ROOT | PROCMGR_AOP_ALLOW | PROCMGR_AID_CHANNEL_CONNECT,
                             PROCMGR_ADN_NONROOT | PROCMGR_AOP_ALLOW | PROCMGR_AID_CHANNEL_CONNECT,
                             PROCMGR_ADN_ROOT | PROCMGR_AOP_DENY | PROCMGR_AOP_LOCK | PROCMGR_AID_EOL,
                             PROCMGR_ADN_NONROOT | PROCMGR_AOP_DENY | PROCMGR_AOP_LOCK | PROCMGR_AID_EOL);
    if (rc != EOK) log_line("procmgr_ability: %s (abilities not dropped)", strerror(rc));
}

int main(int argc, char **argv)
{
    const char *conf = DEFAULT_CONF;
    int opt;
    while ((opt = getopt(argc, argv, "c:v")) != -1) {
        if (opt == 'c') conf = optarg;
        else if (opt == 'v') g_verbose = 1;
        else {
            fprintf(stderr, "usage: evccd [-c config] [-v]\n");
            return 2;
        }
    }

    evcc_config cfg;
    if (load_config(conf, &cfg) != 0) return 1;
    evcc_init(&g_st, &cfg);
    slog_register();
    if (set_prio(EVCC_PRIO_EVCCD) != EOK) log_line("could not set priority %d", EVCC_PRIO_EVCCD);

    pthread_condattr_t ca;
    pthread_condattr_init(&ca);
    pthread_condattr_setclock(&ca, CLOCK_MONOTONIC); /* attempt times are monotonic */
    pthread_cond_init(&g_cond, &ca);
    pthread_condattr_destroy(&ca);

    g_dpp = dispatch_create();
    if (!g_dpp) {
        log_line("dispatch_create: %s", strerror(errno));
        return 1;
    }
    resmgr_attr_t rattr;
    memset(&rattr, 0, sizeof rattr);
    rattr.nparts_max = 2;
    /* The largest message received is SET_PLAN: devctl header plus evcc_plan_msg.
     * GET_JOB data goes out by MsgReplyv from our own buffer. */
    rattr.msg_max_size = sizeof(io_devctl_t) + sizeof(evcc_plan_msg);
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &g_cfuncs, _RESMGR_IO_NFUNCS, &g_iofuncs);
    g_iofuncs.devctl = io_devctl;
    g_iofuncs.write = io_write;
    g_iofuncs.unblock = io_unblock;
    /* 0666: who may connect is decided by the secpol (planner_t -> evccd_t), not file modes. */
    iofunc_attr_init(&g_attr, S_IFCHR | 0666, NULL, NULL);
    if (resmgr_attach(g_dpp, &rattr, EVCC_DEV_PATH, _FTYPE_ANY, 0, &g_cfuncs, &g_iofuncs, &g_attr) == -1) {
        log_line("resmgr_attach %s: %s", EVCC_DEV_PATH, strerror(errno));
        return 1;
    }

    g_timer_coid = message_connect(g_dpp, MSG_FLAG_SIDE_CHANNEL);
    g_pulse_code = pulse_attach(g_dpp, MSG_FLAG_ALLOC_PULSE, 0, deadline_pulse, NULL);
    if (g_timer_coid == -1 || g_pulse_code == -1) {
        log_line("deadline pulse setup: %s", strerror(errno));
        return 1;
    }
    /* Make the first timer now (epoch 0, never armed) so a broken timer shows at startup. */
    struct sigevent ev;
    SIGEV_PULSE_INIT(&ev, g_timer_coid, EVCC_PRIO_EVCCD, g_pulse_code, (uintptr_t)0);
    if (timer_create(CLOCK_MONOTONIC, &ev, &g_timer) == -1) {
        log_line("timer_create: %s", strerror(errno));
        return 1;
    }
    g_timer_ok = 1;

    g_cp_fd = open(CP_DEV_PATH, O_RDWR);
    if (g_cp_fd == -1) {
        log_line("%s: %s (start cp_hal first)", CP_DEV_PATH, strerror(errno));
        return 1;
    }

    drop_abilities();

    pthread_t th;
    if (pthread_create(&th, NULL, session_thread, NULL) != EOK) {
        log_line("session thread: could not start");
        return 1;
    }

    dispatch_context_t *ctp = dispatch_context_alloc(g_dpp);
    if (!ctp) {
        log_line("dispatch_context_alloc: %s", strerror(errno));
        return 1;
    }
    log_line("ready at %s, deadline %u ms, max %u attempts", EVCC_DEV_PATH, (unsigned)cfg.deadline_ms,
             (unsigned)cfg.max_attempts);
    for (;;) {
        if (dispatch_block(ctp) == NULL) {
            if (errno != EINTR) log_line("dispatch_block: %s", strerror(errno));
            continue;
        }
        dispatch_handler(ctp);
    }
}
