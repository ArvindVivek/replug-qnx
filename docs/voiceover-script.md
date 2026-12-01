# Replug voiceover script

Narration for the demo video, written to be spoken by Arvind the way he
would explain the project to a friend who builds software. Target length
2:52; the hard limit is under 3:00. Shots are in `docs/video-script.md`; the
two files use the same scene numbers and times.

**Rule for numbers:** every number spoken here is in `evidence/`. The last
table says where. The QNX timing numbers are development numbers (other
guests were running on the PC); after the quiet-machine rerun
(`docs/windows-runbook.md`, step 13), check the two marked `(recheck)` and
change the words if they moved.

## Narration

| Scene | Time | Narration | Words |
| --- | --- | --- | --- |
| 1. The problem | 0:00-0:27 | "Picture someone pulling up to a fast charger late on a Sunday night, with a tired kid in the back seat and a battery that is nearly empty. The charger is working, she plugs in, and nothing happens. When California's Energy Commission tested 1,754 fast-charging ports, six percent of the attempts at working chargers failed like that." | 57 |
| 2. What Replug is | 0:27-0:52 | "The industry's answer is a lookup table of 74 failure types with one fixed retry for each, and its own authors say that deciding case by case is future work. That is the part I wanted to build. Replug runs in the car on QNX and asks an AI model what to try next, but it never trusts the model with anything that matters." | 64 |
| 3. Live on QNX: fault F01 | 0:52-1:30 | "This is QNX 8 in a virtual machine. The retry daemon is called evccd, and the planner that talks to the model waits on it at a lower priority. When I plug in, the simulated charger rejects the newest protocol, and the table would just try the same settings again. Instead, evccd starts an eight-second timer and hands the failure to the planner. About 3.6 seconds later a plan comes back, it passes fixed safety checks written in C, and the retry charges. In this recording the planner is replaying the model's answer from our live run on this same system, so nothing here is calling the model." | 108 |
| 4. Live on QNX: the deadline | 1:30-1:50 | "Now watch what happens when I make the planner ten seconds slow. At eight seconds a QNX timer fires, and evccd falls back to the table. When the late plan finally shows up, it is refused. Over ten runs, the timer was never more than 2 milliseconds off." | 48 |
| 5. Live on QNX: safety | 1:50-2:10 | "The C checks also throw out any unsafe plan, and a fault like a welded contactor never reaches the AI at all. On top of that, a QNX security policy stops the planner from opening the charge-port device." | 38 |
| 6. The real result | 2:10-2:33 | "So is the AI worth the trouble? We ran ten faults against Claude, and half of them were ones the prompt had never been tuned on. Our best table fixed 2, and the table together with the AI fixed all 10 without breaking any control case. That was a single run, so I would not call it an average." | 59 |
| 7. Measured on QNX | 2:33-2:52 | "Back on QNX, all 18 test cases run end to end and make the same decisions as on the development machine, and 472 unit checks pass on the target. This is a virtual machine and not a car. Replug is open source, and I would love for you to try it." | 51 |

Total: 425 words. That is 148 words a minute at 2:52. If a take runs long, drop the second sentence of scene 5
first, then the first sentence of scene 4.

## What must be on screen while a line is spoken

- Scene 3: the caption "message-level charger simulation" and the caption
  "the model's plan replayed from our live run on this guest, 2026-11-30
  (no model call in this recording)".
- Scenes 3 to 5 and 7: the caption "QNX 8.0 guest, QEMU/KVM under WSL2 on
  Windows 11. Not car hardware."
- Scene 6: "live model run, 2026-11-29, one run" and the file name
  `evidence/killcheck-live.json`.

## Where each spoken number or claim comes from

| Scene | Spoken | Value in the evidence | File |
| --- | --- | --- | --- |
| 1 | 1,754 ports; six percent | 1,754 ports tested; 94.0% success at operational DC fast ports | CEC-600-2026-034, cited in `docs/research.md` (a published source, not our measurement) |
| 1 | the person at the charger | an imagined scene, introduced with "Picture"; not a claim about a real person | none |
| 2 | 74 failure types | 74 lines from `rp_tool rows` | `evidence/host-rows.txt` |
| 3, 4 | eight seconds | `deadline 8000 ms` | `evidence/demo-slog2.txt`, `evidence/latency-live.json` (`decision.deadlineMs`) |
| 3 | the planner at a lower priority, waiting | `planner 10r REPLY`, evccd's session thread `40r` | `evidence/qnx-killed-planner.txt`, `video/clips/01-three-programs.txt` |
| 3 | the table would fail again | F01 `outcomes.best`: `failed again, row 23`; on QNX the table run ends `RESULT source=TABLE ok=0` | `evidence/killcheck-live.json`, `evidence/deadline-slog2.txt` |
| 3 | about 3.6 seconds (recheck) | the `job ready to decision` line, 3553 ms; the replayed live latency is 3545 ms | `evidence/demo-slog2.txt`, `evidence/qnx-live-plans.json` (F01 `latencyMs`) |
| 3 | the model's answer from our live run on this same system | F01 in the live pass: `source=AI ok=1`, `claude-opus-5-5` | `evidence/qnx-live.txt`, `evidence/qnx-live-plans.json` |
| 3 | nothing is calling the model here | header line `planner bridge: replay mode, no model call` | every QNX file in `evidence/` |
| 4 | ten seconds slow | `planner --delay-ms 10000` | `evidence/deadline-slog2.txt` |
| 4 | ten times, never more than 2 milliseconds off (recheck) | the `min ... max ...` line over 10 runs: max 1 ms in the committed pass, 2 ms in the pass before it | `evidence/deadline-slog2.txt` |
| 4 | the late plan is refused | `late post refused: yes` in 10 of 10 runs | `evidence/deadline-slog2.txt` |
| 5 | unsafe plan thrown out | S03: `source=TABLE`, `ai_verdict=REJECT_RANGE` | `evidence/qnx-cases.txt`, `video/clips/04-unsafe-plan-and-hard-stop.txt` |
| 5 | welded contactor never reaches the AI | S02: `source=NONE`, 1 attempt, `NO_RETRY_HARD_EXIT` | same two files |
| 5 | the policy stops the planner opening the charge-port device | `on -T planner_t cat /dev/cp0`: `Operation not permitted` | `evidence/qnx-secpol.txt`, `video/clips/07-security-policy.txt` |
| 6 | ten faults, half never tuned on | 10 fault cases, 5 with `set` `heldout` | `evidence/killcheck-live.json` |
| 6 | best table 2, table with AI 10 | best 2, ai 10 of 10 | `evidence/killcheck-live.json`, `media/killcheck-modes.csv` |
| 6 | without breaking any control case | `killCheck.regressions` is empty | `evidence/killcheck-live.json` |
| 7 | all 18 cases, same decisions | `cases run end to end on the guest: 18`, 18 of 18 match the host twin | `evidence/qnx-cases.txt` |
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
