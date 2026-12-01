// Derives the chart data in media/ from the files in evidence/. Nothing is
// typed in by hand: rerun it after evidence/ changes.
//   node scripts/media-data.mjs
// Each output and the evidence file it comes from is listed in media/README.md.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const ev = (f) => readFileSync(join(REPO, 'evidence', f), 'utf8');
const out = join(REPO, 'media');
mkdirSync(out, { recursive: true });
const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const csv = (name, header, rows) => {
  writeFileSync(join(out, name), [header, ...rows].map((r) => r.map(q).join(',')).join('\n') + '\n');
  console.log(`${name}: ${rows.length} rows`);
};

// ---- live kill check (2026-11-29, on the Mac) --------------------------------
const kc = JSON.parse(ev('killcheck-live.json'));
const MODES = [
  ['none', 'No retry'],
  ['naive', 'Retry with the same settings'],
  ['appendix', 'ChargeX Appendix C table as written'],
  ['best', 'Best-effort table'],
  ['ai', 'Table plus AI (8000 ms deadline)'],
];
const faults = kc.reports.filter((r) => r.kind === 'fault');
csv(
  'killcheck-modes.csv',
  ['mode', 'label', 'faults_fixed', 'faults_total'],
  MODES.map(([m, label]) => [m, label, faults.filter((r) => r.outcomes[m]?.ok).length, faults.length]),
);
csv(
  'killcheck-cases.csv',
  ['case', 'kind', 'set', 'title', ...MODES.map(([m]) => `${m}_ok`), 'ai_source', 'ai_latency_ms', 'ai_model'],
  kc.reports.map((r) => [
    r.id,
    r.kind,
    r.set,
    r.title,
    ...MODES.map(([m]) => (r.outcomes[m] ? (r.outcomes[m].ok ? 1 : 0) : '')),
    r.outcomes.ai?.source ?? '',
    r.ai?.latencyMs ?? '',
    r.ai?.model ?? '',
  ]),
);

// ---- live latency run (2026-11-29, on the Mac) -------------------------------
const lat = JSON.parse(ev('latency-live.json'));
const latRows = [];
const latSum = [];
for (const [model, m] of Object.entries(lat.byModel)) {
  m.samples.forEach((s, i) => latRows.push([model, i + 1, s.caseId, s.latencyMs, s.error ?? '']));
  const s = m.summary;
  const over = m.samples.filter((x) => x.latencyMs > lat.decision.deadlineMs).length;
  latSum.push([model, s.n, s.errors, s.p50Ms, s.p95Ms, s.maxMs, over, model === lat.decision.model ? 1 : 0]);
}
csv('latency-live-samples.csv', ['model', 'sample', 'case', 'latency_ms', 'error'], latRows);
csv('latency-live-summary.csv', ['model', 'samples', 'errors', 'p50_ms', 'p95_ms', 'max_ms', `samples_over_${lat.decision.deadlineMs}_ms`, 'chosen'], latSum);

// ---- QNX runs ----------------------------------------------------------------
const headerOf = (text) => text.split('\n').slice(0, 8).filter((l) => /^(replug-qnx commit|date:|guest:|virtual machine:|host:|other QEMU)/.test(l));

// All 18 cases on the guest.
const cases = ev('qnx-cases.txt');
const caseRows = [];
for (const line of cases.split('\n')) {
  const m = line.match(/^([FCS]\d\d)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.*)$/);
  if (m) caseRows.push([m[1], m[2], m[3], m[4], m[5], m[6], m[7] === '-' ? '' : m[7], m[8] === '-' ? '' : m[8], m[9]]);
}
csv('qnx-cases.csv', ['case', 'kind', 'source', 'ok', 'attempts', 'same_as_host_twin', 'job_to_decision_ms', 'failure_to_retry_ms', 'title'], caseRows);

// The deadline demo runs.
const dl = ev('deadline-slog2.txt');
const dlRows = [];
for (const line of dl.split('\n')) {
  const m = line.match(/^run (\d+): 'job ready' to 'AI late, using table' (\d+) ms, error (-?\d+) ms; late post refused: (\w+); same lines as the host twin: (\w+)/);
  if (m) dlRows.push([m[1], 8000, m[2], m[3], m[4], m[5]]);
}
csv('qnx-deadline-runs.csv', ['run', 'deadline_ms', 'job_ready_to_ai_late_ms', 'error_ms', 'late_post_refused', 'same_as_host_twin'], dlRows);

// Timelines: every slog2 line of a run, with milliseconds since the plug-in.
const SLOG = /^\w+ \d+ (\d\d):(\d\d):(\d\d)\.(\d+)\s+(\S+)\.(\d+)\s+(\S+?)\*?\s+\d+\s\s?(.*)$/;
function timeline(text, name) {
  const rows = [];
  let t0 = null;
  for (const line of text.split('\n')) {
    const m = line.match(SLOG);
    if (!m) continue;
    const ms = ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4];
    if (t0 === null && m[5] === 'evccd' && /^attempt 1:/.test(m[8])) t0 = ms;
    rows.push([ms, m[5], m[8]]);
  }
  // Negative values are the startup lines before the plug-in. A run that crosses midnight wraps once.
  const since = (ms) => (t0 === null ? '' : ms - t0 < -43200000 ? ms - t0 + 86400000 : ms - t0);
  csv(name, ['ms_since_plug_in', 'process', 'log_line'], rows.map(([ms, p, t]) => [since(ms), p, t]));
}
const section = (text, from, to) => {
  const a = text.indexOf(from);
  const b = to ? text.indexOf(to, a + 1) : -1;
  return a < 0 ? '' : text.slice(a, b < 0 ? undefined : b);
};
timeline(section(ev('demo-slog2.txt'), '--- slog2info', '--- charger history'), 'qnx-f01-timeline.csv');
timeline(section(dl, '--- slog2info of run 1'), 'qnx-deadline-timeline.csv');

// The day-1 probe.
const probe = ev('probe-output.txt');
csv(
  'qnx-probe.csv',
  ['step', 'result', 'text'],
  probe
    .split('\n')
    .map((l) => l.match(/^(PASS|FAIL|WARN|INFO) step (\d+): (.*)$/))
    .filter(Boolean)
    .map((m) => [m[2], m[1], m[3]]),
);

// Where the QNX numbers were taken: copied from the evidence headers.
writeFileSync(
  join(out, 'qnx-run-setup.txt'),
  ['qnx-cases.txt', 'deadline-slog2.txt', 'demo-slog2.txt', 'probe-output.txt']
    .map((f) => `${f}\n${headerOf(ev(f)).map((l) => `  ${l}`).join('\n')}\n`)
    .join('\n'),
);
console.log('qnx-run-setup.txt');
