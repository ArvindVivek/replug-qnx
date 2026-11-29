// Day 0 latency measurement (plan-review item R2): how long does the planner
// take to answer, and which model and deadline does that allow?
//   node host/ai/latency.ts --mode live [--n 30] [--models claude-opus-5-5,claude-haiku-5-5]
//        [--out evidence/latency-live.json]
// LIVE ONLY, and it spends money: fixture latencies are hand-written, so
// without --mode live and ANTHROPIC_API_KEY it exits 2. Calls run one at a
// time (parallel calls would measure queueing, not the model).
//
// The statistics and the deadline rule are pure functions, tested without a network.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { plan, type PlannerInput } from './client.ts';
import { ctxText, decide, planText } from '../core/rp-tool.ts';
import { simulateSession } from '../sim/charger.ts';
import { buildContext } from '../score/score.ts';
import { CASES } from '../score/corpus.ts';

// 2.5 s leaves 0.5 s of the 3.0 s deadline for the QNX relay and the C checks.
export const FAST_P95_MS = 2500;
// 7.5 s p95 plus the same 0.5 s fits the 8 s deadline, which is inside the 4-10 s
// B1 dwell practice and under EVCC_DEADLINE_MAX_MS (9000).
export const SLOW_P95_MS = 7500;
export const OPUS = 'claude-opus-5-5';
export const HAIKU = 'claude-haiku-5-5';

export interface Sample {
  caseId: string;
  latencyMs: number;
  error: string | null;
}

export interface Summary {
  n: number;
  errors: number;
  p50Ms: number; // Infinity when too many calls failed; written as null in the JSON file
  p95Ms: number;
  maxMs: number;
}

export interface Decision {
  model: string;
  deadlineMs: number;
  rule: string;
  note?: string;
}

/** Nearest-rank percentile (p in 0..100): the smallest value with at least p% of values at or below it. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) throw new RangeError('percentile of no values');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p * sorted.length) / 100));
  return sorted[Math.min(rank, sorted.length) - 1]!;
}

/** A failed call counts as infinitely slow, so failures push p95 up instead of vanishing. */
export function summarize(samples: Sample[]): Summary {
  const values = samples.map((s) => (s.error === null ? s.latencyMs : Infinity));
  return {
    n: samples.length,
    errors: samples.filter((s) => s.error !== null).length,
    p50Ms: percentile(values, 50),
    p95Ms: percentile(values, 95),
    maxMs: Math.max(...values),
  };
}

export function decideDeadline(byModel: Record<string, Summary>): Decision {
  // A model that was not measured cannot qualify.
  const p95 = (m: string): number => byModel[m]?.p95Ms ?? Infinity;
  if (p95(OPUS) <= FAST_P95_MS) {
    return { model: OPUS, deadlineMs: 3000, rule: `1: ${OPUS} p95 <= ${FAST_P95_MS} ms` };
  }
  if (p95(HAIKU) <= FAST_P95_MS) {
    return {
      model: HAIKU,
      deadlineMs: 3000,
      rule: `2: ${HAIKU} p95 <= ${FAST_P95_MS} ms`,
      note: 'adopt only if the live kill check with this model also passes',
    };
  }
  if (p95(OPUS) <= SLOW_P95_MS) {
    return { model: OPUS, deadlineMs: 8000, rule: `3: ${OPUS} p95 <= ${SLOW_P95_MS} ms` };
  }
  return {
    model: OPUS,
    deadlineMs: 3000,
    rule: '4: no model fits',
    note: 'no model fits; the AI will usually be late and the table plan runs',
  };
}

const fmt = (ms: number): string => (Number.isFinite(ms) ? String(Math.round(ms)) : 'inf');

export function summaryLine(model: string, s: Summary): string {
  return `${model} p50 ${fmt(s.p50Ms)} ms p95 ${fmt(s.p95Ms)} ms errors ${s.errors}/${s.n}`;
}

/** The inputs scoreCase builds for each fault, so latency is measured on the real prompt. */
function faultInputs(): PlannerInput[] {
  return CASES.filter((c) => c.kind === 'fault').map((c) => {
    const r0 = simulateSession(c.charger, c.ev, c.first);
    const ctx = buildContext(c, r0);
    const table = decide(ctx, 'best', 'none', null);
    return { caseId: c.id, contextText: ctxText(ctx), trace: r0.trace, history: c.history, tablePlanText: table.plan ? planText(table.plan) : null };
  });
}

export async function measureModel(model: string, n: number, inputs: PlannerInput[]): Promise<Sample[]> {
  process.env.REPLUG_MODEL = model;
  const samples: Sample[] = [];
  for (let i = 0; i < n; i++) {
    const inp = inputs[i % inputs.length]!;
    const rep = await plan(inp, 'live');
    samples.push({ caseId: inp.caseId, latencyMs: rep.latencyMs, error: rep.error });
  }
  return samples;
}

// pathToFileURL, not a template string: the repo path contains spaces, which the URL encodes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k: string): string | undefined => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const die = (msg: string): never => {
    console.error(`latency: ${msg}`);
    process.exit(2);
  };
  if (arg('--mode') !== 'live') die('--mode live is required: fixture latencies are hand-written and would mean nothing');
  if (!process.env.ANTHROPIC_API_KEY) die('ANTHROPIC_API_KEY is not set; this measurement calls the live API');
  const n = Number(arg('--n') ?? '30');
  if (!Number.isInteger(n) || n < 1) die(`bad --n ${arg('--n')}`);
  const models = (arg('--models') ?? `${OPUS},${HAIKU}`).split(',').filter((m) => m !== '');
  if (models.length === 0) die('--models is empty');
  const out = arg('--out');

  const inputs = faultInputs();
  const byModel: Record<string, { samples: Sample[]; summary: Summary }> = {};
  for (const m of models) {
    const samples = await measureModel(m, n, inputs);
    const summary = summarize(samples);
    byModel[m] = { samples, summary };
    console.log(summaryLine(m, summary));
  }
  const decision = decideDeadline(Object.fromEntries(Object.entries(byModel).map(([m, v]) => [m, v.summary])));
  console.log(`decision: model ${decision.model} deadline ${decision.deadlineMs} ms (rule ${decision.rule})${decision.note ? `; ${decision.note}` : ''}`);
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ when: new Date().toISOString(), n, byModel, decision }, null, 2) + '\n');
    console.log(`wrote ${out}`);
  }
}
