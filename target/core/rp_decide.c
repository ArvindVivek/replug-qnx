/*
 * The decision evccd makes when a session fails.
 *
 *   1. If no retry is allowed (hard exit, row "N", budgets), stop. The AI
 *      is never consulted.
 *   2. The table plan is always computed first, so a fallback is ready
 *      before the AI is even asked.
 *   3. An AI plan is used only if it arrived before the deadline AND passes
 *      rp_check_plan(). Otherwise the table plan runs.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include "rp_core.h"

#include <string.h>

rp_decision rp_decide(const rp_ctx *ctx, rp_table_variant variant,
                      rp_ai_status ai_status, const rp_plan *ai_plan)
{
    rp_decision d;
    memset(&d, 0, sizeof d);
    d.source = RP_SRC_NONE;
    d.ai_verdict = RP_OK;

    rp_verdict gate = rp_retry_allowed(ctx);
    if (gate != RP_OK) {
        d.verdict = gate;
        return d;
    }

    rp_plan table;
    d.verdict = rp_table_plan(ctx, variant, &table);
    if (d.verdict != RP_OK) {
        return d;
    }

    if (ai_status == RP_AI_ON_TIME && ai_plan != NULL) {
        d.ai_verdict = rp_check_plan(ctx, ai_plan);
        if (d.ai_verdict == RP_OK) {
            d.source = RP_SRC_AI;
            d.plan = *ai_plan;
            return d;
        }
    }
    d.source = RP_SRC_TABLE;
    d.plan = table;
    return d;
}

const char *rp_source_name(rp_source s)
{
    switch (s) {
    case RP_SRC_NONE: return "NONE";
    case RP_SRC_TABLE: return "TABLE";
    case RP_SRC_AI: return "AI";
    }
    return "UNKNOWN";
}
