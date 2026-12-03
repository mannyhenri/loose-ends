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
