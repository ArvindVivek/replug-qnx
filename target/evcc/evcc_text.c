/*
 * Strict text formats of the evcc layer: evcc.conf, the session request and
 * result exchanged with the simulator, and the small helpers evccd needs to
 * read a job and name a history file.
 *
 * Same rules as target/core/rp_text.c: every key exactly once, unknown keys
 * are errors, numbers are plain decimal digits, and nothing is trimmed
 * except a trailing carriage return. Plain C11, no OS calls.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include "evcc.h"

#include <stdio.h>
#include <string.h>

/* Config ranges, as documented in the CONFIG block of evcc.h. 1000 A is above
 * any DC fast charger in service; 10 automatic retries is far past the point
 * where ChargeX would have a driver replug by hand. */
#define CFG_REQUEST_A_MAX 1000u
#define CFG_MAX_ATTEMPTS_MAX 10u
/* delivered_a in a result: the EV never draws more than it can request. */
#define RESULT_DELIVERED_A_MAX CFG_REQUEST_A_MAX

/* ---- small helpers (same approach as rp_text.c) -------------------------- */

static void set_err(char *err, size_t errlen, const char *what, const char *key, size_t keylen)
{
    if (err == NULL || errlen == 0) {
        return;
    }
    if (keylen > 40) {
        keylen = 40;
    }
    snprintf(err, errlen, "%s: %.*s", what, (int)keylen, key ? key : "");
}

static int span_eq(const char *s, size_t n, const char *lit)
{
    size_t m = strlen(lit);
    return n == m && memcmp(s, lit, n) == 0;
}

/* Plain decimal, no sign, no spaces, value <= max. */
static int parse_uint(const char *s, size_t n, uint32_t max, uint32_t *out)
{
    if (n == 0 || n > 10) {
        return -1;
    }
    uint64_t v = 0;
    for (size_t i = 0; i < n; ++i) {
        if (s[i] < '0' || s[i] > '9') {
            return -1;
        }
        v = v * 10u + (uint64_t)(s[i] - '0');
    }
    if (v > max) {
        return -1;
    }
    *out = (uint32_t)v;
    return 0;
}

static int parse_range(const char *s, size_t n, uint32_t min, uint32_t max, uint32_t *out)
{
    uint32_t u = 0;
    if (parse_uint(s, n, max, &u) != 0 || u < min) {
        return -1;
    }
    *out = u;
    return 0;
}

static int parse_bool(const char *s, size_t n, uint8_t *out)
{
    if (span_eq(s, n, "0")) { *out = 0; return 0; }
    if (span_eq(s, n, "1")) { *out = 1; return 0; }
    return -1;
}

static int parse_auth(const char *s, size_t n, rp_auth *out)
{
    if (span_eq(s, n, "eim")) { *out = RP_AUTH_EIM; return 0; }
    if (span_eq(s, n, "pnc")) { *out = RP_AUTH_PNC; return 0; }
    return -1;
}

/* Comma-separated protocol names, at least one, none twice. */
static int parse_proto_list(const char *s, size_t n, uint8_t *mask)
{
    *mask = 0;
    if (n == 0) {
        return -1;
    }
    size_t start = 0;
    for (size_t i = 0; i <= n; ++i) {
        if (i == n || s[i] == ',') {
            rp_proto p;
            if (rp_proto_from_name(s + start, i - start, &p) != 0) {
                return -1;
            }
            if (*mask & RP_PROTO_BIT(p)) {
                return -1; /* listed twice */
            }
            *mask |= RP_PROTO_BIT(p);
            start = i + 1;
        }
    }
    return 0;
}

/* Highest protocol first, the order evcc.conf and the simulator use. */
static int format_proto_list(uint8_t mask, char *buf, size_t cap)
{
    size_t used = 0;
    buf[0] = '\0';
    for (int p = RP_PROTO_COUNT - 1; p >= 0; --p) {
        if (!(mask & RP_PROTO_BIT(p))) {
            continue;
        }
        int n = snprintf(buf + used, cap - used, "%s%s", used ? "," : "", rp_proto_name((rp_proto)p));
        if (n < 0 || (size_t)n >= cap - used) {
            return -1;
        }
        used += (size_t)n;
    }
    return (int)used;
}

/* Iterate raw lines: returns 1 and the line without '\n' (and without a
 * trailing '\r'), 0 at end. Blank lines are returned too. */
typedef struct {
    const char *p;
    const char *end;
} line_iter;

static int next_line(line_iter *it, const char **ls, size_t *ln)
{
    if (it->p >= it->end) {
        return 0;
    }
    const char *s = it->p;
    const char *le = memchr(s, '\n', (size_t)(it->end - s));
    if (le == NULL) {
        le = it->end;
    }
    it->p = (le < it->end) ? le + 1 : it->end;
    const char *lend = le;
    if (lend > s && lend[-1] == '\r') {
        --lend;
    }
    *ls = s;
    *ln = (size_t)(lend - s);
    return 1;
}

/* Split at the FIRST '='. -1 when there is no '=' or the key is empty. */
static int split_kv(const char *ls, size_t ln, const char **k, size_t *kn, const char **v, size_t *vn)
{
    const char *eq = memchr(ls, '=', ln);
    if (eq == NULL || eq == ls) {
        return -1;
    }
    *k = ls;
    *kn = (size_t)(eq - ls);
    *v = eq + 1;
    *vn = ln - *kn - 1;
    return 0;
}

static int key_index(const char *const *keys, int count, const char *k, size_t kn)
{
    for (int i = 0; i < count; ++i) {
        if (span_eq(k, kn, keys[i])) {
            return i;
        }
    }
    return -1;
}

/* ---- config --------------------------------------------------------------- */

enum {
    CF_EV_PROTOCOLS, CF_EV_PNC, CF_EV_REQUEST_A,
    CF_FIRST_PROTOCOL, CF_FIRST_TLS, CF_FIRST_AUTH, CF_FIRST_DWELL, CF_FIRST_TIMEOUT, CF_FIRST_CAP,
    CF_MAX_ATTEMPTS, CF_BUDGET, CF_DEADLINE, CF_VARIANT,
    CF_COUNT
};
static const char *const k_cfg_keys[CF_COUNT] = {
    "ev_protocols", "ev_pnc", "ev_request_a",
    "first.protocol", "first.tls", "first.auth", "first.slac_dwell_ms", "first.timeout_pct",
    "first.current_cap_pct",
    "max_attempts", "session_budget_ms", "deadline_ms", "variant",
};

static int set_cfg_field(evcc_config *c, int idx, const char *v, size_t vn)
{
    uint32_t u = 0;
    switch (idx) {
    case CF_EV_PROTOCOLS: return parse_proto_list(v, vn, &c->ev_protocols);
    case CF_EV_PNC: return parse_bool(v, vn, &c->ev_pnc);
    case CF_EV_REQUEST_A:
        if (parse_range(v, vn, 1, CFG_REQUEST_A_MAX, &u) != 0) return -1;
        c->ev_request_a = (uint16_t)u;
        return 0;
    case CF_FIRST_PROTOCOL: return rp_proto_from_name(v, vn, &c->first.protocol);
    case CF_FIRST_TLS: return parse_bool(v, vn, &c->first.tls);
    case CF_FIRST_AUTH: return parse_auth(v, vn, &c->first.auth);
    case CF_FIRST_DWELL:
        if (parse_range(v, vn, RP_DWELL_MIN_MS, RP_DWELL_MAX_MS, &u) != 0) return -1;
        c->first.slac_dwell_ms = (uint16_t)u;
        return 0;
    case CF_FIRST_TIMEOUT:
        if (parse_range(v, vn, RP_TIMEOUT_PCT_MIN, RP_TIMEOUT_PCT_MAX, &u) != 0) return -1;
        c->first.timeout_pct = (uint16_t)u;
        return 0;
    case CF_FIRST_CAP:
        if (parse_range(v, vn, RP_CAP_PCT_MIN, RP_CAP_PCT_MAX, &u) != 0) return -1;
        c->first.current_cap_pct = (uint8_t)u;
        return 0;
    case CF_MAX_ATTEMPTS:
        if (parse_range(v, vn, 1, CFG_MAX_ATTEMPTS_MAX, &u) != 0) return -1;
        c->max_attempts = (uint8_t)u;
        return 0;
    case CF_BUDGET: return parse_range(v, vn, 1, RP_SESSION_BUDGET_MAX_MS, &c->session_budget_ms);
    case CF_DEADLINE:
        return parse_range(v, vn, EVCC_DEADLINE_MIN_MS, EVCC_DEADLINE_MAX_MS, &c->deadline_ms);
    case CF_VARIANT:
        if (span_eq(v, vn, "appendix")) { c->variant = RP_TABLE_APPENDIX_C; return 0; }
        if (span_eq(v, vn, "best")) { c->variant = RP_TABLE_BEST_EFFORT; return 0; }
        return -1;
    default: return -1;
    }
}

int evcc_config_parse(const char *text, size_t len, evcc_config *out, char *err, size_t errlen)
{
    evcc_config c;
    memset(&c, 0, sizeof c);
    rp_plan_default(&c.first);
    unsigned seen = 0;
    line_iter it = { text, text + len };
    const char *ls, *k, *v;
    size_t ln, kn, vn;
    while (next_line(&it, &ls, &ln)) {
        if (ln == 0 || ls[0] == '#') {
            continue;
        }
        if (split_kv(ls, ln, &k, &kn, &v, &vn) != 0) {
            set_err(err, errlen, "line without '='", ls, ln);
            return -1;
        }
        int idx = key_index(k_cfg_keys, CF_COUNT, k, kn);
        if (idx < 0) {
            set_err(err, errlen, "unknown key", k, kn);
            return -1;
        }
        if (seen & (1u << idx)) {
            set_err(err, errlen, "duplicate key", k, kn);
            return -1;
        }
        seen |= 1u << idx;
        if (set_cfg_field(&c, idx, v, vn) != 0) {
            set_err(err, errlen, "bad value for", k, kn);
            return -1;
        }
    }
    for (int i = 0; i < CF_COUNT; ++i) {
        if (!(seen & (1u << i))) {
            set_err(err, errlen, "missing key", k_cfg_keys[i], strlen(k_cfg_keys[i]));
            return -1;
        }
    }
    *out = c;
    return 0;
}

/* ---- session result ------------------------------------------------------- */

enum {
    RK_EVSE_ID, RK_EVSE_TYPE, RK_OK, RK_GAVE_UP, RK_ROW, RK_HARD_EXIT, RK_ELAPSED,
    RK_DELIVERED, RK_SELECTED,
    RK_COUNT
};
static const char *const k_result_keys[RK_COUNT] = {
    "evse_id", "evse_type", "ok", "gave_up", "row", "hard_exit", "elapsed_ms",
    "delivered_a", "selected",
};

static int set_result_field(evcc_result *r, int idx, const char *v, size_t vn)
{
    uint32_t u = 0;
    switch (idx) {
    case RK_EVSE_ID:
        if (vn == 0 || vn > EVCC_EVSE_ID_MAX) return -1;
        for (size_t i = 0; i < vn; ++i) {
            if (v[i] < 0x20 || v[i] > 0x7e) return -1; /* printable ASCII only */
        }
        memcpy(r->evse_id, v, vn);
        r->evse_id[vn] = '\0';
        return 0;
    case RK_EVSE_TYPE:
        if (span_eq(v, vn, "dc")) { r->evse_type = RP_EVSE_DC; return 0; }
        if (span_eq(v, vn, "ac")) { r->evse_type = RP_EVSE_AC; return 0; }
        return -1;
    case RK_OK: return parse_bool(v, vn, &r->ok);
    case RK_GAVE_UP: return parse_bool(v, vn, &r->gave_up);
    case RK_ROW:
        if (parse_uint(v, vn, RP_ROW_COUNT, &u) != 0) return -1;
        r->row = (int)u;
        return 0;
    case RK_HARD_EXIT: return parse_bool(v, vn, &r->hard_exit);
    case RK_ELAPSED: return parse_uint(v, vn, UINT32_MAX, &r->elapsed_ms);
    case RK_DELIVERED:
        if (span_eq(v, vn, "-1")) { r->delivered_a = -1; return 0; }
        if (parse_uint(v, vn, RESULT_DELIVERED_A_MAX, &u) != 0) return -1;
        r->delivered_a = (int)u;
        return 0;
    case RK_SELECTED: {
        rp_proto p;
        if (span_eq(v, vn, "none")) { r->selected = -1; return 0; }
        if (rp_proto_from_name(v, vn, &p) != 0) return -1;
        r->selected = (int)p;
        return 0;
    }
    default: return -1;
    }
}

int evcc_result_parse(const char *text, size_t len, evcc_result *out, char *err, size_t errlen)
{
    evcc_result r; /* ~6.5 KB; built aside so *out is untouched on an error */
    memset(&r, 0, sizeof r);
    line_iter it = { text, text + len };
    const char *ls, *k, *v;
    size_t ln, kn, vn;

    if (!next_line(&it, &ls, &ln) || split_kv(ls, ln, &k, &kn, &v, &vn) != 0 ||
        !span_eq(k, kn, "type")) {
        set_err(err, errlen, "first line must be", "type=", 5);
        return -1;
    }
    int is_error = 0;
    if (span_eq(v, vn, "error")) {
        is_error = 1;
    } else if (!span_eq(v, vn, "result")) {
        set_err(err, errlen, "bad value for", "type", 4);
        return -1;
    }

    unsigned seen = 0;
    int in_trace = 0;
    const char *reason = NULL;
    size_t reason_len = 0;
    while (next_line(&it, &ls, &ln)) {
        if (ln == 0) {
            set_err(err, errlen, "blank line", "", 0);
            return -1;
        }
        if (split_kv(ls, ln, &k, &kn, &v, &vn) != 0) {
            set_err(err, errlen, "line without '='", ls, ln);
            return -1;
        }
        if (is_error) {
            if (!span_eq(k, kn, "error")) {
                set_err(err, errlen, "unknown key", k, kn);
                return -1;
            }
            if (reason != NULL) {
                set_err(err, errlen, "duplicate key", k, kn);
                return -1;
            }
            reason = v;
            reason_len = vn;
            continue;
        }
        if (span_eq(k, kn, "trace")) {
            if (r.trace_count >= EVCC_TRACE_LINES) {
                set_err(err, errlen, "too many lines", k, kn);
                return -1;
            }
            if (vn >= EVCC_LINE_MAX || memchr(v, '\0', vn) != NULL) {
                set_err(err, errlen, "bad value for", k, kn);
                return -1;
            }
            memcpy(r.trace[r.trace_count], v, vn);
            r.trace[r.trace_count][vn] = '\0';
            ++r.trace_count;
            in_trace = 1;
            continue;
        }
        int idx = key_index(k_result_keys, RK_COUNT, k, kn);
        if (idx < 0) {
            set_err(err, errlen, "unknown key", k, kn);
            return -1;
        }
        if (in_trace) {
            set_err(err, errlen, "key after trace", k, kn);
            return -1;
        }
        if (seen & (1u << idx)) {
            set_err(err, errlen, "duplicate key", k, kn);
            return -1;
        }
        seen |= 1u << idx;
        if (set_result_field(&r, idx, v, vn) != 0) {
            set_err(err, errlen, "bad value for", k, kn);
            return -1;
        }
    }

    if (is_error) {
        if (reason == NULL) {
            set_err(err, errlen, "missing key", "error", 5);
            return -1;
        }
        if (err != NULL && errlen > 0) {
            snprintf(err, errlen, "%.*s", (int)reason_len, reason);
        }
        return 1;
    }
    for (int i = 0; i < RK_COUNT; ++i) {
        if (!(seen & (1u << i))) {
            set_err(err, errlen, "missing key", k_result_keys[i], strlen(k_result_keys[i]));
            return -1;
        }
    }
    if (r.ok && r.gave_up) {
        set_err(err, errlen, "ok and gave_up both set", "", 0);
        return -1;
    }
    if ((r.ok || r.gave_up) && r.row != 0) {
        set_err(err, errlen, "row must be 0 when ok or gave_up", "", 0);
        return -1;
    }
    *out = r;
    return 0;
}

/* ---- session request ------------------------------------------------------ */

int evcc_request_format(const evcc_config *cfg, const rp_plan *plan, char *buf, size_t cap)
{
    char protos[32];
    if (cap == 0 || format_proto_list(cfg->ev_protocols, protos, sizeof protos) < 0) {
        return -1;
    }
    int n = snprintf(buf, cap,
                     "type=session\nev.protocols=%s\nev.pnc=%u\nev.request_a=%u\n"
                     "plan.protocol=%s\nplan.tls=%u\nplan.auth=%s\nplan.slac_dwell_ms=%u\n"
                     "plan.timeout_pct=%u\nplan.current_cap_pct=%u\nplan.give_up=%u\n"
                     "plan.driver_message=%s\n",
                     protos, (unsigned)cfg->ev_pnc, (unsigned)cfg->ev_request_a,
                     rp_proto_name(plan->protocol), (unsigned)plan->tls,
                     plan->auth == RP_AUTH_PNC ? "pnc" : "eim", (unsigned)plan->slac_dwell_ms,
                     (unsigned)plan->timeout_pct, (unsigned)plan->current_cap_pct,
                     (unsigned)plan->give_up, plan->driver_message);
    if (n < 0 || (size_t)n >= cap) {
        return -1;
    }
    return n;
}

/* ---- job and history helpers --------------------------------------------- */

int evcc_job_epoch(const char *job, size_t len, uint32_t *epoch)
{
    line_iter it = { job, job + len };
    const char *ls, *k, *v;
    size_t ln, kn, vn;
    if (!next_line(&it, &ls, &ln) || split_kv(ls, ln, &k, &kn, &v, &vn) != 0 ||
        !span_eq(k, kn, "epoch")) {
        return -1;
    }
    return parse_uint(v, vn, UINT32_MAX, epoch);
}

static int file_name_byte_ok(char c)
{
    return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
           c == '.' || c == '_' || c == '-';
}

int evcc_history_file_name(const char *evse_id, char *buf, size_t cap)
{
    size_t n = strlen(evse_id);
    if (n == 0 || n >= cap) {
        return -1;
    }
    for (size_t i = 0; i < n; ++i) {
        buf[i] = file_name_byte_ok(evse_id[i]) ? evse_id[i] : '_';
    }
    /* A leading '.' would let an id of "." or ".." name the directory itself
     * (or hide the file), so it is mapped too. */
    if (buf[0] == '.') {
        buf[0] = '_';
    }
    buf[n] = '\0';
    return (int)n;
}
