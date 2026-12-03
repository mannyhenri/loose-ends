/**
 * Palette and look, taken from docs/design (street.png, street-dawn.png, title.png,
 * city-map.png, office.png, bar.png). Everything unlit sits in near-black blues and
 * charcoals; warm amber is for lamps and lived-in windows; red for neon and danger; cyan
 * for the player's attention; cream paper for documents.
 */

export type RGB = readonly [number, number, number];

export const PALETTE = {
  night: [14, 18, 28] as RGB,
  nightSky: [22, 30, 44] as RGB,
  nightHaze: [52, 62, 78] as RGB,
  charcoal: [38, 40, 46] as RGB,
  slate: [58, 64, 76] as RGB,
  stone: [92, 94, 100] as RGB,
  brick: [92, 62, 52] as RGB,
  asphalt: [34, 37, 44] as RGB,
  pavement: [70, 72, 78] as RGB,
  kerb: [96, 98, 104] as RGB,
  water: [38, 58, 72] as RGB,
  amber: [255, 176, 82] as RGB,
  amberDeep: [214, 120, 46] as RGB,
  lampGlow: [255, 206, 130] as RGB,
  neonRed: [255, 58, 58] as RGB,
  neonCyan: [70, 232, 240] as RGB,
  cyan: [72, 220, 230] as RGB,
  cream: [226, 210, 176] as RGB,
  paper: [204, 182, 140] as RGB,
  paperDark: [152, 128, 92] as RGB,
  ink: [36, 28, 20] as RGB,
  dawnPink: [232, 150, 132] as RGB,
  dawnGold: [244, 190, 140] as RGB,
  dayGrey: [150, 158, 168] as RGB,
} as const;

/** Coat colours named by the simulation, in the muted tones of the references. */
export const COAT_COLORS: Record<string, RGB> = {
  grey: [96, 98, 102], charcoal: [52, 54, 58], black: [30, 30, 34], navy: [40, 48, 72],
  brown: [104, 78, 56], tan: [156, 128, 92], camel: [168, 132, 86], beige: [176, 156, 122],
  olive: [92, 92, 62], green: [62, 84, 66], burgundy: [104, 40, 46], red: [150, 46, 40],
  blue: [56, 74, 110], cream: [196, 182, 150], white: [200, 196, 186], plum: [86, 54, 76],
};

export const FONT = {
  serif: 'Georgia, "Times New Roman", serif',
  label: 'Georgia, "Times New Roman", serif',
  type: '"Courier New", Courier, monospace',
};

export const rgb = (c: RGB, a = 1): string =>
  a >= 1 ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

export const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
];

export const scale = (c: RGB, k: number): RGB => [
  Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k),
];

export const add = (a: RGB, b: RGB, k = 1): RGB => [
  Math.min(255, a[0] + b[0] * k), Math.min(255, a[1] + b[1] * k), Math.min(255, a[2] + b[2] * k),
];

/** Small deterministic hash for picking looks (not simulation randomness). */
export function hash01(...n: number[]): number {
  let h = 2166136261 >>> 0;
  for (const x of n) {
    h ^= x | 0;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995) >>> 0;
  }
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
