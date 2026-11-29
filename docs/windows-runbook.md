# Windows runbook

This is the Windows phase, step by step. The Mac phase has already produced
all source, tests, docs, and the scorer. On Windows we only install, build,
run, and capture evidence.

Lines marked **verify on day 1** are commands or paths we have not yet run on
this PC. Check them first and fix this file if they differ.

## 0. What you need

- The Windows PC, with virtualization turned on in the BIOS.
- A myQNX account with the free QNX SDP 8.0 license (non-commercial).
- VMware Workstation Player (free for personal use).
- Git for Windows (it includes Git Bash, `ssh`, and `scp`).
- Node.js 23.6 or newer, and GNU make (the SDP ships a `make`; **verify on
  day 1** that it is on `PATH` after loading the SDP environment).
- An `ANTHROPIC_API_KEY` for the live kill check only.

## 1. Install QNX SDP 8.0

1. Download and install QNX Software Center from the myQNX site.
2. Sign in, add the SDP 8.0 license key, and install **QNX SDP 8.0** with the
   x86_64 target.
3. Note the install folder, for example `C:\Users\<you>\qnx800`
   (**verify on day 1**).

Never copy SDK headers, libraries, images, or license files into the repo.
`.gitignore` already ignores `qnx800/`, `qnxsdp-env.*`, `*.ifs`, `*.vmdk`,
`*.vmx`, and `*.qnxlicense`.

## 2. Load the SDP environment

Open a Command Prompt and run the environment script from the SDP folder:

```
C:\Users\<you>\qnx800\qnxsdp-env.bat
```

Check that the compiler is found:

```
qcc -V
```

Acceptance: the list includes `gcc_ntox86_64`.

Run every later build command from this same window, or from a Git Bash
started from it, so the environment carries over (**verify on day 1** that
Git Bash inherits `QNX_HOST` and `QNX_TARGET`).

## 3. Get the repo onto Windows

Copy the repo folder from the Mac (USB drive or a local file share). Do not
add a git remote. Then, in the repo folder:

```
npm install --no-audit --no-fund
make test
```

Acceptance: `make test` gives the same counts as on the Mac. This proves the
host side works on Windows before QNX is involved. If `make test` fails only
on the C build because there is no host `cc`, that is fine; `make ts-test`
and `make killcheck` still need to pass (**verify on day 1**).

## 4. Build the VMware image

Make an empty working folder outside the repo, then:

```
mkdir C:\replug-vm
cd C:\replug-vm
mkqnximage --type=vmware --arch=x86_64 --build
```

Acceptance: the output folder contains a `.vmx` file
(**verify on day 1** for the exact output path and any extra options, such as
`--ssh-ident` for SSH keys; run `mkqnximage --help` first).

## 5. Boot the VM

1. Open VMware Workstation Player and choose **Open a Virtual Machine**.
2. Pick the `.vmx` file from step 4 and start it.
3. Log in on the console and find the IP address:

```
ifconfig
```

4. From Git Bash on Windows, connect:

```
ssh root@<vm-ip>
uname -a
```

Acceptance: `uname -a` reports QNX 8.0 on x86_64. The default user names and
passwords come from `mkqnximage` (**verify on day 1**).

## 6. Cross-build

Back in the SDP command window, in the repo folder:

```
make qnx
```

Acceptance: `build/qnx/` holds `rp_tool`, `replug_probe`, `evccd`,
`planner` and `cp_hal`. This is the first real compile of the three QNX
programs: on the Mac they were only syntax-checked against stub headers. Fix
any compile error against the SDP headers, then rerun `make test` on the
Mac side before going on.

## 7. Copy binaries to the VM

From Git Bash in the repo folder:

```
scp build/qnx/rp_tool build/qnx/replug_probe build/qnx/evccd build/qnx/planner build/qnx/cp_hal root@<vm-ip>:/tmp/
```

## 8. Run the day-1 probe

```
ssh root@<vm-ip>
/tmp/replug_probe
```

Acceptance: 8 steps, each printing PASS, or each FAIL handled as described in
`docs/day1-probes.md`. Save the full output:

```
ssh root@<vm-ip> /tmp/replug_probe > evidence/probe-output.txt
```

Then save the system log lines:

```
ssh root@<vm-ip> slog2info > evidence/probe-slog2.txt
```

## 9. Check that the core behaves the same on QNX

```
scp -r tests/fixtures root@<vm-ip>:/tmp/fixtures
ssh root@<vm-ip> /tmp/rp_tool rows > evidence/qnx-rows.txt
build/rp_tool rows > evidence/host-rows.txt
diff evidence/qnx-rows.txt evidence/host-rows.txt
```

Acceptance: `diff` prints nothing. (Context fixture paths depend on the final
test layout; **verify on day 1**.)

## 10. Run the daemons and the simulator

On Windows, in two Git Bash windows in the repo folder, start the charger
simulator (V2GTP over TCP, text bodies, payload type 0xA002) and the planner
bridge (the host end of the planner relay; fixture mode needs no key):

```
node --disable-warning=ExperimentalWarning host/sim/secc-server.ts --fault F01 --host 0.0.0.0
node --disable-warning=ExperimentalWarning host/bridge/planner-bridge.ts --mode fixture --case F01 --host 0.0.0.0
```

Allow ports 15118 and 15119 through Windows Firewall when asked. Write the
evccd config for the same case and copy it to the VM:

```
node --disable-warning=ExperimentalWarning host/demo/replay.ts --case F01 --emit-config > evidence/raw/evcc-F01.conf
ssh root@<vm-ip> mkdir -p /var/evcc/chargers
scp evidence/raw/evcc-F01.conf root@<vm-ip>:/var/evcc/evcc.conf
```

On the VM, start the three programs in this order, then plug in:

```
/tmp/cp_hal --sim-host <windows-ip> &
/tmp/evccd -c /var/evcc/evcc.conf &
/tmp/planner --host <windows-ip> &
ls /dev/evcc /dev/cp0
echo plug > /dev/evcc
slog2info > /tmp/demo-slog2.txt
```

Acceptance: `slog2info` shows the same lines as the Mac run of
`node host/demo/replay.ts --case F01` (the `attempt`, `decision 1:
source=AI`, and `attempt 2 ok` lines), and the retry starts about 5 s after
the failure (the dwell, which the Mac twin does not sleep). Save the log:
`scp root@<vm-ip>:/tmp/demo-slog2.txt evidence/`.

Also kill a waiting planner once (`kill -9 <planner pid>` while no failure
is pending) and check with `pidin` that it is gone and `slog2info` shows
`planner unblocked: EINTR`; then start a new planner.

## 11. Live kill check

The latency run and the live kill check are not QNX steps; they can run on
the Mac too (build plan Day 0) if the key is allowed there.

First the latency run (30 live calls per model, about 60 calls in all):

```
export ANTHROPIC_API_KEY=<key>
make latency-live
```

It writes `evidence/latency-live.json` and prints p50 and p95 per model and
the chosen model and deadline (rule in `docs/build-plan.md`, Day 0). The
Mac run on 2026-11-29 chose Opus at 8000 ms, and that is now the default in
evcc.h, `replay.ts` and the scorer. If this run chooses differently, set it
before the kill check:
`export REPLUG_MODEL=<model>` and `export REPLUG_DEADLINE_MS=<ms>` (the
scorer then judges against that deadline), and put `deadline_ms=<ms>` in the
evcc config (`replay.ts --emit-config --deadline-ms <ms>`). Then:

```
make killcheck-live
```

To try the faster model:

```
export REPLUG_MODEL=claude-haiku-5-5
make killcheck-live
```

Acceptance: `evidence/killcheck-live.json` is written and the kill check line
is recorded as it came out, pass or fail. Never paste the key into a file in
the repo.

## 12. Deadline demo

Restart the planner with a delay longer than the deadline, then plug in
again:

```
slay planner
/tmp/planner --host <windows-ip> --delay-ms 10000 &
echo plug > /dev/evcc
slog2info > /tmp/deadline-slog2.txt
```

Acceptance: the log shows `AI late, using table`, then `decision <e>:
source=TABLE`, and the planner's late post is refused (`plan <e> late:
evccd used the table`). The slog2 timestamps of `job <e> ready` and `AI
late, using table` give the deadline accuracy; report it against our own
bound (how far from the configured `deadline_ms`, 8000 ms by default), and
say it was measured in a VMware guest. The 10000 ms delay is longer than
the largest deadline evccd accepts (9000 ms), so the plan is late at any
setting.
Save it: `scp root@<vm-ip>:/tmp/deadline-slog2.txt evidence/`.

## 13. Evidence to save

All of these go in `evidence/` (raw captures go in `evidence/raw/`, which is
ignored by git):

| File | From step |
| --- | --- |
| `probe-output.txt` | 8 |
| `probe-slog2.txt` | 8 |
| `qnx-rows.txt`, `host-rows.txt` | 9 |
| `demo-slog2.txt` | 10 |
| `latency-live.json` | 11 |
| `killcheck-live.json` | 11 |
| `deadline-slog2.txt` | 12 |
| Screenshots of the VM console and the simulator | 8 to 12 |
| Video takes for every `[LIVE]` shot in `docs/video-script.md` | 8 to 12 |

## 14. Submit

Fill every `[FILL FROM evidence/<file>]` gap in `docs/submission-form.md`
from the named file (`evidence/README.md` says which value), upload the
video, and submit on Devpost before
2026-12-15, 2:00 pm ET.
