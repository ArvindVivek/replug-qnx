// TimeAxis: a horizontal time axis with pills for events, dashed vertical markers (a deadline), spans
// (a flat stretch with nothing happening) and a cursor that travels it at a pace the scene chooses.
// Everything is drawn left to right. Used by Replug for the 8 s deadline; also fits any "what happened
// when" picture (ticks in seconds, or none).
import React from 'react';
import { useCurrentFrame } from 'remotion';
import { color, font, linear, tw, type } from './theme';

type Tone = 'accent' | 'accent2' | 'pass' | 'fail' | 'plain';
const toneColor: Record<Tone, string> = { accent: color.accent, accent2: color.accent2, pass: color.pass, fail: color.fail, plain: color.muted };

export type AxisEvent = {
  at: number;
  label: string;
  tone?: Tone;
  /** 0 is the row next to the axis, 1 the next one up, and so on. */
  row?: number;
  strike?: boolean;
  /** The pill ends at `at` instead of starting there (near the right edge). */
  align?: 'left' | 'right';
  /** Frame at which it appears. Default: the frame at which the cursor reaches `at`. */
  frame?: number;
};
export type AxisMarker = { at: number; label: string; tone?: Tone; /** Frame at which it is drawn. */ frame?: number };
export type AxisSpan = { from: number; to: number; label?: string; tone?: Tone; row?: number; frame: number; dur?: number };

export const ROW_PITCH = 64;
export const PILL_H = 52;

/** Height of the block for a given number of pill rows (rows, axis, tick labels, marker labels). */
export const axisHeight = (rows: number) => rows * ROW_PITCH + 12 + 4 + 52 + 48;

export const TimeAxis: React.FC<{
  from: number;
  to: number;
  width: number;
  /** Tick values; labelled with `tickLabel`. Empty for an axis without numbers. */
  ticks?: number[];
  tickLabel?: (v: number) => string;
  /** Text under the right end of the axis, e.g. "s after the job was sent". */
  unit?: string;
  rows: number;
  events?: AxisEvent[];
  markers?: AxisMarker[];
  spans?: AxisSpan[];
  /** Cursor position (axis units) at a frame, or null for no cursor. Must not decrease. */
  cursorAt?: (frame: number) => number | null;
  /** Frame at which the axis line starts to draw. */
  start?: number;
  style?: React.CSSProperties;
}> = ({ from, to, width, ticks = [], tickLabel = (v) => String(v), unit, rows, events = [], markers = [], spans = [], cursorAt, start = 0, style }) => {
  const frame = useCurrentFrame();
  const px = (v: number) => ((v - from) / (to - from)) * width;
  const axisY = rows * ROW_PITCH + 12;
  const height = axisHeight(rows);
  const line = tw(frame, start, 24, linear);

  const appearFrame = (e: { at: number; frame?: number }): number | null => {
    if (e.frame !== undefined) return e.frame;
    if (!cursorAt) return start;
    for (let f = 0; f <= frame; f++) {
      const v = cursorAt(f);
      if (v !== null && v >= e.at - 1e-9) return f;
    }
    return null;
  };

  const cur = cursorAt ? cursorAt(frame) : null;
  return (
    <div style={{ position: 'relative', width, height, fontFamily: font.sans, ...style }}>
      {/* the axis line and ticks */}
      <div style={{ position: 'absolute', left: 0, top: axisY - 2, width: width * line, height: 4, background: color.line, borderRadius: 2 }} />
      {ticks.map((v) => (
        <React.Fragment key={v}>
          <div style={{ position: 'absolute', left: px(v) - 1, top: axisY - 2, width: 2, height: 14, background: color.muted, opacity: line }} />
          <div style={{ position: 'absolute', left: px(v) <= 40 ? 0 : px(v) >= width - 40 ? width - 80 : px(v) - 40, width: 80, top: axisY + 14, textAlign: px(v) <= 40 ? 'left' : px(v) >= width - 40 ? 'right' : 'center', fontFamily: font.mono, fontSize: type.small, lineHeight: '34px', color: color.muted, opacity: line }}>{tickLabel(v)}</div>
        </React.Fragment>
      ))}
      {unit ? (
        <div style={{ position: 'absolute', right: 0, top: axisY + 52, fontFamily: font.mono, fontSize: type.small, lineHeight: '34px', color: color.muted, opacity: line, whiteSpace: 'nowrap' }}>{unit}</div>
      ) : null}

      {/* spans: a stretch of the axis where nothing is delivered */}
      {spans.map((s, i) => {
        const g = tw(frame, s.frame, s.dur ?? 40, linear);
        const tone = toneColor[s.tone ?? 'plain'];
        const rowY = axisY - (s.row ?? 0) * ROW_PITCH - ROW_PITCH + 6;
        return (
          <React.Fragment key={i}>
            <div style={{ position: 'absolute', left: px(s.from), top: axisY - 5, width: (px(s.to) - px(s.from)) * g, height: 10, borderRadius: 5, background: tone }} />
            {s.label ? (
              <div style={{ position: 'absolute', left: px(s.from), width: px(s.to) - px(s.from), top: rowY, height: PILL_H, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: type.small, fontWeight: 600, color: tone, whiteSpace: 'nowrap', opacity: tw(frame, s.frame + (s.dur ?? 40) * 0.5, 14) }}>{s.label}</div>
            ) : null}
          </React.Fragment>
        );
      })}

      {/* markers: dashed vertical lines */}
      {markers.map((m, i) => {
        const f0 = m.frame ?? start;
        const a = tw(frame, f0, 18);
        const tone = toneColor[m.tone ?? 'accent2'];
        return (
          <React.Fragment key={i}>
            <svg width={6} height={axisY + 20} style={{ position: 'absolute', left: px(m.at) - 3, top: 0, overflow: 'visible', opacity: a }}>
              <line x1={3} y1={0} x2={3} y2={(axisY + 20) * a} stroke={tone} strokeWidth={4} strokeDasharray="12 8" />
            </svg>
            <div style={{ position: 'absolute', left: px(m.at) - 220, width: 440, top: axisY + 52, textAlign: 'center', height: 40, lineHeight: '40px', fontFamily: font.mono, fontSize: type.small, fontWeight: 700, color: tone, whiteSpace: 'nowrap', opacity: a }}>{m.label}</div>
          </React.Fragment>
        );
      })}

      {/* the cursor */}
      {cur !== null && cur >= from && cur <= to ? (
        <>
          <div style={{ position: 'absolute', left: px(cur) - 1.5, top: 4, width: 3, height: axisY, background: color.ink, opacity: 0.9, zIndex: 1 }} />
          <div style={{ position: 'absolute', left: px(cur) - 8, top: axisY - 8, width: 16, height: 16, borderRadius: 8, background: color.ink, zIndex: 1 }} />
        </>
      ) : null}

      {/* events: pills with a stem down to the axis */}
      {events.map((e, i) => {
        const f0 = appearFrame(e);
        if (f0 === null) return null;
        const a = tw(frame, f0, 14);
        const tone = toneColor[e.tone ?? 'accent'];
        const row = e.row ?? 0;
        const top = axisY - ROW_PITCH * (row + 1) + 6;
        const x = px(e.at);
        return (
          <React.Fragment key={i}>
            <div style={{ position: 'absolute', left: x - 1, top: top + PILL_H, width: 2, height: (axisY - top - PILL_H) * a, background: tone, opacity: 0.8 }} />
            <div
              style={{
                position: 'absolute',
                ...(e.align === 'right' ? { right: width - x } : { left: x }),
                top: top + (1 - a) * 8,
                height: PILL_H,
                display: 'flex',
                alignItems: 'center',
                padding: '0 18px',
                borderRadius: PILL_H / 2,
                border: `2px ${e.strike ? 'dashed' : 'solid'} ${tone}`,
                background: `linear-gradient(${tone}26, ${tone}26), ${color.bg}`,
                color: tone,
                fontSize: type.small,
                fontWeight: 600,
                whiteSpace: 'nowrap',
                textDecoration: e.strike ? 'line-through' : 'none',
                textDecorationThickness: 3,
                boxSizing: 'border-box',
                opacity: a,
                zIndex: 2,
              }}
            >
              {e.label}
            </div>
          </React.Fragment>
        );
      })}

    </div>
  );
};
