# Windows runbook

How to build Replug for QNX, run it on a QNX 8.0 guest and capture the
evidence, on the Windows PC. Every command here was run on 2026-11-30 unless
a line says otherwise.

## Where things run

Everything runs inside WSL2 (Ubuntu 26.04) on Windows 11. Nothing needs
plain Windows.

- **WSL** holds the QNX SDP 8.0 (`~/qnx800`), the repo (`~/qnx/replug-qnx`),
  the builds, and the two host programs the guest talks to: the charger
  simulator and the planner bridge.
- **The QNX guest** is a QNX 8.0 x86_64 image made by `mkqnximage`, run by
  QEMU 10.2 with KVM inside WSL. WSL2 is itself a Hyper-V guest, so KVM is
  nested under Hyper-V. Every timing number is from that setup, not from car
  hardware.
- VMware is not used. It could not boot QNX on this PC while Hyper-V is on,
  and it has been removed.

Networking is QEMU user mode: the guest reaches WSL at `10.0.2.2`, and WSL
reaches the guest only through forwarded ports (ssh on `127.0.0.1:2305`).
The simulator and the bridge listen on `127.0.0.1` in WSL (ports 15118 and
15119), which is where `10.0.2.2` leads.

The planner bridge runs in **replay mode** and makes no model call: see
"Replay mode" below. The live model runs were done once on the Mac on
2026-11-29, and once against this guest on 2026-11-30 (step 12).

## 0. What you need

- WSL2 Ubuntu with `build-essential`, `git`, `make`, `openssh-client`,
  `qemu-system-x86`, and membership of the `kvm` group.
- A myQNX account with the free QNX SDP 8.0 license, and the SDP installed in
  `~/qnx800` (QNX Software Center for Linux; Arvind signs in).
- A nodejs.org build of Node 23.6 or newer first on `PATH`. Ubuntu's own
  `nodejs` package cannot run TypeScript files. This PC has Node 24.23.0 in
  `/opt/node-v24.23.0-linux-x64`:

  ```
  export PATH=/opt/node-v24.23.0-linux-x64/bin:$PATH
  ```

- `~/bin/qnx-guest.sh`, the guest launcher from the planning repo (its
  header explains every command). Step 4 gives the plain commands it wraps.
- No API key.

Never copy SDK headers, libraries, images or license files into the repo.
`.gitignore` ignores `qnx800/`, `qnxsdp-env.*`, `*.ifs`, `*.vmdk`, `*.vmx`,
`*.qnxlicense` and `output/`.

## 1. Load the SDP environment

In every WSL shell used for a build:

```
source ~/qnx800/qnxsdp-env.sh
qcc -V
```

The list must include `gcc_ntox86_64`.

## 2. Get the repo and run the host gate

```
git clone https://github.com/ArvindVivek/replug-qnx.git ~/qnx/replug-qnx
cd ~/qnx/replug-qnx
npm install --no-audit --no-fund
make test
```

Acceptance: C core 183/183, C evcc 289/289, TypeScript 53/53, fixture kill
check PASS. To capture it: `scripts/host-gate.sh 5 > evidence/host-gate-wsl.txt`.
`host-gate.sh` starts with `make clean`, which also removes `build/qnx`, so
run step 3 again after it.

## 3. Cross-build

With the SDP environment loaded, in the repo:

```
make qnx
make build/rp_tool build/evcc_demo
```

`make qnx` leaves in `build/qnx/`: `rp_tool`, `replug_probe`, `evccd`,
`planner`, `cp_hal`, the two C test programs `test_core` and `test_evcc`,
`replug-full.secpol` (the security policy the guest image is built with:
`target/qnx/system.secpol` followed by `target/qnx/replug.secpol`) and
`replug.secpol.bin` (the same policy compiled by `secpolcompile`; it must
report no errors). The second line builds the host tools the
comparison needs.

## 4. Build and boot the guest

```
~/bin/qnx-guest.sh build replug-qnx --secpol=secure --policy=$PWD/build/qnx/replug-full.secpol
~/bin/qnx-guest.sh start replug-qnx 2305
~/bin/qnx-guest.sh ssh replug-qnx uname -a
```

Acceptance: `QNX replug-qnx 8.0.0 ... x86pc x86_64`. The image lives in
`~/qnx-vm/replug-qnx`, outside the repo. What the launcher runs:

```
mkqnximage --noprompt --type=qemu --arch=x86_64 --cpu=2 --ram=1G \
  --secure-procfs=no --graphics=no --hostname=replug-qnx --ssh-ident=$HOME/.ssh/id_ed25519.pub \
  --secpol=secure --policy=<repo>/build/qnx/replug-full.secpol
qemu-system-x86_64 -smp 2 -enable-kvm -cpu host -m 1G \
  -drive file=output/disk-qemu,format=raw,if=ide,id=drv0 \
  -netdev user,id=net0,hostfwd=tcp:127.0.0.1:2305-:22 -device virtio-net-pci,netdev=net0 \
  -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
  -kernel output/ifs.bin -display none -serial file:output/console.log -daemonize
```

Guest facts: `/` is a read-only image; `/data` is writable (63 MB) and
`/var` and `/tmp` are links into it. The binaries go in `/data/replug`, the
config in `/var/evcc/evcc.conf` and the charger history in
`/var/evcc/chargers/`. The image is built with the security policy compiled in
(`/proc/boot/secpol.bin`) and enforced from boot; `secpol -Q` prints its
id. See "Security policy" below.

Stop the guest with `~/bin/qnx-guest.sh stop replug-qnx`.

## 5. Copy the binaries

```
scripts/qnx-run.sh push
```

`scripts/qnx-run.sh` is the one tool for everything below; its header lists
the commands and the environment variables (ssh port, host address, ports).

## 6. Day-1 probe

```
scripts/qnx-run.sh probe
```

Acceptance: 8 steps, each PASS, or each FAIL handled as described in
`docs/day1-probes.md`.

## 7. The core and the unit tests on QNX

```
scripts/qnx-run.sh core
scripts/qnx-run.sh unit
```

`core` runs `rp_tool rows` and 144 `table`, `check` and `decide` commands
over the 18 corpus contexts on QNX and on the host and compares the output
byte for byte. `unit` runs the two C test programs on the guest; the counts
must be 183/183 and 289/289, the same as on the host.

## 8. One case end to end

```
scripts/qnx-run.sh case F01
```

This starts the simulator and the bridge for the case in WSL, writes the
config and the charger history on the guest, starts `cp_hal`, `evccd` and
`planner` there, plugs in (`echo plug > /dev/evcc`), waits for evccd's
`RESULT` line, and prints the `slog2info` lines of the three programs. It
then runs the host twin (`node host/demo/replay.ts --case F01 --bridge-mode
replay`) and compares: the evccd lines, the history lines and the `RESULT`
line must be the same. It ends with `SAME: ... lines match the host twin`.

By hand, the guest side is:

```
cd /data/replug
./cp_hal --sim-host 10.0.2.2 &
./evccd -c /var/evcc/evcc.conf &
./planner --host 10.0.2.2 &
ls -l /dev/evcc /dev/cp0
echo plug > /dev/evcc
slog2info -b cp_hal; slog2info -b evccd; slog2info -b planner
```

`scripts/qnx-run.sh start F01` does the same and leaves everything running;
`scripts/qnx-run.sh stop` stops it. slogger2 keeps the log buffers of
programs that have exited, so a plain `slog2info -b evccd` also shows
earlier runs; the script prints only the current one.

## 9. All 18 corpus cases

```
scripts/qnx-run.sh all
```

Runs F01 to F10, C01 to C04 and S01 to S04 the same way and prints one row
per case, then the totals. About 5 minutes.

## 10. Deadline demo

```
scripts/qnx-run.sh deadline 10
```

Runs F01 with `planner --delay-ms 10000` ten times. The delay is longer than
the largest deadline evccd accepts (9000 ms), so the plan is late at any
setting. Acceptance, per run: the log shows `AI late, using table`, then
`decision 1: source=TABLE`, and the planner's late post is refused (`plan 1
late: evccd used the table`). The deadline error is the time from `job 1
ready` to `AI late, using table`, minus 8000 ms, read from the slog2
timestamps (1 ms resolution).

## 11. Killed planner

```
scripts/qnx-run.sh kill
```

Kills a planner that is REPLY-blocked in `DCMD_EVCC_GET_JOB` with SIGKILL.
Acceptance: `pidin` no longer lists it, evccd logs `planner unblocked:
EINTR`, and a new planner then carries F01 to `RESULT source=AI ok=1`.

## Security policy

The guest enforces `build/qnx/replug-full.secpol`. The scripts start the
three programs with `on -T cphal_t`, `on -T evccd_t` and `on -T planner_t`
(`REPLUG_SECPOL=0` turns that off for an image built without a policy).

```
scripts/qnx-run.sh secpol
```

Acceptance: `on -T planner_t cat /dev/evcc` exits 0, `on -T planner_t cat
/dev/cp0` prints `Operation not permitted`, `cp_hal` started as `evccd_t`
or `planner_t` cannot attach `/dev/cp0`, and F01 under the three types
matches the host twin. The output is `evidence/qnx-secpol.txt`.

How the policy was made, in case the image or the programs change:

1. Build the image with `--secpol=develop` instead of the two options
   above, boot it, push the binaries, and run everything once
   (`scripts/qnx-evidence.sh 1`, `scripts/qnx-clips.sh`). In this mode
   `secpolgenerate` records what every type does and denies nothing.
2. Copy `/dev/secpolgenerate/policy` from the guest. The sections for
   `cphal_t`, `evccd_t` and `planner_t` are `target/qnx/replug.secpol`; the
   rest is `target/qnx/system.secpol`. `/dev/secpolgenerate/errors` lists
   anything the generator could not express.
3. `make qnx`, rebuild the image with `--secpol=secure --policy=...`, and
   run step 13 again. Anything the develop run did not exercise is denied,
   including for the root ssh login (type `user_root_t`).

## 12. Live model runs

**Done on the Mac on 2026-11-29.** `evidence/latency-live.json` and
`evidence/killcheck-live.json` are committed (PASS, `claude-opus-5-5` at
8000 ms). The commands spend money and need `ANTHROPIC_API_KEY`; they are
kept here only in case Arvind asks for a rerun:

```
make latency-live       # 30 live calls per model
make killcheck-live     # the 18 cases once
```

**The live pass against the QNX guest** is one command. It makes one model
call per fault (10 calls, same model and 8000 ms deadline), so it spends
money. **Done on 2026-11-30** under the owner's standing approval for live
AI; 10 of 10 faults ended charging. Do not repeat it without a reason:

```
scripts/qnx-run.sh live > evidence/qnx-live.txt
```

The bridge runs in live mode, the QNX planner relays each plan to evccd,
and the bridge saves each plan's text and latency in
`evidence/qnx-live-plans.json`. From then on replay mode sends those saved
plans instead of the reference plans. To pass the key from the Windows user
environment without printing it, run this in PowerShell:

```
$env:ANTHROPIC_API_KEY = [Environment]::GetEnvironmentVariable('ANTHROPIC_API_KEY','User')
$env:WSLENV = 'ANTHROPIC_API_KEY'
wsl -d Ubuntu -u arvind -- bash -lc 'cd ~/qnx/replug-qnx && PATH=/opt/node-v24.23.0-linux-x64/bin:$PATH scripts/qnx-run.sh live > evidence/qnx-live.txt; tail -20 evidence/qnx-live.txt'
```

Never paste the key into a file in the repo.

## Replay mode

`node host/bridge/planner-bridge.ts --mode replay --case <id>` answers the
QNX planner without calling a model:

- For a fault or control case it sends the reference plan from
  `tests/fixtures/ai/<id>.json`, after waiting the latency the live run
  measured for that case (`evidence/killcheck-live.json`,
  `reports[].ai.latencyMs`). The live run saved each reply's latency,
  verdict and reason, but not the plan text, so the plan is the hand-written
  reference plan, not the model's own words.
- If `evidence/qnx-live-plans.json` has the case (written by
  `scripts/qnx-run.sh live`, step 12), it sends that saved plan after that
  run's latency instead. Each evidence header says which of the two a run
  used.
- For a safety case it sends the plan the scorer injects (`corpus.ts`,
  `injectAi`): at once for S03, 10 s late for S04. S01 and S02 are hard
  stops, so the bridge is never asked.

So the replayed QNX runs show the QNX side (the relay, the deadline, the
checks, the retry) against the model's recorded plans and timing. Only
`evidence/qnx-live.txt` shows the model answering during the run.

## 13. Capture all the evidence

```
scripts/qnx-evidence.sh 10
node scripts/media-data.mjs
```

The first line reruns steps 6 to 11 and writes every QNX file listed in
`evidence/README.md`; it prints `ok` or `FAIL` per file. The second line
rebuilds the chart data in `media/` from those files.

### The final run on a quiet machine

The numbers committed on 2026-12-01 are from this quiet run; the ones from 2026-11-30 were development numbers, with eight or nine
other QEMU guests and their builds running on this PC. Each evidence file
says so in its header (`other QEMU guests running on this machine`, and the
load average). For the numbers that go in the submission, rerun with only
this guest up:

```
~/bin/qnx-guest.sh status                      # every other guest must say "stopped"
~/bin/qnx-guest.sh start replug-qnx 2305       # if it is not running
cd ~/qnx/replug-qnx
export PATH=/opt/node-v24.23.0-linux-x64/bin:$PATH
( source ~/qnx800/qnxsdp-env.sh && make qnx ) && make build/rp_tool build/evcc_demo
scripts/qnx-run.sh push
scripts/qnx-evidence.sh 10
node scripts/media-data.mjs
git diff --stat evidence media
```

Then check that the headers say `other QEMU guests running on this machine:
0`, update the numbers quoted in `README.md`, `docs/SUBMISSION.md` and
`docs/voiceover-script.md` if they moved (`evidence/README.md` says where
each one is read from), and commit.

## 14. Clips for the video

The terminal recordings in `video/clips/` are made with asciinema 2.4
(`sudo apt install asciinema`), with the guest up and the binaries pushed:

```
scripts/qnx-clips.sh            # all seven clips, about 4 minutes
scripts/qnx-clips.sh deadline   # one flow: start, f01, deadline, safety, kill, probe or secpol
```

Each clip is one flow of `scripts/qnx-demo.sh`, saved as a `.cast` and as a
plain-text transcript. `scripts/qnx-demo.sh` prints each command it runs on
the guest and the real output, and follows the log live with `slog2info
-w`; run it directly to watch a flow without recording. Play a clip with
`asciinema play video/clips/02-f01-retry.cast`. To turn one into video for
the edit, play it in a terminal at 18 pt or larger and screen-record it, or
convert it with `agg` (asciinema's GIF tool; not installed here).

## 15. Submit (Arvind)

`docs/SUBMISSION.md` has every Devpost field ready to paste,
`docs/YOUTUBE.md` has the upload sheet and the record-and-build steps, and
`docs/voiceover-script.md` is the narration. The film is built with the recorded voice
(2026-12-14, macOS, 2:51.9, 60.2 % on the take); upload
the video (Public), put its link in the form, and submit on
Devpost before 2026-12-15, 2:00 pm ET.

Boot the raw disk file, not `disk-qemu.vmdk`. QEMU's vmdk driver appends a `parentCID=` line to the 512-byte
descriptor at every start; after about 19 starts the extent line is cut off and the guest boots with no disk
("cannot mount /boot, /system, /data"). The disk data is untouched. Found and verified on 2026-12-01 (budgetd,
`evidence/defects/io_sock_core_on_shutdown.txt`).
