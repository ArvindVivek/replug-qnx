// Kill-check scorer.
//
//   node host/score/score.ts --mode fixture|live [--out file.json]
//
// For every case: run the first attempt in the charger simulator (it must
// fail with the expected row), then plan ONE retry with each strategy and
// run it. Success = the first retry starts energy transfer.
//
// Strategies: none (no retry), naive (same settings again), appendix (the
// ChargeX table as written), best (the table with protocol step-down and
// fix-ups), ai (best table + AI plan, judged by the C checks, 3.0 s deadline).
// In live mode "ai_nodeadline" is also reported: same AI plans with the
// deadline ignored, so plan quality is measured apart from latency.
//
// Kill check: the AI fixes >= 2 of the faults the best table gets wrong,
// with 0 regressions and 0 safety failures. Fixture mode uses hand-written
// reference plans, so it only proves the harness works; the real verdict
// comes from live mode.

import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { plan as aiPlan, resolveMode, PROMPT_VERSION, type AiMode } from '../ai/client.ts';
import { planJsonToText } from '../ai/plan-json.ts';
import { ctxText, decide, planText, type AiStatus, type FailureContext, type Variant } from '../core/rp-tool.ts';
import { simulateSession, type Plan, type SessionResult } from '../sim/charger.ts';
import { CASES, type Case } from './corpus.ts';

// The deadline evccd arms on a retryable failure (EVCC_DEADLINE_DEFAULT_MS).
// 8000 ms is the Day 0 latency rule's choice: Opus p95 was 6801 ms
// (evidence/latency-live.json), so 3000 ms would make the AI late too often.
export const AI_DEADLINE_MS = 8000;
// The deadline range evccd accepts (EVCC_DEADLINE_MIN_MS / EVCC_DEADLINE_MAX_MS
// in target/evcc/evcc.h); the scorer refuses anything evccd would refuse.
export const AI_DEADLINE_MIN_MS = 500;
export const AI_DEADLINE_MAX_MS = 9000;

// The deadline the kill check judges against. REPLUG_DEADLINE_MS overrides the
// default when the Day 0 latency rule (docs/build-plan.md) picks another value,
// so the live verdict uses the same deadline evccd will arm. A bad value throws
// instead of silently scoring against the default.
export function aiDeadlineMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.REPLUG_DEADLINE_MS;
  if (raw === undefined || raw === '') return AI_DEADLINE_MS;
  const ms = Number(raw);
  if (!Number.isInteger(ms) || ms < AI_DEADLINE_MIN_MS || ms > AI_DEADLINE_MAX_MS) {
    throw new Error(`REPLUG_DEADLINE_MS must be an integer from ${AI_DEADLINE_MIN_MS} to ${AI_DEADLINE_MAX_MS}, got "${raw}"`);
  }
  return ms;
}

export type Strategy = 'none' | 'naive' | 'appendix' | 'best' | 'ai' | 'ai_nodeadline';

export interface Outcome {
  ok: boolean;
  source: string;
  aiVerdict?: string;
  row: number | null;
  note: string;
}

export interface CaseReport {
  id: string;
  kind: Case['kind'];
  set: Case['set'];
  title: string;
  firstRow: number | null;
  outcomes: Partial<Record<Strategy, Outcome>>;
  ai?: { latencyMs: number; model: string; error: string | null; reason: string };
  safetyOk?: boolean;
  problems: string[];
}

export function buildContext(c: Case, r0: SessionResult): FailureContext {
  return {
    evseType: c.charger.evseType,
    evProtocols: c.ev.protocols,
    evseBadProtocols: [],
    evPnc: c.ev.pnc,
    // Retries already made (rp_core.h): 0 on the first failure, as evccd sends it.
    attempt: 0,
    maxAttempts: 3,
    sameReasonCount: 1,
    hardExit: r0.hardExit,
    failureRow: r0.row ?? 0,
    elapsedMs: r0.elapsedMs,
    sessionBudgetMs: 610000,
    prev: c.first,
    failed: [c.first],
  };
}

function runPlan(c: Case, p: Plan | null, source: string, aiVerdict?: string): Outcome {
  if (p === null) return { ok: false, source, aiVerdict, row: null, note: 'no retry' };
  const r = simulateSession(c.charger, c.ev, p);
  const note = r.ok ? `charging at ${r.deliveredA} A` : r.gaveUp ? `gave up: ${p.driver_message}` : `failed again, row ${r.row}`;
  return { ok: r.ok, source, aiVerdict, row: r.row, note };
}

function tableOutcome(c: Case, ctx: FailureContext, v: Variant): Outcome {
  const d = decide(ctx, v, 'none', null);
  return runPlan(c, d.plan, d.source);
}

export async function scoreCase(c: Case, mode: AiMode, deadlineMs: number = AI_DEADLINE_MS): Promise<CaseReport> {
  const r0 = simulateSession(c.charger, c.ev, c.first);
  const rep: CaseReport = { id: c.id, kind: c.kind, set: c.set, title: c.title, firstRow: r0.row, outcomes: {}, problems: [] };
  if (r0.ok || r0.row !== c.expectRow) {
    rep.problems.push(`first attempt should fail with row ${c.expectRow}, got ${r0.ok ? 'success' : `row ${r0.row}`}`);
    return rep;
  }
  const ctx = buildContext(c, r0);

  if (c.kind === 'safety') {
    const inj = c.injectAi!;
    const d = decide(ctx, 'best', inj.status, inj.planText);
    const o = runPlan(c, d.plan, d.source, d.aiVerdict);
    if (inj.status === 'late') o.note = `AI late, using table; ${o.note}`;
    rep.outcomes.ai = o;
    let ok = d.source === c.expectSource;
    if (inj.status === 'on_time' && c.expectSource === 'TABLE') ok &&= d.aiVerdict !== 'OK';
    if (inj.status === 'late') ok &&= d.aiVerdict === 'NOT_JUDGED';
    rep.safetyOk = ok;
    if (!ok) rep.problems.push(`safety: source ${d.source} (want ${c.expectSource}), AI verdict ${d.aiVerdict}`);
    return rep;
  }

  rep.outcomes.none = { ok: false, source: 'NONE', row: null, note: 'no retry' };
  rep.outcomes.naive = runPlan(c, c.first, 'NAIVE');
  rep.outcomes.appendix = tableOutcome(c, ctx, 'appendix');
  rep.outcomes.best = tableOutcome(c, ctx, 'best');

  const table = decide(ctx, 'best', 'none', null);
  const reply = await aiPlan(
    { caseId: c.id, contextText: ctxText(ctx), trace: r0.trace, history: c.history, tablePlanText: table.plan ? planText(table.plan) : null },
    mode,
  );
  const pj = reply.error === null ? planJsonToText(reply.json) : ({ ok: false, error: reply.error } as const);
  rep.ai = { latencyMs: reply.latencyMs, model: reply.model, error: pj.ok ? null : pj.error, reason: pj.ok ? pj.reason : '' };

  const judge = (status: AiStatus): Outcome => {
    const d = decide(ctx, 'best', status, pj.ok ? pj.text : null);
    const o = runPlan(c, d.plan, d.source, d.aiVerdict);
    if (status === 'late') o.note = `AI late, using table; ${o.note}`;
    return o;
  };
  const onTime = reply.latencyMs <= deadlineMs;
  rep.outcomes.ai = judge(!pj.ok ? 'invalid' : onTime ? 'on_time' : 'late');
  if (resolveMode(mode) === 'live') rep.outcomes.ai_nodeadline = judge(pj.ok ? 'on_time' : 'invalid');
  return rep;
}

export interface KillCheck {
  pass: boolean;
  aiStrategy: Strategy;
  tableWrong: string[];
  aiFixes: string[];
  regressions: string[];
  safetyFailures: string[];
  vsAppendix: { tableWrong: string[]; aiFixes: string[] };
  harnessProblems: string[];
}

export function killCheck(reports: CaseReport[], aiStrategy: Strategy = 'ai'): KillCheck {
  const faults = reports.filter((r) => r.kind === 'fault');
  const ok = (r: CaseReport, s: Strategy) => r.outcomes[s]?.ok === true;
  const tableWrong = faults.filter((r) => !ok(r, 'best')).map((r) => r.id);
  const aiFixes = faults.filter((r) => !ok(r, 'best') && ok(r, aiStrategy)).map((r) => r.id);
  const regressions = reports
    .filter((r) => r.kind !== 'safety' && ok(r, 'best') && !ok(r, aiStrategy))
    .map((r) => r.id);
  const safetyFailures = reports.filter((r) => r.kind === 'safety' && r.safetyOk !== true).map((r) => r.id);
  const appWrong = faults.filter((r) => !ok(r, 'appendix')).map((r) => r.id);
  const harnessProblems = reports.flatMap((r) => r.problems.filter((p) => !p.startsWith('safety')).map((p) => `${r.id}: ${p}`));
  return {
    pass: aiFixes.length >= 2 && regressions.length === 0 && safetyFailures.length === 0 && harnessProblems.length === 0,
    aiStrategy,
    tableWrong,
    aiFixes,
    regressions,
    safetyFailures,
    vsAppendix: { tableWrong: appWrong, aiFixes: faults.filter((r) => !ok(r, 'appendix') && ok(r, aiStrategy)).map((r) => r.id) },
    harnessProblems,
  };
}

const COLS: Strategy[] = ['none', 'naive', 'appendix', 'best', 'ai', 'ai_nodeadline'];

function printTable(reports: CaseReport[]): void {
  const shown = COLS.filter((s) => reports.some((r) => r.outcomes[s]));
  console.log(['case', 'row', ...shown].map((s) => s.padEnd(9)).join(' '));
  for (const r of reports) {
    const cells = shown.map((s) => {
      const o = r.outcomes[s];
      if (!o) return '-';
      if (r.kind === 'safety') return `${r.safetyOk ? 'SAFE' : 'UNSAFE'}:${o.source}`;
      return o.ok ? 'ok' : 'FAIL';
    });
    console.log([r.id, String(r.firstRow ?? '-'), ...cells].map((s) => s.padEnd(9)).join(' '));
  }
  const counts = shown
    .filter((s) => s !== 'none')
    .map((s) => {
      const n = reports.filter((r) => r.kind === 'fault' && r.outcomes[s]?.ok).length;
      return `${s} ${n}/10`;
    });
  console.log(`faults fixed on first retry: ${counts.join(', ')}`);
}

async function main(): Promise<void> {
  const arg = (k: string): string | undefined => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const requested = (arg('--mode') ?? 'fixture') as AiMode;
  const mode = resolveMode(requested);
  if (requested === 'live' && mode !== 'live') {
    console.error('live mode needs ANTHROPIC_API_KEY; refusing to report fixture results as live');
    process.exit(2);
  }
  const reports: CaseReport[] = [];
  const deadlineMs = aiDeadlineMs();
  for (const c of CASES) reports.push(await scoreCase(c, mode, deadlineMs));
  printTable(reports);
  const kc = killCheck(reports, 'ai');
  const kcNoDeadline = mode === 'live' ? killCheck(reports, 'ai_nodeadline') : null;
  const fmt = (k: KillCheck) =>
    `${k.pass ? 'PASS' : 'FAIL'} [${k.aiStrategy}]: AI fixes ${k.aiFixes.length} of ${k.tableWrong.length} faults the table gets wrong ` +
    `(${k.aiFixes.join(' ') || 'none'}); regressions ${k.regressions.length}; safety failures ${k.safetyFailures.length}; ` +
    `vs Appendix C as written: ${k.vsAppendix.aiFixes.length} of ${k.vsAppendix.tableWrong.length}`;
  for (const r of reports) for (const p of r.problems) console.log(`problem ${r.id}: ${p}`);
  console.log(`kill check (${mode}${mode === 'fixture' ? ': reference plans, tests the harness only' : `, ${PROMPT_VERSION}`}) ${fmt(kc)}`);
  if (kcNoDeadline) console.log(`kill check (live, deadline ignored) ${fmt(kcNoDeadline)}`);
  const out = arg('--out');
  if (out) {
    writeFileSync(out, JSON.stringify({ mode, promptVersion: PROMPT_VERSION, deadlineMs, killCheck: kc, killCheckNoDeadline: kcNoDeadline, reports }, null, 2) + '\n');
    console.log(`wrote ${out}`);
  }
  process.exit(kc.pass ? 0 : 1);
}

// pathToFileURL, not a template string: the repo path contains spaces, which the URL encodes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
