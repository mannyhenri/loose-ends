import type { Person } from "@loose-ends/sim";
import { add, COAT_COLORS, hash01, mix, PALETTE, rgb, scale, type RGB } from "@loose-ends/render";
import type { Decor, Furn, Opening, Pose, RoomLayout } from "./layout";

/**
 * Paints a room side-on, as in apartment.png / bar.png / office.png: a back wall, floor,
 * ceiling and side walls in one-point perspective, furniture built from flat-shaded boxes
 * with ink outlines, the room's own lamps (or the street's light through the window when
 * they are off), and the people the simulation has there. Works at any size, so the same
 * painter draws a full-screen room and a small cell of a building cut-away.
 */

export interface RoomScene {
  layout: RoomLayout;
  lit: boolean;
  /** 0 day … 1 night, outside. */
  night: number;
  skyTop: RGB;
  skyLow: RGB;
  rain: number;
  fog: number;
  /** A lit neon sign close outside, seen through the window. */
  neon: RGB | null;
  /** Street lamps on outside. */
  lamps: boolean;
  time: number;
  people: { pose: Pose; person: Person; activity: string; asleep: boolean; indoorsAtHome: boolean }[];
  hover: number | null;
  /** 0 a small cell, 1 medium, 2 full screen. */
  detail: 0 | 1 | 2;
  seed: number;
}

export interface PaintResult { hits: { person: number; x0: number; y0: number; x1: number; y1: number }[] }

const EYE = 1.6;
const ROW_D: Record<string, number> = { back: 0.04, mid: 1.3, front: 2.5 };
const DEPTH: Partial<Record<Furn["kind"], number>> = {
  bed: 1.0, nightstand: 0.42, wardrobe: 0.6, dresser: 0.5, chair: 0.45, armchair: 0.8, sofa: 0.85, sidetable: 0.42, radio: 0.4,
  bookcase: 0.35, coffeetable: 0.55, stove: 0.6, sink: 0.6, icebox: 0.6, table: 0.8, tub: 0.75, basin: 0.45, toilet: 0.6,
  stairs: 1.0, coatrack: 0.4, mailboxes: 0.25, bench: 0.45, desk: 0.75, deskchair: 0.5, filing: 0.6, counter: 0.7, shelves: 0.4,
  register: 0.4, crates: 0.8, barrels: 0.7, bar: 0.7, stool: 0.4, roundtable: 0.9, piano: 0.6, booth: 0.7, machine: 1.0,
  workbench: 0.8, switchboard: 0.5, vaultdoor: 0.3, lockers: 0.45, press: 1.2, cell: 1.2, plant: 0.45, radiator: 0.2,
  suitcase: 0.4, keyboard: 0.15, grille: 0.7, stage: 1.6, trunk: 0.5,
};
const WOOD: RGB[] = [[96, 62, 40], [78, 52, 36], [112, 76, 48], [64, 44, 34]];
const SKIN: RGB[] = [[214, 170, 136], [196, 150, 116], [168, 120, 88], [122, 84, 60], [226, 186, 152]];
const HAIR: Record<string, RGB> = {
  black: [26, 22, 20], brown: [74, 50, 34], "dark brown": [50, 34, 24], "light brown": [120, 88, 58], auburn: [124, 58, 36],
  red: [150, 64, 36], blond: [196, 162, 102], blonde: [196, 162, 102], fair: [204, 176, 120], grey: [150, 150, 150], gray: [150, 150, 150],
  white: [210, 208, 204], bald: [196, 150, 116], "salt and pepper": [110, 108, 106],
};

export function paintRoom(ctx: CanvasRenderingContext2D, rx: number, ry: number, rw: number, rh: number, sc: RoomScene): PaintResult {
  const L = sc.layout;
  const hits: PaintResult["hits"] = [];
  // fit the back wall: leave room for floor and walls in perspective
  const k = Math.min((rw * 0.8) / L.width, (rh * 0.6) / L.height);
  const cx = rx + rw / 2;
  const backW = L.width * k;
  const bx0 = cx - backW / 2;
  const yb = ry + rh * 0.08 + L.height * k + (rh * 0.6 - L.height * k) * 0.55;
  const vpY = yb - EYE * k;
  const sb = (ry + rh - vpY) / (EYE * k); // scale where the floor meets the bottom edge
  const Dc = (4.6 * sb) / Math.max(0.05, sb - 1); // camera distance from the back wall
  const P = (X: number, Z: number, D: number): [number, number] => {
    const s = Dc / Math.max(0.3, Dc - D);
    return [cx + (X - L.width / 2) * k * s, vpY + (EYE - Z) * k * s];
  };
  const S = (D: number) => (Dc / Math.max(0.3, Dc - D)) * k; // px per metre at depth D
  const fine = sc.detail >= 1;
  const ink = "rgba(10,8,8,0.85)";
  const inkW = Math.max(0.6, k * 0.018);

  // ---- light ------------------------------------------------------------------------
  // amount of light at a point along the wall: lamps when on, else the window's glow
  const windows = L.openings.filter((o) => o.kind === "window");
  const outsideGlow = sc.night > 0.5 ? (sc.neon ? 0.3 : sc.lamps ? 0.22 : 0.12) : 0.55 + 0.35 * (1 - sc.fog / 100);
  const lightAt = (X: number): number => {
    let v = 0;
    if (sc.lit) for (const l of L.lamps) v = Math.max(v, Math.exp(-(((X - l.x) / 3.2) ** 2)));
    for (const w of windows) v = Math.max(v, outsideGlow * Math.exp(-(((X - w.x) / 2.6) ** 2)));
    // lit rooms keep deep shadow between the lamps, as in the references
    return sc.lit ? 0.3 + 0.78 * v : 0.3 + 0.75 * v;
  };
  const warm: RGB = sc.lit ? [255, 196, 130] : sc.night > 0.5 ? (sc.neon ? mix(sc.neon, [120, 140, 190], 0.5) : [120, 140, 190]) : [210, 214, 220];
  const tone = (c: RGB, X: number, extra = 1): RGB => {
    const l = Math.min(1.15, lightAt(X) * extra);
    const tinted = mix(c, mix(c, warm, 0.5), sc.lit ? 0.35 : 0.25);
    const lit = scale(tinted, 0.25 + 0.95 * l);
    return mix(lit, [14, 16, 26], (1 - l) * (sc.lit ? 0.35 : 0.6));
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(rx, ry, rw, rh);
  ctx.clip();
  ctx.lineJoin = "round";

  // ---- shell: ceiling, side walls, back wall, floor ------------------------------------
  const Dmax = Dc - 0.3;
  const far = (X: number, Z: number) => P(X, Z, Math.min(Dmax, 5.5));
  const poly = (pts: [number, number][], fill: string, stroke = false) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = inkW;
      ctx.stroke();
    }
  };
  ctx.fillStyle = rgb(tone(scale(L.wall.color, 0.5), L.width / 2, 0.6));
  ctx.fillRect(rx, ry, rw, rh);
  const wallTone = (X: number, side = 1) => tone(scale(L.wall.color, side), X);
  // ceiling
  poly([P(0, L.height, 0), P(L.width, L.height, 0), far(L.width, L.height), far(0, L.height)], rgb(scale(tone([70, 66, 62], L.width / 2, 0.8), 0.7)));
  // side walls
  poly([P(0, 0, 0), P(0, L.height, 0), far(0, L.height), far(0, 0)], rgb(wallTone(0.5, 0.72)));
  poly([P(L.width, 0, 0), P(L.width, L.height, 0), far(L.width, L.height), far(L.width, 0)], rgb(wallTone(L.width - 0.5, 0.62)));
  // back wall in vertical strips so the light falls across it
  const strips = fine ? Math.max(8, Math.round(L.width * 3)) : 6;
  for (let i = 0; i < strips; i++) {
    const x0 = (L.width * i) / strips, x1 = (L.width * (i + 1)) / strips + 0.01;
    poly([P(x0, 0, 0), P(x1, 0, 0), P(x1, L.height, 0), P(x0, L.height, 0)], rgb(wallTone((x0 + x1) / 2)));
  }
  if (fine) wallPattern();
  // skirting and picture rail
  band(0, 0.14, scale(L.wall.kind === "panel" ? WOOD[1]! : [60, 46, 38], 1));
  if (L.wall.kind === "paper" || L.wall.kind === "panel") band(L.height - 0.5, L.height - 0.44, scale(L.wall.color, 0.7));
  if (L.wall.kind === "panel") band(1.0, 1.06, scale(WOOD[2]!, 1));
  // floor
  floorPaint();

  // ---- back wall: windows, doors, decoration -----------------------------------------
  for (const o of L.openings) (o.kind === "window" ? drawWindow(o) : drawDoor(o));
  if (fine) for (const d of L.decor) drawDecor(d);

  // ---- furniture and people, far to near ----------------------------------------------
  type Item = { d: number; draw: () => void };
  const items: Item[] = [];
  const lying = sc.people.filter((p) => p.pose.kind === "lie");
  L.furniture.forEach((f) => items.push({ d: ROW_D[f.row]! + (DEPTH[f.kind] ?? 0.5), draw: () => drawFurn(f) }));
  for (const who of sc.people) {
    const { pose } = who;
    const f = pose.kind === "sit" || pose.kind === "lie" ? nearestSeatFurn(pose) : null;
    // drawn just after what they sit or lie on; their body stands at the seat's middle
    let d: number, gd: number;
    if (pose.kind === "lie" && f) (d = ROW_D[f.row]! + (DEPTH[f.kind] ?? 0.5) + 0.001), (gd = d);
    else if (pose.kind === "sit" && f) {
      const front = ROW_D[f.row]! + (DEPTH[f.kind] ?? 0.5);
      const atTable = f.kind === "table" || f.kind === "roundtable";
      if (f.kind === "desk") {
        // behind the desk, facing us, as in office.png: the desk hides their legs
        d = ROW_D[f.row]! - 0.01;
        gd = Math.max(0.3, ROW_D[f.row]! - 0.2);
      } else {
        d = front + 0.002;
        gd = atTable ? ROW_D[f.row]! + (DEPTH[f.kind] ?? 0.5) * 0.5 : ROW_D[f.row]! + (DEPTH[f.kind] ?? 0.5) * 0.45;
      }
    } else if (pose.kind === "work") (d = Math.max(0.6, ROW_D[pose.row === "back" ? "mid" : pose.row]! - 0.35)), (gd = d);
    else (d = ROW_D[pose.row]! + 0.6), (gd = d);
    items.push({ d, draw: () => drawPerson(who, gd, f) });
  }
  items.sort((a, b) => a.d - b.d);
  for (const it of items) it.draw();

  // ---- lamps and light --------------------------------------------------------------------
  for (const l of L.lamps) drawLamp(l);
  if (sc.lit) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const l of L.lamps) {
      const top = P(l.x, L.height - (l.kind === "chandelier" ? 0.9 : 0.75), 0.9);
      const fl = P(l.x, 0, 1.6);
      const r = S(1.6) * 2.6;
      // cone
      const g = ctx.createLinearGradient(top[0], top[1], fl[0], fl[1]);
      g.addColorStop(0, rgb([255, 200, 130], 0.2));
      g.addColorStop(1, rgb([255, 180, 110], 0.02));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(top[0] - S(0.9) * 0.18, top[1]);
      ctx.lineTo(top[0] + S(0.9) * 0.18, top[1]);
      ctx.lineTo(fl[0] + r * 0.6, fl[1]);
      ctx.lineTo(fl[0] - r * 0.6, fl[1]);
      ctx.closePath();
      ctx.fill();
      // glow round the bulb
      const gr = ctx.createRadialGradient(top[0], top[1], 0, top[0], top[1], S(0.9) * 1.4);
      gr.addColorStop(0, rgb([255, 214, 150], 0.5));
      gr.addColorStop(1, rgb([255, 190, 120], 0));
      ctx.fillStyle = gr;
      ctx.fillRect(top[0] - S(0.9) * 1.4, top[1] - S(0.9) * 1.4, S(0.9) * 2.8, S(0.9) * 2.8);
      // dust drifting in the cone
      if (sc.detail === 2) {
        ctx.fillStyle = rgb([255, 226, 180], 0.5);
        for (let i = 0; i < 40; i++) {
          const t = (hash01(i, l.x * 10, 1) + sc.time * (0.01 + 0.02 * hash01(i, 2))) % 1;
          const yy = top[1] + (fl[1] - top[1]) * t;
          const spread = (S(0.9) * 0.18 + (r * 0.6 - S(0.9) * 0.18) * t) * (hash01(i, 3) * 2 - 1) * 0.8;
          const xx = top[0] + (fl[0] - top[0]) * t + spread + Math.sin(sc.time * 0.7 + i) * 2;
          ctx.globalAlpha = 0.4 * Math.sin(t * Math.PI);
          ctx.fillRect(xx, yy, 1.4, 1.4);
        }
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  } else {
    // the window's light falls on the floor in a slanting patch, striped by the blinds
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const w of windows) {
      const col: RGB = sc.night > 0.5 ? (sc.neon ?? [150, 170, 220]) : [240, 236, 220];
      const a = sc.night > 0.5 ? (sc.neon ? 0.16 : 0.1) : 0.16;
      const bl = blindsOf(w);
      const steps = fine && bl ? 7 : 1;
      for (let i = 0; i < steps; i++) {
        const z0 = w.z0 + ((w.z1 - w.z0) * i) / steps, z1 = w.z0 + ((w.z1 - w.z0) * (i + 0.55)) / steps;
        const f0 = 0.6 + (w.z1 - z1) * 0.9, f1 = 0.6 + (w.z1 - z0) * 0.9;
        const q = [P(w.x - w.w / 2 + 0.3, 0, f0), P(w.x + w.w / 2 + 0.3, 0, f0), P(w.x + w.w / 2 + 0.6, 0, f1), P(w.x - w.w / 2 + 0.6, 0, f1)];
        poly(q, rgb(col, steps > 1 ? a : a * 0.6));
      }
    }
    ctx.restore();
  }
  // clutter on the floor of an untidy home
  if (fine && L.clutter > 0.55 && ["bedroom", "living", "kitchen"].includes(L.type)) {
    const n = Math.round((L.clutter - 0.5) * 10);
    for (let i = 0; i < n; i++) {
      const X = 0.4 + hash01(L.room, i, 71) * (L.width - 0.8), D = 1.0 + hash01(L.room, i, 72) * 1.8;
      const p = P(X, 0, D), s2 = S(D);
      ctx.fillStyle = rgb(tone([200, 190, 170], X));
      ctx.beginPath();
      ctx.moveTo(p[0] - s2 * 0.12, p[1]);
      ctx.lineTo(p[0] + s2 * 0.1, p[1] - s2 * 0.02);
      ctx.lineTo(p[0] + s2 * 0.13, p[1] + s2 * 0.05);
      ctx.lineTo(p[0] - s2 * 0.09, p[1] + s2 * 0.06);
      ctx.fill();
    }
  }
  ctx.restore();
  return { hits };

  // =========================================================================================

  function band(z0: number, z1: number, c: RGB): void {
    for (let i = 0; i < 6; i++) {
      const x0 = (L.width * i) / 6, x1 = (L.width * (i + 1)) / 6 + 0.01;
      poly([P(x0, z0, 0.01), P(x1, z0, 0.01), P(x1, z1, 0.01), P(x0, z1, 0.01)], rgb(tone(c, (x0 + x1) / 2)));
    }
  }

  function wallPattern(): void {
    const kind = L.wall.kind;
    ctx.save();
    ctx.beginPath();
    const a = P(0, 0, 0), b = P(L.width, L.height, 0);
    ctx.rect(a[0], b[1], b[0] - a[0], a[1] - b[1]);
    ctx.clip();
    if (kind === "paper") {
      // a small repeating motif, slightly darker than the paper
      const step = 0.45;
      for (let X = step / 2; X < L.width; X += step) {
        for (let Z = 0.4; Z < L.height - 0.5; Z += step * 1.2) {
          const off = (Math.round(Z / (step * 1.2)) % 2) * step / 2;
          const p = P(X + off, Z, 0);
          const s = k * 0.07;
          ctx.fillStyle = rgb(scale(wallTone(X + off), L.wall.pattern === 0 ? 0.86 : 1.1), 0.7);
          ctx.beginPath();
          if (L.wall.pattern % 2 === 0) {
            ctx.moveTo(p[0], p[1] - s);
            ctx.lineTo(p[0] + s * 0.6, p[1]);
            ctx.lineTo(p[0], p[1] + s);
            ctx.lineTo(p[0] - s * 0.6, p[1]);
          } else ctx.rect(p[0] - s * 0.1, p[1] - s, s * 0.2, s * 2);
          ctx.fill();
        }
      }
      // peeling in poor, untidy homes
      if (L.wall.worn > 0.4) {
        for (let i = 0; i < Math.round(L.wall.worn * 6); i++) {
          const X = hash01(L.room, i, 81) * L.width, Z = 0.6 + hash01(L.room, i, 82) * (L.height - 1.2);
          const p = P(X, Z, 0), s = k * (0.15 + 0.25 * hash01(L.room, i, 83));
          ctx.fillStyle = rgb(scale(wallTone(X), 1.35));
          ctx.beginPath();
          ctx.moveTo(p[0], p[1]);
          ctx.lineTo(p[0] + s * 0.7, p[1] - s * 0.3);
          ctx.lineTo(p[0] + s * 0.4, p[1] + s * 0.9);
          ctx.lineTo(p[0] - s * 0.2, p[1] + s * 0.5);
          ctx.fill();
        }
      }
    } else if (kind === "brick" || kind === "tile" || kind === "panel" || kind === "concrete") {
      const h = kind === "brick" ? 0.075 : kind === "tile" ? 0.15 : kind === "panel" ? 0.55 : 1.2;
      const w = kind === "brick" ? 0.22 : kind === "tile" ? 0.15 : kind === "panel" ? 0.9 : 1.2;
      ctx.strokeStyle = rgb(scale(wallTone(L.width / 2), kind === "tile" ? 0.8 : 0.7), 0.6);
      ctx.lineWidth = Math.max(0.5, k * 0.006);
      ctx.beginPath();
      const zTop = kind === "tile" ? Math.min(L.height, 1.5) : kind === "panel" ? 1.0 : L.height;
      for (let Z = 0; Z < zTop; Z += h) {
        const a2 = P(0, Z, 0), b2 = P(L.width, Z, 0);
        ctx.moveTo(a2[0], a2[1]);
        ctx.lineTo(b2[0], b2[1]);
        const row = Math.round(Z / h);
        for (let X = (row % 2) * w / 2; X < L.width; X += w) {
          const c = P(X, Z, 0), d = P(X, Math.min(zTop, Z + h), 0);
          ctx.moveTo(c[0], c[1]);
          ctx.lineTo(d[0], d[1]);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function floorPaint(): void {
    const base: RGB = L.floor === "boards" ? WOOD[Math.floor(hash01(L.room, 4) * WOOD.length)]! : L.floor === "tile" ? [120, 118, 110] : L.floor === "carpet" ? [96, 44, 40] : [80, 80, 82];
    const n = fine ? 10 : 3;
    for (let i = 0; i < n; i++) {
      const d0 = (Dmax * i) / n, d1 = (Dmax * (i + 1)) / n;
      poly([P(-2, 0, d0), P(L.width + 2, 0, d0), P(L.width + 2, 0, d1), P(-2, 0, d1)], rgb(tone(scale(base, 0.85 + 0.15 * (i / n)), L.width / 2, 0.85 + 0.3 * (i / n))));
    }
    // light pools on the floor under the lamps
    if (!fine) return;
    if (L.floor === "boards") {
      ctx.strokeStyle = rgb(scale(tone(base, L.width / 2), 0.6), 0.7);
      ctx.lineWidth = Math.max(0.5, k * 0.008);
      ctx.beginPath();
      for (let X = -2; X <= L.width + 2; X += 0.18) {
        const a = P(X, 0, 0), b = P(X, 0, Dmax);
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
    } else if (L.floor === "tile") {
      ctx.strokeStyle = rgb(scale(tone(base, L.width / 2), 0.7), 0.6);
      ctx.lineWidth = Math.max(0.5, k * 0.008);
      ctx.beginPath();
      for (let X = -2; X <= L.width + 2; X += 0.4) {
        const a = P(X, 0, 0), b = P(X, 0, Dmax);
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      for (let D = 0; D < Dmax; D += 0.4) {
        const a = P(-2, 0, D), b = P(L.width + 2, 0, D);
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
    } else if (L.floor === "carpet") {
      // a rug's border
      const r0 = 0.8, r1 = L.width - 0.8;
      poly([P(r0, 0.002, 0.9), P(r1, 0.002, 0.9), P(r1, 0.002, 3.0), P(r0, 0.002, 3.0)], rgb(tone([120, 70, 50], L.width / 2), 0.6));
    }
  }

  function blindsOf(o: Opening): boolean {
    return hash01(L.room, Math.round(o.x * 10), 21) < (L.type === "office" || L.type === "squadroom" ? 0.9 : 0.55);
  }

  function drawWindow(o: Opening): void {
    const x0 = o.x - o.w / 2, x1 = o.x + o.w / 2;
    const a = P(x0, o.z1, 0), b = P(x1, o.z0, 0);
    const W = b[0] - a[0], H = b[1] - a[1];
    // the view: sky, a skyline with lit windows, rain, a neon glow
    ctx.save();
    ctx.beginPath();
    ctx.rect(a[0], a[1], W, H);
    ctx.clip();
    const g = ctx.createLinearGradient(0, a[1], 0, b[1]);
    g.addColorStop(0, rgb(sc.skyTop));
    g.addColorStop(1, rgb(sc.skyLow));
    ctx.fillStyle = g;
    ctx.fillRect(a[0], a[1], W, H);
    const bld = mix(sc.skyTop, [10, 12, 20], 0.55 + 0.3 * sc.night);
    for (let i = 0; i < 6; i++) {
      const bw = W * (0.18 + 0.2 * hash01(L.room, o.x * 7, i));
      const bx = a[0] + W * hash01(L.room, o.x * 7, i, 2) - bw / 2;
      const bh = H * (0.3 + 0.55 * hash01(L.room, o.x * 7, i, 3));
      ctx.fillStyle = rgb(mix(bld, sc.skyLow, i < 3 ? 0.35 : 0.05));
      ctx.fillRect(bx, b[1] - bh, bw, bh);
      if (sc.night > 0.4) {
        ctx.fillStyle = rgb(PALETTE.amber, 0.85);
        const ws = Math.max(1, W * 0.035);
        for (let j = 0; j < 8; j++) {
          if (hash01(L.room, i, j, 5) > 0.35) continue;
          ctx.fillRect(bx + bw * (0.15 + 0.7 * hash01(i, j, 6)), b[1] - bh * (0.15 + 0.75 * hash01(i, j, 7)), ws, ws * 1.4);
        }
      }
    }
    if (sc.neon && sc.night > 0.4) {
      // the tube of a sign outside, as in apartment.png
      ctx.save();
      ctx.shadowColor = rgb(sc.neon);
      ctx.shadowBlur = W * 0.25;
      ctx.strokeStyle = rgb(mix(sc.neon, [255, 255, 255], 0.25));
      ctx.lineWidth = Math.max(1.5, W * 0.035);
      ctx.beginPath();
      const nx = a[0] + W * (0.62 + 0.2 * hash01(L.room, 33));
      ctx.moveTo(nx, a[1] - 2);
      ctx.lineTo(nx, a[1] + H * 0.7);
      ctx.quadraticCurveTo(nx, a[1] + H * 0.85, nx + W * 0.25, a[1] + H * 0.85);
      ctx.moveTo(nx + W * 0.08, a[1] - 2);
      ctx.lineTo(nx + W * 0.08, a[1] + H * 0.6);
      ctx.stroke();
      ctx.restore();
    }
    if (sc.rain > 0) {
      ctx.strokeStyle = rgb([180, 196, 220], 0.35);
      ctx.lineWidth = 1;
      ctx.beginPath();
      const n = Math.round(10 + sc.rain / 3);
      for (let i = 0; i < n; i++) {
        const t = (hash01(i, L.room, 9) + sc.time * (0.9 + 0.4 * hash01(i, 10))) % 1;
        const x = a[0] + W * hash01(i, 11, L.room), y = a[1] + (H + 20) * t - 10;
        ctx.moveTo(x, y);
        ctx.lineTo(x - W * 0.02, y + H * 0.08);
      }
      ctx.stroke();
    }
    if (sc.fog > 0) {
      ctx.fillStyle = rgb(sc.skyLow, Math.min(0.7, sc.fog / 120));
      ctx.fillRect(a[0], a[1], W, H);
    }
    // blinds, some half drawn and one slat torn in a poor home
    if (blindsOf(o) && fine) {
      const drop = 0.35 + 0.55 * hash01(L.room, o.x, 22);
      ctx.fillStyle = rgb(tone([150, 140, 118], o.x, 0.9));
      const slat = H / 18;
      for (let y = a[1]; y < a[1] + H * drop; y += slat) {
        const torn = L.means === "poor" && hash01(L.room, Math.round(y), 23) < 0.08;
        if (torn) {
          ctx.beginPath();
          ctx.moveTo(a[0], y);
          ctx.lineTo(a[0] + W * 0.45, y + slat * 1.6);
          ctx.lineTo(a[0] + W * 0.45, y + slat * 2.1);
          ctx.lineTo(a[0], y + slat * 0.55);
          ctx.fill();
        } else ctx.fillRect(a[0], y, W, slat * 0.55);
      }
    }
    ctx.restore();
    // frame, glazing bars, sill
    ctx.strokeStyle = rgb(tone([58, 50, 44], o.x));
    ctx.lineWidth = Math.max(1.5, k * 0.06);
    ctx.strokeRect(a[0], a[1], W, H);
    ctx.lineWidth = Math.max(1, k * 0.03);
    ctx.beginPath();
    ctx.moveTo(a[0] + W / 2, a[1]);
    ctx.lineTo(a[0] + W / 2, b[1]);
    ctx.moveTo(a[0], a[1] + H * 0.5);
    ctx.lineTo(b[0], a[1] + H * 0.5);
    ctx.stroke();
    const s0 = P(x0 - 0.08, o.z0, 0), s1 = P(x1 + 0.08, o.z0 - 0.06, 0.12);
    ctx.fillStyle = rgb(tone([120, 110, 96], o.x));
    ctx.fillRect(s0[0], s0[1], s1[0] - s0[0], s1[1] - s0[1]);
    // curtains in homes that can afford them
    if (fine && (L.means === "comfortable" || L.means === "rich") && ["bedroom", "living", "parlor", "guestroom"].includes(L.type)) {
      const cc: RGB = ([[120, 40, 40], [60, 72, 58], [130, 110, 80]] as RGB[])[Math.floor(hash01(L.room, 24) * 3)]!;
      for (const side of [-1, 1]) {
        const ex = side < 0 ? x0 : x1;
        poly([P(ex - side * 0.05, o.z1 + 0.2, 0.05), P(ex + side * 0.32, o.z1 + 0.2, 0.05), P(ex + side * 0.22, o.z0 - 0.3, 0.05), P(ex - side * 0.02, o.z0 - 0.3, 0.05)], rgb(tone(cc, o.x)), true);
      }
    }
  }

  function drawDoor(o: Opening): void {
    const x0 = o.x - o.w / 2, x1 = o.x + o.w / 2;
    const fr = P(x0 - 0.08, o.z1 + 0.1, 0), fb = P(x1 + 0.08, 0, 0);
    ctx.fillStyle = rgb(tone([70, 52, 40], o.x));
    ctx.fillRect(fr[0], fr[1], fb[0] - fr[0], fb[1] - fr[1]);
    const a = P(x0, o.z1, 0), b = P(x1, 0, 0);
    ctx.fillStyle = rgb(tone([96, 70, 50], o.x));
    ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    ctx.strokeStyle = ink;
    ctx.lineWidth = inkW;
    ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    if (fine) {
      // panels and a knob
      ctx.strokeStyle = rgb(tone([60, 44, 32], o.x));
      const W = b[0] - a[0], H = b[1] - a[1];
      ctx.strokeRect(a[0] + W * 0.15, a[1] + H * 0.08, W * 0.7, H * 0.36);
      ctx.strokeRect(a[0] + W * 0.15, a[1] + H * 0.52, W * 0.7, H * 0.4);
      ctx.fillStyle = rgb(tone([190, 160, 90], o.x));
      ctx.beginPath();
      ctx.arc(a[0] + W * 0.84, a[1] + H * 0.52, Math.max(1, W * 0.05), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawDecor(d: Decor): void {
    const a = P(d.x - d.w / 2, d.z1, 0.02), b = P(d.x + d.w / 2, d.z0, 0.02);
    const W = b[0] - a[0], H = b[1] - a[1];
    const t = (c: RGB) => rgb(tone(c, d.x));
    ctx.lineWidth = inkW;
    ctx.strokeStyle = ink;
    switch (d.kind) {
      case "picture": case "poster": {
        ctx.fillStyle = t(d.kind === "picture" ? [70, 52, 36] : [140, 120, 90]);
        ctx.fillRect(a[0], a[1], W, H);
        ctx.fillStyle = t(d.kind === "picture" ? [150, 140, 116] : [170, 60, 50]);
        ctx.fillRect(a[0] + W * 0.1, a[1] + H * 0.1, W * 0.8, H * 0.8);
        // a few flat shapes: a landscape, a horse, a ship — picked by hash
        ctx.fillStyle = t([70, 72, 70]);
        ctx.beginPath();
        ctx.moveTo(a[0] + W * 0.1, a[1] + H * 0.75);
        ctx.lineTo(a[0] + W * (0.3 + 0.3 * d.variant), a[1] + H * 0.35);
        ctx.lineTo(a[0] + W * 0.9, a[1] + H * 0.7);
        ctx.lineTo(a[0] + W * 0.9, a[1] + H * 0.9);
        ctx.lineTo(a[0] + W * 0.1, a[1] + H * 0.9);
        ctx.fill();
        ctx.strokeRect(a[0], a[1], W, H);
        break;
      }
      case "mirror": {
        ctx.fillStyle = t([90, 76, 56]);
        ctx.fillRect(a[0], a[1], W, H);
        ctx.fillStyle = t([120, 140, 150]);
        ctx.fillRect(a[0] + W * 0.1, a[1] + H * 0.08, W * 0.8, H * 0.84);
        ctx.strokeStyle = rgb([255, 255, 255], 0.2);
        ctx.beginPath();
        ctx.moveTo(a[0] + W * 0.2, a[1] + H * 0.5);
        ctx.lineTo(a[0] + W * 0.5, a[1] + H * 0.2);
        ctx.stroke();
        break;
      }
      case "clock": {
        const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
        ctx.fillStyle = t([70, 52, 36]);
        ctx.beginPath();
        ctx.arc(c[0], c[1], W / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = t([220, 210, 186]);
        ctx.beginPath();
        ctx.arc(c[0], c[1], W * 0.4, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case "calendar": {
        ctx.fillStyle = t([214, 204, 180]);
        ctx.fillRect(a[0], a[1], W, H);
        ctx.fillStyle = t([150, 40, 36]);
        ctx.fillRect(a[0], a[1], W, H * 0.16);
        ctx.strokeStyle = t([120, 110, 96]);
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        for (let i = 1; i < 7; i++) (ctx.moveTo(a[0] + (W * i) / 7, a[1] + H * 0.25), ctx.lineTo(a[0] + (W * i) / 7, b[1] - H * 0.05));
        for (let j = 0; j < 5; j++) (ctx.moveTo(a[0], a[1] + H * (0.25 + j * 0.16)), ctx.lineTo(b[0], a[1] + H * (0.25 + j * 0.16)));
        ctx.stroke();
        break;
      }
      case "shelf": case "bottles": {
        ctx.fillStyle = t(WOOD[0]!);
        ctx.fillRect(a[0], b[1] - H * 0.12, W, H * 0.12);
        const n = d.kind === "bottles" ? Math.round(d.w / 0.12) : 5;
        for (let i = 0; i < n; i++) {
          const bx = a[0] + (W * (i + 0.3)) / n, bw = (W / n) * 0.55;
          const bh = H * (0.5 + 0.35 * hash01(i, d.variant * 100));
          const bc: RGB = d.kind === "bottles" ? ([[90, 120, 70], [140, 90, 40], [70, 50, 40], [170, 150, 110]] as RGB[])[i % 4]! : ([[120, 40, 36], [60, 70, 90], [130, 110, 70], [70, 90, 60]] as RGB[])[i % 4]!;
          ctx.fillStyle = t(bc);
          if (d.kind === "bottles") {
            ctx.fillRect(bx, b[1] - H * 0.12 - bh * 0.7, bw, bh * 0.7);
            ctx.fillRect(bx + bw * 0.3, b[1] - H * 0.12 - bh, bw * 0.4, bh * 0.3);
          } else ctx.fillRect(bx, b[1] - H * 0.12 - bh, bw, bh);
        }
        if (d.kind === "bottles") {
          ctx.fillStyle = t(WOOD[0]!);
          ctx.fillRect(a[0], a[1] + H * 0.35, W, H * 0.05);
        }
        break;
      }
      case "noticeboard": case "files": case "keys": {
        ctx.fillStyle = t(d.kind === "noticeboard" ? [150, 112, 70] : [70, 52, 36]);
        ctx.fillRect(a[0], a[1], W, H);
        ctx.strokeRect(a[0], a[1], W, H);
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = t([214, 204, 180]);
          ctx.fillRect(a[0] + W * (0.08 + 0.15 * i), a[1] + H * (0.15 + 0.35 * hash01(i, d.variant * 50)), W * 0.12, H * 0.3);
        }
        break;
      }
      case "cupboard": {
        ctx.fillStyle = t([170, 160, 140]);
        ctx.fillRect(a[0], a[1], W, H);
        ctx.strokeRect(a[0], a[1], W, H);
        ctx.beginPath();
        ctx.moveTo(a[0] + W / 2, a[1]);
        ctx.lineTo(a[0] + W / 2, b[1]);
        ctx.stroke();
        break;
      }
    }
  }

  // ---- boxes ----------------------------------------------------------------------------

  /** A box from X0..X1, Z0..Z1, D0..D1, drawn as front, top and the side facing the eye. */
  function box(X0: number, X1: number, Z0: number, Z1: number, D0: number, D1: number, c: RGB, outline = true): void {
    const X = (X0 + X1) / 2;
    const front = [P(X0, Z0, D1), P(X1, Z0, D1), P(X1, Z1, D1), P(X0, Z1, D1)] as [number, number][];
    const sideX = X1 < L.width / 2 ? X1 : X0 > L.width / 2 ? X0 : null;
    if (sideX !== null) poly([P(sideX, Z0, D0), P(sideX, Z0, D1), P(sideX, Z1, D1), P(sideX, Z1, D0)], rgb(tone(scale(c, 0.68), X)), outline && fine);
    if (Z1 < EYE) poly([P(X0, Z1, D0), P(X1, Z1, D0), P(X1, Z1, D1), P(X0, Z1, D1)], rgb(tone(scale(c, 1.22), X, 1.05)), outline && fine);
    else poly([P(X0, Z0, D0), P(X1, Z0, D0), P(X1, Z0, D1), P(X0, Z0, D1)], rgb(tone(scale(c, 0.5), X)), false);
    poly(front, rgb(tone(c, X)), outline);
  }
  function legs(X0: number, X1: number, Z: number, D0: number, D1: number, c: RGB, t = 0.05): void {
    for (const x of [X0, X1 - t]) for (const d of [D0, D1 - t]) box(x, x + t, 0, Z, d, d + t, c, false);
  }

  function drawFurn(f: Furn): void {
    const D0 = ROW_D[f.row]!, dd = DEPTH[f.kind] ?? 0.5, D1 = D0 + dd;
    const X0 = f.x - f.w / 2, X1 = f.x + f.w / 2;
    const wood = WOOD[Math.floor(f.variant * WOOD.length)]!;
    const poor = L.means === "poor";
    switch (f.kind) {
      case "bed": {
        const frame: RGB = poor ? [60, 62, 66] : wood;
        if (poor) {
          // iron bedstead: bars at the head and foot
          ctx.strokeStyle = rgb(tone(frame, f.x));
          ctx.lineWidth = Math.max(1, S(D1) * 0.04);
          for (const xe of [X0 + 0.05, X1 - 0.05]) {
            const a = P(xe, 1.05, D1), b = P(xe, 0, D1);
            ctx.beginPath();
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
            for (let i = 0; i < 4; i++) {
              const q = P(xe, 0.45 + i * 0.15, D1), r = P(xe, 0.45 + i * 0.15, D0);
              ctx.moveTo(q[0], q[1]);
              ctx.lineTo(r[0], r[1]);
            }
            ctx.stroke();
          }
        } else box(X0, X0 + 0.08, 0, 1.05, D0, D1, frame);
        box(X0 + 0.05, X1 - 0.05, 0.25, 0.5, D0, D1, poor ? [190, 184, 168] : [200, 196, 184]);
        // pillow and covers (rumpled when the household is untidy)
        box(X0 + 0.12, X0 + 0.6, 0.5, 0.64, D0 + 0.1, D1 - 0.1, [214, 210, 198]);
        const cover: RGB = poor ? [120, 70, 60] : ([[110, 40, 44], [60, 70, 96], [140, 120, 90]] as RGB[])[Math.floor(f.variant * 3)]!;
        const messy = L.clutter > 0.55;
        box(X0 + 0.65, X1 - 0.05, 0.42, messy ? 0.62 : 0.56, D0 + 0.02, D1 + 0.04, cover);
        if (!poor) box(X1 - 0.08, X1, 0, 0.7, D0, D1, frame);
        break;
      }
      case "nightstand": box(X0, X1, 0, f.h, D0, D1, wood); if (fine) tableLamp(f.x, f.h, (D0 + D1) / 2); break;
      case "sidetable": box(X0, X1, f.h - 0.05, f.h, D0, D1, wood); legs(X0, X1, f.h - 0.05, D0, D1, wood); if (fine) tableLamp(f.x, f.h, (D0 + D1) / 2); break;
      case "wardrobe": case "dresser": case "filing": case "icebox": case "lockers": {
        const c: RGB = f.kind === "filing" ? [72, 78, 72] : f.kind === "icebox" ? [190, 186, 172] : f.kind === "lockers" ? [70, 84, 80] : wood;
        box(X0, X1, 0, f.h, D0, D1, c);
        if (fine) {
          ctx.strokeStyle = rgb(tone(scale(c, 0.6), f.x));
          ctx.lineWidth = Math.max(0.6, S(D1) * 0.012);
          ctx.beginPath();
          const rows = f.kind === "filing" ? 4 : f.kind === "dresser" ? 3 : f.kind === "lockers" ? 1 : 1;
          const cols = f.kind === "wardrobe" ? 2 : f.kind === "lockers" ? Math.round(f.w / 0.4) : 1;
          for (let i = 1; i < rows; i++) {
            const a = P(X0, (f.h * i) / rows, D1), b = P(X1, (f.h * i) / rows, D1);
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
          }
          for (let i = 1; i < cols; i++) {
            const a = P(X0 + (f.w * i) / cols, 0, D1), b = P(X0 + (f.w * i) / cols, f.h, D1);
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
          }
          ctx.stroke();
          ctx.fillStyle = rgb(tone([190, 170, 110], f.x));
          for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
            const p = P(X0 + (f.w * (j + 0.5)) / cols, (f.h * (i + 0.6)) / rows, D1);
            ctx.fillRect(p[0] - S(D1) * 0.04, p[1], S(D1) * 0.08, Math.max(1, S(D1) * 0.015));
          }
        }
        break;
      }
      case "chair": case "deskchair": case "stool": {
        const c: RGB = f.kind === "deskchair" ? [60, 46, 36] : f.kind === "stool" ? [110, 40, 36] : wood;
        const seat = f.kind === "stool" ? 0.76 : 0.46;
        legs(X0 + 0.04, X1 - 0.04, seat - 0.04, D0, D1, scale(c, 0.8), 0.04);
        box(X0, X1, seat - 0.05, seat, D0, D1, c);
        if (f.kind !== "stool") box(X0, X1, seat, f.h, D0, D0 + 0.05, c);
        break;
      }
      case "armchair": case "sofa": case "booth": {
        const c: RGB = f.kind === "booth" ? [110, 40, 40] : ([[110, 46, 44], [70, 80, 66], [120, 100, 76], [72, 66, 90]] as RGB[])[Math.floor(f.variant * 4)]!;
        box(X0, X1, 0.05, 0.42, D0, D1, c);
        box(X0, X1, 0.42, f.h, D0, D0 + 0.22, scale(c, 0.95));
        box(X0, X0 + 0.16, 0.42, 0.64, D0, D1, scale(c, 1.05));
        box(X1 - 0.16, X1, 0.42, 0.64, D0, D1, scale(c, 1.05));
        break;
      }
      case "table": case "desk": case "coffeetable": case "roundtable": case "workbench": {
        const top = f.kind === "coffeetable" ? 0.45 : f.kind === "workbench" ? 0.9 : 0.76;
        const c: RGB = f.kind === "workbench" ? [100, 82, 60] : wood;
        if (f.kind === "desk") {
          box(X0, X0 + 0.45, 0, top - 0.05, D0, D1, scale(c, 0.92));
          box(X1 - 0.45, X1, 0, top - 0.05, D0, D1, scale(c, 0.92));
        } else legs(X0 + 0.03, X1 - 0.03, top - 0.05, D0 + 0.03, D1 - 0.03, scale(c, 0.8));
        box(X0, X1, top - 0.05, top, D0, D1, c);
        if (fine) tableTop(f, top, D0, D1);
        break;
      }
      case "stove": {
        box(X0, X1, 0, 0.9, D0, D1, [200, 196, 184]);
        box(X0, X1, 0.9, 1.2, D0, D0 + 0.08, [190, 186, 174]);
        if (fine) for (const xx of [X0 + 0.2, X1 - 0.2]) { const p = P(xx, 0.91, (D0 + D1) / 2); ctx.fillStyle = rgb(tone([40, 40, 40], f.x)); ctx.beginPath(); ctx.ellipse(p[0], p[1], S(D1) * 0.12, S(D1) * 0.04, 0, 0, Math.PI * 2); ctx.fill(); }
        break;
      }
      case "sink": box(X0, X1, 0, 0.9, D0, D1, [120, 98, 76]); box(X0 + 0.3, X1 - 0.3, 0.86, 0.92, D0 + 0.1, D1 - 0.05, [210, 210, 204]); break;
      case "tub": box(X0, X1, 0.1, 0.6, D0, D1, [220, 220, 214]); legs(X0 + 0.05, X1 - 0.05, 0.1, D0, D1, [150, 140, 110], 0.06); break;
      case "basin": box(X0 + 0.15, X1 - 0.15, 0, 0.7, D0, D0 + 0.12, [210, 210, 204]); box(X0, X1, 0.7, 0.85, D0, D1, [220, 220, 214]); break;
      case "toilet": box(X0 + 0.1, X1 - 0.1, 0, 0.42, D0 + 0.1, D1, [220, 220, 214]); box(X0, X1, 0.42, 0.8, D0, D0 + 0.18, [214, 214, 208]); break;
      case "stairs": {
        const steps = 12, c: RGB = wood;
        for (let i = 0; i < steps; i++) box(X0 + (f.w * i) / steps, X1, (2.8 * i) / steps, (2.8 * (i + 1)) / steps, D0, D1, scale(c, 0.85 + 0.15 * (i % 2)), fine);
        // banister
        ctx.strokeStyle = rgb(tone([60, 40, 28], f.x));
        ctx.lineWidth = Math.max(1, S(D1) * 0.05);
        const a = P(X0, 0.9, D1 + 0.02), b = P(X1, 3.7, D1 + 0.02);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
        break;
      }
      case "coatrack": {
        box(f.x - 0.03, f.x + 0.03, 0, 1.8, D0 + 0.15, D0 + 0.21, wood);
        box(f.x - 0.25, f.x + 0.25, 0, 0.04, D0, D0 + 0.4, wood);
        // a hat and a coat hung on it
        if (fine && hash01(L.room, 61) < 0.7) {
          box(f.x - 0.2, f.x + 0.18, 0.9, 1.7, D0 + 0.2, D0 + 0.3, [104, 84, 62]);
          box(f.x - 0.16, f.x + 0.16, 1.72, 1.82, D0 + 0.12, D0 + 0.36, [60, 52, 44]);
        }
        break;
      }
      case "mailboxes": box(X0, X1, 0.6, f.h + 0.6, D0, D1, [150, 120, 70]); break;
      case "bench": box(X0, X1, 0.42, 0.48, D0, D1, wood); legs(X0 + 0.05, X1 - 0.05, 0.42, D0, D1, scale(wood, 0.8)); break;
      case "counter": case "bar": case "grille": {
        const c: RGB = f.kind === "bar" ? [86, 50, 34] : f.kind === "grille" ? [90, 70, 50] : [110, 82, 56];
        box(X0, X1, 0, f.h - 0.06, D0 + 0.05, D1, c);
        box(X0 - 0.05, X1 + 0.05, f.h - 0.06, f.h, D0, D1 + 0.06, f.kind === "bar" ? [60, 36, 26] : scale(c, 1.15));
        if (fine && f.kind === "bar") {
          // brass foot rail and the panels
          ctx.strokeStyle = rgb(tone([200, 160, 80], f.x));
          ctx.lineWidth = Math.max(1, S(D1) * 0.03);
          const a = P(X0, 0.22, D1 + 0.12), b = P(X1, 0.22, D1 + 0.12);
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.stroke();
        }
        if (f.kind === "grille") {
          ctx.strokeStyle = rgb(tone([180, 150, 90], f.x));
          ctx.lineWidth = Math.max(0.7, S(D1) * 0.015);
          ctx.beginPath();
          for (let x = X0; x <= X1; x += 0.12) { const a = P(x, f.h, D0 + 0.3), b = P(x, 2.1, D0 + 0.3); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
          ctx.stroke();
        }
        break;
      }
      case "shelves": case "bookcase": {
        box(X0, X1, 0, f.h, D0, D1, wood);
        const rows = f.kind === "bookcase" ? 5 : 4;
        for (let i = 0; i < rows; i++) {
          const z = 0.1 + ((f.h - 0.2) * i) / rows, z2 = z + (f.h - 0.2) / rows - 0.05;
          box(X0 + 0.05, X1 - 0.05, z, z2, D0, D1 - 0.06, scale(wood, 0.45), false);
          if (!fine) continue;
          // what the shelves hold, by room type
          const n = Math.round(f.w / 0.12);
          for (let j = 0; j < n; j++) {
            if (hash01(L.room, i, j, f.x * 10) < 0.15) continue;
            const x = X0 + 0.08 + ((f.w - 0.16) * j) / n;
            const hgt = (z2 - z) * (0.55 + 0.4 * hash01(i, j, 3));
            const bottles = L.type === "barroom" || L.type === "diningroom" || L.type === "cellar";
            const c: RGB = bottles ? ([[90, 120, 70], [150, 96, 40], [70, 50, 40], [170, 150, 110]] as RGB[])[(i + j) % 4]! : L.type === "records" || L.type === "archive" ? [176, 160, 120] : ([[120, 40, 36], [60, 70, 90], [130, 110, 70], [70, 90, 60], [150, 140, 110]] as RGB[])[(i * 3 + j) % 5]!;
            box(x, x + (f.w - 0.16) / n * 0.8, z, z + hgt, D1 - 0.3, D1 - 0.08, c, false);
          }
        }
        break;
      }
      case "radio": box(X0, X1, 0, f.h, D0, D1, wood); if (fine) { const p = P(f.x, f.h * 0.65, D1); ctx.fillStyle = rgb(tone([200, 170, 100], f.x)); ctx.beginPath(); ctx.arc(p[0], p[1], S(D1) * 0.12, 0, Math.PI * 2); ctx.fill(); } break;
      case "register": box(X0, X1, 1.0, 1.3, D0, D1, [150, 140, 120]); break;
      case "crates": box(X0, X1, 0, f.h, D0, D1, [130, 104, 70]); if (fine) { ctx.strokeStyle = rgb(tone([90, 70, 46], f.x)); const a = P(X0, 0, D1), b = P(X1, f.h, D1); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); } break;
      case "barrels": case "trunk": case "suitcase": box(X0, X1, 0, f.h, D0, D1, f.kind === "barrels" ? [104, 70, 44] : f.kind === "suitcase" ? [110, 80, 54] : [80, 60, 44]); break;
      case "piano": box(X0, X1, 0, f.h, D0, D1, [24, 22, 24]); box(X0 + 0.1, X1 - 0.1, 0.7, 0.76, D1, D1 + 0.15, [220, 214, 200]); break;
      case "machine": case "press": case "switchboard": {
        box(X0, X1, 0, f.h, D0, D1, f.kind === "switchboard" ? [70, 52, 40] : [74, 84, 80]);
        if (fine) {
          ctx.fillStyle = rgb(tone(f.kind === "switchboard" ? [210, 190, 140] : [160, 150, 120], f.x));
          for (let i = 0; i < 12; i++) { const p = P(X0 + f.w * (0.08 + 0.84 * hash01(i, f.x, 5)), f.h * (0.3 + 0.6 * hash01(i, 6)), D1); ctx.fillRect(p[0], p[1], Math.max(1, S(D1) * 0.04), Math.max(1, S(D1) * 0.04)); }
        }
        break;
      }
      case "vaultdoor": { const p = P(f.x, 1.15, D0 + 0.05); ctx.fillStyle = rgb(tone([120, 120, 116], f.x)); ctx.beginPath(); ctx.arc(p[0], p[1], S(D0) * 1.05, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = ink; ctx.stroke(); break; }
      case "cell": {
        ctx.strokeStyle = rgb(tone([70, 72, 76], f.x));
        ctx.lineWidth = Math.max(1, S(D1) * 0.03);
        ctx.beginPath();
        for (let x = X0; x <= X1; x += 0.15) { const a = P(x, 0, D1), b = P(x, f.h, D1); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
        ctx.stroke();
        break;
      }
      case "plant": box(f.x - 0.18, f.x + 0.18, 0, 0.4, D0, D1, [120, 70, 50]); if (fine) leaves(f.x, 0.4, f.h, D1); break;
      case "radiator": {
        box(X0, X1, 0.1, f.h, D0, D1, [150, 146, 136]);
        if (fine) { ctx.strokeStyle = rgb(tone([110, 106, 98], f.x)); ctx.beginPath(); for (let x = X0 + 0.06; x < X1; x += 0.07) { const a = P(x, 0.12, D1), b = P(x, f.h - 0.02, D1); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); } ctx.stroke(); }
        break;
      }
      case "keyboard": {
        // a board of room keys behind the desk
        box(X0, X1, 1.0, 1.0 + f.h, D0, D1, wood);
        if (fine) { ctx.fillStyle = rgb(tone([200, 170, 90], f.x)); for (let i = 0; i < 24; i++) { const p = P(X0 + 0.1 + (f.w - 0.2) * ((i % 8) / 7), 1.15 + 0.3 * Math.floor(i / 8), D1); ctx.fillRect(p[0], p[1], Math.max(1, S(D1) * 0.03), Math.max(2, S(D1) * 0.08)); } }
        break;
      }
      case "stage": box(X0, X1, 0, f.h, D0, D1, [70, 40, 34]); break;
    }
  }

  function tableLamp(X: number, Z: number, D: number): void {
    const s = S(D);
    const p = P(X, Z, D);
    ctx.fillStyle = rgb(tone([150, 130, 90], X));
    ctx.fillRect(p[0] - s * 0.02, p[1] - s * 0.28, s * 0.04, s * 0.28);
    const shade: RGB = sc.lit ? [255, 210, 140] : [150, 140, 116];
    ctx.fillStyle = rgb(sc.lit ? shade : tone(shade, X));
    ctx.beginPath();
    ctx.moveTo(p[0] - s * 0.1, p[1] - s * 0.45);
    ctx.lineTo(p[0] + s * 0.1, p[1] - s * 0.45);
    ctx.lineTo(p[0] + s * 0.17, p[1] - s * 0.26);
    ctx.lineTo(p[0] - s * 0.17, p[1] - s * 0.26);
    ctx.fill();
    if (sc.lit) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(p[0], p[1] - s * 0.3, 0, p[0], p[1] - s * 0.3, s * 0.9);
      g.addColorStop(0, rgb([255, 200, 120], 0.35));
      g.addColorStop(1, rgb([255, 180, 100], 0));
      ctx.fillStyle = g;
      ctx.fillRect(p[0] - s, p[1] - s * 1.2, s * 2, s * 2);
      ctx.restore();
    }
  }

  function tableTop(f: Furn, top: number, D0: number, D1: number): void {
    // what sits on a table, by room: a typewriter and papers, a bottle, glasses, a lamp
    const items = L.type === "office" || L.type === "squadroom" || L.type === "newsroom" || L.type === "records" ? ["papers", "typewriter", "phone"]
      : L.type === "kitchen" ? ["plate", "bottle"] : L.type === "barroom" || L.type === "dancefloor" ? ["lamp", "glass"] : L.type === "interview" ? ["papers"] : ["papers"];
    const D = (D0 + D1) / 2;
    items.forEach((it, i) => {
      const X = f.x - f.w / 2 + (f.w * (i + 0.6)) / (items.length + 0.4);
      const p = P(X, top, D), s = S(D);
      if (it === "lamp") tableLamp(X, top, D);
      else if (it === "papers") {
        ctx.fillStyle = rgb(tone([214, 204, 180], X));
        ctx.beginPath();
        ctx.moveTo(p[0] - s * 0.18, p[1]);
        ctx.lineTo(p[0] + s * 0.1, p[1] - s * 0.04);
        ctx.lineTo(p[0] + s * 0.2, p[1] + s * 0.04);
        ctx.lineTo(p[0] - s * 0.08, p[1] + s * 0.07);
        ctx.fill();
      } else if (it === "typewriter") box(X - 0.2, X + 0.2, top, top + 0.14, D - 0.15, D + 0.15, [44, 42, 40]);
      else if (it === "phone") box(X - 0.1, X + 0.1, top, top + 0.1, D - 0.08, D + 0.08, [24, 22, 22]);
      else if (it === "bottle") (box(X - 0.04, X + 0.04, top, top + 0.24, D - 0.04, D + 0.04, [70, 90, 50], false), box(X - 0.015, X + 0.015, top + 0.24, top + 0.32, D - 0.015, D + 0.015, [70, 90, 50], false));
      else if (it === "glass") box(X - 0.03, X + 0.03, top, top + 0.1, D - 0.03, D + 0.03, [200, 180, 130], false);
      else if (it === "plate") { ctx.fillStyle = rgb(tone([220, 216, 206], X)); ctx.beginPath(); ctx.ellipse(p[0], p[1], s * 0.13, s * 0.04, 0, 0, Math.PI * 2); ctx.fill(); }
    });
  }

  function leaves(X: number, Z0: number, Z1: number, D: number): void {
    const s = S(D);
    const base = P(X, Z0, D);
    ctx.fillStyle = rgb(tone([60, 88, 58], X));
    for (let i = 0; i < 7; i++) {
      const ang = -Math.PI / 2 + (i - 3) * 0.38;
      const len = (Z1 - Z0) * s * (0.7 + 0.3 * hash01(i, X * 10));
      ctx.beginPath();
      ctx.moveTo(base[0], base[1]);
      ctx.quadraticCurveTo(base[0] + Math.cos(ang - 0.3) * len * 0.6, base[1] + Math.sin(ang - 0.3) * len * 0.6, base[0] + Math.cos(ang) * len, base[1] + Math.sin(ang) * len);
      ctx.quadraticCurveTo(base[0] + Math.cos(ang + 0.3) * len * 0.6, base[1] + Math.sin(ang + 0.3) * len * 0.6, base[0], base[1]);
      ctx.fill();
    }
  }

  function drawLamp(l: RoomLayout["lamps"][number]): void {
    const top = P(l.x, L.height, 0.9);
    const drop = l.kind === "chandelier" ? 0.9 : 0.75;
    const p = P(l.x, L.height - drop, 0.9);
    const s = S(0.9);
    ctx.strokeStyle = rgb([20, 18, 18]);
    ctx.lineWidth = Math.max(0.8, s * 0.012);
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    ctx.lineTo(p[0], p[1]);
    ctx.stroke();
    const on = sc.lit;
    if (l.kind === "bulb") {
      ctx.fillStyle = on ? rgb([255, 236, 190]) : rgb(tone([150, 140, 120], l.x));
      ctx.beginPath();
      ctx.arc(p[0], p[1] + s * 0.06, s * 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgb(30,28,26)";
      ctx.fillRect(p[0] - s * 0.03, p[1] - s * 0.04, s * 0.06, s * 0.05);
    } else if (l.kind === "globe") {
      ctx.fillStyle = on ? rgb([255, 236, 200]) : rgb(tone([170, 166, 150], l.x));
      ctx.beginPath();
      ctx.arc(p[0], p[1] + s * 0.1, s * 0.12, 0, Math.PI * 2);
      ctx.fill();
    } else if (l.kind === "chandelier") {
      ctx.strokeStyle = rgb(tone([190, 160, 90], l.x));
      ctx.beginPath();
      ctx.moveTo(p[0] - s * 0.35, p[1]);
      ctx.quadraticCurveTo(p[0], p[1] + s * 0.2, p[0] + s * 0.35, p[1]);
      ctx.stroke();
      for (const dx of [-0.35, -0.12, 0.12, 0.35]) {
        ctx.fillStyle = on ? rgb([255, 230, 170]) : rgb(tone([170, 160, 130], l.x));
        ctx.beginPath();
        ctx.arc(p[0] + dx * s, p[1] - s * 0.04 + Math.abs(dx) * s * -0.1 + s * 0.1, s * 0.04, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // shade (or a wide enamel industrial one)
      const wdt = l.kind === "industrial" ? 0.32 : 0.22;
      ctx.fillStyle = l.kind === "industrial" ? rgb(tone([60, 70, 66], l.x)) : rgb(tone([40, 36, 32], l.x));
      ctx.beginPath();
      ctx.moveTo(p[0] - s * 0.05, p[1]);
      ctx.lineTo(p[0] + s * 0.05, p[1]);
      ctx.lineTo(p[0] + s * wdt, p[1] + s * 0.16);
      ctx.lineTo(p[0] - s * wdt, p[1] + s * 0.16);
      ctx.fill();
      if (on) {
        ctx.fillStyle = rgb([255, 226, 170]);
        ctx.beginPath();
        ctx.ellipse(p[0], p[1] + s * 0.16, s * wdt * 0.85, s * 0.035, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function nearestSeatFurn(pose: Pose): Furn | null {
    let best: Furn | null = null, bd = 1e9;
    for (const f of L.furniture) {
      if (f.row !== pose.row) continue;
      const d = Math.abs(f.x - pose.x) - f.w / 2;
      if (d < bd) (bd = d, (best = f));
    }
    return bd < 0.5 ? best : null;
  }

  // ---- people -------------------------------------------------------------------------------

  function drawPerson(who: RoomScene["people"][number], D: number, seatF: Furn | null): void {
    const { pose, person } = who;
    const ap = person.appearance;
    const s = S(D);
    const X = pose.x;
    const hgt = ap.heightCm / 100;
    const bw = ap.build === "slight" ? 0.36 : ap.build === "average" ? 0.42 : ap.build === "stocky" ? 0.48 : 0.54;
    const skin = SKIN[Math.floor(hash01(person.id, 91) * SKIN.length)]!;
    const hair = HAIR[ap.hair] ?? HAIR[ap.hair.split(" ").pop() ?? ""] ?? [70, 50, 36];
    const coat = COAT_COLORS[ap.coatColor] ?? [90, 90, 96];
    const female = person.sex === "f";
    // indoors at home people are in shirtsleeves; elsewhere they keep their coat on
    const top: RGB = who.indoorsAtHome ? (female ? mix(coat, [200, 190, 170], 0.4) : ([[196, 188, 170], [170, 176, 186], [200, 196, 186]] as RGB[])[Math.floor(hash01(person.id, 92) * 3)]!) : coat;
    const trousers: RGB = female ? mix(coat, [40, 36, 40], 0.3) : [44, 42, 46];
    const T = (c: RGB) => rgb(tone(c, X));
    const at = (dx: number, z: number): [number, number] => {
      const p = P(X, z, D);
      return [p[0] + dx * s, p[1]];
    };
    const path = (pts: [number, number][]): void => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
    };
    const fillInk = (pts: [number, number][], c: RGB) => {
      path(pts);
      ctx.fillStyle = T(c);
      ctx.fill();
      if (fine) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = inkW;
        ctx.stroke();
      }
    };
    const hover = sc.hover === person.id;
    const outline: [number, number][][] = [];
    const part = (pts: [number, number][], c: RGB) => {
      fillInk(pts, c);
      outline.push(pts);
    };

    let headZ: number;
    if (pose.kind === "lie") {
      // in bed: the head on the pillow and the covers over the body
      const f = seatF;
      const hx = f ? f.x - f.w / 2 + 0.36 : X;
      const p = P(hx, 0.7, D - 0.4);
      const hs = S(D - 0.4);
      ctx.fillStyle = T(skin);
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], hs * 0.11, hs * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = T(hair);
      ctx.beginPath();
      ctx.ellipse(p[0] - hs * 0.04, p[1] - hs * 0.02, hs * 0.09, hs * 0.08, 0, 0, Math.PI * 2);
      ctx.fill();
      hits.push({ person: person.id, x0: p[0] - hs * 0.3, y0: p[1] - hs * 0.3, x1: p[0] + hs * 0.9, y1: p[1] + hs * 0.2 });
      if (hover) nameTag(person, p[0], p[1] - hs * 0.4, s);
      return;
    }
    const sitting = pose.kind === "sit";
    const seatZ = seatF && (seatF.kind === "stool") ? 0.76 : 0.46;
    const legLen = hgt * 0.47;
    const hip = sitting ? seatZ + 0.05 : legLen;
    const shoulder = hip + hgt * 0.31;
    headZ = shoulder + hgt * 0.13;
    const hw = bw / 2;
    // legs
    if (sitting) {
      // thighs come toward us, shins drop to the floor
      const knee = P(X, seatZ, D + 0.42);
      const ks = S(D + 0.42);
      for (const side of [-1, 1]) {
        const kx = knee[0] + side * ks * 0.09;
        fillInk([[at(side * 0.03, hip)[0], at(0, hip)[1]], [at(side * 0.17, hip)[0], at(0, hip)[1]], [kx + side * ks * 0.07, knee[1]], [kx - side * ks * 0.07, knee[1]]], trousers);
        const foot = P(X + side * 0.1, 0, D + 0.45);
        fillInk([[kx - ks * 0.06, knee[1]], [kx + ks * 0.06, knee[1]], [foot[0] + ks * 0.05, foot[1]], [foot[0] - ks * 0.05, foot[1]]], trousers);
        fillInk([[foot[0] - ks * 0.07, foot[1] - ks * 0.04], [foot[0] + ks * 0.08, foot[1] - ks * 0.04], [foot[0] + ks * 0.09, foot[1]], [foot[0] - ks * 0.07, foot[1]]], [24, 20, 18]);
      }
    } else {
      const stance = pose.kind === "work" ? 0.07 : 0.09;
      for (const side of [-1, 1]) {
        if (female && !who.indoorsAtHome) {
          fillInk([at(side * stance - 0.035, legLen * 0.45), at(side * stance + 0.035, legLen * 0.45), at(side * stance + 0.03, 0.06), at(side * stance - 0.03, 0.06)], skin);
        } else fillInk([at(side * 0.02, hip), at(side * (stance + 0.08), hip), at(side * (stance + 0.05), 0.06), at(side * (stance - 0.05), 0.06)], trousers);
        fillInk([at(side * stance - 0.07, 0.07), at(side * stance + 0.08, 0.07), at(side * stance + 0.09, 0), at(side * stance - 0.07, 0)], [24, 20, 18]);
      }
    }
    // body: a coat to the knee outdoors, a dress, or shirt and trousers at home
    const hemZ = sitting ? hip - 0.02 : who.indoorsAtHome && !female ? hip - 0.06 : female ? legLen * 0.5 : legLen * 0.62;
    const flare = female ? 0.07 : 0.02;
    // sloped shoulders, a chest, a waist and the hem
    const waistZ = Math.max(hemZ + 0.05, hip + 0.1);
    part([
      at(-0.07, shoulder + 0.03), at(-hw * 0.92, shoulder - 0.04), at(-hw, shoulder - 0.16), at(-hw * 0.84, waistZ), at(-hw * 0.9 - flare, hemZ),
      at(hw * 0.9 + flare, hemZ), at(hw * 0.84, waistZ), at(hw, shoulder - 0.16), at(hw * 0.92, shoulder - 0.04), at(0.07, shoulder + 0.03),
    ], top);
    if (!who.indoorsAtHome && !female && !sitting && /trench|coat|mac/.test(ap.coat)) {
      // a belted coat
      fillInk([at(-hw * 0.86, waistZ + 0.06), at(hw * 0.86, waistZ + 0.06), at(hw * 0.86, waistZ + 0.01), at(-hw * 0.86, waistZ + 0.01)], scale(top, 0.75));
    }
    // shading plane on the side away from the light
    const lightSide = (() => { let best = L.width / 2, bd = 1e9; for (const l of L.lamps) if (Math.abs(l.x - X) < bd) (bd = Math.abs(l.x - X), (best = l.x)); return best < X ? -1 : 1; })();
    path([at(-lightSide * hw, shoulder), at(-lightSide * hw * 0.35, shoulder), at(-lightSide * hw * 0.3, hemZ), at(-lightSide * (hw * 0.9 + flare), hemZ)]);
    ctx.fillStyle = rgb([0, 0, 0], 0.22);
    ctx.fill();
    if (who.indoorsAtHome && !female) {
      // braces and a tie, as in apartment.png
      ctx.strokeStyle = T([40, 34, 30]);
      ctx.lineWidth = Math.max(1, s * 0.025);
      ctx.beginPath();
      for (const side of [-1, 1]) {
        const a = at(side * hw * 0.5, shoulder), b = at(side * hw * 0.45, hip);
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
      }
      ctx.stroke();
      fillInk([at(-0.025, shoulder - 0.02), at(0.025, shoulder - 0.02), at(0.02, shoulder - 0.3), at(0, shoulder - 0.34), at(-0.02, shoulder - 0.3)], [60, 40, 40]);
    } else if (!female) {
      // lapels
      fillInk([at(-0.09, shoulder), at(0, shoulder - 0.22), at(-0.04, shoulder - 0.02)], scale(top, 0.8));
      fillInk([at(0.09, shoulder), at(0, shoulder - 0.22), at(0.04, shoulder - 0.02)], scale(top, 0.8));
    }
    // arms: hands on the table when seated at one, by the sides or on the counter otherwise
    const handZ = sitting ? hip + 0.22 : pose.kind === "work" ? hip + 0.42 : hip - 0.05;
    for (const side of [-1, 1]) {
      const sh = at(side * (hw + 0.02), shoulder - 0.03);
      const hand = sitting || pose.kind === "work" ? at(side * (hw * 0.6), handZ) : at(side * (hw + 0.07), handZ);
      const elbow = at(side * (hw + 0.07), (shoulder + handZ) / 2 + 0.02);
      fillInk([[sh[0] - side * s * 0.02, sh[1]], [sh[0] + side * s * 0.06, sh[1] + s * 0.02], [elbow[0] + side * s * 0.04, elbow[1]], [hand[0] + side * s * 0.035, hand[1]], [hand[0] - side * s * 0.035, hand[1]], [elbow[0] - side * s * 0.05, elbow[1]]], top);
      ctx.fillStyle = T(skin);
      ctx.beginPath();
      ctx.ellipse(hand[0], hand[1] + s * 0.03, s * 0.04, s * 0.05, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // neck and head: an angular jaw, a shadow plane, brows, eyes, nose, mouth
    fillInk([at(-0.045, shoulder + 0.01), at(0.045, shoulder + 0.01), at(0.04, shoulder + 0.07), at(-0.04, shoulder + 0.07)], scale(skin, 0.85));
    const hc = at(0, headZ);
    const hr = s * 0.11;
    const turn = pose.facing * 0.25;
    // an angular head: square jaw for men, a narrower chin for women; ears
    const jw = female ? 0.6 : 0.78, cw2 = female ? 0.16 : 0.32;
    for (const side of [-1, 1]) {
      ctx.fillStyle = T(scale(skin, 0.9));
      ctx.beginPath();
      ctx.ellipse(hc[0] + side * hr * 0.97, hc[1] + hr * 0.05, hr * 0.14, hr * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const face: [number, number][] = [
      [hc[0] - hr * 0.86, hc[1] - hr * 0.95], [hc[0] + hr * 0.86, hc[1] - hr * 0.95], [hc[0] + hr * 0.95, hc[1] - hr * 0.05],
      [hc[0] + hr * jw, hc[1] + hr * 0.72], [hc[0] + hr * cw2 + turn * hr * 0.2, hc[1] + hr * 1.08], [hc[0] - hr * cw2 + turn * hr * 0.2, hc[1] + hr * 1.08],
      [hc[0] - hr * jw, hc[1] + hr * 0.72], [hc[0] - hr * 0.95, hc[1] - hr * 0.05],
    ];
    part(face, skin);
    path([[hc[0] - lightSide * hr * 0.9, hc[1] - hr * 0.5], [hc[0] - lightSide * hr * 0.25, hc[1] - hr * 0.3], [hc[0] - lightSide * hr * 0.1, hc[1] + hr * 1.0], [hc[0] - lightSide * hr * 0.6, hc[1] + hr * 0.9], [hc[0] - lightSide * hr * 0.95, hc[1]]]);
    ctx.fillStyle = rgb([60, 30, 20], 0.25);
    ctx.fill();
    if (fine && s > 30) {
      const ex = hr * 0.38, ey = hc[1] - hr * 0.12, fx = hc[0] + turn * hr * 0.4;
      ctx.strokeStyle = T(scale(hair, 0.7));
      ctx.lineWidth = Math.max(1, hr * 0.12);
      ctx.beginPath();
      ctx.moveTo(fx - ex - hr * 0.2, ey - hr * 0.22);
      ctx.lineTo(fx - ex + hr * 0.18, ey - hr * 0.26);
      ctx.moveTo(fx + ex - hr * 0.18, ey - hr * 0.26);
      ctx.lineTo(fx + ex + hr * 0.2, ey - hr * 0.22);
      ctx.stroke();
      ctx.fillStyle = who.asleep ? T(scale(skin, 0.6)) : "rgb(20,16,14)";
      for (const side of [-1, 1]) ctx.fillRect(fx + side * ex - hr * 0.09, ey - hr * 0.04, hr * 0.18, who.asleep ? hr * 0.04 : hr * 0.1);
      ctx.fillStyle = T(scale(skin, 0.75));
      ctx.beginPath();
      ctx.moveTo(fx, ey);
      ctx.lineTo(fx + turn * hr * 0.4 + hr * 0.12, hc[1] + hr * 0.35);
      ctx.lineTo(fx - hr * 0.08, hc[1] + hr * 0.38);
      ctx.fill();
      ctx.strokeStyle = T([110, 60, 50]);
      ctx.lineWidth = Math.max(1, hr * 0.08);
      ctx.beginPath();
      ctx.moveTo(fx - hr * 0.22, hc[1] + hr * 0.62);
      ctx.lineTo(fx + hr * 0.22, hc[1] + hr * 0.6);
      ctx.stroke();
      if (ap.moustache) {
        ctx.fillStyle = T(scale(hair, 0.8));
        ctx.fillRect(fx - hr * 0.3, hc[1] + hr * 0.44, hr * 0.6, hr * 0.12);
      }
      if (ap.glasses) {
        ctx.strokeStyle = "rgb(20,18,16)";
        ctx.lineWidth = Math.max(1, hr * 0.06);
        for (const side of [-1, 1]) ctx.strokeRect(fx + side * ex - hr * 0.2, ey - hr * 0.15, hr * 0.4, hr * 0.3);
      }
    }
    // hair, or a hat when out (in a bar, at work in a coat, visiting)
    const hatOn = ap.hat && !who.indoorsAtHome && pose.kind !== "work";
    if (hatOn) {
      const brim = ap.hat === "flat cap" ? 1.1 : 1.6;
      part([[hc[0] - hr * brim, hc[1] - hr * 0.72], [hc[0] + hr * brim, hc[1] - hr * 0.72], [hc[0] + hr * brim * 0.9, hc[1] - hr * 0.88], [hc[0] - hr * brim * 0.9, hc[1] - hr * 0.88]], scale(coat, 0.55));
      part([[hc[0] - hr * 0.85, hc[1] - hr * 0.85], [hc[0] + hr * 0.85, hc[1] - hr * 0.85], [hc[0] + hr * 0.7, hc[1] - hr * 1.6], [hc[0] - hr * 0.7, hc[1] - hr * 1.6]], scale(coat, 0.5));
      ctx.fillStyle = T([30, 26, 24]);
      ctx.fillRect(hc[0] - hr * 0.84, hc[1] - hr * 1.0, hr * 1.68, hr * 0.15);
    } else if (ap.hair !== "bald") {
      if (female) part([[hc[0] - hr * 1.05, hc[1] - hr * 0.9], [hc[0] - hr * 0.6, hc[1] - hr * 1.3], [hc[0] + hr * 0.6, hc[1] - hr * 1.3], [hc[0] + hr * 1.05, hc[1] - hr * 0.9], [hc[0] + hr * 1.15, hc[1] + hr * 0.6], [hc[0] + hr * 0.85, hc[1] + hr * 0.2], [hc[0] + hr * 0.7, hc[1] - hr * 0.6], [hc[0] - hr * 0.7, hc[1] - hr * 0.6], [hc[0] - hr * 0.85, hc[1] + hr * 0.2], [hc[0] - hr * 1.15, hc[1] + hr * 0.6]], hair);
      else part([[hc[0] - hr * 0.95, hc[1] - hr * 0.35], [hc[0] - hr * 0.9, hc[1] - hr * 1.0], [hc[0] - hr * 0.3, hc[1] - hr * 1.3], [hc[0] + hr * 0.7, hc[1] - hr * 1.2], [hc[0] + hr * 0.98, hc[1] - hr * 0.5], [hc[0] + hr * 0.8, hc[1] - hr * 0.75], [hc[0] - hr * 0.6, hc[1] - hr * 0.8]], hair);
    }
    // rim light from the lamp
    if (sc.lit && fine) {
      ctx.strokeStyle = rgb([255, 200, 130], 0.45);
      ctx.lineWidth = Math.max(1, s * 0.012);
      const a = at(lightSide * hw, shoulder), b = at(lightSide * hw * 0.9, hemZ);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    const topY = hc[1] - hr * (hatOn ? 1.7 : 1.35), footY = P(X, 0, D)[1];
    hits.push({ person: person.id, x0: hc[0] - hw * s - s * 0.1, y0: topY, x1: hc[0] + hw * s + s * 0.1, y1: footY });
    if (hover) {
      // cyan outline round the whole figure, as in bar.png
      ctx.save();
      ctx.strokeStyle = rgb(PALETTE.cyan);
      ctx.shadowColor = rgb(PALETTE.cyan);
      ctx.shadowBlur = 10;
      ctx.lineWidth = 1.6;
      for (const o of outline) {
        path(o);
        ctx.stroke();
      }
      ctx.restore();
      nameTag(person, hc[0], topY - s * 0.08, s);
    }
  }

  function nameTag(person: Person, x: number, y: number, s: number): void {
    const text = `${person.first} ${person.last}`;
    const size = Math.max(11, Math.min(18, s * 0.09));
    ctx.font = `${size}px Georgia, serif`;
    const w = ctx.measureText(text).width + size * 1.4;
    const h = size * 1.8;
    ctx.save();
    ctx.fillStyle = "rgba(10,20,26,0.88)";
    ctx.strokeStyle = rgb(PALETTE.cyan);
    ctx.shadowColor = rgb(PALETTE.cyan);
    ctx.shadowBlur = 8;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.rect(x - w / 2, y - h, w, h);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = rgb(add(PALETTE.cream, [20, 20, 20]));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y - h / 2);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
  }
}
