# Build plan

Deadline: 2026-12-15, 2:00 pm ET.

Each task is tagged **[MAC]** (can be done on the Mac with no QNX tools) or
**[WIN]** (needs the Windows PC with QNX SDP 8.0 and the VMware guest). The
goal is to finish everything possible on the Mac, so the Windows phase is
only build, run, and capture evidence.

Status: `done` means the acceptance check has been run and passed.
`open` means not started or not yet verified.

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
| 17 | [MAC] | Video script under 3 minutes with shot list, submission form draft | `docs/video-script.md` totals under 3:00; `docs/submission-form.md` has only `[FILL FROM evidence/]` gaps | done |
| 18 | [MAC] | README draft | README explains the problem, the claim, how to run `make test`, and the Windows step | done |
| 19 | [MAC] | Full Mac gate | `make test` passes; real counts recorded in the README | done |
| 20 | [MAC] | `target/qnx/evccd.c` resource manager source (`/dev/evcc`, `GET_JOB` deferred reply, `SET_PLAN` with epoch, deadline pulse) | Code review against design.md; `make qnx` is the compile check on Windows | open |
| 21 | [MAC] | `target/qnx/planner.c` client source (blocks on `GET_JOB`, forwards the job to the host planner over TCP, posts `SET_PLAN`) | Code review; the host side of the TCP link has a loopback test on the Mac | open |
| 22 | [MAC] | `target/qnx/cp_hal.c` stub (`/dev/cp0`) driven by simulator events | Code review; the event format matches `host/sim/charger.ts` | open |
| 23 | [MAC] | `target/qnx/replug.secpol` with `evccd_t` and `planner_t` | Planner type has no rule that opens `/dev/cp0` | open |
| 24 | [MAC] | Add `evccd`, `planner`, `cp-hal` to the `make qnx` target | `make -n qnx` lists all three plus `rp_tool` and the probe | open |
| 25 | [MAC] | Host-side planner bridge: TCP listener that receives a job, calls `host/ai/client.ts`, returns plan text | Loopback test with a fake job returns a plan that `rp_tool check` accepts | open |
| 26 | [MAC] | Demo driver script: replay one corpus case end to end (sim, decision, log lines) on the Mac | Running it prints the same `SOURCE` and log lines the video will show | open |
| 27 | [MAC] | Evidence checklist and file names in `evidence/README.md` | Every `[FILL FROM evidence/]` in the submission form maps to one file name | open |
| 28 | [MAC] | Verify QNX doc URLs in design.md | Each link opens the matching 8.0 page; fix any that do not | open |
| 29 | [MAC] | Optional: run the corpus against Josev (Apache-2.0) as a cross-check of the message model | One fault reproduced with Josev, or a note on why it could not be | open |

## Windows phase

| # | Tag | Task | Acceptance check | Status |
| --- | --- | --- | --- | --- |
| 30 | [WIN] | Install QNX SDP 8.0 with QNX Software Center and activate the free license | `qcc -V` lists `gcc_ntox86_64` after loading `qnxsdp-env.bat` | open |
| 31 | [WIN] | Build the VMware image with `mkqnximage --type=vmware --arch=x86_64 --build` | The output folder has a `.vmx` file | open |
| 32 | [WIN] | Boot the VM in VMware Workstation Player and reach it over SSH | `ssh` login works and `uname -a` reports QNX 8.0 | open |
| 33 | [WIN] | `make qnx` | `build/qnx/rp_tool`, `build/qnx/replug_probe`, and the three daemons exist | open |
| 34 | [WIN] | Run the day-1 probe in the VM | All 7 steps print PASS, or each FAIL is handled per `docs/day1-probes.md` | open |
| 35 | [WIN] | Run `rp_tool` on QNX against the same corpus contexts | Output matches the Mac output byte for byte | open |
| 36 | [WIN] | Start `evccd`, `cp-hal`, and `planner` in the VM | `ls /dev/evcc /dev/cp0` works; `slog2info` shows startup lines | open |
| 37 | [WIN] | Run the SECC simulator on Windows against the VM over TCP (V2GTP 0xA001 JSON) | One full corpus case runs end to end; log shows the source and the retry result | open |
| 38 | [WIN] | Live kill check: `make killcheck-live` with `ANTHROPIC_API_KEY` set | `evidence/killcheck-live.json` written; kill check line recorded, pass or fail | open |
| 39 | [WIN] | Deadline demo: force a slow planner | `slog2info` shows `AI late, using table` and the table plan is used | open |
| 40 | [WIN] | Capture evidence: probe output, slog2 logs, kill check JSON, screenshots | Every file in the evidence checklist exists | open |
| 41 | [WIN] | Record and edit the video per `docs/video-script.md` | Final cut under 3:00, every `[LIVE]` shot captured from the VM | open |
| 42 | [WIN] | Fill the submission form from `evidence/` and submit | Devpost shows the entry as submitted before 2026-12-15 2:00 pm ET | open |

Task 42 needs only a browser, but it is tagged [WIN] because it depends on
the Windows evidence.

Totals: 42 tasks: 29 [MAC] (19 done, 10 open), 13 [WIN] (all open)
