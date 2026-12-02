// Scene 5: safety. The C checks throw an unsafe plan away (S03), a welded contactor is a hard stop and the
// planner is never asked (S02), and the QNX security policy denies the planner the charge-port device.
// The gate diagram stays on screen: the unsafe plan travels to it and turns back.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { clips, scene } from '../data';
import { ArchDiagram } from '../kit/ArchDiagram';
import { Terminal } from '../kit/Terminal';
import { contentW, space, tw } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { TERM_FONT } from './layout';
import { TargetChip } from './parts';

const s = scene('safety');
const dur = sceneFrames(s);
const cWelded = cue(s, 'and a fault such');
const cNever = cue(s, 'never sent');
const cAdd = cue(s, 'In addition');
const cPort = cue(s, 'charge-port device');
const TERM = { y: 292, h: 528 };

export const S5Safety: React.FC = () => {
  const frame = useCurrentFrame();
  const aB = tw(frame, cAdd - 8, 14);
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: 124 }}>
        <ArchDiagram
          width={contentW}
          height={150}
          nodes={[
            { id: 'planner', x: 0, y: 20, w: 400, h: 110, title: 'planner', mono: true, tone: 'accent', at: 0 },
            { id: 'gate', x: 680, y: 20, w: 400, h: 110, title: 'checks in C', mono: true, tone: 'pass', barred: true, at: 4 },
            { id: 'evccd', x: 1360, y: 20, w: 400, h: 110, title: 'evccd', mono: true, tone: 'accent2', at: 8 },
          ]}
          edges={[
            { from: 'planner', to: 'gate', at: 12, label: 'an unsafe plan', tone: 'fail', packets: { from: 20, to: dur - 6, period: 70, stopAt: 0.9 } },
            { from: 'gate', to: 'evccd', at: 24, label: 'only a safe plan', tone: 'pass', dashed: true },
          ]}
        />
      </div>

      <div style={{ position: 'absolute', left: space.margin, top: TERM.y, opacity: 1 - aB }}>
        <Terminal
          clip={clips.safety}
          width={contentW}
          height={TERM.h}
          prompt="qnx# "
          camera={[{ at: 0, top: 'follow', fontSize: TERM_FONT }]}
          timeMap={[
            [0, 6.2],
            [78, 6.2],
            [96, 11.2],
            [110, 13.9],
            [138, 16.0],
            [158, 17.4],
            [172, 19.1],
            [186, 19.9],
            [192, 20.09],
            [dur, 20.09],
          ]}
          highlights={[
            { from: 8, to: cWelded + 20, match: 'ai_verdict=REJECT_RANGE', tone: 'fail', label: 'the checks refuse it', dim: false },
            { from: cNever - 6, to: cAdd - 4, match: 'NO_RETRY_HARD_EXIT', tone: 'accent2', dim: false },
            { from: cNever - 3, to: cAdd - 4, match: 'source=NONE', tone: 'accent', label: 'the planner was never asked', dim: false },
          ]}
        />
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: TERM.y, opacity: aB }}>
        <Terminal
          clip={clips.policy}
          width={contentW}
          height={TERM.h}
          prompt="qnx# "
          camera={[{ at: 0, top: 'follow', fontSize: TERM_FONT }]}
          timeMap={[
            [cAdd - 8, 5.0],
            [cAdd + 30, 5.9],
            [cAdd + 60, 8.0],
            [cAdd + 78, 9.55],
            [cPort - 56, 10.28],
            [dur, 10.28],
          ]}
          highlights={[{ from: cPort - 52, to: dur, match: 'Operation not permitted', nth: 0, whole: true, tone: 'fail', label: 'refused by the security policy', dim: false }]}
        />
      </div>
      <TargetChip scene="safety" from={0} to={dur} />
    </AbsoluteFill>
  );
};
