/*
 * The evccd state machine: one plug-in episode at a time, fed events by the
 * QNX shell (target/qnx/evccd.c) or the Mac twin (target/tools/evcc_demo.c).
 * It never blocks and never reads a clock; see the comment block in evcc.h
 * for the event table, the context rules and the exact log lines.
 *
 * Plain C11, no OS calls.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include "evcc.h"

#include <errno.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

/* One formatted log line before the '\n': a "stop:" line carries the full
 * driver message (RP_MSG_MAX) plus a short prefix, and a plan parse error
 * is at most ~60 bytes, so this holds every line evcc_state writes. */
#define LOG_LINE_MAX (RP_MSG_MAX + 64u)

/* ---- small helpers -------------------------------------------------------- */

static evcc_out out_new(void)
{
    evcc_out o;
    memset(&o, 0, sizeof o);
    return o;
}

/* Append one line plus '\n' to a NUL-terminated buffer; a line that does
 * not fit is dropped so the buffer always holds whole lines. */
static void append_line(char *dst, size_t cap, const char *line)
{
    size_t used = strlen(dst);
    size_t n = strlen(line);
    if (used + n + 2 > cap) {
        return;
    }
    memcpy(dst + used, line, n);
    dst[used + n] = '\n';
    dst[used + n + 1] = '\0';
}

static void out_log(evcc_out *o, const char *fmt, ...)
{
    char line[LOG_LINE_MAX];
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(line, sizeof line, fmt, ap);
    va_end(ap);
    append_line(o->log, sizeof o->log, line);
}

static const char *auth_name(rp_auth a)
{
    return a == RP_AUTH_PNC ? "pnc" : "eim";
}

static uint32_t sat_add(uint32_t a, uint32_t b)
{
    return (a > UINT32_MAX - b) ? UINT32_MAX : a + b;
}

/* protocol,tls,auth,slac_dwell_ms,timeout_pct,current_cap_pct: the history
 * "settings=" tuple and the context "failed=" value use the same order. */
static void settings_csv(const rp_plan *p, char *buf, size_t cap)
{
    snprintf(buf, cap, "%s,%u,%s,%u,%u,%u", rp_proto_name(p->protocol), (unsigned)p->tls,
             auth_name(p->auth), (unsigned)p->slac_dwell_ms, (unsigned)p->timeout_pct,
             (unsigned)p->current_cap_pct);
}

static void out_history(evcc_out *o, int row, const rp_plan *settings, const char *next_retry)
{
    char csv[64];
    char line[EVCC_LINE_MAX];
    settings_csv(settings, csv, sizeof csv);
    snprintf(line, sizeof line, "row=%d settings=%s next_retry=%s", row, csv, next_retry);
    append_line(o->history_text, sizeof o->history_text, line);
}

/* A bounded string builder: once something does not fit, it stays full. */
typedef struct {
    char *buf;
    size_t cap;
    size_t used;
    int full;
} sbuf;

static void sb_printf(sbuf *b, const char *fmt, ...)
{
    if (b->full) {
        return;
    }
    va_list ap;
    va_start(ap, fmt);
    int n = vsnprintf(b->buf + b->used, b->cap - b->used, fmt, ap);
    va_end(ap);
    if (n < 0 || (size_t)n >= b->cap - b->used) {
        b->full = 1;
        b->buf[b->used] = '\0';
        return;
    }
    b->used += (size_t)n;
}

/* Comma-separated, highest protocol first; empty for an empty mask. */
static void sb_proto_list(sbuf *b, uint8_t mask)
{
    int first = 1;
    for (int p = RP_PROTO_COUNT - 1; p >= 0; --p) {
        if (mask & RP_PROTO_BIT(p)) {
            sb_printf(b, "%s%s", first ? "" : ",", rp_proto_name((rp_proto)p));
            first = 0;
        }
    }
}

/* The failure context in exactly the rp_ctx_parse format, keys in the order
 * host/core/rp-tool.ts ctxText() writes them. */
static void sb_ctx(sbuf *b, const rp_ctx *c)
{
    char csv[64];
    sb_printf(b, "evse_type=%s\n", c->evse_type == RP_EVSE_AC ? "ac" : "dc");
    sb_printf(b, "ev_protocols=");
    sb_proto_list(b, c->ev_protocols);
    sb_printf(b, "\nevse_bad_protocols=");
    sb_proto_list(b, c->evse_bad_protocols);
    sb_printf(b, "\nev_pnc=%u\n", (unsigned)c->ev_pnc_capable);
    sb_printf(b, "attempt=%u\nmax_attempts=%u\nsame_reason_count=%u\nhard_exit=%u\n",
              (unsigned)c->attempt, (unsigned)c->max_attempts, (unsigned)c->same_reason_count,
              (unsigned)c->hard_exit);
    sb_printf(b, "failure_row=%d\nelapsed_ms=%lu\nsession_budget_ms=%lu\n", c->failure_row,
              (unsigned long)c->elapsed_ms, (unsigned long)c->session_budget_ms);
    sb_printf(b, "prev.protocol=%s\nprev.tls=%u\nprev.auth=%s\nprev.slac_dwell_ms=%u\n"
              "prev.timeout_pct=%u\nprev.current_cap_pct=%u\n",
              rp_proto_name(c->prev.protocol), (unsigned)c->prev.tls, auth_name(c->prev.auth),
              (unsigned)c->prev.slac_dwell_ms, (unsigned)c->prev.timeout_pct,
              (unsigned)c->prev.current_cap_pct);
    for (size_t i = 0; i < c->failed_count && i < RP_MAX_FAILED; ++i) {
        settings_csv(&c->failed[i], csv, sizeof csv);
        sb_printf(b, "failed=%s\n", csv);
    }
}

/* Build the job for the failure just recorded in s->ctx. The worst case of
 * every section at its limit (32 x 200 B trace + 8 x 200 B history + context
 * + table) is slightly over EVCC_JOB_MAX; if that ever happens the oldest
 * history lines go first, then the oldest trace lines. */
static void build_job(evcc_state *s, const evcc_result *r)
{
    char table[EVCC_PLAN_TEXT_MAX];
    table[0] = '\0';
    rp_plan tp;
    if (rp_table_plan(&s->ctx, s->cfg.variant, &tp) == RP_OK &&
        rp_plan_format(&tp, table, sizeof table) < 0) {
        table[0] = '\0';
    }

    size_t hist_skip = 0;
    size_t trace_skip = 0;
    for (;;) {
        sbuf b = { s->job, sizeof s->job, 0, 0 };
        s->job[0] = '\0';
        sb_printf(&b, "epoch=%lu\nevse_id=%s\n[context]\n", (unsigned long)s->epoch, s->evse_id);
        sb_ctx(&b, &s->ctx);
        sb_printf(&b, "[trace]\n");
        for (size_t i = trace_skip; i < r->trace_count && i < EVCC_TRACE_LINES; ++i) {
            sb_printf(&b, "%s\n", r->trace[i]);
        }
        sb_printf(&b, "[history]\n");
        for (size_t i = hist_skip; i < s->history_count; ++i) {
            sb_printf(&b, "%s\n", s->history[i]);
        }
        sb_printf(&b, "[table]\n%s", table);
        if (!b.full) {
            s->job_len = b.used;
            return;
        }
        if (hist_skip < s->history_count) {
            ++hist_skip;
        } else if (trace_skip < r->trace_count) {
            ++trace_skip;
        } else {
            s->job[0] = '\0'; /* cannot happen: the fixed part is far below the cap */
            s->job_len = 0;
            return;
        }
    }
}

static void finish(evcc_state *s, evcc_out *o)
{
    s->phase = EVCC_PHASE_IDLE;
    s->job_ready = 0;
    s->job_out = 0;
    o->done = 1;
}

/* Run rp_decide() on the current failure and act on the result. */
static void decide(evcc_state *s, evcc_out *o, rp_ai_status status, const rp_plan *ai_plan)
{
    rp_decision d = rp_decide(&s->ctx, s->cfg.variant, status, ai_plan);
    s->decision = d;
    s->job_ready = 0;
    s->job_out = 0;
    o->decided = 1;

    /* As rp_tool decide prints it. */
    const char *ai_v = "NOT_JUDGED";
    if (status == RP_AI_INVALID) {
        ai_v = "PARSE_ERROR";
    } else if (status == RP_AI_ON_TIME && d.verdict == RP_OK) {
        ai_v = rp_verdict_name(d.ai_verdict);
    }
    out_log(o, "decision %lu: source=%s verdict=%s ai_verdict=%s", (unsigned long)s->epoch,
            rp_source_name(d.source), rp_verdict_name(d.verdict), ai_v);

    if (d.source == RP_SRC_NONE) {
        out_log(o, "no retry: %s", rp_verdict_name(d.verdict));
        out_history(o, s->ctx.failure_row, &s->ctx.prev, "none");
        finish(s, o);
        return;
    }
    if (d.plan.give_up) {
        out_log(o, "stop: %s", d.plan.driver_message);
        out_history(o, s->ctx.failure_row, &s->ctx.prev, "none");
        finish(s, o);
        return;
    }
    s->plan = d.plan;
    s->phase = EVCC_PHASE_DWELL;
    o->start_attempt = 1;
    o->wait_ms = d.plan.slac_dwell_ms;
    out_log(o, "retry in %lu ms", (unsigned long)o->wait_ms);
}

/* ---- public API ----------------------------------------------------------- */

void evcc_init(evcc_state *s, const evcc_config *cfg)
{
    memset(s, 0, sizeof *s);
    s->cfg = *cfg;
    s->cfg.first.give_up = 0;
    s->cfg.first.driver_message[0] = '\0';
    s->phase = EVCC_PHASE_IDLE;
    s->plan = s->cfg.first;
}

void evcc_load_history(evcc_state *s, const char *text, size_t len)
{
    s->history_count = 0;
    const char *p = text;
    const char *end = text + len;
    while (p < end) {
        const char *le = memchr(p, '\n', (size_t)(end - p));
        if (le == NULL) {
            le = end;
        }
        const char *lend = le;
        if (lend > p && lend[-1] == '\r') {
            --lend;
        }
        size_t n = (size_t)(lend - p);
        /* Lines that would not fit EVCC_LINE_MAX (with the '\n') are not ours: skip. */
        if (n > 0 && n < EVCC_LINE_MAX && memchr(p, '\0', n) == NULL) {
            if (s->history_count == EVCC_HISTORY_LINES) {
                memmove(s->history[0], s->history[1], sizeof s->history[0] * (EVCC_HISTORY_LINES - 1));
                --s->history_count;
            }
            memcpy(s->history[s->history_count], p, n);
            s->history[s->history_count][n] = '\0';
            ++s->history_count;
        }
        p = (le < end) ? le + 1 : end;
    }
}

evcc_out evcc_plug_in(evcc_state *s)
{
    evcc_out o = out_new();
    if (s->phase != EVCC_PHASE_IDLE) {
        out_log(&o, "plug-in ignored: episode running");
        return o;
    }
    /* The epoch is NOT reset: it stays unique for the process lifetime, so a
     * deadline pulse or plan left over from an earlier episode is ignored. */
    s->attempts = 0;
    memset(&s->ctx, 0, sizeof s->ctx);
    memset(&s->decision, 0, sizeof s->decision);
    s->last_row = 0;
    s->evse_id[0] = '\0';
    s->job_ready = 0;
    s->job_out = 0;
    s->job_len = 0;
    s->job[0] = '\0';
    s->plan = s->cfg.first;
    s->phase = EVCC_PHASE_DWELL;
    o.start_attempt = 1;
    o.wait_ms = 0;
    return o;
}

evcc_out evcc_begin_attempt(evcc_state *s)
{
    evcc_out o = out_new();
    if (s->phase != EVCC_PHASE_DWELL) {
        out_log(&o, "attempt ignored: none pending");
        return o;
    }
    if (s->attempts < UINT8_MAX) {
        ++s->attempts;
    }
    s->phase = EVCC_PHASE_SESSION;
    out_log(&o, "attempt %u: protocol=%s tls=%u auth=%s dwell_ms=%u timeout_pct=%u cap_pct=%u",
            (unsigned)s->attempts, rp_proto_name(s->plan.protocol), (unsigned)s->plan.tls,
            auth_name(s->plan.auth), (unsigned)s->plan.slac_dwell_ms,
            (unsigned)s->plan.timeout_pct, (unsigned)s->plan.current_cap_pct);
    return o;
}

evcc_out evcc_on_result(evcc_state *s, const evcc_result *r)
{
    evcc_out o = out_new();
    if (s->phase != EVCC_PHASE_SESSION) {
        out_log(&o, "result ignored: no attempt running");
        return o;
    }
    memcpy(s->evse_id, r->evse_id, sizeof s->evse_id);
    s->evse_id[EVCC_EVSE_ID_MAX] = '\0';
    unsigned n = s->attempts;
    /* Every attempt after the first was a retry of the previous failure,
     * whose history line is written now that its outcome is known. */
    int retried = n > 1;

    if (r->ok) {
        if (retried) {
            out_history(&o, s->last_row, &s->ctx.prev, "ok");
        }
        int amps = r->delivered_a;
        if (amps < 0) {
            amps = (int)((unsigned)s->cfg.ev_request_a * s->plan.current_cap_pct / 100u);
        }
        out_log(&o, "attempt %u ok: charging at %d A", n, amps);
        finish(s, &o);
        return o;
    }
    if (r->gave_up) {
        /* Not reached in practice: evccd never starts an attempt with a
         * give_up plan. Treat it as the end of the episode. */
        if (retried) {
            out_history(&o, s->last_row, &s->ctx.prev, "none");
        }
        out_log(&o, "attempt %u gave up", n);
        finish(s, &o);
        return o;
    }

    if (retried) {
        out_history(&o, s->last_row, &s->ctx.prev, "failed");
    }
    const rp_row *row = rp_row_get(r->row);
    out_log(&o, "attempt %u failed: row %d %s%s", n, r->row, row ? row->name : "unknown",
            r->hard_exit ? ", hard exit" : "");

    rp_ctx c;
    memset(&c, 0, sizeof c);
    c.evse_type = r->evse_type;
    c.ev_protocols = s->cfg.ev_protocols;
    c.evse_bad_protocols = 0;
    c.ev_pnc_capable = s->cfg.ev_pnc;
    c.attempt = (uint8_t)(n - 1);
    c.max_attempts = s->cfg.max_attempts;
    c.same_reason_count = 1;
    if (retried && r->row == s->last_row && s->ctx.same_reason_count < UINT8_MAX) {
        c.same_reason_count = (uint8_t)(s->ctx.same_reason_count + 1);
    }
    c.hard_exit = r->hard_exit;
    c.failure_row = r->row;
    /* Episode time: everything up to the previous failure, the dwell served
     * before this attempt, and this attempt. */
    c.elapsed_ms = retried ? sat_add(s->ctx.elapsed_ms, s->plan.slac_dwell_ms) : 0;
    c.elapsed_ms = sat_add(c.elapsed_ms, r->elapsed_ms);
    c.session_budget_ms = s->cfg.session_budget_ms;
    c.prev = s->plan;
    c.prev.give_up = 0;
    c.prev.driver_message[0] = '\0';
    if (retried) {
        memcpy(c.failed, s->ctx.failed, sizeof c.failed);
        c.failed_count = s->ctx.failed_count;
    }
    if (c.failed_count == RP_MAX_FAILED) {
        memmove(&c.failed[0], &c.failed[1], sizeof c.failed[0] * (RP_MAX_FAILED - 1));
        --c.failed_count;
    }
    c.failed[c.failed_count++] = c.prev;
    s->ctx = c;
    s->last_row = r->row;

    rp_verdict gate = rp_retry_allowed(&s->ctx);
    if (gate != RP_OK) {
        out_log(&o, "no retry: %s", rp_verdict_name(gate));
        out_history(&o, r->row, &s->ctx.prev, "none");
        finish(s, &o);
        return o;
    }

    ++s->epoch;
    if (s->epoch == 0) {
        s->epoch = 1; /* 0 means "none"; skip it on wraparound */
    }
    build_job(s, r);
    s->job_ready = 1;
    s->job_out = 0;
    s->phase = EVCC_PHASE_PLANNING;
    o.timer = EVCC_TIMER_ARM;
    o.timer_ms = s->cfg.deadline_ms;
    o.timer_epoch = s->epoch;
    out_log(&o, "job %lu ready: deadline %lu ms", (unsigned long)s->epoch,
            (unsigned long)s->cfg.deadline_ms);
    if (s->waiter != 0) {
        o.reply = EVCC_REPLY_JOB;
        o.rcvid = s->waiter;
        s->waiter = 0;
        s->job_out = 1;
        out_log(&o, "job %lu sent to planner", (unsigned long)s->epoch);
    }
    return o;
}

evcc_out evcc_on_get_job(evcc_state *s, long rcvid)
{
    evcc_out o = out_new();
    if (rcvid == 0) {
        return o;
    }
    o.rcvid = rcvid;
    if (s->job_ready && !s->job_out) {
        o.reply = EVCC_REPLY_JOB;
        s->job_out = 1;
        out_log(&o, "job %lu sent to planner", (unsigned long)s->epoch);
    } else if (s->waiter != 0) {
        o.reply = EVCC_REPLY_ERROR;
        o.err = EBUSY;
    } else {
        o.reply = EVCC_REPLY_BLOCK;
        s->waiter = rcvid;
    }
    return o;
}

evcc_out evcc_on_set_plan(evcc_state *s, long rcvid, uint32_t epoch, const char *text, size_t len)
{
    evcc_out o = out_new();
    o.rcvid = rcvid;
    if (s->phase != EVCC_PHASE_PLANNING || epoch != s->epoch) {
        o.reply = EVCC_REPLY_ERROR;
        o.err = ETIME;
        out_log(&o, "plan %lu refused: late", (unsigned long)epoch);
        return o;
    }
    rp_plan p;
    char err[96];
    err[0] = '\0';
    o.timer = EVCC_TIMER_DISARM;
    if (rp_plan_parse(text, len, &p, err, sizeof err) != 0) {
        o.reply = EVCC_REPLY_ERROR;
        o.err = EINVAL;
        out_log(&o, "plan %lu refused: %s", (unsigned long)epoch, err);
        decide(s, &o, RP_AI_INVALID, NULL);
        return o;
    }
    o.reply = EVCC_REPLY_OK;
    decide(s, &o, RP_AI_ON_TIME, &p);
    return o;
}

evcc_out evcc_on_deadline(evcc_state *s, uint32_t epoch)
{
    evcc_out o = out_new();
    if (s->phase != EVCC_PHASE_PLANNING || epoch != s->epoch) {
        return o; /* a stale pulse from an earlier failure: ignore */
    }
    out_log(&o, "AI late, using table");
    decide(s, &o, RP_AI_LATE, NULL);
    return o;
}

evcc_out evcc_on_unblock(evcc_state *s, long rcvid)
{
    evcc_out o = out_new();
    if (rcvid != 0 && rcvid == s->waiter) {
        o.reply = EVCC_REPLY_ERROR;
        o.rcvid = rcvid;
        o.err = EINTR;
        s->waiter = 0;
        out_log(&o, "planner unblocked: EINTR");
    }
    return o;
}

const char *evcc_job_text(const evcc_state *s, size_t *len)
{
    if (!s->job_ready) {
        *len = 0;
        return "";
    }
    *len = s->job_len;
    return s->job;
}

int evcc_session_request(const evcc_state *s, char *buf, size_t cap)
{
    return evcc_request_format(&s->cfg, &s->plan, buf, cap);
}
