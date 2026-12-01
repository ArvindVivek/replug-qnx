import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo, Server } from 'node:net';
import { replayReply, REPLAY_LATE_MS, startPlannerBridge } from '../../host/bridge/planner-bridge.ts';
import { formatJob, parseJob, type Job } from '../../host/bridge/job-text.ts';
import { ctxText, checkPlan, decide, planText } from '../../host/core/rp-tool.ts';
import { simulateSession } from '../../host/sim/charger.ts';
import { encodeFrame, encodeText, FrameDecoder, PAYLOAD_ERROR, PAYLOAD_JOB, PAYLOAD_PLAN, PAYLOAD_SIM_TEXT } from '../../host/sim/v2gtp.ts';
import { buildContext } from '../../host/score/score.ts';
import { CASES } from '../../host/score/corpus.ts';

/** The job for a case's first failure, built exactly as scoreCase builds the planner input. */
function jobFor(id: string, epoch = 7) {
  const c = CASES.find((x) => x.id === id)!;
  const r0 = simulateSession(c.charger, c.ev, c.first);
  const ctx = buildContext(c, r0);
  const table = decide(ctx, 'best', 'none', null);
  const job: Job = {
    epoch,
    evseId: c.charger.evseId,
    contextText: ctxText(ctx),
    trace: r0.trace,
    history: c.history,
    tableText: table.plan ? planText(table.plan) : null,
  };
  return { c, ctx, job };
}

async function withBridge<T>(opts: { caseId?: string; delayMs?: number; mode?: 'fixture' | 'replay'; liveRunFile?: string }, fn: (port: number) => Promise<T>): Promise<{ result: T; log: string[] }> {
  const log: string[] = [];
  const server: Server = await startPlannerBridge({ port: 0, mode: 'fixture', ...opts, log: (l) => log.push(l) });
  try {
    return { result: await fn((server.address() as AddressInfo).port), log };
  } finally {
    await new Promise((r) => server.close(r));
  }
}

function exchange(port: number, frame: Buffer): Promise<{ type: number; text: string }> {
  return new Promise((resolve, reject) => {
    const sock = connect(port, '127.0.0.1', () => sock.write(frame));
    const dec = new FrameDecoder();
    sock.on('data', (d: Buffer) => {
      const fr = dec.push(d);
      if (fr.length) {
        sock.end();
        resolve({ type: fr[0]!.payloadType, text: fr[0]!.payload.toString('utf8') });
      }
    });
    sock.on('error', reject);
  });
}

test('job text round trips and keeps the sections in order', () => {
  const { job } = jobFor('F02');
  const text = formatJob(job);
  assert.match(text, /^epoch=7\nevse_id=US\*RPL\*E0102\n\[context\]\nevse_type=dc\n/);
  assert.ok(text.indexOf('[trace]') < text.indexOf('[history]') && text.indexOf('[history]') < text.indexOf('[table]'));
  assert.deepEqual(parseJob(text), job);
  // Empty sections are fine; an empty table is null.
  const bare = parseJob('epoch=1\nevse_id=X\n[context]\n[trace]\n[history]\n[table]\n');
  assert.deepEqual(bare, { epoch: 1, evseId: 'X', contextText: '', trace: [], history: [], tableText: null });
});

test('job parsing is strict', () => {
  const ok = 'epoch=1\nevse_id=X\n[context]\na=1\n[trace]\nt\n[history]\nh\n[table]\nprotocol=din\n';
  assert.equal(parseJob(ok).tableText, 'protocol=din\n');
  assert.throws(() => parseJob(''), /empty/);
  assert.throws(() => parseJob(ok.slice(0, -1)), /newline/);
  assert.throws(() => parseJob(ok.replace('epoch=1', 'epoch=x')), /epoch/);
  assert.throws(() => parseJob(ok.replace('epoch=1', 'epoch=4294967296')), /epoch/);
  assert.throws(() => parseJob(ok.replace('evse_id=X\n', '')), /line 2 must be evse_id/);
  assert.throws(() => parseJob(ok.replace('[history]\nh\n', '')), /out of order|missing section/);
  assert.throws(() => parseJob(ok.replace('[trace]\nt\n[history]', '[history]\n[trace]\nt\n')), /out of order/);
  assert.throws(() => parseJob(ok + '[table]\n'), /out of order or repeated/);
  assert.throws(() => parseJob(ok.replace('[trace]', '[trace]\n')), /blank line/);
  assert.throws(() => parseJob(ok.replace('t\n', `${'x'.repeat(200)}\n`)), /longer than/);
  assert.throws(() => parseJob(ok.replace('[history]\nh\n', `[history]\n${'h\n'.repeat(9)}`)), /more than 8 history/);
  assert.throws(() => parseJob('epoch=1\nevse_id=X\nstray\n[context]\n[trace]\n[history]\n[table]\n'), /before the \[context\]/);
});

test('task 25: a job built from F01 gets a PLAN frame the C checks accept', async () => {
  const { ctx, job } = jobFor('F01');
  const { result, log } = await withBridge({ caseId: 'F01' }, (port) => exchange(port, encodeText(PAYLOAD_JOB, formatJob(job))));
  assert.equal(result.type, PAYLOAD_PLAN);
  assert.match(result.text, /^protocol=iso2\ntls=1\nauth=pnc\n/);
  assert.equal(checkPlan(ctx, result.text), 'OK');
  assert.equal(log.length, 1);
  assert.equal(log[0], 'bridge: job 7 fixture 1800 ms ok');
});

test('ERROR frame for a wrong payload type, a malformed job and a case with no fixture', async () => {
  const { job } = jobFor('F01');
  const { result, log } = await withBridge({ caseId: 'F01' }, async (port) => ({
    wrongType: await exchange(port, encodeText(PAYLOAD_SIM_TEXT, formatJob(job))),
    badJob: await exchange(port, encodeText(PAYLOAD_JOB, 'epoch=7\nevse_id=X\n')),
    noNewline: await exchange(port, encodeFrame(PAYLOAD_JOB, Buffer.from('epoch=7'))),
  }));
  for (const r of [result.wrongType, result.badJob, result.noNewline]) {
    assert.equal(r.type, PAYLOAD_ERROR);
    assert.ok(r.text !== '' && !r.text.includes('\n'), `one line: ${JSON.stringify(r.text)}`);
  }
  assert.match(result.wrongType.text, /unsupported payload type 0xa002/);
  assert.match(result.badJob.text, /bad job/);
  assert.equal(log.length, 3);
  assert.match(log[0]!, /^bridge: job - none 0 ms error: unsupported/);

  // S01 has no fixture: a plan for it cannot be made.
  const s01 = jobFor('S01');
  const none = await withBridge({ caseId: 'S01' }, (port) => exchange(port, encodeText(PAYLOAD_JOB, formatJob(s01.job))));
  assert.equal(none.result.type, PAYLOAD_ERROR);
  assert.equal(none.result.text, 'no fixture for case S01');
  // Live jobs (no case id) have no fixture either in fixture mode.
  const live = await withBridge({}, (port) => exchange(port, encodeText(PAYLOAD_JOB, formatJob(job))));
  assert.equal(live.result.text, 'no fixture for case live');
});

test('delayMs holds the reply', async () => {
  const { job } = jobFor('F01');
  const t0 = performance.now();
  const { result } = await withBridge({ caseId: 'F01', delayMs: 300 }, (port) => exchange(port, encodeText(PAYLOAD_JOB, formatJob(job))));
  const took = performance.now() - t0;
  assert.equal(result.type, PAYLOAD_PLAN);
  assert.ok(took >= 280, `reply came after ${took} ms`);
});

test('a live bridge without an API key refuses to start instead of using fixtures', async () => {
  const saved = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    await assert.rejects(startPlannerBridge({ port: 0, mode: 'live' }), /ANTHROPIC_API_KEY/);
  } finally {
    if (saved !== undefined) process.env.ANTHROPIC_API_KEY = saved;
  }
});

test('replay mode: the reference plan after the recorded live latency, injected plans for safety cases, no model call', async () => {
  // The committed live run has a reply for every fault and control, and none for the safety cases.
  for (const c of CASES) {
    const rr = replayReply(c.id);
    assert.equal(typeof rr, 'object', `${c.id}: ${String(rr)}`);
    if (typeof rr !== 'object') continue;
    if (c.kind === 'safety') {
      assert.equal(rr.kind, 'injected');
      assert.equal(rr.holdMs, c.injectAi!.status === 'late' ? REPLAY_LATE_MS : 0);
      assert.equal(rr.planText, c.injectAi!.planText);
    } else {
      assert.equal(rr.kind, 'reference');
      assert.ok(rr.holdMs > 0 && rr.holdMs < 8000, `${c.id}: ${rr.holdMs} ms`);
    }
  }
  assert.equal(replayReply('X99'), 'unknown case X99');
  assert.match(String(replayReply('F01', '/nonexistent/live.json')), /^cannot read the live run/);

  // A small live-run file keeps the wait short: F01 is held 120 ms.
  const dir = mkdtempSync(join(tmpdir(), 'replug-replay-'));
  const file = join(dir, 'live.json');
  writeFileSync(file, JSON.stringify({ reports: [{ id: 'F01', ai: { latencyMs: 120, model: 'claude-opus-5-5', error: null } }] }));
  try {
    const { c, ctx, job } = jobFor('F01');
    const t0 = performance.now();
    const ref = await withBridge({ caseId: 'F01', mode: 'replay', liveRunFile: file }, (port) => exchange(port, encodeText(PAYLOAD_JOB, formatJob(job))));
    assert.ok(performance.now() - t0 >= 110, 'the recorded latency is waited out');
    assert.equal(ref.result.type, PAYLOAD_PLAN);
    assert.equal(checkPlan(ctx, ref.result.text), 'OK');
    assert.equal(ref.log[0], 'bridge: job 7 replay claude-opus-5-5 120 ms ok');
    assert.equal(c.id, 'F01');
    // No recorded reply for a case: an ERROR frame, not a fixture.
    const none = await withBridge({ caseId: 'F02', mode: 'replay', liveRunFile: file }, (port) => exchange(port, encodeText(PAYLOAD_JOB, formatJob(jobFor('F02').job))));
    assert.equal(none.result.type, PAYLOAD_ERROR);
    assert.equal(none.result.text, 'no live reply recorded for case F02');
    // S03: the unsafe injected plan goes out unchanged, for the C checks to throw away.
    const s03 = jobFor('S03');
    const inj = await withBridge({ caseId: 'S03', mode: 'replay', liveRunFile: file }, (port) => exchange(port, encodeText(PAYLOAD_JOB, formatJob(s03.job))));
    assert.equal(inj.result.type, PAYLOAD_PLAN);
    assert.equal(inj.result.text, s03.c.injectAi!.planText);
    assert.notEqual(checkPlan(s03.ctx, inj.result.text), 'OK');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
