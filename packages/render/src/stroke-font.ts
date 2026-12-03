/**
 * A stroke font made in code: capitals, digits and a little punctuation as polylines on a
 * 4 × 6 grid (y down). Used for neon tube lettering and painted signs, where letters are
 * lines rather than filled outlines. Rounded corners come from the drawing (round joins)
 * and from the cut corners in the glyphs themselves.
 */

type Glyph = number[][]; // each polyline as flat [x0,y0,x1,y1,...]

const G: Record<string, Glyph> = {
  A: [[0, 6, 0, 1.5, 1.2, 0, 2.8, 0, 4, 1.5, 4, 6], [0, 3.4, 4, 3.4]],
  B: [[0, 0, 0, 6, 3, 6, 4, 5, 4, 4, 3, 3, 0, 3], [0, 0, 2.8, 0, 3.7, 0.8, 3.7, 2.2, 3, 3]],
  C: [[4, 0.8, 3.2, 0, 0.8, 0, 0, 0.8, 0, 5.2, 0.8, 6, 3.2, 6, 4, 5.2]],
  D: [[0, 0, 0, 6, 2.6, 6, 4, 4.6, 4, 1.4, 2.6, 0, 0, 0]],
  E: [[4, 0, 0, 0, 0, 6, 4, 6], [0, 3, 3, 3]],
  F: [[4, 0, 0, 0, 0, 6], [0, 3, 3, 3]],
  G: [[4, 0.8, 3.2, 0, 0.8, 0, 0, 0.8, 0, 5.2, 0.8, 6, 3.2, 6, 4, 5.2, 4, 3.2, 2.2, 3.2]],
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]],
  I: [[0.8, 0, 3.2, 0], [2, 0, 2, 6], [0.8, 6, 3.2, 6]],
  J: [[4, 0, 4, 5.2, 3.2, 6, 0.8, 6, 0, 5.2]],
  K: [[0, 0, 0, 6], [4, 0, 0, 3.6], [1.4, 2.6, 4, 6]],
  L: [[0, 0, 0, 6, 4, 6]],
  M: [[0, 6, 0, 0, 2, 3, 4, 0, 4, 6]],
  N: [[0, 6, 0, 0, 4, 6, 4, 0]],
  O: [[0.8, 0, 3.2, 0, 4, 0.8, 4, 5.2, 3.2, 6, 0.8, 6, 0, 5.2, 0, 0.8, 0.8, 0]],
  P: [[0, 6, 0, 0, 3.2, 0, 4, 0.8, 4, 2.4, 3.2, 3.2, 0, 3.2]],
  Q: [[0.8, 0, 3.2, 0, 4, 0.8, 4, 5.2, 3.2, 6, 0.8, 6, 0, 5.2, 0, 0.8, 0.8, 0], [2.6, 4.6, 4.2, 6.4]],
  R: [[0, 6, 0, 0, 3.2, 0, 4, 0.8, 4, 2.4, 3.2, 3.2, 0, 3.2], [1.8, 3.2, 4, 6]],
  S: [[4, 0.8, 3.2, 0, 0.8, 0, 0, 0.8, 0, 2.2, 0.8, 3, 3.2, 3, 4, 3.8, 4, 5.2, 3.2, 6, 0.8, 6, 0, 5.2]],
  T: [[0, 0, 4, 0], [2, 0, 2, 6]],
  U: [[0, 0, 0, 5.2, 0.8, 6, 3.2, 6, 4, 5.2, 4, 0]],
  V: [[0, 0, 2, 6, 4, 0]],
  W: [[0, 0, 0.8, 6, 2, 2.6, 3.2, 6, 4, 0]],
  X: [[0, 0, 4, 6], [4, 0, 0, 6]],
  Y: [[0, 0, 2, 3, 4, 0], [2, 3, 2, 6]],
  Z: [[0, 0, 4, 0, 0, 6, 4, 6]],
  "0": [[0.8, 0, 3.2, 0, 4, 0.8, 4, 5.2, 3.2, 6, 0.8, 6, 0, 5.2, 0, 0.8, 0.8, 0], [3.6, 1, 0.4, 5]],
  "1": [[0.8, 1.2, 2, 0, 2, 6], [0.8, 6, 3.2, 6]],
  "2": [[0, 0.8, 0.8, 0, 3.2, 0, 4, 0.8, 4, 2.4, 0, 6, 4, 6]],
  "3": [[0, 0, 4, 0, 1.8, 2.6, 3.2, 2.6, 4, 3.4, 4, 5.2, 3.2, 6, 0.8, 6, 0, 5.2]],
  "4": [[3, 6, 3, 0, 0, 4, 4, 4]],
  "5": [[4, 0, 0, 0, 0, 2.6, 3.2, 2.6, 4, 3.4, 4, 5.2, 3.2, 6, 0, 6]],
  "6": [[3.6, 0, 1.6, 0, 0, 2, 0, 5.2, 0.8, 6, 3.2, 6, 4, 5.2, 4, 3.6, 3.2, 2.8, 0, 2.8]],
  "7": [[0, 0, 4, 0, 1.4, 6]],
  "8": [[0.8, 0, 3.2, 0, 3.8, 0.6, 3.8, 2.2, 3.2, 2.9, 0.8, 2.9, 0.2, 2.2, 0.2, 0.6, 0.8, 0],
    [0.8, 2.9, 0, 3.7, 0, 5.2, 0.8, 6, 3.2, 6, 4, 5.2, 4, 3.7, 3.2, 2.9]],
  "9": [[0.4, 6, 2.4, 6, 4, 4, 4, 0.8, 3.2, 0, 0.8, 0, 0, 0.8, 0, 2.4, 0.8, 3.2, 4, 3.2]],
  "&": [[4, 6, 0.6, 2.2, 0.6, 0.8, 1.4, 0, 2.4, 0, 3, 0.8, 3, 1.8, 0, 4, 0, 5.2, 0.8, 6, 2.2, 6, 4, 3.6]],
  "'": [[2, 0, 1.8, 1.4]],
  ".": [[1.8, 5.6, 2.2, 5.6, 2.2, 6, 1.8, 6, 1.8, 5.6]],
  ",": [[2.2, 5.4, 1.6, 6.8]],
  "-": [[0.6, 3, 3.4, 3]],
  ":": [[2, 1.6, 2, 2], [2, 5, 2, 5.4]],
  "/": [[4, 0, 0, 6]],
  "#": [[1.3, 0.5, 1, 5.5], [3, 0.5, 2.7, 5.5], [0, 2, 4, 2], [0, 4, 4, 4]],
  " ": [],
};

export const STROKE_ADVANCE = 5.4;

export function glyphOf(ch: string): Glyph {
  return G[ch.toUpperCase()] ?? G["-"]!;
}

/** Width of a string in grid units (cap height 6). */
export function strokeWidth(text: string, tracking = 0): number {
  return text.length ? text.length * (STROKE_ADVANCE + tracking) - 1.4 - tracking : 0;
}

/**
 * Trace text as a path. `size` is the cap height in pixels; `slant` leans the letters
 * like painted signs. Call ctx.stroke() afterwards.
 */
export function traceStrokeText(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number,
  opts: { tracking?: number; slant?: number; align?: "left" | "center" | "right" } = {},
): number {
  const k = size / 6;
  const tracking = opts.tracking ?? 0;
  const slant = opts.slant ?? 0;
  const w = strokeWidth(text, tracking) * k;
  let cx = opts.align === "center" ? x - w / 2 : opts.align === "right" ? x - w : x;
  for (const ch of text) {
    for (const line of glyphOf(ch)) {
      for (let i = 0; i < line.length; i += 2) {
        const gx = line[i]!, gy = line[i + 1]!;
        const px = cx + gx * k + (6 - gy) * k * slant, py = y + gy * k;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    }
    cx += (STROKE_ADVANCE + tracking) * k;
  }
  return w;
}

/**
 * Neon tube lettering: a soft coloured glow, the tube itself and a hot pale core. Works
 * under any transform: glow and minimum widths are worked out in device pixels.
 */
export function drawNeonText(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number,
  color: readonly [number, number, number], lit: number,
  opts: { tracking?: number; slant?: number; align?: "left" | "center" | "right" } = {},
): void {
  const [r, g, b] = color;
  const m = ctx.getTransform();
  const px = Math.max(1e-6, Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))); // pixels per unit
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  const tube = Math.max(1.4 / px, size * 0.085);
  const trace = () => {
    ctx.beginPath();
    traceStrokeText(ctx, text, x, y, size, opts);
  };
  if (lit > 0) {
    ctx.shadowColor = `rgba(${r},${g},${b},${0.95 * lit})`;
    ctx.shadowBlur = Math.min(60, size * px * 0.7);
    trace();
    ctx.strokeStyle = `rgba(${r},${g},${b},${lit})`;
    ctx.lineWidth = tube;
    ctx.stroke();
    ctx.shadowBlur = Math.min(24, size * px * 0.25);
    ctx.stroke();
    ctx.shadowBlur = 0;
    trace();
    ctx.strokeStyle = `rgba(255,${Math.min(255, g + 160)},${Math.min(255, b + 140)},${0.9 * lit})`;
    ctx.lineWidth = Math.max(0.6 / px, tube * 0.35);
    ctx.stroke();
  } else {
    trace();
    ctx.strokeStyle = `rgb(${(r * 0.25 + 30) | 0},${(g * 0.2 + 26) | 0},${(b * 0.2 + 26) | 0})`;
    ctx.lineWidth = tube;
    ctx.stroke();
  }
  ctx.restore();
}
