# Evidence

Everything here is captured from real runs: the live API calls (Day 0) and
the QNX 8.0 VMware guest (Windows phase). Nothing in this folder is written
by hand. Raw captures go in `evidence/raw/`, which git ignores; only the
files below are committed.

Every QNX timing number comes from a VMware guest, not car hardware, and is
reported against our own bound (how far from the 3000 ms deadline), not as an
absolute claim.

## Files

| File | Made by | Runbook step | Build plan task |
| --- | --- | --- | --- |
| `latency-live.json` | `make latency-live` | 11 | 43 |
| `killcheck-live.json` | `make killcheck-live` | 11 | 38 |
| `probe-output.txt` | `/tmp/replug_probe` on the VM | 8 | 34 |
| `probe-slog2.txt` | `slog2info` after the probe | 8 | 34 |
| `qnx-rows.txt`, `host-rows.txt` | `rp_tool rows` on QNX and on the host | 9 | 34 |
| `demo-slog2.txt` | `slog2info` after the F01 run | 10 | 37 |
| `deadline-slog2.txt` | `slog2info` after `planner --delay-ms 10000` | 12 | 39 |
| `screenshots/` | VM console and simulator windows | 8 to 12 | 40 |

## Where each submission value comes from

Each `[FILL FROM evidence/<file>]` gap in `docs/submission-form.md` is
filled from one file:

| Submission value | File | Where in the file |
| --- | --- | --- |
| Table plus AI fixed N of 10 | `killcheck-live.json` | `reports`: fault cases with `outcomes.ai.ok` true (also the `faults fixed on first retry` line printed by the run) |
| Best-effort table fixed N of 10 | `killcheck-live.json` | `reports`: fault cases with `outcomes.best.ok` true |
| Control regressions | `killcheck-live.json` | `killCheck.regressions` (count and case ids) |
| Unsafe plans accepted | `killcheck-live.json` | `killCheck.safetyFailures` (count) |
| Kill check run live | `killcheck-live.json` | `killCheck.pass`, plus `mode`, `promptVersion`, `deadlineMs` |
| Median and p95 AI answer time | `latency-live.json` | `byModel.<chosen model>.p50Ms` and `.p95Ms`; the chosen model is `decision.model` |
| Probe step 4 (TimerTimeout against an unblock-handling server) | `probe-output.txt` | the step 4 PASS or FAIL line |
| Probe step 8 (killed planner released with EINTR) | `probe-output.txt` | the step 8 PASS or FAIL line |
| Deadline accuracy on QNX | `deadline-slog2.txt` | time between `job <e> ready` and `AI late, using table`, minus the deadline |

Also record the chosen model and deadline (`decision` in
`latency-live.json`) in the README "Chosen:" line.
