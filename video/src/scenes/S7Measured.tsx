// Scene 7: measured on QNX. The end of the probe and unit-test recording, then the three counts, then the end card.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, clips, numbers, scene } from '../data';
import { StatCard } from '../kit/Charts';
import { Terminal } from '../kit/Terminal';
import { color, FPS, space } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { TERM_FONT } from './layout';
import { EndCard, SlotChip, TargetChip } from './parts';

const s = scene('measured');
const dur = sceneFrames(s);
const cGuest = cue(s, 'On the QNX guest');
const c472 = cue(s, 'and 472');
const cVm = cue(s, 'The platform');
const END = Math.round(14 * FPS); // 165 s into the video: the end card, inside the script's close
const q = numbers.qnx;

export const S7Measured: React.FC = () => {
  const frame = useCurrentFrame();
  const w = 570;
  return (
    <AbsoluteFill>
      {frame < END + 16 ? <Evidence w={w} /> : null}
      <EndCard start={END} />
    </AbsoluteFill>
  );
};

const Evidence: React.FC<{ w: number }> = ({ w }) => {
  return (
    <>
      <div style={{ position: 'absolute', left: space.margin, top: 124 }}>
        <Terminal
          clip={clips.probe}
          width={1760}
          height={334}
          prompt="qnx# "
          camera={[{ at: 0, top: 'follow', fontSize: TERM_FONT }]}
          timeMap={[
            [0, 19.3],
            [200, 19.4],
            [232, 20.75],
            [252, 21.44],
            [268, 21.92],
            [dur, 22],
          ]}
          highlights={[
            { from: 20, to: 176, match: '8 PASS, 0 FAIL', tone: 'pass', dim: false },
            { from: 262, to: END - 6, match: '289/289 checks passed', tone: 'pass', dim: false },
          ]}
        />
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: 490, display: 'flex', gap: 24 }}>
        <StatCard value={q.cases} suffix={` of ${q.cases}`} label="cases run end to end" detail="same decisions as on the host" source={q.casesSource} start={cGuest + 12} width={w} height={292} tone={color.accent} />
        <StatCard value={q.probePass} suffix={` of ${q.probePass}`} label="day-1 probe checks pass" detail="QNX behavior the design needs" source={q.probeSource} start={cGuest + 70} width={w} height={292} tone={color.pass} />
        <StatCard value={q.unitCore + q.unitEvcc} label="unit checks pass on the target" detail={`${q.unitCore} + ${q.unitEvcc}, as on the host`} source={q.unitSource} start={c472} width={w} height={292} tone={color.accent} />
      </div>
      <TargetChip scene="measured" from={0} to={END} />
      <SlotChip scene="measured" slot="targetR" label={captions.vm} from={cVm} to={END} tone={color.accent2} />
    </>
  );
};
