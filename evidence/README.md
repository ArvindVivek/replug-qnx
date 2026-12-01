# Evidence

Everything here is captured from real runs: the live API calls (Mac,
2026-11-29), the host gate on each machine, and the QNX 8.0 guest (Windows
PC, 2026-11-30). Nothing in this folder is written by hand, except this
README. Raw captures go in `evidence/raw/`, which git ignores; only the
files below are committed.

## How the QNX numbers were taken

- **Target:** a QNX 8.0 x86_64 image (`mkqnximage`, 2 virtual CPUs, 1 GB),
  run by QEMU 10.2.1 with KVM inside WSL2 on Windows 11. WSL2 is itself a
  Hyper-V guest, so the KVM is nested. This is not car hardware and not
  VMware. Each QNX file starts with a header that states this, the commit,
  the time, the host load average and how many other QEMU guests were up.
- **Quiet-machine run (2026-12-01).** The QNX files here were rewritten by
  `scripts/qnx-evidence.sh 10` with one guest, idle PC, QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2 (nested under Hyper-V), 2 virtual CPUs; no other QEMU guest, no build
  and nothing else heavy on the PC (every header says `other QEMU guests running
  on this machine: 0`, host load average about 1.5). The earlier numbers, from
  2026-11-30 with eight or nine other guests running, are replaced. The file
  `qnx-live.txt` and `qnx-live-plans.json` are the exception: the one live
  model pass was made on 2026-11-30 and is not repeated (no API call in the
  quiet run).
- **One live pass, the rest replayed.** `qnx-live.txt` is the only QNX file
  made with model calls: one pass of the 10 faults, one call each, no
  retries, the bridge in live mode. The bridge saved each plan and its
  latency in `qnx-live-plans.json`. Every other QNX file is a replay with
  no model call: for F01 to F10 the bridge sends that saved plan after the
  saved latency; for the control cases it sends the hand-written reference
  plan (`tests/fixtures/ai/<id>.json`) after the latency of
  `killcheck-live.json`. The live pass did not cover the control or safety
  cases, and it is a single run.
- **Timing source.** Times between log lines are read from `slog2info`
  timestamps, which have 1 ms resolution. Deadline accuracy is stated
  against our own bound (how far from 8000 ms), not as an absolute claim.
- **Security policy: enforced.** The guest image is built with
  `mkqnximage --secpol=secure --policy=build/qnx/replug-full.secpol`
  (`target/qnx/system.secpol` plus `target/qnx/replug.secpol`), and in every
  run `cp_hal`, `evccd` and `planner` are started with `on -T cphal_t`,
  `on -T evccd_t` and `on -T planner_t`. Each header names the policy id.
  `qnx-secpol.txt` shows what the policy denies.
- Every QNX file here was written by one pass from a clean tree; no header
  says `(with uncommitted changes)`.

## Files

| File | Made by | Runbook step | Build plan task |
| --- | --- | --- | --- |
| `latency-live.json` | `make latency-live` (Mac, live model calls) | 14 | 43 |
| `killcheck-live.json` | `make killcheck-live` (Mac, live model calls) | 14 | 38 |
| `host-gate-wsl.txt` | `scripts/host-gate.sh 5` in WSL2 Ubuntu 26.04 | 2 | Windows session |
| `host-gate-windows.txt` | `scripts/host-gate.sh 3` in Git Bash on plain Windows (no make, no C compiler) | 2 | Windows session |
| `crosshost-twin.txt` | `scripts/twin-crosshost.sh` (rehearsal before the guest existed; not a QNX result) | none | 37 (rehearsal) |
| `probe-output.txt` | `scripts/qnx-run.sh probe`: `replug_probe` on the guest | 6 | 34 |
| `probe-slog2.txt` | `slog2info -b replug_probe` on the guest after that run | 6 | 34 |
| `qnx-rows.txt`, `host-rows.txt` | `rp_tool rows` on the guest and in WSL | 7 | 34 |
| `qnx-core.txt` | `scripts/qnx-run.sh core`: `rp_tool` on the guest against the host, byte for byte | 7 | 34 (35 folded in) |
| `qnx-unit-tests.txt` | `scripts/qnx-run.sh unit`: the two C test programs on the guest | 7 | 33, 34 |
| `demo-slog2.txt` | `scripts/qnx-run.sh case F01`: startup lines, the whole F01 episode, comparison with the host twin | 8 | 36, 37 |
| `qnx-cases.txt` | `scripts/qnx-run.sh all`: the 18 corpus cases end to end on the guest | 9 | 37 |
| `deadline-slog2.txt` | `scripts/qnx-run.sh deadline 10`: `planner --delay-ms 10000`, ten runs | 10 | 39 |
| `qnx-killed-planner.txt` | `scripts/qnx-run.sh kill`: SIGKILL a waiting planner | 11 | 36 |
| `qnx-live.txt`, `qnx-live-plans.json` | `scripts/qnx-run.sh live`: the 10 faults once with live model calls; the plans the model returned | 12 | 38 |
| `qnx-secpol.txt` | `scripts/qnx-run.sh secpol`: the policy in force, what each type may connect to, five allow and deny checks | 12 | 33 |

All eleven QNX files are rewritten by one command, `scripts/qnx-evidence.sh 10`.
There are no screenshots: the guest has no display. The terminal recordings
in `video/clips/` take their place.

## QNX results (2026-12-01, quiet-machine run, run on the guest)

| What | Result | File |
| --- | --- | --- |
| Day-1 probe | 8 PASS, 0 FAIL, 0 WARN | `probe-output.txt` |
| Message round trip (probe step 2) | p50 1.2 us, p99 26.1 us over 1000 round trips | `probe-output.txt` |
| `TimerTimeout()` against a server that handles unblock (step 4) | client stayed blocked 2000.9 ms past a 3000 ms timeout, as the docs predict | `probe-output.txt` |
| Timer pulse deadline in the probe (step 5) | fired at 3000.3 ms for 3000 ms (error +0.3 ms); late plan got `ETIME` | `probe-output.txt` |
| Killed REPLY-blocked client (step 8) | reaped 10.7 ms after `MsgError(EINTR)` | `probe-output.txt` |
| C unit tests built with qcc, run on QNX | core 183/183, evcc 289/289 | `qnx-unit-tests.txt` |
| `rp_tool rows` on QNX against the host | same 74 lines, byte for byte | `qnx-core.txt`, `qnx-rows.txt`, `host-rows.txt` |
| `rp_tool table`, `check`, `decide` over the 18 cases | 144 commands, 1508 lines, same on QNX and host | `qnx-core.txt` |
| Cases run end to end on the guest | 18 of 18, each with the same evccd, history and RESULT lines as the host twin | `qnx-cases.txt` |
| Fault cases that end charging on the guest, model live | 10 of 10, `source=AI`; bridge latency 2129 to 3545 ms; 10 of 10 match the host twin fed the same plan | `qnx-live.txt` |
| Fault cases that end charging on the guest, replay | 10 of 10 (with the saved live plans) | `qnx-cases.txt` |
| F01: `job ready` to `decision` | 3551 ms (the replayed live latency is 3545 ms) | `demo-slog2.txt` |
| F01: first failure to the start of the retry | 5001 ms (the dwell is 5000 ms) | `demo-slog2.txt` |
| Deadline demo, 10 runs | `AI late, using table` at 8001 ms after `job ready` in all 10 runs: error 1 ms (the slog2 timestamps have 1 ms resolution); late post refused in 10 of 10 | `deadline-slog2.txt` |
| Killed planner | gone from `pidin`; evccd logs `planner unblocked: EINTR`; a new planner completes F01 | `qnx-killed-planner.txt` |
| Security policy enforced | all of the above ran under it. `planner_t` opens `/dev/evcc` but gets `Operation not permitted` on `/dev/cp0`; a process typed `evccd_t` or `planner_t` cannot attach `/dev/cp0`; a process typed `evccd_t` cannot open `/dev/evcc`; the root login cannot start a program as `slogger_t`; F01 under the three types matches the host twin | `qnx-secpol.txt` |

The timing figures move a little between runs; after a rerun, quote them
from the files, not from this table. The terminal clips in `video/clips/` are separate runs of the same
flows (also on the quiet machine, 2026-12-01), so a clip can show a timing that
differs by a few tenths of a millisecond from the figure quoted here (for example
the probe's step 5: +0.3 ms here, +0.8 ms in clip 06).

Not measured on QNX: the control and safety cases with a live model, and
CPU load or memory figures.

## Host gate on three machines

Counts are from real runs. The Mac column is the Mac phase's own record
(README, 2026-11-29); it was not rerun here.

| Stage | Mac (2026-11-29) | WSL2 Ubuntu 26.04, gcc 15.2, Node 24.23.0 | Plain Windows 11, Node 22.11.0 |
| --- | --- | --- | --- |
| C core | 183/183 | 183/183 | not run: no C compiler |
| C evcc | 289/289 | 289/289 | not run: no C compiler |
| Typecheck | clean | clean | clean |
| TS tests | 52/52 | 54/54 | 34 pass, 15 fail, 3 skipped of 52 |
| Fixture kill check | PASS | PASS | not run: needs `build/rp_tool` |

- **54 tests:** the QNX phase added two tests, for the bridge's replay mode
  and for its saved plans.
  The Mac and plain Windows columns are from before it existed, and
  `host-gate-wsl.txt` was captured again after it.
- **Plain Windows:** all 15 failures are the same error, `rp_tool not built`,
  and the 3 skips are the `evcc_demo` end-to-end tests. Both binaries are C
  programs and this PC has no native C compiler or make, by choice. The host
  gate for this PC is the WSL one.
- **Node:** the repo asks for Node 23.6 or newer. Windows has 22.11.0, which
  needs `--experimental-strip-types` (the Makefile and `host-gate.sh` add it).
  Ubuntu's own `nodejs` package (22.22.1) is built without TypeScript
  support and fails every TS test with `ERR_NO_TYPESCRIPT`, flag or not, so
  WSL uses a nodejs.org build in `/opt`.
- **Flakes:** none seen. Before the QNX phase the WSL gate passed 13 times
  in a row on an idle machine and 3 times with 48 busy loops on 24 cores.
  ASan and UBSan builds of both C test programs (gcc 15.2) passed 183/183
  and 289/289 with no reports.
- **`rp_tool rows`:** the Mac output was not saved, so "same bytes as the
  Mac" is not checked. QNX against WSL is checked (above).

## Where each submission value comes from

| Submission value | File | Where in the file |
| --- | --- | --- |
| Table plus AI fixed N of 10 | `killcheck-live.json` | `reports`: fault cases with `outcomes.ai.ok` true |
| Best-effort table fixed N of 10 | `killcheck-live.json` | `reports`: fault cases with `outcomes.best.ok` true |
| Table as written fixed N of 10 | `killcheck-live.json` | `reports`: fault cases with `outcomes.appendix.ok` true |
| Control regressions | `killcheck-live.json` | `killCheck.regressions` |
| Unsafe plans accepted | `killcheck-live.json` | `killCheck.safetyFailures` |
| Median, p95 and slowest AI answer time | `latency-live.json` | `byModel.<chosen model>.summary`; the chosen model is `decision.model` |
| Slowest reply in the kill check | `killcheck-live.json` | largest `reports[].ai.latencyMs` |
| Probe steps 4 and 8 | `probe-output.txt` | the step 4 and step 8 PASS lines |
| Deadline accuracy on QNX | `deadline-slog2.txt` | the `run N:` lines and the `min`, `max` line |
| Unit test counts on QNX | `qnx-unit-tests.txt` | the two `checks passed` lines |
| Cases end to end on QNX | `qnx-cases.txt` | the totals under the table |

`media/` holds the same values as CSV for charts (`media/README.md`).
