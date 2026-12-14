# Replug demo film: shots

"Eight seconds": a directed product demo, about 2:55 (limit 2:58, hard limit 3:00), 1920x1080 at 30 fps.
The narration is `docs/voiceover-script.md`; this file is the picture. Both use the same eleven paragraph
numbers. The film is built by `video/` (Remotion); nothing is edited by hand.

## Where the pictures come from

- **The take:** `video/footage/take.mp4`, one continuous screen recording (127.57 s, 2880x1620) of Replug on
  the QNX 8.0 guest (QEMU/KVM, security-policy image), made on 2026-12-11 by `video/take/demo.sh`. Three
  terminal panes: the guest's log (`slog2info -w`), a guest shell (`qnx#`), and the host shell. Six of the
  eleven paragraphs play over it. How it was recorded, and how to record it again, is in
  `video/take/README.md`.
- **The marks:** `video/footage/take.events.json` names the moments of the take (`job1`, `deadline`,
  `refused`, ...), with the box of the line on screen and, for log lines, the log time as the mark's value.
  Every zoom, tag and the axis are placed by mark, never by hand-typed times.
- **The edit:** `video/footage/EDL.json` says which stretch of the take each paragraph shows; the build fits
  it to the voice (`npm run take` prints the fit).
- **Graphics:** paragraphs 1, 4, 9, 10 and 11, drawn from `video/src/data.ts`, where every evidence number
  names its file.
- **The signature:** an eight-second axis under the picture for the whole film, with the QNX timer as an
  amber line at 8.0 s. Its cursor is driven by the log timestamps in the take.

Times below were measured on the placeholder voice (`npm run voice -- --say`); the final film, built on macOS on
2026-12-14 with the recorded voice, runs 2:51.9. Every picture cue follows its words.

## Paragraphs

| # | Time | Source | Picture |
| --- | --- | --- | --- |
| 1 The problem | 0:00 | graphic | The axis draws in large. "plugged in" at 0 s, a red "no energy delivered" span growing one second per second, "charger: no fault"; "6 in 100 attempts fail at a working charger" with "California study · 1,754 charge ports". The axis settles into the band under the picture. |
| 2 The setup | 0:14 | take 1.4-18.5 s, 0.9x, last frame held 1.4 s | The tmux header and the whole log at 1.6x as the panes come up and the three programs start. Chips: the virtual-machine line (4.6 s), then "message-level charger simulation" (5 s). "QNX timer 8 s" in the timestamp column of `deadline 8000 ms` until "eight-second deadline" has been said; at "the process list" the camera moves to the `pidin` rows, "priority 40" and "priority 10" after their text as each is named. A row diagram (charge port, evccd, planner) lights as each starts. |
| 3 A live retry | 0:34 | take 18.5-36.9 s, 1.0x | `echo plug > /dev/evcc` typed (1.8x). The whole log at 1.6x while the first attempt fails and the job goes to the planner; "live model call". The timer counts from `job 1 sent` while the axis cursor runs; the plan lands at 2.214 s on the axis and the timer holds 2.2 s until the narration says it. Zoom on `decision 1: source=AI verdict=OK`, "C checks pass"; then the charging line (held 0.33 s when it arrived) at 1.8x and the green "charging" tag on `charging at 200 A` as the narration reaches it. |
| 4 The design | 0:53 | graphic | The guest (QNX logo) and the host: evccd at priority 40, the planner at 10, the bridge and the model on the host, the barred "checks in C" gate, the charger simulator. Packets travel planner to bridge to model; the plan passes the gate; "QNX timer · 8 s" lands on evccd. |
| 5 The deadline | 1:05 | take 45.9-66.9 s, 1.0x | Zoom on the host command `replug start ... --delay-ms 12000` while the twelve-second delay is named. Zoom on the log as the same fault repeats: "recorded answer, replayed"; `holding the plan 12000 ms`, "held 12 s". The axis cursor runs from `job 1 sent` to the amber line; at `AI late, using table` the stage flashes amber, zoom, "fired 8,001 ms" held through "one millisecond late"; `RESULT source=TABLE` is in view at "falls back to the table". |
| 6 The fallback | 1:27 | take 66.9-82.2 s, 1.0x | Zoom on the log and `pidin`. The chip "table alone: no charge"; `RESULT source=TABLE ok=0` marked red; "still priority 10" after the planner's `pidin` row as it is named. `plan 1 refused: late` is on screen from 0.3 s in; at "refuses it" a red tag, struck "late plan"; the axis lands a struck 14.131 s. |
| 7 Safety | 1:42 | take 82.2-106.7 s (waits 3.9x, actions 1.0x) | "unsafe plan injected for the test" (5 s). Zoom on the injected plan's line from its timestamp, then along it to `ai_verdict=REJECT_RANGE` at "out of range", the row marked red. Zoom on the welded-contactor line and `NO_RETRY_HARD_EXIT`, "no retry" at "without a retry". Speed badge on the waits. |
| 8 The security policy | 2:01 | take 108.6-123.4 s (wait 5.2x, then 1.0x) | Zoom on the two `on -T planner_t` commands. Green "allowed" tag on `exit code: 0` for `/dev/evcc` at "may open"; "planner cannot reach it" on `Operation not permitted` for `/dev/cp0` at "refuses"; the row diagram shows the planner-to-port link barred. |
| 9 The result | 2:14 | graphic | "Faults repaired, out of 10": tuned table 2 of 10, table + model 10 of 10. Chips "5 held out", "0 controls broken", "one run". "typical answer 2.5 s · 1 of 30 over 8 s". |
| 10 Measured on QNX | 2:32 | graphic | A zoomed axis 7.980-8.020 s: the target at 8.000, ten dots at 8.001, "+1 ms, 10 of 10". "18 of 18 cases match the host". The virtual-machine line and "no vehicle". |
| 11 End card | 2:45-2:58 | graphic | replug, the tagline, the repo, Apache-2.0, Automotive & Mobility, QNX Global Hackathon 2026, "built for and measured on QNX 8.0", "every number comes from a recorded run". |

Take share: paragraphs 2, 3, 5, 6, 7 and 8 were 108.2 s of 177.6 s, 60.9 %, measured 2026-12-11 with the
placeholder voice (`npm run voice -- --say`, film 2:57.6); the take ranges above are what `npm run take` fitted to
it. In the final film with the recorded voice (2026-12-14) the take is 103.5 s of 2:51.9, 60.2 % (doc 15: 60 to 71 %).

## Rules the build keeps

- **Real time where it matters.** Paragraphs 3, 5 and 6 play at exactly 1.0x and carry no speed badge; the
  wait between `job 1 sent` and the decision is never shortened. The two "holds" (0.33 s on the charging
  line, 0.33 s on the deadline line) are frozen frames, at most 12 frames each. Faster stretches carry a speed
  badge with their rate.
- **Numbers.** Over the take, numbers are either the text on screen or computed from the marks' log times
  (2.214 s, 8,001 ms, 14.131 s). Evidence numbers (6 in 100, 2 and 10 of 10, 2.5 s, 1 of 30, 18 of 18) appear
  only in the graphic paragraphs, each with its file in `video/src/data.ts`.
- **Disclosure.** "QNX 8.0 in a QEMU/KVM virtual machine, not device hardware" for at least 4 s in paragraphs
  2 and 10; "message-level charger simulation" in paragraph 2; "live model call" on the live call;
  "recorded answer, replayed" on the held plan; "unsafe plan injected for the test"; "table alone: no charge";
  "one run"; "no vehicle".
- **Branding.** The QNX logo only; no other marks. No file paths, hashes or keys on screen.
- **Readability.** While the take plays at speed the camera is at 1.6x or more, so the line being narrated is
  at least 40 px tall when it is spoken (41 px at 1.6x, 46 px at 1.8x). The take is wide only while the camera
  settles at a paragraph start (under 2 s) or during a sped-up wait with its badge; `npm run audit` fails on a
  wide stretch longer than 2 s. Tags are five words
  or fewer, held at least 1.8 s, as tall as their row, and sit in its timestamp column or its blank tail, so
  they cover no output that is read.

## Narration and picture

Every sentence that names a value on screen was checked on a still rendered at the moment the word is spoken
(first on the placeholder voice, then on the recorded voice): the value is in view, and its row is at least 40 px tall. Paragraph 2 starts at take 1.4 s
and plays at 0.9x, so the charger's ready line arrives with "simulated on the host" and the `pidin` rows just
before "priority forty". Paragraph 5 starts at the planner's restart, so the fault arrives just before
"triggered" and the timer's line 0.9 s before "fires". Paragraphs 3 and 6 are real time, so some events come
before their words: in paragraph 3 the charging line appears 7.4 s in and is named at 16.5 s; in paragraph 6
the refusal appears 0.3 s in and is named at 14.3 s. The picture runs on at 1.0x, each event's line stays in
the zoom until it is named, and its tag appears with the words. No value is named before it is on screen.
Slowing those stretches would break the real-time rule.

## What changed from the earlier script

The earlier film replayed seven separate terminal recordings (`video/clips/`) as text. They remain in the repo
as evidence (`docs/build-plan.md` rows 36, 40 and 41 cite them) but no longer feed the film. The film now shows
one continuous take of the product, so every stretch is in increasing take order and nothing is spliced.
