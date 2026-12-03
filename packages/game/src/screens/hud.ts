import { formatDate, TICK_MINUTES } from "@loose-ends/sim";
import { cutCornerPath, drawPanel, drawSpaced, FONT, PALETTE, rgb } from "@loose-ends/render";
import type { LiveCity } from "../live";

/** HUD pieces shared by the interior screens: place badge, clock, caption bar, key hints. */

export function hhmm(t: number): string {
  const m = Math.floor((t % 288) * TICK_MINUTES);
  const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
  return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? "AM" : "PM"}`;
}

function measureSpaced(ctx: CanvasRenderingContext2D, text: string, spacing: number): number {
  let w = 0;
  for (const ch of text) w += ctx.measureText(ch).width + spacing;
  return w - spacing;
}

export function placeBadge(ctx: CanvasRenderingContext2D, title: string, sub: string, u: number): void {
  ctx.font = `${Math.round(22 * u)}px ${FONT.label}`;
  ctx.textBaseline = "middle";
  const tw = Math.max(measureSpaced(ctx, title, 22 * u * 0.22), (ctx.font = `italic ${Math.round(14 * u)}px ${FONT.serif}`, ctx.measureText(sub).width));
  drawPanel(ctx, 20 * u, 18 * u, tw + 48 * u, 66 * u, 12 * u);
  ctx.font = `${Math.round(22 * u)}px ${FONT.label}`;
  ctx.fillStyle = rgb(PALETTE.cream);
  drawSpaced(ctx, title, 44 * u, 42 * u, 22 * u * 0.22);
  ctx.font = `italic ${Math.round(14 * u)}px ${FONT.serif}`;
  ctx.fillStyle = rgb(PALETTE.cream, 0.7);
  ctx.fillText(sub, 44 * u, 66 * u);
}

export function clockBadge(ctx: CanvasRenderingContext2D, live: LiveCity, W: number, u: number): void {
  const w = live.weather();
  const night = live.sunElevation() < -3;
  const wk = formatDate(live.tick).split(" ")[0]!.toUpperCase();
  const wx = w.kind === "rain" ? (w.rain > 60 ? "HEAVY RAIN" : "RAIN") : w.kind === "fog" ? "FOG" : w.kind === "cloudy" ? "OVERCAST" : night ? "CLEAR NIGHT" : "CLEAR";
  const clock = `${wk} ${hhmm(live.time)} — ${wx}`;
  ctx.font = `${Math.round(18 * u)}px ${FONT.label}`;
  ctx.fillStyle = rgb(PALETTE.cream);
  ctx.textBaseline = "middle";
  const cw = measureSpaced(ctx, clock, 18 * u * 0.18);
  drawSpaced(ctx, clock, W - 30 * u - cw, 34 * u, 18 * u * 0.18);
  ctx.fillRect(W - 30 * u - cw, 50 * u, cw, 1.2 * u);
}

/** The long caption bar along the bottom, as in apartment.png. */
export function captionBar(ctx: CanvasRenderingContext2D, text: string, W: number, H: number, u: number): number {
  const h = 54 * u, y = H - h - 18 * u;
  ctx.save();
  cutCornerPath(ctx, 24 * u, y, W - 48 * u, h, 10 * u);
  ctx.fillStyle = "rgba(10,12,16,0.86)";
  ctx.fill();
  ctx.strokeStyle = rgb(PALETTE.cream, 0.55);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.font = `italic ${Math.round(19 * u)}px ${FONT.serif}`;
  ctx.fillStyle = rgb(PALETTE.cream, 0.95);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let t = text;
  while (ctx.measureText(t).width > W - 100 * u && t.length > 10) t = t.slice(0, -2);
  ctx.fillText(t === text ? t : t + "…", W / 2, y + h / 2);
  ctx.restore();
  return y;
}

export function keyHints(ctx: CanvasRenderingContext2D, text: string, W: number, y: number, u: number): void {
  ctx.font = `${Math.round(11 * u)}px ${FONT.label}`;
  ctx.fillStyle = rgb(PALETTE.cream, 0.6);
  ctx.textBaseline = "middle";
  drawSpaced(ctx, text.toUpperCase(), W / 2, y, 11 * u * 0.2, "center");
}

export interface ChoiceHit { i: number; x0: number; y0: number; x1: number; y1: number }

/**
 * The panel of choices along the bottom of the street and room scenes: a line saying
 * where you are, a line of facts, then the things you can do, each marked with a diamond;
 * the selected one sits in a cyan box. An optional picture of the place sits on the left.
 */
export function choicePanel(
  ctx: CanvasRenderingContext2D,
  o: { x: number; y: number; w: number; title: string; sub: string; choices: string[]; selected: number; hover: number; u: number; columns: 1 | 2; thumb?: (x: number, y: number, w: number, h: number) => void },
): ChoiceHit[] {
  const { u } = o;
  const rows = Math.ceil(o.choices.length / o.columns);
  const rowH = 25 * u;
  const h = 78 * u + rows * rowH;
  ctx.save();
  cutCornerPath(ctx, o.x, o.y, o.w, h, 14 * u);
  ctx.fillStyle = "rgba(14,17,22,0.9)";
  ctx.fill();
  ctx.strokeStyle = rgb(PALETTE.cream, 0.5);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  let tx = o.x + 22 * u;
  if (o.thumb) {
    const th = h - 30 * u, tw = th * 1.15;
    ctx.save();
    cutCornerPath(ctx, o.x + 16 * u, o.y + 15 * u, tw, th, 8 * u);
    ctx.clip();
    o.thumb(o.x + 16 * u, o.y + 15 * u, tw, th);
    ctx.restore();
    ctx.strokeStyle = rgb(PALETTE.cream, 0.35);
    ctx.beginPath();
    ctx.moveTo(o.x + 30 * u + tw, o.y + 18 * u);
    ctx.lineTo(o.x + 30 * u + tw, o.y + h - 18 * u);
    ctx.stroke();
    tx = o.x + 46 * u + tw;
  }
  const cw = (o.x + o.w - 20 * u - tx) / o.columns;
  ctx.textBaseline = "middle";
  ctx.fillStyle = rgb(PALETTE.cream, 0.96);
  ctx.font = `${Math.round(23 * u)}px ${FONT.serif}`;
  ctx.fillText(fit(ctx, o.title, o.x + o.w - 24 * u - tx), tx, o.y + 26 * u);
  ctx.font = `${Math.round(12.5 * u)}px ${FONT.serif}`;
  ctx.fillStyle = rgb(PALETTE.cream, 0.55);
  ctx.fillText(fit(ctx, o.sub, o.x + o.w - 24 * u - tx), tx, o.y + 48 * u);
  const hits: ChoiceHit[] = [];
  o.choices.forEach((label, i) => {
    const col = o.columns === 2 ? Math.floor(i / rows) : 0;
    const row = o.columns === 2 ? i % rows : i;
    const x = tx + col * cw, y = o.y + 66 * u + row * rowH;
    const sel = i === o.selected, hov = i === o.hover;
    const bw = cw - 14 * u;
    if (sel) {
      cutCornerPath(ctx, x - 6 * u, y, bw, rowH - 4 * u, 7 * u);
      ctx.fillStyle = "rgba(40,150,160,0.18)";
      ctx.fill();
      ctx.strokeStyle = rgb(PALETTE.cyan, 0.95);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    const cy = y + (rowH - 4 * u) / 2;
    ctx.beginPath();
    const dx = x + 8 * u, r = 4.5 * u;
    ctx.moveTo(dx, cy - r);
    ctx.lineTo(dx + r, cy);
    ctx.lineTo(dx, cy + r);
    ctx.lineTo(dx - r, cy);
    ctx.closePath();
    if (sel) (ctx.fillStyle = rgb(PALETTE.cyan)), ctx.fill();
    else (ctx.strokeStyle = rgb(PALETTE.cream, hov ? 0.9 : 0.6)), (ctx.lineWidth = 1), ctx.stroke();
    ctx.font = `${Math.round(14.5 * u)}px ${FONT.serif}`;
    ctx.fillStyle = sel ? rgb(PALETTE.cyan) : rgb(PALETTE.cream, hov ? 1 : 0.8);
    ctx.fillText(fit(ctx, label, bw - 40 * u), x + 22 * u, cy);
    if (sel) {
      ctx.beginPath();
      ctx.moveTo(x + bw - 18 * u, cy - 4 * u);
      ctx.lineTo(x + bw - 12 * u, cy);
      ctx.lineTo(x + bw - 18 * u, cy + 4 * u);
      ctx.closePath();
      ctx.fill();
    }
    hits.push({ i, x0: x - 6 * u, y0: y, x1: x - 6 * u + bw, y1: y + rowH - 4 * u });
  });
  ctx.restore();
  return hits;
}

export function panelHeight(n: number, columns: 1 | 2, u: number): number {
  return 78 * u + Math.ceil(n / columns) * 25 * u;
}

/** A small hint in the top-right corner. */
export function cornerHint(ctx: CanvasRenderingContext2D, text: string, W: number, u: number, y = 20): void {
  ctx.save();
  ctx.font = `${Math.round(12 * u)}px ${FONT.serif}`;
  const w = ctx.measureText(text).width + 24 * u;
  ctx.fillStyle = "rgba(12,14,18,0.7)";
  ctx.fillRect(W - w - 16 * u, y * u, w, 24 * u);
  ctx.fillStyle = rgb(PALETTE.cream, 0.75);
  ctx.textBaseline = "middle";
  ctx.fillText(text, W - w - 4 * u, y * u + 12 * u);
  ctx.restore();
}

function fit(ctx: CanvasRenderingContext2D, t: string, w: number): string {
  if (ctx.measureText(t).width <= w) return t;
  let s = t;
  while (s.length > 4 && ctx.measureText(s + "…").width > w) s = s.slice(0, -1);
  return s + "…";
}
