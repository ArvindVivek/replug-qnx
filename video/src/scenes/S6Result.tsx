// Scene 6: the real result. Faults repaired out of ten by each retry mode (live model run, one run), with the
// answer-time numbers the script requires to be shown together.
import React from 'react';
import { AbsoluteFill } from 'remotion';
import { numbers, scene } from '../data';
import { BarChart, StatCard } from '../kit/Charts';
import { band, color, font, space, type } from '../kit/theme';
import { cue } from '../kit/timing';
import { Chip, Rise, SceneTitle } from '../kit/UI';

const s = scene('result');
const cTen = cue(s, 'ten faults');
const cHalf = cue(s, 'half of which');
const cTwo = cue(s, 'two of them');
const cAll = cue(s, 'all ten');
const cControl = cue(s, 'and no control');
const f = numbers.faults;
const lat = numbers.latency;

export const S6Result: React.FC = () => {
  const tones: Record<string, string> = { none: color.muted, naive: color.muted, appendix: color.muted, best: color.accent2, ai: color.accent };
  const rows = numbers.modes.map((m) => ({ label: m.label, value: m.fixed, suffix: ` of ${f.total}`, tone: tones[m.key] }));
  const starts = [0, 6, 12, 18, 24];
  const lands = [starts[0] + 24, starts[1] + 24, starts[2] + 24, cTwo, cAll];
  const top = band.contentTop + 8;
  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: space.margin, top, width: 1080 }}>
        <SceneTitle kicker={`${f.total} faults · live model run`} title="Faults repaired out of 10" start={2} size={52} />
        <div style={{ marginTop: 14 }}>
          <BarChart rows={rows} max={f.total} width={1080} labelW={400} valueW={280} rowH={80} start={0} starts={starts} lands={lands} />
        </div>
        <div style={{ display: 'flex', gap: 18, marginTop: 20 }}>
          <Chip start={cHalf} tone={color.accent}>
            {f.heldOut} of {f.total} held out
          </Chip>
          <Chip start={cControl} tone={color.pass}>
            no control case broken
          </Chip>
        </div>
        <Rise start={cTen} style={{ marginTop: 22, fontFamily: font.mono, fontSize: type.small, lineHeight: '38px', color: color.muted }}>
          <div>live model run, 2026-11-29, one run</div>
        </Rise>
      </div>
      <div style={{ position: 'absolute', left: space.margin + 1080 + 80, top, display: 'flex', flexDirection: 'column', gap: 24 }}>
        <StatCard value={lat.p50Ms} suffix=" ms" label="median answer time" detail={`${lat.samples} live calls · ${lat.model}`} start={cHalf + 10} count={false} width={600} height={250} tone={color.accent} />
        <StatCard value={lat.maxMs} suffix=" ms" label="slowest answer" detail={`${lat.over} of ${lat.samples} over the 8,000 ms deadline`} start={cHalf + 26} count={false} width={600} height={250} tone={color.accent2} />
      </div>
    </AbsoluteFill>
  );
};
