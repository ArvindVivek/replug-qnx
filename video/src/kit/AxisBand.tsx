// The film's signature (doc 15, section 5.2): an eight-second axis under the take, with the amber QNX timer line
// at 8.0 s. It stays on screen for the whole film. In the first scene it is drawn large and settles into the band
// in that scene's last 20 frames; from then on a cursor runs along it whenever a job is waiting on the planner,
// driven by the take's own log timestamps (the `value` of the marks job1, plan1, job2 and deadline), so the axis
// shows real seconds even where the take plays faster or slower than real time.
import React from 'react';
import { interpolate, useCurrentFrame } from 'remotion';
import { scenes, takeScenes, takeFacts } from '../data';
import { DEMO, takeAt } from './demo';
import { resolveTime } from './edl';
import { color, font, FPS } from './theme';
import { sceneFrames, sceneFrom } from './timing';

/** Shared geometry: the axis spans the stage's width, from 0 s to at least 14 s and one second past the take's
 * refusal of the late plan (14.131 s in this take), so the refused pill fits. */
export const AXIS = {
  x0: 172.5,
  x1: 1746.5,
  span: Math.max(14, Math.ceil(takeFacts.refusedAt + 0.5)),
  bigY: 640, // the track in the first scene
  bandY: 908, // the track in the band (stage bottom 886, nothing below 930)
  morph: 20, // frames
};
export const axisX = (s: number) => AXIS.x0 + (s / AXIS.span) * (AXIS.x1 - AXIS.x0);

/** The latest take time shown at film frame g (frozen through the graphic scenes), or null before the take. */
function takeTimeAt(g: number): { t: number; scene: string } | null {
  let out: { t: number; scene: string } | null = null;
  for (const s of scenes) {
    if (!takeScenes.includes(s.id)) continue;
    const fit = DEMO.fits[s.id];
    if (!fit?.ok || g < sceneFrom(s)) continue;
    const local = Math.min(g - sceneFrom(s), sceneFrames(s)) / FPS;
    out = { t: takeAt(fit.pieces, local).take, scene: s.id };
  }
  return out;
}

const pillStyle = (tone: string): React.CSSProperties => ({
  position: 'absolute',
  height: 34,
  top: AXIS.bandY - 17,
  padding: '0 12px',
  borderRadius: 17,
  boxSizing: 'border-box',
  display: 'flex',
  alignItems: 'center',
  fontFamily: font.mono,
  fontSize: 28,
  fontWeight: 700,
  whiteSpace: 'nowrap',
  background: tone,
  color: color.bg,
});

export const AxisBand: React.FC = () => {
  const g = useCurrentFrame();
  const first = scenes[0];
  const settle = sceneFrom(first) + sceneFrames(first);
  const m = interpolate(g, [settle - AXIS.morph, settle], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const y = AXIS.bigY + (AXIS.bandY - AXIS.bigY) * m;
  const draw = interpolate(g, [0, 24], [0.3, 1], { extrapolateRight: 'clamp' }); // the track is drawing in at frame 0
  const w = AXIS.x1 - AXIS.x0;
  const ev = DEMO.events;
  const now = ev ? takeTimeAt(g) : null;

  // Run 1 (live model call): job1 to plan1. Run 2 (held plan): job2 to the deadline, then to the refusal.
  let cursor: { s: number; tone: string } | null = null;
  let pill1 = 0;
  let pill2 = 0;
  let flash = 0;
  let dim = 1;
  if (ev && now) {
    const T = (id: string) => resolveTime(id, ev);
    const [j1, p1, j2, d, r] = ['job1', 'plan1', 'job2', 'deadline', 'refused'].map(T);
    const lin = (t: number, a: number, b: number, va: number, vb: number) => va + ((t - a) / (b - a)) * (vb - va);
    const t = now.t;
    if (t >= j1 && t < p1) cursor = { s: lin(t, j1, p1, 0, takeFacts.run1), tone: color.accent };
    else if (t >= j2 && t < d) cursor = { s: lin(t, j2, d, 0, takeFacts.run2), tone: color.accent };
    else if (t >= d && t < r) cursor = { s: lin(t, d, r, takeFacts.run2, takeFacts.refusedAt), tone: color.fail };
    pill1 = t >= p1 ? (t >= j2 ? 0.4 : 1) : 0;
    pill2 = t >= r ? 1 : 0;
    flash = t >= d ? Math.max(0, 1 - (t - d) / 0.6) : 0;
    const later = scenes.findIndex((s) => s.id === 'fallback');
    if (later >= 0 && g >= sceneFrom(scenes[later]) + sceneFrames(scenes[later])) dim = 0.5;
  }
  const xr = (s: number) => axisX(s) - AXIS.x0;
  // The red cursor runs through the timer's label (8 s to about 11.2 s): the label steps back while it passes.
  const label = cursor && cursor.tone === color.fail ? interpolate(cursor.s, [8, 8.2, 11.2, 11.5], [1, 0.15, 0.15, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 1;
  return (
    <div data-audit="chrome" style={{ position: 'absolute', left: AXIS.x0, top: 0, width: w, height: 0 }}>
      {/* track and one-second ticks */}
      <div style={{ position: 'absolute', left: 0, top: y - 2, width: w * draw, height: 4, borderRadius: 2, background: color.line }} />
      {Array.from({ length: AXIS.span + 1 }, (_, i) => (
        <div key={i} style={{ position: 'absolute', left: xr(i) - 1, top: y - 7, width: 2, height: 14, background: color.line, opacity: draw >= i / AXIS.span ? 1 : 0 }} />
      ))}
      {/* the QNX timer: amber dashed line at 8 s, from the band on */}
      <div style={{ position: 'absolute', left: xr(8) - 2, top: y - 22, height: 44, borderLeft: `4px dashed ${color.accent2}`, opacity: m, filter: flash > 0 ? `drop-shadow(0 0 ${14 * flash}px ${color.accent2})` : undefined }} />
      <div style={{ position: 'absolute', left: xr(8) + 14, top: y - 17, height: 34, display: 'flex', alignItems: 'center', fontFamily: font.mono, fontSize: 28, fontWeight: 700, color: color.accent2, whiteSpace: 'nowrap', opacity: m * label }}>QNX timer · 8 000 ms</div>
      {/* landed results */}
      {pill1 > 0 ? (
        <div style={{ ...pillStyle(color.accent), left: xr(takeFacts.run1) - 70, width: 140, justifyContent: 'center', opacity: pill1 * dim }}>{takeFacts.run1.toFixed(3)} s</div>
      ) : null}
      {pill2 > 0 ? (
        <div style={{ ...pillStyle(color.fail), left: xr(takeFacts.refusedAt) - 82, width: 164, justifyContent: 'center', textDecoration: 'line-through', textDecorationThickness: 3, opacity: dim }}>{takeFacts.refusedAt.toFixed(3)} s</div>
      ) : null}
      {/* the cursor: the fill behind it and a needle */}
      {cursor ? (
        <>
          <div style={{ position: 'absolute', left: 0, top: y - 2, width: xr(cursor.s), height: 4, borderRadius: 2, background: cursor.tone, opacity: 0.8 }} />
          <div style={{ position: 'absolute', left: xr(cursor.s) - 3, top: y - 20, width: 6, height: 40, borderRadius: 3, background: cursor.tone, boxShadow: `0 0 14px ${cursor.tone}` }} />
        </>
      ) : null}
    </div>
  );
};
