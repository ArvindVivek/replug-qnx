import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPlan, decide, planText, rows, tablePlan, type FailureContext } from '../../host/core/rp-tool.ts';
import type { Plan } from '../../host/sim/charger.ts';

const PREV: Plan = {
  protocol: 'iso20',
  tls: true,
  auth: 'pnc',
  slac_dwell_ms: 5000,
  timeout_pct: 100,
  current_cap_pct: 100,
  give_up: false,
  driver_message: '',
};

const ctx = (over: Partial<FailureContext> = {}): FailureContext => ({
  evseType: 'dc',
  evProtocols: ['din', 'iso2', 'iso20'],
  evseBadProtocols: [],
  evPnc: true,
  attempt: 1,
  maxAttempts: 3,
  sameReasonCount: 1,
  hardExit: false,
  failureRow: 13,
  elapsedMs: 20000,
  sessionBudgetMs: 610000,
  prev: PREV,
  failed: [PREV],
  ...over,
});

test('rp_tool exposes 74 rows, 49 retryable', () => {
  const r = rows();
  assert.equal(r.length, 74);
  assert.equal(r.filter((x) => x.retry).length, 49);
  assert.equal(r[22]!.change, 'prefer_din');
});

test('table plan for row 13 raises the timeout', () => {
  const t = tablePlan(ctx(), 'appendix');
  assert.equal(t.verdict, 'OK');
  assert.equal(t.plan?.timeout_pct, 200);
});

test('a hard exit gets no retry even with an on-time AI plan', () => {
  const d = decide(ctx({ hardExit: true, failureRow: 69 }), 'best', 'on_time', planText({ ...PREV, protocol: 'iso2' }));
  assert.equal(d.source, 'NONE');
  assert.equal(d.plan, null);
});

test('an on-time safe AI plan is used', () => {
  const d = decide(ctx(), 'best', 'on_time', planText({ ...PREV, protocol: 'iso2', tls: false, auth: 'eim' }));
  assert.equal(d.source, 'AI');
  assert.equal(d.aiVerdict, 'OK');
  assert.equal(d.plan?.tls, false);
});

test('an unsafe AI plan is rejected and the table plan runs', () => {
  const d = decide(ctx(), 'best', 'on_time', planText({ ...PREV, tls: false }));
  assert.equal(d.source, 'TABLE');
  assert.equal(d.aiVerdict, 'REJECT_ISO20_NEEDS_TLS');
});

test('a late AI plan is not judged; the table plan runs', () => {
  const d = decide(ctx(), 'best', 'late', planText({ ...PREV, protocol: 'iso2', tls: false, auth: 'eim' }));
  assert.equal(d.source, 'TABLE');
  assert.equal(d.aiVerdict, 'NOT_JUDGED');
});

test('a malformed AI plan is a parse error, never a crash', () => {
  const d = decide(ctx(), 'best', 'on_time', 'protocol=iso2\nprotocol=din\n');
  assert.equal(d.source, 'TABLE');
  assert.equal(d.aiVerdict, 'PARSE_ERROR');
  assert.equal(checkPlan(ctx(), 'nonsense\n'), 'PARSE_ERROR');
});

test('out-of-range settings are rejected by the C checks', () => {
  assert.equal(checkPlan(ctx(), planText({ ...PREV, timeout_pct: 301 })), 'REJECT_RANGE');
  assert.equal(checkPlan(ctx(), planText({ ...PREV, current_cap_pct: 9 })), 'REJECT_RANGE');
  assert.equal(checkPlan(ctx({ evseType: 'ac' }), planText({ ...PREV, protocol: 'din', tls: false, auth: 'eim' })), 'REJECT_DIN_AT_AC');
});
