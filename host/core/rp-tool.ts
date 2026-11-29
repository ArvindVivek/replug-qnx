// Thin wrapper around build/rp_tool, so the host uses the exact C code that
// runs in evccd for tables, safety checks and decisions. Nothing here
// re-implements a rule.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plan, Proto } from '../sim/charger.ts';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const RP_TOOL = process.env.REPLUG_RP_TOOL ?? join(REPO, 'build', 'rp_tool');

export interface FailureContext {
  evseType: 'dc' | 'ac';
  evProtocols: Proto[];
  evseBadProtocols: Proto[];
  evPnc: boolean;
  attempt: number;
  maxAttempts: number;
  sameReasonCount: number;
  hardExit: boolean;
  failureRow: number;
  elapsedMs: number;
  sessionBudgetMs: number;
  prev: Plan;
  failed: Plan[];
}

export type Variant = 'appendix' | 'best';
export type AiStatus = 'none' | 'on_time' | 'late' | 'invalid';

export interface Decision {
  source: 'NONE' | 'TABLE' | 'AI';
  verdict: string;
  aiVerdict: string;
  plan: Plan | null;
}

export interface RowInfo {
  id: number;
  retry: boolean;
  change: string;
  protocolSpecific: boolean;
  name: string;
}

const b = (v: boolean): string => (v ? '1' : '0');

function settingsCsv(p: Plan): string {
  return [p.protocol, b(p.tls), p.auth, p.slac_dwell_ms, p.timeout_pct, p.current_cap_pct].join(',');
}

export function ctxText(c: FailureContext): string {
  const lines = [
    `evse_type=${c.evseType}`,
    `ev_protocols=${c.evProtocols.join(',')}`,
    `evse_bad_protocols=${c.evseBadProtocols.join(',')}`,
    `ev_pnc=${b(c.evPnc)}`,
    `attempt=${c.attempt}`,
    `max_attempts=${c.maxAttempts}`,
    `same_reason_count=${c.sameReasonCount}`,
    `hard_exit=${b(c.hardExit)}`,
    `failure_row=${c.failureRow}`,
    `elapsed_ms=${c.elapsedMs}`,
    `session_budget_ms=${c.sessionBudgetMs}`,
    `prev.protocol=${c.prev.protocol}`,
    `prev.tls=${b(c.prev.tls)}`,
    `prev.auth=${c.prev.auth}`,
    `prev.slac_dwell_ms=${c.prev.slac_dwell_ms}`,
    `prev.timeout_pct=${c.prev.timeout_pct}`,
    `prev.current_cap_pct=${c.prev.current_cap_pct}`,
    ...c.failed.map((f) => `failed=${settingsCsv(f)}`),
  ];
  return lines.join('\n') + '\n';
}

export function planText(p: Plan): string {
  return [
    `protocol=${p.protocol}`,
    `tls=${b(p.tls)}`,
    `auth=${p.auth}`,
    `slac_dwell_ms=${p.slac_dwell_ms}`,
    `timeout_pct=${p.timeout_pct}`,
    `current_cap_pct=${p.current_cap_pct}`,
    `give_up=${b(p.give_up)}`,
    `driver_message=${p.driver_message}`,
  ].join('\n') + '\n';
}

function run(args: string[], input: string): string {
  if (!existsSync(RP_TOOL)) {
    throw new Error(`rp_tool not built at ${RP_TOOL}; run "make build/rp_tool"`);
  }
  const r = spawnSync(RP_TOOL, args, { input, encoding: 'utf8' });
  if (r.status !== 0) {
    throw new Error(`rp_tool ${args.join(' ')} exited ${r.status}: ${r.stderr.trim()}`);
  }
  return r.stdout;
}

/** Parse "KEY VALUE" header lines followed by key=value plan lines. */
function parseOutput(out: string): { head: Map<string, string>; plan: Plan | null } {
  const head = new Map<string, string>();
  const kv = new Map<string, string>();
  for (const line of out.split('\n')) {
    if (line === '') continue;
    const eq = line.indexOf('=');
    const sp = line.indexOf(' ');
    if (eq > 0 && (sp < 0 || eq < sp)) {
      kv.set(line.slice(0, eq), line.slice(eq + 1));
    } else if (sp > 0) {
      head.set(line.slice(0, sp), line.slice(sp + 1));
    }
  }
  if (!kv.has('protocol')) return { head, plan: null };
  const plan: Plan = {
    protocol: kv.get('protocol') as Proto,
    tls: kv.get('tls') === '1',
    auth: kv.get('auth') === 'pnc' ? 'pnc' : 'eim',
    slac_dwell_ms: Number(kv.get('slac_dwell_ms')),
    timeout_pct: Number(kv.get('timeout_pct')),
    current_cap_pct: Number(kv.get('current_cap_pct')),
    give_up: kv.get('give_up') === '1',
    driver_message: kv.get('driver_message') ?? '',
  };
  return { head, plan };
}

export function tablePlan(c: FailureContext, variant: Variant): { verdict: string; plan: Plan | null } {
  const { head, plan } = parseOutput(run(['table', '--variant', variant], ctxText(c)));
  return { verdict: head.get('VERDICT') ?? 'UNKNOWN', plan };
}

export function checkPlan(c: FailureContext, planBody: string): string {
  const { head } = parseOutput(run(['check'], `${ctxText(c)}---\n${planBody}`));
  return head.get('VERDICT') ?? 'UNKNOWN';
}

/** planBody is raw plan text (possibly malformed); the C parser judges it. */
export function decide(c: FailureContext, variant: Variant, ai: AiStatus, planBody: string | null): Decision {
  const input = planBody === null ? ctxText(c) : `${ctxText(c)}---\n${planBody}`;
  const { head, plan } = parseOutput(run(['decide', '--variant', variant, '--ai', ai], input));
  return {
    source: (head.get('SOURCE') ?? 'NONE') as Decision['source'],
    verdict: head.get('VERDICT') ?? 'UNKNOWN',
    aiVerdict: head.get('AI_VERDICT') ?? 'UNKNOWN',
    plan,
  };
}

let rowsCache: RowInfo[] | null = null;
export function rows(): RowInfo[] {
  if (rowsCache) return rowsCache;
  rowsCache = run(['rows'], '')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => {
      const [id, yn, change, ps, ...name] = l.split('|');
      return {
        id: Number(id),
        retry: yn === 'Y',
        change: change ?? '',
        protocolSpecific: ps === '1',
        name: name.join('|'),
      };
    });
  return rowsCache;
}
