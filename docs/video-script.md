# Replug demo video: shots

Target length: 2:52 (hard limit: under 3:00). The narration is in
`docs/voiceover-script.md`; this file is the picture. The two use the same
scene numbers and times. If one changes, change the other.

Arvind records the voice and edits the video. Everything that has to come
from QNX is already captured: the terminal recordings in `video/clips/` and
the chart data in `media/`.

## Where the pictures come from

- **Terminal recordings:** `video/clips/*.cast` (asciinema), each with a
  plain-text transcript beside it. They were recorded on the QNX 8.0 guest
  (QEMU/KVM under WSL2 on Windows 11) with `scripts/qnx-clips.sh`. The
  guest has no display, so there is no console window to film: the clips
  are the ssh session. Lines starting `qnx#` are commands run on the guest.
- **To turn a clip into video:** `asciinema play video/clips/<name>.cast` in
  a terminal at 18 pt or larger, 150 columns by 40 rows, and screen-record
  it (OBS, 1920x1080, 30 fps). Use `-s 2` to play at double speed, or cut
  the waits in the edit. To record a fresh take instead, see
  `docs/windows-runbook.md`, step 14.
- **Charts:** build them from the CSVs in `media/` (`media/README.md` says
  which file feeds which chart). Do not type numbers into a chart by hand.

## Scenes

| Scene | Time | Picture | Source |
| --- | --- | --- | --- |
| 1. The problem | 0:00-0:20 | Open on the moment, not a title: a car at a fast charger on a weekday evening, a hand plugging in, the charger screen doing nothing (our own footage or CC0 stock). The title "Replug" comes in small over it. The narration keeps to the driver and the failed session; the slide follows it.
Then a slide: "6.0% of attempts at working DC fast chargers fail", with the source line "California Energy Commission, CEC-600-2026-034, 1,754 ports". | Footage and one slide. Sources in `docs/research.md`. |
| 2. What Replug is | 0:20-0:50 | The ChargeX Seamless Retry table with one row highlighted and the words "case-by-case ... future work". Then the architecture diagram: `cp_hal` and `evccd` as resource managers, the planner at priority 10, the host bridge and model, the C checks. Then a bar: the 8000 ms deadline, with the 5000 ms normal pause marked inside it. | `media/architecture.mmd`; the deadline bar from `media/qnx-deadline-timeline.csv`. |
| 3. Live on QNX: fault F01 | 0:50-1:32 | First 8 s: clip 01, from `uname -a` to the `pidin` table (the planner line `10r REPLY`). Then clip 02 from `echo plug > /dev/evcc`: the failure (`row 23`), `job 1 ready: deadline 8000 ms`, the wait, `decision 1: source=AI`, the pause, `attempt 2 ok: charging at 200 A`. Captions on screen the whole time: "message-level charger simulation" and "the model's plan replayed from our live run on this guest, 2026-11-30 (no model call in this recording)". | `video/clips/01-three-programs.cast`, `video/clips/02-f01-retry.cast`. Optional timeline graphic from `media/qnx-f01-timeline.csv`. |
| 4. Live on QNX: the deadline | 1:32-1:52 | Clip 03: `planner --delay-ms 10000`, the plug-in, `job 1: holding the plan 10000 ms`, then `AI late, using table`, the `pidin` table with evccd at `40r` and the planner at `10r`, then `plan 1 refused: late`. Cut or speed up the 8 s wait. Overlay: the ten deadline errors as dots, all 1 ms (quiet-machine run). | `video/clips/03-deadline.cast`; `media/qnx-deadline-runs.csv`. |
| 5. Live on QNX: safety | 1:52-2:08 | Clip 04, first half: `decision 1: source=TABLE verdict=OK ai_verdict=REJECT_RANGE`. Clip 04, second half: `row 72 Charger contactor welded, hard exit`, `no retry: NO_RETRY_HARD_EXIT`. Then clip 07: `on -T planner_t cat /dev/evcc` succeeds and `on -T planner_t cat /dev/cp0` prints `Operation not permitted`. | `video/clips/04-unsafe-plan-and-hard-stop.cast`, `video/clips/07-security-policy.cast`. |
| 6. The real result | 2:08-2:31 | Bar chart: faults fixed out of 10. No retry 0, same settings again 0, table as written 0, best table 2, table plus AI 10. Caption: "live model run, 2026-11-29, one run. evidence/killcheck-live.json". Small print: "0 regressions on 4 control cases, 0 unsafe plans accepted". Optional second caption: "answer time over 30 live calls: median 2529 ms, slowest 9761 ms". | `media/killcheck-modes.csv`, `media/latency-live-summary.csv`. |
| 7. Measured on QNX | 2:31-2:52 | Clip 06: the probe's eight PASS lines, then `183/183 checks passed` and `289/289 checks passed`. Then the 18-row case table. Closing card: "Replug. Open source, Apache-2.0", the repo link, and "QNX 8.0 guest, QEMU/KVM under WSL2 on Windows 11. Not car hardware." | `video/clips/06-probe-and-unit-tests.cast`, `media/qnx-cases.csv`. |

## Clips

| Clip | Length | What it shows |
| --- | --- | --- |
| `01-three-programs` | 14 s | `uname -a`; `cp_hal`, `evccd` and `planner` starting; `ls -l /dev/cp0 /dev/evcc`; `pidin` with priorities and states; the three startup log lines |
| `02-f01-retry` | 17 s | Fault F01 end to end: failure, job, AI plan inside the deadline, pause, retry, charging; the charger history file |
| `03-deadline` | 20 s | The same fault with the planner 10 s slow: `AI late, using table`, priorities right after the pulse, the late plan refused |
| `04-unsafe-plan-and-hard-stop` | 21 s | S03: an unsafe plan is rejected and the table plan runs. S02: a welded contactor ends the episode and the planner is never asked |
| `05-killed-planner` | 18 s | SIGKILL of a waiting planner; evccd logs `planner unblocked: EINTR`; a new planner completes F01. Not narrated; spare footage for scene 5 |
| `06-probe-and-unit-tests` | 22 s | The day-1 probe (8 PASS) and both C unit test programs on the guest |
|  | 14 s | The enforced security policy: what `planner_t` may connect to, `/dev/evcc` opens, `/dev/cp0` is refused, and a planner-typed process cannot attach `/dev/cp0` |

The clips are longer in real time than the 99 s that scenes 3 to 5 and 7
have, so some waits must be cut or sped up. All clips were recorded with
the security policy enforced and each program running under its type. Never cut between
`job 1 ready` and the decision line without a visible "wait cut" mark: that
gap is the measurement.

## What changed from the earlier script, and why

The earlier script was written before anything ran on QNX. Three shots did
not match what the target really does, so they were rewritten:

- **F01.** The old line said the table falls back to DIN and the check
  `REJECT_DIN_AT_AC` stops it. On the target the table retries the same
  settings (ISO 15118-20) and fails again at row 23, ending with
  `NO_RETRY_SAME_REASON`. The AI plan, ISO 15118-2, is what charges.
- **Unsafe plan.** The old shot named `REJECT_PNC_NEEDS_TLS`. The safety
  case that runs on the target (S03) is ISO 15118-20 without TLS and a 900%
  timeout, and the verdict in the log is `REJECT_RANGE`.
- **The opening.** The narration now opens on a driver at a charger, so
  scene 1 opens on that moment and the table moved to scene 2. The
  narration was later rewritten in a formal, third-person register; the
  scenes and facts did not change, only their times.
- **The window layout.** The old plan was a VMware guest console beside a
  Windows terminal. The target is a QEMU guest with no display, and the
  simulator and bridge run in WSL, so the picture is one terminal.

## Honesty checks before upload

- Every number on screen or spoken is in `evidence/`
  (`docs/voiceover-script.md`, last table).
- "message-level charger simulation" is on screen during scene 3.
- The replay caption is on screen during scene 3. Nothing says or implies
  that a model answered during the QNX recording.
- The guest caption ("QEMU/KVM under WSL2 ... Not car hardware") is on
  screen at least once in scenes 3 to 5 and on the closing card.
- The CEC figure is described as attempts at working DC fast ports in
  California, not all charging everywhere.
- The kill check is called one run.
- The numbers on screen are from the quiet-machine run of 2026-12-01 (one guest, idle PC);
  the narration and overlays were updated from it.
