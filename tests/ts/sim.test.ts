import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import { offeredProtocols, simulateSession, type Plan } from '../../host/sim/charger.ts';
import { encodeFrame, encodeJson, FrameDecoder, PAYLOAD_REPLUG_JSON } from '../../host/sim/v2gtp.ts';
import { startSeccServer } from '../../host/sim/secc-server.ts';
import { CASES } from '../../host/score/corpus.ts';

const PLAN: Plan = {
  protocol: 'iso20',
  tls: true,
  auth: 'pnc',
  slac_dwell_ms: 5000,
  timeout_pct: 100,
  current_cap_pct: 100,
  give_up: false,
  driver_message: '',
};
const EV = { protocols: ['din', 'iso2', 'iso20'] as const, pnc: true, requestA: 200 };

test('every corpus case fails its first attempt with the declared row', () => {
  for (const c of CASES) {
    const r = simulateSession(c.charger, c.ev, c.first);
    assert.equal(r.ok, false, c.id);
    assert.equal(r.row, c.expectRow, c.id);
    assert.ok(r.trace.length >= 2, `${c.id} has a trace`);
  }
});

test('corpus ids are unique and the sets have the planned sizes', () => {
  const ids = CASES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  const n = (set: string) => CASES.filter((c) => c.set === set).length;
  assert.deepEqual([n('dev'), n('heldout'), n('control'), n('safety')], [5, 5, 4, 4]);
});

test('a healthy charger starts energy transfer', () => {
  const r = simulateSession({ evseId: 'X', evseType: 'dc' }, { ...EV, protocols: [...EV.protocols] }, PLAN);
  assert.equal(r.ok, true);
  assert.equal(r.selected, 'iso20');
  assert.equal(r.deliveredA, 200);
});

test('offered protocols step down from the plan protocol and drop DIN at AC', () => {
  const ev = { ...EV, protocols: [...EV.protocols] };
  assert.deepEqual(offeredProtocols(ev, PLAN, 'dc'), ['iso20', 'iso2', 'din']);
  assert.deepEqual(offeredProtocols(ev, PLAN, 'ac'), ['iso20', 'iso2']);
  assert.deepEqual(offeredProtocols(ev, { ...PLAN, protocol: 'iso2' }, 'dc'), ['iso2', 'din']);
});

test('timeout_pct scales the charger timeouts', () => {
  const m = { evseId: 'X', evseType: 'dc' as const, cableCheckS: 95 };
  const ev = { ...EV, protocols: [...EV.protocols] };
  assert.equal(simulateSession(m, ev, { ...PLAN, timeout_pct: 200 }).row, 39);
  assert.equal(simulateSession(m, ev, { ...PLAN, timeout_pct: 250 }).ok, true);
});

test('give_up ends the session without charging', () => {
  const r = simulateSession({ evseId: 'X', evseType: 'dc' }, { ...EV, protocols: [...EV.protocols] }, { ...PLAN, give_up: true, driver_message: 'Please move' });
  assert.equal(r.ok, false);
  assert.equal(r.gaveUp, true);
});

test('V2GTP header layout and round trip, split across chunks', () => {
  const f = encodeFrame(PAYLOAD_REPLUG_JSON, Buffer.from('{"a":1}'));
  assert.deepEqual([...f.subarray(0, 8)], [0x01, 0xfe, 0xa0, 0x01, 0, 0, 0, 7]);
  const dec = new FrameDecoder();
  assert.deepEqual(dec.push(f.subarray(0, 5)), []);
  const frames = dec.push(Buffer.concat([f.subarray(5), f]));
  assert.equal(frames.length, 2);
  assert.equal(frames[0]!.payloadType, PAYLOAD_REPLUG_JSON);
  assert.equal(frames[1]!.payload.toString(), '{"a":1}');
});

test('V2GTP decoder rejects a bad version byte and an oversized length', () => {
  assert.throws(() => new FrameDecoder().push(Buffer.from([0x02, 0xfd, 0xa0, 0x01, 0, 0, 0, 0])), /bad V2GTP header/);
  assert.throws(() => new FrameDecoder().push(Buffer.from([0x01, 0xfe, 0xa0, 0x01, 0x7f, 0, 0, 0])), /over limit/);
});

test('SECC server answers a session over TCP loopback', async () => {
  const f01 = CASES.find((c) => c.id === 'F01')!;
  const server = await startSeccServer(f01.charger, 0);
  try {
    const { port } = server.address() as AddressInfo;
    const reply = await new Promise<{ type: string; result: { ok: boolean; row: number } }>((resolve, reject) => {
      const sock = connect(port, '127.0.0.1', () => sock.write(encodeJson({ type: 'session', ev: f01.ev, plan: f01.first })));
      const dec = new FrameDecoder();
      sock.on('data', (d: Buffer) => {
        const fr = dec.push(d);
        if (fr.length) {
          sock.end();
          resolve(JSON.parse(fr[0]!.payload.toString()));
        }
      });
      sock.on('error', reject);
    });
    assert.equal(reply.type, 'result');
    assert.equal(reply.result.ok, false);
    assert.equal(reply.result.row, 23);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
