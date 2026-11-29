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

Acceptance: `build/qnx/rp_tool` and `build/qnx/replug_probe` exist (plus the
daemons once tasks 20 to 24 of the build plan are done).

## 7. Copy binaries to the VM

From Git Bash in the repo folder:

```
scp build/qnx/rp_tool build/qnx/replug_probe root@<vm-ip>:/tmp/
```

## 8. Run the day-1 probe

```
ssh root@<vm-ip>
/tmp/replug_probe
```

Acceptance: 7 steps, each printing PASS, or each FAIL handled as described in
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

On the VM (once the daemons are built):

```
/tmp/cp_hal &
/tmp/evccd &
/tmp/planner --host <windows-ip> &
ls /dev/evcc /dev/cp0
```

On Windows, start the SECC simulator, which speaks V2GTP over TCP with payload
type 0xA001 and JSON bodies (**verify on day 1** the exact script name and
flags once `host/sim/secc-server.ts` has its command-line entry):

```
node --disable-warning=ExperimentalWarning host/sim/secc-server.ts
```

Acceptance: one corpus case runs end to end, and `slog2info` on the VM shows
the decision source and the retry result. Allow the simulator port through
Windows Firewall when asked.

## 11. Live kill check

In Git Bash in the repo folder:

```
export ANTHROPIC_API_KEY=<key>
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

Start the planner with an artificial delay longer than 3.0 s (flag to be
defined in task 21), trigger one failure, then:

```
ssh root@<vm-ip> slog2info
```

Acceptance: the log shows `AI late, using table` and the table plan was used.

## 13. Evidence to save

All of these go in `evidence/` (raw captures go in `evidence/raw/`, which is
ignored by git):

| File | From step |
| --- | --- |
| `probe-output.txt` | 8 |
| `probe-slog2.txt` | 8 |
| `qnx-rows.txt`, `host-rows.txt` | 9 |
| `demo-slog2.txt` | 10 |
| `killcheck-live.json` | 11 |
| `deadline-slog2.txt` | 12 |
| Screenshots of the VM console and the simulator | 8 to 12 |
| Video takes for every `[LIVE]` shot in `docs/video-script.md` | 8 to 12 |

## 14. Submit

Fill every `[FILL FROM evidence/]` gap in `docs/submission-form.md` from the
files above, upload the video, and submit on Devpost before
2026-12-15, 2:00 pm ET.
