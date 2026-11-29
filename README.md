# Replug

When a DC fast charging session fails to start, Replug, running in the EV on
QNX, picks the settings for the next try. Two parts work with no network at
all: a hard 3.0 s deadline, enforced by a QNX timer, and a fixed C safety
check. On top of them, an AI planner reads the failure trace and suggests a
retry plan; the safety check accepts or rejects it, and if the AI is late or
unreachable the lookup table plan runs instead.

The model call runs on a host computer, not on QNX. The QNX `planner`
process is a relay: it hands the failure to the host and posts back the
plan it gets.

Entry for the QNX Global Hackathon 2026, Automotive & Mobility category.

## The problem, and what we claim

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
- We do **not** claim to fix broken chargers, payment problems, or anything
  safety-related. A welded contactor or an isolation fault is never retried.

Sources and every number: [docs/research.md](docs/research.md).

## How it works

```
            QNX 8.0 (VMware guest)                         | host (Windows or Mac)
                                                           |
cp-hal (/dev/cp0, prio 40) <--V2GTP/TCP-------------------->| charger simulator
   ^ devctl CP_SESSION                                      |
   |                                                        |
evccd (/dev/evcc, prio 40)                                  |
   |  failure: arm 3.0 s timer, hold the job                |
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
  `timer_create()` timer with a `SIGEV_PULSE` at 3.0 s, inside the 4 s minimum
  dwell before the next try. A plan that arrives after the pulse gets
  `MsgError(ETIME)` and the log line `AI late, using table`.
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
- **The 3.0 s deadline is a measured choice.** On Day 0, `make latency-live`
  makes 30 live planner calls per model and reports p50 and p95. The rule
  for picking the model and the deadline is in
  [docs/build-plan.md](docs/build-plan.md) (Day 0). Chosen: *not measured
  yet; the default stays `claude-opus-5-5` with a 3.0 s deadline until it is.*

Full design: [docs/design.md](docs/design.md).

## Why TypeScript for the host side

The host side is the charger simulator, the AI client, and the scorer. It
runs on the Mac and on Windows, not on QNX. TypeScript was chosen because:
Node 23 runs `.ts` files directly with no build step; the official Anthropic
SDK for TypeScript supports structured output and server-side fallbacks;
`node --test` gives a test runner with no extra dependency; and TCP framing
for V2GTP is a few lines with `net`. Everything that runs on QNX is C.

## Run it on the Mac

Needs a C compiler and Node 23 or newer.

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

Last Mac run (2026-11-28): C core 183/183 checks, C evcc 289/289 checks,
TypeScript 52/52 tests, typecheck clean. The kill check harness passes on
hand-written reference plans (fixture mode); that tests the harness, not
the AI.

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
  writes `evidence/killcheck-live.json`. **This is the real verdict, and it
  has not been run yet.**

## Run it on QNX (Windows)

QNX SDP 8.0 runs on a Windows PC with a VMware guest. Every QNX timing
number we report comes from that VMware guest, not from car hardware, and
is stated against our own bound (for example "the deadline fired within
X ms of 3000 ms"), not as an absolute claim. Steps, in order:
[docs/windows-runbook.md](docs/windows-runbook.md). The first thing to run
in the VM is the day-1 probe (`probes/replug_probe.c`), which checks the
QNX behavior the design depends on: [docs/day1-probes.md](docs/day1-probes.md).

`make qnx` builds the QNX binaries and only works with the QNX SDP
environment loaded. On the Mac it stops with "qcc not found".

## Layout

| Path | What |
|---|---|
| `target/core/` | Portable C: Appendix C table, safety checks, decision |
| `target/evcc/` | Portable C: evccd state machine, text formats, TCP framing |
| `target/tools/rp_tool.c` | Command-line front end to the core |
| `target/tools/evcc_demo.c` | Mac twin of evccd + planner + cp-hal |
| `target/qnx/` | QNX programs `evccd`, `planner`, `cp_hal`, and `replug.secpol` (written to the QNX 8.0 docs; not yet built with qcc) |
| `probes/replug_probe.c` | Day-1 QNX probe (8 checks) |
| `host/sim/` | Charger model, V2GTP framing, TCP SECC server |
| `host/bridge/` | Planner bridge: the host end of the QNX planner relay |
| `host/ai/` | AI client, versioned prompt, plan JSON schema, latency script |
| `host/demo/` | Mac demo driver (`replay.ts`) and evcc.conf generator |
| `host/score/` | 10-fault corpus and kill check scorer |
| `tests/` | C and TypeScript tests, fixture plans |
| `docs/` | Research, design, build plan, runbook, video script, submission draft |
| `evidence/` | Output captured on QNX (filled on Windows) |

## Status

What is done and what is left: [docs/build-plan.md](docs/build-plan.md).

## License

Apache License 2.0. See [LICENSE](LICENSE). No QNX SDK files are included.
