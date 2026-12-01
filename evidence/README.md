# Evidence

Everything here is captured from real runs: the live API calls (Day 0), the
host gate on each machine, and the QNX 8.0 VMware guest (Windows phase).
Nothing in this folder is written by hand, except this README. Raw captures go in `evidence/raw/`, which git ignores; only the
files below are committed.

Every QNX timing number comes from a VMware guest, not car hardware, and is
reported against our own bound (how far from the 8000 ms deadline), not as an
absolute claim.

## Files

| File | Made by | Runbook step | Build plan task |
| --- | --- | --- | --- |
| `latency-live.json` | `make latency-live` | 11 | 43 |
| `killcheck-live.json` | `make killcheck-live` | 11 | 38 |
| `host-gate-wsl.txt` | `scripts/host-gate.sh 5` in WSL2 Ubuntu 26.04 | 3 | Windows session, 2026-11-30 |
| `host-gate-windows.txt` | `scripts/host-gate.sh 3` in Git Bash on plain Windows (no make, no C compiler) | 3 | Windows session, 2026-11-30 |
| `crosshost-twin.txt` | `scripts/twin-crosshost.sh` in WSL, simulator and bridge on plain Windows | 10 (rehearsal, no guest) | 37 (rehearsal only) |
| `probe-output.txt` | `/tmp/replug_probe` on the VM | 8 | 34 |
| `probe-slog2.txt` | `slog2info` after the probe | 8 | 34 |
| `qnx-rows.txt`, `host-rows.txt` | `rp_tool rows` on QNX and on the host | 9 | 34 |
| `demo-slog2.txt` | `slog2info` after the F01 run | 10 | 37 |
| `deadline-slog2.txt` | `slog2info` after `planner --delay-ms 10000` | 12 | 39 |
| `screenshots/` | VM console and simulator windows | 8 to 12 | 40 |

## Host gate on three machines

Counts are from real runs. The Mac column is the Mac phase's own record
(README, 2026-11-29); it was not rerun here.

| Stage | Mac (2026-11-29) | WSL2 Ubuntu 26.04, gcc 15.2, Node 24.23.0 | Plain Windows 11, Node 22.11.0 |
| --- | --- | --- | --- |
| C core | 183/183 | 183/183 | not run: no C compiler |
| C evcc | 289/289 | 289/289 | not run: no C compiler |
| Typecheck | clean | clean | clean |
| TS tests | 52/52 | 52/52 | 34 pass, 15 fail, 3 skipped of 52 |
| Fixture kill check | PASS | PASS | not run: needs `build/rp_tool` |

- **Plain Windows:** all 15 failures are the same error, `rp_tool not built`,
  and the 3 skips are the `evcc_demo` end-to-end tests. Both binaries are C
  programs and this PC has no native C compiler or make, by choice. The host
  gate for this PC is the WSL one. The simulator, the planner bridge and
  `replay.ts --emit-config` need no C binary and do run on plain Windows
  (`crosshost-twin.txt`).
- **Node:** the repo asks for Node 23.6 or newer. Windows has 22.11.0, which
  needs `--experimental-strip-types` (the Makefile and `host-gate.sh` add it).
  Ubuntu's own `nodejs` package (22.22.1) is built without TypeScript
  support and fails every TS test with `ERR_NO_TYPESCRIPT`, flag or not, so
  WSL uses a nodejs.org build in `/opt`. With the nodejs.org 22.11.0 Linux
  build the gate is also 52/52.
- **Flakes:** none seen. In WSL the full gate passed 13 times in a row on an
  idle machine (the 5 in `host-gate-wsl.txt` plus 8 earlier runs, one of
  them on Node 22.11.0) and 3
  times with 48 busy loops on 24 cores. ASan and UBSan builds of both C
  test programs (gcc 15.2) pass 183/183 and 289/289 with no reports.
- **`rp_tool rows`:** 74 lines in WSL (`host-rows.txt`). The Mac output was
  not saved, so "same bytes as the Mac" is not checked; the 74-line count
  matches.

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
