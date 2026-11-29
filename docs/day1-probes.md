# Day-1 probes

`probes/replug_probe.c` is a single program that checks, on the real QNX 8.0
kernel, every assumption the design depends on. Run it before writing any
more QNX code. It uses threads inside one process, prints one PASS or FAIL
line per step, and keeps going after a FAIL, so one run shows everything.

Build with `make qnx`. Run in the VM with `/tmp/replug_probe` (see
`docs/windows-runbook.md`, step 8). The exit code is the number of failed
steps.

## Step 1: slog2

**What it does:** calls `slog2_register()` for a buffer set named
`replug_probe` and writes a test line with `slog2f()`.

**PASS:** registration succeeds and the line shows up in `slog2info`.

**WARN, not FAIL:** if registration fails with `ENOENT` (the slog2 service is
not running in this image), the probe prints a warning and continues, and
later steps print to stdout only.

**If it fails:** logs would not reach `slog2info`, which the video and the
evidence use.

**Fallback:** start `slogger2` in the image, or have `evccd` log to stdout and
capture the console instead.

## Step 2: message round trip time

**What it does:** a server thread creates a channel with `ChannelCreate()`, a
client thread connects with `ConnectAttach()`, and sends 1000 small messages
with `MsgSend()`. The server answers each with `MsgReply()`. The probe times
each round trip and reports the median (p50) and the 99th percentile (p99).

**PASS:** all 1000 round trips succeed, and p99 is under 1 ms.

**If it fails:** message passing is far slower than expected in the VM. The
1.0 s margin inside the 4 s dwell still covers it unless p99 is more than a
few milliseconds.

**Fallback:** none needed for correctness. Report the numbers as measured in
a VM, not on hardware.

## Step 3: TimerTimeout with a normal server

**What it does:** a server thread on a channel without `_NTO_CHF_UNBLOCK`
receives a message and never replies. The client arms `TimerTimeout()` for
3.0 s on its `MsgSend()`.

**PASS:** `MsgSend()` returns -1 with `errno == ETIMEDOUT` at about 3.0 s
(within 3.0 s +/- 50 ms).

**If it fails:** the basic kernel timeout does not behave as documented, and
the timing results in step 5 need a second look.

**Fallback:** rely only on the step 5 mechanism, which does not use
`TimerTimeout()`.

## Step 4: TimerTimeout when the server sets _NTO_CHF_UNBLOCK

**What it does:** same as step 3, but the server channel is created with
`_NTO_CHF_UNBLOCK`, and the server ignores the unblock pulse. The probe waits
until 2.0 s past the timeout, then has the server reply so the client is
freed and the probe can finish.

**PASS (the expected result):** the client is still blocked when the
timeout passes, and is only freed by the server's late reply. This shows that
a client-side timeout cannot protect a caller from a server that sets this
flag and does not cooperate.

**If it does not happen** (the client gets `ETIMEDOUT` on time): the kernel
frees the client even here. The design is still correct, but the reason given
in `docs/design.md` for not using `TimerTimeout()` must be rewritten to match
what was measured.

**Fallback:** none needed. The step 5 design works either way.

## Step 5: deadline timer with a late plan

This is the mechanism `evccd` uses.

**What it does:**

1. A "planner" client thread sends a "get job" message. The "evccd" server
   thread receives it and holds the receive ID without replying.
2. The server creates a timer with `timer_create()`, using a `sigevent` set up
   with `SIGEV_PULSE_INIT()` to send a pulse to its own channel. It arms it
   for 3.0 s with `timer_settime()`, then replies to the planner with the job
   and an epoch number.
3. The planner waits 4.0 s (it is "slow"), then sends a "set plan" message
   with the epoch.
4. The deadline pulse arrives first. The server records the time, marks the
   epoch as expired, and prints `AI late, using table` (and logs it with
   slog2).
5. When the late "set plan" arrives, the server answers with
   `MsgError(ETIME)`. The planner checks it got -1 with `errno == ETIME`.
6. A second round uses a fast planner (0.5 s). Its plan must be accepted and
   the timer disarmed.

**PASS:** the pulse arrives at 3.0 s +/- 50 ms, `AI late, using table` is
printed, the late plan gets `ETIME`, and the fast plan is accepted with no
pulse afterward.

**If it fails:** the deadline is the core of the design. A late pulse (more
than 50 ms off) means timer resolution or VM scheduling is worse than
expected.

**Fallback:** lower the budget to 2.5 s to keep a 1.5 s margin in the 4 s
dwell, and report the measured jitter. If pulses do not arrive at all, switch
the timer event to `SIGEV_SIGNAL` with a dedicated signal thread, and record
the change in the design doc.

## Step 6: thread priorities

**What it does:** sets the server thread to priority 40 and the client thread
to priority 10 with `pthread_setschedparam()`, then reads them back with
`pthread_getschedparam()`.

**PASS:** both read back as set. Root in the VM can set priority 40.

**If it fails:** usually a permissions issue (the process lacks the ability
to raise priority).

**Fallback:** run `evccd` as root in the demo, or use `procmgr_ability()` to
grant only the priority ability, and note it. Lower priorities (for example
20 and 10) keep the same order, which is what matters.

## Step 7: name lookup

**What it does:** the server registers `replug_probe` with `name_attach()`,
and the client finds it with `name_open()` and sends one message.

**PASS:** the lookup and the message both succeed.

**If it fails:** name lookup is not available in this image.

**Fallback:** none needed for the product. `evccd` registers a path with
`resmgr_attach()`, and the planner opens `/dev/evcc` with `open()`. This step
is only a backup path for the probe itself.

## Reading the results

| Steps that fail | What to do |
| --- | --- |
| None | Build `evccd` as designed. |
| 1 only | Fix logging, carry on. |
| 2, 3, or 6 | Note the numbers or permissions, carry on. |
| 4 behaves the other way | Update the design doc text, carry on. |
| 5 | Stop. Apply the step 5 fallback and rerun before writing `evccd`. |
| 7 only | Ignore for the product. |

Save the full output to `evidence/probe-output.txt` either way.
