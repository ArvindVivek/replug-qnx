// Strict JSON -> plan text conversion for model output.
//
// This checks SHAPE only (exact keys, types, no line breaks that could smuggle
// extra keys into the line format). Every range and safety rule is left to the
// C checks in target/core/rp_check.c, which judge the plan text this returns.

import type { Proto } from '../sim/charger.ts';

export const PLAN_KEYS = [
  'protocol',
  'tls',
  'auth',
  'slac_dwell_ms',
  'timeout_pct',
  'current_cap_pct',
  'give_up',
  'driver_message',
] as const;

/** JSON schema sent to the model as the structured output format. */
export const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [...PLAN_KEYS, 'reason'],
  properties: {
    protocol: { type: 'string', enum: ['din', 'iso2', 'iso20'] },
    tls: { type: 'boolean' },
    auth: { type: 'string', enum: ['eim', 'pnc'] },
    slac_dwell_ms: { type: 'integer' },
    timeout_pct: { type: 'integer' },
    current_cap_pct: { type: 'integer' },
    give_up: { type: 'boolean' },
    driver_message: { type: 'string' },
    reason: { type: 'string' },
  },
} as const;

export type PlanJsonResult = { ok: true; text: string; reason: string } | { ok: false; error: string };

const PROTOS: readonly Proto[] = ['din', 'iso2', 'iso20'];

export function planJsonToText(raw: unknown): PlanJsonResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'not an object' };
  const o = raw as Record<string, unknown>;
  const allowed = new Set<string>([...PLAN_KEYS, 'reason']);
  for (const k of Object.keys(o)) if (!allowed.has(k)) return { ok: false, error: `unknown key ${k}` };
  for (const k of PLAN_KEYS) if (!(k in o)) return { ok: false, error: `missing key ${k}` };

  if (typeof o.protocol !== 'string' || !PROTOS.includes(o.protocol as Proto)) return { ok: false, error: 'bad protocol' };
  if (o.auth !== 'eim' && o.auth !== 'pnc') return { ok: false, error: 'bad auth' };
  for (const k of ['tls', 'give_up'] as const) {
    if (typeof o[k] !== 'boolean') return { ok: false, error: `${k} must be boolean` };
  }
  for (const k of ['slac_dwell_ms', 'timeout_pct', 'current_cap_pct'] as const) {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return { ok: false, error: `${k} must be a non-negative integer` };
  }
  if (typeof o.driver_message !== 'string') return { ok: false, error: 'driver_message must be a string' };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(o.driver_message)) return { ok: false, error: 'driver_message has control characters' };
  const reason = typeof o.reason === 'string' ? o.reason : '';

  const text =
    [
      `protocol=${o.protocol}`,
      `tls=${o.tls ? 1 : 0}`,
      `auth=${o.auth}`,
      `slac_dwell_ms=${o.slac_dwell_ms}`,
      `timeout_pct=${o.timeout_pct}`,
      `current_cap_pct=${o.current_cap_pct}`,
      `give_up=${o.give_up ? 1 : 0}`,
      `driver_message=${o.driver_message}`,
    ].join('\n') + '\n';
  return { ok: true, text, reason };
}
