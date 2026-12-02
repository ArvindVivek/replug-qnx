// Scene 4: the deadline. The planner holds its plan for 10 s; the QNX timer fires at 8 s and the table runs; the
// late plan is refused. The same axis as scene 3, now 14 s long so the late plan has a place. Then ten runs.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, clips, numbers, scene } from '../data';
import { StatCard } from '../kit/Charts';
import { Terminal } from '../kit/Terminal';
import { AxisEvent, TimeAxis } from '../kit/TimeAxis';
import { color, contentW, FPS, space, tw } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { SceneTitle } from '../kit/UI';
import { AXIS_Y, TERM_FONT, TERM_H_SPLIT, TERM_Y } from './layout';
import { SlotChip, TargetChip } from './parts';

const s = scene('deadline');
const dur = sceneFrames(s);
const cRuns = cue(s, 'Across ten runs');
const cTenRuns = cue(s, 'ten runs');
const d = numbers.deadline;
const FIRED = d.firedMs / 1000; // 8.001 s after "job 1 ready"
const LATE = d.lateRefusedMs / 1000; // 13.552 s
const fJ = Math.round(0.7 * FPS);
const fFire = fJ + Math.round(8 * FPS); // the cursor crosses 8.0 here, as the log prints "AI late, using table"
const fLate = fFire + 100; // the wait for the late plan is shortened: 5.55 s shown in 3.3 s
const END = cRuns - 4;

const cursorAt = (f: number): number | null => {
  if (f < fJ) return null;
  if (f <= fFire) return (f - fJ) / FPS;
  if (f <= fLate) return 8 + ((f - fFire) / (fLate - fFire)) * (LATE - 8);
  return LATE;
};

const events: AxisEvent[] = [
  { at: 0, label: 'attempt 1 failed', tone: 'fail', row: 0 },
  { at: 0, label: 'job sent to planner', tone: 'accent', row: 1 },
  { at: FIRED, label: 'table plan runs', tone: 'accent2', row: 0 },
  { at: LATE, label: `late plan ${d.lateRefusedMs.toLocaleString('en-US').replace(',', ' ')} ms`, tone: 'accent', row: 1, strike: true, align: 'right' },
  { at: LATE, label: 'late plan refused', tone: 'pass', row: 0, align: 'right' },
];

export const S4Deadline: React.FC = () => {
  const frame = useCurrentFrame();
  const live = 1 - tw(frame, END - 8, 12);
  const gap = 40;
  const cw = (contentW - gap) / 2;
  return (
    <AbsoluteFill>
      <div style={{ opacity: live }}>
        <div style={{ position: 'absolute', left: space.margin, top: TERM_Y, width: contentW, height: TERM_H_SPLIT }}>
          <Terminal
            clip={clips.deadline}
            width={contentW}
            height={TERM_H_SPLIT}
            prompt="qnx# "
            camera={[{ at: 0, top: 'follow', fontSize: TERM_FONT }]}
            timeMap={[
              [0, 4.9],
              [fJ, 6.105],
              [fFire, 14.245],
              [fFire + 6, 14.28],
              [fFire + 36, 15.4],
              [fFire + 56, 16.9],
              [fFire + 74, 17.7],
              [fFire + 86, 17.9],
              [fLate, 19.865],
              [fLate + 40, 20.96],
            ]}
            highlights={[
              { from: fJ, to: fFire - 6, match: 'job 1 sent to planner', tone: 'accent', dim: false },
              { from: fFire, to: fFire + 80, match: 'AI late, using table', tone: 'accent2', dim: false },
              { from: fLate - 4, to: END, match: 'plan 1 refused: late', tone: 'pass', dim: false },
            ]}
          />
        </div>
        <TimeAxis
          style={{ position: 'absolute', left: space.margin, top: AXIS_Y }}
          from={0}
          to={14}
          width={contentW}
          rows={3}
          ticks={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]}
          unit="s after job 1 was sent"
          start={0}
          cursorAt={cursorAt}
          markers={[{ at: 8, label: 'QNX timer · 8 000 ms', tone: 'accent2', frame: 0 }]}
          events={events}
        />
        <SlotChip scene="deadline" slot="axisTR" label="wait shortened" from={fFire + 14} to={fLate + 20} tone={color.accent2}>
          waiting for the late plan, shortened
        </SlotChip>
      </div>

      <div style={{ position: 'absolute', left: space.margin, top: TERM_Y, width: contentW }}>
        <SceneTitle kicker="10 runs · planner held 10 s" title="Timer error: 1 ms in every run" start={END - 6} size={56} />
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: 330, display: 'flex', gap }}>
        <StatCard value={d.errorMs} suffix=" ms" label="largest timer error" detail={`fired at ${d.firedMs.toLocaleString('en-US').replace(',', ' ')} ms in ${d.runs} of ${d.runs} runs`} start={END - 6} count={false} width={cw} height={300} tone={color.accent2} />
        <StatCard value={d.refused} suffix={` of ${d.runs}`} label="late plans refused" detail="the table plan had already run" start={END - 2} land={cTenRuns} width={cw} height={300} tone={color.pass} />
      </div>
      <RunStrip from={END + 10} n={d.runs} />
      <TargetChip scene="deadline" from={0} to={dur} />
    </AbsoluteFill>
  );
};

/** One tick per run, filled in turn: ten of ten, no per-run text. */
const RunStrip: React.FC<{ from: number; n: number }> = ({ from, n }) => {
  const frame = useCurrentFrame();
  const g = 16;
  const w = (contentW - g * (n - 1)) / n;
  return (
    <div style={{ position: 'absolute', left: space.margin, top: 700, display: 'flex', gap: g }}>
      {Array.from({ length: n }, (_, i) => {
        const a = tw(frame, from + i * 5, 12);
        return <div key={i} style={{ width: w, height: 64, borderRadius: 12, background: color.accent2, opacity: 0.25 + 0.75 * a, transform: `scaleY(${0.4 + 0.6 * a})` }} />;
      })}
    </div>
  );
};
