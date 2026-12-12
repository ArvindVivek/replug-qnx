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

type Box = [number, number, number, number];
const CHAR = 24; // take px per terminal character

/**
 * Replug's annotation, a row tag. The take is a terminal log, so a note is set as one more field of the row it
 * names. On a log row the tag takes the row's timestamp column (take x 24 to 312): the log's own gutter, which the
 * narration never reads, and whose time the tag restates as the number it gives. On a row without a timestamp (the
 * process list, a shell command) it is set in the row's blank tail, one character after the text. Either way the
 * row is tinted to exactly its own height, a bar marks its left edge, and the tag has the row's height, so nothing
 * reaches the rows above or below and no text that is read is covered. Everything wipes in from the left, the
 * film's direction (the axis cursor, the paragraph wipe), in the axis's mono type and tones. Tags show only while
 * the camera is zoomed (the zooms are 1.56x to 1.8x, so a row is 40 to 46 px, taller than the tag's 28 px type);
 * a time-column tag must fit its column at the zoom it is shown at (checked here: mono type is 0.6 em wide).
 * Without `text` it only marks the row (tint and bar): for a row whose own words are the note.
 * `box` defaults to the mark's box (its end is where the row's text ends unless `end` says otherwise); `scroll`
 * lists take times (or marks) at which the row moves, and by how much (take px).
 */
const TIME_COL: [number, number] = [24, 312];
const TAG_FONT = 28;
const TAG_PAD = 8;
export const RowTag: React.FC<{ at: number | string; text?: string; place?: 'time' | 'tail'; box?: Box; end?: number; tone?: string; hold?: number; scroll?: { at: number | string; dy: number }[]; struck?: boolean }> = ({ at, text, place = 'time', box: boxProp, end, tone = color.accent, hold = 2.4, scroll = [], struck }) => {
  const { sceneTime, toScreen, px, area, events, takeTime, cam } = useTake();
  const s = useAt(at);
  if (s === null) return null;
  const mark = typeof at === 'string' ? events.events.find((e) => e.kind === 'mark' && e.id === at) : undefined;
  const box = boxProp ?? (mark?.kind === 'mark' ? mark.box : undefined);
  if (!box) throw new Error(`RowTag at ${at}: no box`);
  const o = ramp(sceneTime, s, s + Math.max(1.8, hold), 0.25) * clamp((cam.s - 1.3) / 0.1, 0, 1);
  if (o <= 0) return null;
  const wipe = clamp((sceneTime - s) / 0.35, 0, 1);
  const tagIn = clamp((sceneTime - s - 0.2) / 0.3, 0, 1);
  const dy = scroll.reduce((acc, sc) => (takeTime >= resolveTime(sc.at, events) ? acc + sc.dy : acc), 0);
  const [x0, y0] = toScreen(CHAR, box[1] + dy);
  const [x1] = toScreen(end ?? box[0] + box[2], 0);
  const [t0] = toScreen(TIME_COL[0] - 6, 0);
  const [t1] = toScreen(TIME_COL[1] + 6, 0);
  const h = box[3] * px;
  const left = Math.max(area.x, x0 - 6);
  const need = (text ?? '').length * TAG_FONT * 0.6 + 2 * TAG_PAD;
  if (text && place === 'time' && o >= 1 && need > t1 - t0 - 5) throw new Error(`RowTag "${text}": too long for the time column at ${cam.s.toFixed(2)}x`);
  const tagStyle: React.CSSProperties = {
    position: 'absolute',
    left: (place === 'time' ? t0 + 5 : x1 + CHAR * px) - area.x,
    top: y0 - area.y,
    height: h,
    lineHeight: `${h}px`,
    padding: `0 ${TAG_PAD}px`,
    boxSizing: 'border-box',
    width: place === 'time' ? t1 - t0 - 5 : undefined,
    background: tone,
    color: color.bg,
    fontFamily: font.mono,
    fontSize: TAG_FONT,
    fontWeight: 700,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    clipPath: `inset(0 ${(1 - tagIn) * 100}% 0 0)`,
    textDecoration: struck ? 'line-through' : undefined,
    textDecorationThickness: 3,
  };
  // Inside the stage only: a clip at the stage edge, the same as the take's own.
  return (
    <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, overflow: 'hidden', opacity: o }}>
      <div style={{ position: 'absolute', left: left - area.x, top: y0 - area.y, width: Math.max(0, x1 + 6 - left) * wipe, height: h, background: `${tone}30` }} />
      <div style={{ position: 'absolute', left: left - area.x, top: y0 - area.y, width: 5, height: h, background: tone }} />
      {text ? <div style={tagStyle}>{text}</div> : null}
    </div>
  );
};

/**
 * Dims parts of the take (take-pixel rectangles) while the camera is zoomed (between `from` and `to`, take times
 * or marks, when given), so a zoom shows only the pane it is
 * about: the neighbouring pane, cut by the stage edge, is darkened up to the pane border instead of showing as a
 * sliver of half words.
 */
export const PaneDim: React.FC<{ dim: Box[]; from?: number | string; to?: number | string }> = ({ dim, from, to }) => {
  const { toScreen, px, area, cam, takeTime, events, sceneTime, sceneOf } = useTake();
  // A 0.3 s fade at from and to (scene time); a bound outside the scene is a plain cut on take time.
  const edge = (at: number | string, dir: 1 | -1) => {
    const t = resolveTime(at, events);
    const s = sceneOf(t);
    if (s === null) return dir * (takeTime - t) >= 0 ? 1 : 0;
    return clamp((dir * (sceneTime - s)) / 0.3 + (dir < 0 ? 1 : 0), 0, 1);
  };
  const fade = (from === undefined ? 1 : edge(from, 1)) * (to === undefined ? 1 : edge(to, -1));
  const o = clamp((cam.s - 1.05) / 0.3, 0, 1) * fade;
  if (o <= 0) return null;
  return (
    <div style={{ position: 'absolute', left: area.x, top: area.y, width: area.w, height: area.h, overflow: 'hidden', opacity: o }}>
      {dim.map((d, i) => {
        const [x, y] = toScreen(d[0], d[1]);
        return <div key={i} style={{ position: 'absolute', left: x - area.x, top: y - area.y, width: d[2] * px, height: d[3] * px, background: 'rgba(4,10,20,0.78)' }} />;
      })}
    </div>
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
