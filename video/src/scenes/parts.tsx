// Small pieces shared by several scenes: the target caption, a label in a slot, and the end card.
import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { captions, product } from '../data';
import { color, fade, font, space, tw, type } from '../kit/theme';
import { Chip, QnxLogo, Rise } from '../kit/UI';
import { claim, SlotName } from './layout';

/** A chip placed in a named slot between two frames. The slot is reserved when it first renders (see layout.claim). */
export const SlotChip: React.FC<{ scene: string; slot: SlotName; label: string; from: number; to: number; tone?: string; mono?: boolean; children?: React.ReactNode }> = ({ scene, slot, label, from, to, tone = color.muted, mono, children }) => {
  const frame = useCurrentFrame();
  const r = claim(scene, slot, label, from, to);
  const a = fade(frame, from, to, 14);
  if (a <= 0) return null;
  return (
    <div style={{ position: 'absolute', left: r.x, top: r.y, opacity: a }}>
      <Chip start={from} tone={tone} mono={mono} style={{ color: tone }}>
        {children ?? label}
      </Chip>
    </div>
  );
};

/** "QNX 8.0 x86_64 guest · QEMU 10.2.1/KVM under WSL2 · not device hardware", lower left, for every scene with a clip. */
export const TargetChip: React.FC<{ scene: string; from: number; to: number }> = ({ scene, from, to }) => <SlotChip scene={scene} slot="target" label={captions.target} from={from} to={to} mono />;

/** The end card, the same layout in all five videos: name, repo, licence, category, QNX logo, "every number is in evidence/". */
export const EndCard: React.FC<{ start: number }> = ({ start }) => {
  const frame = useCurrentFrame();
  const a = tw(frame, start, 14);
  if (a <= 0) return null;
  return (
    <AbsoluteFill style={{ opacity: a }}>
      <div style={{ position: 'absolute', inset: 0, background: color.bg }} />
      {/* a faint axis with the 8 s line: the identity, without any text */}
      <div style={{ position: 'absolute', left: space.margin, top: 832, width: 1760 * tw(frame, start, 40), height: 4, background: color.line, borderRadius: 2 }} />
      <div style={{ position: 'absolute', left: space.margin + 1760 * (8 / 14), top: 800, width: 0, height: 34, borderLeft: `4px dashed ${color.accent2}`, opacity: 0.7 * tw(frame, start + 20, 14) }} />
      <div style={{ position: 'absolute', left: space.margin, top: 150, width: 1760 }}>
        <div style={{ fontFamily: font.mono, fontSize: 176, fontWeight: 700, color: color.accent, lineHeight: '190px' }}>{product.name}</div>
        <div style={{ fontFamily: font.title, fontSize: 50, fontWeight: 700, lineHeight: '64px', marginTop: 40 }}>{product.tagline}</div>
        <Rise start={start + 10} style={{ fontFamily: font.mono, fontSize: 54, fontWeight: 700, lineHeight: '64px', marginTop: 48 }}>
          {product.repo}
        </Rise>
        <div style={{ display: 'flex', gap: 18, marginTop: 36 }}>
          <Chip start={start + 18}>{product.license}</Chip>
          <Chip start={start + 24}>{product.category}</Chip>
          <Chip start={start + 30} tone={color.muted} style={{ color: color.ink }}>
            {product.event}
          </Chip>
        </div>
        <Rise start={start + 36} style={{ display: 'flex', alignItems: 'center', gap: 22, marginTop: 40, fontSize: type.lead, fontWeight: 600, color: color.muted }}>
          <span>built for and measured on</span>
          <QnxLogo height={60} />
          <span style={{ color: color.ink }}>8.0</span>
        </Rise>
        <Rise start={start + 42} style={{ marginTop: 14, fontFamily: font.mono, fontSize: type.lead - 8, fontWeight: 700, color: color.accent2, lineHeight: '56px' }}>
          every number is in evidence/
        </Rise>
      </div>
      <div style={{ position: 'absolute', left: space.margin, top: 844, opacity: tw(frame, start + 46, 14) }}>
        <Chip start={start + 46} tone={color.muted} mono style={{ color: color.muted }}>
          {captions.target}
        </Chip>
      </div>
    </AbsoluteFill>
  );
};
