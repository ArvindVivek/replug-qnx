// Scene 1: the problem. A charging session on a time axis: plug-in, the charger saying "no fault", and
// a flat stretch where no energy is delivered. Then the published numbers.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { numbers, scene } from '../data';
import { StatCard } from '../kit/Charts';
import { TimeAxis } from '../kit/TimeAxis';
import { band, color, contentW, easeInOut, font, lerp, space, tw, type } from '../kit/theme';
import { cue } from '../kit/timing';
import { Rise, SceneTitle } from '../kit/UI';

const s = scene('problem');
const cNoEnergy = cue(s, 'without any energy');
const cPorts = cue(s, '1,754');
const cSix = cue(s, 'six');

export const S1Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const gap = 40;
  const w = (contentW - gap) / 2;
  // The axis sits lower while only it is on screen, and moves up as the two published numbers arrive.
  const lift = tw(frame, cPorts - 60, 26, easeInOut);
  const axisTop = lerp(400, 292, lift);
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: band.contentTop + 8, width: contentW }}>
        <SceneTitle kicker="A working fast charger, a late weekday evening" title="The session ends. No energy was delivered." start={-16} size={60} />
      </div>
      <TimeAxis
        style={{ position: 'absolute', left: space.margin, top: axisTop }}
        from={0}
        to={1}
        width={contentW}
        rows={2}
        start={-30}
        unit="time"
        events={[
          { at: 0, label: 'cable plugged in', tone: 'plain', row: 0, frame: -20 },
          { at: 0, label: 'charger status: no fault', tone: 'pass', row: 1, frame: -12 },
        ]}
        spans={[{ from: 0.2, to: 1, label: 'no energy delivered', tone: 'fail', row: 0, frame: -8, dur: Math.max(cNoEnergy + 60 - 12, 60) }]}
      />
      <Rise start={-16} style={{ position: 'absolute', left: space.margin, top: axisTop + 222, fontFamily: font.mono, fontSize: type.small, color: color.muted }}>
        an illustrative session: no measurement on this axis
      </Rise>
      <div style={{ position: 'absolute', left: space.margin, top: 580, display: 'flex', gap }}>
        <StatCard
          value={numbers.cec.ports}
          label="fast-charging ports tested"
          detail="California Energy Commission, 2024 to 2026"
          start={Math.max(0, cPorts - 40)}
          land={cPorts}
          width={w}
          height={240}
        />
        <StatCard
          value={numbers.cec.failedPct}
          decimals={1}
          suffix=" %"
          label="of attempts at working chargers failed"
          detail={`${numbers.cec.okPct.toFixed(1)} % succeeded · DC fast ports`}
          start={Math.max(cPorts + 20, cSix - 40)}
          land={cSix}
          width={w}
          height={240}
          tone={color.fail}
        />
      </div>
    </AbsoluteFill>
  );
};
