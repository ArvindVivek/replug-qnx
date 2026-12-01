// Demo replay driver (build-plan task 26): runs one corpus case through the Mac
// twin of evccd, build/evcc_demo, against the real simulator and the planner
// bridge (fixture mode) on ephemeral loopback ports.
//   node host/demo/replay.ts --case F01 [--delay-ms N] [--deadline-ms N] [--bridge-mode fixture|replay]
//        [--emit-config | --emit-history | --emit-history-file]
// --bridge-mode replay answers with the recorded latency of the live run, or
// the injected plan of a safety case (see planner-bridge.ts); it really waits.
// --emit-history prints the case's charger history lines, and
// --emit-history-file the file name evccd keeps them under (scripts/qnx-run.sh
// copies both to the QNX guest).
// --delay-ms holds the bridge's reply (to show the "AI late, using table" path);
// --deadline-ms is the deadline evccd arms (default 8000, 500..9000).
// --emit-config prints the evcc.conf text for the case and exits (the Windows
// runbook pipes it to the VM).

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo, Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startPlannerBridge } from '../bridge/planner-bridge.ts';
import { CASES, type Case } from '../score/corpus.ts';
import { PROTOS_HIGH_TO_LOW } from '../sim/charger.ts';
import { startSeccServer } from '../sim/secc-server.ts';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const EVCC_DEMO = join(REPO, 'build', 'evcc_demo');
// evcc.h: EVCC_DEADLINE_DEFAULT_MS, EVCC_DEADLINE_MIN_MS, EVCC_DEADLINE_MAX_MS.
// 8000 ms: the Day 0 latency rule's choice (evidence/latency-live.json).
export const DEADLINE_DEFAULT_MS = 8000;
export const DEADLINE_MIN_MS = 500;
export const DEADLINE_MAX_MS = 9000;
// A fixed date keeps history lines (and so demo output) the same on every run.
const DEMO_DATE = '2026-12-01';
// The demo is a few seconds of simulated time; a hung child must not hang the caller.
const RUN_TIMEOUT_MS = 30000;

export const CONFIG_KEYS = [
  'ev_protocols',
  'ev_pnc',
  'ev_request_a',
  'first.protocol',
  'first.tls',
  'first.auth',
  'first.slac_dwell_ms',
  'first.timeout_pct',
  'first.current_cap_pct',
  'max_attempts',
  'session_budget_ms',
  'deadline_ms',
  'variant',
] as const;

export function findCase(id: string): Case {
  const c = CASES.find((x) => x.id === id);
  if (!c) throw new Error(`unknown case ${id}; known: ${CASES.map((x) => x.id).join(' ')}`);
  return c;
}

/** The evcc.conf text (evcc.h "CONFIG") for a case. Same values score.ts buildContext uses. */
export function formatConfig(c: Case, deadlineMs = DEADLINE_DEFAULT_MS): string {
  if (!Number.isInteger(deadlineMs) || deadlineMs < DEADLINE_MIN_MS || deadlineMs > DEADLINE_MAX_MS) {
    throw new Error(`deadline_ms must be ${DEADLINE_MIN_MS}..${DEADLINE_MAX_MS}, got ${deadlineMs}`);
  }
  const b = (v: boolean) => (v ? '1' : '0');
  return (
    [
      `ev_protocols=${PROTOS_HIGH_TO_LOW.filter((p) => c.ev.protocols.includes(p)).join(',')}`,
      `ev_pnc=${b(c.ev.pnc)}`,
      `ev_request_a=${c.ev.requestA}`,
      `first.protocol=${c.first.protocol}`,
      `first.tls=${b(c.first.tls)}`,
      `first.auth=${c.first.auth}`,
      `first.slac_dwell_ms=${c.first.slac_dwell_ms}`,
      `first.timeout_pct=${c.first.timeout_pct}`,
      `first.current_cap_pct=${c.first.current_cap_pct}`,
      'max_attempts=3',
      'session_budget_ms=610000',
      `deadline_ms=${deadlineMs}`,
      'variant=best',
    ].join('\n') + '\n'
  );
}

/** Strict reader for the CONFIG text: every key exactly once, '#' comments and blank lines ignored. */
export function parseConfigText(text: string): Record<(typeof CONFIG_KEYS)[number], string> {
  const kv = new Map<string, string>();
  for (const line of text.split('\n')) {
    if (line === '' || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) throw new Error(`line has no '=': ${line}`);
    const k = line.slice(0, i);
    if (!(CONFIG_KEYS as readonly string[]).includes(k)) throw new Error(`unknown key ${k}`);
    if (kv.has(k)) throw new Error(`duplicate key ${k}`);
    kv.set(k, line.slice(i + 1));
  }
  for (const k of CONFIG_KEYS) if (!kv.has(k)) throw new Error(`missing key ${k}`);
  return Object.fromEntries(kv) as Record<(typeof CONFIG_KEYS)[number], string>;
}

export interface ReplayOptions {
  caseId: string;
  delayMs?: number;
  deadlineMs?: number;
  bridgeMode?: 'fixture' | 'replay';
  quiet?: boolean; // do not echo the demo's output and the bridge log to this process
}

export async function runReplay(opts: ReplayOptions): Promise<{ code: number; stdout: string; stderr: string }> {
  const c = findCase(opts.caseId);
  const config = formatConfig(c, opts.deadlineMs);
  if (!existsSync(EVCC_DEMO)) throw new Error('run "make build/evcc_demo" first');

  const dir = mkdtempSync(join(tmpdir(), 'replug-demo-'));
  const sockets = new Set<Socket>();
  const track = (s: Server) => s.on('connection', (sock: Socket) => (sockets.add(sock), sock.on('close', () => sockets.delete(sock))));
  const servers: Server[] = [];
  try {
    const configFile = join(dir, 'evcc.conf');
    const historyFile = join(dir, 'history');
    writeFileSync(configFile, config);
    writeFileSync(historyFile, c.history.length ? c.history.join('\n') + '\n' : '');

    const sim = await startSeccServer(c.charger, 0);
    servers.push(sim);
    track(sim);
    const bridge = await startPlannerBridge({
      port: 0,
      mode: opts.bridgeMode ?? 'fixture',
      caseId: c.id,
      delayMs: opts.delayMs,
      log: opts.quiet ? () => {} : undefined,
    });
    servers.push(bridge);
    track(bridge);
    const simPort = (sim.address() as AddressInfo).port;
    const bridgePort = (bridge.address() as AddressInfo).port;

    const child = spawn(
      EVCC_DEMO,
      ['--config', configFile, '--history', historyFile, '--sim-port', String(simPort), '--bridge-port', String(bridgePort), '--date', DEMO_DATE],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d: Buffer) => {
      stdout += d.toString('utf8');
      if (!opts.quiet) process.stdout.write(d);
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString('utf8');
      if (!opts.quiet) process.stderr.write(d);
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), RUN_TIMEOUT_MS);
    const code = await new Promise<number>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (cd, sig) => resolve(cd ?? (sig ? 128 : 1)));
    });
    clearTimeout(timer);
    return { code, stdout, stderr };
  } finally {
    for (const s of sockets) s.destroy();
    await Promise.all(servers.map((s) => new Promise((r) => s.close(r))));
    rmSync(dir, { recursive: true, force: true });
  }
}

// pathToFileURL, not a template string: the repo path contains spaces, which the URL encodes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k: string): string | undefined => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const die = (msg: string): never => {
    console.error(`replay: ${msg}`);
    process.exit(2);
  };
  const caseId = arg('--case');
  if (!caseId) die('--case <id> is required, e.g. --case F01');
  const num = (k: string): number | undefined => {
    const v = arg(k);
    if (v === undefined) return undefined;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0) die(`bad ${k} ${v}`);
    return n;
  };
  const delayMs = num('--delay-ms');
  const deadlineMs = num('--deadline-ms');
  const bridgeMode = arg('--bridge-mode') ?? 'fixture';
  if (bridgeMode !== 'fixture' && bridgeMode !== 'replay') die(`bad --bridge-mode ${bridgeMode}`);
  try {
    if (process.argv.includes('--emit-config')) {
      process.stdout.write(formatConfig(findCase(caseId!), deadlineMs));
    } else if (process.argv.includes('--emit-history')) {
      const h = findCase(caseId!).history;
      process.stdout.write(h.length ? h.join('\n') + '\n' : '');
    } else if (process.argv.includes('--emit-history-file')) {
      // evcc_history_file_name in target/evcc/evcc_text.c.
      console.log(findCase(caseId!).charger.evseId.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\./, '_'));
    } else {
      const { code } = await runReplay({ caseId: caseId!, delayMs, deadlineMs, bridgeMode: bridgeMode as 'fixture' | 'replay' });
      process.exitCode = code;
    }
  } catch (e) {
    die((e as Error).message);
  }
}
