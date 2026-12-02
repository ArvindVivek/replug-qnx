// Everything entry-specific that is not picture: the timeline, the narration and every number on screen.
// Each number names the file it came from (evidence/ is in the repo root; paths below are from there).
// The QNX timing numbers are from the quiet-machine run of 2026-12-01. After a new run, change them here
// and nowhere else; the checks at the bottom stop the render if a number and its source disagree in shape.
import clipsJson from './generated/clips.json';
import type { ClipData } from './kit/Terminal';
import { withVoice, type SceneSpec } from './kit/timing';
import voiceTiming from './voice-timing.json';

export const clips = clipsJson as unknown as Record<'programs' | 'f01' | 'deadline' | 'safety' | 'probe' | 'policy', ClipData>;

export const product = {
  name: 'replug',
  title: 'Replug',
  tagline: 'An AI retry that must beat a QNX deadline.',
  target: '8.0 · QEMU guest',
  repo: 'github.com/ArvindVivek/replug-qnx',
  license: 'Apache-2.0',
  category: 'Automotive & Mobility',
  event: 'QNX Global Hackathon 2026',
};

/** Required on-screen text, word for word from docs/voiceover-script.md "What must be on screen". */
export const captions = {
  target: 'QNX 8.0 in a QEMU/KVM virtual machine, not device hardware',
  simulation: 'message-level charger simulation',
  replay: "plan replayed from a live run, 2026-11-30 · no model call here",
  result: 'live model run, 2026-11-29, one run',
  vm: 'virtual machine, no vehicle',
};

// Scene times and words are copied from docs/voiceover-script.md. To re-time a scene, change its
// start and end here (and the scenes after it); cues inside a scene follow the words automatically.
const baseScenes: SceneSpec[] = [
  {
    id: 'problem',
    label: 'The problem',
    start: 0,
    end: 20,
    narration:
      "A driver connects the cable at a working fast charger on a late weekday evening, and the session ends without any energy delivered, although the charger reports no fault. The California Energy Commission tested 1,754 fast-charging ports, and six percent of the attempts at working chargers ended in this way.",
  },
  {
    id: 'what',
    label: 'What Replug is',
    start: 20,
    end: 50,
    narration:
      "Charging software today answers such failures with a lookup table. The industry's version lists 74 failure types with one fixed retry each, and its authors leave choosing a retry case by case as future work. Replug attempts that missing step. It runs in the vehicle on QNX and asks an AI model what to try next, but treats the answer as a suggestion that must pass fixed checks before anything is carried out.",
  },
  {
    id: 'f01',
    label: 'Live on QNX: fault F01',
    start: 50,
    end: 92,
    narration:
      "The demonstration runs on QNX 8.0 in a virtual machine. The retry daemon, evccd, controls the charging attempt, and the planner, which consults the model, waits on it at a lower priority. The simulated charger rejects the newest protocol, and the table would retry with the same settings and fail again. Instead, evccd starts an eight-second timer and passes the failure to the planner. After about 3.6 seconds a plan returns, passes the safety checks written in C, and the retry succeeds. In this recording the planner replays the model's answer from a live run on this system, so no model is called.",
  },
  {
    id: 'deadline',
    label: 'Live on QNX: the deadline',
    start: 92,
    end: 112,
    narration:
      "The deadline is tested next. With the planner delayed by ten seconds, a QNX timer fires at eight seconds and evccd falls back to the table. When the late plan arrives, it is refused. Across ten runs, the timer was never more than about a millisecond from its target.",
  },
  {
    id: 'safety',
    label: 'Live on QNX: safety',
    start: 112,
    end: 128,
    narration:
      "The C checks also discard any unsafe plan, and a fault such as a welded contactor is never sent to the AI at all. In addition, a QNX security policy prevents the planner from opening the charge-port device.",
  },
  {
    id: 'result',
    label: 'The real result',
    start: 128,
    end: 151,
    narration:
      "Whether the model adds value was evaluated on ten faults, half of which the prompt had never been tuned on. The best fixed table repaired two of them. The table combined with Claude repaired all ten, and no control case was broken. This was a single run and should not be read as an average.",
  },
  {
    id: 'measured',
    label: 'Measured on QNX',
    start: 151,
    end: 172,
    narration:
      "On the QNX guest, all 18 test cases run end to end and reach the same decisions as on the development machine, and 472 unit checks pass on the target. The platform is a virtual machine, and no vehicle was involved. Replug is open source for anyone who wishes to examine it.",
  },
];

// With a recording (npm run voice), every scene's start and end follow its real voice: see video/README.md.
export const scenes: SceneSpec[] = withVoice(baseScenes, voiceTiming as never);

export const scene = (id: string): SceneSpec => {
  const s = scenes.find((x) => x.id === id);
  if (!s) throw new Error(`no scene "${id}"`);
  return s;
};

// ---- numbers -----------------------------------------------------------------------------------
export const numbers = {
  note: 'quiet-machine run of 2026-12-01 (one guest, idle PC); the kill check is the live run of 2026-11-29',
  cec: {
    ports: 1754,
    failedPct: 6.0,
    okPct: 94.0,
    source: 'CEC-600-2026-034 (published, not ours)',
    file: 'docs/research.md',
  },
  table: {
    rows: 74,
    source: 'evidence/host-rows.txt',
    quote: 'Future work could improve the proposed seamless retry mechanism by providing case-by-case guidance for detecting and handling specific failure types.',
    quoteSource: 'ChargeX Seamless Retry, industry report',
  },
  deadlineMs: { value: 8000, source: 'evidence/demo-slog2.txt, evidence/latency-live.json' },
  // Seconds after "job 1 ready" (t = 0), from the slog2 timestamps (1 ms resolution).
  f01: {
    planReturnedMs: 3551,
    retryStartMs: 5001,
    retryOkMs: 5002,
    source: 'evidence/demo-slog2.txt, media/qnx-f01-timeline.csv (timeline minus the 2 ms between the failure and the job)',
  },
  deadline: {
    runs: 10,
    firedMs: 8001,
    errorMs: 1,
    refused: 10,
    // The plan is held 10 000 ms after the planner's own 3 551 ms of work; evccd refuses it at 13 552 ms.
    lateRefusedMs: 13552,
    delayMs: 10000,
    source: 'evidence/deadline-slog2.txt, media/qnx-deadline-runs.csv, media/qnx-deadline-timeline.csv',
  },
  safety: {
    unsafeVerdict: 'REJECT_RANGE',
    hardStop: 'NO_RETRY_HARD_EXIT',
    denied: 'Operation not permitted',
    source: 'evidence/qnx-cases.txt, evidence/qnx-secpol.txt',
  },
  // media/killcheck-modes.csv, from evidence/killcheck-live.json (live model run 2026-11-29, one run)
  modes: [
    { key: 'none', label: 'No retry', fixed: 0 },
    { key: 'naive', label: 'Same settings again', fixed: 0 },
    { key: 'appendix', label: 'Table as written', fixed: 0 },
    { key: 'best', label: 'Best table', fixed: 2 },
    { key: 'ai', label: 'Table + Claude', fixed: 10 },
  ],
  faults: { total: 10, heldOut: 5, controls: 4, regressions: 0, source: 'evidence/killcheck-live.json, media/killcheck-modes.csv' },
  latency: {
    samples: 30,
    p50Ms: 2529,
    maxMs: 9761,
    over: 1,
    model: 'claude-opus-5-5',
    source: 'evidence/latency-live.json, media/latency-live-summary.csv',
  },
  qnx: {
    cases: 18,
    sameAsHost: 18,
    unitCore: 183,
    unitEvcc: 289,
    probePass: 8,
    casesSource: 'evidence/qnx-cases.txt',
    unitSource: 'evidence/qnx-unit-tests.txt',
    probeSource: 'evidence/probe-output.txt',
  },
};

// ---- the F01 timeline on the axis, in seconds after "job 1 ready" ----------------------------------
export const f01Events = [
  { at: 0, label: 'attempt 1 failed', tone: 'fail', row: 0 },
  { at: 0, label: 'job sent to planner', tone: 'accent', row: 1 },
  { at: numbers.f01.planReturnedMs / 1000, label: `plan returned ${numbers.f01.planReturnedMs.toLocaleString('en-US').replace(',', ' ')} ms`, tone: 'accent', row: 0 },
  { at: numbers.f01.planReturnedMs / 1000, label: 'checks passed', tone: 'pass', row: 1 },
  { at: numbers.f01.retryOkMs / 1000, label: 'retry succeeded', tone: 'pass', row: 2 },
] as const;

// ---- checks: a number must agree with the others that are derived from it --------------------------------
if (numbers.qnx.unitCore + numbers.qnx.unitEvcc !== 472) throw new Error('472 unit checks = 183 + 289');
if (numbers.modes.find((m) => m.key === 'ai')?.fixed !== numbers.faults.total) throw new Error('Table + Claude must repair all faults');
if (numbers.deadline.firedMs - numbers.deadline.errorMs !== numbers.deadlineMs.value) throw new Error('deadline error = fired - 8000');
