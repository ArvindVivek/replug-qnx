// The whole film: one Sequence per scene from data.ts, the eight-second axis in the band under the stage for the
// whole film, and either the recorded voiceover (when video/voiceover.mp3 exists) or burned-in captions.
// Graphic scenes carry the full header (name, scene, "running on QNX 8.0"); scenes on the take give the stage the
// whole top of the frame and carry a compact QNX badge in the right margin instead.
// Scenes change with a left-to-right wipe (14 frames); the scene underneath stays put until the wipe has passed.
import React from 'react';
import { Audio, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { product, scenes, takeScenes } from './data';
import { LayoutAudit } from './kit/Audit';
import { AxisBand } from './kit/AxisBand';
import { TakeChrome } from './kit/demo';
import { clamp, color, easeOut, font, FPS, motion, tw, type } from './kit/theme';
import { sceneFrames, sceneFrom } from './kit/timing';
import { Backdrop, Captions, hasVoiceover, Header, QnxLogo } from './kit/UI';
import { Design, End, Measured, Problem, Result } from './scenes/graphics';
import { Deadline, Fallback, Policy, Retry, Safety, Setup } from './scenes/takes';

const pictures: Record<string, React.FC> = {
  problem: Problem,
  setup: Setup,
  retry: Retry,
  design: Design,
  deadline: Deadline,
  fallback: Fallback,
  safety: Safety,
  policy: Policy,
  result: Result,
  measured: Measured,
  end: End,
};

export const totalFrames = Math.round(scenes[scenes.length - 1].end * FPS);

/** The scene is revealed from the left by a wipe; the first scene is simply there at frame 0. */
const Wipe: React.FC<{ first: boolean; own: number; children: React.ReactNode }> = ({ first, own, children }) => {
  const frame = useCurrentFrame();
  const p = first ? 1 : easeOut(Math.min(1, frame / motion.wipe));
  const edge = (1 - p) * 100;
  // After its own length the scene is only the backdrop of the next scene's wipe: the layout audit ignores it.
  return (
    <div data-audit={frame >= own ? 'skip' : undefined} style={{ position: 'absolute', inset: 0, clipPath: p >= 1 ? undefined : `inset(0 ${edge}% 0 0)` }}>
      {children}
    </div>
  );
};

/** On the take: the QNX logo over "8.0" and "guest" in the right margin beside the stage (1746 to 1840), where
 * nothing of the take is and the text stays inside the 80 px side margin. It belongs to the status line, so each
 * take scene draws it (it enters and leaves with the scene's wipe) and it steps back while the camera zooms: a
 * zoom fills the stage with text up to its right edge, right beside the badge. */
const CompactBadge: React.FC<{ opacity: number }> = ({ opacity }) => (
  <div data-audit="chrome" style={{ position: 'absolute', left: 1752, top: 14, width: 86, padding: '12px 0', borderRadius: 14, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, lineHeight: '34px', background: 'rgba(7,17,31,0.92)', border: `2px solid ${color.line}`, fontFamily: font.sans, fontSize: type.small, fontWeight: 600, color: color.ink, whiteSpace: 'nowrap', boxSizing: 'border-box', opacity }}>
    <QnxLogo height={20} />
    <span style={{ marginTop: 6 }}>8.0</span>
    <span>guest</span>
  </div>
);

const takeBadge = (zoom: number) => {
  const o = clamp((1.3 - zoom) / 0.25, 0, 1);
  return o > 0 ? <CompactBadge opacity={o} /> : null;
};

export type VideoProps = { captions: 'auto' | 'on' | 'off'; audit?: boolean };

export const Video: React.FC<VideoProps> = ({ captions, audit }) => {
  const frame = useCurrentFrame();
  const current = scenes.find((s) => frame >= sceneFrom(s) && frame < sceneFrom(s) + sceneFrames(s)) ?? scenes[scenes.length - 1];
  const showCaptions = captions === 'on' || (captions === 'auto' && !hasVoiceover);
  // The header follows the wipe: it fades in with a graphic scene and out with it.
  const onTake = takeScenes.includes(current.id);
  const prevTake = scenes.indexOf(current) > 0 && takeScenes.includes(scenes[scenes.indexOf(current) - 1].id);
  const enter = scenes.indexOf(current) === 0 ? 1 : tw(frame, sceneFrom(current), motion.wipe);
  const headerA = onTake || current.id === 'end' ? 0 : prevTake || scenes.indexOf(current) === 0 ? enter : 1;
  return (
    <Backdrop>
      <div id="replug-root" style={{ position: 'absolute', inset: 0 }}>
        <TakeChrome.Provider value={takeBadge}>
          {scenes.map((s, i) => {
            const C = pictures[s.id];
            if (!C) throw new Error(`no picture for scene "${s.id}"`);
            const last = i === scenes.length - 1;
            // The scene before a wipe keeps playing underneath it for the length of the wipe.
            const dur = sceneFrames(s) + (last ? 0 : motion.wipe);
            return (
              <Sequence key={s.id} from={sceneFrom(s)} durationInFrames={dur} name={s.id}>
                <Wipe first={i === 0} own={sceneFrames(s)}>
                  <C />
                </Wipe>
              </Sequence>
            );
          })}
        </TakeChrome.Provider>
        {headerA > 0 ? <Header product={product.name} label={current.label} target={product.target} opacity={headerA} /> : null}
        <AxisBand />
        {showCaptions ? <Captions scenes={scenes} /> : null}
        {audit ? <LayoutAudit rootId="replug-root" /> : null}
      </div>
      {hasVoiceover ? <Audio src={staticFile('voiceover.wav')} /> : null}
    </Backdrop>
  );
};
