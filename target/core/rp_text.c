/*
 * Strict key=value text formats for plans and failure contexts.
 *
 * Plans cross a trust boundary (they come from the AI via the host bridge),
 * so the parser is deliberately unforgiving: every key must appear exactly
 * once, unknown keys are errors, numbers are plain decimal digits, and
 * nothing is trimmed except a trailing carriage return.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include "rp_core.h"

#include <stdio.h>
#include <string.h>

/* ---- small helpers ------------------------------------------------------- */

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

static int parse_bool(const char *s, size_t n, uint8_t *out)
{
    if (span_eq(s, n, "0")) { *out = 0; return 0; }
    if (span_eq(s, n, "1")) { *out = 1; return 0; }
    return -1;
}

const char *rp_proto_name(rp_proto p)
{
    switch (p) {
    case RP_PROTO_DIN: return "din";
    case RP_PROTO_ISO2: return "iso2";
    case RP_PROTO_ISO20: return "iso20";
    case RP_PROTO_COUNT: break;
    }
    return "invalid";
}

int rp_proto_from_name(const char *s, size_t n, rp_proto *out)
{
    if (span_eq(s, n, "din")) { *out = RP_PROTO_DIN; return 0; }
    if (span_eq(s, n, "iso2")) { *out = RP_PROTO_ISO2; return 0; }
    if (span_eq(s, n, "iso20")) { *out = RP_PROTO_ISO20; return 0; }
    return -1;
}

static int parse_auth(const char *s, size_t n, rp_auth *out)
{
    if (span_eq(s, n, "eim")) { *out = RP_AUTH_EIM; return 0; }
    if (span_eq(s, n, "pnc")) { *out = RP_AUTH_PNC; return 0; }
    return -1;
}

/* Comma-separated protocol names; empty allowed when allow_empty. */
static int parse_proto_list(const char *s, size_t n, int allow_empty, uint8_t *mask)
{
    *mask = 0;
    if (n == 0) {
        return allow_empty ? 0 : -1;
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

/* Iterate lines: returns 1 and sets key/value spans, 0 at end, -1 on a
 * line without '='. Blank lines and lines starting with '#' are skipped. */
typedef struct {
    const char *p;
    const char *end;
} line_iter;

static int next_kv(line_iter *it, const char **k, size_t *kn, const char **v, size_t *vn)
{
    while (it->p < it->end) {
        const char *ls = it->p;
        const char *le = memchr(ls, '\n', (size_t)(it->end - ls));
        if (le == NULL) {
            le = it->end;
        }
        it->p = (le < it->end) ? le + 1 : it->end;
        const char *lend = le;
        if (lend > ls && lend[-1] == '\r') {
            --lend;
        }
        if (lend == ls || *ls == '#') {
            continue;
        }
        const char *eq = memchr(ls, '=', (size_t)(lend - ls));
        if (eq == NULL || eq == ls) {
            *k = ls;
            *kn = (size_t)(lend - ls);
            return -1;
        }
        *k = ls;
        *kn = (size_t)(eq - ls);
        *v = eq + 1;
        *vn = (size_t)(lend - (eq + 1));
        return 1;
    }
    return 0;
}

/* ---- plan fields (shared by the plan parser and the ctx "prev." keys) ---- */

enum {
    PK_PROTOCOL, PK_TLS, PK_AUTH, PK_DWELL, PK_TIMEOUT, PK_CAP, PK_GIVE_UP, PK_MESSAGE, PK_COUNT
};
static const char *const k_plan_keys[PK_COUNT] = {
    "protocol", "tls", "auth", "slac_dwell_ms", "timeout_pct", "current_cap_pct",
    "give_up", "driver_message",
};

static int plan_key_index(const char *k, size_t n)
{
    for (int i = 0; i < PK_COUNT; ++i) {
        if (span_eq(k, n, k_plan_keys[i])) {
            return i;
        }
    }
    return -1;
}

static int set_plan_field(rp_plan *p, int idx, const char *v, size_t vn)
{
    uint32_t u = 0;
    switch (idx) {
    case PK_PROTOCOL: return rp_proto_from_name(v, vn, &p->protocol);
    case PK_TLS: return parse_bool(v, vn, &p->tls);
    case PK_AUTH: return parse_auth(v, vn, &p->auth);
    case PK_DWELL:
        if (parse_uint(v, vn, UINT16_MAX, &u) != 0) return -1;
        p->slac_dwell_ms = (uint16_t)u;
        return 0;
    case PK_TIMEOUT:
        if (parse_uint(v, vn, UINT16_MAX, &u) != 0) return -1;
        p->timeout_pct = (uint16_t)u;
        return 0;
    case PK_CAP:
        if (parse_uint(v, vn, UINT8_MAX, &u) != 0) return -1;
        p->current_cap_pct = (uint8_t)u;
        return 0;
    case PK_GIVE_UP: return parse_bool(v, vn, &p->give_up);
    case PK_MESSAGE:
        if (vn > RP_MSG_MAX || memchr(v, '\0', vn) != NULL) return -1;
        memcpy(p->driver_message, v, vn);
        p->driver_message[vn] = '\0';
        return 0;
    default: return -1;
    }
}

void rp_plan_default(rp_plan *p)
{
    memset(p, 0, sizeof *p);
    p->protocol = RP_PROTO_ISO2;
    p->tls = 1;
    p->auth = RP_AUTH_EIM;
    p->slac_dwell_ms = RP_DWELL_TYPICAL_MS;
    p->timeout_pct = RP_TIMEOUT_PCT_MIN;
    p->current_cap_pct = RP_CAP_PCT_MAX;
}

int rp_plan_parse(const char *text, size_t len, rp_plan *out, char *err, size_t errlen)
{
    rp_plan p;
    rp_plan_default(&p);
    unsigned seen = 0;
    line_iter it = { text, text + len };
    const char *k, *v;
    size_t kn, vn;
    int r;
    while ((r = next_kv(&it, &k, &kn, &v, &vn)) != 0) {
        if (r < 0) {
            set_err(err, errlen, "line without '='", k, kn);
            return -1;
        }
        int idx = plan_key_index(k, kn);
        if (idx < 0) {
            set_err(err, errlen, "unknown key", k, kn);
            return -1;
        }
        if (seen & (1u << idx)) {
            set_err(err, errlen, "duplicate key", k, kn);
            return -1;
        }
        seen |= 1u << idx;
        if (set_plan_field(&p, idx, v, vn) != 0) {
            set_err(err, errlen, "bad value for", k, kn);
            return -1;
        }
    }
    for (int i = 0; i < PK_COUNT; ++i) {
        if (!(seen & (1u << i))) {
            set_err(err, errlen, "missing key", k_plan_keys[i], strlen(k_plan_keys[i]));
            return -1;
        }
    }
    *out = p;
    return 0;
}

int rp_plan_format(const rp_plan *p, char *buf, size_t len)
{
    int n = snprintf(buf, len,
                     "protocol=%s\ntls=%u\nauth=%s\nslac_dwell_ms=%u\ntimeout_pct=%u\n"
                     "current_cap_pct=%u\ngive_up=%u\ndriver_message=%s\n",
                     rp_proto_name(p->protocol), (unsigned)p->tls,
                     p->auth == RP_AUTH_PNC ? "pnc" : "eim", (unsigned)p->slac_dwell_ms,
                     (unsigned)p->timeout_pct, (unsigned)p->current_cap_pct,
                     (unsigned)p->give_up, p->driver_message);
    if (n < 0 || (size_t)n >= len) {
        return -1;
    }
    return n;
}

/* ---- failure context ----------------------------------------------------- */

enum {
    CK_EVSE_TYPE, CK_EV_PROTOCOLS, CK_EVSE_BAD, CK_EV_PNC, CK_ATTEMPT, CK_MAX_ATTEMPTS,
    CK_SAME_REASON, CK_HARD_EXIT, CK_ROW, CK_ELAPSED, CK_BUDGET,
    CK_PREV_PROTOCOL, CK_PREV_TLS, CK_PREV_AUTH, CK_PREV_DWELL, CK_PREV_TIMEOUT, CK_PREV_CAP,
    CK_COUNT
};
static const char *const k_ctx_keys[CK_COUNT] = {
    "evse_type", "ev_protocols", "evse_bad_protocols", "ev_pnc", "attempt", "max_attempts",
    "same_reason_count", "hard_exit", "failure_row", "elapsed_ms", "session_budget_ms",
    "prev.protocol", "prev.tls", "prev.auth", "prev.slac_dwell_ms", "prev.timeout_pct",
    "prev.current_cap_pct",
};

/* failed=<protocol>,<tls>,<auth>,<slac_dwell_ms>,<timeout_pct>,<current_cap_pct> */
static int parse_failed(const char *v, size_t vn, rp_plan *out)
{
    const int order[6] = { PK_PROTOCOL, PK_TLS, PK_AUTH, PK_DWELL, PK_TIMEOUT, PK_CAP };
    rp_plan p;
    rp_plan_default(&p);
    size_t start = 0;
    int field = 0;
    for (size_t i = 0; i <= vn; ++i) {
        if (i == vn || v[i] == ',') {
            if (field >= 6 || set_plan_field(&p, order[field], v + start, i - start) != 0) {
                return -1;
            }
            ++field;
            start = i + 1;
        }
    }
    if (field != 6) {
        return -1;
    }
    *out = p;
    return 0;
}

static int set_ctx_field(rp_ctx *c, int idx, const char *v, size_t vn)
{
    uint32_t u = 0;
    uint8_t b = 0;
    switch (idx) {
    case CK_EVSE_TYPE:
        if (span_eq(v, vn, "dc")) { c->evse_type = RP_EVSE_DC; return 0; }
        if (span_eq(v, vn, "ac")) { c->evse_type = RP_EVSE_AC; return 0; }
        return -1;
    case CK_EV_PROTOCOLS: return parse_proto_list(v, vn, 0, &c->ev_protocols);
    case CK_EVSE_BAD: return parse_proto_list(v, vn, 1, &c->evse_bad_protocols);
    case CK_EV_PNC:
        if (parse_bool(v, vn, &b) != 0) return -1;
        c->ev_pnc_capable = b;
        return 0;
    case CK_ATTEMPT:
    case CK_MAX_ATTEMPTS:
    case CK_SAME_REASON:
        if (parse_uint(v, vn, UINT8_MAX, &u) != 0) return -1;
        if (idx == CK_ATTEMPT) c->attempt = (uint8_t)u;
        else if (idx == CK_MAX_ATTEMPTS) c->max_attempts = (uint8_t)u;
        else c->same_reason_count = (uint8_t)u;
        return 0;
    case CK_HARD_EXIT:
        if (parse_bool(v, vn, &b) != 0) return -1;
        c->hard_exit = b;
        return 0;
    case CK_ROW:
        if (parse_uint(v, vn, 255, &u) != 0) return -1;
        c->failure_row = (int)u;
        return 0;
    case CK_ELAPSED:
        return parse_uint(v, vn, UINT32_MAX, &c->elapsed_ms);
    case CK_BUDGET:
        return parse_uint(v, vn, UINT32_MAX, &c->session_budget_ms);
    case CK_PREV_PROTOCOL: return set_plan_field(&c->prev, PK_PROTOCOL, v, vn);
    case CK_PREV_TLS: return set_plan_field(&c->prev, PK_TLS, v, vn);
    case CK_PREV_AUTH: return set_plan_field(&c->prev, PK_AUTH, v, vn);
    case CK_PREV_DWELL: return set_plan_field(&c->prev, PK_DWELL, v, vn);
    case CK_PREV_TIMEOUT: return set_plan_field(&c->prev, PK_TIMEOUT, v, vn);
    case CK_PREV_CAP: return set_plan_field(&c->prev, PK_CAP, v, vn);
    default: return -1;
    }
}

int rp_ctx_parse(const char *text, size_t len, rp_ctx *out, char *err, size_t errlen)
{
    rp_ctx c;
    memset(&c, 0, sizeof c);
    rp_plan_default(&c.prev);
    uint32_t seen = 0;
    line_iter it = { text, text + len };
    const char *k, *v;
    size_t kn, vn;
    int r;
    while ((r = next_kv(&it, &k, &kn, &v, &vn)) != 0) {
        if (r < 0) {
            set_err(err, errlen, "line without '='", k, kn);
            return -1;
        }
        if (span_eq(k, kn, "failed")) {
            if (c.failed_count >= RP_MAX_FAILED ||
                parse_failed(v, vn, &c.failed[c.failed_count]) != 0) {
                set_err(err, errlen, "bad value for", k, kn);
                return -1;
            }
            ++c.failed_count;
            continue;
        }
        int idx = -1;
        for (int i = 0; i < CK_COUNT; ++i) {
            if (span_eq(k, kn, k_ctx_keys[i])) {
                idx = i;
                break;
            }
        }
        if (idx < 0) {
            set_err(err, errlen, "unknown key", k, kn);
            return -1;
        }
        if (seen & (1u << idx)) {
            set_err(err, errlen, "duplicate key", k, kn);
            return -1;
        }
        seen |= 1u << idx;
        if (set_ctx_field(&c, idx, v, vn) != 0) {
            set_err(err, errlen, "bad value for", k, kn);
            return -1;
        }
    }
    for (int i = 0; i < CK_COUNT; ++i) {
        if (!(seen & (1u << i))) {
            set_err(err, errlen, "missing key", k_ctx_keys[i], strlen(k_ctx_keys[i]));
            return -1;
        }
    }
    *out = c;
    return 0;
}
