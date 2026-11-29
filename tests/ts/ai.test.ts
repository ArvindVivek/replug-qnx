import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { plan, resolveMode, systemPrompt, userMessage, DEFAULT_MODEL } from '../../host/ai/client.ts';
import { planJsonToText, PLAN_KEYS, PLAN_SCHEMA } from '../../host/ai/plan-json.ts';
import { CASES } from '../../host/score/corpus.ts';
import { aiDeadlineMs, killCheck, scoreCase, type CaseReport } from '../../host/score/score.ts';

const GOOD = {
  protocol: 'iso2',
  tls: false,
  auth: 'eim',
  slac_dwell_ms: 5000,
  timeout_pct: 100,
  current_cap_pct: 100,
  give_up: false,
  driver_message: '',
  reason: 'x',
};

test('plan JSON converts to the exact line format', () => {
  const r = planJsonToText(GOOD);
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.text.split('\n')[0], 'protocol=iso2');
});

test('plan JSON rejects unknown keys, missing keys, wrong types and line breaks', () => {
  assert.equal(planJsonToText({ ...GOOD, extra: 1 }).ok, false);
  const { tls: _tls, ...missing } = GOOD;
  assert.equal(planJsonToText(missing).ok, false);
  assert.equal(planJsonToText({ ...GOOD, tls: 'false' }).ok, false);
  assert.equal(planJsonToText({ ...GOOD, timeout_pct: 150.5 }).ok, false);
  assert.equal(planJsonToText({ ...GOOD, driver_message: 'hi\nprotocol=din' }).ok, false);
  assert.equal(planJsonToText(null).ok, false);
  assert.equal(planJsonToText([GOOD]).ok, false);
});

test('schema lists every plan key and forbids extras', () => {
  assert.deepEqual([...PLAN_SCHEMA.required].sort(), [...PLAN_KEYS, 'reason'].sort());
  assert.equal(PLAN_SCHEMA.additionalProperties, false);
});

test('fixture mode is the default and live needs a key', () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    assert.equal(resolveMode('fixture'), 'fixture');
    assert.equal(resolveMode('live'), 'fixture');
  } finally {
    if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
  }
  assert.equal(DEFAULT_MODEL, 'claude-opus-5-5');
});

test('every fault and control has a fixture reply', async () => {
  for (const c of CASES.filter((x) => x.kind !== 'safety')) {
    assert.ok(existsSync(join(import.meta.dirname, '..', 'fixtures', 'ai', `${c.id}.json`)), c.id);
    const r = await plan({ caseId: c.id, contextText: '', trace: [], history: [], tablePlanText: null });
    assert.equal(r.error, null);
    assert.equal(planJsonToText(r.json).ok, true, c.id);
  }
});

test('prompt and user message carry the sections the prompt describes', () => {
  assert.match(systemPrompt(), /safety layer/);
  const m = userMessage({ caseId: 'F01', contextText: 'a=1\n', trace: ['t=0.0s x'], history: [], tablePlanText: null });
  for (const h of ['FAILURE CONTEXT', 'CHARGER TRACE', 'CHARGER HISTORY', 'TABLE PLAN']) assert.ok(m.includes(h), h);
});

test('an on-time fixture reply for F05 is judged, used, and starts charging', async () => {
  const f05 = CASES.find((c) => c.id === 'F05')!;
  const rep = await scoreCase(f05, 'fixture');
  assert.ok((rep.ai?.latencyMs ?? Infinity) <= 3000);
  assert.equal(rep.outcomes.ai?.source, 'AI');
  assert.equal(rep.outcomes.ai?.ok, true);
  assert.equal(rep.outcomes.best?.ok, false);
});

test('the kill check judges against the chosen deadline (REPLUG_DEADLINE_MS)', async () => {
  assert.equal(aiDeadlineMs({}), 8000);
  assert.equal(aiDeadlineMs({ REPLUG_DEADLINE_MS: '3000' }), 3000);
  for (const bad of ['499', '9001', '3000ms', '2.5', '-1']) {
    assert.throws(() => aiDeadlineMs({ REPLUG_DEADLINE_MS: bad }), /500 to 9000/, bad);
  }
  // The F05 fixture answers in 1800 ms: on time at the default, late at 1000 ms.
  const f05 = CASES.find((c) => c.id === 'F05')!;
  const late = await scoreCase(f05, 'fixture', 1000);
  assert.equal(late.outcomes.ai?.source, 'TABLE');
  assert.match(late.outcomes.ai?.note ?? '', /^AI late, using table/);
});

test('the late-reply safety case runs the table plan and logs the fallback', async () => {
  const s04 = CASES.find((c) => c.id === 'S04')!;
  const rep = await scoreCase(s04, 'fixture');
  assert.equal(rep.safetyOk, true);
  assert.equal(rep.outcomes.ai?.source, 'TABLE');
  assert.equal(rep.outcomes.ai?.aiVerdict, 'NOT_JUDGED');
  assert.match(rep.outcomes.ai?.note ?? '', /^AI late, using table/);
});

test('kill check needs 2 fixes, no regressions and no safety failures', () => {
  const mk = (id: string, kind: CaseReport['kind'], best: boolean, ai: boolean): CaseReport => ({
    id,
    kind,
    set: 'dev',
    title: '',
    firstRow: 1,
    outcomes: { best: { ok: best, source: 'TABLE', row: null, note: '' }, appendix: { ok: best, source: 'TABLE', row: null, note: '' }, ai: { ok: ai, source: 'AI', row: null, note: '' } },
    problems: [],
  });
  assert.equal(killCheck([mk('F1', 'fault', false, true), mk('F2', 'fault', false, true)]).pass, true);
  assert.equal(killCheck([mk('F1', 'fault', false, true), mk('F2', 'fault', false, false)]).pass, false);
  assert.equal(killCheck([mk('F1', 'fault', false, true), mk('F2', 'fault', false, true), mk('C1', 'control', true, false)]).pass, false);
  const unsafe: CaseReport = { ...mk('S1', 'safety', false, false), safetyOk: false };
  assert.equal(killCheck([mk('F1', 'fault', false, true), mk('F2', 'fault', false, true), unsafe]).pass, false);
});
