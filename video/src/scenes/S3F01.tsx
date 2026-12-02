// Scene 3: fault F01 live on QNX. The real terminal recordings, then the TimeAxis under the log: its cursor
// starts when evccd sends the job and runs at real pace, so the plan pill lands when the log line does.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, clips, f01Events, numbers, scene } from '../data';
import { Terminal } from '../kit/Terminal';
import { TimeAxis } from '../kit/TimeAxis';
import { band, color, contentW, easeInOut, fade, lerp, space, tw } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { FPS } from '../kit/theme';
import { SlotChip, TargetChip } from './parts';
import { AXIS_Y, claim, TERM_FONT, TERM_H_SPLIT, TERM_Y } from './layout';

const s = scene('f01');
const dur = sceneFrames(s);
const cMsg = cue(s, 'The simulated charger');
const cTimer = cue(s, 'an eight-second timer');
const cPlan = cue(s, 'a plan returns');
const cPids = cue(s, 'and the planner');
const PLAN = numbers.f01.planReturnedMs / 1000;
const RETRY = numbers.f01.retryOkMs / 1000;
// "job 1 sent" is the axis origin: place it so the plan pill lands as "a plan returns" is spoken.
const fJ = cPlan - Math.round(PLAN * FPS);
const SPLIT = cMsg - 6; // the full-height terminal gives way to the split view
const AXIS_FROM = cMsg + 18;
// The first terminal recording (clip 01) ends at its last frame; the F01 recording starts when the split view does.
const t1End = SPLIT + 10;

const cursorAt = (f: number): number | null => (f < fJ ? null : Math.min((f - fJ) / FPS, RETRY));

export const S3F01: React.FC = () => {
  const frame = useCurrentFrame();
  const split = tw(frame, SPLIT, 24, easeInOut);
  const termH = lerp(band.contentBottom - TERM_Y - 56 - 24, TERM_H_SPLIT, split);
  const a1 = 1 - tw(frame, SPLIT + 4, 14);
  const a2 = tw(frame, SPLIT + 8, 14);
  const termStyle = { position: 'absolute' as const, left: 0, top: 0 };
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: TERM_Y, width: contentW, height: termH }}>
        <div style={{ ...termStyle, opacity: a1 }}>
          <Terminal
            clip={clips.programs}
            width={contentW}
            height={termH}
            prompt="qnx# "
            camera={[{ at: 0, top: 'follow', fontSize: TERM_FONT }]}
            timeMap={[
              [0, 2.3], // the recording's first 2.3 s (a comment, a prompt) are skipped, so the panel is filled from the first frame
              [cPids, 9.6],
              [cMsg - 4, 13.96],
              [t1End, 13.96],
            ]}
            highlights={[
              { from: 12, to: 118, match: 'QNX replug-qnx 8.0.0', whole: true, label: 'the target: QNX 8.0, a QEMU guest', tone: 'accent', dim: false },
              { from: cPids + 36, to: SPLIT - 6, match: '40r CONDVAR', tone: 'accent2', dim: false },
              { from: cPids + 36, to: SPLIT - 6, match: '10r REPLY', label: 'planner: priority 10, waiting', tone: 'accent', dim: false },
            ]}
          />
        </div>
        <div style={{ ...termStyle, opacity: a2 }}>
          <Terminal
            clip={clips.f01}
            width={contentW}
            height={termH}
            prompt="qnx# "
            camera={[{ at: 0, top: 'follow', fontSize: TERM_FONT }]}
            timeMap={[
              [SPLIT + 6, 0],
              [fJ, 8.262],
              [fJ + Math.round(PLAN * FPS), 11.84],
              [fJ + Math.round(5.0 * FPS), 13.44],
              [fJ + Math.round(5.0 * FPS) + 48, 14.5],
              [fJ + Math.round(5.0 * FPS) + 100, 16.74],
              [fJ + Math.round(5.0 * FPS) + 160, 16.74],
            ]}
            highlights={[
              { from: fJ + 2, to: fJ + 112, match: 'job 1 sent to planner', tone: 'accent', dim: false },
              { from: cPlan - 4, to: cPlan + 120, match: 'decision 1: source=AI', tone: 'accent', dim: false },
              { from: fJ + Math.round(5.0 * FPS) - 2, to: fJ + Math.round(5.0 * FPS) + 150, match: 'attempt 2 ok: charging at 200 A', tone: 'pass', dim: false },
            ]}
          />
        </div>
      </div>

      <TimeAxis
        style={{ position: 'absolute', left: space.margin, top: AXIS_Y, opacity: tw(frame, AXIS_FROM, 10) }}
        from={0}
        to={14}
        width={contentW}
        rows={3}
        ticks={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]}
        unit="s after job 1 was sent"
        start={AXIS_FROM}
        cursorAt={cursorAt}
        markers={[{ at: numbers.deadlineMs.value / 1000, label: 'QNX timer · 8 000 ms', tone: 'accent2', frame: cTimer }]}
        events={f01Events.map((e) => ({ ...e }))}
      />
      <SlotChip scene="f01" slot="axisTL" label={captions.simulation} from={AXIS_FROM} to={dur} mono />
      <ReplayNote from={AXIS_FROM} to={dur} />
      <TargetChip scene="f01" from={0} to={dur} />
    </AbsoluteFill>
  );
};

/** The caption the script requires: the plan is a replay of a live run, so nothing here calls a model. */
const ReplayNote: React.FC<{ from: number; to: number }> = ({ from, to }) => {
  const frame = useCurrentFrame();
  const r = claim('f01', 'axisTR', 'replay caption', from, to);
  const a = fade(frame, from, to, 14);
  return (
    <div style={{ position: 'absolute', left: r.x, top: r.y, width: r.w, padding: '14px 24px', boxSizing: 'border-box', borderLeft: `6px solid ${color.accent}`, background: `${color.panelHi}f2`, borderRadius: 6, fontSize: 28, lineHeight: '38px', fontWeight: 500, color: color.ink, opacity: a }}>
      {captions.replay}
    </div>
  );
};
