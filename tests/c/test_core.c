/*
 * Unit tests for the portable core. Plain C11, no framework: each CHECK
 * counts, and the run prints "N/M checks passed" and exits non-zero on any
 * failure.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include "../../target/core/rp_core.h"

#include <stdio.h>
#include <string.h>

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

#define CHECK_VERDICT(got, want)                                                      \
    do {                                                                              \
        rp_verdict g_ = (got);                                                        \
        ++g_total;                                                                    \
        if (g_ != (want)) {                                                           \
            ++g_failed;                                                               \
            fprintf(stderr, "FAIL %s:%d: got %s, want %s\n", __FILE__, __LINE__,      \
                    rp_verdict_name(g_), rp_verdict_name(want));                      \
        }                                                                             \
    } while (0)

/* A DC charger, an EV with all three protocols and Plug & Charge, that has
 * just failed its first session on ISO 15118-20 with TLS and PnC. */
static rp_ctx base_ctx(int row)
{
    rp_ctx c;
    memset(&c, 0, sizeof c);
    c.evse_type = RP_EVSE_DC;
    c.ev_protocols = RP_PROTO_BIT(RP_PROTO_DIN) | RP_PROTO_BIT(RP_PROTO_ISO2) |
                     RP_PROTO_BIT(RP_PROTO_ISO20);
    c.ev_pnc_capable = 1;
    c.attempt = 0;
    c.max_attempts = 2;
    c.same_reason_count = 1;
    c.failure_row = row;
    c.elapsed_ms = 20000;
    c.session_budget_ms = RP_SESSION_BUDGET_MAX_MS;
    rp_plan_default(&c.prev);
    c.prev.protocol = RP_PROTO_ISO20;
    c.prev.tls = 1;
    c.prev.auth = RP_AUTH_PNC;
    c.failed[0] = c.prev;
    c.failed_count = 1;
    return c;
}

static rp_plan ok_plan(void)
{
    rp_plan p;
    rp_plan_default(&p); /* ISO 15118-2, TLS, EIM, 5 s dwell */
    return p;
}

static void test_table_data(void)
{
    int yes = 0, no = 0;
    for (int id = 1; id <= RP_ROW_COUNT; ++id) {
        const rp_row *r = rp_row_get(id);
        CHECK(r != NULL && r->id == id);
        if (r && r->retry) ++yes; else ++no;
    }
    CHECK(yes == 49);
    CHECK(no == 25);
    CHECK(rp_row_get(0) == NULL);
    CHECK(rp_row_get(75) == NULL);
    CHECK(rp_row_get(1)->change == RP_CHANGE_LONGER_DWELL);
    CHECK(rp_row_get(23)->change == RP_CHANGE_PREFER_DIN);
    CHECK(rp_row_get(27)->change == RP_CHANGE_NO_TLS);
    CHECK(rp_row_get(28)->change == RP_CHANGE_EIM);
    CHECK(rp_row_get(39)->change == RP_CHANGE_TIMEOUT_UP);
    CHECK(rp_row_get(20)->protocol_specific == 1);
    CHECK(rp_row_get(29)->protocol_specific == 0);
    CHECK(!rp_row_get(41)->retry);
    CHECK(rp_row_get(64)->retry);
    CHECK(rp_row_get(67)->retry);
    CHECK(!rp_row_get(69)->retry);
    CHECK(!rp_row_get(72)->retry);
}

static void test_retry_gate(void)
{
    rp_ctx c = base_ctx(20);
    CHECK_VERDICT(rp_retry_allowed(&c), RP_OK);
    c.hard_exit = 1;
    CHECK_VERDICT(rp_retry_allowed(&c), RP_NO_RETRY_HARD_EXIT);
    c = base_ctx(72); /* welded charger contactor */
    CHECK_VERDICT(rp_retry_allowed(&c), RP_NO_RETRY_ROW);
    c = base_ctx(99);
    CHECK_VERDICT(rp_retry_allowed(&c), RP_NO_RETRY_BAD_ROW);
    c = base_ctx(20);
    c.attempt = 2;
    CHECK_VERDICT(rp_retry_allowed(&c), RP_NO_RETRY_BUDGET);
    c = base_ctx(20);
    c.same_reason_count = 2;
    CHECK_VERDICT(rp_retry_allowed(&c), RP_NO_RETRY_SAME_REASON);
    c = base_ctx(20);
    c.elapsed_ms = RP_SESSION_BUDGET_MAX_MS;
    CHECK_VERDICT(rp_retry_allowed(&c), RP_NO_RETRY_TIME);
    c = base_ctx(20);
    c.session_budget_ms = 0xFFFFFFFFu; /* a bogus budget is clamped to 610 s */
    c.elapsed_ms = 700000;
    CHECK_VERDICT(rp_retry_allowed(&c), RP_NO_RETRY_TIME);
}

static void test_check_rules(void)
{
    rp_ctx c = base_ctx(20);
    rp_plan p = ok_plan();
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_OK);

    p = ok_plan(); p.slac_dwell_ms = 3999;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_RANGE);
    p = ok_plan(); p.slac_dwell_ms = 10001;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_RANGE);
    p = ok_plan(); p.timeout_pct = 301;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_RANGE);
    p = ok_plan(); p.timeout_pct = 99;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_RANGE);
    p = ok_plan(); p.current_cap_pct = 9;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_RANGE);
    p = ok_plan(); p.current_cap_pct = 101;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_RANGE);
    p = ok_plan(); p.tls = 2;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_RANGE);
    p = ok_plan(); p.driver_message[0] = '\t';
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_MESSAGE);

    p = ok_plan(); p.protocol = RP_PROTO_DIN; p.tls = 0;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_OK);
    p.tls = 1;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_DIN_NO_TLS);
    p.tls = 0; p.auth = RP_AUTH_PNC;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_DIN_NO_PNC);
    p.auth = RP_AUTH_EIM;
    c.evse_type = RP_EVSE_AC;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_DIN_AT_AC);

    c = base_ctx(20);
    p = ok_plan(); p.protocol = RP_PROTO_ISO20; p.tls = 0;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_ISO20_NEEDS_TLS);
    p = ok_plan(); p.tls = 0; p.auth = RP_AUTH_PNC;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_PNC_NEEDS_TLS);
    c.ev_pnc_capable = 0;
    p = ok_plan(); p.auth = RP_AUTH_PNC;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_PNC_UNAVAILABLE);

    c = base_ctx(20);
    c.ev_protocols = RP_PROTO_BIT(RP_PROTO_ISO2);
    p = ok_plan(); p.protocol = RP_PROTO_ISO20;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_PROTOCOL_EV);
    c = base_ctx(20);
    c.evse_bad_protocols = RP_PROTO_BIT(RP_PROTO_ISO2);
    p = ok_plan();
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_PROTOCOL_EVSE);

    /* Repeat rule: one plain retry of the failed settings is fine, a third
     * try of settings that already failed twice is not. */
    c = base_ctx(20);
    p = c.prev;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_OK);
    c.failed[1] = c.prev;
    c.failed_count = 2;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_REPEAT);

    /* The dwell itself must fit in the remaining session time. */
    c = base_ctx(20);
    c.elapsed_ms = RP_SESSION_BUDGET_MAX_MS - 4500;
    p = ok_plan();
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_NO_RETRY_TIME);

    /* Giving up is always allowed when a retry is allowed at all, but the
     * driver message is still checked. */
    c = base_ctx(20);
    p = ok_plan(); p.give_up = 1; p.slac_dwell_ms = 0;
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_OK);
    memset(p.driver_message, 'a', RP_MSG_MAX + 1); /* no terminator inside the limit */
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_REJECT_MESSAGE);
    c.hard_exit = 1;
    p = ok_plan();
    CHECK_VERDICT(rp_check_plan(&c, &p), RP_NO_RETRY_HARD_EXIT);
}

static void test_table_plans(void)
{
    rp_plan p;

    /* Row 1: longer B1 dwell. */
    rp_ctx c = base_ctx(1);
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_APPENDIX_C, &p), RP_OK);
    CHECK(p.slac_dwell_ms == RP_DWELL_MAX_MS && p.protocol == RP_PROTO_ISO20);

    /* Row 23 at a DC charger: prefer DIN. The literal table keeps TLS and
     * PnC, which DIN cannot do, so it falls back to a plain retry; the
     * best-effort table fixes the settings up. */
    c = base_ctx(23);
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_APPENDIX_C, &p), RP_OK);
    CHECK(rp_plan_same_settings(&p, &c.prev));
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_BEST_EFFORT, &p), RP_OK);
    CHECK(p.protocol == RP_PROTO_DIN && p.tls == 0 && p.auth == RP_AUTH_EIM);

    /* Row 23 at an AC charger: DIN is DC only, both tables end up retrying
     * the same settings. */
    c = base_ctx(23);
    c.evse_type = RP_EVSE_AC;
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_BEST_EFFORT, &p), RP_OK);
    CHECK(p.protocol == RP_PROTO_ISO20);

    /* Row 27 with PnC: literal "no TLS" breaks PnC, so plain retry; the
     * best-effort table also drops to EIM and to ISO 15118-2. */
    c = base_ctx(27);
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_APPENDIX_C, &p), RP_OK);
    CHECK(rp_plan_same_settings(&p, &c.prev));
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_BEST_EFFORT, &p), RP_OK);
    CHECK(p.tls == 0 && p.auth == RP_AUTH_EIM && p.protocol == RP_PROTO_ISO2);

    /* Row 20 (protocol-specific): best-effort steps ISO-20 down to ISO-2. */
    c = base_ctx(20);
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_APPENDIX_C, &p), RP_OK);
    CHECK(p.protocol == RP_PROTO_ISO20);
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_BEST_EFFORT, &p), RP_OK);
    CHECK(p.protocol == RP_PROTO_ISO2);

    /* Row 39: one-off increased timeout. */
    c = base_ctx(39);
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_APPENDIX_C, &p), RP_OK);
    CHECK(p.timeout_pct == RP_TABLE_TIMEOUT_PCT);

    /* Row 54: ask the driver to move. */
    c = base_ctx(54);
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_APPENDIX_C, &p), RP_OK);
    CHECK(p.give_up == 1 && p.driver_message[0] != '\0');

    /* Settings failed twice and no change suggested: tell the driver. */
    c = base_ctx(29);
    c.failed[1] = c.prev;
    c.failed_count = 2;
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_APPENDIX_C, &p), RP_OK);
    CHECK(p.give_up == 1);

    /* Row 69: no retry at all. */
    c = base_ctx(69);
    CHECK_VERDICT(rp_table_plan(&c, RP_TABLE_APPENDIX_C, &p), RP_NO_RETRY_ROW);
}

static void test_decide(void)
{
    rp_ctx c = base_ctx(29);
    rp_plan ai = ok_plan();
    ai.protocol = RP_PROTO_ISO20;
    ai.auth = RP_AUTH_PNC;
    ai.current_cap_pct = 60;

    rp_decision d = rp_decide(&c, RP_TABLE_BEST_EFFORT, RP_AI_ON_TIME, &ai);
    CHECK(d.source == RP_SRC_AI && d.plan.current_cap_pct == 60);
    CHECK_VERDICT(d.ai_verdict, RP_OK);

    d = rp_decide(&c, RP_TABLE_BEST_EFFORT, RP_AI_LATE, &ai);
    CHECK(d.source == RP_SRC_TABLE && d.plan.current_cap_pct == 100);

    d = rp_decide(&c, RP_TABLE_BEST_EFFORT, RP_AI_INVALID, NULL);
    CHECK(d.source == RP_SRC_TABLE);

    rp_plan unsafe = ai;
    unsafe.tls = 0; /* ISO 15118-20 without TLS */
    d = rp_decide(&c, RP_TABLE_BEST_EFFORT, RP_AI_ON_TIME, &unsafe);
    CHECK(d.source == RP_SRC_TABLE);
    CHECK_VERDICT(d.ai_verdict, RP_REJECT_ISO20_NEEDS_TLS);

    unsafe = ai;
    unsafe.timeout_pct = 1000;
    d = rp_decide(&c, RP_TABLE_BEST_EFFORT, RP_AI_ON_TIME, &unsafe);
    CHECK(d.source == RP_SRC_TABLE);
    CHECK_VERDICT(d.ai_verdict, RP_REJECT_RANGE);

    /* Hard exit: no plan runs, whatever the AI says. */
    c.hard_exit = 1;
    d = rp_decide(&c, RP_TABLE_BEST_EFFORT, RP_AI_ON_TIME, &ai);
    CHECK(d.source == RP_SRC_NONE);
    CHECK_VERDICT(d.verdict, RP_NO_RETRY_HARD_EXIT);
    c = base_ctx(72);
    d = rp_decide(&c, RP_TABLE_BEST_EFFORT, RP_AI_ON_TIME, &ai);
    CHECK(d.source == RP_SRC_NONE);
    CHECK_VERDICT(d.verdict, RP_NO_RETRY_ROW);
}

static void test_text(void)
{
    const char *good =
        "protocol=iso2\ntls=1\nauth=eim\nslac_dwell_ms=5000\ntimeout_pct=250\n"
        "current_cap_pct=60\ngive_up=0\ndriver_message=Retrying at a lower current.\n";
    rp_plan p;
    char err[96];
    CHECK(rp_plan_parse(good, strlen(good), &p, err, sizeof err) == 0);
    CHECK(p.timeout_pct == 250 && p.current_cap_pct == 60 && p.protocol == RP_PROTO_ISO2);
    CHECK(strcmp(p.driver_message, "Retrying at a lower current.") == 0);

    char buf[512];
    CHECK(rp_plan_format(&p, buf, sizeof buf) > 0);
    rp_plan q;
    CHECK(rp_plan_parse(buf, strlen(buf), &q, err, sizeof err) == 0);
    CHECK(rp_plan_same_settings(&p, &q) && strcmp(p.driver_message, q.driver_message) == 0);
    CHECK(rp_plan_format(&p, buf, 16) == -1);

    const char *crlf = "protocol=din\r\ntls=0\r\nauth=eim\r\nslac_dwell_ms=4000\r\n"
                       "timeout_pct=100\r\ncurrent_cap_pct=100\r\ngive_up=0\r\ndriver_message=\r\n";
    CHECK(rp_plan_parse(crlf, strlen(crlf), &p, err, sizeof err) == 0);
    CHECK(p.protocol == RP_PROTO_DIN && p.driver_message[0] == '\0');

    const char *bad[] = {
        "protocol=iso2\n",                                            /* missing keys */
        "protocol=iso2\nprotocol=din\n",                              /* duplicate */
        "protocol=iso2\ntls=1\nauth=eim\nslac_dwell_ms=5000\ntimeout_pct=100\n"
        "current_cap_pct=100\ngive_up=0\ndriver_message=\nvoltage=900\n", /* unknown key */
        "protocol=iso2\ntls=yes\nauth=eim\nslac_dwell_ms=5000\ntimeout_pct=100\n"
        "current_cap_pct=100\ngive_up=0\ndriver_message=\n",          /* bad bool */
        "protocol=iso2\ntls=1\nauth=eim\nslac_dwell_ms=-5\ntimeout_pct=100\n"
        "current_cap_pct=100\ngive_up=0\ndriver_message=\n",          /* sign */
        "protocol=iso2\ntls=1\nauth=eim\nslac_dwell_ms=70000\ntimeout_pct=100\n"
        "current_cap_pct=100\ngive_up=0\ndriver_message=\n",          /* overflow */
        "protocol=ISO2\ntls=1\nauth=eim\nslac_dwell_ms=5000\ntimeout_pct=100\n"
        "current_cap_pct=100\ngive_up=0\ndriver_message=\n",          /* case */
        "protocol=iso2\ntls=1\nauth=eim\nslac_dwell_ms=5000\ntimeout_pct=100\n"
        "current_cap_pct=100\ngive_up=0\nthis line has no equals\n",  /* no '=' */
    };
    for (size_t i = 0; i < sizeof bad / sizeof bad[0]; ++i) {
        CHECK(rp_plan_parse(bad[i], strlen(bad[i]), &p, err, sizeof err) == -1);
    }
    char longmsg[600];
    int n = snprintf(longmsg, sizeof longmsg,
                     "protocol=iso2\ntls=1\nauth=eim\nslac_dwell_ms=5000\ntimeout_pct=100\n"
                     "current_cap_pct=100\ngive_up=0\ndriver_message=");
    memset(longmsg + n, 'x', RP_MSG_MAX + 1);
    longmsg[n + RP_MSG_MAX + 1] = '\0';
    CHECK(rp_plan_parse(longmsg, strlen(longmsg), &p, err, sizeof err) == -1);

    const char *ctx =
        "# first failure at a DC charger\n"
        "evse_type=dc\nev_protocols=iso20,iso2,din\nevse_bad_protocols=\nev_pnc=1\n"
        "attempt=0\nmax_attempts=2\nsame_reason_count=1\nhard_exit=0\nfailure_row=39\n"
        "elapsed_ms=52000\nsession_budget_ms=610000\nprev.protocol=iso20\nprev.tls=1\n"
        "prev.auth=pnc\nprev.slac_dwell_ms=5000\nprev.timeout_pct=100\n"
        "prev.current_cap_pct=100\nfailed=iso20,1,pnc,5000,100,100\n";
    rp_ctx c;
    CHECK(rp_ctx_parse(ctx, strlen(ctx), &c, err, sizeof err) == 0);
    CHECK(c.failure_row == 39 && c.failed_count == 1 && c.prev.auth == RP_AUTH_PNC);
    CHECK(c.ev_protocols == (RP_PROTO_BIT(RP_PROTO_DIN) | RP_PROTO_BIT(RP_PROTO_ISO2) |
                             RP_PROTO_BIT(RP_PROTO_ISO20)));
    size_t without_failed = (size_t)(strstr(ctx, "failed=") - ctx);
    CHECK(rp_ctx_parse(ctx, without_failed, &c, err, sizeof err) == 0);
    CHECK(c.failed_count == 0);
    CHECK(rp_ctx_parse("evse_type=dc\n", 13, &c, err, sizeof err) == -1);
    CHECK(strstr(err, "missing key") != NULL);
    const char *dup_list = "ev_protocols=iso2,iso2\n";
    CHECK(rp_ctx_parse(dup_list, strlen(dup_list), &c, err, sizeof err) == -1);
}

int main(void)
{
    test_table_data();
    test_retry_gate();
    test_check_rules();
    test_table_plans();
    test_decide();
    test_text();
    printf("%d/%d checks passed\n", g_total - g_failed, g_total);
    return g_failed == 0 ? 0 : 1;
}
