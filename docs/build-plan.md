# Build plan

Deadline: 2026-12-15, 2:00 pm ET.

Each task is tagged **[MAC]** (can be done on the Mac with no QNX tools) or
**[WIN]** (needs the Windows PC with QNX SDP 8.0 and the QNX guest). The
goal is to finish everything possible on the Mac, so the Windows phase is
only build, run, and capture evidence. On the Windows PC the SDP and the
builds live in WSL (`docs/windows-runbook.md`, "Where things run").

Status: `done` means the acceptance check has been run and passed.
`open` means not started or not yet verified.

## Where we are (updated 2026-11-30, Windows session, QNX phase)

**Status 2026-12-11: the film is rebuilt on a real take.** `video/footage/take.mp4` is one continuous
recording of Replug on the QNX 8.0 guest (127.57 s by ffprobe, 3827 frames; the second re-take of 2026-12-11,
with one live model call), and the film "Eight seconds" (`docs/video-script.md`, 2:57.6 with the placeholder
voice, 60.9 % on the take; 2026-12-14: final film with the recorded voice, 2:51.9, 60.2 % on the take) is built from it. The Mac
steps are unchanged: record `video/voiceover.mp3`, `npm run voice`, `npm run render` (`video/README.md`).

**Status 2026-12-02: the Windows phase is finished; resume on the Mac.** The QNX work is done. (The
no-voice draft of that date, 2:52, is replaced by the film on the take above; the screenshots in `media/`
are regenerated from the new film and `video/src/voice-timing.json` is `{}`.) What remains is on the Mac: record `video/voiceover.mp3` as one
file with a pause of about 2 s between paragraphs, run `npm run render` in `video/` (see "Record and
rebuild on the Mac" in `video/README.md`), upload the video, and submit from `docs/SUBMISSION.md` (YouTube upload sheet: `docs/YOUTUBE.md`).

**Resume here.** Tasks 30 to 40 are done on a real QNX 8.0 guest. What is
left is Arvind's: the video and the submission. The quiet-machine rerun of the timing
numbers is done (2026-12-01). Nothing else is open.

The target changed: VMware could not boot QNX on this PC with Hyper-V on,
so the guest is a QEMU 10.2 / KVM guest inside WSL2 on Windows 11 (nested
under Hyper-V). Everything below was run on it on 2026-11-30, not inferred.
The files are listed in `evidence/README.md`.

- **Build (33):** `make qnx` builds `rp_tool`, `replug_probe`, `evccd`,
  `planner`, `cp_hal`, `test_core`, `test_evcc`; `secpolcompile` reports no
  errors.
- **Probe and core (34):** probe 8 PASS, 0 FAIL, 0 WARN. `rp_tool rows` on
  QNX is the same 74 lines as the host; 144 `rp_tool` commands over the 18
  cases give the same 1508 lines. C unit tests on QNX: 183/183 and 289/289.
- **Three programs (36):** `ls -l /dev/cp0 /dev/evcc` works, startup lines
  in `slog2info`, planner REPLY-blocked on evccd at priority 10.
- **End to end (37):** F01 gives the same evccd, history and RESULT lines
  as the host twin. So do all 18 corpus cases; the 10 faults end charging.
- **Deadline (39):** 10 runs, `AI late, using table` 1 ms after
  8000 ms in all 10 runs, late plan refused in 10 of 10.
- **Killed planner:** released with `EINTR`; a new planner completes F01.
- **Evidence (40):** every file in `evidence/README.md` exists. Six
  terminal recordings with transcripts are in `video/clips/`, chart data in
  `media/`.
- **Host gate after the changes:** C 183/183 and 289/289, TypeScript 54/54
  (two tests added, for the bridge's replay mode and its saved plans),
  fixture kill check PASS
  (`evidence/host-gate-wsl.txt`).

What the QNX phase changed in the code:

- `cp_hal` keeps the io-sock ability `network/jailroot` when it drops its
  abilities; without it `socket()` failed with `EPERM` on the guest.
- `evccd` logs one `RESULT source=... ok=... attempts=...` line per episode,
  the same line the host twin prints.
- The planner bridge has `--mode replay`, which makes no model call.
- **Live pass on the guest (2026-11-30):** `scripts/qnx-run.sh live`, one
  pass of F01 to F10 under the owner's standing approval for live AI
  (`qnx-hackathon/docs/11-windows-handoff.md`, "Owner decisions").
  10 of 10 faults ended charging with `source=AI`, and the model answered in 2129 to 3545 ms (`claude-opus-5-5`, 8000 ms deadline, 10 calls, no retries). The control and safety cases were not run live.
  Output: `evidence/qnx-live.txt`; plans: `evidence/qnx-live-plans.json`.
- The security policy is **enforced**. The guest image is built with
  `mkqnximage --secpol=secure --policy=build/qnx/replug-full.secpol`, the
  three programs run under `cphal_t`, `evccd_t` and `planner_t`, and every
  evidence file and clip was captured that way. `replug.secpol` holds the
  rules `secpolgenerate` reported for the three types; `system.secpol` is
  the generated policy for the rest of the image. The denials are in
  `evidence/qnx-secpol.txt`.
- The planner bridge can save the model's plan text in live mode
  (`--save-plans`), and replay mode sends a saved plan when there is one.
  `scripts/qnx-run.sh live` is the one-command live pass on the guest.
- `scripts/qnx-run.sh`, `qnx-evidence.sh`, `qnx-demo.sh`, `qnx-clips.sh`
  and `media-data.mjs` are new.

Known limits, stated wherever the numbers are quoted:

- The timing numbers are from the quiet-machine run of 2026-12-01 (one guest, idle PC, QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2 (nested under Hyper-V), 2 virtual CPUs; no other guest running). They are not car-hardware numbers.
- Apart from the live pass, the QNX runs are replays: for the 10 faults
  the model's own saved plan and latency, for the control cases the
  hand-written reference plan with the latency of the live kill check.
- A resource manager thread runs at its client's priority, so only evccd's
  session thread and deadline pulse are fixed at 40.

Left to do:

| Task | Who | Notes |
| --- | --- | --- |
| Quiet-machine rerun of `scripts/qnx-evidence.sh 10` | Done 2026-12-01 | Runbook step 13; the numbers in the form, voiceover and README were updated from it |
| 41, 44 Video | Arvind | Clips and data are captured. Shots: `docs/video-script.md`. Narration: `docs/voiceover-script.md` |
| 42 Submit | Arvind | `docs/SUBMISSION.md` is ready to paste; it needs the video link. Making the repo public is Arvind's call |

To resume in WSL: `export PATH=/opt/node-v24.23.0-linux-x64/bin:$PATH`,
work in `~/qnx/replug-qnx`, `source ~/qnx800/qnxsdp-env.sh` for builds,
`~/bin/qnx-guest.sh start replug-qnx 2305` for the guest (it was stopped at
the end of the session), then `scripts/qnx-run.sh push`.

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
| 17 | [MAC] | Video script under 3 minutes with shot list, submission form draft | `docs/video-script.md` totals under 3:00; the submission form (now `docs/SUBMISSION.md`) has only `[FILL FROM evidence/<file>]` gaps (plus the repo and video URLs) | done |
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
| 30 | [WIN] Day 0 | Install QNX SDP 8.0 with QNX Software Center and activate the free license | `qcc -V` lists `gcc_ntox86_64` after loading `qnxsdp-env.sh` in WSL | done 2026-11-30 (SDP in `~/qnx800` in WSL) |
| 31 | [WIN] Day 0 | Build the VMware image with `mkqnximage --type=vmware --arch=x86_64 --build` | The output folder has a `.vmx` file | done 2026-11-30 as a QEMU image: `mkqnximage --type=qemu` (VMware could not boot QNX with Hyper-V on; runbook step 4) |
| 32 | [WIN] Day 0 | Boot the VM in VMware Workstation Player and reach it over SSH | `ssh` login works and `uname -a` reports QNX 8.0 | done 2026-11-30 under QEMU/KVM in WSL: `QNX replug-qnx 8.0.0 ... x86pc x86_64` over ssh |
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
| 33 | [WIN] | `make qnx`: the first real compile of `evccd`, `planner`, `cp_hal`; also run `secpolcompile` on `target/qnx/replug.secpol` | `build/qnx/` holds `rp_tool`, `replug_probe`, `evccd`, `planner`, `cp_hal`; secpolcompile reports no errors | done 2026-11-30 (also builds `test_core` and `test_evcc`) |
| 34 | [WIN] | Run the day-1 probe in the VM, then `rp_tool` on QNX against the same corpus contexts (task 35 folded in) | All 8 steps print PASS, or each FAIL is handled per `docs/day1-probes.md`; `rp_tool rows` on QNX matches the host byte for byte | done 2026-11-30: 8 PASS; rows and 144 commands the same; unit tests 183/183 and 289/289 on QNX (`evidence/probe-output.txt`, `qnx-core.txt`, `qnx-unit-tests.txt`) |
| 36 | [WIN] | Start `cp_hal`, `evccd`, and `planner` in the VM | `ls /dev/evcc /dev/cp0` works; `slog2info` shows startup lines | done 2026-11-30 (`evidence/demo-slog2.txt`, `video/clips/01-three-programs.txt`) |
| 37 | [WIN] | Run the charger simulator and the planner bridge on Windows against the VM over TCP (V2GTP 0xA002 text) | F01 runs end to end; `slog2info` shows the same decision and `RESULT` lines as `node host/demo/replay.ts --case F01` | done 2026-11-30 with the simulator and bridge in WSL and the bridge in replay mode (no model call): F01 and all 18 cases match the host twin (`evidence/demo-slog2.txt`, `qnx-cases.txt`) |
| 39 | [WIN] | Deadline demo: `planner --delay-ms 10000` (longer than any allowed deadline) | `slog2info` shows `AI late, using table` and the table plan is used; deadline accuracy read from the slog2 timestamps | done 2026-11-30; rerun on the quiet machine 2026-12-01: error 1 ms in all 10 runs, one guest, idle PC (`evidence/deadline-slog2.txt`) |
| 40 | [WIN] | Capture evidence: probe output, slog2 logs, kill check JSON, screenshots, video takes | Every file in `evidence/README.md` exists | done 2026-11-30: every file exists; recordings in `video/clips/` instead of screenshots (the guest has no display) |
| 41 | [WIN] | Record the video takes per `docs/video-script.md` | Every `[LIVE]` shot captured from the VM | changed: terminal recordings captured 2026-11-30 (`video/clips/`); the video itself is Arvind's |
| 44 | [MAC] | Edit the video | Final cut under 3:00 | video project built 2026-12-01: `video/` (Remotion); rebuilt 2026-12-11 on one continuous take on the QNX guest (`video/footage/`, the second re-take of 2026-12-11, 127.57 s, one live model call; 2:57.6 with the placeholder voice, 60.9 % on the take), screenshots and gallery in `media/` regenerated from it. The 12-02 draft MP4 is no longer in the repo; renders go to `video/out/` (git-ignored) as `replug-demo*.mp4`. Open (Arvind): record the voice to `docs/voiceover-script.md`, save it as `video/voiceover.mp3`, run `npm run render` |
| 42 | [MAC] | Fill the submission form from `evidence/` and submit | Devpost shows the entry as submitted before 2026-12-15 2:00 pm ET | form filled 2026-11-30, now `docs/SUBMISSION.md`; submitting is open (Arvind) |

Task 35 is folded into task 34 (one command). Tasks 42 and 44 need only a
browser and a video editor, so they run on the Mac once the evidence is in.

Totals: 43 tasks (35 folded into 34): 29 [MAC] done; 5 Day 0 done; 9
Windows phase, of which 6 are done, 1 changed (41) and 2 are Arvind's (44
and the submit half of 42). Wherever a task above says "VM" or "VMware",
read "the QEMU/KVM guest in WSL2".
