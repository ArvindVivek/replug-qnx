# Submission: Replug (YouTube and Devpost)

QNX Global Hackathon 2026, category **Automotive & Mobility**. Deadline: 2026-12-15, 2:00 PM ET.
Copy each field into the Devpost form as is. Every number comes from `evidence/` (`evidence/README.md` says which
file each one is read from); the QNX timings are from the quiet-machine run of 2026-12-01.

Everything to upload is in this folder, `/Users/arvind/Documents/Hackathons/QNX Global Hackathon 2026/replug-qnx/submission`.

| File | Where it goes |
|---|---|
| `replug-demo.mp4` | YouTube video (my voice, no burned captions, 2:51.9). Not in git, only on the MacBook Pro |
| `replug-demo.srt` | YouTube captions |
| `youtube-thumbnail.png` | YouTube thumbnail (1280x720) |
| `devpost-thumbnail.png` | Devpost thumbnail (1500x1000) |
| `gallery-01.png` to `gallery-05.png` | Devpost image gallery, in that order |

## Before you submit

- [ ] The video is on YouTube as **Public**, with its captions and thumbnail (Part 1).
- [ ] Its URL is pasted under "Demo video URL" in Part 2 and into the Devpost form.
- [ ] The Devpost thumbnail and the 5 gallery images are uploaded.

# Part 1: YouTube

**Title** (100 characters max)

```
Replug: AI-planned EV charging retries under a QNX 8.0 deadline
```

**Description**

```
Replug is car-side software for EV fast charging that I built on QNX 8.0. When a charging session fails to start at a working charger, the car asks an AI planner for better settings for the next try, while a QNX timer gives it 8 seconds at most and fixed safety checks written in C decide whether its plan is allowed to run at all. If the AI is late, wrong or offline, the car falls back to the ChargeX Seamless Retry table, so the AI can never make a retry less safe.

Six of the eleven scenes are cut from one continuous screen recording made on QNX 8.0, running as an x86_64 guest in a QEMU/KVM virtual machine (inside WSL2 on Windows 11), so no car hardware was involved and the charger is a message-level simulation. A script typed the commands. The first plan in the recording comes from a live model call; the late plan is a recorded answer replayed on purpose, held past the deadline. The other five scenes are graphics drawn from the measured results, and the 10 of 10 result comes from a single live test run, which the video says on screen.

0:00 The problem
0:12 Live on QNX
0:31 A live retry
0:50 The design
1:03 The deadline
1:23 The fallback
1:38 Safety
1:55 The security policy
2:08 The result
2:25 Measured on QNX
2:38 Open source

The code, the test cases and every measured number are in the public repo: https://github.com/ArvindVivek/replug-qnx

Built for the QNX Global Hackathon.
```

**Tags**

```
QNX, QNX 8.0, QNX Neutrino, RTOS, EV charging, electric vehicles, ISO 15118, automotive software, embedded C, real-time, Claude, AI safety, QEMU, hackathon
```

**Settings**

- Thumbnail: `youtube-thumbnail.png`
- Made for kids: No
- Category: Science & Technology
- Captions: Subtitles > Add language > English > Upload file > "With timing" > `replug-demo.srt`
- Visibility: Public (Devpost rejects unlisted and private videos)

To rebuild the same film, run `npm --prefix video ci` and then `npm --prefix video run render`, and copy
`video/out/replug-demo-nosubs.mp4` and `video/out/replug-demo.srt` here under the names above.

# Part 2: Devpost

## 1. Project overview

**Project name** (60 characters max)

Replug: smarter EV charging retries on QNX

**Elevator pitch** (200 characters max)

Car software on QNX 8.0 that retries a failed EV fast-charging start with settings an AI picks, while a QNX timer pulse and fixed C checks keep the final say and a security policy fences the AI in.

**Thumbnail** (3:2, 5 MB max)

`devpost-thumbnail.png` (1500x1000)

## 2. Project details

**About the project**

```markdown
## Inspiration
The California Energy Commission tested 1,754 DC fast-charging ports and found that 6.0% of charging attempts failed even at chargers that were working (report CEC-600-2026-034), and the report says those failures are most often down to communication between the car and the charger, or payment. Today the fix is that the driver unplugs and tries again, which felt like a strange answer for a car that already has a computer watching every step of the session.

The US ChargeX consortium wrote down a recipe for retrying automatically in its Seamless Retry report, a table of 74 failure types with one fixed action each, and its authors list a "case-by-case" approach as future work. I wanted to build that next step in a way a carmaker could actually trust, which for me meant the smart part may help but can never make charging less safe, or slower than the table would be.

## What it does
Replug is the software for a car's charging controller, running on QNX 8.0 against a charger simulator I wrote. When a session fails to start, it first checks the failure against the ChargeX table, and hard faults such as a welded contactor, lost ground or an isolation failure end the episode at once without the AI ever being asked. For every other failure it asks an AI planner for a better retry plan, using what the car knows: the failure, whether the charger is AC or DC, which protocols already failed there, and past sessions at that same charger.

The AI gets 8.0 seconds, and that deadline is enforced by a QNX timer in the car, not by the AI client. The car waits about 5 seconds between attempts anyway, and in my live test run the model answered in under 4 seconds every time (slowest 3668 ms), so it added no waiting at all; when it is late, the retry starts at about 8 s instead of 5 s, which is still inside the 10 second maximum the ChargeX Seamless Retry report allows. Every plan, whether it came from the AI or the table, then goes through fixed safety checks written in C (no DIN at an AC charger, no Plug & Charge without TLS, nothing outside the standard's limits, and no repeating settings that already failed twice), and if the AI is late, wrong or offline, the table plan runs instead.

I tested it on 10 faults where the table picks the wrong retry, in one live run on 2026-11-29, so these numbers are a single sample and not an average:

- The table exactly as ChargeX wrote it fixed 0 of 10, and my best-effort tuned table fixed 2 of 10.
- The table plus the AI fixed 10 of 10, including all 5 held-out faults that the prompt was never tuned on.
- The 4 control cases had 0 regressions, and 0 unsafe plans were accepted.
- Over 30 separate live calls the median answer time was 2529 ms and the p95 was 6801 ms, and one call took 9761 ms, which is exactly the case the deadline exists for.

On QNX itself, which here is an x86_64 guest under QEMU/KVM and not car hardware, all 18 test cases run end to end with the security policy enforced and give the same decisions as the reference run on the host. In one live pass on the target, 10 of 10 faults ended charging with the AI's plan and the model answered in 2129 to 3545 ms. With the planner held back for 10 seconds, the deadline fired 1 ms after 8000 ms in 10 of 10 runs and the late plan was refused every time.

## How I built it
On the target there are three C programs. `evccd` is a resource manager at `/dev/evcc` (in QNX, a server process that owns a path name and answers the messages clients send to it), and its session thread and deadline pulse run at priority 40. It hands failure jobs to a `planner` process at priority 10 by replying to the planner's waiting request, so evccd never blocks on the planner. The planner is only a relay, because the model call itself runs on a host computer and the planner posts back the plan it gets. A third program, `cp_hal`, owns the charge-port device `/dev/cp0` and talks to my charger simulator.

The deadline is a `timer_create()` timer that delivers a pulse (a small QNX message that never blocks the sender) to evccd's own channel, and a plan that arrives after the pulse gets `MsgError(ETIME)` plus the log line "AI late, using table". If the planner is killed while it waits, evccd's unblock handler releases it with `EINTR`, so a dead planner never holds evccd's planner slot. Logging goes through slog2, the daemons drop the process abilities they don't need after startup, and a QNX security policy (the image is built with `mkqnximage --secpol=secure`) runs each program under its own type, so the planner's type may connect to evccd, the logger and the network stack and nothing else. I wrote the rules for those three types from what `secpolgenerate` observed in development mode.

The decisions themselves live in a portable C11 core with the ChargeX table, the safety checks and strict text formats for plans, which is unit-tested on macOS and Linux, cross-built with qcc and tested again on QNX. The host side is TypeScript on Node: a fault-scriptable charger simulator that speaks message-level ISO 15118 and DIN over TCP, the AI client (Claude `claude-opus-5-5` through the Anthropic TypeScript SDK, with a versioned prompt and a fixed JSON schema), a planner bridge with a live mode and a replay mode, and the scorer for what I called the kill check. I split the 10 faults into a dev set (F01 to F05) for tuning the prompt and a held-out set (F06 to F10), and the pass or fail verdict only comes from live runs saved in `evidence/`.

## Challenges I ran into
QNX's `TimerTimeout()` looked like the obvious deadline tool, but the docs say it can't bound a call to a server that sets `_NTO_CHF_UNBLOCK`, so I designed around it, and my day-1 probe confirmed it on the real kernel: the client stayed blocked 2000.9 ms past a 3000 ms timeout until the server replied. That pushed me to a design where the safety-critical process never waits on the AI at all, and since the same flag means a killed client stays blocked until the server answers it, evccd needed its own unblock handler too (the probe saw the killed client reaped 10.7 ms after the `EINTR` reply).

Running with no hardware was its own puzzle, because VMware wouldn't boot QNX on my Windows PC with Hyper-V on, so the target became a QEMU/KVM guest inside WSL2, which is nested virtualization. The first run on QNX then turned up two things I could not have found at my desk, because after dropping its abilities `cp_hal` could no longer open a socket (io-sock needs its own ability, `network/jailroot`), and `pidin` showed that a resource manager thread runs at the priority of whoever sent the message, so "evccd runs at priority 40" had to become a precise statement about the session thread and the deadline pulse.

Finding an honest size for the problem also took longer than I expected, since most public figures mix broken chargers, payment and communication together. I ended up using only the CEC's measured rate at working chargers, and I say plainly that it includes payment failures. Open-source ISO 15118 stacks also implement correct behavior, while I needed chargers that misbehave on demand, so I wrote my own simulator and label it as message-level everywhere.

## Accomplishments that I'm proud of
What I'm most proud of is that the AI can never make a retry less safe, because the deadline and the C checks hold whether the model is fast, slow, wrong or offline. It could still pick a safe plan that fails where the table would have worked, which is what the 4 control cases measure, and the live run had 0 of those regressions while the AI fixed all 8 faults the best table gets wrong.

It also makes me happy that the whole thing really runs on QNX 8.0: 18 of 18 cases give the same evccd, history and result lines as the host, the decision core gives byte-identical output on QNX and the host across 74 table rows and 144 commands, the C unit tests pass on the target (183 of 183 and 289 of 289 checks), and the day-1 probe passes all 8 of its checks on the real kernel.

## What I learned
QNX message passing gives very precise control over who waits for whom, and the safe pattern turned out to be making the critical process reply to the less trusted one, never send to it. I also learned that a standard's table is a strong baseline, so the AI's value is narrow and specific, since what it adds is context the table can't see, like which protocols already failed at this exact charger. Measuring the problem honestly took about as long as building the fix, which surprised me.

## What's next for Replug
The simulator is message-level today. I already reproduced one fault and its fix against Josev (an open-source ISO 15118 charger stack), so the next step is running the whole test set against Josev with an EXI layer (libcbv2g) for a wire-level simulation, and then on real hardware with a power-line modem and a test charger. That matters because the faults that break real sessions often hide in timing and encoding details a message-level simulator smooths over, and a carmaker would want to see the 8 second deadline hold on a real controller rather than in a nested VM.

Beyond that, I want to feed real field failure data into the per-charger history, which ChargeX's own report says is needed to measure how well retry works. Replug already keeps a history file per charger and passes it to the planner, so real data would let the AI pick up patterns like a site whose chargers reject the newest protocol, and it would let me measure the fix rate against real failures instead of my 10 hand-built faults. I'd also track the standards work that took over from ChargeX (IEC 61851-23, SAE J1772 and ISO 15118), so the table and the safety limits stay in line with what the industry adopts.
```

**Built with** (comma-separated tags)

qnx, qnx-sdp-8.0, qnx-neutrino, qnx-resource-manager, qnx-security-policy, slog2, c, qcc, typescript, node.js, claude, anthropic-sdk, qemu, kvm, wsl2, iso-15118, din-70121, remotion

**"Try it out" links**

- Source: https://github.com/ArvindVivek/replug-qnx

**Image gallery** (upload in this order)

1. `gallery-01.png`: The architecture: evccd, the planner relay, the model on the host, and the C checks every plan must pass.
2. `gallery-02.png`: Fault F01 on the QNX guest: a live model call returns a plan after 2.214 s, it passes the checks, and the retry charges.
3. `gallery-03.png`: The deadline on QNX: the timer fires at 8 s, the table plan runs, and the late AI plan is refused.
4. `gallery-04.png`: The QNX security policy refuses the planner the charge-port device ("Operation not permitted").
5. `gallery-05.png`: The live kill check (2026-11-29, one run): faults repaired out of 10 by the tuned table and by the table with the model, with the typical answer time and how many answers ran past 8 s.

**Demo video URL**

[paste the YouTube URL after upload; it must be Public]

## 3. Additional info (seen by judges only)

**Submitter Type**

Individual

**Submitter Country of Residence**

United States

**Organization name**

(leave blank)

**Is your project new, or did it exist before November 2, 2026?**

New. The first commit in the repository is dated 2026-11-28.

**If it existed before November 2, 2026, explain what you built during the hackathon**

N/A

**Category**

Automotive & Mobility

**Public repo URL**

https://github.com/ArvindVivek/replug-qnx

**Build and run instructions (QNX version, target, toolchain)**

```
QNX version: QNX SDP 8.0 (QNX OS 8.0).
Target: QNX 8.0 x86_64 guest under QEMU with KVM, inside WSL2 on Windows 11 (QEMU 10.2.1, 2 virtual CPUs,
        1 GB, built with mkqnximage --secpol=secure so the security policy is enforced); no hardware.
Toolchain: qcc -Vgcc_ntox86_64 from QNX SDP 8.0 (Linux host, in WSL2), via `make qnx`; secpolcompile for
           the policy. The host gate needs a C compiler, make and Node 23.6 or newer.

make test                            # host gate on macOS, Linux or WSL: C tests, typecheck, TS tests, kill check
. ~/qnx800/qnxsdp-env.sh             # then, in WSL with QNX SDP 8.0:
make qnx                             # evccd, planner, cp_hal, rp_tool, probe, both C tests, the policy
make build/rp_tool build/evcc_demo   # the host twin the QNX runs are compared with

# build and boot the guest with the policy compiled in (docs/windows-runbook.md, step 4), then from WSL:
scripts/qnx-run.sh push              # copy the binaries to the guest
scripts/qnx-run.sh probe             # the day-1 probe (8 checks)
scripts/qnx-run.sh case F01          # one fault end to end, compared with the host twin
scripts/qnx-run.sh secpol            # what the security policy allows and denies
scripts/qnx-evidence.sh 10           # everything in evidence/, about 12 minutes
```

Full steps: https://github.com/ArvindVivek/replug-qnx#run-it-on-qnx and `docs/windows-runbook.md`.

**Explain how your project meets the main technology requirement**

Everything that makes the retry decision runs on QNX 8.0 (QNX OS 8.0 from SDP 8.0, an x86_64 guest under QEMU/KVM), built with qcc, and the QNX parts are what make the AI safe to use:

- **Resource managers and message passing.** `evccd` attaches `/dev/evcc` with `resmgr_attach()` and `cp_hal` attaches `/dev/cp0` (`main()` and `io_devctl()` in `target/qnx/evccd.c` and `target/qnx/cp_hal.c`). The planner calls `devctl(DCMD_EVCC_GET_JOB)` and evccd holds that reply until a job exists, so the critical process only ever replies to the AI relay and never sends to it (`target/qnx/planner.c`, `main()`).
- **Timer pulse as the deadline.** `timer_arm()` in `target/qnx/evccd.c` arms a `timer_create()` timer with `SIGEV_PULSE_INIT` on evccd's own channel (handler `deadline_pulse()`, attached with `pulse_attach()`); a late plan gets `MsgError(ETIME)` in `send_reply()`. Evidence: `evidence/deadline-slog2.txt` (1 ms after 8000 ms in 10 of 10 runs, late plan refused 10 of 10). Video: scene 5, 1:03 (the planner holds the recorded answer, then the timer fires).
- **Unblock handling.** `io_unblock()` in `target/qnx/evccd.c` answers a killed planner with `EINTR`. Evidence: `evidence/qnx-killed-planner.txt` and step 8 of `evidence/probe-output.txt`; the probe is `probes/replug_probe.c`.
- **Priorities.** `set_prio()` in `target/qnx/evccd.c` puts the session thread at 40 with `SCHED_RR`; the planner runs at 10. Video: scene 2, 0:12, and scene 6, 1:23.
- **slog2 logging.** `slog_register()` in all three programs; every timing number is read from `slog2info` timestamps (`evidence/demo-slog2.txt`).
- **Abilities and the security policy.** `drop_abilities()` in `target/qnx/evccd.c` and `target/qnx/cp_hal.c` uses `procmgr_ability()` after startup. The types `evccd_t`, `planner_t` and `cphal_t` are in `target/qnx/replug.secpol`, compiled with `secpolcompile` by `make qnx` and enforced with `mkqnximage --secpol=secure`. Evidence: `evidence/qnx-secpol.txt` (the planner's type gets "Operation not permitted" on `/dev/cp0`). Video: scene 8, 1:55.
- **Portable core on the target.** `rp_decide()`, `rp_check_plan()` and `rp_table_plan()` in `target/core/` run on QNX and give byte-identical output to the host (`evidence/qnx-core.txt`); the C unit tests pass on the guest, 183 of 183 and 289 of 289 (`evidence/qnx-unit-tests.txt`); all 18 cases run end to end (`evidence/qnx-cases.txt`). Video: scene 3 (0:31) and scene 10 (2:25).

The scene numbers are the paragraphs of `docs/voiceover-script.md`; the times are scene starts in the final video.

**Upstream project URL**

N/A

**Pull request URL**

N/A

**Codelab link**

N/A

**How likely are you to use QNX again?**

Very likely

**How much did this hackathon help you develop new skills?**

A lot

**Which AI tools have you leveraged while working on this project?** (this is the form's own label, quoted)

I used Claude Code throughout, for planning, writing the C and TypeScript code, the tests, the docs and the demo video, which is a Remotion project that cuts one continuous screen recording from the QNX guest to the narration and draws the other scenes from the evidence files. Inside the project itself, Replug calls the Claude API (`claude-opus-5-5` through the Anthropic TypeScript SDK) as its retry planner: it reads the failure and the charger's history and suggests a retry plan as JSON in a fixed schema. That output is never trusted on its own, because every plan goes through the fixed C safety checks on QNX and has to arrive before the 8.0 s QNX timer fires, and otherwise the ChargeX table plan runs.

**Eligibility**

- [x] I am at least the age of majority in my jurisdiction of residence.
- [x] I am a resident of an eligible jurisdiction.
- [x] I am not an employee or agent of BlackBerry/QNX, Devpost or their affiliates.

## 4. Submit

- [x] I have read and agree to the Official Rules and Devpost Terms.
