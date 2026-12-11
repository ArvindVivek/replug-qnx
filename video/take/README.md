# The demo take

The film's demo scenes show one real screen recording of the product: a terminal on an X display inside WSL,
typed by a script, with Replug's three programs running on the real QNX 8.0 guest. The script also writes a
log of what happened when (keystrokes, marks, values read from the screen), so the film can zoom, box and
caption exact lines, and draw the eight-second axis from the log's own timestamps.

Takes are recorded on the Windows PC that runs the QNX guest. The Mac only renders: it needs
`footage/take.mp4`, `footage/take.events.json` and `footage/EDL.json`, all committed in this repo.

## Recording

Needs, in WSL (Ubuntu): `Xvfb xterm tmux xdotool x11-utils ffmpeg node gawk`, the IBM Plex Mono font
(`fonts-ibm-plex`), and the product built in `RUN_DIR` (default `~/qnx/replug-qnx`). The guest must run the
image built with the security policy (`docs/windows-runbook.md`), because step 10 shows the policy at work.

    GUEST_CPUS=4 ~/bin/qnx-guest.sh start replug-qnx 2305
    ~/qnx/replug-qnx/scripts/qnx-run.sh push
    export ANTHROPIC_API_KEY=...                      # step 1 makes one live model call; never printed
    bash "/mnt/c/.../replug-qnx/video/take/demo.sh"   # writes video/footage/take.mp4 + take.events.json
    git -C ~/qnx/replug-qnx checkout evidence/qnx-live-plans.json   # live mode rewrites it
    ~/bin/qnx-guest.sh stop replug-qnx

`TAKE_REHEARSE=1` runs the same take in replay mode (no model call); set `TAKE_OUT` to a temp folder so the
committed take is not overwritten. If any step fails (for example the live plan in step 3 is not accepted or
does not end in `charging`), `demo.sh` stops and the whole take is recorded again; the take file is never
trimmed or spliced.

`demo.sh` is the film's script (doc 15 section 5.2, steps 1 to 11). It sources `lib.sh`, which:

- starts Xvfb `:81` at 2880x1620, a full-screen xterm in the film's colours (IBM Plex Mono 30 px, line height
  0.9), and a tmux server with `tmux.conf` (status line, pane titles) and a short `$ ` prompt; `rc.sh` adds the
  helpers below to that shell;
- `take_split h|v PCT TITLE` makes panes; `take_focus`, `take_title`, `take_clear`, `take_send` (no typing);
- `take_type PANE TEXT` types at 45-80 ms per key with jitter (about 16 characters a second), logs one `key`
  event per key with the line's box, then presses Return (`TAKE_NO_ENTER=1` to skip);
- `take_wait_for PANE REGEX [TIMEOUT]` polls `tmux capture-pane` until the text appears;
- `take_mark ID [LABEL] [--line PANE RE | --block PANE RE1 RE2 | --match PANE RE TEXT_RE | --box X Y W H]
  [--value PANE RE TEXT_RE]` logs a named moment, boxed around the last line matching RE (or from RE1 to the
  last line after it matching RE2, or only the text matching TEXT_RE on that line); `--value` stores the text
  matching TEXT_RE (for example the log time of a line) as the mark's `value`;
- `take_record_start` / `take_record_stop` run ffmpeg x11grab (lossless-ish capture to /tmp, then x264 CRF 16,
  30 fps, raised in steps until the file is under 100 MB) and write the events;
- an EXIT trap kills ffmpeg, xterm, tmux and Xvfb. On failure it keeps the temp folder with each pane's text
  and a `failed.png` screenshot.

Helpers in `rc.sh` (each one only shortens a real command, doc 15 section 0):

| Name | Runs |
|---|---|
| `replug` | `scripts/qnx-run.sh` (start, stop, push) |
| `guest` | `ssh` to the guest on port 2305 with the repo's key, one command |
| `vehicle_shell` | an interactive guest shell with the prompt `qnx# ` (pane B, started before frame 0) |
| `vehicle_log` | `slog2info -w -b cp_hal -b evccd -b planner` on the guest, through a filter that keeps time, program and message (pane A, started before frame 0; its pane title is the true source command) |

## Panes

| Pane | Title | Size | Content |
|---|---|---|---|
| A | `live (slog2info -w)` | 118 x 16 | the three programs' slog2 lines; planner lines in cyan |
| B | `vehicle` | 62 x 14 | guest shell, prompt `qnx#` |
| C | `host` | 55 x 14 | build host shell, prompt `$` |

## Deviations from doc 15 section 5.2

- **Grid 118 x 33, not 110 x 34.** IBM Plex Mono's line height is 1.3 em, taller than the font doc 15 assumed.
  At 110 columns it fits only 31 rows. Plex Mono 30 px with xterm `scaleHeight` 0.9 gives 118 x 33 cells of
  24 x 47 px (doc 15: about 26 x 47), so the rows are as tall as planned and the text is about 26 px in the film.
  Pane A therefore has 16 rows (doc 15: 17), panes B and C 14 (doc 15: 16).
- **Pane B is cleared on camera** (`clear`, typed) before steps 4, 8 and 10, so the commands the film zooms on
  sit in an empty pane. Those stretches lie under the P4 graphic or in sped-up restart waits.

## Timing accuracy

t0 is the wallclock time of the first captured frame, read from ffmpeg (`-use_wallclock_as_timestamps 1
-debug_ts`); events use bash `$EPOCHREALTIME` on the same clock. `sync-check.sh` (no guest needed) types 30
isolated keys and finds the frame where each lands, then prints frame time minus event time.

## take.events.json

    { "take": "take.mp4", "width": 2880, "height": 1620, "seconds": 140.2,
      "events": [
        { "t": 1.234, "kind": "key",  "x": 1464, "y": 1182, "w": 1272, "h": 47 },
        { "t": 31.45, "kind": "mark", "id": "job1", "box": [24, 400, 1800, 47], "value": "11:40:59.671" } ] }

`t` is seconds from the first frame. Boxes are take pixels. Kinds: `key`, `mark`, and `move`/`click` (pointer;
not produced by the terminal take). The type is `TakeEvents` in `src/kit/edl.ts`.

## footage/EDL.json

Written by hand after recording: which stretches of the take each scene shows.

    { "scenes": {
        "p3": [ { "from": "plug1", "to": "result1", "kind": "action", "fixed": true, "until": "start2" } ] } }

`from`/`to` are seconds or mark ids. Scene ids are those in `src/data.ts`.

Fitting (`fitSegments` in `src/kit/edl.ts`, run by `scripts/take.mjs` inside `npm run render`, `studio` and
`audit`): each scene's stretches are fitted to its length (the voiced length once `src/voice-timing.json`
exists). Action plays at 1x, sped up to 1.15x at most or slowed to 0.9x at least; waits absorb the rest, sped up
to 12x at most (a speed badge shows on them); spare time holds the last frame for 1.5 s at most. A scene that
cannot fit stops the build with its id and how many seconds are too many or too few.

Replug adds `fixed` stretches (doc 15 rule 2: P3 and P5 are never sped up). A fixed stretch always plays at
1.0x. When the scene is longer than its footage, a fixed stretch runs on past `to` toward `until` (more of the
same take, still at 1.0x) before any hold; when it is shorter, the build stops and names the scene.

`npm test` runs the fitting tests (`src/kit/edl.test.ts`).
