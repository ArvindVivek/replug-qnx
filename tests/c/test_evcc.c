/*
 * Unit tests for the evcc layer: text formats, the evccd state machine and
 * the V2GTP/TCP exchange. Plain C11 plus POSIX threads and sockets for the
 * loopback tests. Each CHECK counts, and the run prints "N/M checks passed"
 * and exits non-zero on any failure.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#define _POSIX_C_SOURCE 200809L

#include "../../target/evcc/evcc.h"

#include <arpa/inet.h>
#include <errno.h>
#include <netinet/in.h>
#include <pthread.h>
#include <stdio.h>
#include <string.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

static int g_total;
static int g_failed;

#define CHECK(cond)                                                                   \
    do {                                                                              \
        ++g_total;                                                                    \
        if (!(cond)) {                                                                \
            ++g_failed;                                                               \
            fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond);           \
        }                                                                             \
    } while (0)

#define CHECK_STR(got, want)                                                          \
    do {                                                                              \
        const char *g_ = (got);                                                       \
        const char *w_ = (want);                                                      \
        ++g_total;                                                                    \
        if (strcmp(g_, w_) != 0) {                                                    \
            ++g_failed;                                                               \
            fprintf(stderr, "FAIL %s:%d:\n--- got\n%s\n--- want\n%s\n---\n", __FILE__, \
                    __LINE__, g_, w_);                                                \
        }                                                                             \
    } while (0)

/* ---- fixtures -------------------------------------------------------------- */

enum { NCFG = 13 };
static const char *const k_cfg_key[NCFG] = {
    "ev_protocols", "ev_pnc", "ev_request_a", "first.protocol", "first.tls", "first.auth",
    "first.slac_dwell_ms", "first.timeout_pct", "first.current_cap_pct", "max_attempts",
    "session_budget_ms", "deadline_ms", "variant",
};
static const char *const k_cfg_val[NCFG] = {
    "iso20,iso2,din", "1", "200", "iso20", "1", "pnc", "5000", "100", "100", "3",
    "610000", "3000", "best",
};

/* The base config with one key's value replaced (val) or dropped (val NULL
 * with drop set), plus an optional extra line. */
static void cfg_text(char *buf, size_t cap, const char *key, const char *val, int drop,
                     const char *extra)
{
    size_t used = 0;
    buf[0] = '\0';
    for (int i = 0; i < NCFG; ++i) {
        const char *v = k_cfg_val[i];
        if (key != NULL && strcmp(key, k_cfg_key[i]) == 0) {
            if (drop) {
                continue;
            }
            v = val;
        }
        used += (size_t)snprintf(buf + used, cap - used, "%s=%s\n", k_cfg_key[i], v);
    }
    if (extra != NULL) {
        snprintf(buf + used, cap - used, "%s\n", extra);
    }
}

static int cfg_parse_with(const char *key, const char *val, char *err, size_t errlen)
{
    char text[1024];
    evcc_config c;
    cfg_text(text, sizeof text, key, val, 0, NULL);
    return evcc_config_parse(text, strlen(text), &c, err, errlen);
}

static evcc_config base_cfg(void)
{
    char text[1024];
    evcc_config c;
    cfg_text(text, sizeof text, NULL, NULL, 0, NULL);
    if (evcc_config_parse(text, strlen(text), &c, NULL, 0) != 0) {
        fprintf(stderr, "base config does not parse\n");
    }
    return c;
}

static evcc_result fail_result(int row, int hard_exit, uint32_t elapsed)
{
    evcc_result r;
    memset(&r, 0, sizeof r);
    strcpy(r.evse_id, "DE*RPL*E0001");
    r.evse_type = RP_EVSE_DC;
    r.row = row;
    r.hard_exit = (uint8_t)hard_exit;
    r.elapsed_ms = elapsed;
    r.delivered_a = -1;
    r.selected = -1;
    r.trace_count = 2;
    strcpy(r.trace[0], "SLAC ok");
    strcpy(r.trace[1], "SupportedAppProtocolReq: no match");
    return r;
}

static evcc_result ok_result(int amps)
{
    evcc_result r = fail_result(0, 0, 4000);
    r.ok = 1;
    r.delivered_a = amps;
    r.selected = RP_PROTO_ISO2;
    return r;
}

static const char k_ai_plan[] =
    "protocol=iso2\ntls=1\nauth=eim\nslac_dwell_ms=5000\ntimeout_pct=100\n"
    "current_cap_pct=100\ngive_up=0\ndriver_message=\n";

static const char k_give_up_plan[] =
    "protocol=iso2\ntls=1\nauth=eim\nslac_dwell_ms=5000\ntimeout_pct=100\n"
    "current_cap_pct=100\ngive_up=1\ndriver_message=Please try another charger.\n";

static evcc_state g_s; /* ~12 KB: keep it off the stack */

/* Fresh state, plugged in, first attempt running. */
static void start_episode(evcc_state *s)
{
    evcc_config cfg = base_cfg();
    evcc_init(s, &cfg);
    evcc_plug_in(s);
    evcc_begin_attempt(s);
}

/* The [context] section of the current job. */
static int job_context(const evcc_state *s, char *buf, size_t cap)
{
    size_t len = 0;
    const char *job = evcc_job_text(s, &len);
    const char *a = strstr(job, "[context]\n");
    const char *b = strstr(job, "[trace]\n");
    if (a == NULL || b == NULL || b < a) {
        return -1;
    }
    a += strlen("[context]\n");
    size_t n = (size_t)(b - a);
    if (n >= cap) {
        return -1;
    }
    memcpy(buf, a, n);
    buf[n] = '\0';
    return (int)n;
}

/* ---- config ----------------------------------------------------------------- */

static void test_config(void)
{
    char err[128];
    char text[1024];
    evcc_config c;

    cfg_text(text, sizeof text, NULL, NULL, 0, NULL);
    CHECK(evcc_config_parse(text, strlen(text), &c, err, sizeof err) == 0);
    CHECK(c.ev_protocols == (RP_PROTO_BIT(RP_PROTO_DIN) | RP_PROTO_BIT(RP_PROTO_ISO2) |
                             RP_PROTO_BIT(RP_PROTO_ISO20)));
    CHECK(c.ev_pnc == 1 && c.ev_request_a == 200);
    CHECK(c.first.protocol == RP_PROTO_ISO20 && c.first.tls == 1 && c.first.auth == RP_AUTH_PNC);
    CHECK(c.first.slac_dwell_ms == 5000 && c.first.timeout_pct == 100 &&
          c.first.current_cap_pct == 100);
    CHECK(c.first.give_up == 0 && c.first.driver_message[0] == '\0');
    CHECK(c.max_attempts == 3 && c.session_budget_ms == 610000 && c.deadline_ms == 3000);
    CHECK(c.variant == RP_TABLE_BEST_EFFORT);

    /* Comments, blank lines and CRLF are fine. */
    static const char commented[] =
        "# Replug demo EV\r\n\r\nev_protocols=iso2\r\nev_pnc=0\nev_request_a=1\n"
        "first.protocol=iso2\nfirst.tls=0\nfirst.auth=eim\nfirst.slac_dwell_ms=4000\n"
        "first.timeout_pct=300\nfirst.current_cap_pct=10\n\n# retries\nmax_attempts=10\n"
        "session_budget_ms=1\ndeadline_ms=9000\nvariant=appendix";
    CHECK(evcc_config_parse(commented, strlen(commented), &c, err, sizeof err) == 0);
    CHECK(c.ev_protocols == RP_PROTO_BIT(RP_PROTO_ISO2) && c.variant == RP_TABLE_APPENDIX_C);
    CHECK(c.max_attempts == 10 && c.deadline_ms == 9000 && c.first.timeout_pct == 300);

    /* Unknown, duplicate, missing keys and lines without '='. */
    cfg_text(text, sizeof text, NULL, NULL, 0, "colour=red");
    CHECK(evcc_config_parse(text, strlen(text), &c, err, sizeof err) == -1);
    CHECK_STR(err, "unknown key: colour");
    cfg_text(text, sizeof text, NULL, NULL, 0, "ev_pnc=1");
    CHECK(evcc_config_parse(text, strlen(text), &c, err, sizeof err) == -1);
    CHECK_STR(err, "duplicate key: ev_pnc");
    cfg_text(text, sizeof text, "deadline_ms", NULL, 1, NULL);
    CHECK(evcc_config_parse(text, strlen(text), &c, err, sizeof err) == -1);
    CHECK_STR(err, "missing key: deadline_ms");
    cfg_text(text, sizeof text, NULL, NULL, 0, "variant best");
    CHECK(evcc_config_parse(text, strlen(text), &c, err, sizeof err) == -1);
    CHECK(strncmp(err, "line without '='", 16) == 0);
    cfg_text(text, sizeof text, NULL, NULL, 0, "=1");
    CHECK(evcc_config_parse(text, strlen(text), &c, err, sizeof err) == -1);
    CHECK(evcc_config_parse("", 0, &c, err, sizeof err) == -1);

    /* Every range edge, just inside and just outside. */
    static const struct { const char *key; const char *val; int ok; } cases[] = {
        { "ev_request_a", "0", 0 }, { "ev_request_a", "1", 1 }, { "ev_request_a", "1000", 1 },
        { "ev_request_a", "1001", 0 }, { "ev_request_a", "-5", 0 }, { "ev_request_a", " 200", 0 },
        { "max_attempts", "0", 0 }, { "max_attempts", "1", 1 }, { "max_attempts", "11", 0 },
        { "session_budget_ms", "0", 0 }, { "session_budget_ms", "610000", 1 },
        { "session_budget_ms", "610001", 0 },
        { "deadline_ms", "499", 0 }, { "deadline_ms", "500", 1 }, { "deadline_ms", "9001", 0 },
        { "first.slac_dwell_ms", "3999", 0 }, { "first.slac_dwell_ms", "10000", 1 },
        { "first.slac_dwell_ms", "10001", 0 },
        { "first.timeout_pct", "99", 0 }, { "first.timeout_pct", "301", 0 },
        { "first.current_cap_pct", "9", 0 }, { "first.current_cap_pct", "101", 0 },
        { "first.protocol", "iso15", 0 }, { "first.tls", "2", 0 }, { "first.auth", "card", 0 },
        { "ev_pnc", "yes", 0 }, { "variant", "Best", 0 }, { "variant", "appendix", 1 },
        { "ev_protocols", "", 0 }, { "ev_protocols", "iso2,iso2", 0 },
        { "ev_protocols", "iso2,", 0 }, { "ev_protocols", "chademo", 0 },
        { "ev_protocols", "din", 1 },
    };
    for (size_t i = 0; i < sizeof cases / sizeof cases[0]; ++i) {
        int rc = cfg_parse_with(cases[i].key, cases[i].val, err, sizeof err);
        CHECK(rc == (cases[i].ok ? 0 : -1));
        if (rc != (cases[i].ok ? 0 : -1)) {
            fprintf(stderr, "  case %s=%s\n", cases[i].key, cases[i].val);
        }
    }
    cfg_parse_with("max_attempts", "11", err, sizeof err);
    CHECK_STR(err, "bad value for: max_attempts");
}

/* ---- result ----------------------------------------------------------------- */

static const char k_result_text[] =
    "type=result\nevse_id=DE*RPL*E0001\nevse_type=dc\nok=0\ngave_up=0\nrow=23\nhard_exit=0\n"
    "elapsed_ms=3000\ndelivered_a=-1\nselected=none\ntrace=SLAC matched\ntrace=a=b=c\n";

static int result_parse_str(const char *t, evcc_result *r, char *err, size_t errlen)
{
    return evcc_result_parse(t, strlen(t), r, err, errlen);
}

/* k_result_text with the first occurrence of `from` replaced by `to`. */
static void result_variant(char *buf, size_t cap, const char *from, const char *to)
{
    const char *p = strstr(k_result_text, from);
    if (p == NULL) {
        snprintf(buf, cap, "%s", k_result_text);
        return;
    }
    snprintf(buf, cap, "%.*s%s%s", (int)(p - k_result_text), k_result_text, to, p + strlen(from));
}

static void test_result(void)
{
    static evcc_result r;
    char err[128];
    char t[EVCC_RESULT_MAX + 512];

    CHECK(result_parse_str(k_result_text, &r, err, sizeof err) == 0);
    CHECK_STR(r.evse_id, "DE*RPL*E0001");
    CHECK(r.evse_type == RP_EVSE_DC && r.ok == 0 && r.gave_up == 0 && r.row == 23);
    CHECK(r.hard_exit == 0 && r.elapsed_ms == 3000 && r.delivered_a == -1 && r.selected == -1);
    CHECK(r.trace_count == 2);
    CHECK_STR(r.trace[0], "SLAC matched");
    CHECK_STR(r.trace[1], "a=b=c"); /* split at the FIRST '=' */

    static const char ok_text[] =
        "type=result\nevse_id=X\nevse_type=ac\nok=1\ngave_up=0\nrow=0\nhard_exit=0\n"
        "elapsed_ms=4100\ndelivered_a=150\nselected=iso20\n";
    CHECK(result_parse_str(ok_text, &r, err, sizeof err) == 0);
    CHECK(r.ok == 1 && r.evse_type == RP_EVSE_AC && r.delivered_a == 150);
    CHECK(r.selected == RP_PROTO_ISO20 && r.trace_count == 0);

    /* type=error */
    CHECK(result_parse_str("type=error\nerror=charger busy\n", &r, err, sizeof err) == 1);
    CHECK_STR(err, "charger busy");
    CHECK(result_parse_str("type=error\n", &r, err, sizeof err) == -1);
    CHECK_STR(err, "missing key: error");
    CHECK(result_parse_str("type=error\nerror=a\nerror=b\n", &r, err, sizeof err) == -1);
    CHECK(result_parse_str("type=error\nerror=a\nrow=1\n", &r, err, sizeof err) == -1);

    /* Error classes. */
    CHECK(result_parse_str("evse_id=X\ntype=result\n", &r, err, sizeof err) == -1);
    CHECK(strncmp(err, "first line must be", 18) == 0);
    CHECK(result_parse_str("", &r, err, sizeof err) == -1);
    result_variant(t, sizeof t, "type=result", "type=session");
    CHECK(result_parse_str(t, &r, err, sizeof err) == -1);
    result_variant(t, sizeof t, "ok=0\n", "ok=0\ncolor=red\n");
    CHECK(result_parse_str(t, &r, err, sizeof err) == -1);
    CHECK_STR(err, "unknown key: color");
    result_variant(t, sizeof t, "ok=0\n", "ok=0\nok=0\n");
    CHECK(result_parse_str(t, &r, err, sizeof err) == -1);
    CHECK_STR(err, "duplicate key: ok");
    result_variant(t, sizeof t, "hard_exit=0\n", "");
    CHECK(result_parse_str(t, &r, err, sizeof err) == -1);
    CHECK_STR(err, "missing key: hard_exit");
    result_variant(t, sizeof t, "selected=none\n", "");
    snprintf(t + strlen(t), sizeof t - strlen(t), "selected=none\n");
    CHECK(result_parse_str(t, &r, err, sizeof err) == -1);
    CHECK_STR(err, "key after trace: selected");
    result_variant(t, sizeof t, "row=23\n", "\nrow=23\n");
    CHECK(result_parse_str(t, &r, err, sizeof err) == -1);
    result_variant(t, sizeof t, "row=23\n", "row23\n");
    CHECK(result_parse_str(t, &r, err, sizeof err) == -1);

    static const struct { const char *from; const char *to; } bad[] = {
        { "evse_id=DE*RPL*E0001", "evse_id=" },
        { "evse_id=DE*RPL*E0001", "evse_id=01234567890123456789012345678901234567890" },
        { "evse_type=dc", "evse_type=DC" },
        { "ok=0", "ok=2" },
        { "row=23", "row=75" },
        { "row=23", "row=-1" },
        { "elapsed_ms=3000", "elapsed_ms=4294967296" },
        { "delivered_a=-1", "delivered_a=-2" },
        { "delivered_a=-1", "delivered_a=1001" },
        { "selected=none", "selected=" },
        { "ok=0\ngave_up=0\nrow=23", "ok=1\ngave_up=0\nrow=23" },   /* ok with a row */
        { "ok=0\ngave_up=0\nrow=23", "ok=1\ngave_up=1\nrow=0" },    /* both set */
    };
    for (size_t i = 0; i < sizeof bad / sizeof bad[0]; ++i) {
        result_variant(t, sizeof t, bad[i].from, bad[i].to);
        int rc = result_parse_str(t, &r, err, sizeof err);
        CHECK(rc == -1);
        if (rc != -1) {
            fprintf(stderr, "  case %s\n", bad[i].to);
        }
    }
    /* 40 bytes of evse_id is the limit. */
    result_variant(t, sizeof t, "evse_id=DE*RPL*E0001", "evse_id=0123456789012345678901234567890123456789");
    CHECK(result_parse_str(t, &r, err, sizeof err) == 0);

    /* Trace limits: EVCC_TRACE_LINES lines, each shorter than EVCC_LINE_MAX. */
    snprintf(t, sizeof t, "%s", k_result_text);
    for (unsigned i = 2; i < EVCC_TRACE_LINES; ++i) {
        snprintf(t + strlen(t), sizeof t - strlen(t), "trace=line %u\n", i);
    }
    CHECK(result_parse_str(t, &r, err, sizeof err) == 0);
    CHECK(r.trace_count == EVCC_TRACE_LINES);
    snprintf(t + strlen(t), sizeof t - strlen(t), "trace=one too many\n");
    CHECK(result_parse_str(t, &r, err, sizeof err) == -1);

    char longline[EVCC_LINE_MAX + 1];
    memset(longline, 'x', sizeof longline);
    longline[EVCC_LINE_MAX - 1] = '\0'; /* 199 bytes: fits with the '\n' */
    snprintf(t, sizeof t, "%strace=%s\n", k_result_text, longline);
    CHECK(result_parse_str(t, &r, err, sizeof err) == 0);
    CHECK(strlen(r.trace[2]) == EVCC_LINE_MAX - 1);
    longline[EVCC_LINE_MAX - 1] = 'x';
    longline[EVCC_LINE_MAX] = '\0'; /* 200 bytes: too long */
    snprintf(t, sizeof t, "%strace=%s\n", k_result_text, longline);
    CHECK(result_parse_str(t, &r, err, sizeof err) == -1);
}

/* ---- request, epoch, history file name -------------------------------------- */

static void test_small_formats(void)
{
    evcc_config cfg = base_cfg();
    char buf[EVCC_REQ_MAX];
    int n = evcc_request_format(&cfg, &cfg.first, buf, sizeof buf);
    static const char want[] =
        "type=session\nev.protocols=iso20,iso2,din\nev.pnc=1\nev.request_a=200\n"
        "plan.protocol=iso20\nplan.tls=1\nplan.auth=pnc\nplan.slac_dwell_ms=5000\n"
        "plan.timeout_pct=100\nplan.current_cap_pct=100\nplan.give_up=0\n"
        "plan.driver_message=\n";
    CHECK(n == (int)strlen(want));
    CHECK_STR(buf, want);
    rp_plan p = cfg.first;
    p.protocol = RP_PROTO_DIN;
    p.tls = 0;
    p.auth = RP_AUTH_EIM;
    p.timeout_pct = 200;
    p.current_cap_pct = 50;
    strcpy(p.driver_message, "Retrying.");
    cfg.ev_protocols = RP_PROTO_BIT(RP_PROTO_DIN) | RP_PROTO_BIT(RP_PROTO_ISO20);
    n = evcc_request_format(&cfg, &p, buf, sizeof buf);
    CHECK(n > 0);
    CHECK(strstr(buf, "ev.protocols=iso20,din\n") != NULL);
    CHECK(strstr(buf, "plan.protocol=din\nplan.tls=0\nplan.auth=eim\n") != NULL);
    CHECK(strstr(buf, "plan.timeout_pct=200\nplan.current_cap_pct=50\n") != NULL);
    CHECK(strstr(buf, "plan.driver_message=Retrying.\n") != NULL);
    CHECK(evcc_request_format(&cfg, &p, buf, 20) == -1);

    uint32_t e = 0;
    static const char job[] = "epoch=7\nevse_id=X\n[context]\n";
    CHECK(evcc_job_epoch(job, strlen(job), &e) == 0 && e == 7);
    CHECK(evcc_job_epoch("epoch=4294967295", 16, &e) == 0 && e == 4294967295u);
    CHECK(evcc_job_epoch("epoch=x\n", 8, &e) == -1);
    CHECK(evcc_job_epoch("epoch=\n", 7, &e) == -1);
    CHECK(evcc_job_epoch("evse_id=X\nepoch=7\n", 18, &e) == -1);
    CHECK(evcc_job_epoch("", 0, &e) == -1);

    char name[64];
    CHECK(evcc_history_file_name("DE*RPL*E0001", name, sizeof name) == 12);
    CHECK_STR(name, "DE_RPL_E0001");
    CHECK(evcc_history_file_name("a/b c:d", name, sizeof name) == 7);
    CHECK_STR(name, "a_b_c_d");
    CHECK(evcc_history_file_name("ok.Name-1_x", name, sizeof name) == 11);
    CHECK_STR(name, "ok.Name-1_x");
    CHECK(evcc_history_file_name("..", name, sizeof name) == 2);
    CHECK_STR(name, "_.");
    CHECK(evcc_history_file_name("", name, sizeof name) == -1);
    CHECK(evcc_history_file_name("abcd", name, 4) == -1);
    CHECK(evcc_history_file_name("abc", name, 4) == 3);
}

/* ---- state machine ----------------------------------------------------------- */

static void test_ai_episode(void)
{
    evcc_state *s = &g_s;
    evcc_config cfg = base_cfg();
    char all[4096];
    all[0] = '\0';
    evcc_init(s, &cfg);
    CHECK(s->phase == EVCC_PHASE_IDLE && s->epoch == 0);

    evcc_out o = evcc_plug_in(s);
    CHECK(o.start_attempt == 1 && o.wait_ms == 0 && o.done == 0 && o.log[0] == '\0');
    strcat(all, o.log);
    o = evcc_begin_attempt(s);
    CHECK(s->phase == EVCC_PHASE_SESSION && s->attempts == 1);
    strcat(all, o.log);

    char req[EVCC_REQ_MAX];
    CHECK(evcc_session_request(s, req, sizeof req) > 0);
    CHECK(strstr(req, "plan.protocol=iso20\n") != NULL);

    evcc_result r = fail_result(23, 0, 3000);
    o = evcc_on_result(s, &r);
    strcat(all, o.log);
    CHECK(s->phase == EVCC_PHASE_PLANNING && s->epoch == 1 && s->job_ready == 1);
    CHECK(o.timer == EVCC_TIMER_ARM && o.timer_ms == 3000 && o.timer_epoch == 1);
    CHECK(o.reply == EVCC_REPLY_NONE && o.decided == 0 && o.done == 0);
    CHECK(o.history_text[0] == '\0');
    CHECK(s->ctx.attempt == 0 && s->ctx.same_reason_count == 1 && s->ctx.elapsed_ms == 3000);
    CHECK(s->ctx.failed_count == 1 && s->ctx.failure_row == 23);
    CHECK_STR(s->evse_id, "DE*RPL*E0001");

    o = evcc_on_get_job(s, 7);
    strcat(all, o.log);
    CHECK(o.reply == EVCC_REPLY_JOB && o.rcvid == 7 && s->job_out == 1);
    size_t jl = 0;
    const char *job = evcc_job_text(s, &jl);
    CHECK(jl == strlen(job) && jl > 0);
    CHECK(strncmp(job, "epoch=1\nevse_id=DE*RPL*E0001\n[context]\nevse_type=dc\n", 51) == 0);
    CHECK(strstr(job, "\n[trace]\nSLAC ok\nSupportedAppProtocolReq: no match\n[history]\n[table]\n") !=
          NULL);
    uint32_t je = 0;
    CHECK(evcc_job_epoch(job, jl, &je) == 0 && je == 1);
    /* The [table] section is the table plan for this context. */
    rp_plan tp;
    char tpt[EVCC_PLAN_TEXT_MAX];
    CHECK(rp_table_plan(&s->ctx, RP_TABLE_BEST_EFFORT, &tp) == RP_OK);
    CHECK(rp_plan_format(&tp, tpt, sizeof tpt) > 0);
    const char *tab = strstr(job, "[table]\n");
    CHECK(tab != NULL && strcmp(tab + 8, tpt) == 0);

    o = evcc_on_set_plan(s, 7, 1, k_ai_plan, strlen(k_ai_plan));
    strcat(all, o.log);
    CHECK(o.reply == EVCC_REPLY_OK && o.rcvid == 7 && o.timer == EVCC_TIMER_DISARM);
    CHECK(o.decided == 1 && o.start_attempt == 1 && o.wait_ms == 5000 && o.done == 0);
    CHECK(s->decision.source == RP_SRC_AI && s->phase == EVCC_PHASE_DWELL);
    CHECK(s->job_ready == 0 && s->job_out == 0);
    CHECK(s->plan.protocol == RP_PROTO_ISO2 && s->plan.auth == RP_AUTH_EIM);

    o = evcc_begin_attempt(s);
    strcat(all, o.log);
    CHECK(s->attempts == 2);
    CHECK(evcc_session_request(s, req, sizeof req) > 0);
    CHECK(strstr(req, "plan.protocol=iso2\nplan.tls=1\nplan.auth=eim\n") != NULL);

    r = ok_result(200);
    o = evcc_on_result(s, &r);
    strcat(all, o.log);
    CHECK(o.done == 1 && s->phase == EVCC_PHASE_IDLE);
    CHECK_STR(o.history_text, "row=23 settings=iso20,1,pnc,5000,100,100 next_retry=ok\n");

    CHECK_STR(all,
              "attempt 1: protocol=iso20 tls=1 auth=pnc dwell_ms=5000 timeout_pct=100 cap_pct=100\n"
              "attempt 1 failed: row 23 SupportedAppProtocol failure (NoNegotiation)\n"
              "job 1 ready: deadline 3000 ms\n"
              "job 1 sent to planner\n"
              "decision 1: source=AI verdict=OK ai_verdict=OK\n"
              "retry in 5000 ms\n"
              "attempt 2: protocol=iso2 tls=1 auth=eim dwell_ms=5000 timeout_pct=100 cap_pct=100\n"
              "attempt 2 ok: charging at 200 A\n");

    /* A new plug-in keeps the epoch counter running. */
    o = evcc_plug_in(s);
    CHECK(o.start_attempt == 1 && s->epoch == 1 && s->attempts == 0);
    evcc_begin_attempt(s);
    r = fail_result(23, 0, 1000);
    evcc_on_result(s, &r);
    CHECK(s->epoch == 2);
    /* ... so the old episode's deadline pulse is ignored. */
    o = evcc_on_deadline(s, 1);
    CHECK(o.decided == 0 && o.log[0] == '\0' && s->phase == EVCC_PHASE_PLANNING);
}

static void test_invalid_plan(void)
{
    evcc_state *s = &g_s;
    start_episode(s);
    evcc_result r = fail_result(23, 0, 3000);
    evcc_on_result(s, &r);
    evcc_on_get_job(s, 7);
    static const char bad[] = "garbage\n";
    evcc_out o = evcc_on_set_plan(s, 7, 1, bad, strlen(bad));
    CHECK(o.reply == EVCC_REPLY_ERROR && o.err == EINVAL && o.rcvid == 7);
    CHECK(o.timer == EVCC_TIMER_DISARM && o.decided == 1 && o.start_attempt == 1);
    CHECK(s->decision.source == RP_SRC_TABLE);
    CHECK(strncmp(o.log, "plan 1 refused: line without '=': garbage\n", 42) == 0);
    CHECK(strstr(o.log, "decision 1: source=TABLE verdict=OK ai_verdict=PARSE_ERROR\n") != NULL);
    char want[64];
    snprintf(want, sizeof want, "retry in %u ms\n", (unsigned)s->decision.plan.slac_dwell_ms);
    CHECK(strstr(o.log, want) != NULL);
    CHECK(o.wait_ms == s->decision.plan.slac_dwell_ms);
    /* Row 23, best effort: prefer DIN, which runs without TLS and with EIM. */
    CHECK(s->plan.protocol == RP_PROTO_DIN && s->plan.tls == 0 && s->plan.auth == RP_AUTH_EIM);

    /* A plan that parses but fails the checks also falls back to the table. */
    start_episode(s);
    evcc_on_result(s, &r);
    static const char unsafe[] =
        "protocol=iso20\ntls=0\nauth=eim\nslac_dwell_ms=5000\ntimeout_pct=100\n"
        "current_cap_pct=100\ngive_up=0\ndriver_message=\n";
    o = evcc_on_set_plan(s, 7, s->epoch, unsafe, strlen(unsafe));
    CHECK(o.reply == EVCC_REPLY_OK && s->decision.source == RP_SRC_TABLE);
    CHECK(strstr(o.log, "source=TABLE verdict=OK ai_verdict=REJECT_ISO20_NEEDS_TLS\n") != NULL);
}

static void test_late_plan(void)
{
    evcc_state *s = &g_s;
    start_episode(s);
    evcc_result r = fail_result(23, 0, 3000);
    evcc_on_result(s, &r);
    evcc_on_get_job(s, 7);
    evcc_out o = evcc_on_deadline(s, 1);
    CHECK(o.decided == 1 && o.start_attempt == 1 && s->decision.source == RP_SRC_TABLE);
    char want[160];
    snprintf(want, sizeof want,
             "AI late, using table\ndecision 1: source=TABLE verdict=OK ai_verdict=NOT_JUDGED\n"
             "retry in %u ms\n",
             (unsigned)s->decision.plan.slac_dwell_ms);
    CHECK_STR(o.log, want);
    rp_decision before = s->decision;

    o = evcc_on_set_plan(s, 7, 1, k_ai_plan, strlen(k_ai_plan));
    CHECK(o.reply == EVCC_REPLY_ERROR && o.err == ETIME && o.rcvid == 7);
    CHECK_STR(o.log, "plan 1 refused: late\n");
    CHECK(o.decided == 0 && o.start_attempt == 0 && o.timer == EVCC_TIMER_KEEP);
    CHECK(s->decision.source == before.source && rp_plan_same_settings(&s->decision.plan, &before.plan));
    CHECK(s->phase == EVCC_PHASE_DWELL);

    /* A plan for the wrong epoch while planning is late too. */
    evcc_begin_attempt(s);
    r = fail_result(33, 0, 2000);
    evcc_on_result(s, &r);
    CHECK(s->epoch == 2 && s->phase == EVCC_PHASE_PLANNING);
    o = evcc_on_set_plan(s, 7, 1, k_ai_plan, strlen(k_ai_plan));
    CHECK(o.reply == EVCC_REPLY_ERROR && o.err == ETIME);
    CHECK(s->phase == EVCC_PHASE_PLANNING);
    /* Stale deadline pulse from epoch 1 is ignored; epoch 2 decides. */
    o = evcc_on_deadline(s, 1);
    CHECK(o.decided == 0 && o.reply == EVCC_REPLY_NONE && o.log[0] == '\0');
    CHECK(s->phase == EVCC_PHASE_PLANNING);
    o = evcc_on_deadline(s, 2);
    CHECK(o.decided == 1 && strncmp(o.log, "AI late, using table\ndecision 2:", 32) == 0);
    /* Deadline after the decision: ignored. */
    o = evcc_on_deadline(s, 2);
    CHECK(o.decided == 0 && o.log[0] == '\0');
}

static void test_planner_waiting(void)
{
    evcc_state *s = &g_s;
    start_episode(s);
    evcc_out o = evcc_on_get_job(s, 9);
    CHECK(o.reply == EVCC_REPLY_BLOCK && o.rcvid == 9 && s->waiter == 9 && o.log[0] == '\0');
    o = evcc_on_get_job(s, 10);
    CHECK(o.reply == EVCC_REPLY_ERROR && o.err == EBUSY && o.rcvid == 10 && s->waiter == 9);
    evcc_result r = fail_result(23, 0, 3000);
    o = evcc_on_result(s, &r);
    CHECK(o.reply == EVCC_REPLY_JOB && o.rcvid == 9 && s->waiter == 0 && s->job_out == 1);
    CHECK_STR(o.log,
              "attempt 1 failed: row 23 SupportedAppProtocol failure (NoNegotiation)\n"
              "job 1 ready: deadline 3000 ms\njob 1 sent to planner\n");
    /* The job is out; the next GET_JOB waits for the next one. */
    o = evcc_on_get_job(s, 9);
    CHECK(o.reply == EVCC_REPLY_BLOCK && s->waiter == 9);

    /* Unblock of the waiter: EINTR and cleared; of anyone else: default handling. */
    o = evcc_on_unblock(s, 5);
    CHECK(o.reply == EVCC_REPLY_NONE && s->waiter == 9 && o.log[0] == '\0');
    o = evcc_on_unblock(s, 9);
    CHECK(o.reply == EVCC_REPLY_ERROR && o.err == EINTR && o.rcvid == 9 && s->waiter == 0);
    CHECK_STR(o.log, "planner unblocked: EINTR\n");
    o = evcc_on_unblock(s, 9);
    CHECK(o.reply == EVCC_REPLY_NONE);
    o = evcc_on_unblock(s, 0);
    CHECK(o.reply == EVCC_REPLY_NONE);
}

static void test_no_retry_paths(void)
{
    evcc_state *s = &g_s;

    /* Hard exit: no retry and no job. */
    start_episode(s);
    evcc_result r = fail_result(33, 1, 3000);
    evcc_out o = evcc_on_result(s, &r);
    CHECK(o.done == 1 && o.decided == 0 && o.timer == EVCC_TIMER_KEEP && o.start_attempt == 0);
    CHECK(s->job_ready == 0 && s->epoch == 0 && s->phase == EVCC_PHASE_IDLE);
    CHECK_STR(o.log, "attempt 1 failed: row 33 Communication setup timeout, hard exit\n"
                     "no retry: NO_RETRY_HARD_EXIT\n");
    CHECK_STR(o.history_text, "row=33 settings=iso20,1,pnc,5000,100,100 next_retry=none\n");
    o = evcc_on_get_job(s, 4);
    CHECK(o.reply == EVCC_REPLY_BLOCK); /* nothing to hand out */
    evcc_on_unblock(s, 4);

    /* Row "N" in Appendix C. */
    start_episode(s);
    r = fail_result(41, 0, 3000);
    o = evcc_on_result(s, &r);
    CHECK(o.done == 1 && strstr(o.log, "no retry: NO_RETRY_ROW\n") != NULL);

    /* Same row twice: NO_RETRY_SAME_REASON on the second failure. */
    start_episode(s);
    r = fail_result(33, 0, 3000);
    evcc_on_result(s, &r);
    o = evcc_on_deadline(s, s->epoch);
    CHECK(o.start_attempt == 1);
    char second[64];
    snprintf(second, sizeof second, "%s,%u,%s,%u,%u,%u", rp_proto_name(s->plan.protocol),
             (unsigned)s->plan.tls, s->plan.auth == RP_AUTH_PNC ? "pnc" : "eim",
             (unsigned)s->plan.slac_dwell_ms, (unsigned)s->plan.timeout_pct,
             (unsigned)s->plan.current_cap_pct);
    /* Row 33, best effort: timeout up, protocol-specific so one protocol down. */
    CHECK_STR(second, "iso2,1,pnc,5000,200,100");
    evcc_begin_attempt(s);
    r = fail_result(33, 0, 3000);
    o = evcc_on_result(s, &r);
    CHECK(o.done == 1 && s->ctx.same_reason_count == 2 && s->ctx.attempt == 1);
    CHECK_STR(o.log, "attempt 2 failed: row 33 Communication setup timeout\n"
                     "no retry: NO_RETRY_SAME_REASON\n");
    CHECK_STR(o.history_text, "row=33 settings=iso20,1,pnc,5000,100,100 next_retry=failed\n"
                              "row=33 settings=iso2,1,pnc,5000,200,100 next_retry=none\n");

    /* Give up plan: stop line, episode done. */
    start_episode(s);
    r = fail_result(23, 0, 3000);
    evcc_on_result(s, &r);
    o = evcc_on_set_plan(s, 1, s->epoch, k_give_up_plan, strlen(k_give_up_plan));
    CHECK(o.reply == EVCC_REPLY_OK && o.done == 1 && o.start_attempt == 0 && o.decided == 1);
    CHECK(s->decision.source == RP_SRC_AI && s->phase == EVCC_PHASE_IDLE);
    CHECK(strstr(o.log, "decision 2: source=AI verdict=OK ai_verdict=OK\n"
                        "stop: Please try another charger.\n") != NULL ||
          strstr(o.log, "stop: Please try another charger.\n") != NULL);
    CHECK(strstr(o.log, "source=AI verdict=OK ai_verdict=OK\nstop: Please try another charger.\n") !=
          NULL);
    CHECK_STR(o.history_text, "row=23 settings=iso20,1,pnc,5000,100,100 next_retry=none\n");

    /* Retry budget: max_attempts = 1 allows one retry, then BUDGET. */
    evcc_config cfg = base_cfg();
    cfg.max_attempts = 1;
    evcc_init(s, &cfg);
    evcc_plug_in(s);
    evcc_begin_attempt(s);
    r = fail_result(23, 0, 3000);
    evcc_on_result(s, &r);
    evcc_on_deadline(s, s->epoch);
    evcc_begin_attempt(s);
    r = fail_result(33, 0, 3000);
    o = evcc_on_result(s, &r);
    CHECK(o.done == 1 && strstr(o.log, "no retry: NO_RETRY_BUDGET\n") != NULL);
}

static void test_context_and_guards(void)
{
    evcc_state *s = &g_s;
    start_episode(s);

    /* Events out of order are ignored with a log line. */
    evcc_out o = evcc_plug_in(s);
    CHECK(o.start_attempt == 0 && strcmp(o.log, "plug-in ignored: episode running\n") == 0);
    o = evcc_begin_attempt(s);
    CHECK(s->attempts == 1 && strcmp(o.log, "attempt ignored: none pending\n") == 0);

    static const char hist[] =
        "2026-11-01 row=1 a\n\n2026-11-02 row=2 b\r\n2026-11-03 row=3 c\n2026-11-04 row=4 d\n"
        "2026-11-05 row=5 e\n2026-11-06 row=6 f\n2026-11-07 row=7 g\n2026-11-08 row=8 h\n"
        "2026-11-09 row=9 i\n2026-11-10 row=10 j";
    evcc_load_history(s, hist, strlen(hist));
    CHECK(s->history_count == EVCC_HISTORY_LINES);
    CHECK_STR(s->history[0], "2026-11-03 row=3 c");
    CHECK_STR(s->history[7], "2026-11-10 row=10 j");

    evcc_result r = fail_result(23, 0, 3000);
    evcc_on_result(s, &r);
    o = evcc_on_result(s, &r);
    CHECK(strcmp(o.log, "result ignored: no attempt running\n") == 0 && s->epoch == 1);
    size_t jl = 0;
    const char *job = evcc_job_text(s, &jl);
    CHECK(strstr(job, "[history]\n2026-11-03 row=3 c\n") != NULL);
    CHECK(strstr(job, "2026-11-10 row=10 j\n[table]\n") != NULL);
    evcc_on_deadline(s, 1);
    evcc_begin_attempt(s);
    r = fail_result(33, 0, 4000);
    o = evcc_on_result(s, &r);
    CHECK(o.reply == EVCC_REPLY_NONE && s->epoch == 2);

    /* Second failure: two failed tuples, elapsed = 3000 + dwell + 4000. */
    uint32_t want_elapsed = 3000u + s->plan.slac_dwell_ms + 4000u;
    CHECK(s->ctx.elapsed_ms == want_elapsed);
    CHECK(s->ctx.attempt == 1 && s->ctx.same_reason_count == 1 && s->ctx.failed_count == 2);

    char ctxt[2048];
    CHECK(job_context(s, ctxt, sizeof ctxt) > 0);
    char want[2048];
    snprintf(want, sizeof want,
             "evse_type=dc\nev_protocols=iso20,iso2,din\nevse_bad_protocols=\nev_pnc=1\n"
             "attempt=1\nmax_attempts=3\nsame_reason_count=1\nhard_exit=0\nfailure_row=33\n"
             "elapsed_ms=%u\nsession_budget_ms=610000\n"
             "prev.protocol=din\nprev.tls=0\nprev.auth=eim\nprev.slac_dwell_ms=5000\n"
             "prev.timeout_pct=100\nprev.current_cap_pct=100\n"
             "failed=iso20,1,pnc,5000,100,100\nfailed=din,0,eim,5000,100,100\n",
             (unsigned)want_elapsed);
    CHECK_STR(ctxt, want);

    rp_ctx back;
    char err[96];
    CHECK(rp_ctx_parse(ctxt, strlen(ctxt), &back, err, sizeof err) == 0);
    CHECK(back.evse_type == s->ctx.evse_type && back.ev_protocols == s->ctx.ev_protocols);
    CHECK(back.evse_bad_protocols == 0 && back.ev_pnc_capable == s->ctx.ev_pnc_capable);
    CHECK(back.attempt == s->ctx.attempt && back.max_attempts == s->ctx.max_attempts);
    CHECK(back.same_reason_count == s->ctx.same_reason_count && back.hard_exit == s->ctx.hard_exit);
    CHECK(back.failure_row == s->ctx.failure_row && back.elapsed_ms == s->ctx.elapsed_ms);
    CHECK(back.session_budget_ms == s->ctx.session_budget_ms);
    CHECK(rp_plan_same_settings(&back.prev, &s->ctx.prev));
    CHECK(back.failed_count == s->ctx.failed_count);
    for (size_t i = 0; i < back.failed_count; ++i) {
        CHECK(rp_plan_same_settings(&back.failed[i], &s->ctx.failed[i]));
    }
    /* The round-tripped context gets the same gate and table answer. */
    rp_plan a, b;
    CHECK(rp_retry_allowed(&back) == rp_retry_allowed(&s->ctx));
    CHECK(rp_table_plan(&back, RP_TABLE_BEST_EFFORT, &a) == rp_table_plan(&s->ctx, RP_TABLE_BEST_EFFORT, &b));
    CHECK(rp_plan_same_settings(&a, &b));

    /* An AC charger round-trips too. */
    evcc_config cfg = base_cfg();
    evcc_init(s, &cfg);
    evcc_plug_in(s);
    evcc_begin_attempt(s);
    r = fail_result(26, 0, 1000);
    r.evse_type = RP_EVSE_AC;
    evcc_on_result(s, &r);
    CHECK(job_context(s, ctxt, sizeof ctxt) > 0);
    CHECK(strncmp(ctxt, "evse_type=ac\n", 13) == 0);
    CHECK(rp_ctx_parse(ctxt, strlen(ctxt), &back, err, sizeof err) == 0);
    CHECK(back.evse_type == RP_EVSE_AC && back.failure_row == 26);
}

/* The oldest failed tuples drop off after RP_MAX_FAILED. */
static void test_failed_window(void)
{
    evcc_state *s = &g_s;
    evcc_config cfg = base_cfg();
    cfg.max_attempts = 10;
    evcc_init(s, &cfg);
    evcc_plug_in(s);
    /* Alternate two rows so SAME_REASON never fires, and send AI plans that
     * differ in dwell so no settings repeat (the table alone gives up). */
    for (unsigned i = 0; i < 9; ++i) {
        evcc_begin_attempt(s);
        evcc_result r = fail_result((i % 2) ? 33 : 23, 0, 100);
        evcc_out o = evcc_on_result(s, &r);
        CHECK(o.done == 0 && s->job_ready == 1);
        char plan[256];
        snprintf(plan, sizeof plan,
                 "protocol=iso2\ntls=1\nauth=eim\nslac_dwell_ms=%u\ntimeout_pct=100\n"
                 "current_cap_pct=100\ngive_up=0\ndriver_message=\n",
                 4000u + 500u * i);
        o = evcc_on_set_plan(s, 1, s->epoch, plan, strlen(plan));
        CHECK(o.reply == EVCC_REPLY_OK && o.start_attempt == 1 && s->decision.source == RP_SRC_AI);
    }
    evcc_begin_attempt(s);
    evcc_result r = fail_result(33, 0, 100); /* attempt 9 failed on 23 */
    evcc_out o = evcc_on_result(s, &r);
    CHECK(s->attempts == 10 && s->ctx.attempt == 9);
    CHECK(s->ctx.failed_count == RP_MAX_FAILED);
    /* Ten failures, eight kept: the oldest is attempt 3 (dwell 4500). */
    CHECK(s->ctx.failed[0].slac_dwell_ms == 4500 && s->ctx.failed[RP_MAX_FAILED - 1].slac_dwell_ms == 8000);
    CHECK(o.done == 0 && s->job_ready == 1); /* 9 retries used of 10 */
}

/* Full trace + full history overflows EVCC_JOB_MAX: the oldest history lines
 * go first, the context and table are always kept whole. */
static void test_job_overflow(void)
{
    evcc_state *s = &g_s;
    start_episode(s);
    static char hist[EVCC_HISTORY_LINES * EVCC_LINE_MAX + 1];
    size_t used = 0;
    for (unsigned i = 0; i < EVCC_HISTORY_LINES; ++i) {
        used += (size_t)snprintf(hist + used, sizeof hist - used, "h%u-%0*u\n", i,
                                 (int)EVCC_LINE_MAX - 6, 0u);
    }
    evcc_load_history(s, hist, used);
    CHECK(s->history_count == EVCC_HISTORY_LINES);
    static evcc_result r;
    r = fail_result(23, 0, 3000);
    r.trace_count = EVCC_TRACE_LINES;
    for (unsigned i = 0; i < EVCC_TRACE_LINES; ++i) {
        snprintf(r.trace[i], EVCC_LINE_MAX, "t%02u-%0*u", i, (int)EVCC_LINE_MAX - 6, 0u);
    }
    evcc_on_result(s, &r);
    size_t jl = 0;
    const char *job = evcc_job_text(s, &jl);
    CHECK(s->job_ready == 1 && jl > 0 && jl < EVCC_JOB_MAX && strlen(job) == jl);
    CHECK(strstr(job, "[context]\nevse_type=dc\n") != NULL);
    CHECK(strstr(job, "\nt00-") != NULL && strstr(job, "\nt31-") != NULL);
    CHECK(strstr(job, "\nh0-") == NULL);          /* oldest history dropped */
    CHECK(strstr(job, "\nh7-") != NULL);          /* newest history kept */
    const char *tab = strstr(job, "[table]\nprotocol=");
    CHECK(tab != NULL && job[jl - 1] == '\n');
}

/* ---- framing and TCP ------------------------------------------------------------ */

static void test_frames(void)
{
    uint8_t h[EVCC_V2GTP_HEADER_LEN];
    evcc_frame_header(h, EVCC_PT_JOB, 0x01020304u);
    CHECK(h[0] == 0x01 && h[1] == 0xFE && h[2] == 0xA0 && h[3] == 0x03);
    CHECK(h[4] == 0x01 && h[5] == 0x02 && h[6] == 0x03 && h[7] == 0x04);
    uint16_t t = 0;
    uint32_t n = 0;
    CHECK(evcc_frame_parse_header(h, &t, &n) == -1); /* > EVCC_MAX_PAYLOAD */
    evcc_frame_header(h, EVCC_PT_PLAN, EVCC_MAX_PAYLOAD);
    CHECK(evcc_frame_parse_header(h, &t, &n) == 0 && t == EVCC_PT_PLAN && n == EVCC_MAX_PAYLOAD);
    h[0] = 0x02;
    CHECK(evcc_frame_parse_header(h, &t, &n) == -1);
    h[0] = 0x01;
    h[1] = 0xFF;
    CHECK(evcc_frame_parse_header(h, &t, &n) == -1);
}

static int64_t mono_ms(void)
{
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (int64_t)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}

/* Listening socket on 127.0.0.1 with a kernel-chosen port. */
static int listen_any(uint16_t *port)
{
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in a;
    memset(&a, 0, sizeof a);
    a.sin_family = AF_INET;
    a.sin_port = 0;
    if (fd < 0 || inet_pton(AF_INET, "127.0.0.1", &a.sin_addr) != 1 || bind(fd, (struct sockaddr *)&a, sizeof a) != 0 || listen(fd, 4) != 0) {
        return -1;
    }
    socklen_t sl = sizeof a;
    getsockname(fd, (struct sockaddr *)&a, &sl);
    *port = ntohs(a.sin_port);
    return fd;
}

static int read_n(int fd, uint8_t *p, size_t n)
{
    while (n > 0) {
        ssize_t r = read(fd, p, n);
        if (r <= 0) {
            return -1;
        }
        p += r;
        n -= (size_t)r;
    }
    return 0;
}

typedef struct {
    int lfd;
    int bad_header;
} server_arg;

/* Accept one client, read one frame, reply with type + 1 and the same
 * payload (or with a broken header). */
static void *server_main(void *p)
{
    server_arg *a = p;
    int c = accept(a->lfd, NULL, NULL);
    if (c < 0) {
        return NULL;
    }
    uint8_t h[EVCC_V2GTP_HEADER_LEN];
    uint8_t body[EVCC_MAX_PAYLOAD];
    uint16_t t = 0;
    uint32_t n = 0;
    if (read_n(c, h, sizeof h) == 0 && evcc_frame_parse_header(h, &t, &n) == 0 &&
        read_n(c, body, n) == 0) {
        evcc_frame_header(h, (uint16_t)(t + 1), n);
        if (a->bad_header) {
            h[1] = 0x00;
        }
        if (write(c, h, sizeof h) == (ssize_t)sizeof h && n > 0) {
            if (write(c, body, n) != (ssize_t)n) {
                /* the client reports the short frame */
            }
        }
    }
    close(c);
    return NULL;
}

static void test_net(void)
{
    char resp[64];
    uint16_t rtype = 0;
    size_t rlen = 0;
    uint16_t port = 0;

    /* Echo with a different type. */
    server_arg a = { listen_any(&port), 0 };
    CHECK(a.lfd >= 0);
    pthread_t th;
    pthread_create(&th, NULL, server_main, &a);
    int rc = evcc_net_exchange("127.0.0.1", port, EVCC_PT_SIM_TEXT, "hello", 5, &rtype, resp,
                               sizeof resp, &rlen, 2000);
    pthread_join(th, NULL);
    close(a.lfd);
    CHECK(rc == 0 && rtype == EVCC_PT_JOB && rlen == 5 && strcmp(resp, "hello") == 0);

    /* "localhost" resolves too. */
    a.lfd = listen_any(&port);
    pthread_create(&th, NULL, server_main, &a);
    rc = evcc_net_exchange("localhost", port, EVCC_PT_JOB, "x", 1, &rtype, resp, sizeof resp, &rlen,
                           2000);
    pthread_join(th, NULL);
    close(a.lfd);
    CHECK(rc == 0 && rtype == EVCC_PT_PLAN && rlen == 1);

    /* Reply larger than the buffer: EMSGSIZE. */
    a.lfd = listen_any(&port);
    pthread_create(&th, NULL, server_main, &a);
    errno = 0;
    rc = evcc_net_exchange("127.0.0.1", port, EVCC_PT_JOB, "hello", 5, &rtype, resp, 5, &rlen, 2000);
    int e = errno;
    pthread_join(th, NULL);
    close(a.lfd);
    CHECK(rc == -1 && e == EMSGSIZE);

    /* Broken reply header: EPROTO. */
    a.lfd = listen_any(&port);
    a.bad_header = 1;
    pthread_create(&th, NULL, server_main, &a);
    errno = 0;
    rc = evcc_net_exchange("127.0.0.1", port, EVCC_PT_JOB, "hello", 5, &rtype, resp, sizeof resp,
                           &rlen, 2000);
    e = errno;
    pthread_join(th, NULL);
    close(a.lfd);
    CHECK(rc == -1 && e == EPROTO);

    /* Accepted (by the kernel backlog) but never answered: ETIMEDOUT on time. */
    int lfd = listen_any(&port);
    int64_t t0 = mono_ms();
    errno = 0;
    rc = evcc_net_exchange("127.0.0.1", port, EVCC_PT_JOB, "hello", 5, &rtype, resp, sizeof resp,
                           &rlen, 300);
    e = errno;
    int64_t took = mono_ms() - t0;
    close(lfd);
    CHECK(rc == -1 && e == ETIMEDOUT);
    CHECK(took >= 290 && took <= 300 + 200);

    /* Nobody listening: ECONNREFUSED. */
    lfd = listen_any(&port);
    close(lfd);
    errno = 0;
    rc = evcc_net_exchange("127.0.0.1", port, EVCC_PT_JOB, "hello", 5, &rtype, resp, sizeof resp,
                           &rlen, 1000);
    e = errno;
    CHECK(rc == -1 && e == ECONNREFUSED);

    /* Request over the payload limit is refused before connecting. */
    static char big[EVCC_MAX_PAYLOAD + 1];
    errno = 0;
    rc = evcc_net_exchange("127.0.0.1", port, EVCC_PT_JOB, big, sizeof big, &rtype, resp,
                           sizeof resp, &rlen, 1000);
    CHECK(rc == -1 && errno == EMSGSIZE);
}

int main(void)
{
    test_config();
    test_result();
    test_small_formats();
    test_ai_episode();
    test_invalid_plan();
    test_late_plan();
    test_planner_waiting();
    test_no_retry_paths();
    test_context_and_guards();
    test_failed_window();
    test_job_overflow();
    test_frames();
    test_net();
    printf("%d/%d checks passed\n", g_total - g_failed, g_total);
    return g_failed == 0 ? 0 : 1;
}
