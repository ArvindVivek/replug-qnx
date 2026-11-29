# target/qnx

QNX-only code. Nothing in this folder is compiled by the Mac gate
(`make test`). It is built only by `make qnx` on the Windows host with the
QNX SDP 8.0 environment loaded (`qcc -Vgcc_ntox86_64`).

The retry logic itself is not here. It lives in `target/core/`, which is
portable C11 and fully tested on the Mac. The files here wrap that core in
QNX processes. See `docs/design.md` for the full design.

## Planned files

| File | Process | What it does |
| --- | --- | --- |
| `evccd.c` | `evccd`, priority 40 | Resource manager at `/dev/evcc` (`resmgr_attach`, `dispatch_create`, `iofunc_*`). Holds the planner's `DCMD_EVCC_GET_JOB` devctl with a deferred `MsgReply`. On a failure it runs the retry gate, computes the table plan, arms a 3.0 s `timer_create` + `SIGEV_PULSE` deadline, and hands the job to the planner. Accepts `DCMD_EVCC_SET_PLAN` only with the current epoch; a late plan gets `MsgError(ETIME)` and the log line `AI late, using table`. Every plan goes through `rp_decide()` from the core. Writes per-charger history to `/var/evcc/chargers/<EVSEID>`. |
| `planner.c` | `planner`, priority 10 | A small C client on QNX. It blocks on `DCMD_EVCC_GET_JOB`, forwards the job (failure context, message trace, history) over TCP to the host-side planner bridge, which calls the model through `host/ai/client.ts`, and posts the returned plan text with `DCMD_EVCC_SET_PLAN`. It never judges a plan; `evccd` does. If the host is unreachable it posts nothing and the deadline handles it. |
| `cp_hal.c` | `cp-hal` | Resource manager at `/dev/cp0` for the control pilot (states B1, B2, C and PWM duty). In the demo it is a stub driven by events from the charger simulator (`host/sim/`), so no hardware is needed. |
| `evcc_devctl.h` | shared | `DCMD_EVCC_GET_JOB` and `DCMD_EVCC_SET_PLAN` codes and message layouts, including the epoch. |
| `replug.secpol` | policy | Security policy types `evccd_t` and `planner_t`. Only `evccd_t` may open `/dev/cp0` and `/var/evcc/`. `planner_t` may open `/dev/evcc` and the network, but not `/dev/cp0`. |

## Why the planner forwards to the host

The model client is TypeScript (`host/ai/client.ts`) and needs HTTPS and the
SDK. Keeping it on the host keeps one client for fixture and live mode, and
keeps the QNX side small and pure C. The design does not depend on where the
model call happens: `evccd` only sees a plan arrive before the deadline, or
not.

## Build

```
make qnx
```

`make qnx` stops with "qcc not found" on any machine without the SDP
environment. Binaries go to `build/qnx/`.
