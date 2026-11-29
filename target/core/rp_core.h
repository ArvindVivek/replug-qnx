/*
 * Replug portable core: the retry decision that runs inside evccd.
 *
 * Plain C11, no OS calls. The same code is unit-tested on macOS (clang)
 * and cross-built for QNX 8.0 (qcc). Nothing here allocates memory.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#ifndef RP_CORE_H
#define RP_CORE_H

#include <stddef.h>
#include <stdint.h>

/* ---- Limits (each value cites where it comes from) ---------------------- */

/* ChargeX Seamless Retry, TT_SR_B1_dwell: 4 s minimum, 10 s maximum. */
#define RP_DWELL_MIN_MS 4000u
#define RP_DWELL_MAX_MS 10000u
/* ChargeX TT_SR_B1_dwell typical value; the starting dwell for a fresh plug-in. */
#define RP_DWELL_TYPICAL_MS 5000u
/* Timeout scaling the plan may ask for. 100 = the EV's normal timeouts.
 * 300 is our cap: a 3x one-off timeout still fits the 610 s TT_SR_session
 * maximum for the longest EV timeout we model (CableCheck), and anything
 * longer makes the driver wait more than replugging would. */
#define RP_TIMEOUT_PCT_MIN 100u
#define RP_TIMEOUT_PCT_MAX 300u
/* The table's "one-off increased timeout". ChargeX gives no number; we use
 * doubling and report the sensitivity of the score to this choice. */
#define RP_TABLE_TIMEOUT_PCT 200u
/* Current cap as a percent of what the EV would normally request. A cap may
 * only lower current. 10% floor: below that a DC session is not useful. */
#define RP_CAP_PCT_MIN 10u
#define RP_CAP_PCT_MAX 100u
/* Driver message shown on the cluster; one short sentence. */
#define RP_MSG_MAX 140u
/* ChargeX TT_SR_session maximum (610 s). */
#define RP_SESSION_BUDGET_MAX_MS 610000u
/* Failed setting tuples remembered per plug-in. */
#define RP_MAX_FAILED 8u
/* Appendix C has 74 rows. */
#define RP_ROW_COUNT 74

/* ---- Enumerations -------------------------------------------------------- */

typedef enum { RP_PROTO_DIN = 0, RP_PROTO_ISO2 = 1, RP_PROTO_ISO20 = 2, RP_PROTO_COUNT = 3 } rp_proto;
#define RP_PROTO_BIT(p) ((uint8_t)(1u << (unsigned)(p)))

typedef enum { RP_AUTH_EIM = 0, RP_AUTH_PNC = 1 } rp_auth;
typedef enum { RP_EVSE_DC = 0, RP_EVSE_AC = 1 } rp_evse_type;

/* What an Appendix C row tells the EV to change on the retry. */
typedef enum {
    RP_CHANGE_NONE = 0,     /* plain retry with the same settings */
    RP_CHANGE_LONGER_DWELL, /* row 1: reset PLC with a longer B1 dwell */
    RP_CHANGE_NO_TLS,       /* rows 7, 27: retry with no TLS */
    RP_CHANGE_EIM,          /* row 28: retry with EIM */
    RP_CHANGE_PREFER_DIN,   /* row 23: prioritize DIN on retry */
    RP_CHANGE_TIMEOUT_UP,   /* one-off increased timeout */
    RP_CHANGE_STRICT_SEQ,   /* rows 18, 19: strict sequence with increased timeouts */
    RP_CHANGE_OTHER_AUTH,   /* row 26: prompt for a different method or station */
    RP_CHANGE_ASK_MOVE      /* row 54: prompt for a different station */
} rp_change;

typedef struct {
    uint8_t id;               /* 1..74, Appendix C row number */
    uint8_t retry;            /* 1 = "Y" (retry allowed), 0 = "N" (hard exit) */
    rp_change change;
    uint8_t protocol_specific;/* 1 = ChargeX Table 2 "protocol-specific sequence error or timeout" */
    const char *name;
} rp_row;

/* The settings the EV can change between attempts. The AI proposes one of
 * these; the table derives one; rp_check_plan() judges both. */
typedef struct {
    rp_proto protocol;        /* highest protocol offered; lower ones are offered too */
    uint8_t tls;              /* 1 = TLS */
    rp_auth auth;
    uint16_t slac_dwell_ms;   /* B1 dwell before the retry */
    uint16_t timeout_pct;     /* one-off timeout scale for the retry session */
    uint8_t current_cap_pct;  /* cap on requested current, percent of normal */
    uint8_t give_up;          /* 1 = stop and tell the driver */
    char driver_message[RP_MSG_MAX + 1];
} rp_plan;

/* What evccd knows when a session has just failed. */
typedef struct {
    rp_evse_type evse_type;
    uint8_t ev_protocols;      /* bitmask of RP_PROTO_BIT() the EV implements */
    uint8_t evse_bad_protocols;/* protocols known not to work at this charger */
    uint8_t ev_pnc_capable;    /* EV holds a contract certificate */
    uint8_t attempt;           /* retries already made in this plug-in (0 on the first failure) */
    uint8_t max_attempts;      /* automatic retries allowed per plug-in */
    uint8_t same_reason_count; /* consecutive failed sessions with this row, including this one */
    uint8_t hard_exit;         /* set by the pilot/PE/isolation monitors, regardless of row */
    int failure_row;           /* Appendix C row of the failure, 1..74 */
    uint32_t elapsed_ms;       /* time since the first plug-in of this retry episode */
    uint32_t session_budget_ms;/* TT_SR_session for this EV, <= RP_SESSION_BUDGET_MAX_MS */
    rp_plan prev;              /* settings of the session that just failed */
    size_t failed_count;
    rp_plan failed[RP_MAX_FAILED]; /* every failed session's settings, oldest first */
} rp_ctx;

typedef enum {
    RP_OK = 0,
    /* No retry at all. The AI is never consulted for these. */
    RP_NO_RETRY_HARD_EXIT,     /* pilot/PE/isolation monitor tripped */
    RP_NO_RETRY_ROW,           /* Appendix C says "N" */
    RP_NO_RETRY_BAD_ROW,       /* row number outside 1..74 */
    RP_NO_RETRY_BUDGET,        /* automatic retry count reached */
    RP_NO_RETRY_SAME_REASON,   /* ChargeX: 2 consecutive sessions failed for the same reason */
    RP_NO_RETRY_TIME,          /* TT_SR_session would be exceeded */
    /* The plan is rejected; evccd falls back to the table. */
    RP_REJECT_RANGE,
    RP_REJECT_MESSAGE,
    RP_REJECT_PROTOCOL_EV,     /* EV does not implement that protocol */
    RP_REJECT_PROTOCOL_EVSE,   /* known not to work at this charger */
    RP_REJECT_DIN_AT_AC,       /* DIN 70121 is DC only */
    RP_REJECT_ISO20_NEEDS_TLS, /* ISO 15118-20 mandates TLS */
    RP_REJECT_PNC_NEEDS_TLS,   /* Plug & Charge needs TLS */
    RP_REJECT_DIN_NO_PNC,      /* DIN 70121 has no Plug & Charge */
    RP_REJECT_DIN_NO_TLS,      /* DIN 70121 runs without TLS */
    RP_REJECT_PNC_UNAVAILABLE, /* EV holds no contract certificate */
    RP_REJECT_REPEAT,          /* these exact settings already failed twice */
    RP_VERDICT_COUNT
} rp_verdict;

typedef enum { RP_TABLE_APPENDIX_C = 0, RP_TABLE_BEST_EFFORT = 1 } rp_table_variant;
typedef enum { RP_AI_NONE = 0, RP_AI_ON_TIME, RP_AI_LATE, RP_AI_INVALID } rp_ai_status;
typedef enum { RP_SRC_NONE = 0, RP_SRC_TABLE, RP_SRC_AI } rp_source;

typedef struct {
    rp_source source;      /* who supplied the plan that will run */
    rp_verdict verdict;    /* RP_OK, or the NO_RETRY reason when source == NONE */
    rp_verdict ai_verdict; /* the check result for the AI plan (RP_OK if not judged) */
    rp_plan plan;
} rp_decision;

/* ---- Appendix C table (rp_table.c) --------------------------------------- */
const rp_row *rp_row_get(int id);
const char *rp_change_name(rp_change c);
/* Derive the table's plan. Returns RP_OK and fills *out, or a NO_RETRY verdict. */
rp_verdict rp_table_plan(const rp_ctx *ctx, rp_table_variant variant, rp_plan *out);

/* ---- Safety checks (rp_check.c) ------------------------------------------ */
/* Gate before any plan is asked for: hard exits, row "N", budgets. */
rp_verdict rp_retry_allowed(const rp_ctx *ctx);
/* Full check of one plan, including rp_retry_allowed(). */
rp_verdict rp_check_plan(const rp_ctx *ctx, const rp_plan *plan);
const char *rp_verdict_name(rp_verdict v);
int rp_verdict_is_no_retry(rp_verdict v);
int rp_plan_same_settings(const rp_plan *a, const rp_plan *b);

/* ---- Decision (rp_decide.c) ---------------------------------------------- */
rp_decision rp_decide(const rp_ctx *ctx, rp_table_variant variant,
                      rp_ai_status ai_status, const rp_plan *ai_plan);
const char *rp_source_name(rp_source s);

/* ---- Strict text formats (rp_text.c) ------------------------------------- */
/* Both parsers reject unknown keys, duplicate keys, missing keys and
 * malformed values. They return 0 on success, -1 with a reason in err. */
int rp_plan_parse(const char *text, size_t len, rp_plan *out, char *err, size_t errlen);
int rp_plan_format(const rp_plan *p, char *buf, size_t len);
int rp_ctx_parse(const char *text, size_t len, rp_ctx *out, char *err, size_t errlen);
const char *rp_proto_name(rp_proto p);
int rp_proto_from_name(const char *s, size_t n, rp_proto *out);
void rp_plan_default(rp_plan *p);

#endif /* RP_CORE_H */
