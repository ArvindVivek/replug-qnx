/*
 * evcc_demo: the Mac twin of evccd + planner + cp-hal in one process.
 *
 * It drives the same state machine (target/evcc/evcc_state.c) evccd runs on
 * QNX, talks to the same simulator and host bridge over TCP, and prints the
 * same log lines. The only differences from the QNX build: no resource
 * managers or pulses, and no real sleeping (the dwell is only logged).
 *
 *   evcc_demo --config FILE [--history FILE] [--history-out FILE]
 *             [--sim-host H] [--sim-port N] [--bridge-host H] [--bridge-port N]
 *             [--no-planner] [--date YYYY-MM-DD]
 *
 * Exit codes: 0 episode finished, 2 usage or config error, 3 cp-hal error.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#define _POSIX_C_SOURCE 200809L

#include "../evcc/evcc.h"

#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* cp-hal's budget for one simulated session round trip. The simulator
 * answers in well under a second; 5 s only catches a hung host. */
#define SIM_TIMEOUT_MS 5000
/* evcc.conf is ~15 short lines; 8 KB leaves room for generous comments. */
#define CONFIG_MAX 8192u
/* Only the tail of a history file matters (the last EVCC_HISTORY_LINES
 * lines); 16 KB holds many more lines than that at EVCC_LINE_MAX each. */
#define HISTORY_TAIL_MAX 16384u
/* The planner's client id in the state machine (the QNX rcvid stand-in). */
#define PLANNER_RCVID 1L

typedef struct {
    const char *config;
    const char *history;
    const char *history_out;
    const char *sim_host;
    unsigned sim_port;
    const char *bridge_host;
    unsigned bridge_port;
    int no_planner;
    const char *date;
} options;

static void usage(void)
{
    fprintf(stderr,
            "usage: evcc_demo --config FILE [--history FILE] [--history-out FILE]\n"
            "                 [--sim-host H] [--sim-port N] [--bridge-host H] [--bridge-port N]\n"
            "                 [--no-planner] [--date YYYY-MM-DD]\n");
}

static int parse_port(const char *s, unsigned *out)
{
    char *end = NULL;
    long v = strtol(s, &end, 10);
    if (end == s || *end != '\0' || v < 1 || v > 65535) {
        return -1;
    }
    *out = (unsigned)v;
    return 0;
}

static int date_ok(const char *d)
{
    if (strlen(d) != 10 || d[4] != '-' || d[7] != '-') {
        return 0;
    }
    for (int i = 0; i < 10; ++i) {
        if (i != 4 && i != 7 && (d[i] < '0' || d[i] > '9')) {
            return 0;
        }
    }
    return 1;
}

static int parse_args(int argc, char **argv, options *o)
{
    o->config = NULL;
    o->history = NULL;
    o->history_out = NULL;
    o->sim_host = "127.0.0.1";
    o->sim_port = EVCC_SIM_PORT;
    o->bridge_host = "127.0.0.1";
    o->bridge_port = EVCC_BRIDGE_PORT;
    o->no_planner = 0;
    o->date = "2026-12-01";
    for (int i = 1; i < argc; ++i) {
        const char *a = argv[i];
        const char *v = (i + 1 < argc) ? argv[i + 1] : NULL;
        if (strcmp(a, "--no-planner") == 0) {
            o->no_planner = 1;
            continue;
        }
        if (v == NULL) {
            return -1;
        }
        if (strcmp(a, "--config") == 0) {
            o->config = v;
        } else if (strcmp(a, "--history") == 0) {
            o->history = v;
        } else if (strcmp(a, "--history-out") == 0) {
            o->history_out = v;
        } else if (strcmp(a, "--sim-host") == 0) {
            o->sim_host = v;
        } else if (strcmp(a, "--sim-port") == 0) {
            if (parse_port(v, &o->sim_port) != 0) return -1;
        } else if (strcmp(a, "--bridge-host") == 0) {
            o->bridge_host = v;
        } else if (strcmp(a, "--bridge-port") == 0) {
            if (parse_port(v, &o->bridge_port) != 0) return -1;
        } else if (strcmp(a, "--date") == 0) {
            if (!date_ok(v)) return -1;
            o->date = v;
        } else {
            return -1;
        }
        ++i;
    }
    return o->config != NULL ? 0 : -1;
}

/* Read up to cap - 1 bytes of a file (its tail when tail is set). -1 on error. */
static long read_file(const char *path, char *buf, size_t cap, int tail)
{
    FILE *f = fopen(path, "rb");
    if (f == NULL) {
        return -1;
    }
    if (tail && fseek(f, 0, SEEK_END) == 0) {
        long size = ftell(f);
        long start = size > (long)(cap - 1) ? size - (long)(cap - 1) : 0;
        fseek(f, start, SEEK_SET);
    }
    size_t n = fread(buf, 1, cap - 1, f);
    int too_big = !tail && n == cap - 1 && fgetc(f) != EOF;
    int bad = ferror(f);
    fclose(f);
    if (bad || too_big) {
        return -1;
    }
    buf[n] = '\0';
    return (long)n;
}

/* Print what evccd would log and append the history lines. */
static void emit(const evcc_out *out, const options *o)
{
    const char *p = out->log;
    while (*p) {
        const char *nl = strchr(p, '\n');
        size_t n = nl ? (size_t)(nl - p) : strlen(p);
        printf("evccd: %.*s\n", (int)n, p);
        p += n + (nl ? 1 : 0);
    }
    p = out->history_text;
    while (*p) {
        const char *nl = strchr(p, '\n');
        size_t n = nl ? (size_t)(nl - p) : strlen(p);
        printf("history: %s %.*s\n", o->date, (int)n, p);
        if (o->history_out != NULL) {
            FILE *f = fopen(o->history_out, "ab");
            if (f != NULL) {
                fprintf(f, "%s %.*s\n", o->date, (int)n, p);
                fclose(f);
            } else {
                fprintf(stderr, "evcc_demo: cannot append to %s: %s\n", o->history_out,
                        strerror(errno));
            }
        }
        p += n + (nl ? 1 : 0);
    }
    fflush(stdout);
}

static int unreachable_errno(int e)
{
    return e == ECONNREFUSED || e == EHOSTUNREACH || e == ENETUNREACH || e == EADDRNOTAVAIL ||
           e == ECONNRESET;
}

/* Play the planner for the job that is ready: hand it to the host bridge and
 * feed the reply (or its absence) back as SET_PLAN or the deadline. */
static evcc_out run_planner(evcc_state *s, const options *o)
{
    evcc_out out = evcc_on_get_job(s, PLANNER_RCVID);
    emit(&out, o);
    uint32_t epoch = s->epoch;
    size_t job_len = 0;
    const char *job = evcc_job_text(s, &job_len);
    printf("planner: job %lu sent to host\n", (unsigned long)epoch);
    fflush(stdout);

    int timeout = (int)s->cfg.deadline_ms;
    if (o->no_planner) {
        printf("planner: no plan within %d ms\n", timeout);
        return evcc_on_deadline(s, epoch);
    }

    static char reply[EVCC_PLAN_TEXT_MAX + 1];
    uint16_t rtype = 0;
    size_t rlen = 0;
    /* Mac twin: when the host answers early with an error (or cannot be
     * reached), the deadline is applied at once instead of waiting it out.
     * On QNX the planner just reports the error and evccd's timer fires. */
    if (evcc_net_exchange(o->bridge_host, (uint16_t)o->bridge_port, EVCC_PT_JOB, job, job_len,
                          &rtype, reply, sizeof reply, &rlen, timeout) != 0) {
        int e = errno;
        if (e == ETIMEDOUT) {
            printf("planner: no plan within %d ms\n", timeout);
        } else if (unreachable_errno(e)) {
            printf("planner: host unreachable\n");
        } else {
            printf("planner: host error: %s\n", strerror(e));
        }
        return evcc_on_deadline(s, epoch);
    }
    if (rtype == EVCC_PT_PLAN) {
        printf("planner: plan %lu received\n", (unsigned long)epoch);
        return evcc_on_set_plan(s, PLANNER_RCVID, epoch, reply, rlen);
    }
    if (rtype == EVCC_PT_ERROR) {
        size_t n = rlen;
        while (n > 0 && (reply[n - 1] == '\n' || reply[n - 1] == '\r')) {
            --n;
        }
        printf("planner: host error: %.*s\n", (int)n, reply);
    } else {
        printf("planner: host error: unexpected frame type 0x%04X\n", (unsigned)rtype);
    }
    return evcc_on_deadline(s, epoch);
}

int main(int argc, char **argv)
{
    options o;
    if (parse_args(argc, argv, &o) != 0) {
        usage();
        return 2;
    }

    static char text[CONFIG_MAX];
    if (read_file(o.config, text, sizeof text, 0) < 0) {
        fprintf(stderr, "evcc_demo: cannot read config %s\n", o.config);
        return 2;
    }
    evcc_config cfg;
    char err[128];
    if (evcc_config_parse(text, strlen(text), &cfg, err, sizeof err) != 0) {
        fprintf(stderr, "evcc_demo: %s: %s\n", o.config, err);
        return 2;
    }

    static evcc_state s;
    static evcc_result r;
    static char req[EVCC_REQ_MAX];
    static char resp[EVCC_RESULT_MAX + 1];
    static char hist[HISTORY_TAIL_MAX];
    evcc_init(&s, &cfg);

    rp_source last_source = RP_SRC_NONE;
    int last_ok = 0;
    int history_loaded = 0;

    evcc_out out = evcc_plug_in(&s);
    emit(&out, &o);
    while (out.start_attempt) {
        /* No real sleep: the wait (out.wait_ms) was logged as "retry in". */
        out = evcc_begin_attempt(&s);
        emit(&out, &o);

        int n = evcc_session_request(&s, req, sizeof req);
        if (n < 0) {
            printf("cp-hal: request does not fit\n");
            return 3;
        }
        uint16_t rtype = 0;
        size_t rlen = 0;
        if (evcc_net_exchange(o.sim_host, (uint16_t)o.sim_port, EVCC_PT_SIM_TEXT, req, (size_t)n,
                              &rtype, resp, sizeof resp, &rlen, SIM_TIMEOUT_MS) != 0) {
            printf("cp-hal: %s\n", strerror(errno));
            return 3;
        }
        if (rtype != EVCC_PT_SIM_TEXT) {
            printf("cp-hal: unexpected frame type 0x%04X\n", (unsigned)rtype);
            return 3;
        }
        int rc = evcc_result_parse(resp, rlen, &r, err, sizeof err);
        if (rc != 0) {
            printf("cp-hal: %s\n", err);
            return 3;
        }
        if (!history_loaded && o.history != NULL) {
            long hn = read_file(o.history, hist, sizeof hist, 1);
            if (hn > 0) {
                evcc_load_history(&s, hist, (size_t)hn);
            }
            history_loaded = 1;
        }
        last_ok = r.ok;
        out = evcc_on_result(&s, &r);
        emit(&out, &o);

        if (s.job_ready && !s.job_out) {
            out = run_planner(&s, &o);
            emit(&out, &o);
        }
        if (out.decided) {
            last_source = s.decision.source;
        }
    }

    printf("RESULT source=%s ok=%d attempts=%u\n", rp_source_name(last_source), last_ok ? 1 : 0,
           (unsigned)s.attempts);
    return 0;
}
