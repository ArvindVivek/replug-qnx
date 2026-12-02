// Scene 1: the problem. A charging session on a time axis: plug-in, the charger saying "no fault", and
// a flat stretch where no energy is delivered. Then the published numbers.
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { numbers, scene } from '../data';
import { StatCard } from '../kit/Charts';
import { TimeAxis } from '../kit/TimeAxis';
import { band, color, contentW, font, space, type } from '../kit/theme';
import { cue } from '../kit/timing';
import { Rise, SceneTitle } from '../kit/UI';

const s = scene('problem');
const cNoEnergy = cue(s, 'without any energy');
const cCec = cue(s, 'The California Energy Commission');
const cSix = cue(s, 'and six percent');

export const S1Problem: React.FC = () => {
  const gap = 40;
  const w = (contentW - gap) / 2;
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top: band.contentTop + 8, width: contentW }}>
        <SceneTitle kicker="A working fast charger, a late weekday evening" title="The session ends. No energy was delivered." start={2} size={60} />
      </div>
      <TimeAxis
        style={{ position: 'absolute', left: space.margin, top: 292 }}
        from={0}
        to={1}
        width={contentW}
        rows={2}
        start={0}
        unit="time"
        events={[
          { at: 0, label: 'cable plugged in', tone: 'plain', row: 0, frame: 4 },
          { at: 0, label: 'charger status: no fault', tone: 'pass', row: 1, frame: 20 },
        ]}
        spans={[{ from: 0.2, to: 1, label: 'no energy delivered', tone: 'fail', row: 0, frame: 12, dur: Math.max(cNoEnergy + 60 - 12, 60) }]}
      />
      <Rise start={20} end={cCec - 6} style={{ position: 'absolute', left: space.margin, top: 574, fontFamily: font.mono, fontSize: type.small, color: color.muted }}>
        an illustrative session: no measurement on this axis
      </Rise>
      <div style={{ position: 'absolute', left: space.margin, top: 560, display: 'flex', gap }}>
        <StatCard
          value={numbers.cec.ports}
          label="fast-charging ports tested"
          detail="California, January 2024 to February 2026"
          source={numbers.cec.source}
          start={cCec}
          width={w}
          height={292}
        />
        <StatCard
          value={numbers.cec.failedPct}
          decimals={1}
          suffix=" %"
          label="of attempts at working chargers failed"
          detail={`${numbers.cec.okPct.toFixed(1)} % succeeded · DC fast ports`}
          source={numbers.cec.file}
          start={cSix}
          width={w}
          height={292}
          tone={color.fail}
        />
      </div>
    </AbsoluteFill>
  );
};
