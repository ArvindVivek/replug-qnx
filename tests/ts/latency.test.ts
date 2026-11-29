import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decideDeadline, FAST_P95_MS, HAIKU, OPUS, percentile, SLOW_P95_MS, summarize, type Sample, type Summary } from '../../host/ai/latency.ts';

const LATENCY = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'host', 'ai', 'latency.ts');

const sum = (p95Ms: number): Summary => ({ n: 30, errors: 0, p50Ms: p95Ms / 2, p95Ms, maxMs: p95Ms });
const ok = (latencyMs: number): Sample => ({ caseId: 'F01', latencyMs, error: null });
const bad: Sample = { caseId: 'F01', latencyMs: 100, error: 'timeout' };

test('threshold: 2.5 s leaves 0.5 s of the 3.0 s deadline for the relay and C checks', () => {
  assert.equal(FAST_P95_MS, 2500);
  assert.equal(SLOW_P95_MS, 7500);
});

test('percentile is nearest-rank', () => {
  const v = [15, 20, 35, 40, 50];
  assert.equal(percentile(v, 30), 20);
  assert.equal(percentile(v, 40), 20);
  assert.equal(percentile(v, 50), 35);
  assert.equal(percentile(v, 100), 50);
  assert.equal(percentile(v, 0), 15);
  assert.equal(percentile([3, 1, 2], 50), 2);
  const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(percentile(hundred, 95), 95);
  assert.equal(percentile([7], 95), 7);
  assert.throws(() => percentile([], 50), RangeError);
});

test('summarize counts errors as infinitely slow so failures push p95 up', () => {
  const clean = summarize(Array.from({ length: 20 }, (_, i) => ok(1000 + i)));
  assert.deepEqual(clean, { n: 20, errors: 0, p50Ms: 1009, p95Ms: 1018, maxMs: 1019 });
  const failing = summarize([...Array.from({ length: 18 }, () => ok(1000)), bad, bad]);
  assert.equal(failing.errors, 2);
  assert.equal(failing.p50Ms, 1000);
  assert.equal(failing.p95Ms, Infinity);
  assert.equal(failing.maxMs, Infinity);
  // One failure in 30 is below the 5% tail, so p95 survives.
  assert.equal(summarize([...Array.from({ length: 29 }, () => ok(1200)), bad]).p95Ms, 1200);
});

test('decideDeadline: all four branches', () => {
  const r1 = decideDeadline({ [OPUS]: sum(2500), [HAIKU]: sum(900) });
  assert.deepEqual([r1.model, r1.deadlineMs], [OPUS, 3000]);
  assert.match(r1.rule, /^1:/);
  assert.equal(r1.note, undefined);

  const r2 = decideDeadline({ [OPUS]: sum(2501), [HAIKU]: sum(2500) });
  assert.deepEqual([r2.model, r2.deadlineMs], [HAIKU, 3000]);
  assert.match(r2.rule, /^2:/);
  assert.equal(r2.note, 'adopt only if the live kill check with this model also passes');

  const r3 = decideDeadline({ [OPUS]: sum(7500), [HAIKU]: sum(2501) });
  assert.deepEqual([r3.model, r3.deadlineMs], [OPUS, 8000]);
  assert.match(r3.rule, /^3:/);

  const r4 = decideDeadline({ [OPUS]: sum(7501), [HAIKU]: sum(9000) });
  assert.deepEqual([r4.model, r4.deadlineMs], [OPUS, 3000]);
  assert.match(r4.rule, /^4:/);
  assert.equal(r4.note, 'no model fits; the AI will usually be late and the table plan runs');
});

test('decideDeadline treats an unmeasured or all-failing model as not fitting', () => {
  assert.match(decideDeadline({ [HAIKU]: sum(1000) }).rule, /^2:/);
  assert.match(decideDeadline({}).rule, /^4:/);
  assert.match(decideDeadline({ [OPUS]: summarize([bad, bad]) }).rule, /^4:/);
});

function runCli(args: string[], env: NodeJS.ProcessEnv) {
  return spawnSync('node', ['--disable-warning=ExperimentalWarning', LATENCY, ...args], { env, encoding: 'utf8' });
}

test('CLI exits 2 without an API key, and without --mode live', () => {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  const noKey = runCli(['--mode', 'live', '--n', '1'], env);
  assert.equal(noKey.status, 2);
  assert.match(noKey.stderr, /ANTHROPIC_API_KEY/);
  // A key alone must not start a live run unless it was asked for; this one is a dummy and is never used.
  const fixture = runCli(['--mode', 'fixture'], { ...env, ANTHROPIC_API_KEY: 'unused-dummy' });
  assert.equal(fixture.status, 2);
  assert.match(fixture.stderr, /--mode live is required/);
  const bare = runCli([], { ...env, ANTHROPIC_API_KEY: 'unused-dummy' });
  assert.equal(bare.status, 2);
});
