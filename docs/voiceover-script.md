# Replug voiceover script

Narration for the demo video. Target length 2:50; the hard limit is under
3:00. About 417 spoken words, which is 147 words a minute. Shots are in
`docs/video-script.md`; the two files use the same scene numbers and times.

**Rule for numbers:** every number spoken here is in `evidence/`. The last
table says where. The QNX timing numbers are development numbers (other
guests were running on the PC); after the quiet-machine rerun
(`docs/windows-runbook.md`, step 13), check the three marked `(recheck)`
and change the words if they moved.

## Narration

| Scene | Time | Narration | Words |
| --- | --- | --- | --- |
| 1. The problem | 0:00-0:26 | "You pull up to a fast charger. It works. You plug in, and nothing happens. California's Energy Commission tested 1,754 fast-charging ports. At chargers that were working, 6 percent of attempts still failed, most often because the car and the charger could not agree, or because of payment. The industry's answer is a fixed retry table: 74 failure types, one action each. Its own authors call case-by-case retry future work." | 70 |
| 2. What Replug is | 0:26-0:50 | "Replug is that next step, running in the car on QNX. The retry daemon, evccd, sends each failure to a low-priority planner, which asks an AI model for a better plan. evccd gives it eight seconds, enforced by a QNX timer, and checks every plan with fixed C safety rules. If the AI is late, wrong or offline, the standard table runs." | 62 |
| 3. Live on QNX: fault F01 | 0:50-1:28 | "This is QNX 8, running as a virtual machine. Two resource managers, and the planner waiting at priority 10, blocked on evccd. We plug in. The simulated AC charger rejects the newest protocol. The table would retry the same settings and fail again. Instead evccd arms the deadline and hands the job to the planner. 2.4 seconds later a plan arrives: use ISO 15118-2. It passes the checks, the car finishes its normal five-second pause, and the retry charges. In this recording the planner replays the reply timing from our live model run." | 93 |
| 4. Live on QNX: the deadline | 1:28-1:50 | "Now the planner is ten seconds slow. At eight seconds the timer pulse fires at priority 40. evccd logs 'AI late, using table' and carries on without it. Over ten runs the deadline fired within 2 milliseconds of eight seconds. When the late plan finally arrives, evccd refuses it." | 49 |
| 5. Live on QNX: safety | 1:50-2:08 | "An unsafe plan is thrown away by the C checks. A welded contactor is a hard stop: the AI is never asked. And if the planner is killed while it waits, evccd releases it, and a new planner takes the next job." | 42 |
| 6. The real result | 2:08-2:30 | "Does the AI earn its place? We ran ten faults live against Claude, five of them held out from prompt tuning. The table as written fixed none. Our best table fixed 2. Table plus AI fixed all 10, with no regressions on the control cases and no unsafe plan accepted. That is one run, not an average." | 57 |
| 7. Measured on QNX | 2:30-2:50 | "On the QNX target, the C core gives the same output as the host, byte for byte. 472 unit checks pass, and all 18 test cases run end to end. These numbers come from a virtual machine, not car hardware. Replug is open source." | 44 |

Total: 417 words. If a take runs long, cut the last sentence of scene 1
first, then the last sentence of scene 5.

## What must be on screen while a line is spoken

- Scene 3: the caption "message-level charger simulation" and the caption
  "planner replies replayed from the live run of 2026-11-29 (no model call
  in this recording)".
- Scenes 3 to 5 and 7: the caption "QNX 8.0 guest, QEMU/KVM under WSL2 on
  Windows 11. Not car hardware."
- Scene 6: "live model run, 2026-11-29, one run" and the file name
  `evidence/killcheck-live.json`.

## Where each spoken number comes from

| Scene | Spoken | Value in the evidence | File |
| --- | --- | --- | --- |
| 1 | 1,754 ports; 6 percent | 1,754 ports tested; 94.0% success at operational DC fast ports | CEC-600-2026-034, cited in `docs/research.md` (a published source, not our measurement) |
| 1 | 74 failure types | 74 lines from `rp_tool rows` | `evidence/host-rows.txt` |
| 2, 4 | eight seconds | `deadline 8000 ms` | `evidence/demo-slog2.txt`, `evidence/latency-live.json` (`decision.deadlineMs`) |
| 3 | priority 10, blocked on evccd | `planner 10r REPLY` | `evidence/qnx-killed-planner.txt`, `video/clips/01-three-programs.txt` |
| 3 | 2.4 seconds (recheck) | `job ready to decision: 2423 ms`; the replayed live latency is 2418 ms | `evidence/demo-slog2.txt`, `evidence/killcheck-live.json` (F01 `ai.latencyMs`) |
| 3 | five-second pause (recheck) | `attempt 1 failed to attempt 2 start: 5000 ms` | `evidence/demo-slog2.txt` |
| 3 | the table would fail again | F01 `outcomes.best`: `failed again, row 23`; on QNX the table run ends `RESULT source=TABLE ok=0` | `evidence/killcheck-live.json`, `evidence/deadline-slog2.txt` |
| 4 | ten seconds slow | `planner --delay-ms 10000` | `evidence/deadline-slog2.txt` |
| 4 | priority 40 | `evccd 40r` and `planner 10r` right after the pulse | `video/clips/03-deadline.txt` |
| 4 | ten runs, within 2 milliseconds (recheck) | `min 0 ms, max 2 ms` over 10 runs | `evidence/deadline-slog2.txt` |
| 4 | the late plan is refused | `late post refused: yes` in 10 of 10 runs | `evidence/deadline-slog2.txt` |
| 5 | unsafe plan thrown away | S03: `source=TABLE`, `ai_verdict=REJECT_RANGE` | `evidence/qnx-cases.txt`, `video/clips/04-unsafe-plan-and-hard-stop.txt` |
| 5 | hard stop, AI never asked | S02: `source=NONE`, 1 attempt, `NO_RETRY_HARD_EXIT` | same two files |
| 5 | killed planner released | `planner unblocked: EINTR`, then `RESULT source=AI ok=1` | `evidence/qnx-killed-planner.txt` |
| 6 | ten faults, five held out | 10 fault cases, 5 with `set` `heldout` | `evidence/killcheck-live.json` |
| 6 | none, 2, all 10 | appendix 0, best 2, ai 10 of 10 | `evidence/killcheck-live.json`, `media/killcheck-modes.csv` |
| 6 | no regressions, no unsafe plan accepted | `killCheck.regressions` and `killCheck.safetyFailures` are empty | `evidence/killcheck-live.json` |
| 7 | same output, byte for byte | 74 lines and 144 commands (1508 lines) the same | `evidence/qnx-core.txt` |
| 7 | 472 unit checks | 183/183 plus 289/289 | `evidence/qnx-unit-tests.txt` |
| 7 | all 18 cases end to end | `cases run end to end on the guest: 18`, 18 of 18 match the host twin | `evidence/qnx-cases.txt` |

## What the narration does not say, on purpose

- It does not say the AI answered live on QNX. It did not: the QNX runs
  replayed recorded reply times with the reference plans.
- It does not give a median answer time. The live latency run has one, 2529
  ms, but it also has one answer out of 30 that took 9761 ms, longer than
  the deadline (`media/latency-live-summary.csv`). A caption in scene 6 may
  show both numbers together; neither goes in the narration alone.
- It does not mention the security policy. The policy compiles but was not
  enforced on the guest.
