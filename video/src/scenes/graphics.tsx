// The five graphic scenes (doc 15, section 5.3, paragraphs 1, 4, 9, 10 and 11). They carry the evidence numbers
// (data.ts `numbers`, each with its source file); the take scenes carry only what the recording shows. Every cue
// is a phrase of the narration, so a recorded voice moves the picture with it. Content stays above y 870: the
// eight-second axis (kit/AxisBand) owns the band under it for the whole film.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, numbers, product, scene } from '../data';
import { ArchDiagram, type ArchEdge, type ArchNode } from '../kit/ArchDiagram';
import { AXIS, axisX } from '../kit/AxisBand';
import { BarChart, fmt } from '../kit/Charts';
import { color, FPS, font, space, tw, type } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { Chip, QnxLogo, Rise, SceneTitle } from '../kit/UI';

/** Everything in a graphic scene fades out over its last frames (the axis in the band stays). */
const useOut = (id: string, d = 14) => {
  const frame = useCurrentFrame();
  return 1 - tw(frame, sceneFrames(scene(id)) - d, d);
};

// ---- 1. The problem ------------------------------------------------------------------------------
// The axis is drawn large (by AxisBand) and a red "no energy" span grows along it at one second per second
// from the moment the cable goes in; it settles into the band in the last 20 frames.
const p1 = scene('problem');
export const Problem: React.FC = () => {
  const frame = useCurrentFrame();
  const out = useOut('problem', AXIS.morph);
  const cPlug = cue(p1, 'plugs in');
  const cNone = cue(p1, 'no energy flows');
  const cFault = cue(p1, 'reports no fault');
  const cSix = cue(p1, 'six in a hundred');
  const grow = Math.max(0, Math.min(12, (frame - cPlug) / FPS));
  const y = AXIS.bigY;
  const c = numbers.cec;
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <div style={{ position: 'absolute', left: AXIS.x0, top: 170, display: 'flex', alignItems: 'baseline', gap: 36, opacity: tw(frame, cSix, 16), transform: `translateY(${(1 - tw(frame, cSix, 16)) * 16}px)` }}>
        <span style={{ fontFamily: font.title, fontSize: type.hero, fontWeight: 700, color: color.accent2, lineHeight: '150px', whiteSpace: 'nowrap' }}>6 in 100</span>
        <span style={{ fontSize: type.lead, fontWeight: 600, lineHeight: '56px', maxWidth: 760 }}>attempts fail at a working charger</span>
      </div>
      <Rise start={cSix + 12} style={{ position: 'absolute', left: AXIS.x0, top: 340, fontFamily: font.mono, fontSize: type.small, color: color.faint, lineHeight: '38px' }}>
        California study · {fmt(c.ports)} charge ports
      </Rise>
      {/* plugged in: a pill above the start of the axis with a stem down to it */}
      <div style={{ position: 'absolute', left: AXIS.x0 - 3, top: y - 64, opacity: tw(frame, cPlug, 12) }}>
        <div style={{ position: 'absolute', left: 0, top: 40, width: 6, height: 24, background: color.ink, borderRadius: 3 }} />
        <div style={{ position: 'absolute', left: -6, top: -14, height: 52, padding: '0 20px', borderRadius: 26, display: 'flex', alignItems: 'center', background: color.panelHi, border: `2px solid ${color.ink}`, fontSize: type.small, fontWeight: 700, whiteSpace: 'nowrap' }}>plugged in</div>
      </div>
      {/* no energy delivered */}
      <div style={{ position: 'absolute', left: AXIS.x0, top: y - 9, width: axisX(grow) - AXIS.x0, height: 18, borderRadius: 9, background: `repeating-linear-gradient(135deg, ${color.fail} 0 14px, ${color.fail}99 14px 22px)`, boxShadow: `0 0 18px ${color.fail}66` }} />
      <div style={{ position: 'absolute', left: AXIS.x0, top: y + 70, fontSize: type.body, fontWeight: 700, color: color.fail, whiteSpace: 'nowrap', opacity: tw(frame, cNone, 14) }}>no energy delivered</div>
      {/* seconds under the axis */}
      {[0, 2, 4, 6, 8, 10, 12, 14].map((s) => (
        <div key={s} style={{ position: 'absolute', left: axisX(s) - 40, width: 80, top: y + 18, textAlign: 'center', fontFamily: font.mono, fontSize: type.small, color: color.muted, lineHeight: '34px', opacity: tw(frame, 6 + s, 10) }}>
          {s} s
        </div>
      ))}
      <div style={{ position: 'absolute', left: axisX(9), top: y + 66 }}>
        <Chip start={cFault} tone={color.pass}>
          charger: no fault
        </Chip>
      </div>
    </AbsoluteFill>
  );
};

// ---- 4. The design -------------------------------------------------------------------------------
const p4 = scene('design');
export const Design: React.FC = () => {
  const frame = useCurrentFrame();
  const out = useOut('design');
  const cJob = cue(p4, 'sends each job');
  const cBridge = cue(p4, 'through a bridge');
  const cChecks = cue(p4, 'pass fixed checks');
  const cTimer = cue(p4, 'a QNX timer');
  const nodes: ArchNode[] = [
    { id: 'car', x: 0, y: 30, w: 1000, h: 650, title: '8.0 guest', adorn: <QnxLogo height={22} />, at: 0, container: true },
    { id: 'gate', x: 60, y: 100, w: 380, h: 140, title: 'checks in C', sub: 'every plan', at: cChecks - 6, tone: 'pass', barred: true },
    { id: 'planner', x: 560, y: 100, w: 380, h: 140, title: 'planner', sub: 'priority 10', at: cJob - 6, tone: 'accent' },
    { id: 'evccd', x: 60, y: 470, w: 380, h: 140, title: 'evccd', sub: 'priority 40', at: 4 },
    { id: 'port', x: 560, y: 470, w: 380, h: 140, title: 'charge port', at: 10 },
    { id: 'host', x: 1120, y: 30, w: 640, h: 650, title: 'host PC', at: 0, container: true },
    { id: 'bridge', x: 1180, y: 100, w: 520, h: 140, title: 'bridge', at: cBridge - 4 },
    { id: 'model', x: 1180, y: 300, w: 520, h: 110, title: 'AI model', at: cBridge + 6, tone: 'accent' },
    { id: 'sim', x: 1180, y: 470, w: 520, h: 140, title: 'charger simulator', sub: 'messages only', at: 16 },
  ];
  const edges: ArchEdge[] = [
    { from: 'evccd', to: 'port', at: 14 },
    { from: 'port', to: 'sim', at: 20, dashed: true },
    { from: 'evccd', to: 'planner', at: cJob, tone: 'accent', label: 'job' },
    { from: 'planner', to: 'bridge', at: cBridge, tone: 'accent', packets: { from: cBridge + 10, to: cChecks } },
    { from: 'bridge', to: 'model', at: cBridge + 10, tone: 'accent', packets: { from: cBridge + 16, to: cChecks } },
    { from: 'planner', to: 'gate', at: cChecks, tone: 'accent', label: 'plan', packets: { from: cChecks + 10, to: cTimer + 40 } },
    { from: 'gate', to: 'evccd', at: cChecks + 12, tone: 'pass', dashed: true, label: 'passed' },
  ];
  const tA = tw(frame, cTimer, 14);
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <ArchDiagram width={1760} height={700} nodes={nodes} edges={edges} style={{ position: 'absolute', left: space.margin, top: 140 }} />
      {/* the QNX timer: on evccd, which owns the deadline */}
      <div style={{ position: 'absolute', left: space.margin + 60, top: 140 + 620, height: 52, padding: '0 22px', borderRadius: 26, display: 'flex', alignItems: 'center', background: color.accent2, color: color.accent2Ink, fontFamily: font.mono, fontSize: type.small, fontWeight: 700, whiteSpace: 'nowrap', opacity: tA, transform: `scale(${0.9 + 0.1 * tA})`, transformOrigin: 'left center', boxShadow: `0 0 ${24 * tA}px ${color.accent2}88` }}>
        QNX timer · 8 s
      </div>
    </AbsoluteFill>
  );
};

// ---- 9. The result -------------------------------------------------------------------------------
const p9 = scene('result');
export const Result: React.FC = () => {
  const out = useOut('result');
  const f = numbers.faults;
  const lat = numbers.latency;
  const best = numbers.modes.find((m) => m.key === 'best')!;
  const ai = numbers.modes.find((m) => m.key === 'ai')!;
  const cTen = cue(p9, 'ten faults');
  const cHalf = cue(p9, 'half held out');
  const cTwo = cue(p9, 'repaired two');
  const cAll = cue(p9, 'repaired all ten');
  const cControl = cue(p9, 'without breaking');
  const cTyp = cue(p9, 'A typical answer');
  const cOver = cue(p9, 'one in thirty');
  const rows = [
    { label: 'tuned table', value: best.fixed, text: `${best.fixed} of ${f.total}`, tone: color.accent2 },
    { label: 'table + model', value: ai.fixed, text: `${ai.fixed} of ${f.total}`, tone: color.accent },
  ];
  const left = space.margin + 92;
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <div style={{ position: 'absolute', left, top: 150, width: 1560 }}>
        <SceneTitle title="Faults repaired, out of 10" start={cTen - 6} size={56} />
        <div style={{ marginTop: 30 }}>
          <BarChart rows={rows} max={f.total} width={1560} labelW={360} valueW={260} rowH={110} start={0} starts={[cTwo - 30, cAll - 30]} lands={[cTwo + 6, cAll + 8]} />
        </div>
        <div style={{ display: 'flex', gap: 18, marginTop: 26 }}>
          <Chip start={cHalf} tone={color.accent}>
            {f.heldOut} held out
          </Chip>
          <Chip start={cControl} tone={color.pass}>
            {f.regressions} controls broken
          </Chip>
          <Chip start={cTen} tone={color.muted} style={{ color: color.ink }}>
            {captions.oneRun}
          </Chip>
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 26, marginTop: 52, fontSize: type.lead, fontWeight: 600, whiteSpace: 'nowrap' }}>
          <Rise start={cTyp}>
            typical answer <span style={{ fontFamily: font.mono, color: color.accent }}>{(lat.p50Ms / 1000).toFixed(1)} s</span>
          </Rise>
          <Rise start={cOver} style={{ color: color.muted }}>·</Rise>
          <Rise start={cOver}>
            <span style={{ fontFamily: font.mono, color: color.accent2 }}>
              {lat.over} of {lat.samples}
            </span>{' '}
            over {numbers.deadlineMs.value / 1000} s
          </Rise>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ---- 10. Measured on QNX -------------------------------------------------------------------------
// A zoomed axis from 7.980 to 8.020 s: the target at 8.000 and one dot per run at 8.001.
const p10 = scene('measured');
export const Measured: React.FC = () => {
  const frame = useCurrentFrame();
  const out = useOut('measured');
  const d = numbers.deadline;
  const q = numbers.qnx;
  const cRuns = cue(p10, 'ten deadline runs');
  const cEvery = cue(p10, 'every time');
  const cCases = cue(p10, 'all eighteen');
  const cNone = cue(p10, 'No vehicle');
  const x0 = 220;
  const x1 = 1700;
  const lo = 7.98;
  const hi = 8.02;
  const X = (s: number) => x0 + ((s - lo) / (hi - lo)) * (x1 - x0);
  const y = 520;
  const fired = d.firedMs / 1000;
  const step = Math.max(4, (cEvery - cRuns) / d.runs);
  const shown = Math.max(0, Math.min(d.runs, Math.floor((frame - cRuns) / step) + 1));
  const aAxis = tw(frame, 0, 20);
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <div style={{ position: 'absolute', left: space.margin, top: 140 }}>
        <SceneTitle title="The QNX timer, ten runs" start={2} size={56} />
      </div>
      <div style={{ position: 'absolute', left: x0, top: y - 2, width: (x1 - x0) * aAxis, height: 4, background: color.line, borderRadius: 2 }} />
      {[7.98, 7.99, 8.0, 8.01, 8.02].map((s) => (
        <React.Fragment key={s}>
          <div style={{ position: 'absolute', left: X(s) - 1, top: y - 8, width: 2, height: 16, background: color.line, opacity: aAxis }} />
          <div style={{ position: 'absolute', left: X(s) - 80, width: 160, top: y + 18, textAlign: 'center', fontFamily: font.mono, fontSize: type.small, color: color.muted, lineHeight: '34px', opacity: aAxis }}>{s.toFixed(3)} s</div>
        </React.Fragment>
      ))}
      <div style={{ position: 'absolute', left: X(8) - 2, top: y - 300, height: 330, borderLeft: `4px dashed ${color.accent2}`, opacity: aAxis }} />
      <div style={{ position: 'absolute', left: X(8) - 380, width: 360, top: y - 300, textAlign: 'right', fontFamily: font.mono, fontSize: type.small, fontWeight: 700, color: color.accent2, lineHeight: '34px', opacity: aAxis }}>target 8.000 s</div>
      {Array.from({ length: shown }, (_, i) => (
        <div key={i} style={{ position: 'absolute', left: X(fired) - 11, top: y - 36 - i * 26, width: 22, height: 22, borderRadius: 11, background: color.accent, boxShadow: `0 0 12px ${color.accent}88`, opacity: tw(frame, cRuns + i * step, 6) }} />
      ))}
      <Rise start={cEvery} style={{ position: 'absolute', left: X(fired) + 40, top: y - 230, fontFamily: font.title, fontSize: type.lead, fontWeight: 700, color: color.accent, whiteSpace: 'nowrap' }}>
        +{d.errorMs} ms, {d.runs} of {d.runs}
      </Rise>
      <Rise start={cCases} style={{ position: 'absolute', left: space.margin, top: 640, fontSize: type.lead, fontWeight: 600, whiteSpace: 'nowrap' }}>
        <span style={{ fontFamily: font.mono, color: color.pass }}>
          {q.sameAsHost} of {q.cases}
        </span>{' '}
        cases match the host
      </Rise>
      <div style={{ position: 'absolute', left: space.margin, top: 760, display: 'flex', gap: 18 }}>
        <Chip start={cCases + 10} tone={color.muted} style={{ color: color.ink }}>
          {captions.target}
        </Chip>
        <Chip start={cNone} tone={color.muted} style={{ color: color.ink }}>
          {captions.vehicle}
        </Chip>
      </div>
    </AbsoluteFill>
  );
};

// ---- 11. End card --------------------------------------------------------------------------------
export const End: React.FC = () => {
  const frame = useCurrentFrame();
  const a = tw(frame, 0, 14);
  return (
    <AbsoluteFill style={{ opacity: a }}>
      <div style={{ position: 'absolute', left: space.margin, top: 140, width: 1760 }}>
        <div style={{ fontFamily: font.mono, fontSize: 176, fontWeight: 700, color: color.accent, lineHeight: '190px' }}>{product.name}</div>
        <div style={{ fontFamily: font.title, fontSize: 50, fontWeight: 700, lineHeight: '64px', marginTop: 30 }}>{product.tagline}</div>
        <Rise start={10} style={{ fontFamily: font.mono, fontSize: 54, fontWeight: 700, lineHeight: '64px', marginTop: 44 }}>
          {product.repo}
        </Rise>
        <div style={{ display: 'flex', gap: 18, marginTop: 34 }}>
          <Chip start={18}>{product.license}</Chip>
          <Chip start={24}>{product.category}</Chip>
          <Chip start={30} tone={color.muted} style={{ color: color.ink }}>
            {product.event}
          </Chip>
        </div>
        <Rise start={36} style={{ display: 'flex', alignItems: 'center', gap: 22, marginTop: 40, fontSize: type.lead, fontWeight: 600, color: color.muted }}>
          <span>built for and measured on</span>
          <QnxLogo height={60} />
          <span style={{ color: color.ink }}>8.0</span>
        </Rise>
        <Rise start={42} style={{ marginTop: 14, fontFamily: font.mono, fontSize: type.lead - 8, fontWeight: 700, color: color.accent2, lineHeight: '56px' }}>
          every number comes from a recorded run
        </Rise>
      </div>
    </AbsoluteFill>
  );
};
