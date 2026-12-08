# Replug demo video

The demo video is a program: [Remotion](https://www.remotion.dev) (React) draws every frame from the
real inputs in this repo, and one command renders the MP4. Nothing is edited by hand. The length is
2:52 (172 s, under the 3:00 limit), 1920x1080 at 30 fps.

- `clips/*.cast`: terminal recordings made on the QNX 8.0 guest. They are replayed as text, so every
  character on screen is the recording's.
- `../evidence/host-rows.txt`: the 74-row retry table that scrolls past for the first 8 s of scene 2, then dims.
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

## Record and rebuild on the Mac

Everything the build needs is committed. On the Mac: clone the repo, record one file, run one command.

### 1. Prerequisites

- Node 20 or newer and npm. Nothing else: the audio steps use the ffmpeg that ships inside Remotion
  (`node_modules/@remotion/compositor-*`), so there is no Homebrew step and no Xcode command-line tools.
- `cd video && npm ci`. The first render also downloads Remotion's headless browser (about 100 MB).

### 2. Record one file

Read `../docs/voiceover-script.md` (the section "The script") from the first paragraph to the last, in one
take. One paragraph is one scene.

- Pause about 2 seconds between paragraphs (count "one-thousand-one, one-thousand-two"). Keep the pauses
  inside a paragraph under a second; the step treats the longest gaps as the paragraph breaks.
- Leave about a second of silence at the start and at the end. Both are trimmed.
- If a sentence goes wrong, do not restart the file: pause 2 seconds and read the whole paragraph again, then
  cut the bad take out of the recording (or list the spans, see "Fix a mis-split"). A retake left in the file is
  one paragraph too many and the step stops with a message saying so.
- Quiet room, mouth about a hand-width from the microphone, normal speaking level, no clipping. The level does
  not need to be exact: every paragraph is normalized to one loudness (about -18 LUFS) and the finished
  soundtrack to -16 LUFS.
- Mono or stereo; mp3, wav or m4a (anything ffmpeg reads). Save it as `video/voiceover.mp3`, or pass another
  file with `npm run voice -- --input path/to/file.m4a`. On macOS the Voice Memos folder cannot be read by other
  programs ("Operation not permitted"): drag the recording to Downloads first.
- Commit `voiceover.mp3`. It is a few MB, and it is the source of truth: with it the repo rebuilds the same
  video on any machine.

### 3. Build

```
cd video
npm run render
```

`npm run render` runs the voice step (`scripts/voice.mjs`) and then renders. To run only the voice step and look
at what it found, without rendering: `npm run voice`. To review the whole cut before recording, with a
placeholder voice (macOS `say`, or the Windows synthesizer): `npm run render -- --say`; do not commit the
`src/voice-timing.json` that run writes (run `npm run voice` with no placeholder to restore it).

The voice step:

1. reads the scenes and their words from `src/data.ts` and checks them against the paragraphs of
   `../docs/voiceover-script.md`; it stops, naming the first differing word, if they disagree;
2. finds the paragraph gaps with ffmpeg's silence detector (-38 dB). The N-1 longest gaps (N = the number of
   spoken scenes) are the paragraph breaks, provided they clearly stand out from every other pause;
3. cuts the N takes, trims the silence at both ends of each (-42 dB) and levels them;
4. finds where each sentence, clause and word starts, from the pauses inside the take;
5. sets every scene to its real length (lead + voice + tail; the silent end card keeps its own length) with a
   tidy gap of about 0.9 s between paragraphs, so the video has no dead air; every picture cue follows the
   words it is tied to;
6. writes the outputs below, prints a table (script time, new start, voice length, scene length) and the film
   length. It fails if the film would run over 2:58, saying by how much; if it is only a little long, it first
   speeds the voice up by at most 10 percent (pitch kept) and says so.

| Output | Where | Committed |
|---|---|---|
| `src/voice-timing.json`: scene times, word times, subtitle cues | `src/` | yes, so a render is reproducible |
| `out/voice-clean.wav`: the soundtrack | `out/` | no, rebuilt from the mp3 on every run |
| `out/replug-demo-draft.srt`: subtitles for YouTube | `out/` | no, rebuilt |

The renders are `out/replug-demo-draft-nosubs.mp4` (upload this one to YouTube together with the `.srt`) and
`out/replug-demo-draft.mp4` (subtitles burned in; skip it with `--no-burned`). Subtitle cues are at most two
lines of 42 characters, split between words only. Timing is by pauses, not by speech recognition, so it is
accurate to a fraction of a second, not to the frame.

### 4. Fix a mis-split

If the number of paragraphs found is not the number in the script, the step stops and prints every gap of 0.6 s
or more with its time, and a suggested command. Then either run it with a threshold, so that every gap at least
that long splits (`npm --prefix video run voice -- --min-silence 1.4`). Once it passes, add `"voice": { "minSilence": 1.4 }` to `video/kit.config.json`, because `npm run render` runs the voice step again without the flag and would fail again. Or give the cut times yourself in
`video/voice-splits.json`, which is committed and used automatically:

```
{ "splits": [20.0, 50.7, 81.4, 112.1, 142.8, 173.5] }
```

That is N-1 times in seconds into the recording, one inside each paragraph gap (read them in any audio player).
To leave a retake out, give `"spans": [[from, to], ...]` instead, one `[from, to]` per paragraph.

Other options: `--limit <seconds>` (default 178) and `--script-check off` (skip the comparison with the
script). They can also be set in `kit.config.json` under `"voice"`: `minSilence`, `limit`, `scriptCheck`,
`splits` and `script`.

### 5. Re-time or adjust

Do not edit scene times in `src/data.ts` while a recording exists; the voice step writes them. To move one
picture change, nudge its cue in the scene file: `cue(s, 'this flame graph', -0.3)` (seconds). To change a
scene's length, record it again. If the words in `src/data.ts` change, run `npm run voice` again; the render
stops with "voice-timing.json is stale" otherwise. To go back to estimated times, delete `voiceover.mp3` and run
`npm run voice`.

### 6. What was tested where

Tested on Windows 11 with a synthetic voice (next section), not with a human recording. The pipeline uses only Node and
Remotion's own ffmpeg, so it is meant to behave the same on macOS; the macOS-specific parts (the `say` placeholder, the
arm64 ffmpeg package) have not been run on a Mac. Measured with the test voice (about 2 s between 7 paragraphs, room
noise): the step found 6 gaps for 7 paragraphs, the film came out at 2:54.0 (limit 2:58), 46 subtitle cues were written,
every scene showed the right picture at its cue times in the rendered frames, the soundtrack file measured -16.1 LUFS
integrated at a true peak of -1.5 dB, and the rendered no-subtitles MP4 measured -16.08 LUFS integrated, true peak -4.52 dB
(the AAC mix is mono duplicated to stereo, which lowers each channel by 3 dB). The level is set by gain plus a short look-ahead
limiter inside the voice step, checked with loudnorm's measurement, because loudnorm's own linear mode stops near -18 LUFS on
speech whose peaks leave no headroom and Remotion's ffmpeg has no limiter filter.

### Tests

`scripts/dev/` (Windows only) builds a test recording from the narration in `src/data.ts` with System.Speech,
placing every word itself, so the exact word times are known:

```
node scripts/dev/make-test-voice.mjs                 # out/test-voice/test.mp3 and truth.json
node scripts/voice.mjs --input out/test-voice/test.mp3 --script-check off
node scripts/dev/check-voice.mjs                     # split accuracy, word and subtitle error, silences
node scripts/dev/show-cues.mjs                       # every cue(...) in frames, flags out-of-order ones
```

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
| 2 What Replug is | 0:20 | The 74-row table scrolling for 8 s, then dimmed; the "74" card counting with the scroll; the ChargeX phrase "providing case-by-case guidance for ... specific failure types"; then the full-width architecture: evccd, the planner, the model, and the barred "checks in C" gate |
| 3 Live on QNX: fault F01 | 0:50 | Recordings 01 and 02; the axis cursor starts when evccd sends the job; "message-level charger simulation" and the replay caption |
| 4 Live on QNX: the deadline | 1:32 | Recording 03 with the axis to 14 s; then two full-width cards (1 ms largest timer error, 10 of 10 late plans refused) over a ten-tick strip, one tick per run |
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
scripts/voice.mjs   the voice step: split, cut, level, time the words, subtitles
scripts/dev/        Windows-only test harness for the voice step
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
src/voice-timing.json  written by the voice step; committed
src/Video.tsx       scenes in order, header, rule, captions or voiceover
```

`src/generated/` and `public/` are written by `prep` and are not committed. The QNX logo is
`assets/brand/qnx-logo.png`, shown whole and in its own colors; no other logos are used.

## The draft

`out/replug-demo-draft.mp4` is the silent render with the narration burned in as captions, so the timing
can be reviewed before recording. Every number in it is the one in `evidence/`; the quiet-machine run of
2026-12-01 for QNX timings and the live kill check of 2026-11-29 for scene 6.
