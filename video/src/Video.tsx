// The whole video: one Sequence per scene from data.ts, a persistent header and timeline rule, and either the
// recorded voiceover (when video/voiceover.mp3 exists) or burned-in captions (when it does not).
// Scenes change with a left-to-right wipe (14 frames); the scene underneath stays put until the wipe has passed.
import React from 'react';
import { Audio, Sequence, staticFile, useCurrentFrame } from 'remotion';
import { product, scenes } from './data';
import { LayoutAudit } from './kit/Audit';
import { easeOut, FPS, motion } from './kit/theme';
import { sceneFrames, sceneFrom } from './kit/timing';
import { Backdrop, Captions, hasVoiceover, Header, SceneRule } from './kit/UI';
import { S1Problem } from './scenes/S1Problem';
import { S2What } from './scenes/S2What';
import { S3F01 } from './scenes/S3F01';
import { S4Deadline } from './scenes/S4Deadline';
import { S5Safety } from './scenes/S5Safety';
import { S6Result } from './scenes/S6Result';
import { S7Measured } from './scenes/S7Measured';

const pictures: Record<string, React.FC> = {
  problem: S1Problem,
  what: S2What,
  f01: S3F01,
  deadline: S4Deadline,
  safety: S5Safety,
  result: S6Result,
  measured: S7Measured,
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

export type VideoProps = { captions: 'auto' | 'on' | 'off'; audit?: boolean };

export const Video: React.FC<VideoProps> = ({ captions, audit }) => {
  const frame = useCurrentFrame();
  const current = scenes.find((s) => frame >= sceneFrom(s) && frame < sceneFrom(s) + sceneFrames(s)) ?? scenes[scenes.length - 1];
  const showCaptions = captions === 'on' || (captions === 'auto' && !hasVoiceover);
  return (
    <Backdrop>
      <div id="replug-root" style={{ position: 'absolute', inset: 0 }}>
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
        <Header product={product.name} label={current.label} target={product.target} />
        <SceneRule marks={scenes.map(sceneFrom).slice(1)} total={totalFrames} />
        {showCaptions ? <Captions scenes={scenes} /> : null}
        {audit ? <LayoutAudit rootId="replug-root" /> : null}
      </div>
      {hasVoiceover ? <Audio src={staticFile('voiceover.wav')} /> : null}
    </Backdrop>
  );
};
