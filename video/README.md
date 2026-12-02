# Replug demo video

The demo video is a program: [Remotion](https://www.remotion.dev) (React) draws every frame from the
real inputs in this repo, and one command renders the MP4. Nothing is edited by hand. The length is
2:52 (172 s, under the 3:00 limit), 1920x1080 at 30 fps.

- `clips/*.cast`: terminal recordings made on the QNX 8.0 guest. They are replayed as text, so every
  character on screen is the recording's.
- `../evidence/host-rows.txt`: the 74-row retry table that scrolls past in scene 2.
- `src/data.ts`: the timeline, the narration and every number on screen, each with the evidence file it
  comes from.
- `../docs/voiceover-script.md`: the narration; the scene times in `src/data.ts` are copied from it, and
  the words are copied exactly.

## Render it (macOS, Linux or Windows)

Prerequisites: Node 20 or newer and npm. Nothing else: Remotion downloads its own headless browser on the
first render and ships its own ffmpeg, and the fonts come from npm.

```
cd video
npm ci
npm run render        # writes out/replug-demo-draft.mp4 (1920x1080, 30 fps, H.264), about 2 minutes
npm run thumbnail     # writes ../media/thumbnail.png (1280x720)
npm run frames        # optional: review frames every 5 s into out/frames/ (or: npm run frames -- 12 47.5)
npm run audit         # optional: re-renders at quarter size and checks the layout rules in the real DOM
npm run studio        # optional: preview and scrub in the browser
```

`npm run render` uses four browser tabs (`--concurrency=4`); pass `-- --concurrency=8` on a machine with
memory to spare. On macOS nothing in the project is platform specific.

## Add the voiceover

Record the narration from `docs/voiceover-script.md` and save it as `video/voiceover.mp3`, then run
`npm run render` again.

- With the file present it is the soundtrack and the captions are left out.
- Without it the video is silent and the narration is burned in as captions (this is the draft in `out/`).
- Scene lengths are the same either way; they come from `src/data.ts`, not from the audio. Read each
  scene to its time in the script (the table in `docs/voiceover-script.md`). If a take is longer, the
  script says what to drop first.
- Force captions on or off with `npm run render -- --props='{"captions":"on"}'` (or `"off"`).

Picture changes inside a scene are tied to phrases of the narration (`cue(scene, 'a plan returns')`), and
the phrase times are estimated from the words. If one lands early or late against the real recording,
nudge it in the scene file with the third argument, in seconds: `cue(s, 'a plan returns', -0.3)`.

## The identity: "the eight-second line"

Automotive night: a cool near-black blue, electric cyan for Replug's own path (the AI), amber for the
deadline and the table, and a thin horizontal timeline that rules every scene.

| | |
|---|---|
| Palette | background `#07111f`, surfaces `#0f1b2e` and `#162640`, text `#eef3fa`, muted `#9db0c8`; cyan `#38d3f0` (the AI path), amber `#f5b63c` (the deadline and the table), green `#5ddc9a`, red `#ff6b6b` |
| Type | Space Grotesk 500/700 for titles (tracking 0), IBM Plex Sans 400/500/600 for text, IBM Plex Mono 400/600 for terminals, log lines and the product name; all from `@fontsource`, so no network is needed |
| Motion | a left-to-right sweep: the 3 px cursor on the timeline at the bottom travels the whole video at real pace, arrows and bars draw left to right, and scenes change with a 14-frame wipe from the left |
| Signature | `TimeAxis` (`src/kit/TimeAxis.tsx`): an axis with the deadline as a dashed amber line at 8 s, events as pills, and a cursor that runs at real pace. In scene 3 its origin is the log line "job 1 sent to planner" and the plan pill lands at 3 551 ms; in scene 4 the same axis shows the timer firing at 8.001 s, the table plan, and the late plan struck through and refused |

Scenes (times from the script):

| # | Time | On screen |
|---|---|---|
| 1 The problem | 0:00 | A charging session on the axis: plug-in, "charger status: no fault", a flat "no energy delivered" stretch; then the published figures (1,754 ports, 6.0 %), attributed in plain words to the California Energy Commission |
| 2 What Replug is | 0:20 | The 74-row table scrolling; the ChargeX "case-by-case ... future work" sentence; then the architecture: evccd, the planner, the model, and the barred "checks in C" gate |
| 3 Live on QNX: fault F01 | 0:50 | Recordings 01 and 02; the axis cursor starts when evccd sends the job; "message-level charger simulation" and the replay caption |
| 4 Live on QNX: the deadline | 1:32 | Recording 03 with the axis to 14 s; then ten runs as rows (+1 ms, refused) |
| 5 Live on QNX: safety | 1:52 | The gate diagram with an unsafe plan turned back; recordings 04 and 07 (`REJECT_RANGE`, `NO_RETRY_HARD_EXIT`, "Operation not permitted") |
| 6 The real result | 2:08 | Faults repaired out of 10 for five retry modes; "5 of 10 held out", "no control case broken"; the median and the slowest answer time together |
| 7 Measured on QNX | 2:31 | End of recording 06, three counts (18 of 18, 8 of 8, 472), "virtual machine, no vehicle"; the end card from 2:45 |

## What the kit enforces

The rules of `qnx-hackathon/docs/13-video-designs.md` are code, not intentions:

- **No mid-word wraps.** Every text container inherits `overflow-wrap: normal; hyphens: none; word-break:
  keep-all; text-wrap: balance`. Terminal recordings are re-flowed by `scripts/prep.mjs` at word breaks
  with a hanging indent (the `.cast` and `.txt` files are never changed), and the build stops if a single
  word is longer than the line. For fit, `npm run audit` measures the real rendered text.
- **Terminal text is 28 px, 100 columns.** The brief says 30 px and 100 columns, but 100 columns of
  mono at 30 px are 1800 px and the margins leave 1760; 28 px is the common minimum and fits exactly.
  `slog2info` lines lose their date, pid and repeated name column for width (`11:48:19.976  evccd
  attempt 1 ...`); every message is untouched.
- **Label slots.** Chips and captions are placed in named slots in `src/scenes/layout.ts`. Two labels
  in one slot at the same time, or a label shown for under 1.8 s, stops the render with a message.
- **Minimum holds.** Terminal highlights stay until their phrase is spoken; counters start at least a
  second before the end of their scene; the 8 s marker is drawn before the cursor reaches it.
- **Dense first 3 s.** Frame 0 already has the header, the timeline rule, the title, and the axis with its
  pills drawing in.
- **Audit.** `npm run audit` checks every frame for text under 28 px, text outside the 80 px margins or the
  content band, text spilling out of its box, and overlapping text, and exits non-zero if it finds any.

Where the video shortens real time it says so on screen: in scene 4 the wait for the late plan is
shortened and a chip says "waiting for the late plan, shortened". The wait between "job sent" and the
decision, which is the measurement, is shown at real pace in scenes 3 and 4.

## Layout of the project

```
kit.config.json     which clips and tables to load, and the output names
scripts/prep.mjs    casts -> screen snapshots (through a terminal emulator), tables, assets -> public/
scripts/render.mjs  prep, then render (video or thumbnail)
scripts/frames.mjs  review frames from the MP4
scripts/audit.mjs   layout audit of every frame
src/kit/            reusable: nothing in here knows about Replug
  theme.ts          colors, type scale, layout bands, motion numbers
  timing.ts         scene specs, cue(scene, phrase), caption chunks
  Terminal.tsx      plays a .cast: pacing map, camera, typed commands, highlight boxes
  TimeAxis.tsx      the signature axis (new in this repo, reusable)
  Charts.tsx        Counter, StatCard, BarChart, StackedBar, RangeChart, SourceLine
  ArchDiagram.tsx   boxes, barred gates, arrows that draw themselves, packets that can turn back
  UI.tsx            Header, TargetBadge, QnxLogo, SceneTitle, Chip, Rise, Captions, SceneRule
  Audit.tsx         the layout audit
src/data.ts         entry-specific: scenes, narration, numbers and their sources
src/scenes/         entry-specific: one file per scene, layout.ts (slots), parts.tsx (end card)
src/Video.tsx       scenes in order, header, rule, captions or voiceover
```

`src/generated/` and `public/` are written by `prep` and are not committed. The QNX logo is
`assets/brand/qnx-logo.png`, shown whole and in its own colors; no other logos are used.

## The draft

`out/replug-demo-draft.mp4` is the silent render with the narration burned in as captions, so the timing
can be reviewed before recording. Every number in it is the one in `evidence/`; the quiet-machine run of
2026-12-01 for QNX timings and the live kill check of 2026-11-29 for scene 6.
