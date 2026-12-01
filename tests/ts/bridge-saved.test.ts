// Replay mode prefers a plan saved by a live bridge over the reference plan.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LIVE_RUN_FILE, readSavedPlans, replayReply } from '../../host/bridge/planner-bridge.ts';

test('replay: a saved live plan replaces the reference plan; other cases are unchanged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'replug-saved-'));
  const file = join(dir, 'plans.json');
  const missing = join(dir, 'none.json');
  assert.deepEqual(readSavedPlans(missing), {});

  const before = replayReply('F01', LIVE_RUN_FILE, missing);
  assert.equal(typeof before, 'object');
  if (typeof before === 'object') assert.equal(before.kind, 'reference');

  writeFileSync(file, JSON.stringify({ plans: { F01: { model: 'm', latencyMs: 1234, planText: 'PLAN TEXT', when: 'now' } } }));
  const after = replayReply('F01', LIVE_RUN_FILE, file);
  assert.deepEqual(after, { kind: 'recorded', holdMs: 1234, model: 'm', planText: 'PLAN TEXT' });

  const other = replayReply('F02', LIVE_RUN_FILE, file);
  if (typeof other === 'object') assert.equal(other.kind, 'reference');
  // Injected safety plans are never replaced.
  const s03 = replayReply('S03', LIVE_RUN_FILE, file);
  if (typeof s03 === 'object') assert.equal(s03.kind, 'injected');
});
