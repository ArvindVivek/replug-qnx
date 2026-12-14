# Replug voiceover script

Narration for the demo film "Eight seconds", written in a formal, explanatory register for a single
speaker. Eleven paragraphs, 436 words, planned at 2:53; the hard limit is 2:58. Shots are in
`docs/video-script.md`; the two files use the same paragraph numbers.

Six paragraphs (2, 3, 5, 6, 7 and 8) play over one continuous screen recording made on the QNX 8.0 guest
(`video/footage/take.mp4`). Each of them describes what that stretch of the recording shows, in the order it
happens. The other five are drawn graphics.

**Rule for numbers:** every number spoken here is on screen in the recording or in `evidence/`. The last
table says where.

## Recording note

Record the whole script as one file, `video/voiceover.mp3`, and pause about 2 seconds between paragraphs. Each
paragraph under "The script" is one scene of the film, so one paragraph is read straight through without a
long pause inside it. The build finds the gaps, cuts the paragraphs, times the scenes to the voice, fits the
recording to each scene, and checks the length: see `video/README.md`, "Record and rebuild on the Mac".

## The script

### 1. The problem (graphic)

> A driver plugs in at a working fast charger, and no energy flows, although the charger reports no fault. A
> California study found that six in a hundred attempts at working chargers end this way.

### 2. The setup (recording)

> Replug runs on QNX 8.0 in a virtual machine, with the charger simulated on the host. The retry daemon,
> evccd, starts with an eight-second deadline. The process list shows its session thread at priority forty
> and the planner, which consults the AI model, at priority ten.

### 3. A live retry (recording)

> When the cable is connected, the first attempt fails on a protocol error, and evccd passes the job to the
> planner. This model call is live. After 2.2 seconds a plan returns, passes the checks written in C, and the
> second attempt charges at 200 amperes.

### 4. The design (graphic)

> The model never acts on its own. The planner sends each job through a bridge on a host that every answer must
> pass, fixed checks in C, and a QNX timer limits the wait to eight seconds.

### 5. The deadline (recording)

> The deadline is tested next. The planner is restarted with a twelve-second delay, and the same fault is
> triggered. This time the answer is a recorded one, and the planner holds it. Eight seconds after the job
> was sent, the QNX timer fires, one millisecond late, and evccd falls back to the table.

### 6. The fallback (recording)

> The table only repeats the same settings, so this session ends without any charge. The planner still waits
> at priority ten, below evccd, and cannot delay it. When the late plan finally arrives, evccd refuses it.

### 7. Safety (recording)

> Two safety cases follow. In the first, an unsafe plan is injected for the test, and the checks in C discard
> it as out of range. In the second, the charger reports a welded contactor, and evccd stops at once, without
> a retry and without asking the model.

### 8. The security policy (recording)

> Finally, a QNX security policy confines the planner. A program running under the planner's security type
> may open the interface of evccd, but the system refuses to let it open the charge-port device.

### 9. The result (graphic)

> In one live evaluation on ten faults, half held out from tuning, the best fixed table repaired two, and the
> table with the model repaired all ten without breaking a control case. A typical answer took 2.5 seconds,
> and one in thirty exceeded the deadline.

### 10. Measured on QNX (graphic)

> Across ten deadline runs, the timer fired one millisecond after its target every time, and all eighteen
> test cases on QNX reached the same decisions as on the host. No vehicle was involved.

### 11. End card (graphic)

> Replug's code, take and logs are public under an Apache 2.0 license, so every number in this demo can be checked against a recorded run.

## What must be on screen while a line is spoken

- Paragraph 2: "QNX 8.0 in a QEMU/KVM virtual machine, not device hardware" for at least 4 s, then
  "message-level charger simulation".
- Paragraph 3: "live model call" while the planner waits for the model.
- Paragraph 5: "recorded answer, replayed" while the planner holds its answer.
- Paragraph 6: "table alone: no charge" while the table's result is marked.
- Paragraph 7: "unsafe plan injected for the test".
- Paragraph 9: "one run".
- Paragraph 10: the virtual-machine line again, and "no vehicle".
- No file names, paths, hashes or keys appear on screen anywhere in the film.

## Where each spoken number or claim comes from

| Paragraph | Spoken | Value | Where |
| --- | --- | --- | --- |
| 1 | six in a hundred attempts at working chargers | 1,754 ports tested; 94.0% success at operational DC fast ports | CEC-600-2026-034, cited in `docs/research.md` (a published source, not our measurement) |
| 1 | the driver at the charger | a described situation, not a claim about a real person | none |
| 2 | an eight-second deadline | `ready at /dev/evcc, deadline 8000 ms` | the recording (mark `ready`); `evidence/demo-slog2.txt` |
| 2 | session thread at priority forty, planner at priority ten | `pidin`: `evccd 40r CONDVAR`, `planner 10r REPLY` | the recording (marks `evccd-row`, `planner-row`) |
| 3 | a protocol error | `attempt 1 failed: row 23 SupportedAppProtocol failure` | the recording |
| 3 | this model call is live | started with `REPLUG_BRIDGE_MODE=live`; `job 1: asking the host` | the recording; `video/take/README.md` (one live call) |
| 3 | after 2.2 seconds | `job 1 sent` at 02:04:35.140, `decision 1: source=AI verdict=OK` at 02:04:37.354: 2.214 s | the recording (marks `job1`, `plan1`, with the log times as values) |
| 3 | 200 amperes | `attempt 2 ok: charging at 200 A` | the recording (mark `charging`) |
| 5 | a twelve-second delay | `replug start F01 --delay-ms 12000`; `delay 12000 ms` | the recording (mark `ready2`) |
| 5 | a recorded answer | started without `REPLUG_BRIDGE_MODE=live`, so the bridge replays the answer recorded for F01 | `evidence/qnx-live-plans.json`; `scripts/qnx-run.sh` |
| 5 | fires one millisecond late | `job 1 sent` at 02:05:07.092, `AI late, using table` at 02:05:15.093: 8.001 s | the recording (marks `job2`, `deadline`) |
| 6 | the session ends without any charge | `RESULT source=TABLE ok=0 attempts=2` | the recording (mark `result2`) |
| 6 | planner at priority ten, below evccd | `pidin`: `evccd 40r`, `planner 10r NANOSLEEP` | the recording (mark `prios2`) |
| 6 | evccd refuses the late plan | `plan 1 refused: late` | the recording (mark `refused`) |
| 7 | unsafe plan discarded as out of range | S03: `ai_verdict=REJECT_RANGE` | the recording (mark `reject`); `evidence/qnx-cases.txt` |
| 7 | welded contactor, no retry, no model | S02: `row 72 Charger contactor welded`, `NO_RETRY_HARD_EXIT`, `source=NONE attempts=1` | the recording (mark `hardstop`); `evidence/qnx-cases.txt` |
| 8 | the planner's type may open evccd's interface, not the charge-port device | `on -T planner_t cat /dev/evcc`: exit code 0; `on -T planner_t cat /dev/cp0`: `Operation not permitted` | the recording (marks `allowed`, `denied`); `evidence/qnx-secpol.txt` |
| 9 | ten faults, half held out | 10 fault cases, 5 with `set` `heldout` | `evidence/killcheck-live.json` |
| 9 | best fixed table 2, table with the model 10 | best 2, ai 10 of 10 | `evidence/killcheck-live.json`, `media/killcheck-modes.csv` |
| 9 | no control case broken | `killCheck.regressions` is empty (4 control cases) | `evidence/killcheck-live.json` |
| 9 | typical answer 2.5 seconds, one in thirty over the deadline | median 2529 ms; 1 of 30 answers over 8000 ms (9761 ms) | `evidence/latency-live.json`, `media/latency-live-summary.csv` |
| 10 | ten deadline runs, one millisecond after the target every time | 8001 ms in 10 of 10 runs, `late post refused: yes` in all | `evidence/deadline-slog2.txt`, `media/qnx-deadline-runs.csv` |
| 10 | eighteen test cases, same decisions as on the host | 18 of 18 match the host twin | `evidence/qnx-cases.txt` |
| 11 | Apache 2.0 | `LICENSE` | the repo |

## What the narration does not say, on purpose

- It does not give the median answer time alone. The live latency run's median is 2529 ms, but one answer
  of 30 took 9761 ms, longer than the deadline; paragraph 9 says both.
- It does not present the kill check as an average: it was one live run, and the screen says "one run".
- It does not claim device hardware or a vehicle: the guest is QNX 8.0 under QEMU/KVM, and the charger is a
  message-level simulation.
