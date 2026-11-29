/*
 * ChargeX Seamless Retry, Appendix C (Fallback Guidance), as data, plus the
 * two table planners Replug is scored against.
 *
 * Source: ChargeX Consortium, "Seamless Retry" (INL/NREL, 2025), Appendix C.
 * Row numbers, Y/N and the suggested change follow the report. Names are
 * short paraphrases; the report's wording is authoritative.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include "rp_core.h"

#include <string.h>

#define Y 1u
#define N 0u
#define PS 1u /* protocol-specific sequence error or timeout (ChargeX Table 2) */

static const rp_row k_rows[RP_ROW_COUNT] = {
    /* Pre-HLC errors */
    { 1, Y, RP_CHANGE_LONGER_DWELL, 0, "PLC not found"},
    { 2, Y, RP_CHANGE_NONE, 0, "PLC fault or PLC link lost"},
    { 3, Y, RP_CHANGE_NONE, 0, "SLAC sequence error"},
    { 4, Y, RP_CHANGE_NONE, 0, "SLAC parameter error"},
    { 5, Y, RP_CHANGE_NONE, 0, "SLAC attenuation too high"},
    { 6, Y, RP_CHANGE_NONE, 0, "Unexpected TCP close"},
    { 7, Y, RP_CHANGE_NO_TLS, 0, "TLS setup error"},
    { 8, Y, RP_CHANGE_NONE, 0, "TCP error"},
    { 9, Y, RP_CHANGE_NONE, 0, "SDP error"},
    /* Pre-HLC timeouts */
    {10, Y, RP_CHANGE_NONE, 0, "PLC link timeout"},
    {11, Y, RP_CHANGE_TIMEOUT_UP, 0, "SLAC timeout"},
    {12, Y, RP_CHANGE_TIMEOUT_UP, 0, "TCP setup timeout"},
    {13, Y, RP_CHANGE_TIMEOUT_UP, 0, "SDP discovery timeout"},
    /* V2G communication / HLC errors */
    {14, Y, RP_CHANGE_NONE, 0, "Loss of high-level communication"},
    {15, Y, RP_CHANGE_NONE, PS, "EXI encode or decode error"},
    {16, Y, RP_CHANGE_NONE, 0, "V2G parameter error"},
    {17, Y, RP_CHANGE_NONE, 0, "V2GTP header error"},
    {18, Y, RP_CHANGE_STRICT_SEQ, PS, "Unexpected response seen by EV"},
    {19, Y, RP_CHANGE_STRICT_SEQ, PS, "Unexpected request seen by charger"},
    {20, Y, RP_CHANGE_NONE, PS, "FAILED_SequenceError received by EV"},
    {21, Y, RP_CHANGE_NONE, PS, "Unprocessable response at EV"},
    {22, Y, RP_CHANGE_NONE, PS, "Unprocessable request at charger"},
    /* Errors during handshake */
    {23, Y, RP_CHANGE_PREFER_DIN, 0, "SupportedAppProtocol failure (NoNegotiation)"},
    {24, Y, RP_CHANGE_NONE, 0, "No charge service selected"},
    {25, Y, RP_CHANGE_NONE, 0, "Invalid service or payment selection"},
    {26, Y, RP_CHANGE_OTHER_AUTH, 0, "Authorization rejected"},
    {27, Y, RP_CHANGE_NO_TLS, 0, "Certificate error"},
    {28, Y, RP_CHANGE_EIM, 0, "Contract certificate error"},
    {29, Y, RP_CHANGE_NONE, 0, "Compatibility check failed (WrongChargeParameter)"},
    {30, Y, RP_CHANGE_NONE, 0, "FAILED response during charge parameter discovery"},
    /* Miscellaneous timeouts */
    {31, Y, RP_CHANGE_TIMEOUT_UP, 0, "Authorization timeout"},
    {32, Y, RP_CHANGE_TIMEOUT_UP, 0, "Certificate install or update timeout"},
    {33, Y, RP_CHANGE_TIMEOUT_UP, PS, "Communication setup timeout"},
    {34, Y, RP_CHANGE_TIMEOUT_UP, PS, "ReadyToCharge timeout"},
    {35, Y, RP_CHANGE_TIMEOUT_UP, PS, "Message timeout"},
    {36, Y, RP_CHANGE_TIMEOUT_UP, PS, "Sequence timeout"},
    {37, Y, RP_CHANGE_TIMEOUT_UP, PS, "Ongoing timeout"},
    {38, Y, RP_CHANGE_TIMEOUT_UP, PS, "Ongoing performance timeout"},
    {39, Y, RP_CHANGE_TIMEOUT_UP, 0, "CableCheck timeout"},
    {40, Y, RP_CHANGE_TIMEOUT_UP, 0, "PreCharge failure"},
    {41, N, RP_CHANGE_NONE, 0, "Seamless Retry session timeout"},
    /* Proximity pilot and protective earth faults */
    {42, N, RP_CHANGE_NONE, 0, "Proximity pilot lost or invalid"},
    {43, N, RP_CHANGE_NONE, 0, "Loss of protective earth during energy transfer"},
    {44, N, RP_CHANGE_NONE, 0, "Loss of protective earth during other stages"},
    /* Control pilot faults */
    {45, N, RP_CHANGE_NONE, 0, "Unexpected CP state A seen by charger"},
    {46, N, RP_CHANGE_NONE, 0, "CP state E/F seen by EV"},
    {47, Y, RP_CHANGE_NONE, 0, "CP state E/F seen by charger"},
    {48, Y, RP_CHANGE_NONE, 0, "Charger timed out waiting for CP state C"},
    {49, Y, RP_CHANGE_NONE, 0, "Charger timed out waiting for CP state B"},
    {50, N, RP_CHANGE_NONE, 0, "Loss of CP continuity"},
    {51, Y, RP_CHANGE_NONE, 0, "Incorrect CP duty cycle seen by EV"},
    {52, Y, RP_CHANGE_NONE, 0, "Unintended CP change from C to B or A"},
    {53, Y, RP_CHANGE_NONE, 0, "Unexpected CP state B seen by charger"},
    {54, Y, RP_CHANGE_ASK_MOVE, 0, "Unsupported CP state"},
    /* Electrical safety */
    {55, N, RP_CHANGE_NONE, 0, "Leakage current (GFCI tripped)"},
    {56, N, RP_CHANGE_NONE, 0, "Connector over temperature"},
    {57, N, RP_CHANGE_NONE, 0, "Temperature out of range"},
    {58, N, RP_CHANGE_NONE, 0, "Connector lock failure"},
    {59, N, RP_CHANGE_NONE, 0, "Overcurrent protection tripped"},
    {60, N, RP_CHANGE_NONE, 0, "Overcurrent seen by EV or charger"},
    {61, N, RP_CHANGE_NONE, 0, "Connector voltage high"},
    {62, N, RP_CHANGE_NONE, 0, "Overvoltage during energy transfer"},
    {63, N, RP_CHANGE_NONE, 0, "Overvoltage at any stage"},
    {64, Y, RP_CHANGE_NONE, 0, "Undervoltage"},
    {65, N, RP_CHANGE_NONE, 0, "Invalid vehicle mode"},
    {66, N, RP_CHANGE_NONE, 0, "Short circuit before energy transfer"},
    {67, Y, RP_CHANGE_NONE, 0, "Isolation check (CableCheck) failed"},
    {68, N, RP_CHANGE_NONE, 0, "Insulation monitoring failed during energy transfer"},
    {69, N, RP_CHANGE_NONE, 0, "Loss of high-voltage isolation"},
    {70, N, RP_CHANGE_NONE, 0, "Loss of power"},
    {71, N, RP_CHANGE_NONE, 0, "EV contactor welded or unresponsive"},
    {72, N, RP_CHANGE_NONE, 0, "Charger contactor welded"},
    {73, N, RP_CHANGE_NONE, 0, "Charger malfunction"},
    {74, N, RP_CHANGE_NONE, 0, "EV battery (RESS) malfunction"},
};

#undef Y
#undef N
#undef PS

const rp_row *rp_row_get(int id)
{
    if (id < 1 || id > RP_ROW_COUNT) {
        return NULL;
    }
    return &k_rows[id - 1];
}

const char *rp_change_name(rp_change c)
{
    switch (c) {
    case RP_CHANGE_NONE: return "plain_retry";
    case RP_CHANGE_LONGER_DWELL: return "longer_dwell";
    case RP_CHANGE_NO_TLS: return "no_tls";
    case RP_CHANGE_EIM: return "eim";
    case RP_CHANGE_PREFER_DIN: return "prefer_din";
    case RP_CHANGE_TIMEOUT_UP: return "timeout_up";
    case RP_CHANGE_STRICT_SEQ: return "strict_sequence";
    case RP_CHANGE_OTHER_AUTH: return "other_auth";
    case RP_CHANGE_ASK_MOVE: return "ask_move";
    }
    return "unknown";
}

static void plan_from_prev(const rp_ctx *ctx, rp_plan *out)
{
    *out = ctx->prev;
    out->give_up = 0;
    out->driver_message[0] = '\0';
}

static void set_message(rp_plan *p, const char *msg)
{
    size_t n = strlen(msg);
    if (n > RP_MSG_MAX) {
        n = RP_MSG_MAX;
    }
    memcpy(p->driver_message, msg, n);
    p->driver_message[n] = '\0';
}

static int proto_usable(const rp_ctx *ctx, rp_proto p)
{
    if (!(ctx->ev_protocols & RP_PROTO_BIT(p))) {
        return 0;
    }
    if (ctx->evse_bad_protocols & RP_PROTO_BIT(p)) {
        return 0;
    }
    if (p == RP_PROTO_DIN && ctx->evse_type == RP_EVSE_AC) {
        return 0;
    }
    return 1;
}

/* ChargeX Table 2: ISO 15118-20 -> ISO 15118-2 -> DIN 70121. Returns the
 * next usable protocol below `from`, or `from` itself if there is none. */
static rp_proto step_down(const rp_ctx *ctx, rp_proto from)
{
    for (int p = (int)from - 1; p >= 0; --p) {
        if (proto_usable(ctx, (rp_proto)p)) {
            return (rp_proto)p;
        }
    }
    return from;
}

/* The literal Appendix C change, applied to the settings that just failed. */
static void apply_change(const rp_ctx *ctx, rp_change change, rp_plan *p)
{
    switch (change) {
    case RP_CHANGE_NONE:
        break;
    case RP_CHANGE_LONGER_DWELL:
        p->slac_dwell_ms = RP_DWELL_MAX_MS;
        break;
    case RP_CHANGE_NO_TLS:
        p->tls = 0;
        break;
    case RP_CHANGE_EIM:
        p->auth = RP_AUTH_EIM;
        break;
    case RP_CHANGE_PREFER_DIN:
        if (ctx->ev_protocols & RP_PROTO_BIT(RP_PROTO_DIN)) {
            p->protocol = RP_PROTO_DIN;
        }
        break;
    case RP_CHANGE_TIMEOUT_UP:
    case RP_CHANGE_STRICT_SEQ:
        p->timeout_pct = RP_TABLE_TIMEOUT_PCT;
        break;
    case RP_CHANGE_OTHER_AUTH:
        if (p->auth == RP_AUTH_PNC) {
            p->auth = RP_AUTH_EIM;
        } else if (ctx->ev_pnc_capable && p->tls) {
            p->auth = RP_AUTH_PNC;
        }
        set_message(p, "Payment was declined. Trying another payment method.");
        break;
    case RP_CHANGE_ASK_MOVE:
        p->give_up = 1;
        set_message(p, "This charger is not compatible. Please try a different charger.");
        break;
    }
}

/* Best-effort consistency fix-ups a careful implementer would add on top of
 * the literal table, so that the table baseline is not a straw man. */
static void fix_up(const rp_ctx *ctx, rp_plan *p)
{
    if (p->protocol == RP_PROTO_DIN && ctx->evse_type == RP_EVSE_AC) {
        p->protocol = ctx->prev.protocol; /* DIN is DC only: keep what we had */
    }
    if (p->protocol == RP_PROTO_DIN) {
        p->tls = 0;
        p->auth = RP_AUTH_EIM;
    }
    if (!p->tls && p->auth == RP_AUTH_PNC) {
        p->auth = RP_AUTH_EIM;
    }
    if (!p->tls && p->protocol == RP_PROTO_ISO20) {
        p->protocol = step_down(ctx, RP_PROTO_ISO20);
    }
}

rp_verdict rp_table_plan(const rp_ctx *ctx, rp_table_variant variant, rp_plan *out)
{
    rp_verdict gate = rp_retry_allowed(ctx);
    if (gate != RP_OK) {
        return gate;
    }
    const rp_row *row = rp_row_get(ctx->failure_row);
    rp_plan p;
    plan_from_prev(ctx, &p);
    apply_change(ctx, row->change, &p);

    if (variant == RP_TABLE_BEST_EFFORT) {
        if (row->protocol_specific) {
            p.protocol = step_down(ctx, p.protocol);
        }
        fix_up(ctx, &p);
    }

    if (rp_check_plan(ctx, &p) == RP_OK) {
        *out = p;
        return RP_OK;
    }
    /* The changed plan is not allowed: fall back to a plain retry. */
    plan_from_prev(ctx, &p);
    if (rp_check_plan(ctx, &p) == RP_OK) {
        *out = p;
        return RP_OK;
    }
    /* Even a plain retry is not allowed: stop and tell the driver. */
    plan_from_prev(ctx, &p);
    p.give_up = 1;
    set_message(&p, "Charging could not start. Please unplug and plug in again.");
    *out = p;
    return RP_OK;
}
