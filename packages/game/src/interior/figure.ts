import type { Person } from "@loose-ends/sim";
import { COAT_COLORS, hash01, mix, scale, type RGB } from "@loose-ends/render";

/**
 * A resident drawn in the flat, angular style of apartment.png and bar.png: proportions
 * from their height and build, clothes from their description (a coat and hat when out,
 * shirtsleeves and braces or a dress at home), two tones per surface with angular fold
 * lines, ink outlines, and a face of a few planes. Facing turns the head and body a little.
 */

export interface FigureOpts {
  person: Person;
  /** Screen point under the feet (or under the hips' middle when seated), and px per metre. */
  x: number;
  y: number;
  s: number;
  pose: "stand" | "sit" | "work";
  facing: 1 | -1;
  /** At home: shirtsleeves or a house dress; out: coat and hat. */
  atHome: boolean;
  asleep: boolean;
  /** Height of the seat (m) when seated. */
  seatZ: number;
  /** Seen from behind (sitting at a bar with their back to us, as in bar.png). */
  back?: boolean;
  /** Which side the light comes from: -1 left, 1 right. */
  lightSide: number;
  /** Colour as lit where the figure stands. */
  tone: (c: RGB) => RGB;
  rim: RGB | null;
  detail: boolean;
}

export interface FigureResult { outline: [number, number][][]; top: number; x0: number; x1: number; bottom: number }

const SKIN: RGB[] = [[222, 178, 142], [204, 158, 122], [178, 128, 94], [132, 90, 64], [232, 192, 160]];
const HAIR: Record<string, RGB> = {
  black: [28, 24, 22], brown: [78, 52, 34], "dark brown": [52, 36, 26], "light brown": [126, 92, 60], auburn: [130, 60, 36],
  red: [156, 66, 36], blond: [202, 166, 104], blonde: [202, 166, 104], fair: [208, 180, 124], grey: [154, 152, 150], gray: [154, 152, 150],
  white: [214, 212, 208], "salt and pepper": [112, 110, 108],
};

export function hairColour(hair: string): RGB {
  return HAIR[hair] ?? HAIR[hair.split(" ").pop() ?? ""] ?? [72, 50, 36];
}

export function drawFigure(ctx: CanvasRenderingContext2D, o: FigureOpts): FigureResult {
  const p = o.person, ap = p.appearance;
  const female = p.sex === "f";
  const Hh = ap.heightCm / 100;
  const h = Hh / 6.9; // head height: the references draw heads a little large
  const bk = ap.build === "slight" ? 0.9 : ap.build === "average" ? 1 : ap.build === "stocky" ? 1.1 : 1.2;
  const sw = (female ? 0.8 : 0.95) * h * bk; // half shoulder width
  const skin = SKIN[Math.floor(hash01(p.id, 91) * SKIN.length)]!;
  const hair = hairColour(ap.hair);
  const coat = COAT_COLORS[ap.coatColor] ?? [92, 90, 96];
  const shirt: RGB = ([[214, 206, 186], [186, 192, 200], [220, 214, 200], [196, 178, 150]] as RGB[])[Math.floor(hash01(p.id, 92) * 4)]!;
  const dress: RGB = mix(coat, ([[140, 50, 50], [60, 80, 110], [90, 100, 70], [120, 90, 120]] as RGB[])[Math.floor(hash01(p.id, 93) * 4)]!, 0.55);
  const trousers: RGB = ap.build === "heavy" && !o.atHome ? scale(coat, 0.55) : ([[44, 42, 46], [62, 56, 50], [50, 54, 64]] as RGB[])[Math.floor(hash01(p.id, 94) * 3)]!;
  const out = !o.atHome;
  const outline: [number, number][][] = [];
  const ink = "rgba(12,9,8,0.9)";
  const inkW = Math.max(0.8, o.s * 0.007);
  const turn = o.facing * 0.18;
  const ls = o.lightSide;

  // figure space: x right, y up from the floor, metres
  const sitting = o.pose === "sit";
  const lift = 0; // feet on the floor
  const hipY = sitting ? o.seatZ + 0.08 : Hh - 3.55 * h;
  const shoulderY = sitting ? hipY + 2.2 * h : Hh - 1.42 * h;
  const headTop = shoulderY + 1.42 * h;
  const F = (x: number, y: number): [number, number] => [o.x + x * o.s, o.y - (y + lift) * o.s];
  const T = (c: RGB) => {
    const t = o.tone(c);
    return `rgb(${t[0] | 0},${t[1] | 0},${t[2] | 0})`;
  };
  const shape = (pts: [number, number][], c: RGB, keep = true, stroke = true) => {
    const q = pts.map(([x, y]) => F(x, y));
    ctx.beginPath();
    q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = T(c);
    ctx.fill();
    if (stroke && o.detail) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = inkW;
      ctx.stroke();
    }
    if (keep) outline.push(q);
  };
  const shade = (pts: [number, number][], a = 0.28) => {
    const q = pts.map(([x, y]) => F(x, y));
    ctx.beginPath();
    q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = `rgba(10,6,10,${a})`;
    ctx.fill();
  };
  const line = (pts: [number, number][], c: string, w: number) => {
    const q = pts.map(([x, y]) => F(x, y));
    ctx.beginPath();
    q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = c;
    ctx.lineWidth = Math.max(0.8, w * o.s);
    ctx.stroke();
  };
  const shoe = (cx: number) => shape([[cx - 0.07, 0.07], [cx + 0.06, 0.08], [cx + 0.085, 0.02], [cx + 0.07, 0], [cx - 0.08, 0], [cx - 0.09, 0.03]], [26, 22, 20]);

  // ---- legs --------------------------------------------------------------------------------
  const legGap = sw * 0.42;
  const coatHem = out ? (female ? Hh * 0.3 : Hh * 0.27) : 0;
  if (sitting && o.back) {
    // from behind on a bar stool: calves hanging to the foot rail, heels showing
    for (const sd of [-1, 1]) {
      const kx = sd * legGap * 1.1;
      shape([[kx - sw * 0.2, o.seatZ], [kx + sw * 0.2, o.seatZ], [kx + sw * 0.14, 0.34], [kx - sw * 0.13, 0.34]], female ? skin : trousers);
      shape([[kx - 0.05, 0.36], [kx + 0.05, 0.36], [kx + 0.05, 0.28], [kx - 0.05, 0.28]], [26, 22, 20]);
    }
  } else if (sitting) {
    // the lap: thighs come toward us, so the knees sit lower in the picture than the hips;
    // their top faces catch the light. Shins drop to the floor.
    const kneeY = o.seatZ - 0.16, kneeX = legGap * 1.0;
    const lapC = female && !out ? dress : out ? coat : trousers;
    for (const sd of [-1, 1]) {
      shape([[sd * 0.01, hipY], [sd * (legGap + sw * 0.4), hipY], [sd * (kneeX + sw * 0.36), kneeY + 0.06], [sd * (kneeX + sw * 0.3), kneeY], [sd * (kneeX - sw * 0.3), kneeY], [sd * 0.01, kneeY + 0.06]], scale(lapC, 1.12));
      const shin = female ? skin : trousers;
      shape([[sd * (kneeX - sw * 0.27), kneeY + 0.01], [sd * (kneeX + sw * 0.27), kneeY + 0.01], [sd * (kneeX + sw * 0.18), 0.08], [sd * (kneeX - sw * 0.16), 0.08]], shin);
      if (sd === -ls) shade([[sd * (kneeX - sw * 0.27), kneeY], [sd * kneeX, kneeY], [sd * kneeX, 0.08], [sd * (kneeX - sw * 0.16), 0.08]], 0.2);
      shoe(sd * kneeX);
    }
  } else if (!(out && coatHem < 0.1)) {
    for (const sd of [-1, 1]) {
      const hx = sd * legGap, ax = sd * legGap * 0.86;
      if (female && !out) {
        // calves below the hem
        shape([[ax - 0.06, Hh * 0.29], [ax + 0.062, Hh * 0.29], [ax + 0.055, Hh * 0.17], [ax + 0.035, 0.07], [ax - 0.03, 0.07], [ax - 0.05, Hh * 0.17]], skin);
      } else if (female) {
        shape([[ax - 0.055, coatHem + 0.02], [ax + 0.058, coatHem + 0.02], [ax + 0.05, Hh * 0.15], [ax + 0.033, 0.07], [ax - 0.03, 0.07], [ax - 0.047, Hh * 0.15]], skin);
      } else {
        shape([[sd * 0.015, hipY - 0.02], [hx + sd * sw * 0.36, hipY], [ax + sd * sw * 0.2, 0.07], [ax - sd * sw * 0.18, 0.07]], trousers);
        // crease and the shadow side of each leg
        line([[hx * 0.98, hipY - 0.15], [ax, 0.1]], "rgba(0,0,0,0.25)", 0.006);
        if (sd === -ls) shade([[sd * 0.015, hipY - 0.02], [hx, hipY], [ax, 0.07], [ax - sd * sw * 0.18, 0.07]], 0.22);
      }
      shoe(ax);
    }
  }

  // ---- body ------------------------------------------------------------------------------
  const chestY = shoulderY - 0.55 * h, waistY = shoulderY - 1.55 * h;
  const waistW = sw * (female ? 0.7 : ap.build === "heavy" ? 0.98 : 0.82);
  const hem = sitting ? hipY - 0.04 : out ? coatHem : female ? Hh * 0.29 : hipY - 0.03;
  const hemW = sitting ? sw * 0.98 : out ? sw * (female ? 1.05 : 0.98) : female ? sw * 1.05 : sw * 0.86;
  const bodyC: RGB = out ? coat : female ? dress : shirt;
  const neckW = 0.17 * h;
  const torso: [number, number][] = [
    [-neckW - 0.02, shoulderY + 0.03], [-sw * 0.9, shoulderY - 0.03], [-sw, chestY], [-waistW, waistY],
    [-hemW, hem], [hemW, hem], [waistW, waistY], [sw, chestY], [sw * 0.9, shoulderY - 0.03], [neckW + 0.02, shoulderY + 0.03],
  ];
  if (!out && !female && !sitting) {
    // trousers up to the waist under the shirt
    shape([[-waistW, waistY + 0.02], [waistW, waistY + 0.02], [waistW * 1.02, hipY - 0.03], [-waistW * 1.02, hipY - 0.03]], trousers);
  }
  // the neck goes behind the collar
  const neckTop = shoulderY + 0.42 * h;
  shape([[-neckW, shoulderY - 0.02], [neckW, shoulderY - 0.02], [neckW * 0.95, neckTop], [-neckW * 0.95, neckTop]], scale(skin, 0.85), true, false);
  shade([[-neckW, shoulderY - 0.02], [neckW, shoulderY - 0.02], [neckW * 0.95, neckTop - 0.1 * h], [-neckW * 0.95, neckTop - 0.1 * h]], 0.35);
  shape(torso, bodyC);
  // shadow side plane with angular folds
  shade([[-ls * (neckW + 0.02), shoulderY + 0.03], [-ls * sw * 0.9, shoulderY - 0.03], [-ls * sw, chestY], [-ls * waistW, waistY], [-ls * hemW, hem], [-ls * hemW * 0.25, hem], [-ls * waistW * 0.2, waistY], [-ls * sw * 0.35, chestY]], 0.3);
  if (o.detail) {
    const fold = "rgba(0,0,0,0.3)";
    line([[ls * sw * 0.55, chestY - 0.05], [ls * waistW * 0.45, waistY + 0.05]], fold, 0.006);
    if (!sitting && hem < waistY - 0.2) {
      line([[ls * waistW * 0.5, waistY - 0.05], [ls * hemW * 0.62, hem + 0.03]], fold, 0.006);
      line([[-ls * waistW * 0.3, waistY - 0.1], [-ls * hemW * 0.4, hem + 0.05]], fold, 0.006);
    }
  }
  if (out) {
    // lapels and collar, a belt and buttons on a coat
    const lap = scale(bodyC, 0.82);
    shape([[-neckW, shoulderY + 0.02], [-sw * 0.5, shoulderY - 0.02], [-sw * 0.12, chestY - 0.12], [0, chestY - 0.2]], lap, false);
    shape([[neckW, shoulderY + 0.02], [sw * 0.5, shoulderY - 0.02], [sw * 0.12, chestY - 0.12], [0, chestY - 0.2]], lap, false);
    if (!female) shape([[-0.035, shoulderY + 0.02], [0.035, shoulderY + 0.02], [0.03, chestY - 0.16], [0, chestY - 0.2], [-0.03, chestY - 0.16]], ([[120, 40, 40], [50, 60, 90], [90, 80, 60]] as RGB[])[Math.floor(hash01(p.id, 95) * 3)]!, false);
    if (!sitting) {
      line([[0.02, chestY - 0.2], [0.04, hem + 0.02]], "rgba(0,0,0,0.45)", 0.006);
      if (/trench|belt|mac|rain/.test(ap.coat) || hash01(p.id, 96) < 0.4) shape([[-waistW - 0.01, waistY + 0.04], [waistW + 0.01, waistY + 0.04], [waistW + 0.01, waistY - 0.02], [-waistW - 0.01, waistY - 0.02]], scale(bodyC, 0.7), false);
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      for (const by of [chestY - 0.28, chestY - 0.5]) for (const bx of [-0.06, 0.1]) {
        const q = F(bx, by);
        ctx.beginPath();
        ctx.arc(q[0], q[1], Math.max(1, o.s * 0.009), 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (!female) {
    // braces and a tie, as in apartment.png
    shape([[-0.035, shoulderY + 0.02], [0.035, shoulderY + 0.02], [0.028, waistY + 0.12], [0, waistY + 0.06], [-0.028, waistY + 0.12]], ([[90, 40, 40], [40, 46, 60], [70, 60, 44]] as RGB[])[Math.floor(hash01(p.id, 95) * 3)]!, false);
    line([[-sw * 0.48, shoulderY - 0.02], [-waistW * 0.55, sitting ? hipY : waistY - 0.08]], T([36, 30, 26]), 0.022);
    line([[sw * 0.48, shoulderY - 0.02], [waistW * 0.55, sitting ? hipY : waistY - 0.08]], T([36, 30, 26]), 0.022);
    shape([[-neckW - 0.015, shoulderY + 0.04], [-0.005, shoulderY - 0.04], [-0.06, shoulderY - 0.01]], scale(shirt, 0.9), false);
    shape([[neckW + 0.015, shoulderY + 0.04], [0.005, shoulderY - 0.04], [0.06, shoulderY - 0.01]], scale(shirt, 0.9), false);
  } else {
    // a dress: a waist seam and a neckline
    line([[-waistW, waistY], [waistW, waistY]], "rgba(0,0,0,0.35)", 0.006);
    shape([[-0.06, shoulderY + 0.02], [0.06, shoulderY + 0.02], [0, shoulderY - 0.1]], skin, false);
  }

  // ---- arms --------------------------------------------------------------------------------
  const sleeve = bodyC;
  const rolled = !out && !female;
  for (const sd of [-1, 1]) {
    const sh: [number, number] = [sd * sw * 0.92, shoulderY - 0.06];
    let el: [number, number], wr: [number, number];
    if (sitting) (el = [sd * sw * 1.08, hipY + 0.12]), (wr = [sd * sw * 0.45, hipY - 0.08]);
    else if (o.pose === "work") (el = [sd * sw * 1.08, waistY + 0.05]), (wr = [sd * sw * 0.6, waistY + 0.12]);
    else if (out && hash01(p.id, sd, 97) < 0.45) (el = [sd * sw * 1.06, waistY + 0.04]), (wr = [sd * sw * 0.86, waistY - 0.14]); // hand in pocket
    else (el = [sd * sw * 1.04, waistY + 0.04]), (wr = [sd * sw * 0.98, hipY - 0.12]);
    const uw = 0.15 * h, fw = 0.12 * h;
    if (o.back) {
      // arms forward on the bar: only the upper arms show
      shape([[sh[0] - sd * uw, sh[1] + 0.02], [sh[0] + sd * uw * 0.9, sh[1] - 0.02], [sd * sw * 1.02, waistY + 0.2], [sd * sw * 0.7, waistY + 0.2]], sleeve);
      continue;
    }
    shape([[sh[0] - sd * uw, sh[1] + 0.02], [sh[0] + sd * uw * 0.9, sh[1] - 0.02], [el[0] + sd * uw * 0.9, el[1]], [el[0] - sd * uw * 0.9, el[1]]], sleeve);
    const fore = rolled && hash01(p.id, 98) < 0.6 ? skin : sleeve;
    shape([[el[0] - sd * fw, el[1] + 0.02], [el[0] + sd * fw, el[1] + 0.02], [wr[0] + sd * fw * 0.8, wr[1]], [wr[0] - sd * fw * 0.8, wr[1]]], fore);
    if (sd === -ls) shade([[sh[0] + sd * uw * 0.9, sh[1] - 0.02], [el[0] + sd * uw * 0.9, el[1]], [wr[0] + sd * fw * 0.8, wr[1]], [wr[0], wr[1]], [el[0], el[1]]], 0.25);
    const pocket = out && !sitting && o.pose !== "work" && Math.abs(wr[1] - (waistY - 0.14)) < 0.01;
    if (!pocket) shape([[wr[0] - sd * fw * 0.9, wr[1] + 0.01], [wr[0] + sd * fw, wr[1] + 0.01], [wr[0] + sd * fw * 0.9, wr[1] - 0.09], [wr[0] + sd * 0.005, wr[1] - 0.12], [wr[0] - sd * fw * 0.8, wr[1] - 0.08]], skin);
  }

  // ---- head ----------------------------------------------------------------------------------
  const cx = turn * h * 0.25, chin = headTop - h, hw = (female ? 0.36 : 0.39) * h;
  const jaw = female ? 0.62 : 0.8, chinW = female ? 0.14 : 0.3;
  // ears
  for (const sd of [-1, 1]) shape([[cx + sd * hw * 0.95, headTop - 0.42 * h], [cx + sd * hw * 1.18, headTop - 0.46 * h], [cx + sd * hw * 1.12, headTop - 0.64 * h], [cx + sd * hw * 0.92, headTop - 0.66 * h]], scale(skin, 0.92), false);
  const face: [number, number][] = [
    [cx - hw * 0.92, headTop - 0.16 * h], [cx - hw * 0.5, headTop - 0.02 * h], [cx + hw * 0.5, headTop - 0.02 * h], [cx + hw * 0.92, headTop - 0.16 * h],
    [cx + hw, headTop - 0.5 * h], [cx + hw * jaw, chin + 0.24 * h], [cx + hw * chinW + turn * hw * 0.3, chin], [cx - hw * chinW + turn * hw * 0.3, chin], [cx - hw * jaw, chin + 0.24 * h], [cx - hw, headTop - 0.5 * h],
  ];
  shape(face, skin);
  if (o.back) {
    // the back of the head: hair over it all, or the hat's crown
    if (!(ap.hat && !o.atHome)) shape(face.map(([x, y]) => [x * 1.02, y + 0.01] as [number, number]), ap.hair === "bald" ? scale(skin, 0.9) : hair);
  }
  // the face's shadow plane: cheek and jaw on the side away from the light
  const fs = -ls;
  shade([[cx + fs * hw, headTop - 0.45 * h], [cx + fs * hw * 0.35, headTop - 0.52 * h], [cx + fs * hw * 0.2, chin + 0.3 * h], [cx + fs * hw * chinW, chin], [cx + fs * hw * jaw, chin + 0.24 * h]], 0.28);
  shade([[cx - hw * jaw, chin + 0.22 * h], [cx + hw * jaw, chin + 0.22 * h], [cx + hw * chinW, chin], [cx - hw * chinW, chin]], 0.12);
  if (o.detail && o.s > 90 && !o.back) {
    const fx = cx + turn * hw * 0.55;
    const eyeY = headTop - 0.47 * h, ex = hw * 0.42;
    // brows
    for (const sd of [-1, 1]) line([[fx + sd * ex - hw * 0.22, eyeY + 0.1 * h], [fx + sd * ex + sd * hw * 0.02, eyeY + 0.15 * h], [fx + sd * ex + sd * hw * 0.24, eyeY + 0.1 * h]], T(scale(hair, 0.7)), 0.012);
    // eyes: whites, iris, lid
    for (const sd of [-1, 1]) {
      const ecx = fx + sd * ex;
      if (o.asleep) {
        line([[ecx - hw * 0.17, eyeY], [ecx + hw * 0.17, eyeY - 0.01 * h]], "rgba(30,20,16,0.9)", 0.006);
        continue;
      }
      shape([[ecx - hw * 0.19, eyeY], [ecx - hw * 0.05, eyeY + 0.055 * h], [ecx + hw * 0.15, eyeY + 0.04 * h], [ecx + hw * 0.2, eyeY - 0.005 * h], [ecx + hw * 0.05, eyeY - 0.045 * h], [ecx - hw * 0.1, eyeY - 0.035 * h]], [226, 220, 206], false, false);
      const ir = F(ecx + turn * hw * 0.12, eyeY + 0.005 * h);
      ctx.fillStyle = "rgb(30,22,18)";
      ctx.beginPath();
      ctx.arc(ir[0], ir[1], Math.max(1, hw * 0.085 * o.s), 0, Math.PI * 2);
      ctx.fill();
      line([[ecx - hw * 0.21, eyeY + 0.005 * h], [ecx - hw * 0.05, eyeY + 0.06 * h], [ecx + hw * 0.18, eyeY + 0.04 * h]], "rgba(24,16,12,0.95)", 0.007);
    }
    // nose: the shadow side of the bridge and a nostril
    const nt = headTop - 0.72 * h;
    shade([[fx + fs * hw * 0.03, eyeY - 0.02 * h], [fx + fs * hw * 0.16, nt + 0.02 * h], [fx + fs * hw * 0.2, nt - 0.02 * h], [fx, nt - 0.03 * h]], 0.35);
    line([[fx - hw * 0.12, nt - 0.02 * h], [fx + hw * 0.02, nt - 0.05 * h], [fx + hw * 0.14, nt - 0.02 * h]], "rgba(60,30,24,0.8)", 0.006);
    // mouth: a dark line and the lower lip catching light
    const my = headTop - 0.84 * h;
    if (ap.moustache && !female) shape([[fx - hw * 0.34, my + 0.06 * h], [fx + hw * 0.34, my + 0.06 * h], [fx + hw * 0.28, my + 0.015 * h], [fx - hw * 0.28, my + 0.015 * h]], scale(hair, 0.85), false, false);
    line([[fx - hw * 0.26, my], [fx - hw * 0.05, my - 0.012 * h], [fx + hw * 0.26, my]], female ? "rgba(140,40,44,0.95)" : "rgba(80,34,30,0.9)", female ? 0.012 : 0.008);
    shape([[fx - hw * 0.16, my - 0.02 * h], [fx + hw * 0.16, my - 0.02 * h], [fx + hw * 0.08, my - 0.06 * h], [fx - hw * 0.08, my - 0.06 * h]], female ? [180, 80, 80] : scale(skin, 1.08), false, false);
    if (ap.glasses) {
      ctx.strokeStyle = "rgba(20,16,14,0.95)";
      ctx.lineWidth = Math.max(1, o.s * 0.006);
      for (const sd of [-1, 1]) {
        const a = F(fx + sd * ex - hw * 0.24, eyeY + 0.09 * h), b = F(fx + sd * ex + hw * 0.24, eyeY - 0.08 * h);
        ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      }
    }
  }

  // ---- hair, or a hat when out -----------------------------------------------------------------
  const hatOn = !!ap.hat && out && o.pose !== "work";
  const ht = headTop;
  if (hatOn) {
    const hatC = scale(coat, 0.55);
    const cap = /cap/.test(ap.hat!);
    if (!cap) {
      shape([[cx - hw * 1.75, ht - 0.12 * h], [cx - hw * 1.1, ht - 0.05 * h], [cx + hw * 1.1, ht - 0.05 * h], [cx + hw * 1.75, ht - 0.12 * h], [cx + hw * 1.6, ht - 0.03 * h], [cx - hw * 1.6, ht - 0.03 * h]], scale(hatC, 0.9));
      shape([[cx - hw * 0.95, ht - 0.07 * h], [cx - hw * 0.85, ht + 0.42 * h], [cx - hw * 0.2, ht + 0.5 * h], [cx, ht + 0.42 * h], [cx + hw * 0.2, ht + 0.5 * h], [cx + hw * 0.85, ht + 0.42 * h], [cx + hw * 0.95, ht - 0.07 * h]], hatC);
      shape([[cx - hw * 0.95, ht - 0.07 * h], [cx + hw * 0.95, ht - 0.07 * h], [cx + hw * 0.92, ht + 0.06 * h], [cx - hw * 0.92, ht + 0.06 * h]], [28, 24, 22], false);
      shade([[cx + fs * hw * 0.95, ht - 0.07 * h], [cx + fs * hw * 0.2, ht - 0.07 * h], [cx + fs * hw * 0.2, ht + 0.5 * h], [cx + fs * hw * 0.85, ht + 0.42 * h]], 0.25);
      // the brim's shadow over the eyes
      shade([[cx - hw * 0.95, ht - 0.07 * h], [cx + hw * 0.95, ht - 0.07 * h], [cx + hw * 0.95, ht - 0.3 * h], [cx - hw * 0.95, ht - 0.3 * h]], 0.3);
    } else {
      shape([[cx - hw * 1.05, ht - 0.12 * h], [cx - hw * 0.9, ht + 0.18 * h], [cx + hw * 0.7, ht + 0.22 * h], [cx + hw * 1.4, ht - 0.05 * h], [cx + hw * 1.05, ht - 0.14 * h]], hatC);
    }
  } else if (ap.hair !== "bald") {
    if (female) {
      const wave = hash01(p.id, 99) < 0.5;
      shape([
        [cx - hw * 1.12, headTop - 0.9 * h], [cx - hw * 1.18, headTop - 0.35 * h], [cx - hw * 0.85, headTop + 0.06 * h], [cx - hw * 0.1, headTop + 0.1 * h], [cx + hw * 0.7, headTop + 0.05 * h],
        [cx + hw * 1.15, headTop - 0.3 * h], [cx + hw * 1.12, headTop - 0.9 * h], [cx + hw * (wave ? 0.85 : 0.95), headTop - 0.95 * h], [cx + hw * 0.92, headTop - 0.4 * h], [cx + hw * 0.4, headTop - 0.12 * h],
        [cx - hw * 0.35, headTop - 0.2 * h], [cx - hw * 0.92, headTop - 0.42 * h], [cx - hw * (wave ? 0.85 : 0.95), headTop - 0.95 * h],
      ], hair);
      line([[cx - hw * 0.1, headTop + 0.08 * h], [cx - hw * 0.5, headTop - 0.15 * h]], "rgba(0,0,0,0.3)", 0.006);
    } else {
      const part = hash01(p.id, 99) < 0.5 ? -1 : 1;
      shape([
        [cx - hw * 1.0, headTop - 0.42 * h], [cx - hw * 1.02, headTop - 0.12 * h], [cx - hw * 0.6, headTop + 0.06 * h], [cx + part * hw * 0.3, headTop + 0.1 * h], [cx + hw * 0.75, headTop + 0.04 * h],
        [cx + hw * 1.02, headTop - 0.14 * h], [cx + hw * 1.0, headTop - 0.42 * h], [cx + hw * 0.88, headTop - 0.22 * h], [cx + part * hw * 0.35, headTop - 0.1 * h], [cx - hw * 0.88, headTop - 0.22 * h],
      ], hair);
      line([[cx + part * hw * 0.3, headTop + 0.1 * h], [cx + part * hw * 0.45, headTop - 0.05 * h]], "rgba(0,0,0,0.4)", 0.006);
    }
  }

  // ---- rim light from the lamp side --------------------------------------------------------------
  if (o.rim && o.detail) {
    const c = `rgba(${o.rim[0]},${o.rim[1]},${o.rim[2]},0.55)`;
    line([[ls * (sw * 0.9), shoulderY - 0.03], [ls * sw, chestY], [ls * waistW, waistY], [ls * hemW, hem]], c, 0.008);
    line([[cx + ls * hw * 0.92, headTop - 0.16 * h], [cx + ls * hw, headTop - 0.5 * h], [cx + ls * hw * jaw, chin + 0.24 * h]], c, 0.007);
  }

  const top = F(0, headTop + (hatOn ? 0.5 * h : 0.12 * h))[1];
  return { outline, top, x0: F(-sw * 1.25, 0)[0], x1: F(sw * 1.25, 0)[0], bottom: F(0, 0)[1] };
}
