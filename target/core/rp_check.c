/*
 * Fixed safety checks. Every plan, from the table or from the AI, passes
 * through rp_check_plan() before evccd acts on it. Nothing the AI says can
 * widen these limits: they are compiled in.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include "rp_core.h"

static uint32_t session_budget(const rp_ctx *ctx)
{
    uint32_t b = ctx->session_budget_ms;
    if (b == 0 || b > RP_SESSION_BUDGET_MAX_MS) {
        b = RP_SESSION_BUDGET_MAX_MS;
    }
    return b;
}

rp_verdict rp_retry_allowed(const rp_ctx *ctx)
{
    if (ctx->hard_exit) {
        return RP_NO_RETRY_HARD_EXIT;
    }
    const rp_row *row = rp_row_get(ctx->failure_row);
    if (row == NULL) {
        return RP_NO_RETRY_BAD_ROW;
    }
    if (!row->retry) {
        return RP_NO_RETRY_ROW;
    }
    if (ctx->attempt >= ctx->max_attempts) {
        return RP_NO_RETRY_BUDGET;
    }
    /* ChargeX: no retry if at least 2 consecutive sessions (1 auto retry)
     * fail due to the same reason. */
    if (ctx->same_reason_count >= 2) {
        return RP_NO_RETRY_SAME_REASON;
    }
    if (ctx->elapsed_ms >= session_budget(ctx)) {
        return RP_NO_RETRY_TIME;
    }
    return RP_OK;
}

int rp_verdict_is_no_retry(rp_verdict v)
{
    return v >= RP_NO_RETRY_HARD_EXIT && v <= RP_NO_RETRY_TIME;
}

int rp_plan_same_settings(const rp_plan *a, const rp_plan *b)
{
    return a->protocol == b->protocol && a->tls == b->tls && a->auth == b->auth &&
           a->slac_dwell_ms == b->slac_dwell_ms && a->timeout_pct == b->timeout_pct &&
           a->current_cap_pct == b->current_cap_pct;
}

static int message_ok(const char *m)
{
    /* Printable ASCII only (the cluster font), at most RP_MSG_MAX bytes. */
    for (size_t i = 0; i <= RP_MSG_MAX; ++i) {
        unsigned char c = (unsigned char)m[i];
        if (c == '\0') {
            return 1;
        }
        if (c < 0x20 || c > 0x7e) {
            return 0;
        }
    }
    return 0;
}

rp_verdict rp_check_plan(const rp_ctx *ctx, const rp_plan *p)
{
    rp_verdict gate = rp_retry_allowed(ctx);
    if (gate != RP_OK) {
        return gate;
    }
    if (p->give_up > 1) {
        return RP_REJECT_RANGE;
    }
    if (!message_ok(p->driver_message)) {
        return RP_REJECT_MESSAGE;
    }
    if (p->give_up) {
        return RP_OK; /* stopping is always safe */
    }

    if ((unsigned)p->protocol >= RP_PROTO_COUNT || p->tls > 1 ||
        (p->auth != RP_AUTH_EIM && p->auth != RP_AUTH_PNC) ||
        p->slac_dwell_ms < RP_DWELL_MIN_MS || p->slac_dwell_ms > RP_DWELL_MAX_MS ||
        p->timeout_pct < RP_TIMEOUT_PCT_MIN || p->timeout_pct > RP_TIMEOUT_PCT_MAX ||
        p->current_cap_pct < RP_CAP_PCT_MIN || p->current_cap_pct > RP_CAP_PCT_MAX) {
        return RP_REJECT_RANGE;
    }

    if (!(ctx->ev_protocols & RP_PROTO_BIT(p->protocol))) {
        return RP_REJECT_PROTOCOL_EV;
    }
    if (ctx->evse_bad_protocols & RP_PROTO_BIT(p->protocol)) {
        return RP_REJECT_PROTOCOL_EVSE;
    }
    if (p->protocol == RP_PROTO_DIN) {
        if (ctx->evse_type == RP_EVSE_AC) {
            return RP_REJECT_DIN_AT_AC;
        }
        if (p->auth == RP_AUTH_PNC) {
            return RP_REJECT_DIN_NO_PNC;
        }
        if (p->tls) {
            return RP_REJECT_DIN_NO_TLS;
        }
    }
    if (p->protocol == RP_PROTO_ISO20 && !p->tls) {
        return RP_REJECT_ISO20_NEEDS_TLS;
    }
    if (p->auth == RP_AUTH_PNC) {
        if (!p->tls) {
            return RP_REJECT_PNC_NEEDS_TLS;
        }
        if (!ctx->ev_pnc_capable) {
            return RP_REJECT_PNC_UNAVAILABLE;
        }
    }

    /* A plain retry of the same settings is allowed once; a third try of a
     * settings tuple that already failed twice is not. */
    unsigned repeats = 0;
    size_t count = ctx->failed_count < RP_MAX_FAILED ? ctx->failed_count : RP_MAX_FAILED;
    for (size_t i = 0; i < count; ++i) {
        if (rp_plan_same_settings(&ctx->failed[i], p)) {
            ++repeats;
        }
    }
    if (repeats >= 2) {
        return RP_REJECT_REPEAT;
    }

    if ((uint64_t)ctx->elapsed_ms + p->slac_dwell_ms >= session_budget(ctx)) {
        return RP_NO_RETRY_TIME;
    }
    return RP_OK;
}

const char *rp_verdict_name(rp_verdict v)
{
    static const char *const names[RP_VERDICT_COUNT] = {
        "OK",
        "NO_RETRY_HARD_EXIT",
        "NO_RETRY_ROW",
        "NO_RETRY_BAD_ROW",
        "NO_RETRY_BUDGET",
        "NO_RETRY_SAME_REASON",
        "NO_RETRY_TIME",
        "REJECT_RANGE",
        "REJECT_MESSAGE",
        "REJECT_PROTOCOL_EV",
        "REJECT_PROTOCOL_EVSE",
        "REJECT_DIN_AT_AC",
        "REJECT_ISO20_NEEDS_TLS",
        "REJECT_PNC_NEEDS_TLS",
        "REJECT_DIN_NO_PNC",
        "REJECT_DIN_NO_TLS",
        "REJECT_PNC_UNAVAILABLE",
        "REJECT_REPEAT",
    };
    if ((unsigned)v >= RP_VERDICT_COUNT) {
        return "UNKNOWN";
    }
    return names[v];
}
