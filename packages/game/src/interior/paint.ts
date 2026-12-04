import type { Person } from "@loose-ends/sim";
import { add, COAT_COLORS, hash01, mix, PALETTE, rgb, scale, type RGB } from "@loose-ends/render";
import type { Decor, Furn, Opening, Pose, RoomLayout } from "./layout";
import { drawWalker, lookOf } from "./walker";
import { drawFigure, hairColour } from "./figure";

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
  /** Where along the room the camera looks (metres), for the full-screen view. */
  focusX?: number;
  /** 0 a small cell, 1 medium, 2 full screen. */
  detail: 0 | 1 | 2;
  seed: number;
  /** Someone drawn into the room who is not a resident (the detective), at depth D. */
  actor?: { x: number; D: number; draw: (sx: number, sy: number, pxPerM: number, light: { k: number; warm: RGB; side: number; rim: number }) => void };
}

export interface PaintResult {
  hits: { person: number; x0: number; y0: number; x1: number; y1: number }[];
  /** Room x (metres) under a screen x, at the actor's depth. */
  toX?: (sx: number) => number;
}

const EYE = 1.6;
const ROW_D: Record<string, number> = { back: 0.04, mid: 1.05, front: 2.0 };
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
  const stage = sc.detail === 2;
  // full screen: framed close like apartment.png — the back wall runs from the floor about
  // three quarters down to just past the top, the camera stands in the room and the
  // nearest things are cropped by the frame. Small cells fit the whole room.
  const k = stage ? (rh * 0.68) / L.height : Math.min((rw * 0.8) / L.width, (rh * 0.6) / L.height);
  const cx = rx + rw / 2;
  const viewHalf = rw / (2 * k);
  const camX = !stage || L.width <= viewHalf * 2 * 0.92 ? L.width / 2 : Math.max(viewHalf * 0.8, Math.min(L.width - viewHalf * 0.8, sc.focusX ?? L.width / 2));
  const yb = stage ? ry + rh * 0.72 : ry + rh * 0.08 + L.height * k + (rh * 0.6 - L.height * k) * 0.55;
  const vpY = yb - EYE * k;
  const sb = (ry + rh - vpY) / (EYE * k); // scale where the floor meets the bottom edge
  const Dc = ((stage ? 2.9 : 4.6) * sb) / Math.max(0.05, sb - 1); // camera distance from the back wall
  const P = (X: number, Z: number, D: number): [number, number] => {
    const s = Dc / Math.max(0.3, Dc - D);
    return [cx + (X - camX) * k * s, vpY + (EYE - Z) * k * s];
  };
  const S = (D: number) => (Dc / Math.max(0.3, Dc - D)) * k; // px per metre at depth D
  const fine = sc.detail >= 1;
  const ink = "rgba(10,8,8,0.85)";
  const inkW = Math.max(0.6, k * 0.018);

  // ---- light ------------------------------------------------------------------------
  // amount of light at a point along the wall: lamps when on, else the window's glow
  const windows = L.openings.filter((o) => o.kind === "window");
  const outsideGlow = sc.night > 0.5 ? (sc.neon ? 0.3 : sc.lamps ? 0.22 : 0.12) : 0.75 + 0.35 * (1 - sc.fog / 100);
  // light falls off in three dimensions from each lamp (hung below the ceiling, a metre
  // out from the back wall) and from each window; corners stay near black
  const lampZ = L.height - 0.8;
  let LZ = 1.2, LD = 0.6; // where the thing being shaded is, set by the drawers below
  const lightAt = (X: number, Z = LZ, D = LD): number => {
    let v = 0;
    if (sc.lit) for (const l of L.lamps) v += Math.exp(-(((X - l.x) ** 2 + ((Z - lampZ) * 1.15) ** 2 + ((D - 0.9) * 0.8) ** 2) / 5.0));
    for (const w of windows) v += outsideGlow * 0.8 * Math.exp(-(((X - w.x) ** 2 + ((Z - 1.4) * 1.3) ** 2 + (D * 0.7) ** 2) / 3.2));
    if (sc.lit) v += 0.08; // light bouncing about the room
    // daylight fills a room with windows even when the lamps are off
    // daylight comes in at the windows and falls away from them: corners stay dim
    let near = 0;
    for (const w of windows) near = Math.max(near, Math.exp(-((X - w.x) ** 2) / 9));
    const day = windows.length ? (1 - sc.night) * (0.4 - sc.fog / 400) * (0.3 + 0.7 * near) : 0;
    return Math.min(1.25, (sc.lit ? 0.05 : 0.1) + day + v);
  };
  const warm: RGB = sc.lit ? [255, 190, 120] : sc.night > 0.5 ? (sc.neon ? mix(sc.neon, [110, 130, 190], 0.45) : [110, 130, 190]) : [214, 218, 224];
  const shadowC: RGB = [8, 10, 18];
  const tone = (c: RGB, X: number, extra = 1): RGB => {
    const l = Math.min(1.3, lightAt(X) * extra);
    const tinted = mix(c, mix(c, warm, 0.6), Math.min(1, l) * (sc.lit ? 0.45 : 0.3));
    const lit = scale(tinted, 0.2 + 1.05 * l);
    return mix(lit, shadowC, Math.max(0, 1 - l) * 0.75);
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
  ctx.fillStyle = rgb(shadowC);
  ctx.fillRect(rx, ry, rw, rh);
  const wallTone = (X: number, side = 1, Z = 1.4, D = 0) => ((LZ = Z), (LD = D), tone(scale(L.wall.color, side), X));
  /** A wall-like quad lit top to bottom: a gradient through the light at three heights. */
  const litQuad = (pts: [number, number][], c: RGB, X: number, D: number, z0: number, z1: number) => {
    const top = Math.min(...pts.map((p) => p[1])), bot = Math.max(...pts.map((p) => p[1]));
    const g = ctx.createLinearGradient(0, top, 0, bot);
    const zs = [z1, (z1 + z0) / 2 + (lampZ - (z1 + z0) / 2) * 0.3, z0];
    zs.forEach((z, i) => {
      LZ = z;
      LD = D;
      g.addColorStop(i / 2, rgb(tone(c, X)));
    });
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
  };
  // ceiling, dark: the lamps throw their light down
  poly([P(0, L.height, 0), P(L.width, L.height, 0), far(L.width, L.height), far(0, L.height)], rgb(mix(shadowC, scale(L.wall.color, 0.5), sc.lit ? 0.35 : 0.15)));
  // side walls, in strips toward us
  for (const [xw, sh] of [[0, 0.72], [L.width, 0.6]] as const) {
    for (let i = 0; i < 6; i++) {
      const d0 = (Math.min(Dmax, 5.5) * i) / 6, d1 = (Math.min(Dmax, 5.5) * (i + 1)) / 6;
      litQuad([P(xw, 0, d0), P(xw, L.height, d0), P(xw, L.height, d1), P(xw, 0, d1)], scale(L.wall.color, sh), xw, (d0 + d1) / 2, 0, L.height);
    }
  }
  // back wall in vertical strips so the light falls across and down it
  const strips = fine ? Math.max(8, Math.round(L.width * 4)) : 6;
  for (let i = 0; i < strips; i++) {
    const x0 = (L.width * i) / strips, x1 = (L.width * (i + 1)) / strips + 0.01;
    litQuad([P(x0, 0, 0), P(x1, 0, 0), P(x1, L.height, 0), P(x0, L.height, 0)], L.wall.color, (x0 + x1) / 2, 0, 0, L.height);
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
    else (d = ROW_D[pose.row]! + 0.45), (gd = d);
    items.push({ d, draw: () => drawPerson(who, gd, f) });
  }
  const actor = sc.actor;
  if (actor) {
    items.push({
      d: actor.D,
      draw: () => {
        const [sx, sy] = P(actor.x, 0, actor.D);
        const k = Math.min(1, lightAt(actor.x, 1.3, actor.D));
        let side = 1, best = Infinity;
        for (const l of L.lamps) if (Math.abs(l.x - actor.x) < best) (best = Math.abs(l.x - actor.x)), (side = Math.sign(l.x - actor.x) || 1);
        if (!sc.lit || !L.lamps.length) for (const w of windows) if (Math.abs(w.x - actor.x) < best) (best = Math.abs(w.x - actor.x)), (side = Math.sign(w.x - actor.x) || 1);
        actor.draw(sx, sy, S(actor.D), { k, warm, side, rim: sc.lit ? Math.max(0.45, k - 0.2) : 0.25 });
      },
    });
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
      g.addColorStop(0, rgb([255, 200, 130], 0.13));
      g.addColorStop(1, rgb([255, 180, 110], 0.01));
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
      gr.addColorStop(0, rgb([255, 214, 150], 0.35));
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
  const aD = sc.actor?.D ?? 1.5;
  return { hits, toX: (sx: number) => camX + (sx - cx) / (k * (Dc / Math.max(0.3, Dc - aD))) };

  // =========================================================================================

  function band(z0: number, z1: number, c: RGB): void {
    LZ = 1.3;
    LD = 0;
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
      const step = 0.42;
      for (let X = step / 2; X < L.width; X += step) {
        for (let Z = 0.4; Z < L.height - 0.5; Z += step * 1.25) {
          const off = (Math.round(Z / (step * 1.25)) % 2) * step / 2;
          const p = P(X + off, Z, 0);
          const s = k * 0.075;
          ctx.fillStyle = rgb(scale(wallTone(X + off, 1, Z), L.wall.pattern < 2 ? 0.8 : 1.14), 0.75);
          ctx.beginPath();
          if (L.wall.pattern % 2 === 0) {
            // a fleur motif: a tall centre petal, two curling side petals, a band
            ctx.moveTo(p[0], p[1] - s * 1.4);
            ctx.quadraticCurveTo(p[0] + s * 0.5, p[1] - s * 0.4, p[0], p[1] + s * 0.2);
            ctx.quadraticCurveTo(p[0] - s * 0.5, p[1] - s * 0.4, p[0], p[1] - s * 1.4);
            ctx.moveTo(p[0] - s * 0.1, p[1] - s * 0.1);
            ctx.quadraticCurveTo(p[0] - s * 1.0, p[1] - s * 0.9, p[0] - s * 0.9, p[1] + s * 0.1);
            ctx.quadraticCurveTo(p[0] - s * 0.6, p[1] - s * 0.3, p[0] - s * 0.1, p[1] + s * 0.15);
            ctx.moveTo(p[0] + s * 0.1, p[1] - s * 0.1);
            ctx.quadraticCurveTo(p[0] + s * 1.0, p[1] - s * 0.9, p[0] + s * 0.9, p[1] + s * 0.1);
            ctx.quadraticCurveTo(p[0] + s * 0.6, p[1] - s * 0.3, p[0] + s * 0.1, p[1] + s * 0.15);
            ctx.rect(p[0] - s * 0.45, p[1] + s * 0.2, s * 0.9, s * 0.16);
            ctx.moveTo(p[0], p[1] + s * 0.4);
            ctx.lineTo(p[0] + s * 0.2, p[1] + s * 0.8);
            ctx.lineTo(p[0] - s * 0.2, p[1] + s * 0.8);
          } else ctx.rect(p[0] - s * 0.12, p[1] - s * 1.6, s * 0.24, s * 3.2);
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
    // a grid of tiles, each lit where it lies
    const n = fine ? 12 : 3, m = fine ? Math.max(8, Math.round(L.width * 2)) : 4;
    for (let i = 0; i < n; i++) {
      const d0 = (Dmax * i) / n, d1 = (Dmax * (i + 1)) / n;
      for (let j = 0; j < m; j++) {
        const x0 = -2 + ((L.width + 4) * j) / m, x1 = -2 + ((L.width + 4) * (j + 1)) / m + 0.02;
        LZ = 0;
        LD = (d0 + d1) / 2;
        poly([P(x0, 0, d0), P(x1, 0, d0), P(x1, 0, d1 + 0.02), P(x0, 0, d1 + 0.02)], rgb(tone(base, (x0 + x1) / 2)));
      }
    }
    if (sc.lit && fine && L.floor !== "carpet") {
      // a polished or waxed floor gives the lamps back in soft streaks
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.filter = `blur(${Math.max(1, k * 0.05)}px)`;
      const shine = L.floor === "tile" ? 0.32 : 0.2;
      for (const l of L.lamps) {
        const a = P(l.x, 0, 0.9), b = P(l.x, 0, Math.min(Dmax, 3.2));
        const w = S(0.9) * 0.22;
        const g = ctx.createLinearGradient(0, a[1], 0, b[1]);
        g.addColorStop(0, rgb([255, 200, 130], shine));
        g.addColorStop(1, rgb([255, 170, 90], 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(a[0] - w * 0.6, a[1]);
        ctx.lineTo(a[0] + w * 0.6, a[1]);
        ctx.lineTo(b[0] + w * 1.4, b[1]);
        ctx.lineTo(b[0] - w * 1.4, b[1]);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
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
    LZ = 1.3;
    LD = 0;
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
    LZ = 1.3;
    LD = 0;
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
    LZ = 1.3;
    LD = 0;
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
    LZ = (Z0 + Z1) / 2;
    LD = D1;
    const front = [P(X0, Z0, D1), P(X1, Z0, D1), P(X1, Z1, D1), P(X0, Z1, D1)] as [number, number][];
    const sideX = X1 < camX ? X1 : X0 > camX ? X0 : null;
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
        // the sheet hanging over the side, and folds in the blanket
        LZ = 0.4;
        const sh0 = P(X0 + 0.6, 0.5, D1 + 0.05), sh1 = P(X1 - 0.1, 0.5, D1 + 0.05), sh2 = P(X1 - 0.2, 0.2, D1 + 0.06), sh3 = P(X0 + 0.75, 0.24, D1 + 0.06);
        ctx.fillStyle = rgb(tone(poor ? [176, 170, 154] : [204, 200, 190], f.x));
        ctx.beginPath();
        ctx.moveTo(sh0[0], sh0[1]);
        ctx.lineTo(sh1[0], sh1[1]);
        ctx.lineTo(sh2[0], sh2[1]);
        for (let i = 1; i < 6; i++) { const q = P(X1 - 0.2 - ((f.w - 0.95) * i) / 6, 0.2 + (i % 2) * 0.06, D1 + 0.06); ctx.lineTo(q[0], q[1]); }
        ctx.lineTo(sh3[0], sh3[1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = inkW;
        ctx.stroke();
        if (fine) {
          ctx.strokeStyle = rgb(tone(scale(cover, 0.6), f.x));
          ctx.beginPath();
          for (let i = 0; i < 4; i++) {
            const a = P(X0 + 0.8 + i * 0.3, messy ? 0.6 : 0.55, D0 + 0.2), b = P(X0 + 1.0 + i * 0.3, 0.5, D1 + 0.04);
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
          }
          ctx.stroke();
        }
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
      case "chair": case "deskchair": {
        const c: RGB = f.kind === "deskchair" ? [70, 50, 38] : wood;
        const seat = 0.46;
        // the back: two posts, a curved top rail and slats, as in apartment.png
        box(X0 + 0.02, X0 + 0.06, 0, f.h, D0, D0 + 0.04, scale(c, 0.9), true);
        box(X1 - 0.06, X1 - 0.02, 0, f.h, D0, D0 + 0.04, scale(c, 0.9), true);
        box(X0 + 0.02, X1 - 0.02, f.h - 0.12, f.h, D0, D0 + 0.04, c, true);
        if (f.kind === "chair") for (let i = 1; i <= 3; i++) { const x = X0 + 0.06 + ((f.w - 0.12) * i) / 4; box(x - 0.015, x + 0.015, seat + 0.03, f.h - 0.1, D0 + 0.005, D0 + 0.03, scale(c, 0.85), false); }
        else box(X0 + 0.05, X1 - 0.05, seat + 0.1, f.h - 0.1, D0, D0 + 0.05, [96, 40, 34], true);
        box(X0 + 0.04, X0 + 0.08, 0, seat - 0.04, D1 - 0.05, D1 - 0.01, scale(c, 0.8), false);
        box(X1 - 0.08, X1 - 0.04, 0, seat - 0.04, D1 - 0.05, D1 - 0.01, scale(c, 0.8), false);
        box(X0, X1, seat - 0.05, seat, D0, D1, c);
        break;
      }
      case "stool": {
        // a bar stool: chrome legs, a round red seat
        const seat = 0.76;
        ctx.strokeStyle = rgb(tone([170, 170, 176], f.x));
        ctx.lineWidth = Math.max(1, S(D1) * 0.025);
        const mid = (D0 + D1) / 2;
        const top = P(f.x, seat - 0.05, mid);
        ctx.beginPath();
        for (const [dx, dd] of [[-0.15, 0.12], [0.15, 0.12], [-0.12, -0.1], [0.12, -0.1]] as const) {
          const b = P(f.x + dx, 0, mid + dd);
          ctx.moveTo(top[0], top[1]);
          ctx.lineTo(b[0], b[1]);
        }
        const r0 = P(f.x - 0.14, 0.3, mid + 0.1), r1 = P(f.x + 0.14, 0.3, mid + 0.1);
        ctx.moveTo(r0[0], r0[1]);
        ctx.lineTo(r1[0], r1[1]);
        ctx.stroke();
        const sp = P(f.x, seat, mid), sr = S(mid) * 0.2;
        ctx.fillStyle = rgb(tone([70, 26, 24], f.x));
        ctx.fillRect(sp[0] - sr, sp[1], sr * 2, sr * 0.45);
        ctx.fillStyle = rgb(tone([130, 44, 38], f.x));
        ctx.beginPath();
        ctx.ellipse(sp[0], sp[1], sr, sr * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = inkW;
        ctx.stroke();
        break;
      }
      case "armchair": case "sofa": case "booth": {
        const c: RGB = f.kind === "booth" ? [110, 40, 40] : ([[110, 46, 44], [70, 80, 66], [120, 100, 76], [72, 66, 90]] as RGB[])[Math.floor(f.variant * 4)]!;
        const worn = L.means === "poor" ? 0.85 : 1;
        // back with a rounded top, seat cushions, rolled arms, short feet
        box(X0, X1, 0.42, f.h - 0.08, D0, D0 + 0.22, scale(c, 0.92 * worn));
        LZ = f.h;
        const t0 = P(X0 + 0.04, f.h - 0.08, D0 + 0.11), t1 = P(X1 - 0.04, f.h - 0.08, D0 + 0.11);
        ctx.fillStyle = rgb(tone(scale(c, 1.05 * worn), f.x));
        ctx.beginPath();
        ctx.moveTo(t0[0], t0[1]);
        ctx.quadraticCurveTo((t0[0] + t1[0]) / 2, t0[1] - S(D0) * 0.16, t1[0], t1[1]);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = ink;
        ctx.lineWidth = inkW;
        ctx.stroke();
        for (const fx of [X0 + 0.04, X1 - 0.08]) box(fx, fx + 0.04, 0, 0.06, D1 - 0.08, D1 - 0.04, [40, 30, 24], false);
        box(X0, X1, 0.06, 0.3, D0, D1, scale(c, 0.85 * worn));
        const nC = f.kind === "sofa" ? 2 : 1;
        for (let i = 0; i < nC; i++) {
          const a = X0 + 0.14 + ((f.w - 0.28) * i) / nC, b = X0 + 0.14 + ((f.w - 0.28) * (i + 1)) / nC;
          box(a + 0.01, b - 0.01, 0.3, 0.44, D0 + 0.18, D1 + 0.02, scale(c, 1.05 * worn));
        }
        for (const [a, b] of [[X0, X0 + 0.16], [X1 - 0.16, X1]] as const) {
          box(a, b, 0.3, 0.62, D0, D1, scale(c, worn));
          const e = P((a + b) / 2, 0.62, D1), r = S(D1) * 0.08;
          ctx.fillStyle = rgb(tone(scale(c, 1.15 * worn), f.x));
          ctx.beginPath();
          ctx.ellipse(e[0], e[1], r, r * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        break;
      }
      case "table": case "desk": case "coffeetable": case "roundtable": case "workbench": {
        const top = f.kind === "coffeetable" ? 0.45 : f.kind === "workbench" ? 0.9 : 0.76;
        const c: RGB = f.kind === "workbench" ? [100, 82, 60] : wood;
        if (f.kind === "desk") {
          box(X0, X0 + 0.45, 0, top - 0.05, D0, D1, scale(c, 0.92));
          box(X1 - 0.45, X1, 0, top - 0.05, D0, D1, scale(c, 0.92));
          if (fine) for (const xx of [X0, X1 - 0.45]) for (let i = 0; i < 3; i++) {
            const a = P(xx + 0.05, top - 0.12 - i * 0.22, D1 + 0.002), b = P(xx + 0.4, top - 0.3 - i * 0.22, D1 + 0.002);
            ctx.strokeStyle = rgb(tone(scale(c, 0.6), f.x));
            ctx.lineWidth = inkW;
            ctx.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
            const kn = P(xx + 0.225, top - 0.21 - i * 0.22, D1 + 0.002);
            ctx.fillStyle = rgb(tone([190, 160, 100], f.x));
            ctx.fillRect(kn[0] - S(D1) * 0.03, kn[1], S(D1) * 0.06, Math.max(1, S(D1) * 0.012));
          }
        } else {
          // tapered legs and an apron under a thick top
          for (const xx of [X0 + 0.04, X1 - 0.09]) for (const dd of [D0 + 0.04, D1 - 0.09]) box(xx, xx + 0.05, 0, top - 0.05, dd, dd + 0.05, scale(c, 0.8), dd > D0 + 0.1);
          if (f.kind !== "roundtable") box(X0 + 0.04, X1 - 0.04, top - 0.14, top - 0.05, D0 + 0.04, D1 - 0.04, scale(c, 0.85));
        }
        if (f.kind === "roundtable") {
          const e = P(f.x, top, (D0 + D1) / 2), r = S(D1) * f.w * 0.55;
          ctx.fillStyle = rgb(tone(scale(c, 0.8), f.x));
          ctx.fillRect(e[0] - r, e[1], r * 2, S(D1) * 0.05);
          ctx.fillStyle = rgb(tone(scale(c, 1.2), f.x));
          ctx.beginPath();
          ctx.ellipse(e[0], e[1], r, r * 0.22, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = ink;
          ctx.stroke();
        } else box(X0, X1, top - 0.05, top, D0, D1, c);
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
            const bottles = L.type === "barroom" || L.type === "diningroom" || L.type === "cellar" || L.type === "dancefloor";
            const c: RGB = bottles ? ([[90, 120, 70], [150, 96, 40], [70, 50, 40], [170, 150, 110], [60, 90, 80]] as RGB[])[(i * 2 + j) % 5]! : L.type === "records" || L.type === "archive" ? [176, 160, 120] : ([[120, 40, 36], [60, 70, 90], [130, 110, 70], [70, 90, 60], [150, 140, 110]] as RGB[])[(i * 3 + j) % 5]!;
            if (bottles) {
              // a bottle: body, shoulder, neck, with a glint
              const bw = ((f.w - 0.16) / n) * 0.7, bh = (z2 - z) * (0.75 + 0.2 * hash01(i, j, 5));
              LZ = z + bh / 2;
              const b0 = P(x, z, D1 - 0.12), b1 = P(x + bw, z + bh * 0.62, D1 - 0.12), nk = P(x + bw * 0.35, z + bh, D1 - 0.12), nk2 = P(x + bw * 0.65, z + bh * 0.62, D1 - 0.12);
              ctx.fillStyle = rgb(tone(c, x));
              ctx.beginPath();
              ctx.moveTo(b0[0], b0[1]);
              ctx.lineTo(b1[0], b0[1]);
              ctx.lineTo(b1[0], b1[1]);
              ctx.lineTo(nk2[0], b1[1] - (b0[1] - b1[1]) * 0.25);
              ctx.lineTo(nk2[0], nk[1]);
              ctx.lineTo(nk[0], nk[1]);
              ctx.lineTo(nk[0], b1[1] - (b0[1] - b1[1]) * 0.25);
              ctx.lineTo(b0[0], b1[1]);
              ctx.closePath();
              ctx.fill();
              if (sc.lit) {
                ctx.fillStyle = "rgba(255,230,180,0.45)";
                ctx.fillRect(b0[0] + (b1[0] - b0[0]) * 0.2, b1[1] + (b0[1] - b1[1]) * 0.15, Math.max(1, (b1[0] - b0[0]) * 0.15), (b0[1] - b1[1]) * 0.6);
              }
            } else box(x, x + (f.w - 0.16) / n * 0.8, z, z + hgt, D1 - 0.3, D1 - 0.08, c, false);
          }
        }
        break;
      }
      case "radio": box(X0, X1, 0, f.h, D0, D1, wood); if (fine) { const p = P(f.x, f.h * 0.65, D1); ctx.fillStyle = rgb(tone([200, 170, 100], f.x)); ctx.beginPath(); ctx.arc(p[0], p[1], S(D1) * 0.12, 0, Math.PI * 2); ctx.fill(); } break;
      case "register": box(X0, X1, 1.0, 1.3, D0, D1, [150, 140, 120]); break;
      case "crates": box(X0, X1, 0, f.h, D0, D1, [130, 104, 70]); if (fine) { ctx.strokeStyle = rgb(tone([90, 70, 46], f.x)); const a = P(X0, 0, D1), b = P(X1, f.h, D1); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); } break;
      case "barrels": case "trunk": case "suitcase": box(X0, X1, 0, f.h, D0, D1, f.kind === "barrels" ? [104, 70, 44] : f.kind === "suitcase" ? [110, 80, 54] : [80, 60, 44]); break;
      case "piano": box(X0, X1, 0, f.h, D0, D1, [24, 22, 24]); box(X0 + 0.1, X1 - 0.1, 0.7, 0.76, D1, D1 + 0.15, [220, 214, 200]); break;
      case "press": {
        // a rotary press: iron side frames, a bed, inked rollers, a flywheel and the paper web
        const iron: RGB = [38, 42, 44];
        box(X0, X0 + 0.25, 0, f.h, D0, D1, iron);
        box(X1 - 0.25, X1, 0, f.h, D0, D1, iron);
        box(X0 + 0.25, X1 - 0.25, 0, 0.7, D0 + 0.1, D1 - 0.1, [52, 56, 58]);
        if (fine) {
          // the paper web running over the rollers
          const web = [P(X0 + 0.3, 0.85, D1 - 0.05), P(X1 - 0.3, 1.55, D1 - 0.05), P(X1 - 0.3, 1.62, D1 - 0.05), P(X0 + 0.3, 0.92, D1 - 0.05)] as [number, number][];
          poly(web, rgb(tone([214, 206, 184], f.x)), false);
          const rolls = 5;
          for (let i = 0; i < rolls; i++) {
            const x = X0 + 0.45 + ((f.w - 0.9) * i) / (rolls - 1), z = 0.95 + (0.6 * i) / (rolls - 1) + (i % 2 ? 0.22 : -0.08);
            const c = P(x, z, D1);
            const r = S(D1) * (i % 2 ? 0.17 : 0.2);
            ctx.fillStyle = rgb(tone(i % 2 ? [24, 24, 28] : [72, 76, 78], x));
            ctx.beginPath(); ctx.arc(c[0], c[1], r, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = rgb(tone([150, 150, 146], x), 0.8);
            ctx.beginPath(); ctx.arc(c[0], c[1], r * 0.25, 0, Math.PI * 2); ctx.fill();
          }
          // flywheel on the near frame
          const fc = P(X0 + 0.12, 1.1, D1 + 0.05);
          const fr = S(D1) * 0.62;
          ctx.strokeStyle = rgb(tone([30, 32, 34], X0));
          ctx.lineWidth = Math.max(2, S(D1) * 0.07);
          ctx.beginPath(); ctx.arc(fc[0], fc[1], fr, 0, Math.PI * 2);
          for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + sc.time * (sc.people.length ? 1.5 : 0); ctx.moveTo(fc[0], fc[1]); ctx.lineTo(fc[0] + Math.cos(a) * fr, fc[1] + Math.sin(a) * fr); }
          ctx.stroke();
          // a stack of printed sheets at the delivery end
          box(X1 - 0.75, X1 - 0.3, 0.7, 0.86, D1 - 0.5, D1 - 0.08, [206, 198, 176]);
        }
        break;
      }
      case "machine": case "switchboard": {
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
    LZ = 1.3;
    LD = 0;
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
      // a dark metal dome (or a wide enamel industrial one), lit from under, as in bar.png
      const wdt = l.kind === "industrial" ? 0.34 : 0.26, hgt = 0.2;
      const body = l.kind === "industrial" ? tone([60, 70, 66], l.x) : tone([34, 30, 28], l.x);
      ctx.fillStyle = rgb(body);
      ctx.beginPath();
      ctx.moveTo(p[0] - s * wdt, p[1] + s * hgt);
      ctx.bezierCurveTo(p[0] - s * wdt, p[1] - s * 0.02, p[0] - s * 0.08, p[1] - s * 0.04, p[0] - s * 0.03, p[1] - s * 0.05);
      ctx.lineTo(p[0] + s * 0.03, p[1] - s * 0.05);
      ctx.bezierCurveTo(p[0] + s * 0.08, p[1] - s * 0.04, p[0] + s * wdt, p[1] - s * 0.02, p[0] + s * wdt, p[1] + s * hgt);
      ctx.closePath();
      ctx.fill();
      // a soft highlight down one side and a rim
      ctx.fillStyle = rgb(scale(body, 2.2), 0.35);
      ctx.beginPath();
      ctx.moveTo(p[0] - s * wdt * 0.7, p[1] + s * hgt * 0.9);
      ctx.quadraticCurveTo(p[0] - s * wdt * 0.6, p[1] + s * 0.02, p[0] - s * 0.04, p[1] - s * 0.03);
      ctx.lineTo(p[0] - s * 0.02, p[1]);
      ctx.quadraticCurveTo(p[0] - s * wdt * 0.4, p[1] + s * 0.05, p[0] - s * wdt * 0.45, p[1] + s * hgt * 0.9);
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = inkW;
      ctx.stroke();
      if (on) {
        const g = ctx.createRadialGradient(p[0], p[1] + s * hgt, 0, p[0], p[1] + s * hgt, s * wdt);
        g.addColorStop(0, "rgb(255,246,214)");
        g.addColorStop(0.6, "rgb(255,214,140)");
        g.addColorStop(1, "rgb(220,150,70)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(p[0], p[1] + s * hgt, s * wdt * 0.96, s * 0.045, 0, 0, Math.PI * 2);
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
    // standing, seated or working: the full figure
    LZ = 1.2;
    LD = D;
    const lamp = L.lamps.reduce((b, l) => (Math.abs(l.x - X) < Math.abs(b - X) ? l.x : b), L.width / 2);
    const lightSide = sc.lit ? (lamp < X ? -1 : 1) : (windows.length ? (windows.reduce((b, w) => (Math.abs(w.x - X) < Math.abs(b - X) ? w.x : b), windows[0]!.x) < X ? -1 : 1) : 1);
    const feet = P(X, 0, D);
    const k = Math.min(1, lightAt(X, 1.2, D));
    const fr = drawWalker(ctx, feet[0], feet[1], s, lookOf(person, false, who.indoorsAtHome), pose.facing, 0, false,
      { k, warm, side: lightSide, rim: sc.lit ? Math.max(0.3, k - 0.2) : sc.neon && sc.night > 0.5 ? 0.35 : 0.15 },
      { pose: pose.kind === "sit" ? "sit" : pose.kind === "work" ? "work" : "stand", seatZ: seatF && seatF.kind === "stool" ? 0.76 : 0.46, time: sc.time, idle: Math.floor(hash01(person.id, 71) * 4) });
    hits.push({ person: person.id, x0: fr.x0, y0: fr.y0, x1: fr.x1, y1: fr.y1 });
    if (hover) {
      // cyan brackets round the figure, as in bar.png
      ctx.save();
      ctx.strokeStyle = rgb(PALETTE.cyan);
      ctx.shadowColor = rgb(PALETTE.cyan);
      ctx.shadowBlur = 10;
      ctx.lineWidth = 1.6;
      const m = s * 0.05, c = s * 0.12;
      const [x0, y0, x1, y1] = [fr.x0 - m, fr.y0 - m, fr.x1 + m, fr.y1 + m];
      ctx.beginPath();
      ctx.moveTo(x0, y0 + c); ctx.lineTo(x0, y0); ctx.lineTo(x0 + c, y0);
      ctx.moveTo(x1 - c, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + c);
      ctx.moveTo(x1, y1 - c); ctx.lineTo(x1, y1); ctx.lineTo(x1 - c, y1);
      ctx.moveTo(x0 + c, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - c);
      ctx.stroke();
      ctx.restore();
      nameTag(person, (fr.x0 + fr.x1) / 2, fr.y0 - s * 0.06, s);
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
