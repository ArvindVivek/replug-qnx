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
| `vehicle_shell` | an interactive guest shell (`sh -i`) with the prompt `qnx# ` over `ssh -T` (pane B, started before frame 0; see the deviations) |
| `vehicle_log` | `slog2info -w -b cp_hal -b evccd -b planner` on the guest, through a filter that keeps time, program and message and writes the host's address as "the host" (pane A, started before frame 0; its pane title is the true source command; see the deviations) |

## Panes

| Pane | Title | Size | Content |
|---|---|---|---|
| A | `live (slog2info -w)` | 118 x 16 | the three programs' slog2 lines; planner lines in cyan |
| B | `vehicle` | 68 x 14 | guest shell, prompt `qnx#` |
| C | `host` | 49 x 14 | build host shell, prompt `$` |

## Deviations from doc 15 section 5.2

- **Grid 118 x 33, not 110 x 34.** IBM Plex Mono's line height is 1.3 em, taller than the font doc 15 assumed.
  At 110 columns it fits only 31 rows. Plex Mono 30 px with xterm `scaleHeight` 0.9 gives 118 x 33 cells of
  24 x 47 px (doc 15: about 26 x 47), so the rows are as tall as planned and the text is about 26 px in the film.
  Pane A therefore has 16 rows (doc 15: 17), panes B and C 14 (doc 15: 16).
- **Pane B is cleared on camera** (`clear`, typed) before steps 4, 8 and 10, so the commands the film zooms on
  sit in an empty pane. Those stretches lie under the P4 graphic or in sped-up restart waits.
- **Pane B is 68 columns wide** (doc 15: B and C about equal). `pidin -F '%N %p %J %B'` pads every row to 67
  characters (measured on the guest), and at 64 columns each row wrapped onto a second, blank line. Pane C keeps
  49 columns, enough for its longest line (`$ REPLUG_BRIDGE_MODE=live replug start F01`, 42).
- **The guest shell has no pseudo-terminal.** The security policy gives root no pty (`ls /dev/ptyp0`: Operation
  not permitted), so `ssh -t` fails with "PTY allocation request failed". `vehicle_shell` runs `sh -i` over a
  plain channel: the local terminal echoes what is typed and the guest shell prints the prompt. Its start-up
  warnings about the missing tty go to /dev/null; an ENV file then sends the shell's stderr (prompt and errors,
  such as step 10's `Operation not permitted`) to the screen. The policy itself is unchanged.
- **Dwells are longer than doc 15's column** after steps 3 (12 s) and 7 (13 s), and step 6's pidin starts 0.5 s
  after the table's RESULT. P3 and P6 play at 1.0x and run on into those dwells to match the voice, and step 6 must
  show the planner in `NANOSLEEP` before the late plan is refused (job + 12 s + the live call's latency, 14.131 s
  in this take).
- **Step 4 holds the replayed plan 12 s, not 10 s.** Replay holds the plan for the recorded call's latency plus
  `--delay-ms`. The first attempt at this take (2026-12-11, 10 s) made a fast live call (2.03 s), so the plan
  arrived 12.0 s after the job and evccd refused it before step 6's pidin: pidin showed the planner in `REPLY`,
  not `NANOSLEEP`, and `demo.sh` stopped at step 6 as designed. With 12 s the refusal comes at least 14 s after
  the job whatever the live call's latency, after pidin. The narration says "a twelve-second delay".
- **The host's address is not on screen.** The planner's lines name the bridge's address on the QEMU user network
  (`bridge 10.0.2.2:15119`, `asking 10.0.2.2`, and cp_hal's `simulator 10.0.2.2:PORT`). It is a private
  address, but the film zooms on these lines and it means nothing to a viewer. The pane A filter (`rc.sh`, gawk)
  rewrites ` 10.0.2.2:PORT` as " on the host" and `10.0.2.2` as "the host" in the message field only, so the
  lines read `ready: bridge on the host, ...` and `job 1: asking the host`. The guest's own slog2 logs and
  `evidence/` are unchanged; only the display is filtered.

## Deviations from doc 15 section 5.3 (the film)

- **`video/clips/` stays in the repo.** Doc 15 retires the old terminal recordings. They no longer feed the
  film, but `docs/build-plan.md` (rows 36, 40, 41) and the root README cite them as evidence of those runs, so
  they are kept and described as evidence only.
- **"held 12 s" points at `job 1: holding the plan 12000 ms`**, not at the `delay 12000 ms` line. The delay
  has its own zoom (the host command) when the planner restarts; the holding line is where the hold happens, 2.1 s after the
  job, so the tag sits on the moment the narration describes ("the planner holds it").
- **Two freezes of 10 frames (0.333 s)**, on `attempt 2 ok: charging at 200 A` and on `AI late, using
  table`, where doc 15 allows up to 12. They add the time the fixed 1.0x stretches lack without changing their
  speed. Each freeze holds the frame just before its split point, and a line reaches the screen a frame after its
  logged time (the charging line and the one-row scroll it causes are first on take frame 779, the mark is at
  25.963 s, frame 778.9; "AI late" is first on frame 1831, mark 61.027 s), so the split points are the marks plus
  0.07 s: the frozen frame shows the line it is held for. The overlays that follow the scroll start at
  `charging+0.03`.
- **Paragraph 2 plays at 0.9x** from take 1.4 s, and holds its last frame 1.4 s. Its stretch (to just before
  the cable) is shorter than the paragraph, so the fit slows it to the 0.9x floor; that also puts the charger's
  ready line on "simulated on the host" and the `pidin` rows just before "priority forty". A recorded voice
  refits it (`npm run voice`).
- **Narration after the event in paragraphs 3 and 6.** At exactly 1.0x the take's events come earlier than the
  words that describe them (paragraph 3: the charging line 7.4 s into the paragraph, named at 16.5 s; paragraph
  6: the refusal 0.3 s in, named at 14.3 s). The take runs on at 1.0x after each event, the line stays in the
  zoom until it is named, and its tag is placed on the words (take seconds in `src/scenes/takes.tsx`), so no
  value is named before it is on screen. Speeding up or slowing these stretches would break doc 15's real-time
  rule. Doc 15's own map plans these paragraphs this way.
- **The camera follows the narrated line.** While the take plays at speed the camera stays at 1.6x or more, so
  the narrated row is at least 40 px tall when it is spoken; it is wide only while it settles at a paragraph
  start (under 2 s) or during a sped-up wait, which shows the speed badge. Where a sentence reads several lines
  (the programs starting, the first attempt failing) the view is the header and the whole log at 1.6x. The take
  element carries its row height and rate (`data-row-px`, `data-rate`), and `npm run audit` fails on a wide
  stretch longer than 2 s.
- **Compact badge on the take.** On the six take paragraphs the stage takes the top of the frame, so the full
  header (name, paragraph, "running on QNX 8.0") shows only on graphic paragraphs; the take carries a compact
  QNX logo and "8.0 guest" in the right margin beside the stage, where it covers nothing of the take. It belongs
  to the take's unzoomed frame: it wipes in and out with the take paragraph, and fades out while the camera zooms
  (gone by 1.3x), because a zoomed terminal row runs to the stage edge and the badge would read as covering it.
- **Notes are row tags, never on output being read.** Replug's annotation (`RowTag` in `src/scenes/takeParts.tsx`)
  is set as one more field of the row it names: the row is tinted to exactly its own height, a bar marks its left
  edge, and the tag, as tall as the row, sits in the log row's timestamp column (which the narration never reads;
  the tag gives the number the timestamps measure) or, on rows without a timestamp (pidin, the policy commands),
  in the row's blank tail. Nothing reaches the rows above or below. Tags wipe in from the left like the axis
  cursor and the paragraph wipe, use the axis's mono type, and show only while the camera is zoomed (1.6x to
  1.8x, so a row is at least 40 px tall). The zooms on tagged log lines start at the timestamp column and show the
  whole line. Two lines run too far right for that at 1.6x. The restart's `delay 12000 ms` is
  shown on the host command that sets it (`--delay-ms 12000`); the injected plan's line is read from its
  timestamp and the camera then pans along it to `ai_verdict=REJECT_RANGE`, and the row is only marked (tint and
  bar), since its own words are the note; "table alone: no charge" is a chip, as it is one of the honest-limit lines. A
  time-column tag that does not fit its column at the current zoom stops the render.
- **Zooms dim the neighbouring pane.** Where a zoom's frame crosses a pane border, `PaneDim` darkens the other
  pane up to that border, so the stage edge shows no half words from it. Each tag and dim was checked on a
  full-size still.
- **The overlays follow continuous values, not sparse samples.** The axis cursor is interpolated between two
  marks' log timestamps (real elapsed time), the diagram's pills are step changes at marks that hold until the
  next, and the latency timer holds its final value until it is hidden, then fades. No overlay reads a value
  that can be missing between samples, so none needs a last-value hold.

## Timing accuracy

t0 is the wallclock time of the first captured frame, read from ffmpeg (`-use_wallclock_as_timestamps 1
-debug_ts`); events use bash `$EPOCHREALTIME` on the same clock. `sync-check.sh` (no guest needed) types 30
isolated keys and finds the frame where each lands, then prints frame time minus event time. Measured on `:81`
(2026-12-11, 30 keys): min 12, median 33, mean 31, max 44 ms, so marks land within about one frame.

## The committed take

Recorded 2026-12-11 on the QNX 8.0 guest (QEMU/KVM, 4 vCPUs, security-policy image), the second re-take of
2026-12-11, with the address filter and the 12 s hold (the first re-take stopped at step 6, see the deviations):
127.57 s by ffprobe, 3827 frames, 26 MB, 492 events. Step 1 made one live model call, the take's only one. The plan reached evccd 2.214 s after the job
(`job1` 02:04:35.140, `plan1` 02:04:37.354) and step 3 ended in `charging at 200 A`. In step 5 the deadline
fired 8.001 s after the job (`job2` 02:05:07.092, `deadline` 02:05:15.093), and the late plan was refused
14.131 s after it (02:05:21.223). The earlier take of the same day (127.1 s) showed the host's address and is
replaced. After each attempt `evidence/qnx-live-plans.json` was restored with `git checkout` (live mode
rewrites it).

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
        "policy": [ { "from": "sec1-1.5", "to": "sec1", "kind": "wait" }, { "from": "sec1", "to": "denied+4", "kind": "action" } ] } }

`from`/`to` are seconds or mark ids (a mark id may carry an offset: `"result1+4"`). Scene ids are those in
`src/data.ts`.

Fitting (`fitSegments` in `src/kit/edl.ts`, run by `scripts/take.mjs` inside `npm run render`, `studio` and
`audit`): each scene's stretches are fitted to its length (the voiced length once `src/voice-timing.json`
exists). Action plays at 1x, sped up to 1.15x at most or slowed to 0.9x at least; waits absorb the rest, sped up
to 12x at most (a speed badge shows on them); spare time holds the last frame for 1.5 s at most. A scene that
cannot fit stops the build with its id and how many seconds are too many or too few.

Replug adds `fixed` stretches (doc 15 rule 2: P3 and P5 are never sped up). A fixed stretch always plays at
1.0x. When the scene is longer than its footage, a fixed stretch runs on past `to` toward `until` (more of the
same take, still at 1.0x) before any hold; then a fixed stretch with `since` starts earlier, back toward `since`.
When the scene is shorter than its fixed footage, the build stops and names the scene. `take.mjs` also checks
that the scenes' stretches, in film order, never go back in take time.

`npm test` runs the fitting tests (`src/kit/edl.test.ts`).
