// Geometry and label slots shared by the scenes.
//
// Label slots: a callout, chip or caption is placed in a named slot (a fixed row with 24 px gutters),
// and a slot holds one label at a time. Each scene declares its labels with `claim(...)` when the module
// loads; two claims on one slot that overlap in time, or a claim shorter than 1.8 s, stop the build with
// a message that names both labels.
import { band, contentW, FPS, space } from '../kit/theme';

export const MIN_LABEL_FRAMES = Math.round(1.8 * FPS);
export const MIN_ZOOM_FRAMES = Math.round(2.5 * FPS);

export type Slot = { x: number; y: number; w: number; h: number };

const gutter = 24;
export const slots = {
  // y rows inside the content band (116..900)
  target: { x: space.margin, y: 844, w: 1250, h: 56 }, // lower left: the target caption
  targetR: { x: space.margin + 1250 + gutter, y: 844, w: contentW - 1250 - gutter, h: 56 }, // lower right, beside it
  note: { x: space.margin, y: 844 - 56 - gutter, w: contentW, h: 56 }, // one row above the target caption
  title: { x: space.margin, y: band.contentTop + 8, w: contentW, h: 84 },
  // scene 3 and 4: the axis block carries three labels
  axisTL: { x: space.margin, y: 524, w: 640, h: 52 },
  axisTR: { x: 1124, y: 524, w: 716, h: 140 },
} satisfies Record<string, Slot>;
export type SlotName = keyof typeof slots;

type Claim = { scene: string; slot: SlotName; label: string; from: number; to: number };
const claims: Claim[] = [];

/** Reserve `slot` for `label` between two frames (relative to the scene). Returns the slot's rectangle. */
export function claim(scene: string, slot: SlotName, label: string, from: number, to: number): Slot {
  if (to - from < MIN_LABEL_FRAMES) throw new Error(`layout: "${label}" in scene ${scene} is visible for ${((to - from) / FPS).toFixed(1)} s; a label stays at least 1.8 s`);
  if (claims.some((c) => c.scene === scene && c.slot === slot && c.label === label && c.from === from && c.to === to)) return slots[slot];
  for (const c of claims) {
    if (c.scene === scene && c.slot === slot && from < c.to && c.from < to) {
      throw new Error(`layout: scene ${scene}, slot ${slot}: "${label}" (${from}-${to}) overlaps "${c.label}" (${c.from}-${c.to})`);
    }
  }
  claims.push({ scene, slot, label, from, to });
  return slots[slot];
}

/** A hold: something that moved must stay where it is for at least `frames` before the next move. */
export function holds(what: string, from: number, to: number, frames = MIN_ZOOM_FRAMES) {
  if (to - from < frames) throw new Error(`layout: "${what}" holds ${((to - from) / FPS).toFixed(1)} s, shorter than ${(frames / FPS).toFixed(1)} s`);
}

// Terminal text is 28 px (the common minimum): 100 columns then take 1680 px, which is the widest that fits inside the 80 px margins
// (30 px would give 94 columns). Lines longer than 100 columns are broken at spaces by the prep script.
export const TERM_FONT = 28;
export const TERM_COLS = 100;

// The terminal and axis share one block in scenes 3 and 4.
export const TERM_Y = band.contentTop + 8; // 124
export const TERM_H_SPLIT = 376; // 8 lines of 28 px mono at a 1.5 line height, plus padding
export const AXIS_Y = 516;
