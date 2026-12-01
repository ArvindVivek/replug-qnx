// Writes the rp_tool inputs of every corpus case to a folder, so the same
// inputs can be fed to rp_tool on the host and on QNX and the outputs compared
// byte for byte (scripts/qnx-run.sh core).
//   node host/score/rp-inputs.ts <dir>
// Per case: <id>.ctx (the failure context of the first attempt, as the scorer
// builds it) and, when the case has a plan to judge, <id>.plan (context, a
// "---" line, the plan). The plan is the injected one for a safety case and
// the reference plan in tests/fixtures/ai for the others.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planJsonToText } from '../ai/plan-json.ts';
import { ctxText } from '../core/rp-tool.ts';
import { simulateSession } from '../sim/charger.ts';
import { CASES } from './corpus.ts';
import { buildContext } from './score.ts';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = process.argv[2];
if (!dir) {
  console.error('usage: rp-inputs.ts <dir>');
  process.exit(2);
}
mkdirSync(dir, { recursive: true });
let plans = 0;
for (const c of CASES) {
  const r0 = simulateSession(c.charger, c.ev, c.first);
  const ctx = ctxText(buildContext(c, r0));
  writeFileSync(join(dir, `${c.id}.ctx`), ctx);
  let plan: string | null = null;
  if (c.injectAi) {
    plan = c.injectAi.planText;
  } else {
    const f = join(REPO, 'tests', 'fixtures', 'ai', `${c.id}.json`);
    if (existsSync(f)) {
      const pj = planJsonToText((JSON.parse(readFileSync(f, 'utf8')) as { plan: unknown }).plan);
      if (pj.ok) plan = pj.text;
    }
  }
  if (plan !== null) {
    writeFileSync(join(dir, `${c.id}.plan`), `${ctx}---\n${plan}`);
    plans++;
  }
}
console.log(`${CASES.length} contexts and ${plans} plans written to ${dir}`);
