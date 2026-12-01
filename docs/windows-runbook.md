# Windows runbook

This is the Windows phase, step by step. The Mac phase has already produced
all source, tests, docs, and the scorer. On Windows we only install, build,
run, and capture evidence.

Lines marked **verify on day 1** are commands or paths we have not yet run on
this PC. Check them first and fix this file if they differ.

## Where things run (set on 2026-11-30)

The Windows PC has three places to run things, and each step below names
one:

- **WSL** (Ubuntu 26.04 in WSL2): the QNX SDP, `make test`, `make qnx`,
  `ssh` and `scp` to the guest. Work in a Linux path (a clone under `~/qnx/`
  or `/srv/qnx/`), not under `/mnt/c`.
- **Plain Windows** (PowerShell or Git Bash): VMware, and the two host
  programs the guest talks to, the charger simulator and the planner bridge.
  Plain Windows has Node but no C compiler and no make, so `make test` does
  not run there (measured: `evidence/host-gate-windows.txt`).
- **The QNX guest** in VMware.

What is already checked on this PC, without QNX (see `evidence/README.md`,
"Host gate on three machines"): the full gate in WSL, and the simulator and
bridge on plain Windows answering the Linux twin in WSL over TCP
(`scripts/twin-crosshost.sh`, `evidence/crosshost-twin.txt`).

## 0. What you need

- The Windows PC, with virtualization turned on in the BIOS.
- A myQNX account with the free QNX SDP 8.0 license (non-commercial).
- VMware Workstation (17 or newer runs beside WSL2).
- WSL2 Ubuntu with `build-essential`, `git`, `make`, `openssh-client`
  (installed).
- **In WSL, a nodejs.org build of Node 23.6 or newer.** Ubuntu's own
  `nodejs` package (22.22.1) is built without TypeScript support and cannot
  run the host code at all (`ERR_NO_TYPESCRIPT`). Node 24.23.0 is unpacked
  in `/opt/node-v24.23.0-linux-x64`; put it first on `PATH`:

  ```
  export PATH=/opt/node-v24.23.0-linux-x64/bin:$PATH
  ```

- On plain Windows, Node 22.11.0 is enough for the simulator and the bridge,
  with one setting (Node older than 23.6 needs it to run `.ts` files):

  ```
  $env:NODE_OPTIONS = "--experimental-strip-types"     # PowerShell
  export NODE_OPTIONS=--experimental-strip-types        # Git Bash
  ```

- No API key. The latency run and the live kill check were done on the Mac
  on 2026-11-29 (step 11) and are not repeated.

## 1. Install QNX SDP 8.0

1. In WSL, download and run QNX Software Center for Linux from the myQNX
   site (the window opens through WSLg). Arvind signs in.
2. Add the SDP 8.0 license key and install **QNX SDP 8.0** with the x86_64
   target into `~/qnx800`.
3. Only if the Linux installer fails: install on plain Windows into
   `C:\qnx800` and use `qnxsdp-env.bat` in step 2. Then `make qnx` needs a
   `make` and a POSIX shell in that window (**verify on day 1**).

Never copy SDK headers, libraries, images, or license files into the repo.
`.gitignore` already ignores `qnx800/`, `qnxsdp-env.*`, `*.ifs`, `*.vmdk`,
`*.vmx`, and `*.qnxlicense`.

## 2. Load the SDP environment

In every WSL shell used for a build:

```
source ~/qnx800/qnxsdp-env.sh
qcc -V
```

Acceptance: the list includes `gcc_ntox86_64`. (**verify on day 1**: the
script name, and that it sets `QNX_HOST` and `QNX_TARGET`.)

## 3. Get the repo and run the host gate

In WSL, clone to a Linux path and run the gate:

```
git clone https://github.com/ArvindVivek/replug-qnx.git ~/qnx/replug-qnx
cd ~/qnx/replug-qnx
npm install --no-audit --no-fund
make test
```

Acceptance: C core 183/183, C evcc 289/289, TypeScript 52/52, fixture kill
check PASS. This was run on 2026-11-30 (five runs, all green,
`evidence/host-gate-wsl.txt`). To capture it again:
`scripts/host-gate.sh 5 > evidence/host-gate-wsl.txt`.

On plain Windows the repo is the checkout that is already there. Only
`npm install` is needed in it, for the simulator and the bridge.

## 4. Build the VMware image

The base image is shared with the other entries and is built once (planning
repo, `docs/11-windows-handoff.md`, section B). If it already exists, take
the Replug snapshot of it and skip to step 5. Otherwise, in WSL with the SDP
environment loaded, in an empty folder outside the repo that VMware on
Windows can also open:

```
mkdir -p /mnt/c/qnx/vm/base && cd /mnt/c/qnx/vm/base
mkqnximage --type=vmware --arch=x86_64 --build
```

Acceptance: the output folder contains a `.vmx` file
(**verify on day 1** for the exact output path and the extra options the
handoff asks for: 2 CPUs, an ssh key, no secure procfs; run
`mkqnximage --help` first, and check that it can build under `/mnt/c`).

## 5. Boot the VM

1. Open VMware Workstation and choose **Open a Virtual Machine**.
2. Pick the `.vmx` file from step 4 and start it.
3. Log in on the console and find the IP address:

```
ifconfig
```

4. From WSL, connect (**verify on day 1** that WSL2 can reach the guest's
   address; if it cannot, use `ssh` and `scp` from Git Bash on plain Windows
   for this and every later step, with the binaries copied out of WSL):

```
ssh root@<vm-ip>
uname -a
```

Acceptance: `uname -a` reports QNX 8.0 on x86_64. The default user names and
passwords come from `mkqnximage` (**verify on day 1**).

## 6. Cross-build

In the WSL shell with the SDP environment, in the repo folder:

```
make qnx
secpolcompile -o build/qnx/replug.secpol.bin target/qnx/replug.secpol
```

Acceptance: `build/qnx/` holds `rp_tool`, `replug_probe`, `evccd`,
`planner` and `cp_hal`. This is the first real compile of the three QNX
programs: on the Mac they were only syntax-checked against stub headers. Fix
any compile error against the SDP headers, then rerun `make test` in WSL
before going on. `secpolcompile` must report no errors (**verify on day 1**:
its exact options, with `secpolcompile -h`). The names to look at first if
something fails, because the Mac stub headers could not confirm them: the
`socket_t` and `slogger2_t` secpol types, `PROCMGR_AID_EOL` and
`_DEVCTL_DATA`.

## 7. Copy binaries to the VM

From WSL in the repo folder:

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

Acceptance: `diff` prints nothing. `evidence/host-rows.txt` was already
captured in WSL on 2026-11-30 (74 lines); the third command only refreshes
it. (Context fixture paths depend on the final test layout; **verify on
day 1**.)

## 10. Run the daemons and the simulator

On plain Windows, in two Git Bash windows in the repo folder, with
`NODE_OPTIONS=--experimental-strip-types` set in each (step 0), start the
charger simulator (V2GTP over TCP, text bodies, payload type 0xA002) and the
planner bridge (the host end of the planner relay; fixture mode needs no
key). Neither needs a C binary, so both run without WSL:

```
node --disable-warning=ExperimentalWarning host/sim/secc-server.ts --fault F01 --host 0.0.0.0
node --disable-warning=ExperimentalWarning host/bridge/planner-bridge.ts --mode fixture --case F01 --host 0.0.0.0
```

Allow ports 15118 and 15119 through Windows Firewall if asked. Before
involving the guest, check both programs from WSL with the Linux twin:

```
make build/evcc_demo
scripts/twin-crosshost.sh
```

It must end with `SAME as the all-loopback replay.ts run` (it did on
2026-11-30, `evidence/crosshost-twin.txt`). That covers the programs, the
ports and the firewall for WSL. The guest reaches Windows over a different
network (VMware's), so the firewall may still ask once more.

`<windows-ip>` below is the address of the Windows PC on the guest's VMware
network (with NAT networking, the "VMware Network Adapter VMnet8" address
in `ipconfig`; **verify on day 1**).

Write the evccd config for the same case and copy it to the VM (from WSL):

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

**Done on the Mac on 2026-11-29; do not repeat it on Windows.** Both
evidence files are committed (PASS, Opus at 8000 ms). The commands are kept
here only in case Arvind asks for a rerun; they spend money.

The latency run and the live kill check are not QNX steps.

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
