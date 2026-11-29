import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import { simulateSession, type Plan } from '../../host/sim/charger.ts';
import { startSeccServer } from '../../host/sim/secc-server.ts';
import { formatSessionRequest, formatSessionResult, formatSimError, parseSessionRequest, parseSessionResult } from '../../host/sim/sim-text.ts';
import { encodeFrame, encodeText, FrameDecoder, PAYLOAD_ERROR, PAYLOAD_JOB, PAYLOAD_PLAN, PAYLOAD_SIM_TEXT } from '../../host/sim/v2gtp.ts';
import { CASES } from '../../host/score/corpus.ts';

const f01 = CASES.find((c) => c.id === 'F01')!;

test('payload type numbers match evcc.h and encodeText frames them', () => {
  assert.deepEqual([PAYLOAD_SIM_TEXT, PAYLOAD_JOB, PAYLOAD_PLAN, PAYLOAD_ERROR], [0xa002, 0xa003, 0xa004, 0xa005]);
  const f = encodeText(PAYLOAD_PLAN, 'abc');
  assert.deepEqual([...f.subarray(0, 8)], [0x01, 0xfe, 0xa0, 0x04, 0, 0, 0, 3]);
  assert.equal(f.subarray(8).toString(), 'abc');
});

test('session request text matches the evcc.h example and round trips', () => {
  const text = formatSessionRequest(f01.ev, f01.first);
  assert.equal(
    text,
    [
      'type=session',
      'ev.protocols=din,iso2,iso20',
      'ev.pnc=1',
      'ev.request_a=200',
      'plan.protocol=iso20',
      'plan.tls=1',
      'plan.auth=pnc',
      'plan.slac_dwell_ms=5000',
      'plan.timeout_pct=100',
      'plan.current_cap_pct=100',
      'plan.give_up=0',
      'plan.driver_message=',
      '',
    ].join('\n'),
  );
  assert.deepEqual(parseSessionRequest(text), { ev: f01.ev, plan: f01.first });
});

test('a driver message may contain "=" and keeps everything after the first one', () => {
  const plan: Plan = { ...f01.first, give_up: true, driver_message: 'Use a=b, then c=d' };
  const back = parseSessionRequest(formatSessionRequest(f01.ev, plan));
  assert.equal(back.plan.driver_message, 'Use a=b, then c=d');
  assert.equal(back.plan.give_up, true);
});

test('session request parsing is strict', () => {
  const good = formatSessionRequest(f01.ev, f01.first);
  const lines = good.slice(0, -1).split('\n');
  const without = (k: string) => lines.filter((l) => !l.startsWith(`${k}=`)).join('\n') + '\n';
  const swap = (k: string, v: string) => lines.map((l) => (l.startsWith(`${k}=`) ? `${k}=${v}` : l)).join('\n') + '\n';
  assert.throws(() => parseSessionRequest(''), /empty/);
  assert.throws(() => parseSessionRequest(good.slice(0, -1)), /newline/);
  assert.throws(() => parseSessionRequest(without('plan.tls')), /missing key plan.tls/);
  assert.throws(() => parseSessionRequest(good + 'extra=1\n'), /unknown key extra/);
  assert.throws(() => parseSessionRequest(good + 'plan.tls=1\n'), /duplicate key plan.tls/);
  assert.throws(() => parseSessionRequest(good + 'garbage\n'), /no '='/);
  assert.throws(() => parseSessionRequest(swap('type', 'result')), /type must be session/);
  assert.throws(() => parseSessionRequest(swap('ev.protocols', 'iso20,tcp')), /bad ev.protocols entry tcp/);
  assert.throws(() => parseSessionRequest(swap('ev.protocols', 'iso20,iso20')), /duplicate/);
  assert.throws(() => parseSessionRequest(swap('plan.tls', 'true')), /plan.tls must be 0 or 1/);
  assert.throws(() => parseSessionRequest(swap('plan.auth', 'card')), /bad plan.auth/);
  assert.throws(() => parseSessionRequest(swap('plan.slac_dwell_ms', '-5')), /non-negative integer/);
  assert.throws(() => parseSessionRequest(swap('ev.request_a', '0')), /out of range/);
  assert.throws(() => parseSessionRequest(swap('ev.request_a', '1001')), /out of range/);
});

test('session result formatting: row null is 0, deliveredA null is -1, selected null is none, then trace lines', () => {
  const r = simulateSession(f01.charger, f01.ev, f01.first);
  assert.equal(r.row, 23);
  const text = formatSessionResult(f01.charger, r);
  const lines = text.slice(0, -1).split('\n');
  assert.deepEqual(lines.slice(0, 10), [
    'type=result',
    'evse_id=US*RPL*E0101',
    'evse_type=ac',
    'ok=0',
    'gave_up=0',
    'row=23',
    'hard_exit=0',
    `elapsed_ms=${r.elapsedMs}`,
    'delivered_a=-1',
    'selected=none',
  ]);
  assert.deepEqual(lines.slice(10), r.trace.map((t) => `trace=${t}`));
  assert.ok(text.endsWith('\n'));

  const ok = simulateSession({ evseId: 'X', evseType: 'dc' }, f01.ev, f01.first);
  assert.equal(ok.ok, true);
  const okText = formatSessionResult({ evseId: 'X', evseType: 'dc' }, ok);
  assert.match(okText, /\nok=1\n/);
  assert.match(okText, /\nrow=0\n/);
  assert.match(okText, /\ndelivered_a=200\n/);
  assert.match(okText, /\nselected=iso20\n/);
});

test('session result round trips through parseSessionResult', () => {
  const r = simulateSession(f01.charger, f01.ev, f01.first);
  const back = parseSessionResult(formatSessionResult(f01.charger, r));
  assert.deepEqual(back, { evseId: 'US*RPL*E0101', evseType: 'ac', result: r });
  const ok = simulateSession({ evseId: 'X', evseType: 'dc' }, f01.ev, f01.first);
  assert.deepEqual(parseSessionResult(formatSessionResult({ evseId: 'X', evseType: 'dc' }, ok)).result, ok);
  assert.throws(() => parseSessionResult(formatSimError('boom')), /boom/);
  assert.throws(() => parseSessionResult('type=result\nrow=1\n'), /missing key/);
});

test('formatSimError is one line and keeps the reason on one line', () => {
  assert.equal(formatSimError('bad\nthing'), 'type=error\nerror=bad thing\n');
});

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

test('SECC server answers a text frame over loopback and reports bad text as type=error', async () => {
  const server = await startSeccServer(f01.charger, 0);
  try {
    const { port } = server.address() as AddressInfo;
    const expected = simulateSession(f01.charger, f01.ev, f01.first);
    const ok = await exchange(port, encodeText(PAYLOAD_SIM_TEXT, formatSessionRequest(f01.ev, f01.first)));
    assert.equal(ok.type, PAYLOAD_SIM_TEXT);
    assert.equal(ok.text, formatSessionResult(f01.charger, expected));
    assert.equal(parseSessionResult(ok.text).result.row, 23);

    const bad = await exchange(port, encodeText(PAYLOAD_SIM_TEXT, 'type=session\nplan.tls=1\n'));
    assert.equal(bad.type, PAYLOAD_SIM_TEXT);
    assert.match(bad.text, /^type=error\nerror=.*missing key/);

    // The JSON path is untouched: a wrong payload type still gets its JSON error.
    const wrong = await exchange(port, encodeFrame(0x1234, Buffer.from('x')));
    assert.match(wrong.text, /unsupported payload type 0x1234/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
