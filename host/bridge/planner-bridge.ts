// Planner bridge: the host end of the QNX planner's job exchange.
//   node host/bridge/planner-bridge.ts --mode fixture|live [--case F01] [--port 15119]
//        [--host 0.0.0.0] [--delay-ms N]
// The planner on QNX sends one PAYLOAD_JOB frame (job text, see job-text.ts);
// the bridge asks the model (or the fixture) for a plan and answers with one
// PAYLOAD_PLAN frame (plan text, unchanged for the C checks to judge) or one
// PAYLOAD_ERROR frame (one line). Shape is checked here (planJsonToText);
// every range and safety rule stays with the C checks on the QNX side.
//
// Fixture mode returns the fixture's plan immediately: the fixture's latencyMs
// is NOT simulated. Use --delay-ms to make a reply late (the deadline demo).

import { createServer, type Server, type Socket } from 'node:net';
import { pathToFileURL } from 'node:url';
import { plan, type AiMode, type PlannerInput } from '../ai/client.ts';
import { planJsonToText } from '../ai/plan-json.ts';
import { encodeText, FrameDecoder, PAYLOAD_ERROR, PAYLOAD_JOB, PAYLOAD_PLAN } from '../sim/v2gtp.ts';
import { parseJob } from './job-text.ts';

export interface BridgeOptions {
  port: number;
  host?: string;
  mode: AiMode;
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
    let rep;
    try {
      rep = await plan(inp, opts.mode);
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      return fail(label, 'none', 0, err.code === 'ENOENT' ? `no fixture for case ${inp.caseId}` : oneLine(`planner failed: ${err.message}`));
    }
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    if (rep.error !== null) return fail(label, rep.model, rep.latencyMs, oneLine(rep.error));
    const pj = planJsonToText(rep.json);
    if (!pj.ok) return fail(label, rep.model, rep.latencyMs, oneLine(`bad plan: ${pj.error}`));
    log(`bridge: job ${label} ${rep.model} ${rep.latencyMs} ms ok`);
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
  if (mode !== 'fixture' && mode !== 'live') die('--mode fixture|live is required');
  const caseId = arg('--case');
  if (mode === 'fixture' && !caseId) die('fixture mode needs --case <id> (the fixture to answer with), e.g. --case F01');
  if (mode === 'live' && !process.env.ANTHROPIC_API_KEY) die('live mode needs ANTHROPIC_API_KEY in the environment; not falling back to fixtures');
  // EVCC_BRIDGE_PORT in evcc.h.
  const port = Number(arg('--port') ?? '15119');
  const host = arg('--host') ?? '127.0.0.1';
  const delayMs = Number(arg('--delay-ms') ?? '0');
  if (!Number.isInteger(port) || port < 0 || port > 65535) die(`bad --port ${arg('--port')}`);
  if (!Number.isFinite(delayMs) || delayMs < 0) die(`bad --delay-ms ${arg('--delay-ms')}`);
  await startPlannerBridge({ port, host, mode: mode as AiMode, caseId, delayMs });
  console.log(`planner bridge (${mode}${caseId ? `, case ${caseId}` : ''}${delayMs ? `, delay ${delayMs} ms` : ''}) listening on ${host}:${port}`);
}
