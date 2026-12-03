import type { Person } from "@loose-ends/sim";
import { COAT_COLORS, hash01, mix, rgb, scale, type RGB } from "@loose-ends/render";
import { hairColour } from "./figure";

/**
 * A figure walking side-on in the flat poster style of the street and room scenes: a few
 * solid shapes with no outlines, lit from one side, with a warm rim where a lamp catches
 * the edge of the coat. Legs and arms swing with the stride. Used for the detective and
 * for residents seen on the street.
 */

export interface Look {
  coat: RGB;
  trousers: RGB;
  skin: RGB;
  hair: RGB;
  hat: "fedora" | "cap" | "cloche" | null;
  female: boolean;
  heightM: number;
  build: number;
  umbrella: boolean;
}

/** The detective: a tan trench coat and a brown fedora, as in the references. */
export const DETECTIVE: Look = {
  coat: [168, 128, 84], trousers: [46, 40, 38], skin: [206, 160, 124], hair: [52, 36, 26],
  hat: "fedora", female: false, heightM: 1.82, build: 1, umbrella: false,
};

const SKIN: RGB[] = [[222, 178, 142], [204, 158, 122], [178, 128, 94], [132, 90, 64], [232, 192, 160]];

export function lookOf(p: Person, umbrella: boolean): Look {
  const ap = p.appearance;
  const female = p.sex === "f";
  const hat = ap.hat === null ? null : female ? "cloche" : /cap/i.test(ap.hat) ? "cap" : "fedora";
  return {
    coat: COAT_COLORS[ap.coatColor] ?? [92, 90, 96],
    trousers: ([[44, 42, 46], [62, 56, 50], [50, 54, 64]] as RGB[])[Math.floor(hash01(p.id, 94) * 3)]!,
    skin: SKIN[Math.floor(hash01(p.id, 91) * SKIN.length)]!,
    hair: hairColour(ap.hair),
    hat, female,
    heightM: ap.heightCm / 100,
    build: ap.build === "slight" ? 0.9 : ap.build === "average" ? 1 : ap.build === "stocky" ? 1.1 : 1.2,
    umbrella,
  };
}

export interface WalkLight {
  /** How lit the figure is, 0..1. */
  k: number;
  /** The colour of the light falling on it. */
  warm: RGB;
  /** Which side the light comes from: -1 left, 1 right. */
  side: number;
  /** Strength of the rim of light on the lit edge, 0..1. */
  rim: number;
}

export interface WalkerHit { x0: number; y0: number; x1: number; y1: number }

/**
 * Draws a walker with its feet at (x, y), s pixels per metre, facing -1 left or 1 right.
 * phase counts steps; moving swings the limbs.
 */
export function drawWalker(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, look: Look, facing: number, phase: number, moving: boolean, light: WalkLight): WalkerHit {
  const H = look.heightM * s;
  const f = facing >= 0 ? 1 : -1;
  const t = moving ? Math.sin(phase * Math.PI) : 0;
  const bob = moving ? Math.abs(Math.cos(phase * Math.PI)) * 0.012 * H : 0;
  const shade = (c: RGB, k = 1): string => rgb(mix(scale(c, (0.16 + 0.84 * light.k) * k), mult(c, light.warm), light.k * 0.35));
  const bw = look.build;
  const yb = y - bob;

  // shadow on the ground
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(x, y, H * 0.16, H * 0.022, 0, 0, Math.PI * 2);
  ctx.fill();

  const hipY = yb - H * 0.47;
  const x0 = x;
  const leg = H * 0.47;
  const legW = H * 0.068 * bw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const drawLeg = (a: number, near: boolean) => {
    // thigh swings by a, the shin trails when the leg is behind; standing, the feet are apart
    const spread = moving ? 0 : (near ? 1 : -1) * legW * 0.55;
    const x = x0 + spread;
    const kx = x + Math.sin(a) * leg * 0.52 * f, ky = hipY + Math.cos(a) * leg * 0.52;
    const back = a < 0 ? -a * 0.9 : 0;
    const sa = a - back;
    const ax = kx + Math.sin(sa) * leg * 0.5 * f, ay = ky + Math.cos(sa) * leg * 0.5;
    ctx.strokeStyle = shade(look.trousers, near ? 1 : 0.62);
    ctx.lineWidth = legW;
    ctx.beginPath();
    ctx.moveTo(x, hipY);
    ctx.lineTo(kx, ky);
    ctx.lineTo(ax, Math.min(ay, y - legW * 0.3));
    ctx.stroke();
    // shoe
    ctx.fillStyle = shade([30, 24, 22], near ? 1 : 0.7);
    ctx.beginPath();
    const fy = Math.min(ay, y - legW * 0.3) + legW * 0.15;
    ctx.ellipse(ax + f * legW * 0.45, fy, legW * 0.85, legW * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  const sw = 0.42;
  drawLeg(-t * sw, false);
  drawLeg(t * sw, true);

  // far arm, behind the body
  const shY = yb - H * 0.8;
  const armL = H * 0.33;
  const armW = H * 0.07 * bw;
  const arm = (a: number, near: boolean) => {
    const sx = x + f * H * 0.01 * (near ? 1 : -1);
    const ex = sx + Math.sin(a) * armL * 0.5 * f, ey = shY + Math.cos(a) * armL * 0.5;
    const hx = ex + Math.sin(a * 1.3 + 0.12) * armL * 0.48 * f, hy = ey + Math.cos(a * 1.3 + 0.12) * armL * 0.48;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(sx, shY + armW * 0.4);
      ctx.lineTo(ex, ey);
      ctx.lineTo(hx, hy);
    };
    if (near) {
      ctx.strokeStyle = "rgba(10,6,4,0.45)";
      ctx.lineWidth = armW + Math.max(1.5, H * 0.012);
      path();
      ctx.stroke();
    }
    ctx.strokeStyle = shade(look.coat, near ? 1.05 : 0.55);
    ctx.lineWidth = armW;
    path();
    ctx.stroke();
    ctx.fillStyle = shade(look.skin, near ? 1 : 0.6);
    ctx.beginPath();
    ctx.arc(hx + f * armW * 0.1, hy + armW * 0.2, armW * 0.3, 0, Math.PI * 2);
    ctx.fill();
  };
  if (!look.umbrella) arm(t * 0.38, false);

  // the coat: shoulders to below the knee, flaring and swinging with the stride
  const shW = H * 0.125 * bw * (look.female ? 0.88 : 1);
  const hemY = yb - H * (look.female ? 0.25 : 0.28);
  const hemW = H * (look.female ? 0.15 : 0.14) * bw;
  const swing = -t * H * 0.025;
  const waistY = yb - H * 0.55;
  const coat: [number, number][] = [
    [x - shW * 0.92, shY + H * 0.02],
    [x - shW * 0.55, shY - H * 0.012],
    [x + shW * 0.55, shY - H * 0.012],
    [x + shW * 0.92, shY + H * 0.02],
    [x + shW * 0.78, waistY],
    [x + hemW + swing * f, hemY],
    [x - hemW + swing * f, hemY + H * 0.01],
    [x - shW * 0.78, waistY],
  ];
  ctx.strokeStyle = "rgba(8,6,6,0.55)";
  ctx.lineWidth = Math.max(1, H * 0.012);
  poly(ctx, coat, true);
  ctx.stroke();
  ctx.fillStyle = shade(look.coat);
  poly(ctx, coat);
  // shadow side of the coat, away from the light
  ctx.save();
  poly(ctx, coat, true);
  ctx.clip();
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  const ds = -Math.sign(light.side || 1);
  ctx.fillRect(ds > 0 ? x + shW * 0.25 : x - shW * 2, shY - H * 0.05, shW * 1.75, H * 0.7);
  // the coat's front edge and a fold from the belt
  ctx.strokeStyle = "rgba(0,0,0,0.3)";
  ctx.lineWidth = Math.max(1, H * 0.008);
  ctx.beginPath();
  ctx.moveTo(x + f * shW * 0.35, waistY);
  ctx.lineTo(x + f * hemW * 0.45 + swing * f, hemY);
  ctx.moveTo(x - f * shW * 0.2, waistY + H * 0.03);
  ctx.lineTo(x - f * hemW * 0.5 + swing * f * 0.6, hemY);
  ctx.stroke();
  // belt
  ctx.fillStyle = shade(look.coat, 0.62);
  ctx.fillRect(x - shW, waistY - H * 0.012, shW * 2, H * 0.022);
  // lapels / collar
  ctx.fillStyle = shade(look.coat, 0.7);
  poly(ctx, [[x - shW * 0.45, shY - H * 0.01], [x + f * shW * 0.15, shY + H * 0.12], [x + shW * 0.45, shY - H * 0.01], [x + f * shW * 0.05, shY + H * 0.03]]);
  ctx.restore();
  // rim light on the lit edge
  if (light.rim > 0.02) {
    const sd = Math.sign(light.side || 1);
    ctx.strokeStyle = rgb(mix(light.warm, [255, 240, 200], 0.3), Math.min(1, light.rim));
    ctx.lineWidth = Math.max(1, H * 0.011);
    ctx.beginPath();
    ctx.moveTo(x + sd * shW * 0.6, shY - H * 0.008);
    ctx.lineTo(x + sd * shW * 0.92, shY + H * 0.02);
    ctx.lineTo(x + sd * shW * 0.78, waistY);
    ctx.lineTo(x + sd * hemW + swing * f, hemY - (sd === -1 ? -H * 0.01 : 0));
    ctx.stroke();
  }

  // turned-up collar
  ctx.fillStyle = shade(look.coat, 0.85);
  poly(ctx, [[x - shW * 0.62, shY + H * 0.01], [x - shW * 0.42, shY - H * 0.06], [x + shW * 0.42, shY - H * 0.06], [x + shW * 0.62, shY + H * 0.01], [x + f * shW * 0.1, shY + H * 0.06]]);
  // neck and head
  const headR = H * 0.066;
  const hx = x + f * H * 0.008, hy = yb - H * 0.885;
  ctx.fillStyle = shade(look.skin, 0.75);
  ctx.fillRect(x - headR * 0.4, hy + headR * 0.4, headR * 0.8, headR * 0.9);
  ctx.fillStyle = shade(look.skin);
  ctx.beginPath();
  ctx.ellipse(hx, hy, headR * 0.86, headR, 0, 0, Math.PI * 2);
  ctx.fill();
  // nose and jaw toward the facing side
  poly(ctx, [[hx + f * headR * 0.7, hy - headR * 0.2], [hx + f * headR * 1.08, hy + headR * 0.22], [hx + f * headR * 0.7, hy + headR * 0.32]]);
  // shadow half of the face
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(hx, hy, headR * 0.86, headR, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "rgba(0,0,0,0.26)";
  const fs = -Math.sign(light.side || 1);
  ctx.fillRect(fs > 0 ? hx + headR * 0.15 : hx - headR * 1.2, hy - headR * 1.2, headR * 1.05, headR * 2.4);
  ctx.restore();
  // eye and ear
  ctx.fillStyle = "rgba(20,14,12,0.85)";
  ctx.fillRect(hx + f * headR * 0.42 - headR * 0.08, hy - headR * 0.12, headR * 0.16, headR * 0.1);
  ctx.fillStyle = shade(look.skin, 0.7);
  ctx.beginPath();
  ctx.ellipse(hx - f * headR * 0.15, hy + headR * 0.05, headR * 0.16, headR * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  // hair at the back and sides
  ctx.fillStyle = shade(look.hair);
  ctx.beginPath();
  if (look.female) {
    ctx.ellipse(hx - f * headR * 0.25, hy - headR * 0.1, headR * 0.85, headR * 1.05, 0, Math.PI * 0.9, Math.PI * 2.15);
    ctx.lineTo(hx - f * headR * 0.9, hy + headR * 1.1);
  } else ctx.ellipse(hx - f * headR * 0.3, hy - headR * 0.35, headR * 0.7, headR * 0.6, 0, Math.PI, Math.PI * 2.1);
  ctx.fill();

  // hat
  if (look.hat === "fedora") {
    ctx.fillStyle = shade(look.coat === DETECTIVE.coat ? [96, 70, 48] : scale(look.coat, 0.7), 0.95);
    ctx.beginPath();
    ctx.ellipse(hx + f * headR * 0.15, hy - headR * 0.62, headR * 1.75, headR * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    poly(ctx, [
      [hx - headR * 0.85, hy - headR * 0.6], [hx - headR * 0.7, hy - headR * 1.45], [hx, hy - headR * 1.32],
      [hx + headR * 0.75, hy - headR * 1.45], [hx + headR * 0.9, hy - headR * 0.6],
    ]);
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(hx - headR * 0.85, hy - headR * 0.86, headR * 1.75, headR * 0.2);
  } else if (look.hat === "cap") {
    ctx.fillStyle = shade(scale(look.coat, 0.8));
    ctx.beginPath();
    ctx.ellipse(hx, hy - headR * 0.6, headR * 0.92, headR * 0.5, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(hx + (f > 0 ? 0 : -headR * 1.4), hy - headR * 0.66, headR * 1.4, headR * 0.16);
  } else if (look.hat === "cloche") {
    ctx.fillStyle = shade(mix(look.coat, [120, 50, 60], 0.4));
    ctx.beginPath();
    ctx.ellipse(hx, hy - headR * 0.45, headR * 1.05, headR * 0.85, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.fill();
  }

  // near arm, in front
  if (!look.umbrella) arm(-t * 0.38, true);
  else {
    // umbrella held up in the near hand
    const ux = x + f * H * 0.06, uy = yb - H * 1.08;
    ctx.strokeStyle = shade(look.coat, 0.9);
    ctx.lineWidth = armW;
    ctx.beginPath();
    ctx.moveTo(x, shY + armW * 0.5);
    ctx.lineTo(ux, yb - H * 0.72);
    ctx.stroke();
    ctx.strokeStyle = "rgb(20,18,18)";
    ctx.lineWidth = Math.max(1, H * 0.01);
    ctx.beginPath();
    ctx.moveTo(ux, yb - H * 0.7);
    ctx.lineTo(ux, uy);
    ctx.stroke();
    ctx.fillStyle = shade([24, 24, 28]);
    ctx.beginPath();
    ctx.ellipse(ux, uy + H * 0.02, H * 0.3, H * 0.15, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    if (light.rim > 0.02) {
      ctx.strokeStyle = rgb(light.warm, light.rim * 0.8);
      ctx.lineWidth = Math.max(1, H * 0.01);
      ctx.beginPath();
      ctx.ellipse(ux, uy + H * 0.02, H * 0.3, H * 0.15, 0, Math.PI * (light.side > 0 ? 1.55 : 1.0), Math.PI * (light.side > 0 ? 2 : 1.45));
      ctx.stroke();
    }
  }
  return { x0: x - H * 0.18, y0: yb - H * (look.umbrella ? 1.25 : 1.02), x1: x + H * 0.18, y1: y };
}

function mult(a: RGB, b: RGB): RGB {
  return [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];
}

function poly(ctx: CanvasRenderingContext2D, pts: [number, number][], pathOnly = false): void {
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
  ctx.closePath();
  if (!pathOnly) ctx.fill();
}
