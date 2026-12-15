# Replug demo film

The demo film, "Eight seconds", is a program: [Remotion](https://www.remotion.dev) (React) draws every frame
from the real inputs in this repo, and one command renders the MP4. Nothing is edited by hand. It runs
2:51.9 with my recorded voice (limit 2:58), 1920x1080 at 30 fps. Shots: `../docs/video-script.md`.

- `footage/take.mp4`: one continuous screen recording of Replug on the QNX 8.0 guest, with
  `footage/take.events.json` (the marks: named moments, the box of each line, log times) and
  `footage/EDL.json` (which stretch of the take each paragraph shows). Recorded on Windows by
  `take/demo.sh`; see `take/README.md`. Six of the eleven paragraphs play over it.
- `src/data.ts`: the timeline, the narration and every evidence number on screen, each with the file it
  comes from. Numbers over the take are computed there from the marks' log times.
- `../docs/voiceover-script.md`: the narration; the words in `src/data.ts` are copied from it exactly.

## Render it (macOS, Linux or Windows)

Prerequisites: Node 20 or newer and npm. Nothing else: Remotion downloads its own headless browser on the
first render and ships its own ffmpeg, and the fonts come from npm.

```
cd video
npm ci
npm run render        # writes out/replug-demo.mp4 (1920x1080, 30 fps, H.264), about 2 minutes
npm run thumbnail     # writes ../submission/youtube-thumbnail.png (1280x720)
npm run frames        # optional: review frames every 5 s into out/frames/ (or: npm run frames -- 12 47.5)
npm run audit         # optional: re-renders at quarter size and checks the layout rules in the real DOM
npm run studio        # optional: preview and scrub in the browser
```

`npm run render` uses four browser tabs (`--concurrency=4`); pass `-- --concurrency=8` on a machine with
memory to spare. On macOS nothing in the project is platform specific.

## Record and rebuild on the Mac

Everything the build needs is committed, including the take (`footage/`). On the Mac there is one step:
run `npm run render` (section 3). The recorded voice, `voiceover.mp3`, is committed.
Nothing on the Mac touches QNX. To record the take again, do it on the Windows PC that runs the guest:
`take/README.md`, "Recording".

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
| `out/replug-demo.srt`: subtitles for YouTube | `out/` | no, rebuilt |

The renders are `out/replug-demo-nosubs.mp4` (upload this one to YouTube together with the `.srt`) and
`out/replug-demo.mp4` (subtitles burned in; skip it with `--no-burned`). Subtitle cues are at most two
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
picture change in a graphic paragraph, nudge its cue in `src/scenes/graphics.tsx`: `cue(p9, 'repaired two', -0.3)`
(seconds). Overlays on the take are tied to marks (`src/scenes/takes.tsx`), so the voice does not move them; the
fit (`npm run take`) changes how much of the take each paragraph shows. To change a
scene's length, record it again. If the words in `src/data.ts` change, run `npm run voice` again; the render
stops with "voice-timing.json is stale" otherwise. To go back to estimated times, delete `voiceover.mp3` and run
`npm run voice`.

### 6. What was tested where

The final film was built on macOS on 2026-12-14 with my recorded voice, with caption timing from speech
recognition (whisper-cpp large-v3-turbo). It runs 2:51.9 (limit 2:58); 103.5 s of it (60.2 %) is the real take; 46
caption cues were written; the voice measures -16.0 LUFS integrated at a true peak of -1.9 dB; the 18 video tests
pass; and typecheck and `npm run audit` are clean. The Windows synthetic-voice pipeline (`scripts/dev/`, the Tests
subsection below) is still how the splitter's accuracy was measured. The AAC mix is mono duplicated to stereo, which
lowers each channel by 3 dB in the rendered MP4. The level is set by gain plus a short look-ahead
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

## The identity: "eight seconds"

Automotive night: a cool near-black blue, electric cyan for Replug's own path (the AI), amber for the
deadline and the table, and one eight-second axis that rules the whole film.

| | |
|---|---|
| Palette | background `#07111f`, surfaces `#0f1b2e` and `#162640`, text `#eef3fa`, muted `#9db0c8`; cyan `#38d3f0` (the AI path), amber `#f5b63c` (the deadline and the table), green `#5ddc9a`, red `#ff6b6b` |
| Type | Space Grotesk 500/700 for titles (tracking 0), IBM Plex Sans 400/500/600 for text, IBM Plex Mono for the take's terminals, log values and the product name; all from `@fontsource`, so no network is needed |
| Motion | left to right: the axis cursor, the tint on a tagged take row, bars, and a 14-frame wipe between paragraphs |
| Annotation | row tags (`RowTag`, `src/scenes/takeParts.tsx`): a note is one more field of the row it names. The row gets a tint exactly its own height and a bar at its left edge, wiping in from the left; the tag, a short IBM Plex Mono label (28 px, bold, on its tone: teal, amber for the timer, green, red) exactly as tall as the row, sits in a log row's timestamp column, or after the text of a row without one (pidin, shell). A row whose own words are the note is only marked. No pill, stem or glow, nothing above or below the row, and nothing over output that is read. While a zoom is up, the pane it is not about is dimmed up to the pane border (`PaneDim`) |
| Signature | `AxisBand` (`src/kit/AxisBand.tsx`): 0 s to at least 14 s (one second past the refusal: 15 s for this take) under the stage for the whole film, the QNX timer as a dashed amber line at 8.0 s. In paragraph 1 it is drawn large and settles into the band. Its cursor runs from `job 1 sent` using the log times of the marks, so it shows real seconds: the live plan lands at 2.214 s; the held plan reaches the amber line at 8.001 s, and the late plan is struck at 14.131 s |

## What the kit enforces

- **Stage.** The take fills 1574x886 at the top of the frame (82 %); the axis band is under it (886 to 930);
  nothing else goes below 930. Graphic paragraphs keep their content between 116 and 870.
- **Fit.** `scripts/take.mjs` fits every paragraph's stretch of the take to its voiced length and stops the
  build if one cannot fit. Stretches marked `fixed` play at exactly 1.0x (paragraphs 3, 5 and 6); a freeze is
  at most 0.4 s; stretches are checked to run forward in take time.
- **Speed badge.** Any stretch faster than 1.05x carries a badge with its rate (doc 15 requires one above 1.15x;
  the kit is stricter); stretches at 1.0x or slower (paragraph 2 plays at 0.9x) carry none.
- **Readability.** While the take plays at speed the camera is at 1.6x or more, so the narrated terminal row is at
  least 40 px tall when it is spoken; wide only for a settling shot under 2 s or a sped-up wait with its badge.
- **No mid-word wraps.** Every text container inherits `overflow-wrap: normal; hyphens: none; word-break:
  keep-all; text-wrap: balance`.
- **Audit.** `npm run audit` checks every frame for text under 28 px, text outside the margins or the
  content band, text spilling out of its box, overlapping text, and a take left wide (rows under 40 px at
  normal speed) for more than 2 s, and exits non-zero if it finds any.
  Text over the take (tags, chips, the speed badge) is held to the stage, y 0 to 886, and the side
  margins; what the take itself shows is checked by the stills review. On Windows the renderer's own cleanup can
  throw `kill EPERM` after the frames are done; the audit ignores only that error, so a crash there can no
  longer hide the layout errors it found, and a failed render exits 2 with its message.

## Caption timing

`voiceover.mp3` is a straight conversion of my original recording, `voiceover-original.m4a`, which is kept beside it.

`npm run voice` times every caption word. When `whisper-cli` (whisper.cpp, `brew install whisper-cpp`) and its
model `~/.cache/whisper-models/ggml-large-v3-turbo.bin` are installed, it transcribes each paragraph's take on this
machine, matches the heard words to the script, and starts each clause at the pause the speaker actually made; the
log says "word times from speech recognition (N of M script words heard)". `--asr off` or a missing tool falls back to
the pauses alone ("word times from the pauses only"), which can put a caption up to about 2 s off. The captions'
words always come from the script, never from the transcript. The committed `src/voice-timing.json` was made with
speech recognition on a Mac; a rerun without it (for example on Windows) changes the caption times, so do not commit
that run.

## Layout of the project

```
kit.config.json     output names, the thumbnail, the voice options
footage/            the take, its marks and the EDL (committed)
take/               demo.sh and lib.sh: how the take is recorded (Windows, WSL)
scripts/prep.mjs    assets -> public/, the manifest, then the take fit
scripts/take.mjs    fits footage/EDL.json to the scene lengths, writes src/generated/take.json
scripts/voice.mjs   the voice step: split, cut, level, time the words, subtitles
scripts/dev/        Windows-only test harness for the voice step
scripts/render.mjs  prep, then render (video or thumbnail)
scripts/frames.mjs  review frames from the MP4
scripts/audit.mjs   layout audit of every frame
src/kit/            reusable: nothing in here knows about Replug except AxisBand
  theme.ts          colors, type scale, layout bands, motion numbers
  timing.ts         scene specs, cue(scene, phrase), caption chunks
  edl.ts            the take's types and the fitting (tested by edl.test.ts)
  demo.tsx          DemoTake, Camera, Callout, SpeedBadge, LatencyTimer: the take on the stage
  AxisBand.tsx      the eight-second axis
  TimeAxis.tsx      the thumbnail's axis
  Charts.tsx        Counter, StatCard, BarChart, StackedBar, RangeChart, SourceLine
  ArchDiagram.tsx   boxes, barred gates, arrows that draw themselves, packets that can turn back
  UI.tsx            Header, TargetBadge, QnxLogo, SceneTitle, Chip, Rise, Captions
  Audit.tsx         the layout audit
src/data.ts         entry-specific: scenes, narration, numbers and their sources
src/scenes/         takes.tsx (paragraphs on the take), takeParts.tsx (their overlays), graphics.tsx, Thumbnail.tsx
src/voice-timing.json  written by the voice step; committed
src/Video.tsx       scenes in order, header or badge, the axis, captions or voiceover
```

`src/generated/` and `public/` are written by `prep` and are not committed. The QNX logo is
`assets/brand/qnx-logo.png`, shown whole and in its own colors; no other logos are used.

## Reviewing the cut before the voice

`npm run voice -- --say` times the film with a placeholder voice (macOS `say`, or the Windows synthesizer),
and `npm run studio` shows it. Do not commit the `src/voice-timing.json` it writes (`git checkout
src/voice-timing.json`). `clips/` holds the earlier terminal recordings;
they are evidence cited by `docs/build-plan.md`, not film sources.
