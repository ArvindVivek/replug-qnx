# target/qnx

QNX-only code. Nothing in this folder is compiled by the Mac gate
(`make test`). It is built only by `make qnx`, with the QNX SDP 8.0
environment loaded (`qcc -Vgcc_ntox86_64`; on the Windows PC that is WSL).

The retry logic itself is not here. The decision lives in `target/core/` and
the charging state machine in `target/evcc/`, both portable C and tested on
the Mac. The files here wrap them in three QNX processes. See
`docs/design.md` for the full design.

## Files

| File | What it is |
| --- | --- |
| `evccd.c` | `evccd`, priority 40. Resource manager at `/dev/evcc`: takes `plug`, holds the planner's `DCMD_EVCC_GET_JOB` until there is a job, accepts `DCMD_EVCC_SET_PLAN`, runs the deadline timer and each session through `/dev/cp0`. All decisions come from the `evcc_*` state machine. |
| `planner.c` | `planner`, priority 10. Client of `/dev/evcc` only: fetches each job, asks the host's model bridge over TCP, posts the plan back. Never opens `/dev/cp0`. |
| `cp_hal.c` | `cp_hal`, priority 40. Resource manager at `/dev/cp0`: runs one session per `DCMD_CP_SESSION` by asking the host's charger simulator over TCP. |
| `evcc_devctl.h` | Device paths, priorities, and the devctl codes and message layouts shared by the three processes. |
| `replug.secpol` | Security policy: types `evccd_t`, `planner_t`, `cphal_t`. The planner may connect to evccd, evccd to cp-hal, and nothing lets the planner reach cp-hal. |

## Start order

cp_hal first (evccd opens `/dev/cp0` at startup), then evccd (the planner
opens `/dev/evcc`), then the planner. `HOST` is the Windows machine that runs
the simulator and the model bridge.

```
on -T cphal_t   cp_hal --sim-host HOST --sim-port 15118 &
on -T evccd_t   evccd -c /var/evcc/evcc.conf -v &
on -T planner_t planner --host HOST --port 15119 --timeout-ms 20000 &
echo plug > /dev/evcc
```

Without a security policy loaded, drop the `on -T <type>` prefix.
`planner --delay-ms 10000` holds every plan past the deadline (8 s by
default, 9 s at most), to show
`plan <e> late: evccd used the table`. Logs: `slog2info`.

## Build

Each process links the portable C it uses. The planner and cp_hal open TCP
sockets, so they need `-lsocket`; all three log with `-lslog2`.

```
qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -O2 -Itarget -o build/qnx/evccd target/qnx/evccd.c target/evcc/evcc_state.c target/evcc/evcc_text.c target/core/*.c -lslog2
qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -O2 -Itarget -o build/qnx/planner target/qnx/planner.c target/evcc/evcc_net.c target/evcc/evcc_text.c target/core/*.c -lsocket -lslog2
qcc -Vgcc_ntox86_64 -std=gnu11 -Wall -Wextra -O2 -Itarget -o build/qnx/cp_hal target/qnx/cp_hal.c target/evcc/evcc_net.c target/evcc/evcc_text.c target/core/*.c -lsocket -lslog2
```

`make qnx` runs these three commands after building `rp_tool` and
`replug_probe`.
`make qnx` stops with "qcc not found" on any machine without the SDP
environment. Binaries go to `build/qnx/`.

## Why the planner forwards to the host

The model client is TypeScript (`host/ai/client.ts`) and needs HTTPS and the
SDK. Keeping it on the host keeps one client for fixture and live mode, and
keeps the QNX side small and pure C. The design does not depend on where the
model call happens: `evccd` only sees a plan arrive before the deadline, or
not.
