import type { Person } from "@loose-ends/sim";
import { COAT_COLORS, hash01, mix, rgb, scale, type RGB } from "@loose-ends/render";
import { hairColour } from "./figure";

/**
 * People in the flat poster style of the references: a few solid shapes, three-quarter
 * profile, lit from one side with a warm rim where a lamp catches the edge. One drawer for
 * everyone (the detective, passers-by, residents in their rooms): walking, standing about
 * (hands in pockets, arms folded, hands behind the back), seated, or working at something
 * in front of them. At home people are in shirtsleeves (braces and a tie) or a house dress.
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
  /** Indoors at home: the shirt (men) or dress (women) instead of a coat. */
  shirt: RGB | null;
  tie: RGB;
  glasses: boolean;
  moustache: boolean;
}

/** The detective: a tan trench coat and a brown fedora, as in the references. */
export const DETECTIVE: Look = {
  coat: [168, 128, 84], trousers: [46, 40, 38], skin: [206, 160, 124], hair: [52, 36, 26],
  hat: "fedora", female: false, heightM: 1.82, build: 1, umbrella: false, shirt: null, tie: [90, 30, 30],
  glasses: false, moustache: false,
};

const SKIN: RGB[] = [[222, 178, 142], [204, 158, 122], [178, 128, 94], [132, 90, 64], [232, 192, 160]];
const SHIRTS: RGB[] = [[214, 206, 186], [186, 192, 200], [222, 216, 200], [196, 178, 150]];
const DRESSES: RGB[] = [[140, 50, 50], [60, 80, 110], [90, 100, 70], [120, 90, 120], [150, 120, 80]];
const TIES: RGB[] = [[110, 30, 34], [40, 50, 80], [70, 60, 30], [30, 30, 34]];

export function lookOf(p: Person, umbrella: boolean, atHome = false): Look {
  const ap = p.appearance;
  const female = p.sex === "f";
  const hat = atHome || ap.hat === null ? null : female ? "cloche" : /cap/i.test(ap.hat) ? "cap" : "fedora";
  const coat = COAT_COLORS[ap.coatColor] ?? [92, 90, 96];
  return {
    coat,
    trousers: ([[44, 42, 46], [62, 56, 50], [50, 54, 64]] as RGB[])[Math.floor(hash01(p.id, 94) * 3)]!,
    skin: SKIN[Math.floor(hash01(p.id, 91) * SKIN.length)]!,
    hair: hairColour(ap.hair),
    hat, female,
    heightM: ap.heightCm / 100,
    build: ap.build === "slight" ? 0.9 : ap.build === "average" ? 1 : ap.build === "stocky" ? 1.1 : 1.22,
    umbrella,
    shirt: atHome ? (female ? mix(coat, DRESSES[Math.floor(hash01(p.id, 93) * DRESSES.length)]!, 0.6) : SHIRTS[Math.floor(hash01(p.id, 92) * SHIRTS.length)]!) : null,
    tie: TIES[Math.floor(hash01(p.id, 95) * TIES.length)]!,
    glasses: ap.glasses,
    moustache: ap.moustache,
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

export interface PoseOpts {
  pose: "walk" | "stand" | "sit" | "work";
  /** Seat height in metres when seated. */
  seatZ?: number;
  /** Seconds, for breathing and small shifts of weight. */
  time?: number;
  /** How a standing figure holds its arms: 0 at the sides, 1 hands in pockets, 2 arms folded, 3 hands behind. */
  idle?: number;
}

/**
 * Draws a walker with its feet at (x, y), s pixels per metre, facing -1 left or 1 right.
 * phase counts steps; moving swings the limbs.
 */
export function drawWalker(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, look: Look, facing: number, phase: number, moving: boolean, light: WalkLight, po: PoseOpts = { pose: moving ? "walk" : "stand" }): WalkerHit {
  const H = look.heightM * s;
  const f = facing >= 0 ? 1 : -1;
  const pose = moving ? "walk" : po.pose === "walk" ? "stand" : po.pose;
  const sitting = pose === "sit";
  const time = po.time ?? 0;
  const t = pose === "walk" ? Math.sin(phase * Math.PI) : 0;
  const bob = pose === "walk" ? Math.abs(Math.cos(phase * Math.PI)) * 0.012 * H : 0;
  const breath = Math.sin(time * 1.7 + x * 0.01) * 0.004 * H;
  const shade = (c: RGB, k = 1): string => rgb(mix(scale(c, (0.18 + 0.82 * light.k) * k), mult(c, light.warm), light.k * 0.35));
  const bw = look.build;
  const yb = y - bob;
  const indoor = look.shirt !== null;
  const top = look.shirt ?? look.coat;
  const lightSide = Math.sign(light.side || 1);

  const hipY = sitting ? y - (po.seatZ ?? 0.46) * s : yb - H * 0.48;
  const shY = hipY - H * 0.315 + breath;
  const headR = H * 0.066;
  const hx = x + f * H * 0.012, hy = shY - H * 0.088;
  const legW = H * 0.07 * bw;
  const armW = H * 0.066 * bw;
  const shW = H * 0.12 * bw * (look.female ? 0.88 : 1);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // shadow on the floor
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(x + (sitting ? f * H * 0.1 : 0), y, H * 0.17, H * 0.022, 0, 0, Math.PI * 2);
  ctx.fill();

  // ---- legs ---------------------------------------------------------------------------
  const shoe = (ax: number, ay: number, near: boolean) => {
    ctx.fillStyle = shade([28, 22, 20], near ? 1 : 0.7);
    ctx.beginPath();
    ctx.ellipse(ax + f * legW * 0.5, ay - legW * 0.25, legW * 0.9, legW * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  const limb = (pts: [number, number][], c: string, w: number) => {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.stroke();
  };
  if (sitting) {
    for (const near of [false, true]) {
      const off = (near ? 1 : -1) * legW * 0.35;
      const kx = x + f * H * 0.25 + off, ky = hipY - H * 0.005;
      limb([[x, hipY], [kx, ky], [kx + f * H * 0.02, y - legW * 0.3]], shade(look.trousers, near ? 1 : 0.62), legW);
      shoe(kx + f * H * 0.02, y, near);
    }
  } else {
    const leg = H * 0.48;
    const weight = pose === "stand" ? Math.sin(time * 0.4 + x * 0.003) * 0.03 : 0;
    for (const near of [false, true]) {
      const a = (near ? 1 : -1) * t * 0.42 + weight;
      const spread = pose === "walk" ? 0 : (near ? 1 : -1) * legW * 0.6;
      const lx = x + spread;
      const kx = lx + Math.sin(a) * leg * 0.52 * f, ky = hipY + Math.cos(a) * leg * 0.52;
      const sa = a < 0 ? a * 0.1 : a;
      const ax = kx + Math.sin(sa) * leg * 0.5 * f, ay = Math.min(ky + Math.cos(sa) * leg * 0.5, y);
      limb([[lx, hipY], [kx, ky], [ax, ay - legW * 0.3]], shade(look.trousers, near ? 1 : 0.62), legW);
      shoe(ax, ay, near);
    }
  }

  // ---- arms (the far one behind the body) ------------------------------------------------
  const armL = H * 0.34;
  const idle = pose === "stand" ? po.idle ?? 0 : -1;
  type Arm = { e: [number, number]; h: [number, number]; hand: boolean };
  const armOf = (near: boolean): Arm => {
    const sx = x + f * H * 0.012 * (near ? 1 : -1);
    if (pose === "walk") {
      const a = (near ? -1 : 1) * t * 0.4;
      const e: [number, number] = [sx + Math.sin(a) * armL * 0.5 * f, shY + Math.cos(a) * armL * 0.5];
      return { e, h: [e[0] + Math.sin(a * 1.4 + 0.15) * armL * 0.48 * f, e[1] + Math.cos(a * 1.4 + 0.15) * armL * 0.48], hand: true };
    }
    if (pose === "work") {
      const e: [number, number] = [sx + f * armL * 0.12, shY + armL * 0.48];
      return { e, h: [e[0] + f * armL * 0.46, e[1] - armL * 0.06 + (near ? Math.sin(time * 5) * H * 0.004 : 0)], hand: true };
    }
    if (sitting) {
      const e: [number, number] = [sx + f * armL * 0.05, shY + armL * 0.5];
      return { e, h: [e[0] + f * armL * 0.42, hipY - H * 0.01], hand: true };
    }
    if (idle === 1) {
      const e: [number, number] = [sx - f * armL * 0.12, shY + armL * 0.48];
      return { e, h: [sx + f * armL * 0.08, hipY + H * 0.015], hand: false };
    }
    if (idle === 2) {
      const e: [number, number] = [sx + f * armL * 0.05, shY + armL * 0.45];
      return { e, h: [x + f * armL * 0.2 * (near ? 1 : 0.4), shY + armL * 0.52], hand: near };
    }
    if (idle === 3) {
      const e: [number, number] = [sx - f * armL * 0.15, shY + armL * 0.46];
      return { e, h: [x - f * H * 0.07, hipY - H * 0.02], hand: false };
    }
    const e: [number, number] = [sx + f * armL * 0.02, shY + armL * 0.5];
    return { e, h: [e[0] + f * armL * 0.06, e[1] + armL * 0.47], hand: true };
  };
  const sleeve = indoor && !look.female ? top : look.shirt ?? look.coat;
  const drawArm = (near: boolean) => {
    const a = armOf(near);
    const sx = x + f * H * 0.012 * (near ? 1 : -1);
    const pts: [number, number][] = [[sx, shY + armW * 0.4], a.e, a.h];
    if (near) limb(pts, "rgba(10,6,4,0.45)", armW + Math.max(1.5, H * 0.012));
    limb(pts, shade(sleeve, near ? 1.04 : 0.55), armW);
    if (a.hand) {
      ctx.fillStyle = shade(look.skin, near ? 1 : 0.6);
      ctx.beginPath();
      ctx.ellipse(a.h[0] + f * armW * 0.15, a.h[1] + armW * 0.12, armW * 0.34, armW * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  if (!look.umbrella) drawArm(false);

  // ---- body ------------------------------------------------------------------------------
  const waistY = hipY - H * 0.07;
  const longCoat = !indoor || look.female;
  const hemY = sitting ? hipY + H * 0.03 : longCoat ? y - H * (look.female && indoor ? 0.29 : 0.27) : hipY + H * 0.02;
  const hemW = (longCoat ? H * 0.14 : H * 0.11) * bw;
  const swing = -t * H * 0.025;
  const body: [number, number][] = [
    [x - shW * 0.92, shY + H * 0.02],
    [x - shW * 0.5, shY - H * 0.012],
    [x + shW * 0.5, shY - H * 0.012],
    [x + shW * 0.95, shY + H * 0.025],
    [x + shW * 0.8 + f * H * 0.01, waistY],
    [x + hemW + swing * f, hemY],
    [x - hemW + swing * f, hemY + H * 0.008],
    [x - shW * 0.8, waistY],
  ];
  ctx.strokeStyle = "rgba(8,6,6,0.5)";
  ctx.lineWidth = Math.max(1, H * 0.012);
  poly(ctx, body, true);
  ctx.stroke();
  ctx.fillStyle = shade(top);
  poly(ctx, body);
  if (sitting && longCoat) {
    // the coat's skirt over the lap
    ctx.fillStyle = shade(top, 0.92);
    poly(ctx, [[x - hemW * 0.6, hipY - H * 0.04], [x + f * H * 0.22, hipY - H * 0.03], [x + f * H * 0.23, hipY + H * 0.035], [x - hemW * 0.6, hipY + H * 0.04]]);
  }
  ctx.save();
  poly(ctx, body, true);
  ctx.clip();
  // the side away from the light
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(lightSide > 0 ? x - shW * 2 : x + shW * 0.25, shY - H * 0.05, shW * 1.75, H * 0.8);
  if (!indoor) {
    // coat: front edge, a fold, belt and lapels
    ctx.strokeStyle = "rgba(0,0,0,0.3)";
    ctx.lineWidth = Math.max(1, H * 0.008);
    ctx.beginPath();
    ctx.moveTo(x + f * shW * 0.35, waistY);
    ctx.lineTo(x + f * hemW * 0.45 + swing * f, hemY);
    ctx.moveTo(x - f * shW * 0.2, waistY + H * 0.03);
    ctx.lineTo(x - f * hemW * 0.5 + swing * f * 0.6, hemY);
    ctx.stroke();
    ctx.fillStyle = shade(top, 0.62);
    ctx.fillRect(x - shW, waistY - H * 0.012, shW * 2, H * 0.022);
    ctx.fillStyle = shade(top, 0.72);
    poly(ctx, [[x - shW * 0.45, shY - H * 0.01], [x + f * shW * 0.15, shY + H * 0.13], [x + shW * 0.45, shY - H * 0.01], [x + f * shW * 0.05, shY + H * 0.03]]);
  } else if (!look.female) {
    // shirtsleeves: braces, a tie, the trousers' waistband and a few creases
    ctx.fillStyle = shade(look.trousers);
    ctx.fillRect(x - shW * 1.2, waistY + H * 0.02, shW * 2.4, H * 0.2);
    ctx.strokeStyle = shade([40, 34, 30]);
    ctx.lineWidth = Math.max(1, H * 0.012);
    ctx.beginPath();
    ctx.moveTo(x - shW * 0.45, shY);
    ctx.lineTo(x - shW * 0.32, waistY + H * 0.02);
    ctx.moveTo(x + shW * 0.45, shY);
    ctx.lineTo(x + shW * 0.32, waistY + H * 0.02);
    ctx.stroke();
    ctx.fillStyle = shade(look.tie);
    poly(ctx, [[x + f * shW * 0.08 - H * 0.008, shY + H * 0.005], [x + f * shW * 0.08 + H * 0.008, shY + H * 0.005], [x + f * shW * 0.12 + H * 0.012, shY + H * 0.16], [x + f * shW * 0.1, shY + H * 0.18], [x + f * shW * 0.08 - H * 0.012, shY + H * 0.16]]);
    ctx.strokeStyle = "rgba(0,0,0,0.18)";
    ctx.lineWidth = Math.max(1, H * 0.006);
    ctx.beginPath();
    ctx.moveTo(x - shW * 0.7, shY + H * 0.12);
    ctx.lineTo(x - shW * 0.2, shY + H * 0.16);
    ctx.moveTo(x + shW * 0.6, shY + H * 0.1);
    ctx.lineTo(x + shW * 0.25, shY + H * 0.17);
    ctx.stroke();
  } else {
    // a house dress: a waist seam and a collar
    ctx.strokeStyle = "rgba(0,0,0,0.25)";
    ctx.lineWidth = Math.max(1, H * 0.008);
    ctx.beginPath();
    ctx.moveTo(x - shW, waistY);
    ctx.lineTo(x + shW, waistY);
    ctx.stroke();
    ctx.fillStyle = shade([226, 220, 206]);
    poly(ctx, [[x - shW * 0.4, shY - H * 0.008], [x, shY + H * 0.05], [x + shW * 0.4, shY - H * 0.008]]);
  }
  ctx.restore();
  // rim light on the lit edge
  if (light.rim > 0.02) {
    ctx.strokeStyle = rgb(mix(light.warm, [255, 240, 200], 0.3), Math.min(1, light.rim));
    ctx.lineWidth = Math.max(1, H * 0.011);
    ctx.beginPath();
    ctx.moveTo(x + lightSide * shW * 0.6, shY - H * 0.008);
    ctx.lineTo(x + lightSide * shW * 0.92, shY + H * 0.02);
    ctx.lineTo(x + lightSide * shW * 0.8, waistY);
    ctx.lineTo(x + lightSide * hemW + swing * f, hemY);
    ctx.stroke();
  }
  if (!indoor) {
    // turned-up collar
    ctx.fillStyle = shade(top, 0.85);
    poly(ctx, [[x - shW * 0.62, shY + H * 0.01], [x - shW * 0.42, shY - H * 0.055], [x + shW * 0.42, shY - H * 0.055], [x + shW * 0.62, shY + H * 0.01], [x + f * shW * 0.1, shY + H * 0.06]]);
  }

  // ---- head ------------------------------------------------------------------------------
  ctx.fillStyle = shade(look.skin, 0.75);
  ctx.fillRect(x - headR * 0.38, hy + headR * 0.45, headR * 0.76, headR * 0.85);
  ctx.save();
  ctx.translate(hx, hy);
  ctx.scale(f, 1);
  const ls = lightSide * f; // light side in the head's own frame
  // skull and jaw
  ctx.fillStyle = shade(look.skin);
  ctx.beginPath();
  ctx.ellipse(0, 0 - headR * 0.05, headR * 0.86, headR * 0.95, 0, 0, Math.PI * 2);
  ctx.fill();
  poly(ctx, [
    [0 - headR * 0.55, 0 + headR * 0.3], [0 + headR * 0.62, 0 + headR * 0.3],
    [0 + headR * 0.55, 0 + headR * (look.female ? 0.85 : 0.95)], [0 + headR * 0.05, 0 + headR * (look.female ? 1.0 : 1.08)],
    [0 - headR * 0.45, 0 + headR * 0.75],
  ]);
  // nose
  poly(ctx, [[0 + headR * 0.72, 0 - headR * 0.18], [0 + headR * 1.06, 0 + headR * 0.28], [0 + headR * 0.72, 0 + headR * 0.36]]);
  // the shadow half of the face
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0 + headR * 0.1, headR * 1.1, headR * 1.15, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "rgba(20,10,6,0.28)";
  ctx.fillRect(ls > 0 ? -headR * 1.3 : headR * 0.2, 0 - headR * 1.3, headR * 1.1, headR * 2.6);
  ctx.restore();
  // brow, eye, mouth
  const ex = headR * 0.45, ey = -headR * 0.08;
  ctx.fillStyle = shade(look.hair, 0.8);
  ctx.fillRect(ex - headR * 0.2, ey - headR * 0.2, headR * 0.38, headR * 0.08);
  ctx.fillStyle = "rgba(240,232,220,0.9)";
  ctx.beginPath();
  ctx.ellipse(ex, ey, headR * 0.11, headR * 0.065, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgb(30,20,16)";
  ctx.beginPath();
  ctx.arc(ex + headR * 0.04, ey, headR * 0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = shade(mix(look.skin, [120, 50, 40], 0.5), 0.8);
  ctx.lineWidth = Math.max(1, headR * 0.08);
  ctx.beginPath();
  ctx.moveTo(0 + headR * 0.38, 0 + headR * 0.6);
  ctx.lineTo(0 + headR * 0.66, 0 + headR * 0.58);
  ctx.stroke();
  if (look.moustache) {
    ctx.fillStyle = shade(look.hair);
    ctx.fillRect(headR * 0.36, 0 + headR * 0.42, headR * 0.42, headR * 0.12);
  }
  if (look.glasses) {
    ctx.strokeStyle = "rgba(20,16,14,0.9)";
    ctx.lineWidth = Math.max(1, headR * 0.06);
    ctx.beginPath();
    ctx.ellipse(ex, ey, headR * 0.2, headR * 0.16, 0, 0, Math.PI * 2);
    ctx.moveTo(ex - headR * 0.2, ey);
    ctx.lineTo(0 - headR * 0.2, ey - headR * 0.05);
    ctx.stroke();
  }
  // ear
  ctx.fillStyle = shade(look.skin, 0.72);
  ctx.beginPath();
  ctx.ellipse(0 - headR * 0.18, 0 + headR * 0.08, headR * 0.15, headR * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  // hair
  ctx.fillStyle = shade(look.hair);
  ctx.beginPath();
  if (look.female) {
    // back and crown, a fringe at the forehead, falling to the collar behind
    ctx.ellipse(-headR * 0.15, -headR * 0.25, headR * 0.98, headR * 0.88, 0, Math.PI * 0.55, Math.PI * 1.92);
    ctx.lineTo(headR * 0.3, -headR * 0.42);
    ctx.lineTo(-headR * 0.3, -headR * 0.05);
    ctx.lineTo(-headR * 0.35, headR * 1.1);
    ctx.lineTo(-headR * 0.95, headR * 1.0);
  } else {
    ctx.ellipse(-headR * 0.15, -headR * 0.4, headR * 0.92, headR * 0.66, 0, Math.PI * 0.8, Math.PI * 1.93);
    ctx.lineTo(headR * 0.25, -headR * 0.55);
    ctx.lineTo(-headR * 0.45, -headR * 0.1);
    ctx.lineTo(-headR * 0.7, headR * 0.25);
  }
  ctx.fill();
  if (!look.female && !look.hat) {
    // a side parting and the hair swept over
    ctx.fillStyle = shade(look.hair, 1.25);
    poly(ctx, [[0 - headR * 0.6, 0 - headR * 0.75], [0 + headR * 0.75, 0 - headR * 0.65], [0 + headR * 0.2, 0 - headR * 0.95]]);
  }

  // hat
  if (look.hat === "fedora") {
    ctx.fillStyle = shade(look === DETECTIVE ? [96, 70, 48] : scale(look.coat, 0.7), 0.95);
    ctx.beginPath();
    ctx.ellipse(0 + headR * 0.15, 0 - headR * 0.62, headR * 1.75, headR * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    poly(ctx, [
      [0 - headR * 0.85, 0 - headR * 0.6], [0 - headR * 0.7, 0 - headR * 1.45], [0, 0 - headR * 1.32],
      [0 + headR * 0.75, 0 - headR * 1.45], [0 + headR * 0.9, 0 - headR * 0.6],
    ]);
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(0 - headR * 0.85, 0 - headR * 0.86, headR * 1.75, headR * 0.2);
  } else if (look.hat === "cap") {
    ctx.fillStyle = shade(scale(look.coat, 0.8));
    ctx.beginPath();
    ctx.ellipse(0, 0 - headR * 0.6, headR * 0.92, headR * 0.5, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(0 + 0, 0 - headR * 0.66, headR * 1.4, headR * 0.16);
  } else if (look.hat === "cloche") {
    ctx.fillStyle = shade(mix(look.coat, [120, 50, 60], 0.4));
    ctx.beginPath();
    ctx.ellipse(0, 0 - headR * 0.45, headR * 1.05, headR * 0.85, 0, Math.PI * 1.02, Math.PI * 1.98);
    ctx.fill();
  }

  ctx.restore();

  // near arm, in front
  if (!look.umbrella) drawArm(true);
  else {
    const ux = x + f * H * 0.06, uy = yb - H * 1.08;
    limb([[x, shY + armW * 0.5], [ux, yb - H * 0.72]], shade(look.coat, 0.9), armW);
    limb([[ux, yb - H * 0.7], [ux, uy]], "rgb(20,18,18)", Math.max(1, H * 0.01));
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
  const reach = sitting ? H * 0.32 : H * 0.18;
  return { x0: f > 0 ? x - H * 0.18 : x - reach, y0: look.umbrella ? yb - H * 1.25 : hy - headR * 1.5, x1: f > 0 ? x + reach : x + H * 0.18, y1: y };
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
