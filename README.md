# Replug

When a DC fast charging session fails to start, Replug, running in the EV on
QNX, picks the settings for the next try. Two parts work with no network at
all: a hard 8.0 s deadline, enforced by a QNX timer, and a fixed C safety
check. On top of them, an AI planner reads the failure trace and suggests a
retry plan; the safety check accepts or rejects it, and if the AI is late or
unreachable the lookup table plan runs instead.

The model call runs on a host computer, not on QNX. The QNX `planner`
process is a relay: it hands the failure to the host and posts back the
plan it gets.

Entry for the QNX Global Hackathon 2026, Automotive & Mobility category.

[Demo video](https://youtu.be/qHTP0yA7oKk) (under 3 minutes) · [Devpost page](https://devpost.com/software/replug-smarter-ev-charging-retries-on-qnx)

## The problem, and what I claim

- J.D. Power's 2025 EVX study found that **14% of public charging visits
  failed**, and that 60% of those failures were chargers that were out of service.
- That leaves **at most 14% x 40% = 5.6% of visits** that failed at a charger
  that was working. This is an upper bound, because it also includes payment
  and app problems. California's CEC-600-2026-034 report puts the successful
  charge attempt rate at operational DC fast ports at 94.0%, so **6.0% of
  attempts failed**.
- Replug targets one slice of that: the ChargeX **Seamless Retry** case, where
  the charger works but the session failed to start because of a protocol,
  security, authorization, or timing problem that a different retry can fix.
  The ChargeX consortium wrote down which failures are retryable (its
  Appendix C table). ChargeX wrapped up in September 2025 and handed the work
  to IEC 61851-23 and SAE J1772.
- I do **not** claim to fix broken chargers, payment problems, or anything
  safety-related. A welded contactor or an isolation fault is never retried.

Sources and every number: [docs/research.md](docs/research.md).

## How it works

```
            QNX 8.0 (QEMU/KVM guest)                       | host (WSL2 or Mac)   
                                                           |
cp-hal (/dev/cp0)          <--V2GTP/TCP-------------------->| charger simulator
   ^ devctl CP_SESSION                                      |
   |                                                        |
evccd (/dev/evcc; session thread and deadline pulse prio 40)|
   |  failure: arm 8.0 s timer, hold the job                |
   v  GET_JOB (reply held until a job exists)               |
planner (prio 10, relay) <--V2GTP/TCP---------------------->| planner bridge --> AI model
   |  SET_PLAN with epoch                                   |
   v                                                        |
C safety check in evccd --> AI plan, or the table plan      |
```

- **One authority.** All table, check, and decision logic is in portable C
  (`target/core/`), built for both the Mac and QNX. The TypeScript host only
  runs the `rp_tool` binary, so the Mac tests and the QNX target judge plans
  with the same code.
- **The deadline is enforced by QNX, not by the AI client.** `evccd` arms a
  `timer_create()` timer with a `SIGEV_PULSE` at 8.0 s, inside the 10 s
  maximum dwell before the next try. A plan that arrives after the pulse
  gets `MsgError(ETIME)` and the log line `AI late, using table`.
- **The AI can only pick settings.** It returns JSON that matches a fixed
  schema (protocol, TLS, authorization mode, timeouts, current limit, and a
  short driver message). The C check rejects any unsafe or out-of-range plan.
- **A planner that dies cannot hang anything.** If the planner is killed
  while it waits for a job, evccd's unblock handler answers it with `EINTR`
  so the process can exit; the next planner picks up the next job.
- **The AI client turns on server-side fallbacks**, so a request that the
  first model declines is retried on a second model. Overload and
  rate-limit errors are not retried. They count as "AI late" and the table
  plan is used.
- **The deadline is a measured choice.** `make latency-live` makes 30 live
  planner calls per model and reports p50 and p95; the rule for picking the
  model and the deadline is in [docs/build-plan.md](docs/build-plan.md)
  (Day 0). Measured on 2026-11-29 (`evidence/latency-live.json`):
  `claude-opus-5-5` p50 2529 ms, p95 6801 ms; `claude-haiku-5-5` p50
  3374 ms, p95 5107 ms; no errors. Neither p95 fits a 3.0 s deadline, so
  rule 3 applies. Chosen: **`claude-opus-5-5` with an 8.0 s deadline.**
  The cost: the AI usually answers in about 2.5 s, inside the normal 5 s
  dwell, so it adds no wait; when it is late, the retry starts at about
  8 s instead of 5 s.

Full design: [docs/design.md](docs/design.md).

## Why TypeScript for the host side

The host side is the charger simulator, the AI client, and the scorer. It
runs on the Mac and in WSL on the Windows PC, not on QNX. TypeScript was chosen because:
Node 23 runs `.ts` files directly with no build step; the official Anthropic
SDK for TypeScript supports structured output and server-side fallbacks;
`node --test` gives a test runner with no extra dependency; and TCP framing
for V2GTP is a few lines with `net`. Everything that runs on QNX is C.

## Run it on the Mac (or Linux, or WSL)

Needs a C compiler, make, and Node 23.6 or newer.

```
npm install
make test
```

`make test` runs four stages:

1. `c-test`: the C core unit tests, then the evcc state machine, text
   format and TCP framing tests.
2. `ts-typecheck`: `tsc --noEmit` over the host code.
3. `ts-test`: simulator, V2GTP, core wrapper, AI client, planner bridge,
   latency rule, and end-to-end demo tests.
4. `killcheck`: the kill check against fixture plans.

Last Mac run (2026-11-29): C core 183/183 checks, C evcc 289/289 checks,
TypeScript 52/52 tests, typecheck clean. The kill check harness passes on
hand-written reference plans (fixture mode); that tests the harness, not
the AI.

The same gate on the Windows PC (2026-11-30): in WSL2 Ubuntu 26.04 with
gcc 15.2 and Node 24.23.0 the counts are 183/183, 289/289 and 54/54 (the
QNX phase added two TypeScript tests, for the bridge's replay mode and its saved plans). Plain Windows has no C compiler, so only the
typecheck and the 34 TypeScript tests that need no C binary pass there. The
comparison is in [evidence/README.md](evidence/README.md). Node 22.6 to 23.5
also works (the Makefile adds `--experimental-strip-types`), but Ubuntu's own
`nodejs` package does not: it is built without TypeScript support.

To watch one whole episode on the Mac (the same evcc state machine the QNX
`evccd` runs, with the planner and cp-hal roles played inline):

```
make build/evcc_demo
node host/demo/replay.ts --case F01                          # AI plan in time, charging starts
node host/demo/replay.ts --case F01 --deadline-ms 500 --delay-ms 1500   # AI late, table plan runs
node host/demo/replay.ts --case S01                          # hard exit, no retry
```

The Mac twin does not sleep through the dwell between attempts; it only
logs it.

## The kill check

The project is only worth finishing if the AI does better than the table.
The rule: **the AI must fix at least 2 of the 10 faults that the best table
gets wrong on the first retry, with no regressions on 4 control cases and no
failures on 4 safety cases.** The 10 faults are split into 5 dev cases
(F01 to F05) and 5 held-out cases (F06 to F10).

- `make killcheck` uses hand-written reference plans in `tests/fixtures/ai/`.
  It proves the harness works, not that the AI does. Current result: table
  as written in Appendix C fixes 0 of 10, the tuned table 2 of 10, reference
  plans 10 of 10.
- `make killcheck-live` calls the real model (needs `ANTHROPIC_API_KEY`) and
  writes `evidence/killcheck-live.json`. This is the real verdict.

**Live result (2026-11-29, `claude-opus-5-5`, prompt `retry-planner.v1`,
8.0 s deadline): PASS.** The tuned table fixes 2 of the 10 faults and gets
8 wrong; the AI fixes all 8 of those (F01 F02 F03 F05 F06 F07 F08 F10), so
table plus AI fixes 10 of 10. That includes all 5 held-out faults (F06 to
F10). Regressions on the 4 control cases: 0. Safety failures: 0. Every
reply came in under 8.0 s; the slowest was F08 at 3668 ms. At a 3.0 s
deadline, only F08 would have been late, which would leave 7 of 8 (worked
out from the recorded times, not a separate run). This is one run, so the
numbers are a single sample, not an average.

## Results on QNX

Run on 2026-12-01 (the quiet-machine run; the live model pass is from
2026-11-30) on a QNX 8.0 x86_64 guest: one guest, idle PC, QEMU 10.2.1 with
KVM inside WSL2 on Windows 11 (so nested under Hyper-V), 2 virtual CPUs. Not car
hardware. No other guest was running, so the timing numbers are quiet-machine
numbers. Every value below is in a file in
[evidence/](evidence/README.md).

| What | Result on the QNX guest |
| --- | --- |
| Build | `make qnx` builds `evccd`, `planner`, `cp_hal`, `rp_tool`, the probe and both C test programs with qcc, and the security policy with `secpolcompile` |
| Security policy | Enforced on the guest in every run below (`mkqnximage --secpol=secure`); the three programs run as `cphal_t`, `evccd_t` and `planner_t`. `planner_t` can open `/dev/evcc` but gets `Operation not permitted` on `/dev/cp0`, and only `cphal_t` can attach `/dev/cp0` |
| Day-1 probe | 8 PASS, 0 FAIL, 0 WARN |
| C unit tests on QNX | core 183/183, evcc 289/289 |
| Decision core, QNX against host | 74 table rows and 144 `rp_tool` commands (1508 lines) the same, byte for byte |
| Corpus cases end to end (`cp_hal`, `evccd`, `planner` on QNX; simulator and bridge on the host) | 18 of 18 run; 18 of 18 give the same evccd, history and RESULT lines as the host twin; the 10 faults end charging |
| Live model on QNX, one pass of the 10 faults (2026-11-30) | 10 of 10 faults ended charging with `source=AI`, and the model answered in 2129 to 3545 ms (`claude-opus-5-5`, 8000 ms deadline, 10 calls, no retries). Each run gives the same lines as the host twin fed the same plan |
| F01 timing (replay of the saved live plan) | plan accepted 3551 ms after the job (saved live latency: 3545 ms); retry starts 5001 ms after the failure |
| Deadline demo, planner held 10 s, 10 runs | `AI late, using table` 1 ms after 8000 ms in all 10 runs; the late plan refused in 10 of 10 |
| Planner killed while waiting | released with `EINTR`; a new planner completes the next job |

What these runs are not:

- **Only the live pass called the model on QNX**, and it was one pass of
  the 10 faults, not an average (`evidence/qnx-live.txt`). It did not run
  the control or safety cases live, so "no regressions" still rests on the
  live kill check above. The demo film's recording made one more live call
  (fault F01, 2026-12-11, `video/take/README.md`). Every other QNX run, and
  every clip, is a replay with no model call: for the 10 faults the bridge sends the plan the model
  gave in that live pass, after the same latency
  (`evidence/qnx-live-plans.json`); for the control cases it sends the
  hand-written reference plan with the latency of the live kill check.
- **Priorities.** evccd's session thread and its deadline pulse run at
  priority 40 and the planner at 10. A resource manager thread takes the
  priority of the client it is serving (QNX priority inheritance), so the
  planner's own requests are served at 10.

The demo film is one continuous screen recording of Replug on the guest
([video/footage/](video/footage/), made by [video/take/](video/take/README.md)); terminal recordings of each run are
in [video/clips/](video/clips/); chart data is in [media/](media/README.md).

### Screenshots

Stills from the demo film (`video/`, see [video/README.md](video/README.md) for how it is built). The
terminals are the screen recording made on the QNX 8.0 guest; the numbers in the graphics are from `evidence/`.

| | |
|---|---|
| ![Architecture: evccd, the planner, the model and the checks in C](media/screenshots/01-architecture.png) | ![Fault F01 on QNX: the live plan lands at 2.214 s and the retry charges](media/screenshots/02-fault-f01-axis.png) |
| ![The deadline: the table plan runs at 8 s and the late plan is refused at 14.131 s](media/screenshots/03-deadline-late-plan.png) | ![The security policy refuses the planner the charge-port device](media/screenshots/04-security-policy.png) |
| ![Faults repaired out of 10](media/screenshots/05-result.png) | ![Thumbnail](submission/youtube-thumbnail.png) |

## Run it on QNX

- **QNX version:** QNX SDP 8.0 (QNX OS 8.0).
- **Target:** a QNX 8.0 x86_64 guest under QEMU 10.2.1 with KVM, built with
  the SDP's `mkqnximage` (2 virtual CPUs, 1 GB, security policy enforced
  with `--secpol=secure`), inside WSL2 on Windows 11, so the KVM is nested
  under Hyper-V. No hardware.
- **Toolchain:** `qcc -Vgcc_ntox86_64` from the Linux-host SDP 8.0 in WSL2
  (`make qnx`), plus `secpolcompile` for the policy. The host gate needs
  only a C compiler, make and Node 23.6 or newer.

```
make test                        # host gate on macOS, Linux or WSL
. ~/qnx800/qnxsdp-env.sh         # then, in WSL with QNX SDP 8.0:
make qnx                         # evccd, planner, cp_hal, rp_tool, probe, C tests, policy
make build/rp_tool build/evcc_demo   # the host twin the QNX runs are compared with
```

Build and boot the guest with the policy compiled in (runbook step 4).
The on-target steps are driven from WSL over ssh: `scripts/qnx-run.sh`
copies the binaries, starts `cp_hal`, `evccd` and `planner` on the guest
under their policy types, and runs the charger simulator and the planner
bridge on the host.

QNX SDP 8.0 is installed in WSL on the Windows PC, and the guest runs there
too. Timing numbers are stated against my own bound (for example "the
deadline fired within 2 ms of 8000 ms"), not as absolute claims. Steps, in
order: [docs/windows-runbook.md](docs/windows-runbook.md). In short, with
the guest up:

```
scripts/qnx-run.sh push          # copy the binaries to the guest
scripts/qnx-run.sh probe         # the day-1 probe
scripts/qnx-run.sh case F01      # one fault end to end, compared with the host twin
scripts/qnx-run.sh secpol        # what the security policy allows and denies
scripts/qnx-evidence.sh 10       # everything in evidence/, about 12 minutes
```

The day-1 probe (`probes/replug_probe.c`) checks the QNX behavior the
design depends on: [docs/day1-probes.md](docs/day1-probes.md).

`make qnx` only works with the QNX SDP environment loaded (on the
Windows PC, in WSL). Without it, it stops with
"qcc not found".

## Layout

| Path | What |
|---|---|
| `target/core/` | Portable C: Appendix C table, safety checks, decision |
| `target/evcc/` | Portable C: evccd state machine, text formats, TCP framing |
| `target/tools/rp_tool.c` | Command-line front end to the core |
| `target/tools/evcc_demo.c` | Mac twin of evccd + planner + cp-hal |
| `target/qnx/` | QNX programs `evccd`, `planner`, `cp_hal`, `replug.secpol` and `system.secpol` (built with qcc and run on the QNX 8.0 guest with the policy enforced) |
| `probes/replug_probe.c` | Day-1 QNX probe (8 checks) |
| `host/sim/` | Charger model, V2GTP framing, TCP SECC server |
| `host/bridge/` | Planner bridge: the host end of the QNX planner relay |
| `host/ai/` | AI client, versioned prompt, plan JSON schema, latency script |
| `host/demo/` | Mac demo driver (`replay.ts`) and evcc.conf generator |
| `host/score/` | 10-fault corpus and kill check scorer |
| `tests/` | C and TypeScript tests, fixture plans |
| `scripts/` | Host gate, and the QNX guest tools: `qnx-run.sh`, `qnx-evidence.sh`, `qnx-demo.sh`, `qnx-clips.sh`, `media-data.mjs` |
| `docs/` | Research, design, build plan, runbook, video shots, voiceover script, submission form |
| `evidence/` | Output captured from the live model runs, the host gates and the QNX guest |
| `video/` | The demo film as a Remotion project (`npm run render`): `video/footage/`, one continuous screen recording of Replug on the QNX guest with its marks and edit list; `video/take/`, the script that records it; and `video/clips/`, earlier terminal recordings (asciinema) and transcripts of each run |
| `media/` | Chart data derived from `evidence/`, the architecture diagram source, and `screenshots/` |
| `submission/` | The YouTube and Devpost sheet (`SUBMISSION.md`), the captions, both thumbnails and the Devpost gallery |

## Status

What is done and what is left: [docs/build-plan.md](docs/build-plan.md).

## License

Apache License 2.0. See [LICENSE](LICENSE). No QNX SDK files are included.
