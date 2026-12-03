import { FONT, PALETTE, rgb, type RGB } from "./style";

/** Interface pieces shared by every screen: thin-outlined panels with cut corners. */

export function cutCornerPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cut: number): void {
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
}

/** Hexagonal button like the title and office screens; cyan with a glow when selected. */
export function drawButton(
  ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string,
  state: { selected?: boolean; hover?: boolean; disabled?: boolean; size?: number } = {},
): void {
  const cut = h / 2.4;
  ctx.save();
  const col: RGB = state.selected || state.hover ? PALETTE.cyan : state.disabled ? [110, 110, 112] : PALETTE.cream;
  if (state.selected || state.hover) {
    ctx.shadowColor = rgb(PALETTE.cyan, 0.8);
    ctx.shadowBlur = 14;
  }
  cutCornerPath(ctx, x, y, w, h, cut);
  ctx.fillStyle = state.selected ? "rgba(20,48,54,0.85)" : "rgba(14,16,22,0.72)";
  ctx.fill();
  ctx.lineWidth = state.selected ? 2 : 1.3;
  ctx.strokeStyle = rgb(col, state.disabled ? 0.5 : 0.95);
  ctx.stroke();
  ctx.shadowBlur = 0;
  const size = state.size ?? Math.round(h * 0.42);
  ctx.font = `${size}px ${FONT.label}`;
  ctx.fillStyle = rgb(col, state.disabled ? 0.5 : 1);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  drawSpaced(ctx, label.toUpperCase(), x + cut + 12, y + h / 2 + 1, size * 0.28);
  ctx.restore();
}

/** Letter-spaced text (small capitals feel of the references). */
export function drawSpaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: "left" | "center" | "right" = "left"): number {
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + spacing;
  w -= spacing;
  let cx = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
  const saved = ctx.textAlign;
  ctx.textAlign = "left";
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
  ctx.textAlign = saved;
  return w;
}

/** Dark translucent panel with a thin outline and cut corners. */
export function drawPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, cut = 14): void {
  ctx.save();
  cutCornerPath(ctx, x, y, w, h, cut);
  ctx.fillStyle = "rgba(12,14,20,0.82)";
  ctx.fill();
  ctx.strokeStyle = rgb(PALETTE.cream, 0.55);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

/** Film treatment: vignette and fine grain, drawn over a finished frame. */
export function filmTreatment(ctx: CanvasRenderingContext2D, w: number, h: number, frame: number, strength = 1): void {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${0.55 * strength})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  grain(ctx, w, h, frame, 0.05 * strength);
}

let grainTile: HTMLCanvasElement | null = null;
function grain(ctx: CanvasRenderingContext2D, w: number, h: number, frame: number, alpha: number): void {
  if (!grainTile) {
    grainTile = document.createElement("canvas");
    grainTile.width = grainTile.height = 256;
    const g = grainTile.getContext("2d")!;
    const img = g.createImageData(256, 256);
    let s = 1234567;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (Math.imul(s, 1103515245) + 12345) >>> 0;
      const v = s >>> 24;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = "overlay";
  const ox = (frame * 97) % 256, oy = (frame * 61) % 256;
  ctx.translate(-ox, -oy);
  ctx.fillStyle = ctx.createPattern(grainTile, "repeat")!;
  ctx.fillRect(0, 0, w + 256, h + 256);
  ctx.restore();
}
