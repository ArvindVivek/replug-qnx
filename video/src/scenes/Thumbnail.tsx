// 1280x720 still for YouTube and Devpost: the name, the claim, and the axis with the 8 s QNX timer and the plan
// that comes back before it.
import React from 'react';
import { Sequence } from 'remotion';
import { numbers, product } from '../data';
import { TimeAxis } from '../kit/TimeAxis';
import { color, font } from '../kit/theme';
import { Backdrop, QnxLogo } from '../kit/UI';

export const Thumbnail: React.FC = () => (
  <Sequence from={-90}>
    <ThumbnailArt />
  </Sequence>
);

const ThumbnailArt: React.FC = () => {
  const plan = numbers.f01.planReturnedMs / 1000;
  return (
    <Backdrop>
      <div style={{ position: 'absolute', left: 60, top: 34, right: 60 }}>
        <div style={{ fontFamily: font.title, fontSize: 156, fontWeight: 700, color: color.accent, lineHeight: '170px', letterSpacing: 0 }}>{product.title}</div>
        <div style={{ fontFamily: font.title, fontSize: 58, fontWeight: 700, lineHeight: '68px', marginTop: 6, width: 1000 }}>An AI retry that must beat a QNX deadline</div>
      </div>
      <TimeAxis
        style={{ position: 'absolute', left: 60, top: 372 }}
        from={0}
        to={10}
        width={1160}
        rows={1}
        ticks={[0, 2, 4, 6, 8, 10]}
        markers={[{ at: 8, label: 'QNX timer · 8 000 ms', tone: 'accent2', frame: 0 }]}
        events={[{ at: plan, label: `plan ${plan.toFixed(1)} s`, tone: 'accent', row: 0 }]}
      />
      <div style={{ position: 'absolute', right: 60, bottom: 40, display: 'flex', alignItems: 'center', gap: 20, fontFamily: font.title, fontSize: 44, fontWeight: 700 }}>
        <QnxLogo height={60} />
        <span>8.0</span>
      </div>
    </Backdrop>
  );
};
