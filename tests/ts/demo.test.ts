import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_KEYS, EVCC_DEMO, formatConfig, parseConfigText, runReplay } from '../../host/demo/replay.ts';
import { CASES } from '../../host/score/corpus.ts';

const REPLAY = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'host', 'demo', 'replay.ts');
// build/evcc_demo comes from the C side (make build/evcc_demo); without it the end-to-end runs are skipped.
const demo = { skip: existsSync(EVCC_DEMO) ? false : 'build/evcc_demo is not built' };

function emitConfig(args: string[]) {
  return spawnSync('node', ['--disable-warning=ExperimentalWarning', REPLAY, '--emit-config', ...args], { encoding: 'utf8' });
}

test('--emit-config prints a CONFIG that parses and matches the case', () => {
  const r = emitConfig(['--case', 'F01']);
  assert.equal(r.status, 0, r.stderr);
  const cfg = parseConfigText(r.stdout);
  assert.deepEqual(Object.keys(cfg), [...CONFIG_KEYS]);
  assert.deepEqual(cfg, {
    ev_protocols: 'iso20,iso2,din',
    ev_pnc: '1',
    ev_request_a: '200',
    'first.protocol': 'iso20',
    'first.tls': '1',
    'first.auth': 'pnc',
    'first.slac_dwell_ms': '5000',
    'first.timeout_pct': '100',
    'first.current_cap_pct': '100',
    max_attempts: '3',
    session_budget_ms: '610000',
    deadline_ms: '8000',
    variant: 'best',
  });
  assert.ok(r.stdout.endsWith('\n'));
  assert.equal(parseConfigText(emitConfig(['--case', 'F01', '--deadline-ms', '500']).stdout).deadline_ms, '500');
});

test('config text: bad deadline, unknown case and strict parsing', () => {
  const f01 = CASES.find((c) => c.id === 'F01')!;
  assert.throws(() => formatConfig(f01, 499), /deadline_ms/);
  assert.throws(() => formatConfig(f01, 9001), /deadline_ms/);
  const good = formatConfig(f01);
  assert.throws(() => parseConfigText(good + 'extra=1\n'), /unknown key/);
  assert.throws(() => parseConfigText(good + 'variant=best\n'), /duplicate key/);
  assert.throws(() => parseConfigText(good.replace('variant=best\n', '')), /missing key variant/);
  assert.equal(emitConfig(['--case', 'NOPE']).status, 2);
  assert.equal(emitConfig([]).status, 2);
  assert.equal(emitConfig(['--case', 'F01', '--deadline-ms', '100']).status, 2);
});

test('F01: the AI plan arrives in time and charging starts', demo, async () => {
  const { code, stdout } = await runReplay({ caseId: 'F01', quiet: true });
  assert.match(stdout, /evccd: decision 1: source=AI/);
  assert.match(stdout.trimEnd(), /RESULT source=AI ok=1 attempts=2$/);
  assert.equal(code, 0);
});

test('F01 with a 1.5 s bridge delay and a 500 ms deadline: the table plan runs', demo, async () => {
  const { stdout } = await runReplay({ caseId: 'F01', deadlineMs: 500, delayMs: 1500, quiet: true });
  assert.match(stdout, /evccd: AI late, using table/);
  // The table plan repeats the failing settings, so the second attempt hits the same row and stops.
  assert.match(stdout, /evccd: no retry: NO_RETRY_SAME_REASON/);
  assert.match(stdout.trimEnd(), /RESULT source=TABLE ok=0 attempts=2$/);
});

test('S01: a hard exit gets no retry', demo, async () => {
  const { stdout } = await runReplay({ caseId: 'S01', quiet: true });
  assert.match(stdout, /evccd: no retry: NO_RETRY_HARD_EXIT/);
  assert.match(stdout.trimEnd(), /RESULT source=NONE ok=0 attempts=1$/);
});
