// Text form of the simulator protocol, for the QNX side (payload PAYLOAD_SIM_TEXT).
// C has no JSON parser, so evccd speaks the line formats frozen in
// target/evcc/evcc.h ("SESSION REQUEST", "SESSION RESULT"). Strict: unknown,
// duplicate or missing keys are errors, a line splits at the FIRST '=', and
// every line ends with '\n'. The JSON path (0xA001) stays for host tests.

import type { ChargerModel, Ev, Plan, Proto, SessionResult } from './charger.ts';

const PROTOS: readonly Proto[] = ['din', 'iso2', 'iso20'];
// EVCC_TRACE_LINES and EVCC_LINE_MAX (including the '\n') from evcc.h.
export const TRACE_LINES_MAX = 32;
export const LINE_MAX = 200;
const EVSE_ID_MAX = 40;
const EV_REQUEST_A_MAX = 1000;

const REQUEST_KEYS = [
  'type',
  'ev.protocols',
  'ev.pnc',
  'ev.request_a',
  'plan.protocol',
  'plan.tls',
  'plan.auth',
  'plan.slac_dwell_ms',
  'plan.timeout_pct',
  'plan.current_cap_pct',
  'plan.give_up',
  'plan.driver_message',
] as const;

const RESULT_KEYS = [
  'type',
  'evse_id',
  'evse_type',
  'ok',
  'gave_up',
  'row',
  'hard_exit',
  'elapsed_ms',
  'delivered_a',
  'selected',
] as const;

/** Splits text into key/value lines. Every line must end with '\n' and contain '='. */
function splitLines(text: string): string[] {
  if (text === '') throw new Error('empty text');
  if (!text.endsWith('\n')) throw new Error('last line does not end with a newline');
  return text.slice(0, -1).split('\n');
}

function kvLine(line: string): [string, string] {
  const i = line.indexOf('=');
  if (i < 0) throw new Error(`line has no '=': ${line.slice(0, 40)}`);
  return [line.slice(0, i), line.slice(i + 1)];
}

/** Collects key/value pairs; every key in `keys` exactly once, nothing else (except `repeat`). */
function collect(lines: string[], keys: readonly string[], repeat?: string): { kv: Map<string, string>; repeated: string[] } {
  const kv = new Map<string, string>();
  const repeated: string[] = [];
  const allowed = new Set<string>(keys);
  for (const line of lines) {
    const [k, v] = kvLine(line);
    if (repeat !== undefined && k === repeat) {
      repeated.push(v);
      continue;
    }
    if (!allowed.has(k)) throw new Error(`unknown key ${k}`);
    if (kv.has(k)) throw new Error(`duplicate key ${k}`);
    kv.set(k, v);
  }
  for (const k of keys) if (!kv.has(k)) throw new Error(`missing key ${k}`);
  return { kv, repeated };
}

function uint(kv: Map<string, string>, k: string, max = Number.MAX_SAFE_INTEGER, min = 0): number {
  const v = kv.get(k)!;
  if (!/^\d{1,15}$/.test(v)) throw new Error(`${k} must be a non-negative integer`);
  const n = Number(v);
  if (n < min || n > max) throw new Error(`${k} out of range ${min}..${max}`);
  return n;
}

function flag(kv: Map<string, string>, k: string): boolean {
  const v = kv.get(k)!;
  if (v !== '0' && v !== '1') throw new Error(`${k} must be 0 or 1`);
  return v === '1';
}

function proto(v: string, what: string): Proto {
  if (!PROTOS.includes(v as Proto)) throw new Error(`bad ${what} ${v}`);
  return v as Proto;
}

export function formatSessionRequest(ev: Ev, plan: Plan): string {
  const b = (v: boolean) => (v ? '1' : '0');
  return (
    [
      'type=session',
      `ev.protocols=${ev.protocols.join(',')}`,
      `ev.pnc=${b(ev.pnc)}`,
      `ev.request_a=${ev.requestA}`,
      `plan.protocol=${plan.protocol}`,
      `plan.tls=${b(plan.tls)}`,
      `plan.auth=${plan.auth}`,
      `plan.slac_dwell_ms=${plan.slac_dwell_ms}`,
      `plan.timeout_pct=${plan.timeout_pct}`,
      `plan.current_cap_pct=${plan.current_cap_pct}`,
      `plan.give_up=${b(plan.give_up)}`,
      `plan.driver_message=${plan.driver_message}`,
    ].join('\n') + '\n'
  );
}

/** Strict parse of a SESSION REQUEST. Throws Error with a one-line reason. */
export function parseSessionRequest(text: string): { ev: Ev; plan: Plan } {
  const { kv } = collect(splitLines(text), REQUEST_KEYS);
  if (kv.get('type') !== 'session') throw new Error(`type must be session, got ${kv.get('type')}`);
  const protocols = kv.get('ev.protocols')!.split(',').map((p) => proto(p, 'ev.protocols entry'));
  if (new Set(protocols).size !== protocols.length) throw new Error('ev.protocols has a duplicate');
  const auth = kv.get('plan.auth')!;
  if (auth !== 'eim' && auth !== 'pnc') throw new Error(`bad plan.auth ${auth}`);
  const ev: Ev = {
    protocols,
    pnc: flag(kv, 'ev.pnc'),
    requestA: uint(kv, 'ev.request_a', EV_REQUEST_A_MAX, 1),
  };
  // Ranges of the plan numbers are the C checks' job (rp_check.c); the simulator runs what it is given.
  const plan: Plan = {
    protocol: proto(kv.get('plan.protocol')!, 'plan.protocol'),
    tls: flag(kv, 'plan.tls'),
    auth,
    slac_dwell_ms: uint(kv, 'plan.slac_dwell_ms'),
    timeout_pct: uint(kv, 'plan.timeout_pct'),
    current_cap_pct: uint(kv, 'plan.current_cap_pct'),
    give_up: flag(kv, 'plan.give_up'),
    driver_message: kv.get('plan.driver_message')!,
  };
  return { ev, plan };
}

/** One-line reason: newlines would break the line format. */
function oneLine(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').trim();
}

export function formatSimError(reason: string): string {
  return `type=error\nerror=${oneLine(reason)}\n`;
}

export function formatSessionResult(model: ChargerModel, r: SessionResult): string {
  const b = (v: boolean) => (v ? '1' : '0');
  // The C reader has fixed buffers: cap the trace the way evcc.h says instead of sending a frame it must reject.
  const trace = r.trace.slice(0, TRACE_LINES_MAX).map((l) => `trace=${oneLine(l).slice(0, LINE_MAX - 1 - 'trace='.length)}`);
  return (
    [
      'type=result',
      `evse_id=${model.evseId}`,
      `evse_type=${model.evseType}`,
      `ok=${b(r.ok)}`,
      `gave_up=${b(r.gaveUp)}`,
      `row=${r.row ?? 0}`,
      `hard_exit=${b(r.hardExit)}`,
      `elapsed_ms=${r.elapsedMs}`,
      `delivered_a=${r.deliveredA ?? -1}`,
      `selected=${r.selected ?? 'none'}`,
      ...trace,
    ].join('\n') + '\n'
  );
}

export interface ParsedResult {
  evseId: string;
  evseType: 'dc' | 'ac';
  result: SessionResult;
}

/** Reads a SESSION RESULT back (tests, and tools that talk to the simulator). type=error throws its reason. */
export function parseSessionResult(text: string): ParsedResult {
  const lines = splitLines(text);
  const head = kvLine(lines[0] ?? '');
  if (head[0] === 'type' && head[1] === 'error') {
    const { kv } = collect(lines, ['type', 'error']);
    throw new Error(kv.get('error')!);
  }
  const { kv, repeated } = collect(lines, RESULT_KEYS, 'trace');
  if (kv.get('type') !== 'result') throw new Error(`type must be result or error, got ${kv.get('type')}`);
  if (repeated.length > TRACE_LINES_MAX) throw new Error('too many trace lines');
  const evseId = kv.get('evse_id')!;
  if (evseId === '' || evseId.length > EVSE_ID_MAX) throw new Error('bad evse_id');
  const evseType = kv.get('evse_type')!;
  if (evseType !== 'dc' && evseType !== 'ac') throw new Error(`bad evse_type ${evseType}`);
  const sel = kv.get('selected')!;
  const delivered = kv.get('delivered_a')!;
  if (delivered !== '-1' && !/^\d+$/.test(delivered)) throw new Error('bad delivered_a');
  const row = uint(kv, 'row');
  return {
    evseId,
    evseType,
    result: {
      ok: flag(kv, 'ok'),
      gaveUp: flag(kv, 'gave_up'),
      row: row === 0 ? null : row,
      hardExit: flag(kv, 'hard_exit'),
      elapsedMs: uint(kv, 'elapsed_ms'),
      deliveredA: delivered === '-1' ? null : Number(delivered),
      selected: sel === 'none' ? null : proto(sel, 'selected'),
      trace: repeated,
    },
  };
}
