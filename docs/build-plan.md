# Build plan

Deadline: 2026-12-15, 2:00 pm ET.

Each task is tagged **[MAC]** (can be done on the Mac with no QNX tools) or
**[WIN]** (needs the Windows PC with QNX SDP 8.0 and the VMware guest). The
goal is to finish everything possible on the Mac, so the Windows phase is
only build, run, and capture evidence. On the Windows PC the SDP and the
builds live in WSL (`docs/windows-runbook.md`, "Where things run").

Status: `done` means the acceptance check has been run and passed.
`open` means not started or not yet verified.

## Where we are (updated 2026-11-30, Windows session, first pass)

**Resume here.** The QNX SDP and VMware are not installed yet. Everything
that needs neither is done; all 12 open tasks below are still open, and each
one waits on the SDP or on the guest.

Done on the Windows PC on 2026-11-30 (all run, not inferred, unless marked):

- **Host gate in WSL2** (Ubuntu 26.04, gcc 15.2, Node 24.23.0 from
  nodejs.org): C core 183/183, C evcc 289/289, TypeScript 52/52, typecheck
  clean, fixture kill check PASS. Same counts as the Mac gate. 13 runs in a
  row on an idle machine and 3 under heavy CPU load, no flakes. ASan and
  UBSan builds pass 183/183 and 289/289. Capture:
  `evidence/host-gate-wsl.txt`.
- **Plain Windows** (Node 22.11.0, no C compiler, no make): typecheck clean;
  TypeScript 34 pass, 15 fail, 3 skipped of 52. All 15 failures say
  `rp_tool not built` and the 3 skips need `evcc_demo`; both are C programs.
  No toolchain was installed to change that. Capture:
  `evidence/host-gate-windows.txt`.
- **Fixes this needed:** the Makefile adds `--experimental-strip-types` for
  Node older than 23.6; `.gitattributes` forces LF (the Makefile and the
  scripts were checked out with CRLF on Windows); Ubuntu's `nodejs` package
  cannot run TypeScript at all, so WSL uses `/opt/node-v24.23.0-linux-x64`
  (put its `bin` first on `PATH`).
- **Host half of task 34:** `evidence/host-rows.txt` (74 lines, from WSL).
- **Rehearsal of task 37 without a guest:** the simulator and the planner
  bridge ran on plain Windows and the Linux twin in WSL ran F01 against
  them over TCP; the log matched the loopback replay line for line
  (`scripts/twin-crosshost.sh`, `evidence/crosshost-twin.txt`). This is not
  a QNX result.
- **Runbook** rewritten for how this PC is set up: SDP, builds and ssh in
  WSL; simulator and bridge on plain Windows. A `secpolcompile` step was
  added (task 33 asks for it and the runbook had none).
- Not rerun, on purpose: the latency run and the live kill check (done on
  the Mac, no API calls here), and the Josev cross-check (task 29).

What each open task waits on:

| Task | Waits on | Ready for it |
| --- | --- | --- |
| 30 SDP install | Arvind: myQNX license and sign-in (SDP) | Runbook steps 1 and 2 |
| 31 VMware image | SDP (`mkqnximage`); shared base image | Runbook step 4 |
| 32 Boot and ssh | VMware install (Arvind downloads it) and task 31 | Runbook step 5 |
| 33 `make qnx`, `secpolcompile` | SDP only, no guest | Runbook step 6. First thing to do when `qcc` works |
| 34 Probe and `rp_tool` on QNX | Guest | Host rows captured; runbook steps 7 to 9 |
| 36 Start the three programs | Guest | Runbook step 10 |
| 37 F01 end to end | Guest | Host side rehearsed with the twin; runbook step 10 |
| 39 Deadline demo | Guest | Runbook step 12 |
| 40 Capture evidence | Guest | Three host files of the list already exist |
| 41 Video takes | Guest | `docs/video-script.md` |
| 44 Edit the video | Task 41 | |
| 42 Submit | Tasks 40 and 44, and Arvind's go-ahead | `docs/submission-form.md` |

Next step for a fresh session: check `qcc -V` in WSL after
`source ~/qnx800/qnxsdp-env.sh`. If it works, do task 33 (`make qnx`); it
needs no guest. In WSL, first `export
PATH=/opt/node-v24.23.0-linux-x64/bin:$PATH` and work in a Linux clone
(the first pass used `/srv/qnx/replug-qnx`, a throwaway clone made as root
because no Linux user existed yet).

## Mac phase

| # | Tag | Task | Acceptance check | Status |
| --- | --- | --- | --- | --- |
| 1 | [MAC] | Repo scaffold: Apache-2.0 LICENSE, `.gitignore`, standard layout | `git -C <repo> ls-files` shows LICENSE and `.gitignore`; no SDK files tracked | done |
| 2 | [MAC] | Portable C core: Appendix C table (74 rows, 49 retry / 25 no retry), retry gate, safety checks, decision, text format | `make c-test` prints `183/183 checks passed` | done |
| 3 | [MAC] | Core is clean under sanitizers | ASan and UBSan build of `test_core` passes 183/183 with no reports | done |
| 4 | [MAC] | `rp_tool` command-line front end (`rows`, `table`, `check`, `decide`) | `build/rp_tool rows` prints 74 lines | done |
| 5 | [MAC] | Makefile with `test`, `killcheck`, `killcheck-live`, `qnx`, `clean` | `make test` runs all four stages; `make qnx` on the Mac exits with "qcc not found" | done |
| 6 | [MAC] | TS host wrapper around `rp_tool` (`host/core/rp-tool.ts`) | `make ts-test` covers table, check, and decide through the wrapper | done |
| 7 | [MAC] | Fault-scriptable charger model (`host/sim/charger.ts`) | Unit tests reproduce each corpus fault with its expected row | done |
| 8 | [MAC] | V2GTP framing (version 0x01, inverse 0xFE, payload type 0xA001, JSON body) and TCP SECC server | Loopback test: client sends a session request, gets a framed reply | done |
| 9 | [MAC] | AI client: fixture mode default, live mode with structured output and server-side fallbacks | Fixture test passes with no key set; `tsc --noEmit` passes on the live path | done |
| 10 | [MAC] | Versioned prompt `host/ai/prompts/retry-planner.v1.md` and strict JSON-to-plan conversion | Tests reject extra fields, missing fields, and wrong types | done |
| 11 | [MAC] | 10-fault corpus (dev F01 to F05, held out F06 to F10), 4 controls, 4 safety cases | `make killcheck` lists 18 cases | done |
| 12 | [MAC] | Scorer with modes none, naive, appendix, best, ai, and the kill check rule | `make killcheck` prints per-mode success counts and a kill check line (fixture mode) | done |
| 13 | [MAC] | Day-1 QNX probe source (`probes/replug_probe.c`) | Source reviewed against `docs/day1-probes.md`; builds only under `make qnx` | done |
| 14 | [MAC] | Research doc with sourced figures | Every number in `docs/research.md` has a link | done |
| 15 | [MAC] | Design doc: architecture, trace format, schema, deadline, checks, QNX API table, failure modes | Every QNX API used in `probes/` and `target/qnx/` appears in the table with a URL | done |
| 16 | [MAC] | Build plan, Windows runbook, day-1 probe guide | This file, `docs/windows-runbook.md`, `docs/day1-probes.md` exist | done |
| 17 | [MAC] | Video script under 3 minutes with shot list, submission form draft | `docs/video-script.md` totals under 3:00; `docs/submission-form.md` has only `[FILL FROM evidence/<file>]` gaps (plus the repo and video URLs) | done |
| 18 | [MAC] | README draft | README explains the problem, the claim, how to run `make test`, and the Windows step | done |
| 19 | [MAC] | Full Mac gate | `make test` passes; real counts recorded in the README | done |
| 20 | [MAC] | `target/qnx/evccd.c` resource manager (`/dev/evcc`, `GET_JOB` deferred reply, `SET_PLAN` with epoch, deadline pulse, `io_unblock` handler). All decisions live in the portable `target/evcc/` state machine; `evccd.c` is the QNX shell around it | `make c-test` runs the state machine tests (`test_evcc`, 289/289); `evccd.c` syntax-checks clean against stub headers on the Mac. The real compile is task 33 | done (source written to the QNX 8.0 docs; not yet built with qcc) |
| 21 | [MAC] | `target/qnx/planner.c` relay (blocks on `GET_JOB`, forwards the job to the host bridge over TCP, posts `SET_PLAN`; `--delay-ms` for the deadline demo) | Stub syntax check clean; the TCP framing it uses is tested in `test_evcc`, and the bridge end in `tests/ts/bridge.test.ts` | done (not yet built with qcc) |
| 22 | [MAC] | `target/qnx/cp_hal.c` (`/dev/cp0`, `CP_SESSION` devctl) talking to the simulator over V2GTP 0xA002 text | Stub syntax check clean; the text format is tested on both sides (`test_evcc`, `tests/ts/simtext.test.ts`) | done (not yet built with qcc) |
| 23 | [MAC] | `target/qnx/replug.secpol` with `evccd_t`, `planner_t` and `cphal_t` | cp-hal runs as its own `cphal_t`; there is no `planner_t` to `cphal_t` rule, so the planner cannot open `/dev/cp0`. The syntax is checked by `secpolcompile` on Windows | done (secpolcompile not yet run) |
| 24 | [MAC] | Add `evccd`, `planner`, `cp_hal` to the `make qnx` target | `make -n qnx` lists `rp_tool`, `replug_probe`, `evccd`, `planner`, `cp_hal` | done |
| 25 | [MAC] | Host-side planner bridge (`host/bridge/planner-bridge.ts`): TCP listener that receives a job, calls `host/ai/client.ts`, returns plan text | `tests/ts/bridge.test.ts`: loopback job returns a plan that `rp_tool check` accepts | done |
| 26 | [MAC] | Demo driver (`host/demo/replay.ts` over `build/evcc_demo`): replay one corpus case end to end on the Mac | `tests/ts/demo.test.ts` pins the log lines and the `RESULT` line for F01 (AI), the late case (table) and S01 (hard exit) | done |
| 27 | [MAC] | Evidence checklist and file names in `evidence/README.md` | Every `[FILL FROM evidence/<file>]` in the submission form names one file listed there | done |
| 28 | [MAC] | Verify QNX doc URLs in design.md | All 45 links opened on 2026-11-28 and show the matching 8.0 page | done |
| 29 | [MAC] | Run one fault against Josev (Apache-2.0) as a cross-check of the message model. Required, not optional: it is the only outside check on the simulator | `docs/josev-crosscheck.md`: C03 reproduced (`scripts/josev-crosscheck.sh`) | done |

The QNX programs were written against the QNX 8.0 docs and syntax-checked on
the Mac with small stub headers, which prove only that the C is well formed.
Names the stubs could not confirm (the `socket_t` and `slogger2_t` secpol
types, `PROCMGR_AID_EOL`, `_DEVCTL_DATA`) are first checked by task 33.

## Day 0 (half a day, as early as the Windows PC is free)

Day 0 is shared with the other entries: one SDP install and one base VM
image. Its results can change Mac code, and they decide whether Replug keeps
its Windows day at all.

| # | Tag | Task | Acceptance check | Status |
| --- | --- | --- | --- | --- |
| 30 | [WIN] Day 0 | Install QNX SDP 8.0 with QNX Software Center and activate the free license | `qcc -V` lists `gcc_ntox86_64` after loading `qnxsdp-env.sh` in WSL | open |
| 31 | [WIN] Day 0 | Build the VMware image with `mkqnximage --type=vmware --arch=x86_64 --build` | The output folder has a `.vmx` file | open |
| 32 | [WIN] Day 0 | Boot the VM in VMware Workstation Player and reach it over SSH | `ssh` login works and `uname -a` reports QNX 8.0 | open |
| 43 | Day 0, no VM | Latency run: `make latency-live` with `ANTHROPIC_API_KEY` set (30 live planner calls per model). [MAC] if the owner allows a key on the Mac | `evidence/latency-live.json` written with p50 and p95 for `claude-opus-5-5` and `claude-haiku-5-5`; the chosen model and deadline recorded in the README "Chosen:" line | done 2026-11-29 [MAC]: Opus p50 2529 / p95 6801 ms, Haiku p50 3374 / p95 5107 ms, 0 errors; rule 3, Opus at 8000 ms |
| 38 | Day 0, no VM | Live kill check: `make killcheck-live` with the model and deadline the latency run chose (`REPLUG_MODEL`, `REPLUG_DEADLINE_MS`). [MAC] if the owner allows a key on the Mac | `evidence/killcheck-live.json` written; kill check line recorded, pass or fail | done 2026-11-29 [MAC]: PASS at 8000 ms; AI fixed 8 of the 8 faults the best table gets wrong (10 of 10 with the table), 0 regressions, 0 safety failures |

### Choosing the model and the deadline (task 43)

The deadline is a question for the latency run, not an assumption (the
plan started at 3.0 s).
`host/ai/latency.ts` applies this rule to the p95 of each model's planner
call (an error or a timeout counts as infinitely slow), and the first rule
that holds wins:

1. Opus p95 at most 2500 ms: keep `claude-opus-5-5` with a 3000 ms deadline.
2. Otherwise, Haiku p95 at most 2500 ms: use `claude-haiku-5-5` with a
   3000 ms deadline, but only if the live kill check (task 38) also passes
   with Haiku. If it does not, go to rule 3.
3. Otherwise, Opus p95 at most 7500 ms: keep `claude-opus-5-5` and raise the
   deadline to 8000 ms (`deadline_ms=8000` in the evcc config).
4. Otherwise: keep Opus at 3000 ms. The AI will usually be late, so the demo
   shows mostly the table; say so in the submission.

Why these numbers: 2500 ms leaves 500 ms of the 3000 ms deadline for the
relay (planner to bridge and back) and the C checks. 8000 ms still fits
inside the ChargeX dwell of 4 to 10 s before the next try, and stays under
`EVCC_DEADLINE_MAX_MS` (9000), the largest deadline evccd accepts.

Cut rule (review section 8.4): Replug is cut on Day 0 if the live kill
check fixes fewer than 2 of 10 faults, or if rule 4 is the only rule that
holds. Otherwise it keeps its Windows day.

Result (2026-11-29, on the Mac): rule 3 held, and the live kill check
passed with 8 of 8 fixed. **Replug is not cut.** 8000 ms is now the default
deadline (`EVCC_DEADLINE_DEFAULT_MS`, `replay.ts`, `score.ts`). The slowest
live reply was 3668 ms (F08), so every reply would have fit 8000 ms with
room to spare.

## Windows phase

| # | Tag | Task | Acceptance check | Status |
| --- | --- | --- | --- | --- |
| 33 | [WIN] | `make qnx`: the first real compile of `evccd`, `planner`, `cp_hal`; also run `secpolcompile` on `target/qnx/replug.secpol` | `build/qnx/` holds `rp_tool`, `replug_probe`, `evccd`, `planner`, `cp_hal`; secpolcompile reports no errors | open |
| 34 | [WIN] | Run the day-1 probe in the VM, then `rp_tool` on QNX against the same corpus contexts (task 35 folded in) | All 8 steps print PASS, or each FAIL is handled per `docs/day1-probes.md`; `rp_tool rows` on QNX matches the host byte for byte | open (host rows captured 2026-11-30: `evidence/host-rows.txt`) |
| 36 | [WIN] | Start `cp_hal`, `evccd`, and `planner` in the VM | `ls /dev/evcc /dev/cp0` works; `slog2info` shows startup lines | open |
| 37 | [WIN] | Run the charger simulator and the planner bridge on Windows against the VM over TCP (V2GTP 0xA002 text) | F01 runs end to end; `slog2info` shows the same decision and `RESULT` lines as `node host/demo/replay.ts --case F01` | open (host side rehearsed with the Linux twin 2026-11-30: `evidence/crosshost-twin.txt`) |
| 39 | [WIN] | Deadline demo: `planner --delay-ms 10000` (longer than any allowed deadline) | `slog2info` shows `AI late, using table` and the table plan is used; deadline accuracy read from the slog2 timestamps | open |
| 40 | [WIN] | Capture evidence: probe output, slog2 logs, kill check JSON, screenshots, video takes | Every file in `evidence/README.md` exists | open |
| 41 | [WIN] | Record the video takes per `docs/video-script.md` | Every `[LIVE]` shot captured from the VM | open |
| 44 | [MAC] | Edit the video | Final cut under 3:00 | open |
| 42 | [MAC] | Fill the submission form from `evidence/` and submit | Devpost shows the entry as submitted before 2026-12-15 2:00 pm ET | open |

Task 35 is folded into task 34 (one command). Tasks 42 and 44 need only a
browser and a video editor, so they run on the Mac once the evidence is in.

Totals: 43 tasks (35 folded into 34): 29 [MAC] done; 5 Day 0 (3 [WIN]
open, 2 no VM done on the Mac); 9 Windows phase (7 [WIN], 2 [MAC]).
Open: 12.
