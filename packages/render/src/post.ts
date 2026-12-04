import { hash01 } from "./style";

/**
 * The painterly finish laid over a drawn scene, before any text: light that blooms past
 * its edges, a mottled paint texture so flat fills look brushed, a cool grade in the
 * shadows, a vignette and film grain. Everything here is made by code at start-up.
 */

/** Smooth, tileable value noise in [0, 1]: w × h samples with features `cell` apart. */
export function noiseField(w: number, h: number, cell: number, seed: number): Float32Array {
  const gx = Math.max(1, Math.round(w / cell)), gy = Math.max(1, Math.round(h / cell));
  const lattice = (i: number, j: number) => hash01(((i % gx) + gx) % gx, ((j % gy) + gy) % gy, seed);
  const ease = (t: number) => t * t * (3 - 2 * t);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = (y / h) * gy, j = Math.floor(fy), ty = ease(fy - j);
    for (let x = 0; x < w; x++) {
      const fx = (x / w) * gx, i = Math.floor(fx), tx = ease(fx - i);
      const a = lattice(i, j), b = lattice(i + 1, j), c = lattice(i, j + 1), d = lattice(i + 1, j + 1);
      out[y * w + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

let paintTile: HTMLCanvasElement | null = null;
/** Paint: blotches at three sizes plus fine diagonal brush streaks, centred on grey. */
function paint(): HTMLCanvasElement {
  if (paintTile) return paintTile;
  const S = 512;
  const big = noiseField(S, S, 64, 11), mid = noiseField(S, S, 16, 12), small = noiseField(S, S, 4, 13);
  const c = canvas(S, S);
  const g = c.getContext("2d")!;
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    // brush streaks: noise sampled along a slanted line, so it smears one way
    const sx = (x + Math.floor(y * 0.35)) % S;
    const streak = small[(Math.floor(y / 3) * 3 % S) * S + sx]!;
    const v = 0.5 + (big[i]! - 0.5) * 0.55 + (mid[i]! - 0.5) * 0.4 + (streak - 0.5) * 0.35;
    const k = Math.max(0, Math.min(255, Math.round(v * 255)));
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = k;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  paintTile = c;
  return c;
}

let grainTile: HTMLCanvasElement | null = null;
function grainOf(): HTMLCanvasElement {
  if (grainTile) return grainTile;
  const S = 256;
  const c = canvas(S, S);
  const g = c.getContext("2d")!;
  const img = g.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = Math.round(hash01(i, 977) * 255);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  grainTile = c;
  return c;
}

let small: HTMLCanvasElement | null = null, small2: HTMLCanvasElement | null = null;

export interface FinishOpts {
  /** How strongly bright things glow past their edges (0 to about 1.5). */
  bloom?: number;
  /** How much brushed texture shows (0 to 1). */
  paint?: number;
  /** Colour pushed into the shadows. */
  shadow?: [number, number, number];
  /** How strongly the shadows are tinted (0 to 1). */
  grade?: number;
  vignette?: number;
  grain?: number;
  frame?: number;
}

export function finish(ctx: CanvasRenderingContext2D, W: number, H: number, o: FinishOpts = {}): void {
  const bloomK = o.bloom ?? 0.8, paintK = o.paint ?? 0.5, gradeK = o.grade ?? 0.5, vig = o.vignette ?? 0.6, grainK = o.grain ?? 0.06;
  const src = ctx.canvas;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // bloom: keep only the bright parts, blur them at two sizes and add them back
  if (bloomK > 0) {
    const sw = Math.max(8, Math.round(W / 4)), sh = Math.max(8, Math.round(H / 4));
    if (!small || small.width !== sw || small.height !== sh) (small = canvas(sw, sh)), (small2 = canvas(sw, sh));
    const a = small.getContext("2d")!, b = small2!.getContext("2d")!;
    a.globalCompositeOperation = "copy";
    a.filter = "brightness(0.7) contrast(2.6) saturate(1.3)";
    a.drawImage(src, 0, 0, W, H, 0, 0, sw, sh);
    a.filter = "none";
    b.globalCompositeOperation = "copy";
    b.filter = "blur(3px)";
    b.drawImage(small, 0, 0);
    b.globalCompositeOperation = "lighter";
    b.filter = "blur(12px)";
    b.drawImage(small, 0, 0);
    b.filter = "none";
    ctx.globalCompositeOperation = "screen";
    ctx.globalAlpha = Math.min(1, bloomK);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(small2!, 0, 0, W, H);
    ctx.globalAlpha = 1;
  }
  // brushed paint: soft-light over a grey-centred texture lightens and darkens by turns
  if (paintK > 0) {
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = paintK;
    const p = paint();
    const k = Math.max(1, Math.round(Math.min(W, H) / 900));
    ctx.save();
    ctx.scale(k, k);
    ctx.fillStyle = ctx.createPattern(p, "repeat")!;
    ctx.fillRect(0, 0, W / k + 1, H / k + 1);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  // a cool grade in the shadows
  if (gradeK > 0) {
    const s = o.shadow ?? [34, 52, 74];
    ctx.globalCompositeOperation = "soft-light";
    ctx.globalAlpha = gradeK;
    ctx.fillStyle = `rgb(${s[0]},${s[1]},${s[2]})`;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
  }
  ctx.globalCompositeOperation = "source-over";
  if (vig > 0) {
    const g = ctx.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.3, W / 2, H / 2, Math.hypot(W, H) * 0.55);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(4,4,8,${vig})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (grainK > 0) {
    ctx.globalCompositeOperation = "overlay";
    ctx.globalAlpha = grainK;
    const f = o.frame ?? 0;
    ctx.translate(-((f * 97) % 256), -((f * 61) % 256));
    ctx.fillStyle = ctx.createPattern(grainOf(), "repeat")!;
    ctx.fillRect(0, 0, W + 256, H + 256);
  }
  ctx.restore();
}
