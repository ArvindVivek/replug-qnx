/*
 * Replug evcc layer: everything evccd, planner and cp-hal do that is not a
 * QNX call. Plain C11 plus POSIX sockets (evcc_net.c only). Unit-tested on
 * macOS; target/qnx/ wraps it in resource managers and devctl calls.
 *
 * This header is the frozen contract between the C side, the QNX layer and
 * the TypeScript host (host/sim/sim-text.ts, host/bridge/job-text.ts). Every
 * text format below is strict: unknown, duplicate or missing keys are errors,
 * values never contain a newline, and a key/value line splits at the FIRST
 * '='. Every line ends with '\n'.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#ifndef EVCC_H
#define EVCC_H

#include <stddef.h>
#include <stdint.h>

#include "../core/rp_core.h"

/* ---- Limits ---------------------------------------------------------------- */

/* A job is context (~600 B) + trace (32 lines x 200 B) + history (8 x 200 B)
 * + table plan (~300 B). 8 KB holds the worst case with room to spare and
 * still fits one devctl() (the dcmd size field is 14 bits, max 16383). */
#define EVCC_JOB_MAX 8192u
/* A plan is 8 short lines plus a 140-character driver message. */
#define EVCC_PLAN_TEXT_MAX 512u
/* Session request: 12 short lines. */
#define EVCC_REQ_MAX 1024u
/* Session result: 9 short lines plus the trace. Same size argument as a job. */
#define EVCC_RESULT_MAX 8192u
/* The longest simulator trace is 14 lines; 32 leaves room for real stacks. */
#define EVCC_TRACE_LINES 32u
/* One trace or history line, including the '\n'. Longer lines are an error. */
#define EVCC_LINE_MAX 200u
/* History lines kept per charger and handed to the planner (design.md, "Per-charger history"). */
#define EVCC_HISTORY_LINES 8u
#define EVCC_EVSE_ID_MAX 40u
/* evcc_out.log: at most 4 lines per event. */
#define EVCC_LOG_MAX 1024u
/* Largest V2GTP payload any Replug peer sends. Matches EVCC_JOB_MAX/RESULT_MAX. */
#define EVCC_MAX_PAYLOAD 8192u

/* The AI deadline evccd arms on a retryable failure (the value replay.ts
 * writes as deadline_ms). Chosen by the Day 0 latency run, rule 3 in
 * docs/build-plan.md: Opus p95 was 6801 ms (evidence/latency-live.json), too
 * slow for 3000 ms, so the deadline is 8000 ms. That is past the 4 s minimum
 * B1 dwell, so a late AI delays the retry to about 8 s, still inside the 10 s
 * maximum dwell (RP_DWELL_MAX_MS) with 2 s left to apply the plan. */
#define EVCC_DEADLINE_DEFAULT_MS 8000u
/* Bounds for the deadline_ms config key. Below 500 ms no model can answer;
 * above 9000 ms the decision could land after the 10 s maximum B1 dwell
 * (RP_DWELL_MAX_MS) minus 1 s to apply it. */
#define EVCC_DEADLINE_MIN_MS 500u
#define EVCC_DEADLINE_MAX_MS 9000u

/* ---- V2GTP payload types (host/sim/v2gtp.ts uses the same numbers) --------- *
 * 8-byte header: 0x01, 0xFE, payload type (u16 BE), payload length (u32 BE).
 * The 0xA0xx types are manufacturer-specific: framing is real V2GTP, bodies
 * are Replug text instead of EXI. One request frame gets one reply frame. */
#define EVCC_V2GTP_HEADER_LEN 8u
#define EVCC_PT_SIM_JSON 0xA001u  /* simulator, JSON bodies (host tests only)   */
#define EVCC_PT_SIM_TEXT 0xA002u  /* cp-hal <-> simulator, session text below    */
#define EVCC_PT_JOB 0xA003u       /* planner -> host bridge, job text below      */
#define EVCC_PT_PLAN 0xA004u      /* host bridge -> planner, plan text (rp_plan_format) */
#define EVCC_PT_ERROR 0xA005u     /* either direction: one line, the reason      */

/* Default TCP ports on the Windows host. 15118 is the ISO 15118 SDP port. */
#define EVCC_SIM_PORT 15118u
#define EVCC_BRIDGE_PORT 15119u

/* ---- Text formats ----------------------------------------------------------- *
 *
 * CONFIG (evcc.conf, read by evccd and evcc_demo at startup). '#' starts a
 * comment line; blank lines are ignored. All keys required:
 *   ev_protocols=iso20,iso2,din     protocols the EV implements
 *   ev_pnc=1                        EV holds a contract certificate
 *   ev_request_a=200                current the EV asks for, uncapped (1..1000)
 *   first.protocol=iso20            settings of the first attempt
 *   first.tls=1
 *   first.auth=pnc                  eim | pnc
 *   first.slac_dwell_ms=5000
 *   first.timeout_pct=100
 *   first.current_cap_pct=100
 *   max_attempts=3                  automatic retries per plug-in (1..10)
 *   session_budget_ms=610000        TT_SR_session (1..610000)
 *   deadline_ms=3000                EVCC_DEADLINE_MIN_MS..EVCC_DEADLINE_MAX_MS
 *   variant=best                    appendix | best
 *
 * SESSION REQUEST (evccd -> cp-hal -> simulator, payload EVCC_PT_SIM_TEXT):
 *   type=session
 *   ev.protocols=iso20,iso2,din
 *   ev.pnc=1
 *   ev.request_a=200
 *   plan.protocol=iso20
 *   plan.tls=1
 *   plan.auth=pnc
 *   plan.slac_dwell_ms=5000
 *   plan.timeout_pct=100
 *   plan.current_cap_pct=100
 *   plan.give_up=0
 *   plan.driver_message=            may be empty
 *
 * SESSION RESULT (simulator -> cp-hal -> evccd, payload EVCC_PT_SIM_TEXT).
 * Field names follow SessionResult in host/sim/charger.ts:
 *   type=result
 *   evse_id=DE*RPL*E0001            charger identity (ChargerModel.evseId)
 *   evse_type=dc                    dc | ac
 *   ok=0                            energy transfer started
 *   gave_up=0                       the plan said give up; no session ran
 *   row=23                          Appendix C row; 0 when ok or gave_up (null in JSON)
 *   hard_exit=0
 *   elapsed_ms=3000                 time this attempt took
 *   delivered_a=-1                  -1 when null
 *   selected=iso2                   din | iso2 | iso20 | none (null in JSON)
 *   trace=<line>                    0..EVCC_TRACE_LINES lines, in order, after the keys above
 * or, when the simulator could not run the session:
 *   type=error
 *   error=<reason>
 *
 * JOB (evccd -> planner -> host bridge, payload EVCC_PT_JOB). The four
 * section headers are always present, in this order; sections may be empty:
 *   epoch=7
 *   evse_id=DE*RPL*E0001
 *   [context]
 *   <failure context, exactly the rp_ctx_parse format>
 *   [trace]
 *   <trace lines of the failed attempt>
 *   [history]
 *   <up to EVCC_HISTORY_LINES lines, newest last>
 *   [table]
 *   <the table plan, rp_plan_format format, or nothing when the table gives no plan>
 *
 * PLAN REPLY (host bridge -> planner, payload EVCC_PT_PLAN): the plan text in
 * rp_plan_parse format. The planner posts it unchanged in DCMD_EVCC_SET_PLAN.
 *
 * HISTORY LINE (appended by evccd to /var/evcc/chargers/<file name>):
 *   <YYYY-MM-DD> row=33 settings=iso20,1,eim,5000,100,100 next_retry=failed
 * settings = protocol,tls,auth,slac_dwell_ms,timeout_pct,current_cap_pct of
 * the attempt that failed; next_retry = ok | failed | none (no retry followed).
 * evcc_state produces the part after the date; the caller adds the date.
 */

typedef struct {
    uint8_t ev_protocols;      /* RP_PROTO_BIT mask */
    uint8_t ev_pnc;
    uint16_t ev_request_a;
    rp_plan first;             /* give_up = 0, driver_message empty */
    uint8_t max_attempts;
    uint32_t session_budget_ms;
    uint32_t deadline_ms;
    rp_table_variant variant;
} evcc_config;

typedef struct {
    char evse_id[EVCC_EVSE_ID_MAX + 1];
    rp_evse_type evse_type;
    uint8_t ok;
    uint8_t gave_up;
    int row;                   /* 0 = none */
    uint8_t hard_exit;
    uint32_t elapsed_ms;
    int delivered_a;           /* -1 = none */
    int selected;              /* rp_proto value, or -1 = none */
    size_t trace_count;
    char trace[EVCC_TRACE_LINES][EVCC_LINE_MAX]; /* without the '\n' */
} evcc_result;

/* evcc_text.c. Parsers return 0, or -1 with a one-line reason in err. */
int evcc_config_parse(const char *text, size_t len, evcc_config *out, char *err, size_t errlen);
/* Returns 0 for a result, 1 for type=error (reason copied to err), -1 if malformed. */
int evcc_result_parse(const char *text, size_t len, evcc_result *out, char *err, size_t errlen);
/* Formatters return the length written (without the NUL), or -1 if cap is too small. */
int evcc_request_format(const evcc_config *cfg, const rp_plan *plan, char *buf, size_t cap);
/* Reads the epoch from the first line of a job. Returns 0 or -1. */
int evcc_job_epoch(const char *job, size_t len, uint32_t *epoch);
/* File name for a charger's history: every byte outside [A-Za-z0-9._-] becomes '_'. */
int evcc_history_file_name(const char *evse_id, char *buf, size_t cap);

/* ---- evccd state machine (evcc_state.c) ------------------------------------ *
 *
 * One plug-in episode at a time. The QNX shell (target/qnx/evccd.c) and the
 * Mac twin (target/tools/evcc_demo.c) feed it events and carry out the
 * returned evcc_out. It never blocks and never reads a clock: time arrives
 * only as the deadline event and as elapsed_ms in results.
 *
 * Client ids are opaque longs (the QNX rcvid); 0 means "none".
 *
 * Context rules for a failure (rp_ctx): attempt = retries already made
 * (attempts - 1); same_reason_count = consecutive failed attempts with this
 * row, this one included; prev = settings of the failed attempt; failed =
 * every failed attempt's settings, oldest first, last RP_MAX_FAILED kept;
 * elapsed_ms = sum of result elapsed_ms plus every wait_ms already served;
 * evse_type from the result; evse_bad_protocols = none; the rest from config.
 *
 * Log lines (the slog2 lines on QNX, stdout on the Mac twin), exactly:
 *   attempt <n>: protocol=<p> tls=<0|1> auth=<eim|pnc> dwell_ms=<d> timeout_pct=<t> cap_pct=<c>
 *   attempt <n> ok: charging at <A> A
 *   attempt <n> failed: row <r> <row name>          (+ ", hard exit" when set)
 *   no retry: <VERDICT>                             (rp_verdict_name)
 *   job <e> ready: deadline <ms> ms
 *   job <e> sent to planner
 *   AI late, using table
 *   plan <e> refused: late                          (ETIME)
 *   plan <e> refused: <parse error>                 (EINVAL)
 *   planner unblocked: EINTR
 *   decision <e>: source=<AI|TABLE|NONE> verdict=<V> ai_verdict=<V>
 *       ai_verdict as rp_tool decide prints it: NOT_JUDGED (late or no
 *       plan), PARSE_ERROR (did not parse), else rp_verdict_name()
 *   retry in <ms> ms
 *   stop: <driver message>                          (plan.give_up)
 *
 *   evcc_plug_in      -> start_attempt, wait 0 (first settings)
 *   evcc_begin_attempt  caller calls it when the wait is over, then sends
 *                     evcc_session_request() to cp-hal; logs "attempt N: ..."
 *   evcc_on_result    ok        -> done, "attempt N ok"
 *                     failure   -> gate; no retry -> done
 *                                  retry -> epoch++, table plan, job ready,
 *                                  timer ARM(deadline_ms, epoch), and REPLY_JOB
 *                                  to a waiting planner if there is one
 *   evcc_on_get_job   job ready and not yet handed out -> REPLY_JOB to sender
 *                     another planner already waiting -> REPLY_ERROR EBUSY
 *                     otherwise -> REPLY_BLOCK (sender saved as the waiter)
 *   evcc_on_set_plan  not planning, or epoch != current -> REPLY_ERROR ETIME
 *                     text does not parse -> decide(INVALID), REPLY_ERROR EINVAL
 *                     otherwise -> decide(ON_TIME), REPLY_OK
 *                     (both decide paths: timer DISARM)
 *   evcc_on_deadline  planning and epoch == current -> "AI late, using table",
 *                     decide(LATE); a stale epoch is ignored
 *   evcc_on_unblock   sender == waiter -> REPLY_ERROR EINTR, waiter cleared
 *                     otherwise -> REPLY_NONE (caller uses the default handler)
 *   after a decision  source NONE or give_up -> done
 *                     otherwise -> start_attempt with the decided plan,
 *                     wait_ms = max(plan.slac_dwell_ms, time already spent)
 *                     counted from the failure; the caller measures that time.
 */

typedef enum {
    EVCC_PHASE_IDLE = 0,   /* no plug-in, or episode finished */
    EVCC_PHASE_SESSION,    /* an attempt is running in cp-hal */
    EVCC_PHASE_PLANNING,   /* failure in, waiting for a plan or the deadline */
    EVCC_PHASE_DWELL       /* decided; the retry starts after the B1 dwell */
} evcc_phase;

typedef enum {
    EVCC_REPLY_NONE = 0,   /* nothing to reply */
    EVCC_REPLY_BLOCK,      /* keep the sender blocked (QNX: _RESMGR_NOREPLY) */
    EVCC_REPLY_JOB,        /* reply with the job text (evcc_job_text) */
    EVCC_REPLY_OK,         /* reply EOK, no data */
    EVCC_REPLY_ERROR       /* reply with errno err (QNX: MsgError) */
} evcc_reply_kind;

typedef enum { EVCC_TIMER_KEEP = 0, EVCC_TIMER_ARM, EVCC_TIMER_DISARM } evcc_timer_op;

typedef struct {
    evcc_reply_kind reply;
    long rcvid;                /* who gets the reply */
    int err;                   /* errno value for EVCC_REPLY_ERROR */
    evcc_timer_op timer;
    uint32_t timer_ms;
    uint32_t timer_epoch;      /* carried in the deadline pulse value */
    uint8_t decided;           /* a decision was made in this event (see evcc_state.decision) */
    uint8_t start_attempt;     /* run an attempt with evcc_state.plan */
    uint32_t wait_ms;          /* ... this long after the failure (0 = now) */
    uint8_t done;              /* the episode ended in this event */
    /* Zero, one or two '\n'-terminated history lines to append, each
     * "row=.. settings=.. next_retry=..". The caller adds "<date> " in front. */
    char history_text[2 * EVCC_LINE_MAX];
    char log[EVCC_LOG_MAX];    /* zero or more '\n'-terminated log lines, in order */
} evcc_out;

typedef struct {
    evcc_config cfg;
    evcc_phase phase;
    uint32_t epoch;            /* bumped on every retryable failure; 0 = none yet */
    uint8_t attempts;          /* sessions run in this episode */
    rp_plan plan;              /* settings of the attempt running or about to run */
    rp_ctx ctx;                /* context of the latest failure */
    rp_decision decision;      /* the latest decision */
    int last_row;
    char evse_id[EVCC_EVSE_ID_MAX + 1];
    long waiter;               /* planner blocked in GET_JOB, or 0 */
    uint8_t job_ready;         /* a job exists for the current epoch */
    uint8_t job_out;           /* ... and was handed to a planner */
    size_t job_len;
    char job[EVCC_JOB_MAX];
    size_t history_count;
    char history[EVCC_HISTORY_LINES][EVCC_LINE_MAX];
} evcc_state;

void evcc_init(evcc_state *s, const evcc_config *cfg);
/* Replace the history handed to the planner with the last EVCC_HISTORY_LINES
 * non-empty lines of text. Call after the first result names the charger. */
void evcc_load_history(evcc_state *s, const char *text, size_t len);
evcc_out evcc_plug_in(evcc_state *s);
evcc_out evcc_begin_attempt(evcc_state *s);
evcc_out evcc_on_result(evcc_state *s, const evcc_result *r);
evcc_out evcc_on_get_job(evcc_state *s, long rcvid);
evcc_out evcc_on_set_plan(evcc_state *s, long rcvid, uint32_t epoch, const char *text, size_t len);
evcc_out evcc_on_deadline(evcc_state *s, uint32_t epoch);
evcc_out evcc_on_unblock(evcc_state *s, long rcvid);
const char *evcc_job_text(const evcc_state *s, size_t *len);
int evcc_session_request(const evcc_state *s, char *buf, size_t cap);

/* ---- TCP and V2GTP framing (evcc_net.c, POSIX) ------------------------------ */

void evcc_frame_header(uint8_t hdr[EVCC_V2GTP_HEADER_LEN], uint16_t type, uint32_t len);
/* 0, or -1 if version/inverse are wrong or len > EVCC_MAX_PAYLOAD. */
int evcc_frame_parse_header(const uint8_t hdr[EVCC_V2GTP_HEADER_LEN], uint16_t *type, uint32_t *len);
/* One request, one reply: connect, send a frame, read one frame, close.
 * timeout_ms bounds the whole exchange. Returns 0, or -1 with errno set
 * (ETIMEDOUT, ECONNREFUSED, EPROTO for a bad frame, EMSGSIZE if the reply
 * does not fit; resp is NUL-terminated on success, so cap > reply length). */
int evcc_net_exchange(const char *host, uint16_t port, uint16_t type, const char *req, size_t reqlen,
                      uint16_t *rtype, char *resp, size_t cap, size_t *rlen, int timeout_ms);

#endif
