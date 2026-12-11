// Overlays for the scenes on the take (doc 15, section 5.3). Times are take times or mark ids ("charging",
// "deadline+2.1"), so they stay on their moment whatever the fit does; positions are take pixels (they follow the
// camera) or fixed film pixels in parts of the stage that stay empty in the take:
//   - chips: lower left, over the empty lower rows of the vehicle pane;
//   - the timer and the speed badge: TIMER_POS, over the empty lower rows of the host pane;
//   - the diagram row: lower right, over the host pane.
import React from 'react';
import { AbsoluteFill, interpolate } from 'remotion';
import { resolveTime } from '../kit/edl';
import { useTake } from '../kit/demo';
import { color, font, type } from '../kit/theme';

export const TIMER_POS = { left: 1430, top: 600 };
const CHIP = { left: 190, top: 806 };
const INK = 'rgba(7,17,31,0.94)';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ramp = (t: number, a: number, b: number, r = 0.25) =>
  interpolate(t, [a, a + r, Math.max(a + r, b - r), b], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

/** Scene seconds of a take time or mark in this scene, or null when it is not in the scene. */
function useAt(at: number | string): number | null {
  const { events, sceneOf } = useTake();
  return sceneOf(resolveTime(at, events));
}

/** A disclosure chip, lower left. `at` may be 0 (the start of the scene); it stays `dur` seconds. */
export const TakeChip: React.FC<{ at: number | string; dur: number; text: string; tone?: string; filled?: boolean }> = ({ at, dur, text, tone = color.muted, filled }) => {
  const { sceneTime } = useTake();
  const s = useAt(at);
  if (s === null) return null;
  const o = s < 0.05 ? (sceneTime < dur ? Math.min(1, (dur - sceneTime) / 0.3) : 0) : ramp(sceneTime, s, s + dur, 0.3); // at the scene start it is there from the first frame
  if (o <= 0) return null;
  return (
    <div style={{ position: 'absolute', ...CHIP, height: 56, padding: '0 24px', borderRadius: 28, display: 'flex', alignItems: 'center', boxSizing: 'border-box', border: `2px solid ${tone}`, background: filled ? tone : INK, color: filled ? color.bg : tone === color.muted ? color.ink : tone, fontFamily: font.sans, fontSize: type.small, fontWeight: 600, whiteSpace: 'nowrap', opacity: o, boxShadow: '0 8px 24px rgba(0,0,0,0.45)' }}>
      {text}
    </div>
  );
};

/**
 * A coloured band that sweeps across a line of the take (left to right) and then stays on it, fading out after
 * `hold` seconds. With `pill`, a pill lands just right of the line; `struck` crosses its text out.
 */
export const Sweep: React.FC<{ at: number | string; box: [number, number, number, number]; tone: string; hold?: number; pill?: string; struck?: boolean }> = ({ at, box, tone, hold = 2.2, pill, struck }) => {
  const { sceneTime, toScreen, px } = useTake();
  const s = useAt(at);
  if (s === null) return null;
  const o = ramp(sceneTime, s, s + hold, 0.2);
  if (o <= 0) return null;
  const p = clamp((sceneTime - s) / 0.45, 0, 1);
  const [x, y] = toScreen(box[0], box[1]);
  const w = box[2] * px;
  const h = box[3] * px;
  const pillIn = clamp((sceneTime - s - 0.35) / 0.3, 0, 1);
  return (
    <AbsoluteFill style={{ opacity: o }}>
      <div style={{ position: 'absolute', left: x - 6, top: y - 4, width: (w + 12) * p, height: h + 8, borderRadius: 8, background: `${tone}38`, borderBottom: `4px solid ${tone}`, boxShadow: `0 0 22px ${tone}55` }} />
      {pill ? (
        <div style={{ position: 'absolute', left: x + w + 24, top: y + h / 2 - 22, height: 44, padding: '0 16px', borderRadius: 22, display: 'flex', alignItems: 'center', background: INK, border: `2px solid ${tone}`, color: tone, fontFamily: font.sans, fontSize: type.small, fontWeight: 700, whiteSpace: 'nowrap', opacity: pillIn, transform: `translateX(${(1 - pillIn) * 16}px)`, textDecoration: struck ? 'line-through' : undefined, textDecorationThickness: 3 }}>
          {pill}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/** An amber flash around the stage when the QNX timer fires. */
export const Flash: React.FC<{ at: number | string }> = ({ at }) => {
  const { sceneTime, area } = useTake();
  const s = useAt(at);
  if (s === null) return null;
  const a = sceneTime < s ? 0 : Math.max(0, 1 - (sceneTime - s) / 0.7);
  if (a <= 0) return null;
  return <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, boxSizing: 'border-box', border: `6px solid ${color.accent2}`, boxShadow: `inset 0 0 90px ${color.accent2}`, opacity: a, borderRadius: 6 }} />;
};

export type RowStep = { id: string; label: string; at: number | string };
/**
 * The vehicle side as a row of three boxes (doc 15: charge port, daemon, planner), lower right on the stage.
 * The step whose time most recently passed is lit. `barred`: a link drawn under the row in red with a cross,
 * from `barredAt` (a link the security policy refuses).
 */
export const ArchRow: React.FC<{ steps: RowStep[]; from: number | string; barred?: [string, string]; barredAt?: number | string }> = ({ steps, from, barred, barredAt }) => {
  const { takeTime, events, sceneTime } = useTake();
  const s0 = useAt(from);
  if (s0 === null || sceneTime < s0) return null;
  const o = clamp((sceneTime - s0) / 0.3, 0, 1);
  const times = steps.map((s) => resolveTime(s.at, events));
  let active = -1;
  times.forEach((t, i) => {
    if (t <= takeTime && (active < 0 || t >= times[active])) active = i;
  });
  const nodeW = 186;
  const gap = 36;
  const pad = 14;
  const w = steps.length * nodeW + (steps.length - 1) * gap + 2 * pad;
  const nodeY = 12;
  const nodeH = 56;
  const h = barred ? 128 : nodeY + nodeH + 12;
  const left = 1738 - w;
  const top = 860 - h;
  const cx = (i: number) => pad + i * (nodeW + gap) + nodeW / 2;
  const barT = barredAt === undefined ? Infinity : resolveTime(barredAt, events);
  const barO = barred ? clamp((takeTime - barT) / 0.4, 0, 1) : 0;
  const idx = (id: string) => steps.findIndex((s) => s.id === id);
  return (
    <div style={{ position: 'absolute', left, top, width: w, height: h, borderRadius: 14, background: INK, boxShadow: '0 12px 32px rgba(0,0,0,0.45), inset 0 0 0 2px rgba(255,255,255,0.12)', opacity: o }}>
      <svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        {steps.slice(1).map((_, i) => (
          <path key={i} d={`M ${cx(i) + nodeW / 2 + 4} ${nodeY + nodeH / 2} L ${cx(i + 1) - nodeW / 2 - 4} ${nodeY + nodeH / 2}`} stroke={i + 1 === active ? color.accent : 'rgba(255,255,255,0.4)'} strokeWidth={4} strokeLinecap="round" />
        ))}
        {barred && barO > 0
          ? (() => {
              const a = cx(idx(barred[0]));
              const b = cx(idx(barred[1]));
              const yb = nodeY + nodeH;
              const mid = (a + b) / 2;
              const dip = h - 16;
              return (
                <g opacity={barO}>
                  <path d={`M ${a} ${yb + 2} C ${a} ${dip}, ${b} ${dip}, ${b} ${yb + 2}`} fill="none" stroke={color.fail} strokeWidth={4} strokeDasharray="8 8" strokeLinecap="round" />
                  <line x1={mid - 14} y1={dip - 30} x2={mid + 14} y2={dip - 2} stroke={color.fail} strokeWidth={6} strokeLinecap="round" />
                  <line x1={mid - 14} y1={dip - 2} x2={mid + 14} y2={dip - 30} stroke={color.fail} strokeWidth={6} strokeLinecap="round" />
                </g>
              );
            })()
          : null}
      </svg>
      {steps.map((s, i) => {
        const on = i === active;
        return (
          <div key={s.id} style={{ position: 'absolute', left: cx(i) - nodeW / 2, top: nodeY, width: nodeW, height: nodeH, borderRadius: 12, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: font.sans, fontSize: type.small, fontWeight: on ? 700 : 500, background: on ? color.accent : 'rgba(255,255,255,0.06)', color: on ? color.accentInk : color.ink, border: on ? '2px solid #fff' : '2px solid rgba(255,255,255,0.22)', whiteSpace: 'nowrap', boxShadow: on ? '0 0 22px rgba(56,211,240,0.6)' : 'none' }}>
            {s.label}
          </div>
        );
      })}
    </div>
  );
};
