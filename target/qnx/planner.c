/*
 * planner: forwards each retry job from evccd to the host's model bridge and
 * posts the plan back. It is a plain client of /dev/evcc and never opens
 * /dev/cp0 (the secpol has no planner_t -> cphal_t rule, so it could not).
 *
 * Loop: DCMD_EVCC_GET_JOB (blocks until evccd has a job), one V2GTP exchange
 * with the bridge (EVCC_PT_JOB -> EVCC_PT_PLAN), then DCMD_EVCC_SET_PLAN.
 * The planner runs at priority 10, below evccd and cp-hal (40), so a slow or
 * busy planner can never delay a charging session; evccd's deadline timer
 * decides whether a plan is still useful.
 *
 * Usage: planner --host H [--port N] [--timeout-ms N] [--delay-ms N]
 *   --host        model bridge host (required)
 *   --port        bridge port (default EVCC_BRIDGE_PORT, 15119)
 *   --timeout-ms  bound on one bridge exchange (default 20000)
 *   --delay-ms    wait this long before posting each plan (demo of a late plan)
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <sched.h>
#include <signal.h>
#include <stdarg.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <devctl.h>
#include <sys/slog2.h>

#include "evcc_devctl.h"

/* Longer than any deadline evccd accepts, so a slow model shows up as a late
 * plan (ETIME, logged) rather than as a bridge timeout. */
#define DEFAULT_TIMEOUT_MS 20000
/* Pause before retrying after an unexpected GET_JOB error, so a broken evccd
 * does not turn the planner into a busy loop. */
#define RETRY_PAUSE_MS 1000
#define LOG_LINE_MAX 256

static volatile sig_atomic_t g_term;
static slog2_buffer_t g_log;
static int g_log_ok;

static void log_line(const char *fmt, ...) __attribute__((format(printf, 1, 2)));
static void log_line(const char *fmt, ...)
{
    char line[LOG_LINE_MAX];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(line, sizeof line, fmt, ap);
    va_end(ap);
    if (g_log_ok) slog2f(g_log, 0, SLOG2_INFO, "%s", line);
    fprintf(stderr, "planner: %s\n", line);
}

static void on_term(int sig)
{
    (void)sig;
    g_term = 1;
}

static void sleep_ms(unsigned ms)
{
    struct timespec ts = {.tv_sec = (time_t)(ms / 1000u), .tv_nsec = (long)(ms % 1000u) * 1000000L};
    nanosleep(&ts, NULL); /* a signal cuts it short; the loop then checks g_term */
}

static void slog_register(void)
{
    slog2_buffer_set_config_t cfg;
    memset(&cfg, 0, sizeof cfg);
    cfg.buffer_set_name = "planner";
    cfg.num_buffers = 1;
    cfg.verbosity_level = SLOG2_INFO;
    cfg.buffer_config[0].buffer_name = "planner";
    cfg.buffer_config[0].num_pages = 2; /* 8 KB: a few lines per job */
    if (slog2_register(&cfg, &g_log, 0) == -1) {
        fprintf(stderr, "planner: slog2_register: %s; logging to stderr only\n", strerror(errno));
        return;
    }
    g_log_ok = 1;
}

static int parse_uint(const char *s, unsigned long max, unsigned long *out)
{
    char *end;
    errno = 0;
    unsigned long v = strtoul(s, &end, 10);
    if (errno || end == s || *end || v > max) return -1;
    *out = v;
    return 0;
}

static void usage(void)
{
    fprintf(stderr, "usage: planner --host H [--port N] [--timeout-ms N] [--delay-ms N]\n");
}

int main(int argc, char **argv)
{
    const char *host = NULL;
    unsigned long port = EVCC_BRIDGE_PORT, timeout_ms = DEFAULT_TIMEOUT_MS, delay_ms = 0;
    for (int i = 1; i < argc; i += 2) { /* every option takes one value */
        const char *a = argv[i];
        const char *v = i + 1 < argc ? argv[i + 1] : NULL;
        int bad = !v;
        if (!bad && strcmp(a, "--host") == 0) host = v;
        else if (!bad && strcmp(a, "--port") == 0) bad = parse_uint(v, 65535, &port) || port == 0;
        else if (!bad && strcmp(a, "--timeout-ms") == 0) bad = parse_uint(v, 600000, &timeout_ms) || timeout_ms == 0;
        else if (!bad && strcmp(a, "--delay-ms") == 0) bad = parse_uint(v, 600000, &delay_ms);
        else bad = 1;
        if (bad) {
            usage();
            return 2;
        }
    }
    if (!host) {
        usage();
        return 2;
    }

    slog_register();

    struct sched_param sp = {.sched_priority = EVCC_PRIO_PLANNER};
    int rc = pthread_setschedparam(pthread_self(), SCHED_RR, &sp);
    if (rc != EOK) log_line("could not set priority %d: %s", EVCC_PRIO_PLANNER, strerror(rc));

    /* No SA_RESTART: SIGTERM must interrupt the blocked GET_JOB. evccd then
     * gets the unblock pulse and answers EINTR, and we exit. */
    struct sigaction sa;
    memset(&sa, 0, sizeof sa);
    sa.sa_handler = on_term;
    sigemptyset(&sa.sa_mask);
    sigaction(SIGTERM, &sa, NULL);
    sigaction(SIGINT, &sa, NULL);

    int fd = open(EVCC_DEV_PATH, O_RDWR);
    if (fd == -1) {
        log_line("%s: %s (start evccd first)", EVCC_DEV_PATH, strerror(errno));
        return 1;
    }
    log_line("ready: bridge %s:%lu, timeout %lu ms, delay %lu ms", host, port, timeout_ms, delay_ms);

    static evcc_job_msg job;
    static evcc_plan_msg plan;
    static char resp[EVCC_PLAN_TEXT_MAX + 1]; /* +1: evcc_net_exchange adds a NUL */
    while (!g_term) {
        /* devctl() returns the error number itself, not -1 and errno. */
        rc = devctl(fd, DCMD_EVCC_GET_JOB, &job, sizeof job, NULL);
        if (rc == EINTR) {
            if (g_term) break;
            log_line("GET_JOB interrupted, retrying");
            continue;
        }
        if (rc == EBUSY) {
            log_line("GET_JOB: another planner is already waiting");
            sleep_ms(RETRY_PAUSE_MS);
            continue;
        }
        if (rc != EOK) {
            log_line("GET_JOB: %s", strerror(rc));
            sleep_ms(RETRY_PAUSE_MS);
            continue;
        }
        if (job.len > sizeof job.text) {
            log_line("job length %u is too long, skipped", (unsigned)job.len);
            continue;
        }
        uint32_t epoch = 0;
        if (evcc_job_epoch(job.text, job.len, &epoch) != 0) {
            log_line("job has no epoch, skipped");
            continue;
        }
        if (epoch != job.epoch) log_line("job text epoch %u differs from header %u", (unsigned)epoch,
                                         (unsigned)job.epoch);
        log_line("job %u: asking %s", (unsigned)epoch, host);

        uint16_t rtype = 0;
        size_t rlen = 0;
        if (evcc_net_exchange(host, (uint16_t)port, EVCC_PT_JOB, job.text, job.len, &rtype, resp, sizeof resp,
                              &rlen, (int)timeout_ms) != 0) {
            log_line("job %u: bridge exchange failed: %s; no plan posted", (unsigned)epoch, strerror(errno));
            continue;
        }
        if (rtype == EVCC_PT_ERROR) {
            log_line("job %u: bridge error: %s; no plan posted", (unsigned)epoch, resp);
            continue;
        }
        if (rtype != EVCC_PT_PLAN) {
            log_line("job %u: unexpected reply type 0x%04x; no plan posted", (unsigned)epoch, (unsigned)rtype);
            continue;
        }

        if (delay_ms) {
            log_line("job %u: holding the plan %lu ms", (unsigned)epoch, delay_ms);
            sleep_ms((unsigned)delay_ms);
            if (g_term) break;
        }
        plan.epoch = epoch;
        plan.len = (uint32_t)rlen; /* rlen < sizeof resp, so it fits plan.text */
        memcpy(plan.text, resp, rlen);
        rc = devctl(fd, DCMD_EVCC_SET_PLAN, &plan, offsetof(evcc_plan_msg, text) + rlen, NULL);
        if (rc == EOK) log_line("plan %u posted", (unsigned)epoch);
        else if (rc == ETIME) log_line("plan %u late: evccd used the table", (unsigned)epoch);
        else if (rc == EINVAL) log_line("plan %u rejected by evccd (EINVAL): bad plan text", (unsigned)epoch);
        else log_line("plan %u: SET_PLAN: %s", (unsigned)epoch, strerror(rc));
    }
    log_line("stopping");
    close(fd);
    return 0;
}
