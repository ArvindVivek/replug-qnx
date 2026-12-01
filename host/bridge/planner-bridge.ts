// Planner bridge: the host end of the QNX planner's job exchange.
//   node host/bridge/planner-bridge.ts --mode fixture|replay|live [--case F01] [--port 15119]
//        [--host 0.0.0.0] [--delay-ms N]
// The planner on QNX sends one PAYLOAD_JOB frame (job text, see job-text.ts);
// the bridge asks the model (or the fixture) for a plan and answers with one
// PAYLOAD_PLAN frame (plan text, unchanged for the C checks to judge) or one
// PAYLOAD_ERROR frame (one line). Shape is checked here (planJsonToText);
// every range and safety rule stays with the C checks on the QNX side.
//
// Fixture mode returns the fixture's plan immediately: the fixture's latencyMs
// is NOT simulated. Use --delay-ms to make a reply late (the deadline demo).
//
// Replay mode makes no model call either. It answers from what is on disk:
//   fault and control cases  the reference plan in tests/fixtures/ai/<case>.json,
//                            held for the latency the live run measured for that
//                            case (evidence/killcheck-live.json, reports[].ai.latencyMs).
//                            The live run saved each reply's latency, verdict and
//                            reason but not the plan text, so the plan is the
//                            reference plan, not the model's own words.
//   safety cases             the plan the scorer injects (corpus.ts injectAi):
//                            sent at once when its status is on_time, and
//                            REPLAY_LATE_MS after the job when it is late.
// The QNX runs in evidence/ use this mode.

import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { plan, type AiMode, type PlannerInput } from '../ai/client.ts';
import { planJsonToText } from '../ai/plan-json.ts';
import { encodeText, FrameDecoder, PAYLOAD_ERROR, PAYLOAD_JOB, PAYLOAD_PLAN } from '../sim/v2gtp.ts';
import { CASES } from '../score/corpus.ts';
import { parseJob } from './job-text.ts';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LIVE_RUN_FILE = join(REPO, 'evidence', 'killcheck-live.json');
// A late injected plan is held this long: more than the largest deadline evccd accepts (9000 ms).
export const REPLAY_LATE_MS = 10000;
// Plans a live bridge saved (--save-plans): the model's own plan text and latency
// per case. When a case is in this file, replay mode sends that plan, not the
// hand-written reference plan.
export const SAVED_PLANS_FILE = join(REPO, 'evidence', 'qnx-live-plans.json');
export interface SavedPlan { model: string; latencyMs: number; planText: string; when: string }
export function readSavedPlans(file: string): Record<string, SavedPlan> {
  try {
    return (JSON.parse(readFileSync(file, 'utf8')) as { plans: Record<string, SavedPlan> }).plans ?? {};
  } catch {
    return {};
  }
}

export type BridgeMode = AiMode | 'replay';

export interface ReplayReply {
  kind: 'reference' | 'injected' | 'recorded';
  holdMs: number; // how long the bridge waits before it answers
  model: string; // the model of the live reply whose latency is replayed, or 'injected'
  planText?: string; // injected and recorded plans are already plan text
}

/** What replay mode answers for a case, or an error line. Reads the live run's file. */
export function replayReply(caseId: string, liveRunFile: string = LIVE_RUN_FILE, savedPlansFile: string = SAVED_PLANS_FILE): ReplayReply | string {
  const c = CASES.find((x) => x.id === caseId);
  if (!c) return `unknown case ${caseId}`;
  if (c.injectAi) {
    return { kind: 'injected', holdMs: c.injectAi.status === 'late' ? REPLAY_LATE_MS : 0, model: 'injected', planText: c.injectAi.planText };
  }
  const saved = readSavedPlans(savedPlansFile)[caseId];
  if (saved) return { kind: 'recorded', holdMs: saved.latencyMs, model: saved.model, planText: saved.planText };
  let reports: { id: string; ai?: { latencyMs: number; model: string; error: string | null } }[];
  try {
    reports = (JSON.parse(readFileSync(liveRunFile, 'utf8')) as { reports: typeof reports }).reports;
  } catch (e) {
    return `cannot read the live run: ${(e as Error).message}`;
  }
  const ai = reports.find((r) => r.id === caseId)?.ai;
  if (!ai || ai.error !== null) return `no live reply recorded for case ${caseId}`;
  return { kind: 'reference', holdMs: ai.latencyMs, model: ai.model };
}

export interface BridgeOptions {
  port: number;
  host?: string;
  mode: BridgeMode;
  liveRunFile?: string; // replay mode: the saved live run (default evidence/killcheck-live.json)
  savedPlansFile?: string; // replay mode: plans saved by a live bridge (default evidence/qnx-live-plans.json)
  savePlansFile?: string; // live or fixture mode: write each plan sent, keyed by --case, to this file
  caseId?: string; // fixture file to answer with; live jobs are not tied to a case
  delayMs?: number; // wait this long before every reply
  log?: (line: string) => void; // default: stderr
}

const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim();

export function startPlannerBridge(opts: BridgeOptions): Promise<Server> {
  // plan() would quietly use the fixture without a key; a live bridge must not.
  if (opts.mode === 'live' && !process.env.ANTHROPIC_API_KEY) {
    return Promise.reject(new Error('live mode needs ANTHROPIC_API_KEY'));
  }
  const log = opts.log ?? ((l: string) => process.stderr.write(`${l}\n`));
  const delayMs = opts.delayMs ?? 0;

  const handle = async (payloadType: number, payload: Buffer): Promise<Buffer> => {
    const reply = (type: number, text: string) => encodeText(type, text);
    const fail = (label: string, model: string, latencyMs: number, reason: string): Buffer => {
      log(`bridge: job ${label} ${model} ${latencyMs} ms error: ${reason}`);
      return reply(PAYLOAD_ERROR, reason);
    };
    if (payloadType !== PAYLOAD_JOB) {
      return fail('-', 'none', 0, oneLine(`unsupported payload type 0x${payloadType.toString(16)}`));
    }
    let job;
    try {
      job = parseJob(payload.toString('utf8'));
    } catch (e) {
      return fail('-', 'none', 0, oneLine(`bad job: ${(e as Error).message}`));
    }
    const label = String(job.epoch);
    const inp: PlannerInput = {
      caseId: opts.caseId ?? 'live',
      contextText: job.contextText,
      trace: job.trace,
      history: job.history,
      tablePlanText: job.tableText,
    };
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let replay: ReplayReply | null = null;
    if (opts.mode === 'replay') {
      const rr = replayReply(inp.caseId, opts.liveRunFile, opts.savedPlansFile);
      if (typeof rr === 'string') return fail(label, 'none', 0, oneLine(rr));
      replay = rr;
      if (replay.holdMs + delayMs > 0) await sleep(replay.holdMs + delayMs);
      if (replay.planText !== undefined) {
        log(`bridge: job ${label} replay ${replay.kind === 'recorded' ? `recorded ${replay.model}` : 'injected'} ${replay.holdMs} ms ok`);
        return reply(PAYLOAD_PLAN, replay.planText);
      }
    }
    let rep;
    try {
      rep = await plan(inp, replay ? 'fixture' : (opts.mode as AiMode));
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      return fail(label, 'none', 0, err.code === 'ENOENT' ? `no fixture for case ${inp.caseId}` : oneLine(`planner failed: ${err.message}`));
    }
    if (replay) rep = { ...rep, model: `replay ${replay.model}`, latencyMs: replay.holdMs };
    else if (delayMs > 0) await sleep(delayMs);
    if (rep.error !== null) return fail(label, rep.model, rep.latencyMs, oneLine(rep.error));
    const pj = planJsonToText(rep.json);
    if (!pj.ok) return fail(label, rep.model, rep.latencyMs, oneLine(`bad plan: ${pj.error}`));
    log(`bridge: job ${label} ${rep.model} ${rep.latencyMs} ms ok`);
    if (opts.savePlansFile && !replay && opts.caseId) {
      const plans = readSavedPlans(opts.savePlansFile);
      // Keep the first plan of a case: later jobs in the same episode are other failures.
      if (!plans[opts.caseId] || job.epoch === 1) {
        plans[opts.caseId] = { model: rep.model, latencyMs: rep.latencyMs, planText: pj.text, when: new Date().toISOString() };
        writeFileSync(opts.savePlansFile, `${JSON.stringify({ note: 'Plans the model returned to the planner bridge in live mode, as sent to the QNX planner. Written by planner-bridge.ts --save-plans.', mode: opts.mode, plans }, null, 2)}\n`);
      }
    }
    return reply(PAYLOAD_PLAN, pj.text);
  };

  const server = createServer((sock: Socket) => {
    const dec = new FrameDecoder();
    // Frames on one connection are answered in order, one at a time.
    let chain: Promise<void> = Promise.resolve();
    sock.on('data', (chunk: Buffer) => {
      let frames;
      try {
        frames = dec.push(chunk);
      } catch (e) {
        sock.end(encodeText(PAYLOAD_ERROR, oneLine((e as Error).message)));
        return;
      }
      for (const f of frames) {
        chain = chain.then(async () => {
          const out = await handle(f.payloadType, f.payload);
          if (!sock.destroyed) sock.write(out);
        });
      }
    });
    sock.on('error', () => sock.destroy());
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, opts.host ?? '127.0.0.1', () => resolve(server));
  });
}

// pathToFileURL, not a template string: the repo path contains spaces, which the URL encodes.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (k: string): string | undefined => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const die = (msg: string): never => {
    console.error(`planner-bridge: ${msg}`);
    process.exit(2);
  };
  const mode = arg('--mode');
  if (mode !== 'fixture' && mode !== 'replay' && mode !== 'live') die('--mode fixture|replay|live is required');
  const caseId = arg('--case');
  if (mode !== 'live' && !caseId) die(`${mode} mode needs --case <id> (the case to answer for), e.g. --case F01`);
  if (mode === 'live' && !process.env.ANTHROPIC_API_KEY) die('live mode needs ANTHROPIC_API_KEY in the environment; not falling back to fixtures');
  // EVCC_BRIDGE_PORT in evcc.h.
  const port = Number(arg('--port') ?? '15119');
  const host = arg('--host') ?? '127.0.0.1';
  const delayMs = Number(arg('--delay-ms') ?? '0');
  if (!Number.isInteger(port) || port < 0 || port > 65535) die(`bad --port ${arg('--port')}`);
  if (!Number.isFinite(delayMs) || delayMs < 0) die(`bad --delay-ms ${arg('--delay-ms')}`);
  await startPlannerBridge({ port, host, mode: mode as BridgeMode, caseId, delayMs, savePlansFile: arg('--save-plans') });
  console.log(`planner bridge (${mode}${caseId ? `, case ${caseId}` : ''}${delayMs ? `, delay ${delayMs} ms` : ''}) listening on ${host}:${port}`);
}
