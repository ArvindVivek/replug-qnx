// One place for the look: colors, type scale, spacing and motion. Entries share this file unchanged.
import { Easing, interpolate } from 'remotion';

export const FPS = 30;
export const W = 1920;
export const H = 1080;

export const color = {
  bg: '#07111f',
  panel: '#0f1b2e',
  panelHi: '#162640',
  line: '#2b4163',
  ink: '#eef3fa',
  muted: '#9db0c8', // 8.6:1 on bg
  faint: '#8499b3', // source lines; 6.4:1 on bg
  accent: '#38d3f0', // cyan: the AI path (Replug's own path)
  accentInk: '#06202a',
  accent2: '#f5b63c', // amber: the deadline and the table
  accent2Ink: '#241a04',
  wait: '#f5b63c', // alias of accent2, for kit components that say "wait"
  pass: '#5ddc9a',
  fail: '#ff6b6b',
};

export const font = {
  sans: '"IBM Plex Sans", system-ui, sans-serif',
  title: '"Space Grotesk", "IBM Plex Sans", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace',
};

// The motif is three numbers: how fast things enter, how fast a camera or zoom moves, how long a
// moved thing must then hold (frames). Titles never use negative tracking.
export const motion = { enter: 14, move: 24, hold: 54, wipe: 14, tracking: 0 };

// Nothing on screen goes below `small`.
export const type = { small: 28, body: 34, lead: 44, title: 68, hero: 132 };

export const space = { margin: 80, gap: 28, radius: 18 };

// Layout bands: header, content, the eight-second axis (886 to 930, kit/AxisBand) and captions. Captions are
// only burned in when there is no voice file.
export const band = {
  headerY: 30,
  headerH: 60,
  contentTop: 116,
  contentBottom: 870,
  stageBottom: 886, // on the take, the stage runs from the top of the frame to here
  captionTop: 936,
  captionBottom: 1060,
};
export const contentH = band.contentBottom - band.contentTop;
export const contentW = W - 2 * space.margin;

export const brand = {
  // Official art supplied by the owner lives in video/assets/brand/ and is copied to public/brand/ by prep.
  qnxLogo: 'qnx-logo.png',
  // The file is a 460 px square with transparent padding; this is the box the wordmark occupies.
  qnxLogoBox: { size: 460, x: 8, y: 153, w: 444, h: 154 },
};

export const linear = Easing.linear;
export const easeOut = Easing.out(Easing.cubic);
export const easeInOut = Easing.inOut(Easing.cubic);

/** 0 to 1 over `dur` frames starting at `start`, ease-out. */
export const tw = (frame: number, start: number, dur = motion.enter, easing: (n: number) => number = easeOut) =>
  interpolate(frame, [start, start + dur], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing });

/** Visible between `from` and `to`, fading over `d` frames at each end. */
export const fade = (frame: number, from: number, to: number, d = 12) => Math.min(tw(frame, from, d), 1 - tw(frame, to - d, d));

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const sec = (s: number) => Math.round(s * FPS);
