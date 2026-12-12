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

Times below are with the placeholder voice (`npm run voice -- --say`); the recorded voice moves them, and
every picture cue follows its words.

## Paragraphs

| # | Time | Source | Picture |
| --- | --- | --- | --- |
| 1 The problem | 0:00 | graphic | The axis draws in large. "plugged in" at 0 s, a red "no energy delivered" span growing one second per second, "charger: no fault"; "6 in 100 attempts fail at a working charger" with "California study · 1,754 charge ports". The axis settles into the band under the picture. |
| 2 The setup | 0:14 | take 0.0-18.1 s | The panes come up; the three programs start. Chips: the virtual-machine line (4.6 s), then "message-level charger simulation" (5 s). Zoom on `deadline 8000 ms` with the tag "QNX timer 8 s" in its timestamp column; zoom on the `pidin` rows with "priority 40" and "priority 10" after their text. A row diagram (charge port, evccd, planner) lights as each starts. |
| 3 A live retry | 0:34 | take 18.1-36.5 s, 1.0x | `echo plug > /dev/evcc` typed. "live model call". The timer counts from `job 1 sent` while the axis cursor runs; the plan lands at 2.214 s on the axis. Zoom on `decision 1: source=AI verdict=OK`, "C checks pass"; a 0.33 s hold, then the green "charging" tag on `charging at 200 A`. |
| 4 The design | 0:53 | graphic | The guest (QNX logo) and the host: evccd at priority 40, the planner at 10, the bridge and the model on the host, the barred "checks in C" gate, the charger simulator. Packets travel planner to bridge to model; the plan passes the gate; "QNX timer · 8 s" lands on evccd. |
| 5 The deadline | 1:05 | take 42.0-63.0 s, 1.0x | The planner restarts with `delay 12000 ms` (zoom). "recorded answer, replayed". Zoom on `holding the plan 12000 ms`, "held 12 s". The axis cursor runs from `job 1 sent` to the amber line; at `AI late, using table` the stage flashes amber, zoom, "fired 8,001 ms". |
| 6 The fallback | 1:27 | take 63.0-78.7 s, 1.0x | Zoom on the log and `pidin`. The chip "table alone: no charge" while `RESULT source=TABLE ok=0` is marked red; "still priority 10" after the planner's `pidin` row. At `plan 1 refused: late`, a red tag, struck "late plan"; the axis lands a struck 14.131 s. |
| 7 Safety | 1:42 | take 79.9-103.3 s (waits 1.63x, actions 1.0x) | "unsafe plan injected for the test" (5 s). Zoom on `ai_verdict=REJECT_RANGE`, the row marked red. Zoom on `NO_RETRY_HARD_EXIT`, "no retry". Speed badge on the waits. |
| 8 The security policy | 2:01 | take 107.6-121.8 s (wait 1.32x, then 1.0x) | Zoom on the two `on -T planner_t` commands. Green "allowed" tag on `exit code: 0` for `/dev/evcc`; "planner cannot reach it" on `Operation not permitted` for `/dev/cp0`; the row diagram shows the planner-to-port link barred. |
| 9 The result | 2:14 | graphic | "Faults repaired, out of 10": tuned table 2 of 10, table + model 10 of 10. Chips "5 held out", "0 controls broken", "one run". "typical answer 2.5 s · 1 of 30 over 8 s". |
| 10 Measured on QNX | 2:32 | graphic | A zoomed axis 7.980-8.020 s: the target at 8.000, ten dots at 8.001, "+1 ms, 10 of 10". "18 of 18 cases match the host". The virtual-machine line and "no vehicle". |
| 11 End card | 2:45-2:58 | graphic | replug, the tagline, the repo, Apache-2.0, Automotive & Mobility, QNX Global Hackathon 2026, "built for and measured on QNX 8.0", "every number comes from a recorded run". |

Take share: paragraphs 2, 3, 5, 6, 7 and 8 are 108.2 s of 177.6 s, 60.9 % (doc 15: 60 to 71 %). Measured
2026-12-11 with the placeholder voice (`npm run voice -- --say`, film 2:57.6); the take ranges above are what
`npm run take` fitted to it, and both are measured again on the real recording.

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
- **Readability.** Zooms are at least 1.56x, so a terminal row is at least 40 px tall; tags are five words
  or fewer, held at least 1.8 s, as tall as their row, and sit in its timestamp column or its blank tail, so
  they cover no output that is read.

## Narration and picture

Paragraphs 3 and 6 are real time, so their events finish before the narration describes them: in paragraph 3
the charging line appears about 7.7 s into the paragraph and the narration reaches it near the end; in
paragraph 6 the refusal appears about 4 s in. The picture runs on at 1.0x after each event (the log, the
pidin rows), and the tag for each event stays on screen for at least 1.8 s, so the narration describes
each event in order while it, or its result, is on screen. Slowing those stretches would break the real-time
rule; this is a measured property of the take, not a timing error.

## What changed from the earlier script

The earlier film replayed seven separate terminal recordings (`video/clips/`) as text. They remain in the repo
as evidence (`docs/build-plan.md` rows 36, 40 and 41 cite them) but no longer feed the film. The film now shows
one continuous take of the product, so every stretch is in increasing take order and nothing is spliced.
