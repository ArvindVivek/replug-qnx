# Replug voiceover script

Narration for the demo video, written in a formal, explanatory register for
a single speaker. Target length 2:52; the hard limit is under 3:00. Shots are in `docs/video-script.md`; the
two files use the same scene numbers and times.

**Rule for numbers:** every number spoken here is in `evidence/`. The last
table says where. The QNX timing numbers are from the quiet-machine run of 2026-12-01 (one guest,
idle PC, QNX 8.0 x86_64 under QEMU 10.2.1 with KVM inside WSL2, nested under
Hyper-V); the two marked `(recheck)` were checked against it.

## Recording note

Record the whole script as one file, `video/voiceover.mp3`, and pause about 2 seconds between paragraphs. Each
paragraph under "The script" is one scene of the video, so one paragraph is read straight through without a
long pause inside it. The build finds the gaps, cuts the paragraphs, times the scenes and the subtitles to the
voice, and checks the length: see `video/README.md`, "Record and rebuild on the Mac".

## The script

### Scene 1. The problem (0:00 to 0:20)

> A driver connects the cable at a working fast charger on a late weekday evening, and the
> session ends without any energy delivered, although the charger reports no fault. The
> California Energy Commission tested 1,754 fast-charging ports, and six percent of the
> attempts at working chargers ended in this way.

### Scene 2. What Replug is (0:20 to 0:50)

> Charging software today answers such failures with a lookup table. The industry's version
> lists 74 failure types with one fixed retry each, and its authors leave choosing a retry
> case by case as future work. Replug attempts that missing step. It runs in the vehicle on
> QNX and asks an AI model what to try next, but treats the answer as a suggestion that must
> pass fixed checks before anything is carried out.

### Scene 3. Live on QNX: fault F01 (0:50 to 1:32)

> The demonstration runs on QNX 8.0 in a virtual machine. The retry daemon, evccd, controls
> the charging attempt, and the planner, which consults the model, waits on it at a lower
> priority. The simulated charger rejects the newest protocol, and the table would retry
> with the same settings and fail again. Instead, evccd starts an eight-second timer and
> passes the failure to the planner. After about 3.6 seconds a plan returns, passes the
> safety checks written in C, and the retry succeeds. In this recording the planner replays
> the model's answer from a live run on this system, so no model is called.

### Scene 4. Live on QNX: the deadline (1:32 to 1:52)

> The deadline is tested next. With the planner delayed by ten seconds, a QNX timer fires at
> eight seconds and evccd falls back to the table. When the late plan arrives, it is
> refused. Across ten runs, the timer was never more than about a millisecond from its
> target.

### Scene 5. Live on QNX: safety (1:52 to 2:08)

> The C checks also discard any unsafe plan, and a fault such as a welded contactor is never
> sent to the AI at all. In addition, a QNX security policy prevents the planner from
> opening the charge-port device.

### Scene 6. The real result (2:08 to 2:31)

> Whether the model adds value was evaluated on ten faults, half of which the prompt had
> never been tuned on. The best fixed table repaired two of them. The table combined with
> Claude repaired all ten, and no control case was broken. This was a single run and should
> not be read as an average.

### Scene 7. Measured on QNX (2:31 to 2:52)

> On the QNX guest, all 18 test cases run end to end and reach the same decisions as on the
> development machine, and 472 unit checks pass on the target. The platform is a virtual
> machine, and no vehicle was involved. Replug is open source for anyone who wishes to
> examine it.

Total: 420 words, about 145 words a minute over 2:52. If a take runs long, drop the last
sentence of scene 5 first, then the first sentence of scene 4.

## What must be on screen while a line is spoken

- Scene 3: the caption "message-level charger simulation" and the caption
  "plan replayed from a live run, 2026-11-30 · no model call here".
- Scenes 3 to 5 and 7: the caption "QNX 8.0 in a QEMU/KVM virtual machine,
  not device hardware".
- Scene 6: "live model run, 2026-11-29, one run". No file names or paths
  appear on screen anywhere in the video (owner rule, 2026-12-01).

## Where each spoken number or claim comes from

| Scene | Spoken | Value in the evidence | File |
| --- | --- | --- | --- |
| 1 | 1,754 ports; six percent | 1,754 ports tested; 94.0% success at operational DC fast ports | CEC-600-2026-034, cited in `docs/research.md` (a published source, not our measurement) |
| 1 | the person at the charger | an imagined scene, described as a hypothetical driver; not a claim about a real person | none |
| 2 | 74 failure types | 74 lines from `rp_tool rows` | `evidence/host-rows.txt` |
| 3, 4 | eight seconds | `deadline 8000 ms` | `evidence/demo-slog2.txt`, `evidence/latency-live.json` (`decision.deadlineMs`) |
| 3 | the planner at a lower priority, waiting | `planner 10r REPLY`, evccd's session thread `40r` | `evidence/qnx-killed-planner.txt`, `video/clips/01-three-programs.txt` |
| 3 | the table would fail again | F01 `outcomes.best`: `failed again, row 23`; on QNX the table run ends `RESULT source=TABLE ok=0` | `evidence/killcheck-live.json`, `evidence/deadline-slog2.txt` |
| 3 | about 3.6 seconds (recheck) | the `job ready to decision` line, 3551 ms; the replayed live latency is 3545 ms | `evidence/demo-slog2.txt`, `evidence/qnx-live-plans.json` (F01 `latencyMs`) |
| 3 | the planner replays the model's answer from a live run on this system | F01 in the live pass: `source=AI ok=1`, `claude-opus-5-5` | `evidence/qnx-live.txt`, `evidence/qnx-live-plans.json` |
| 3 | no model is called in the recording | header line `planner bridge: replay mode, no model call` | every QNX file in `evidence/` |
| 4 | delayed by ten seconds | `planner --delay-ms 10000` | `evidence/deadline-slog2.txt` |
| 4 | ten runs, never more than about a millisecond from its target (recheck) | the `min ... max ...` line over 10 runs: 1 ms in all ten runs of the quiet run (2 ms in the earlier development pass) | `evidence/deadline-slog2.txt` |
| 4 | the late plan is refused | `late post refused: yes` in 10 of 10 runs | `evidence/deadline-slog2.txt` |
| 5 | any unsafe plan is discarded | S03: `source=TABLE`, `ai_verdict=REJECT_RANGE` | `evidence/qnx-cases.txt`, `video/clips/04-unsafe-plan-and-hard-stop.txt` |
| 5 | a welded contactor is never sent to the AI | S02: `source=NONE`, 1 attempt, `NO_RETRY_HARD_EXIT` | same two files |
| 5 | the policy stops the planner opening the charge-port device | `on -T planner_t cat /dev/cp0`: `Operation not permitted` | `evidence/qnx-secpol.txt`, `video/clips/07-security-policy.txt` |
| 6 | ten faults, half the prompt was never tuned on | 10 fault cases, 5 with `set` `heldout` | `evidence/killcheck-live.json` |
| 6 | best fixed table repaired 2, table combined with Claude repaired all 10 | best 2, ai 10 of 10 | `evidence/killcheck-live.json`, `media/killcheck-modes.csv` |
| 6 | no control case was broken | `killCheck.regressions` is empty | `evidence/killcheck-live.json` |
| 7 | all 18 cases end to end, same decisions as the development machine | `cases run end to end on the guest: 18`, 18 of 18 match the host twin | `evidence/qnx-cases.txt` |
| 7 | 472 unit checks | 183/183 plus 289/289 | `evidence/qnx-unit-tests.txt` |

## What the narration does not say, on purpose

- It does not say the AI answers live in the recording. The clips replay
  the plans the model gave in one live pass on the guest, and scene 3 says
  so out loud. The scene 6 numbers stay with the 2026-11-29 kill check,
  because only that run covered the control cases.
- It does not give a median answer time. The live latency run has one, 2529
  ms, but it also has one answer out of 30 that took 9761 ms, longer than
  the deadline (`media/latency-live-summary.csv`). A caption in scene 6 may
  show both numbers together; neither goes in the narration alone.
