// The one module that talks to the model.
//
// Fixture mode (default): reads a hand-written reference reply from
// tests/fixtures/ai/<caseId>.json. It tests the harness, never the model.
// Live mode: used when the caller asks for it AND ANTHROPIC_API_KEY is set.
//   REPLUG_MODEL     model id (default claude-opus-5-5; claude-haiku-5-5 is the low-latency option)
//   REPLUG_TIMEOUT_MS how long to wait for a reply at all (default 60000). The 3.0 s
//                    retry deadline is applied by the caller, not here, so plan
//                    quality and latency can be scored separately.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLAN_SCHEMA } from './plan-json.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..');
export const PROMPT_VERSION = 'retry-planner.v1';
export const DEFAULT_MODEL = 'claude-opus-5-5';
// Effort low: the plan is a small structured choice, and latency matters for the 3.0 s deadline.
const EFFORT = 'low';
// Thinking is always on for this model; this leaves room for it plus a ~300-token JSON reply.
const MAX_TOKENS = 4096;

export type AiMode = 'fixture' | 'live';

export interface PlannerInput {
  caseId: string;
  contextText: string; // key=value failure context, exactly what rp_tool parses
  trace: string[];
  history: string[];
  tablePlanText: string | null;
}

export interface PlannerReply {
  json: unknown; // raw parsed JSON (or null when the reply was not JSON)
  latencyMs: number;
  model: string;
  error: string | null; // refusal, timeout, network, not JSON
}

export function systemPrompt(): string {
  return readFileSync(join(HERE, 'prompts', `${PROMPT_VERSION}.md`), 'utf8');
}

export function userMessage(inp: PlannerInput): string {
  return [
    'FAILURE CONTEXT',
    inp.contextText.trimEnd(),
    '',
    'CHARGER TRACE',
    ...inp.trace,
    '',
    'CHARGER HISTORY',
    ...(inp.history.length ? inp.history : ['(none)']),
    '',
    'TABLE PLAN',
    inp.tablePlanText ? inp.tablePlanText.trimEnd() : '(the table does not retry)',
  ].join('\n');
}

export function resolveMode(requested: AiMode): AiMode {
  return requested === 'live' && process.env.ANTHROPIC_API_KEY ? 'live' : 'fixture';
}

export async function plan(inp: PlannerInput, requested: AiMode = 'fixture'): Promise<PlannerReply> {
  return resolveMode(requested) === 'live' ? planLive(inp) : planFixture(inp);
}

function planFixture(inp: PlannerInput): PlannerReply {
  const path = join(REPO, 'tests', 'fixtures', 'ai', `${inp.caseId}.json`);
  const f = JSON.parse(readFileSync(path, 'utf8')) as { plan: unknown; latencyMs: number };
  return { json: f.plan, latencyMs: f.latencyMs, model: 'fixture', error: null };
}

async function planLive(inp: PlannerInput): Promise<PlannerReply> {
  const model = process.env.REPLUG_MODEL ?? DEFAULT_MODEL;
  const timeout = Number(process.env.REPLUG_TIMEOUT_MS ?? 60000);
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ timeout, maxRetries: 0 });
  const t0 = performance.now();
  try {
    const msg = await client.beta.messages.create({
      model,
      max_tokens: MAX_TOKENS,
      // Server-side fallback retries a request the first model declines on a
      // second model. It does not retry overload or rate-limit errors, and
      // maxRetries is 0, so those come back as errors: evccd's deadline fires
      // and the table plan runs.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: systemPrompt(),
      messages: [{ role: 'user', content: userMessage(inp) }],
      output_config: {
        effort: EFFORT,
        format: { type: 'json_schema', schema: PLAN_SCHEMA as unknown as Record<string, unknown> },
      },
    });
    const latencyMs = Math.round(performance.now() - t0);
    if (msg.stop_reason === 'refusal') return { json: null, latencyMs, model: msg.model, error: 'refusal' };
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    try {
      return { json: JSON.parse(text), latencyMs, model: msg.model, error: null };
    } catch {
      return { json: null, latencyMs, model: msg.model, error: 'reply is not JSON' };
    }
  } catch (e) {
    return { json: null, latencyMs: Math.round(performance.now() - t0), model, error: (e as Error).message };
  }
}
