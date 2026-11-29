/*
 * rp_tool: command-line front end to the portable core, so the host scorer
 * and the tests use the exact C code that runs in evccd.
 *
 *   rp_tool rows
 *   rp_tool table  --variant appendix|best              < ctx
 *   rp_tool check                                       < ctx --- plan
 *   rp_tool decide --variant appendix|best --ai none|on_time|late|invalid
 *                                                       < ctx [--- plan]
 *
 * Input is a context in key=value form, optionally followed by a line "---"
 * and a plan. Output is "KEY VALUE" lines, then the chosen plan.
 * Exit 0 on a decision (whatever it is), 2 on bad usage or a bad context.
 *
 * Copyright 2026 Arvind Vivekanandan. Licensed under the Apache License 2.0.
 */
#include "../core/rp_core.h"

#include <stdio.h>
#include <string.h>

#define MAX_INPUT 65536

static char g_in[MAX_INPUT + 1];

static size_t read_all(void)
{
    size_t n = fread(g_in, 1, MAX_INPUT, stdin);
    g_in[n] = '\0';
    return n;
}

/* Split at a line that is exactly "---". */
static void split(size_t n, size_t *ctx_len, const char **plan, size_t *plan_len)
{
    *plan = NULL;
    *plan_len = 0;
    *ctx_len = n;
    const char *p = g_in;
    const char *end = g_in + n;
    while (p < end) {
        const char *le = memchr(p, '\n', (size_t)(end - p));
        const char *lend = le ? le : end;
        size_t ll = (size_t)(lend - p);
        if (ll > 0 && p[ll - 1] == '\r') {
            --ll;
        }
        if (ll == 3 && memcmp(p, "---", 3) == 0) {
            *ctx_len = (size_t)(p - g_in);
            *plan = le ? le + 1 : end;
            *plan_len = (size_t)(end - *plan);
            return;
        }
        p = le ? le + 1 : end;
    }
}

static int usage(void)
{
    fputs("usage: rp_tool rows | table --variant appendix|best | check |\n"
          "       decide --variant appendix|best --ai none|on_time|late|invalid\n",
          stderr);
    return 2;
}

static int parse_variant(const char *s, rp_table_variant *v)
{
    if (strcmp(s, "appendix") == 0) { *v = RP_TABLE_APPENDIX_C; return 0; }
    if (strcmp(s, "best") == 0) { *v = RP_TABLE_BEST_EFFORT; return 0; }
    return -1;
}

static int parse_ai(const char *s, rp_ai_status *a)
{
    if (strcmp(s, "none") == 0) { *a = RP_AI_NONE; return 0; }
    if (strcmp(s, "on_time") == 0) { *a = RP_AI_ON_TIME; return 0; }
    if (strcmp(s, "late") == 0) { *a = RP_AI_LATE; return 0; }
    if (strcmp(s, "invalid") == 0) { *a = RP_AI_INVALID; return 0; }
    return -1;
}

static void print_plan(const rp_plan *p)
{
    char buf[512];
    if (rp_plan_format(p, buf, sizeof buf) > 0) {
        fputs(buf, stdout);
    }
}

static int cmd_rows(void)
{
    for (int id = 1; id <= RP_ROW_COUNT; ++id) {
        const rp_row *r = rp_row_get(id);
        printf("%d|%c|%s|%d|%s\n", r->id, r->retry ? 'Y' : 'N', rp_change_name(r->change),
               (int)r->protocol_specific, r->name);
    }
    return 0;
}

static int load_ctx(size_t len, rp_ctx *ctx)
{
    char err[96] = "";
    if (rp_ctx_parse(g_in, len, ctx, err, sizeof err) != 0) {
        fprintf(stderr, "rp_tool: bad context: %s\n", err);
        return -1;
    }
    return 0;
}

int main(int argc, char **argv)
{
    if (argc < 2) {
        return usage();
    }
    const char *cmd = argv[1];
    if (strcmp(cmd, "rows") == 0) {
        return cmd_rows();
    }

    rp_table_variant variant = RP_TABLE_BEST_EFFORT;
    rp_ai_status ai = RP_AI_NONE;
    for (int i = 2; i < argc; ++i) {
        if (strcmp(argv[i], "--variant") == 0 && i + 1 < argc) {
            if (parse_variant(argv[++i], &variant) != 0) return usage();
        } else if (strcmp(argv[i], "--ai") == 0 && i + 1 < argc) {
            if (parse_ai(argv[++i], &ai) != 0) return usage();
        } else {
            return usage();
        }
    }

    size_t n = read_all();
    size_t ctx_len, plan_len;
    const char *plan_text;
    split(n, &ctx_len, &plan_text, &plan_len);
    rp_ctx ctx;
    if (load_ctx(ctx_len, &ctx) != 0) {
        return 2;
    }

    if (strcmp(cmd, "table") == 0) {
        rp_plan p;
        rp_verdict v = rp_table_plan(&ctx, variant, &p);
        printf("VERDICT %s\n", rp_verdict_name(v));
        if (v == RP_OK) print_plan(&p);
        return 0;
    }

    rp_plan plan;
    int have_plan = 0;
    char err[96] = "";
    if (plan_text != NULL) {
        have_plan = rp_plan_parse(plan_text, plan_len, &plan, err, sizeof err) == 0;
    }

    if (strcmp(cmd, "check") == 0) {
        if (!have_plan) {
            printf("VERDICT PARSE_ERROR\nERROR %s\n", plan_text ? err : "no plan");
            return 0;
        }
        printf("VERDICT %s\n", rp_verdict_name(rp_check_plan(&ctx, &plan)));
        return 0;
    }

    if (strcmp(cmd, "decide") == 0) {
        /* An AI plan that does not parse is treated exactly like a late one. */
        if (ai == RP_AI_ON_TIME && !have_plan) {
            ai = RP_AI_INVALID;
        }
        rp_decision d = rp_decide(&ctx, variant, ai, have_plan ? &plan : NULL);
        const char *ai_v = "NOT_JUDGED";
        if (ai == RP_AI_INVALID) {
            ai_v = "PARSE_ERROR";
        } else if (ai == RP_AI_ON_TIME && d.verdict == RP_OK) {
            ai_v = rp_verdict_name(d.ai_verdict);
        }
        printf("SOURCE %s\nVERDICT %s\nAI_VERDICT %s\n", rp_source_name(d.source),
               rp_verdict_name(d.verdict), ai_v);
        if (d.source != RP_SRC_NONE) print_plan(&d.plan);
        return 0;
    }
    return usage();
}
