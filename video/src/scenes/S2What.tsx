// Scene 2: what Replug is. Left, the lookup table scrolling by: 74 failure types, one fixed retry each.
// Right, first what the table's authors say, then the architecture: evccd, the planner, the model and
// the gate of fixed checks written in C.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import tablesJson from '../generated/tables.json';
import { numbers, scene } from '../data';
import { ArchDiagram } from '../kit/ArchDiagram';
import { StatCard } from '../kit/Charts';
import { band, color, contentW, fade, font, lerp, linear, space, tw, type } from '../kit/theme';
import { cue, sceneFrames } from '../kit/timing';
import { QnxLogo, Rise, SceneTitle } from '../kit/UI';

const s = scene('what');
const dur = sceneFrames(s);
const rows = (tablesJson as unknown as { tableRows: { source: string; rows: { row: string; action: string; failure: string }[] } }).tableRows;

const cLookup = cue(s, 'Charging software today');
const c74 = cue(s, '74');
const cCase = cue(s, 'and its authors');
const cFuture = cue(s, 'case by case');
const cReplug = cue(s, 'Replug attempts');
const cRuns = cue(s, 'It runs in the vehicle');
const cAsks = cue(s, 'and asks an AI model');
const cSuggest = cue(s, 'but treats the answer');
const cChecks = cue(s, 'must pass fixed checks');
const cCarried = cue(s, 'before anything is carried out');

const SCROLL = 240; // frames
const ROW_H = 56;
const LEDGER = { x: space.margin, y: 186, w: 640, h: 650 };
const RIGHT = { x: 760, w: 1080 };

const Ledger: React.FC = () => {
  const frame = useCurrentFrame();
  const travel = (rows.rows.length - Math.floor(LEDGER.h / ROW_H)) * ROW_H;
  // The scroll lasts 8 s: enough rows to make "74" land. Then the ledger dims to 30 %, and leaves when the diagram needs the width.
  const y = -travel * tw(frame, 0, SCROLL, linear);
  const dim = lerp(1, 0.3, tw(frame, SCROLL, 20)) * (1 - tw(frame, cReplug - 4, 14));
  return (
    <div style={{ opacity: dim }}>
      <div style={{ position: 'absolute', left: LEDGER.x, top: band.contentTop + 8, fontFamily: font.mono, fontSize: type.small, fontWeight: 700, color: color.accent2, lineHeight: '44px', whiteSpace: 'nowrap' }}>
        ChargeX Seamless Retry table
      </div>
      <div data-audit="skip" style={{ position: 'absolute', left: LEDGER.x, top: LEDGER.y, width: LEDGER.w, height: LEDGER.h, overflow: 'hidden', border: `2px solid ${color.line}`, borderRadius: space.radius, background: color.panel, boxSizing: 'border-box', WebkitMaskImage: 'linear-gradient(transparent 0, #000 40px, #000 calc(100% - 40px), transparent 100%)' }}>
        <div style={{ position: 'absolute', left: 0, top: y + 20, width: '100%' }}>
          {rows.rows.map((r) => (
            <div key={r.row} style={{ display: 'flex', alignItems: 'center', height: ROW_H, padding: '0 28px', fontFamily: font.mono, fontSize: type.small, whiteSpace: 'pre' }}>
              <span style={{ color: color.muted, width: 150 }}>{`row ${r.row}`}</span>
              <span style={{ color: color.accent2, fontWeight: 700 }}>{r.action}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const Quote: React.FC = () => {
  const frame = useCurrentFrame();
  const hi = (at: number) => tw(frame, at, 12);
  const mix = (a: number) => (a > 0.5 ? color.accent2 : color.ink);
  return (
    <div style={{ fontSize: type.lead, lineHeight: '58px', fontStyle: 'italic', fontWeight: 500, color: color.ink, width: RIGHT.w - 40 }}>
      &ldquo;providing <span style={{ color: mix(hi(cFuture)), fontWeight: 700 }}>case-by-case guidance</span> for &hellip; specific failure types.&rdquo;
    </div>
  );
};

const Table: React.FC = () => {
  const frame = useCurrentFrame();
  const a = fade(frame, 0, cReplug - 4, 12);
  if (a <= 0) return null;
  return (
    <div style={{ position: 'absolute', left: RIGHT.x, top: band.contentTop + 8, width: RIGHT.w, opacity: a }}>
      <SceneTitle kicker="Today" title="A lookup table" start={2} size={56} />
      <div style={{ marginTop: 22 }}>
        <StatCard value={numbers.table.rows} label="failure types, one fixed retry for each" start={12} land={c74} countFrames={SCROLL} width={RIGHT.w} height={236} tone={color.accent2} />
      </div>
      <Rise start={cCase} style={{ marginTop: 26 }}>
        <Quote />
        <div style={{ marginTop: 14, fontFamily: font.mono, fontSize: type.small, color: color.faint, whiteSpace: 'nowrap' }}>{numbers.table.quoteSource}</div>
      </Rise>
    </div>
  );
};

const Architecture: React.FC = () => {
  const frame = useCurrentFrame();
  const a = tw(frame, cReplug, 14);
  if (a <= 0) return null;
  return (
    <div style={{ position: 'absolute', left: space.margin, top: band.contentTop + 8, width: contentW, opacity: a }}>
      <SceneTitle kicker="Replug" title="The model suggests. Checks decide." start={cReplug + 4} size={52} />
      <ArchDiagram
        style={{ marginTop: 40 }}
        width={contentW}
        height={530}
        nodes={[
          { id: 'car', x: 0, y: 20, w: 1180, h: 500, title: 'in the vehicle, on QNX 8.0', container: true, at: cRuns, adorn: <QnxLogo height={24} /> },
          { id: 'evccd', x: 50, y: 130, w: 300, h: 130, title: 'evccd', sub: 'retry daemon', mono: true, tone: 'accent2', at: cRuns + 8 },
          { id: 'planner', x: 440, y: 130, w: 300, h: 130, title: 'planner', sub: 'AI relay', mono: true, tone: 'accent', at: cRuns + 18 },
          { id: 'model', x: 1460, y: 130, w: 300, h: 130, title: 'model', sub: 'AI, on a host', mono: true, tone: 'accent', at: cAsks },
          { id: 'gate', x: 200, y: 360, w: 500, h: 130, title: 'checks in C', sub: 'only safe plans pass', mono: true, tone: 'pass', barred: true, at: cChecks - 20 },
        ]}
        edges={[
          { from: 'evccd', to: 'planner', at: cRuns + 30, label: 'job', tone: 'accent2', packets: { from: cRuns + 40, to: cAsks + 20, period: 40 } },
          { from: 'planner', to: 'model', at: cAsks + 6, label: 'ask', tone: 'accent', offset: -34, packets: { from: cAsks + 16, to: cSuggest - 10, period: 30 } },
          { from: 'model', to: 'planner', at: cAsks + 26, label: 'plan', tone: 'accent', offset: 34, labelSide: 'b', packets: { from: cAsks + 36, to: cSuggest + 20, period: 30 } },
          { from: 'planner', to: 'gate', at: cSuggest, tone: 'accent', offset: 40, packets: { from: cSuggest + 10, to: cCarried + 60, period: 60, stopAt: 0.82 } },
          { from: 'gate', to: 'evccd', at: cCarried, tone: 'pass', offset: -40, dashed: true, packets: { from: cCarried + 10, to: dur - 20, period: 40 } },
        ]}
      />
    </div>
  );
};

export const S2What: React.FC = () => {
  return (
    <AbsoluteFill>
      <Ledger />
      <Table />
      <Architecture />
    </AbsoluteFill>
  );
};
