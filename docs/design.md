# Replug design

Replug is an EV-side retry planner that runs on QNX. When a DC or AC charging
session fails to start, it picks the settings for the next automatic retry.
It covers one slice of the ChargeX work: Seamless Retry, meaning failures that
happen before energy flows. It does not cover hardware faults, payment
outages, or anything after a session has started (see `docs/research.md`).

The design rests on three rules:

1. The ChargeX Appendix C table is always available and always fast. It is
   compiled C and has no dependencies.
2. The AI planner is only an advisor. It gets a fixed time budget, and when
   it misses that budget the table plan is used. The driver never waits on
   the AI.
3. Every plan, from the table or from the AI, passes the same fixed C safety
   checks before anything acts on it. The AI cannot widen any limit.

## Architecture

```
   QNX 8.0 target (QEMU/KVM guest for the demo)
  +-------------------------------------------------------------+
  |  cp-hal  (/dev/cp0)      evccd  (/dev/evcc, priority 40)    |
  |  control pilot state <-> retry core (target/core, C11)      |
  |  B1/B2/C, PWM duty       Appendix C table + safety checks   |
  |                          deadline timer (8.0 s)             |
  |                               ^  devctl: GET_JOB / SET_PLAN |
  |                               |                             |
  |                          planner (priority 10, relay)       |
  |                          forwards the job, posts the plan   |
  |                          tagged with the epoch              |
  +-----|-------------------------|-----------------------------+
        | V2GTP/TCP 15118         | V2GTP/TCP 15119
        v  (demo stand-in only)   v
   charger simulator         planner bridge (host/bridge/) --> model API
   (host/sim/secc-server)    (claude-opus-5-5 by default)
   ---------- host computer (WSL2 on the Windows PC, or the Mac) ----------
```

The model call runs on the host, not on QNX. The QNX `planner` is a relay:
it receives the job from `evccd`, sends it to the bridge, and posts back the
plan text. Everything that decides (gate, table, safety check, deadline)
runs in `evccd` on QNX and works with the network down.

| Process | Role | Priority | Path | secpol type |
| --- | --- | --- | --- | --- |
| `evccd` | Owns the retry decision. Resource manager. Never blocks on the planner. | 40 | `/dev/evcc` | `evccd_t` |
| `planner` | Relay: hands the job to the host bridge, posts the plan it gets back. | 10 | client of `/dev/evcc` | `planner_t` |
| `cp-hal` | Control pilot hardware layer. In the demo this is a stub driven by the charger simulator. | 40 | `/dev/cp0` | `cphal_t` |

- `evccd_t` may open `/dev/cp0` and `/var/evcc/`. It has no network access.
- `planner_t` may open `/dev/evcc` and the network. It has no rule that lets
  it connect to `cphal_t` channels, so a compromised or confused planner
  cannot drive the control pilot. (cp-hal gets its own type for this
  reason: channel-connect rules are per type, so sharing `evccd_t` would
  have let the planner reach `/dev/cp0` too.)
- `cphal_t` may attach `/dev/cp0`. In the demo it also has network access
  for the simulator link; a real car's cp-hal would have none.
- Per-charger history lives in `/var/evcc/chargers/<EVSEID>`. It stores one
  line per past failure: the row, the settings tuple, and whether the next
  retry worked. `evccd` writes it. The planner reads it only through the trace
  that `evccd` hands out.

The portable core in `target/core/` is plain C11 with no OS calls. It builds
and is tested on the Mac (`make test`), and the same files are cross-built
with `qcc` for QNX (`make qnx`). `target/tools/rp_tool.c` is a command-line
front end to that core. The TypeScript host (`host/`) calls `rp_tool` for
every table, check, and decision, so the host never re-implements a rule.

## Retry flow

1. `cp-hal` or the session layer reports a start failure as an Appendix C
   row number (1 to 74), plus whether it was a hard exit.
2. `evccd` builds the failure context (below) and runs the retry gate
   (`rp_retry_allowed`). If retry is not allowed, it stops and shows a driver
   message. The AI is never asked.
3. `evccd` computes the table plan right away. This is the fallback.
4. `evccd` increments the epoch, arms the deadline (8.0 s, see "Deadline
   and fallback"), and answers the
   planner's pending `DCMD_EVCC_GET_JOB` with the job.
5. The planner calls the model and posts `DCMD_EVCC_SET_PLAN` with the epoch.
6. If the plan arrives before the deadline and passes `rp_check_plan`, it is
   used (source `AI`). Otherwise the table plan is used (source `TABLE`).
7. The retry starts at the end of the B1 dwell (at least 4 s,
   `RP_DWELL_MIN_MS`), or when the decision is made, whichever is later. An
   AI answer inside the dwell adds no wait; a late one pushes the retry to
   the deadline, at most 8.0 s, still inside the 10 s maximum dwell.

## AI input: the trace

The planner sends the model three blocks of text. All three are plain text so
the same trace can be logged, replayed, and scored.

### 1. Failure context

This is the exact `key=value` format parsed by `rp_ctx_parse` in
`target/core/rp_text.c`. Unknown, duplicate, or missing keys are errors.

```
evse_type=dc                 # dc | ac
ev_protocols=iso20,iso2,din  # comma list, not empty, no duplicates
evse_bad_protocols=          # protocols known broken at this charger, may be empty
ev_pnc=1                     # EV holds a Plug and Charge contract certificate
attempt=1                    # retries already made this session
max_attempts=3
same_reason_count=1          # consecutive failures with this same row
hard_exit=0
failure_row=23               # Appendix C row, 1..74
elapsed_ms=9500              # time since plug-in
session_budget_ms=600000     # 0 or over 610000 is clamped to 610000
prev.protocol=iso20          # settings of the attempt that just failed
prev.tls=1
prev.auth=pnc
prev.slac_dwell_ms=5000
prev.timeout_pct=100
prev.current_cap_pct=100
failed=iso20,1,pnc,5000,100,100   # one line per failed attempt, at most 8
```

### 2. Charger message trace

These are the request and response lines from the attempt that failed, as
produced by `host/sim/charger.ts` in the demo (and by the session layer on a
real car). Each line starts with a time since plug-in. For example:

```
t=0.0s B1 dwell 5000 ms, CP to B2 (5% duty)
t=2.0s SLAC matched, attenuation 22 dB
t=2.5s SDP response: SECC found, security=0x00 (TLS)
t=3.0s SupportedAppProtocolReq offers [urn:iso:std:iso:15118:-20:AC, urn:iso:15118:2:2013:MsgDef]
t=3.0s SupportedAppProtocolRes ResponseCode=Failed_NoNegotiation
```

The trace is where the AI gets its edge over the table. The table only sees
the row number. The trace shows, for example, that the charger offered
125 A, or that CableCheck was 42% done when it timed out.

### 3. Per-charger history

Up to 8 recent lines from `/var/evcc/chargers/<EVSEID>`, newest last:

```
2026-11-02 row=33 settings=iso20,1,eim,5000,100,100 next_retry=failed
2026-11-02 row=33 settings=iso2,1,eim,5000,200,100 next_retry=failed
```

The prompt is versioned in `host/ai/prompts/retry-planner.v1.md`.

## AI output: the settings schema

The model must answer with one JSON object. The API call uses structured
output (`output_config.format` with a JSON schema), so the shape is enforced
by the API. The ranges are then enforced again by the C checks, because the C
checks are the only authority.

| Field | Type | Allowed values | C constant |
| --- | --- | --- | --- |
| `protocol` | string | `din`, `iso2`, `iso20` (highest protocol to offer) | `rp_proto` |
| `tls` | boolean | | |
| `auth` | string | `eim` (external identification, such as an app or RFID), `pnc` (Plug and Charge) | `rp_auth` |
| `slac_dwell_ms` | integer | 4000 to 10000 | `RP_DWELL_MIN_MS`, `RP_DWELL_MAX_MS` |
| `timeout_pct` | integer | 100 to 300 (percent of the normal timeouts) | `RP_TIMEOUT_PCT_MIN`, `RP_TIMEOUT_PCT_MAX` |
| `current_cap_pct` | integer | 10 to 100 (percent of the current the EV would ask for) | `RP_CAP_PCT_MIN`, `RP_CAP_PCT_MAX` |
| `give_up` | boolean | `true` means do not retry; show the message | |
| `driver_message` | string | printable ASCII, at most 140 characters, may be empty | `RP_MSG_MAX` |

`host/ai/plan-json.ts` converts the JSON object into the `key=value` plan text
that `rp_plan_parse` reads. Any extra field, missing field, or wrong type is a
parse failure, which is treated the same as a late reply.

### Model client

- One module, `host/ai/client.ts`, makes every model call.
- Fixture mode is the default. It reads `tests/fixtures/ai/<caseId>.json` and
  needs no network or key. `make test` runs in fixture mode.
- Live mode runs only when `ANTHROPIC_API_KEY` is set. It lazy-loads
  `@anthropic-ai/sdk` and calls `client.beta.messages.create` with:
  - the model `claude-opus-5-5` by default, overridable with `REPLUG_MODEL`
    (`claude-haiku-5-5` is the low-latency option);
  - structured JSON output and `effort: "low"` to keep latency down;
  - server-side fallbacks enabled (`fallbacks: "default"` with the
    `server-side-fallback-2026-07-01` beta), so a request that the first
    model declines is retried on a second model. Overload and rate-limit
    errors are not retried (`maxRetries: 0` too). They count as "AI late"
    and the table plan is used;
  - a client timeout, plus a check for `stop_reason === "refusal"`.
- The client measures latency on every call. The scorer reports results both
  with the deadline enforced and with it ignored, so plan quality and
  latency are judged separately.

## Deadline and fallback

`evccd` must never block on the planner. QNX message passing is synchronous:
a `MsgSend` blocks the sender until the receiver replies. So the roles are
reversed. The planner is the client, and it is the planner that blocks.

1. At startup the planner opens `/dev/evcc` and sends `DCMD_EVCC_GET_JOB` with
   `devctl()`. `evccd` does not reply. It saves the receive ID. The planner
   now sits blocked in `evccd`'s queue, which costs `evccd` nothing.
2. On a failure, `evccd` builds the job, bumps the epoch, arms a one-shot
   timer created with `timer_create()` whose event is a `SIGEV_PULSE` aimed at
   its own channel, sets it to `deadline_ms` with `timer_settime()`, then answers the
   saved receive ID with `MsgReply()`. This is a deferred reply.
3. The planner calls the model and sends `DCMD_EVCC_SET_PLAN` with the epoch
   and the plan text.
4. If `SET_PLAN` arrives first and the epoch matches, `evccd` disarms the
   timer, runs `rp_decide` with `RP_AI_ON_TIME`, and replies `EOK`.
5. If the deadline pulse arrives first, `evccd` runs `rp_decide` with
   `RP_AI_LATE` (the table plan wins) and logs `AI late, using table` with
   `slog2f()`. Any later `SET_PLAN` with that epoch gets `MsgError(ETIME)`.
6. The planner then sends the next `GET_JOB` and blocks again.

The deadline pulse carries the epoch in its value. A pulse whose epoch is
not the current one (a timer that fired just as a plan arrived, or one left
from an earlier episode) is ignored. Epochs never reset while `evccd` runs.

### A planner killed while it waits (io_unblock)

`evccd`'s channel is a resource manager channel, created with
`_NTO_CHF_UNBLOCK`. A planner that is REPLY-blocked on the held `GET_JOB` is
not released by a signal or by `kill -9` on its own: the kernel sends
`evccd` an unblock pulse and the planner stays blocked until `evccd` replies.
Without a handler, a dead planner would stay a zombie and keep `evccd`'s
single planner slot, so a restarted planner would get `EBUSY`.

So `evccd` sets the `unblock` entry of its `resmgr_io_funcs_t`. The handler
calls `evcc_on_unblock(ctp->rcvid)`. If that receive ID is the saved
waiter, the state clears the waiter and the handler answers
`MsgError(rcvid, EINTR)`, which lets the planner exit. Any other receive ID
goes to `iofunc_unblock_default()`. A job that was ready but not yet handed
out stays ready for the next planner; the deadline still bounds the wait.
The day-1 probe step 8 checks both halves on the real kernel: without a
handler the killed client is not reaped; with `MsgError(EINTR)` it is.

### Wire formats

All TCP links use V2GTP framing (8-byte header, then the payload). Our
payload types are in the vendor range:

| Type | Body | Direction |
| --- | --- | --- |
| `0xA001` | JSON session request/result | host tests and simulator |
| `0xA002` | text session request/result | cp-hal and simulator |
| `0xA003` | text job | planner to bridge |
| `0xA004` | text plan | bridge to planner |
| `0xA005` | one-line error | either way |

The text formats (`key=value` lines, strict: unknown, duplicate or missing
keys are errors) are specified once in `target/evcc/evcc.h` and implemented
in C (`target/evcc/evcc_text.c`) and TypeScript (`host/sim/sim-text.ts`,
`host/bridge/job-text.ts`). The devctl messages are in
`target/qnx/evcc_devctl.h`.

### Code layout on the target

The state machine, text formats and TCP framing are portable C in
`target/evcc/`, tested on the Mac (`tests/c/test_evcc.c`) and exercised end
to end by the Mac twin `build/evcc_demo`. The files in `target/qnx/` are
thin shells that turn QNX events (devctl, pulses, unblock, timers) into
calls on that state machine, so the QNX-only code stays small.

Why not `TimerTimeout()` on the sender side? `TimerTimeout()` arms a kernel
timeout on the calling thread's next blocking call. If `evccd` were the client
and used `TimerTimeout()` on a `MsgSend()` to the planner, the timeout could
not be relied on once the planner's channel sets `_NTO_CHF_UNBLOCK`. With that
flag, the kernel only sends the server an unblock pulse and waits for the
server to reply, so a hung planner would hold `evccd` forever. The day-1
probe (`docs/day1-probes.md`, steps 3 and 4) checks this on the real kernel.
With the reversed design, nothing `evccd` does depends on the planner
answering.

The deadline was first planned at 3.0 s, inside the 4.0 s minimum B1 dwell.
The Day 0 latency run (2026-11-29, `evidence/latency-live.json`) measured
Opus at p50 2529 ms and p95 6801 ms, so 3.0 s would make the AI late on
about 1 call in 3. By rule 3 in `docs/build-plan.md` the deadline is
8.0 s (`deadline_ms`, default `EVCC_DEADLINE_DEFAULT_MS`). That leaves 2.0 s
inside the 10 s maximum dwell for the decision, the safety checks, and
scheduling jitter. The cost is bounded: a late AI moves the retry from about
5 s to about 8 s; an on-time one adds nothing.

## Fixed C safety checks

`rp_check_plan()` in `target/core/rp_check.c` runs these checks in this exact
order and returns the first verdict that fails.

**Retry gate** (`rp_retry_allowed`, also run on its own before any planning):

1. `hard_exit` set: `NO_RETRY_HARD_EXIT`.
2. Row not in 1..74: `NO_RETRY_BAD_ROW`.
3. Row marked no-retry in Appendix C: `NO_RETRY_ROW`.
4. `attempt >= max_attempts`: `NO_RETRY_BUDGET`.
5. `same_reason_count >= 2` (ChargeX: stop after two consecutive failures for
   the same reason): `NO_RETRY_SAME_REASON`.
6. `elapsed_ms` at or past the session budget (0 or over 610 s is clamped to
   610 s): `NO_RETRY_TIME`.

**Plan checks:**

7. `give_up` not 0 or 1: `REJECT_RANGE`.
8. Driver message not printable ASCII or longer than 140 characters:
   `REJECT_MESSAGE`.
9. `give_up` is 1: `OK`. Stopping is always safe.
10. Any field out of range (protocol, tls, auth, dwell 4000 to 10000 ms,
    timeout 100 to 300%, current cap 10 to 100%): `REJECT_RANGE`.
11. Protocol the EV does not support: `REJECT_PROTOCOL_EV`.
12. Protocol known broken at this charger: `REJECT_PROTOCOL_EVSE`.
13. DIN at an AC charger: `REJECT_DIN_AT_AC`. DIN with PnC:
    `REJECT_DIN_NO_PNC`. DIN with TLS: `REJECT_DIN_NO_TLS`.
14. ISO 15118-20 without TLS: `REJECT_ISO20_NEEDS_TLS`.
15. PnC without TLS: `REJECT_PNC_NEEDS_TLS`. PnC when the EV has no contract
    certificate: `REJECT_PNC_UNAVAILABLE`.
16. The same settings tuple already failed twice this session:
    `REJECT_REPEAT`. One plain retry of the same settings is allowed.
17. `elapsed_ms + slac_dwell_ms` at or past the session budget:
    `NO_RETRY_TIME`.

`rp_decide()` puts it together: if the gate fails, the source is `NONE` and
nothing retries. Otherwise the table plan is computed first, an on-time AI
plan that passes the checks is used, and in every other case the table plan
is used.

## Table variants

Both variants come from the 74 rows of the ChargeX Appendix C table (49 allow
a retry, 25 do not). The row text in `rp_table.c` is paraphrased.

- **Appendix C** (`RP_TABLE_APPENDIX_C`): applies only the change the table
  names for that row (longer dwell, no TLS, EIM, prefer DIN, longer timeout,
  strict sequence, other auth, or ask the driver to move).
- **Best effort** (`RP_TABLE_BEST_EFFORT`): the strongest rule-based baseline
  we could write. For protocol-specific rows it steps down to the next usable
  protocol, then fixes up any combination the checks would reject.

If a table plan fails the checks, the table falls back to a plain retry. If
that also fails, it gives up with "Charging could not start. Please unplug and
plug in again."

The kill check compares the AI against the best-effort variant, not the bare
table, so the AI has to beat a fair baseline.

## QNX APIs

Every QNX API that `target/qnx/` and `probes/` use. Base URL for the library
reference: `https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/`

| API | Used for | Where | Docs |
| --- | --- | --- | --- |
| `ChannelCreate()` | Server channel, with and without `_NTO_CHF_UNBLOCK` | probe, evccd | [c/channelcreate.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channelcreate.html) |
| `ConnectAttach()` | Client connection to a channel; timer pulse target | probe, evccd | [c/connectattach.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/connectattach.html) |
| `MsgSend()` | Round trip and blocking client calls | probe, planner | [m/msgsend.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsend.html) |
| `MsgReceive()` | Server receive loop | probe | [m/msgreceive.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceive.html) |
| `MsgReply()` | Normal and deferred replies | probe, evccd | [m/msgreply.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreply.html) |
| `MsgError()` | Reject a late plan with `ETIME` | probe, evccd | [m/msgerror.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgerror.html) |
| `MsgSendPulse()` | Wake the server loop (shutdown, tests) | probe | [m/msgsendpulse.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsendpulse.html) |
| `TimerTimeout()` | Probe only: show why it is not the deadline mechanism | probe | [t/timertimeout.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timertimeout.html) |
| `timer_create()` | The AI deadline timer | probe, evccd | [t/timer_create.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timer_create.html) |
| `timer_settime()` | Arm and disarm the deadline | probe, evccd | [t/timer_settime.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timer_settime.html) |
| `SIGEV_PULSE_INIT()` / `struct sigevent` | Timer event delivered as a pulse | probe, evccd | [s/sigevent.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/sigevent.html) |
| `name_attach()` | Register a name for the probe server | probe | [n/name_attach.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/n/name_attach.html) |
| `name_open()` | Look up the probe server by name | probe | [n/name_open.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/n/name_open.html) |
| `slog2_register()` | Register a system log buffer | probe, evccd | [s/slog2_register.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/slog2_register.html) |
| `slog2f()` | Log lines such as `AI late, using table` | probe, evccd | [s/slog2f.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/slog2f.html) |
| `resmgr_attach()` | Register `/dev/evcc` and `/dev/cp0` | evccd, cp-hal | [r/resmgr_attach.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/r/resmgr_attach.html) |
| `dispatch_create()` | Resource manager dispatch loop | evccd, cp-hal | [d/dispatch_create.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/d/dispatch_create.html) |
| `iofunc_func_init()` | Default connect and I/O handlers | evccd, cp-hal | [i/iofunc_func_init.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/i/iofunc_func_init.html) |
| `iofunc_attr_init()` | Attributes of the device entry | evccd, cp-hal | [i/iofunc_attr_init.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/i/iofunc_attr_init.html) |
| `pthread_setschedparam()` | Set priorities 40 and 10 | probe, evccd, planner | [p/pthread_setschedparam.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pthread_setschedparam.html) |
| `pthread_getschedparam()` | Read priorities back (probe step 6) | probe | [p/pthread_getschedparam.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pthread_getschedparam.html) |
| `ChannelDestroy()`, `ConnectDetach()` | Tear down probe channels and connections | probe | [c/channeldestroy.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channeldestroy.html), [c/connectdetach.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/connectdetach.html) |
| `timer_delete()` | Free the deadline timer | probe, evccd | [t/timer_delete.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timer_delete.html) |
| `SIGEV_UNBLOCK_INIT()` | Event for `TimerTimeout()` (probe steps 3 and 4, bounded receives) | probe | [s/sigevent.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/sigevent.html) |
| `name_close()`, `name_detach()` | Tear down the probe name | probe | [n/name_close.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/n/name_close.html), [n/name_detach.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/n/name_detach.html) |
| `slog2_set_default_buffer()` | Make the probe buffer the default | probe | [s/slog2_set_default_buffer.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/s/slog2_set_default_buffer.html) |
| `procmgr_ability()` | Drop abilities after startup | evccd, cp-hal | [p/procmgr_ability.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/procmgr_ability.html) |
| `devctl()` | `DCMD_EVCC_GET_JOB` and `DCMD_EVCC_SET_PLAN`; `DCMD_CP_SESSION` to cp-hal | planner, evccd | [d/devctl.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/d/devctl.html) |
| `resmgr_io_funcs_t` | Set the `devctl`, `write` and `unblock` handlers | evccd, cp-hal | [r/resmgr_io_funcs_t.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/r/resmgr_io_funcs_t.html) |
| `iofunc_unblock_default()` | Unblock of a client that is not the held planner | evccd | [i/iofunc_unblock_default.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/i/iofunc_unblock_default.html) |
| `iofunc_devctl_default()` | Standard devctl commands before ours | evccd, cp-hal | [i/iofunc_devctl_default.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/i/iofunc_devctl_default.html) |
| `iofunc_write_verify()`, `resmgr_msgread()` | Read the `plug` command written to `/dev/evcc` | evccd | [i/iofunc_write_verify.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/i/iofunc_write_verify.html), [r/resmgr_msgread.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/r/resmgr_msgread.html) |
| `MsgReplyv()` | Deferred `GET_JOB` reply (devctl header plus job) | evccd | [m/msgreplyv.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreplyv.html) |
| `pulse_attach()`, `message_connect()` | Deadline pulse code and the side-channel connection the timer targets | evccd | [p/pulse_attach.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pulse_attach.html), [m/message_connect.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/message_connect.html) |
| `dispatch_context_alloc()`, `dispatch_block()`, `dispatch_handler()` | Resource manager loop | evccd, cp-hal | [d/dispatch_block.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/d/dispatch_block.html) |
| `pthread_condattr_setclock()` | Monotonic waits in the session thread | evccd | [p/pthread_condattr_setclock.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pthread_condattr_setclock.html) |
| `fork()`, `waitpid()`, `kill()` | Probe step 8: kill a REPLY-blocked client | probe | [f/fork.html](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/f/fork.html) |
| `secpolcompile` | Compile `replug.secpol` | build | [secpolcompile](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/s/secpolcompile.html) |
| secpol policy language | `evccd_t`, `planner_t` and `cphal_t` types | `target/qnx/replug.secpol` | [secpol language](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/manual/secpol_language.html) |

Every URL in this table was opened on 2026-11-28 and documents the named
API for QNX SDP 8.0 (build plan task 28). The code in `target/qnx/` was
written against these pages on the Mac and first compiled with `qcc` and run
on a QNX 8.0 guest on 2026-11-30 (`evidence/README.md`).

What the first run on QNX changed:

- `cp_hal` drops its abilities after startup but must keep the io-sock
  ability `network/jailroot`; without it `socket()` fails with `EPERM`.
- A thread that serves messages runs at the sender's priority (QNX priority
  inheritance), so `pidin` shows evccd's and cp_hal's resource manager
  threads at 10 after a priority 10 client and at 40 after the session
  thread or the deadline pulse. evccd's session thread and the deadline
  pulse are fixed at 40; the planner's requests are served at 10.
- The security policy is enforced in the evidence runs. Its rules for the
  three Replug types are what `secpolgenerate` observed on the guest in
  development mode (abilities with `channel_connect` subranges and
  `allow_attach` paths), and the rest of the image's policy was generated
  the same way (`target/qnx/system.secpol`). On the guest, a process of
  type `planner_t` cannot open `/dev/cp0` (`evidence/qnx-secpol.txt`).

Build and image commands (WSL2 on the Windows PC, SDP environment loaded):

- `qcc -Vgcc_ntox86_64` for every target binary (`make qnx`).
- `mkqnximage --type=qemu --arch=x86_64 --secpol=secure --policy=...` for the
  guest, run by QEMU with KVM
  (`docs/windows-runbook.md`, step 4).

## Failure modes

| Failure | What happens | Driver sees |
| --- | --- | --- |
| Planner killed while it waits for a job | The planner is REPLY-blocked on `evccd` and the channel has `_NTO_CHF_UNBLOCK`, so the kernel sends `evccd` an unblock pulse instead of releasing it. `evccd`'s unblock handler answers `MsgError(EINTR)`, clears the waiter, and the planner exits. A restarted planner sends a new `GET_JOB`. Probe step 8 checks this. | Nothing, if no failure is pending. |
| Planner crashes after taking a job | No `SET_PLAN` arrives. The deadline pulse fires at 8.0 s and the table plan is used. | Table retry. |
| Planner hangs mid-call | The deadline pulse fires at 8.0 s. Table plan is used. `evccd` is never blocked, because the planner is the one that blocks. | Table retry, about 3 s later than the normal dwell. |
| Model returns garbage | `plan-json.ts` or `rp_plan_parse` fails. Treated as invalid: table plan. | Table retry. |
| Unsafe plan (bad range, DIN at AC, PnC without TLS) | `rp_check_plan` rejects it. Table plan is used. The verdict is logged. | Table retry. |
| Network down | The client call fails or times out. Planner posts nothing. Deadline fires. | Table retry. |
| Late reply | `SET_PLAN` with an old epoch gets `MsgError(ETIME)`. `slog2` line `AI late, using table`. | Table retry. |
| Model refusal | `stop_reason === "refusal"` is treated as no plan. Deadline fires or the planner reports invalid. | Table retry. |
| Overloaded model | Error returned to the planner; evccd's deadline fires; table plan used. (Server-side fallbacks only retry refusals, not overload or rate-limit errors.) | Table retry. |
| `rp_tool` parse failure (host side) | The scorer and tests treat it as an error and fail loudly. It never turns into a silent pass. | Not applicable (host only). |
| Session budget used up | The gate returns `NO_RETRY_TIME` before planning starts, or the check returns it for a plan whose dwell would cross the budget. | Message to unplug and plug in again. |
| Same failure twice in a row | The gate returns `NO_RETRY_SAME_REASON`. The AI is not asked. | Stop message. |
| Hard exit (welded contactor, isolation loss) | The gate returns `NO_RETRY_HARD_EXIT`. The AI is not asked. | Stop message. |

## What this does not claim

- It does not fix chargers that are out of service. J.D. Power puts those at
  about 60% of failed visits, and no EV-side logic can repair them.
- The simulator is a message-level model, not a certified protocol stack.
  Timeouts in `host/sim/charger.ts` are simulation settings.
- The AI's value is decided only by the live kill check (`make
  killcheck-live`). Fixture results only prove that the harness works.
