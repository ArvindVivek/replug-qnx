// Everything entry-specific that is not picture: the timeline, the narration and every number on screen.
// Each number names the file it came from (evidence/ is in the repo root; paths below are from there).
// The film is "Eight seconds" (qnx-hackathon docs/15-demo-take-films.md, section 5): eleven paragraphs, six of
// them on the recorded take (footage/take.mp4, fitted by footage/EDL.json). Numbers shown over the take come
// from the take's own marks (footage/take.events.json); the evidence numbers below appear only in graphic scenes.
import { withVoice, type SceneSpec } from './kit/timing';
import voiceTiming from './voice-timing.json';
import { DEMO } from './kit/demo';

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

/** Required on-screen text (doc 15, section 5): disclosure chips and labels. */
export const captions = {
  target: 'QNX 8.0 in a QEMU/KVM virtual machine, not device hardware',
  simulation: 'message-level charger simulation',
  live: 'live model call',
  replay: 'recorded answer, replayed',
  injected: 'unsafe plan injected for the test',
  oneRun: 'one run',
  vehicle: 'no vehicle',
  tableAlone: 'table alone: no charge',
};

/** Scenes that show the take (they have an entry in footage/EDL.json); the others are graphic scenes. */
export const takeScenes = ['setup', 'retry', 'deadline', 'fallback', 'safety', 'policy'];

// Scene times and words are copied from docs/voiceover-script.md. The times are the planned map (doc 15,
// section 5.1); a recorded voice replaces them (npm run voice). Cues inside a scene follow the words.
const baseScenes: SceneSpec[] = [
  {
    id: 'problem',
    label: 'The problem',
    start: 0,
    end: 12,
    narration:
      'A driver plugs in at a working fast charger, and no energy flows, although the charger reports no fault. A California study found that six in a hundred attempts at working chargers end this way.',
  },
  {
    id: 'setup',
    label: 'Live on QNX',
    start: 12,
    end: 28,
    narration:
      'Replug runs on QNX 8.0 in a virtual machine, with the charger simulated on the host. The retry daemon, evccd, starts with an eight-second deadline. The process list shows its session thread at priority forty and the planner, which consults the AI model, at priority ten.',
  },
  {
    id: 'retry',
    label: 'Live on QNX: a retry',
    start: 28,
    end: 47,
    narration:
      'When the cable is connected, the first attempt fails on a protocol error, and evccd passes the job to the planner. This model call is live. After 2.2 seconds a plan returns, passes the checks written in C, and the second attempt charges at 200 amperes.',
  },
  {
    id: 'design',
    label: 'The design',
    start: 47,
    end: 61,
    narration:
      'The model never acts on its own. The planner sends each job through a bridge on a host that every answer must pass, fixed checks in C, and a QNX timer limits the wait to eight seconds.',
  },
  {
    id: 'deadline',
    label: 'Live on QNX: the deadline',
    start: 61,
    end: 85,
    narration:
      'The deadline is tested next. The planner is restarted with a twelve-second delay, and the same fault is triggered. This time the answer is a recorded one, and the planner holds it. Eight seconds after the job was sent, the QNX timer fires, one millisecond late, and evccd falls back to the table.',
  },
  {
    id: 'fallback',
    label: 'Live on QNX: the fallback',
    start: 85,
    end: 99,
    narration:
      'The table only repeats the same settings, so this session ends without any charge. The planner still waits at priority ten, below evccd, and cannot delay it. When the late plan finally arrives, evccd refuses it.',
  },
  {
    id: 'safety',
    label: 'Live on QNX: safety',
    start: 99,
    end: 117,
    narration:
      'Two safety cases follow. In the first, an unsafe plan is injected for the test, and the checks in C discard it as out of range. In the second, the charger reports a welded contactor, and evccd stops at once, without a retry and without asking the model.',
  },
  {
    id: 'policy',
    label: 'Live on QNX: the policy',
    start: 117,
    end: 131,
    narration:
      "Finally, a QNX security policy confines the planner. A program running under the planner's security type may open the interface of evccd, but the system refuses to let it open the charge-port device.",
  },
  {
    id: 'result',
    label: 'The result',
    start: 131,
    end: 148,
    narration:
      'In one live evaluation on ten faults, half held out from tuning, the best fixed table repaired two, and the table with the model repaired all ten without breaking a control case. A typical answer took 2.5 seconds, and one in thirty exceeded the deadline.',
  },
  {
    id: 'measured',
    label: 'Measured on QNX',
    start: 148,
    end: 161,
    narration:
      'Across ten deadline runs, the timer fired one millisecond after its target every time, and all eighteen test cases on QNX reached the same decisions as on the host. No vehicle was involved.',
  },
  {
    id: 'end',
    label: 'Open source',
    start: 161,
    end: 173,
    narration: "Replug's code, take and logs are public under an Apache 2.0 license, so every number in this demo can be checked against a recorded run.",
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

// ---- numbers read from the take ---------------------------------------------------------------
// The axis and the callouts over the take use the log timestamps on screen (the `value` of a mark in
// footage/take.events.json), never the take's own clock: the guest's log has 1 ms resolution.
const clock = (id: string): number => {
  const m = DEMO.events?.events.find((e) => e.kind === 'mark' && e.id === id);
  const v = m && m.kind === 'mark' ? m.value : undefined;
  if (!v) throw new Error(`take mark "${id}" has no value (footage/take.events.json)`);
  const [h, mi, sec] = v.split(':').map(Number);
  return h * 3600 + mi * 60 + sec;
};
const r3 = (n: number) => Math.round(n * 1000) / 1000;
// "plan 1 refused: late" is on screen at 02:05:21.223 (mark refused, take 67.17 s); its mark carries no value
// because the line is read here, once: 14.131 s after "job 1 sent" at 02:05:07.092.
const REFUSED_CLOCK = 2 * 3600 + 5 * 60 + 21.223;
export const takeFacts = {
  /** job 1 sent to the planner until the plan passed the checks, live model call (seconds). */
  run1: r3(clock('plan1') - clock('job1')),
  /** job 1 sent until "AI late, using table": when the QNX timer fired (seconds). */
  run2: r3(clock('deadline') - clock('job2')),
  /** job 1 sent until evccd refused the late plan (seconds). */
  refusedAt: r3(REFUSED_CLOCK - clock('job2')),
};

// ---- checks: a number must agree with the others that are derived from it --------------------------------
if (numbers.qnx.unitCore + numbers.qnx.unitEvcc !== 472) throw new Error('472 unit checks = 183 + 289');
if (numbers.modes.find((m) => m.key === 'ai')?.fixed !== numbers.faults.total) throw new Error('Table + Claude must repair all faults');
if (Math.round(takeFacts.run2 * 1000) !== numbers.deadline.firedMs) throw new Error('the take must show the measured 8001 ms');
if (numbers.deadline.firedMs - numbers.deadline.errorMs !== numbers.deadlineMs.value) throw new Error('deadline error = fired - 8000');
