import { businessOpen, formatDate, lightsOn, TICK_MINUTES, type Building } from "@loose-ends/sim";
import { Camera, drawNeonText, filmTreatment, FONT, hash01, mix, PALETTE, rgb, scale, type RGB, type V3 } from "@loose-ends/render";
import type { PointerInfo, Screen, Shell } from "../shell";
import { entranceOf, frontageOf, walk, type Frontage, type Walker } from "../explore";
import { outside } from "../interior/scene";
import { DETECTIVE, drawWalker, lookOf, type WalkLight } from "../interior/walker";
import { buildExterior, GROUND_FLOOR, UPPER_FLOOR, type Exterior } from "./street-build";
import { choicePanel, cornerHint, hhmm, type ChoiceHit } from "./hud";

/**
 * In front of a building, as in street.png: the detective on the pavement of one side of
 * a street, the fronts of that side's buildings running away up the screen with the road
 * and the far side on the left. Walk along with the arrow keys from one building to the
 * next; Enter goes in. Windows are lit when the simulation has the room's light on, the
 * lamps burn when the city's lamps are on, and every passer-by and passing car is a
 * resident on a trip along this street.
 *
 * Local coordinates: s along the street, d out from the near fronts toward the road, z up.
 */

const KERB = 3.4; // pavement width
const ROAD = 10.5; // kerb to kerb
const FAR = KERB + ROAD + 3.2; // the far fronts
const LAMP_GAP = 17;
const WALK_D = 1.7;

interface Plot { b: Building; ex: Exterior; s0: number; s1: number; depth: number; name: string; near: boolean }

const WALLS: RGB[] = [
  [104, 62, 48], [92, 58, 46], [118, 74, 56], [84, 66, 58], [96, 80, 66], [76, 58, 52],
];

export function frontScreen(shell: Shell): Screen {
  let live = shell.live;
  let city = live.world.city;
  let fr: Frontage;
  let sgn = 1;
  let near: Plot[] = [];
  let far: Plot[] = [];
  let lampS: number[] = [];
  let me: Walker = { x: 0, facing: -1, phase: 0, moving: false };
  let camS = 0;
  let held = { left: false, right: false, shift: false };
  let target: number | null = null;
  let choice = 0, hoverChoice = -1;
  let hits: ChoiceHit[] = [];
  let labelHits: { x0: number; y0: number; x1: number; y1: number; to: number }[] = [];
  let time = 0;
  const cam = new Camera();
  let W = 1, H = 1, u = 1;

  const bizName = new Map<number, string>();
  function setup(buildingId: number): void {
    live = shell.live;
    city = live.world.city;
    bizName.clear();
    for (const z of live.world.pop.businesses) if (!bizName.has(z.building)) bizName.set(z.building, z.name);
    fr = frontageOf(city, buildingId);
    sgn = fr.horizontal ? -fr.side : fr.side;
    const roomsOf = (b: Building) => b.rooms.map((r) => city.rooms[r]!);
    const plot = (p: { building: number; s0: number; s1: number }, isNear: boolean): Plot => {
      const b = city.buildings[p.building]!;
      const a = sgn * p.s0, c = sgn * p.s1;
      return {
        b, ex: buildExterior(city, b, roomsOf(b), bizName.get(b.id) ?? b.name ?? null),
        s0: Math.min(a, c), s1: Math.max(a, c),
        depth: Math.max(6, fr.horizontal ? b.y1 - b.y0 : b.x1 - b.x0),
        name: bizName.get(b.id) ?? b.name ?? b.address, near: isNear,
      };
    };
    near = fr.near.map((p) => plot(p, true)).sort((p, q) => p.s0 - q.s0);
    far = fr.far.map((p) => plot(p, false)).sort((p, q) => p.s0 - q.s0);
    const lo = Math.min(near[0]!.s0, far[0]?.s0 ?? Infinity) - 80, hi = Math.max(near[near.length - 1]!.s1, far[far.length - 1]?.s1 ?? -Infinity) + 80;
    lampS = [];
    const off = hash01(fr.street, 3) * LAMP_GAP;
    for (let s = Math.floor((lo - off) / LAMP_GAP) * LAMP_GAP + off; s < hi; s += LAMP_GAP) lampS.push(s);
    const here = near.find((p) => p.b.id === buildingId)!;
    me = { x: doorS(here), facing: -1, phase: 0, moving: false };
    camS = me.x;
    choice = 0;
  }

  /** Local s of a point on a building's front wall, s metres from the wall's start. */
  function wallS(p: Plot, s: number): number {
    const w = p.ex.walls[p.ex.door!.wall]!;
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const x = w.a[0] + ((w.b[0] - w.a[0]) * s) / len, y = w.a[1] + ((w.b[1] - w.a[1]) * s) / len;
    return sgn * (fr.horizontal ? x : y);
  }
  const doorS = (p: Plot) => wallS(p, p.ex.door!.s);
  const floorZ = (f: number) => (f === 0 ? 0 : GROUND_FLOOR + (f - 1) * UPPER_FLOOR);
  const mid = (p: Plot) => (p.s0 + p.s1) / 2;
  const current = () => near.find((p) => me.x >= p.s0 && me.x <= p.s1) ?? near.reduce((a, p) => (Math.abs(mid(p) - me.x) < Math.abs(mid(a) - me.x) ? p : a), near[0]!);

  setup(Number(shell.params.get("b") ?? shell.params.get("building") ?? defaultBuilding()));

  function defaultBuilding(): number {
    // the busiest open bar, club, hotel or diner; else the first building
    const open = live.world.pop.businesses.filter((z) => ["bar", "club", "hotel", "diner"].includes(z.kind) && businessOpen(z, live.tick));
    return open[0]?.building ?? 0;
  }

  // ---- light ----------------------------------------------------------------------
  let env = outside(live);
  const lit = () => env.lamps;
  function lampLight(s: number, d: number): number {
    if (!lit()) return 0;
    let k = 0;
    for (const l of lampS) {
      const dist = Math.hypot(l - s, (d - (KERB - 0.7)) * 1.2);
      if (dist < 12) k += Math.pow(1 - dist / 12, 1.6);
    }
    return Math.min(1, k);
  }
  const ambient = () => 0.72 + (1 - env.night) * 0.25;
  function wallColour(c: RGB, k: number): RGB {
    const night = env.night;
    const base = mix(c, [44, 54, 70], night * 0.72);
    return mix(scale(base, ambient() + 0.1 * (1 - night)), mult(c, [255, 190, 120]), k * 0.9 * night);
  }

  // ---- projection helpers -----------------------------------------------------------
  const P = (s: number, d: number, z: number): V3 => [s, d, z];
  function fillQuad(ctx: CanvasRenderingContext2D, pts: V3[], style: string | CanvasGradient): [number, number][] | null {
    const q = cam.projectPoly(pts);
    if (!q) return null;
    ctx.fillStyle = style;
    ctx.beginPath();
    q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
    return q;
  }
  function pathOf(ctx: CanvasRenderingContext2D, q: [number, number][]): void {
    ctx.beginPath();
    q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  // ---- scene ------------------------------------------------------------------------
  function placeCamera(): void {
    cam.lookAt([camS + 19, KERB + ROAD - 1, 14], [camS - 7, 0.5, 0], W, H, 50);
  }

  function drawSky(ctx: CanvasRenderingContext2D): void {
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.7);
    g.addColorStop(0, rgb(env.skyTop));
    g.addColorStop(1, rgb(env.skyLow));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // the city beyond: blocks and a few lit windows, far away up the street
    const vx = cam.project(P(camS - 400, KERB + ROAD / 2, 0));
    const hz = vx ? vx[1] : H * 0.3;
    const sil = mix(env.skyLow, [16, 20, 30], 0.55);
    for (let i = 0; i < 46; i++) {
      const x = ((i * 47 + Math.floor(hash01(fr.street, i) * 30)) % 100) / 100 * W * 1.1 - W * 0.05;
      const bw = W * (0.03 + hash01(fr.street, i, 2) * 0.05);
      const bh = H * (0.05 + hash01(fr.street, i, 3) * 0.16);
      ctx.fillStyle = rgb(mix(sil, env.skyLow, 0.25 * hash01(i, 9)));
      ctx.fillRect(x, hz - bh, bw, bh + H);
      if (env.night > 0.4) {
        for (let k = 0; k < 6; k++) {
          if (hash01(fr.street, i, k, 4) > 0.45) continue;
          ctx.fillStyle = rgb(PALETTE.amber, 0.55);
          ctx.fillRect(x + bw * (0.15 + 0.7 * hash01(i, k, 5)), hz - bh * (0.2 + 0.7 * hash01(i, k, 6)), Math.max(1.5, W * 0.0025), Math.max(2, H * 0.006));
        }
      }
    }
    ctx.fillStyle = rgb(mix(env.skyLow, [20, 24, 32], 0.3), 0.5);
    ctx.fillRect(0, hz - H * 0.02, W, H);
  }

  function drawGround(ctx: CanvasRenderingContext2D): void {
    const lo = camS - 260, hi = camS + 30;
    const wet = Math.min(1, live.wetness());
    // far pavement, road, kerb, near pavement
    fillQuad(ctx, [P(lo, KERB + ROAD, 0), P(hi, KERB + ROAD, 0), P(hi, FAR + 0.2, 0), P(lo, FAR + 0.2, 0)], rgb(wallColour([70, 72, 78], 0)));
    const roadTop = cam.project(P(camS - 120, KERB + ROAD / 2, 0)), roadBot = cam.project(P(camS + 10, KERB + ROAD / 2, 0));
    let roadFill: string | CanvasGradient = rgb(wallColour([52, 58, 68], 0));
    if (roadTop && roadBot) {
      const g = ctx.createLinearGradient(0, roadTop[1], 0, roadBot[1]);
      g.addColorStop(0, rgb(mix(wallColour([58, 66, 78], 0), env.skyLow, 0.35)));
      g.addColorStop(1, rgb(wallColour([46, 52, 62], 0)));
      roadFill = g;
    }
    const road = fillQuad(ctx, [P(lo, KERB, -0.15), P(hi, KERB, -0.15), P(hi, KERB + ROAD, -0.15), P(lo, KERB + ROAD, -0.15)], roadFill);
    fillQuad(ctx, [P(lo, KERB, 0), P(hi, KERB, 0), P(hi, KERB, -0.15), P(lo, KERB, -0.15)], rgb(wallColour([96, 98, 104], 0.2)));
    const pave = fillQuad(ctx, [P(lo, 0, 0), P(hi, 0, 0), P(hi, KERB, 0), P(lo, KERB, 0)], rgb(wallColour([82, 84, 90], 0)));
    // paving joints
    if (pave) {
      ctx.save();
      pathOf(ctx, pave);
      ctx.clip();
      ctx.strokeStyle = "rgba(0,0,0,0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let s = Math.floor(lo / 1.5) * 1.5; s < hi; s += 1.5) {
        const a = cam.project(P(s, 0, 0)), b = cam.project(P(s, KERB, 0));
        if (a && b) (ctx.moveTo(a[0], a[1]), ctx.lineTo(b[0], b[1]));
      }
      for (let d = 1.13; d < KERB; d += 1.13) {
        const a = cam.project(P(lo, d, 0)), b = cam.project(P(hi, d, 0));
        if (a && b) (ctx.moveTo(a[0], a[1]), ctx.lineTo(b[0], b[1]));
      }
      ctx.stroke();
      ctx.restore();
    }
    // lamp pools on the pavement and road
    if (lit()) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const l of lampS) {
        if (l > camS + 20 || l < camS - 140) continue;
        const c = cam.project(P(l, KERB - 1.2, 0));
        if (!c) continue;
        const r = cam.scaleAt(c[2]) * 5.5;
        const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
        g.addColorStop(0, rgb(PALETTE.amber, 0.34 * env.night));
        g.addColorStop(0.5, rgb(PALETTE.amberDeep, 0.12 * env.night));
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.save();
        ctx.translate(c[0], c[1]);
        ctx.scale(1, 0.55);
        ctx.translate(-c[0], -c[1]);
        ctx.fillRect(c[0] - r, c[1] - r, 2 * r, 2 * r);
        ctx.restore();
      }
      ctx.restore();
    }
    // the centre line
    {
      ctx.strokeStyle = rgb(wallColour([170, 168, 150], 0.1), 0.5);
      ctx.lineWidth = Math.max(1, u * 2);
      ctx.beginPath();
      for (let s0 = Math.floor(lo / 6) * 6; s0 < hi; s0 += 6) {
        const a = cam.project(P(s0, KERB + ROAD / 2, -0.15)), b = cam.project(P(s0 + 2.2, KERB + ROAD / 2, -0.15));
        if (a && b) (ctx.moveTo(a[0], a[1]), ctx.lineTo(b[0], b[1]));
      }
      ctx.stroke();
    }
    if (env.rain > 0 && road) {
      ctx.save();
      pathOf(ctx, road);
      ctx.clip();
      ctx.strokeStyle = "rgba(170,190,210,0.16)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 60; i++) {
        const age = (time * 1.3 + hash01(i, 21)) % 1;
        const cyc = Math.floor(time * 1.3 + hash01(i, 21));
        const q = cam.project(P(camS - 70 * hash01(i, cyc, 22) + 10, KERB + 0.5 + (ROAD - 1) * hash01(i, cyc, 23), -0.15));
        if (!q) continue;
        const r = cam.scaleAt(q[2]) * (0.15 + age * 0.5);
        ctx.globalAlpha = 1 - age;
        ctx.beginPath();
        ctx.ellipse(q[0], q[1], r, r * 0.4, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    // wet road: the lamps and lit windows shine back in long streaks
    if (road && wet > 0.05) {
      ctx.save();
      pathOf(ctx, road);
      ctx.clip();
      ctx.globalCompositeOperation = "lighter";
      const streak = (s: number, d: number, z: number, c: RGB, a: number, wide: number) => {
        const top = cam.project(P(s, d, 0));
        const src = cam.project(P(s, d - 0.01, z));
        if (!top || !src) return;
        const len = Math.max(20, (top[1] - src[1]) * 0.9);
        const w = Math.max(2, cam.scaleAt(top[2]) * wide);
        const n = 44;
        const seed = Math.round(s * 10);
        const tt = Math.floor(time * 6);
        for (let k = 0; k < n; k++) {
          const y0 = top[1] + (len * k) / n;
          const ww = w * (0.35 + 0.5 * hash01(seed, k, tt)) * (1 - k / n * 0.4);
          const wob = Math.sin(k * 0.7 + time * 2 + seed) * w * 0.18;
          ctx.fillStyle = rgb(c, a * wet * 0.6 * Math.pow(1 - k / n, 1.6));
          ctx.fillRect(top[0] - ww / 2 + wob, y0, ww, Math.max(1, (len / n) * 0.6));
        }
      };
      if (lit()) for (const l of lampS) if (l < camS + 20 && l > camS - 160) streak(l, KERB + 0.5, 4.8, PALETTE.amber, 0.5 * env.night, 0.6);
      for (const p of near) for (const wv of p.ex.walls[p.ex.door!.wall]!.windows) {
        if (wv.floor > 1 || !lightsOn(live.world, wv.room, live.sky())) continue;
        const s = wallS(p, wv.s);
        if (s < camS - 160 || s > camS + 20) continue;
        streak(s - 1.5, KERB + 0.4, floorZ(wv.floor) + wv.sill + wv.h / 2, PALETTE.amberDeep, 0.35 * env.night, wv.w * 0.4);
      }
      for (const p of far) if (p.ex.neon && neonOn(p)) streak((p.s0 + p.s1) / 2, KERB + ROAD - 0.5, 4, p.ex.neon.color, 0.35, 1.2);
      for (const p of near) if (p.ex.neon && neonOn(p)) streak(wallS(p, p.ex.neon.s), KERB + 0.6, 6, p.ex.neon.color, 0.55, 1.4);
      ctx.restore();
    }
  }

  const neonOn = (p: Plot) => {
    const biz = live.world.pop.businesses.find((z) => z.building === p.b.id);
    return env.night > 0.3 && !!biz && businessOpen(biz, live.tick);
  };

  /** A building on either side: roof, the end wall that faces the camera, then the front. */
  function drawBlock(ctx: CanvasRenderingContext2D, p: Plot): void {
    // a far building close under the camera is the roof we look out over
    const under = !p.near;
    const h = under ? Math.min(p.ex.height, cam.pos[2] - 4.5) : p.ex.height;
    const base = WALLS[Math.floor(hash01(p.b.id, 1) * WALLS.length)]!;
    const fd = p.near ? 0 : FAR; // the front's d
    const back = p.near ? -p.depth : FAR + p.depth;
    const k = p.near ? lampLight((p.s0 + p.s1) / 2, 0) * 0.35 : 0;
    // roof
    fillQuad(ctx, [P(p.s0, fd, h), P(p.s1, fd, h), P(p.s1, back, h), P(p.s0, back, h)], rgb(wallColour(scale(mix(base, [70, 76, 86], 0.6), under ? 0.62 : 0.42), 0)));
    if (under) {
      // the roofs across the street, which the camera looks out over: a parapet along
      // the street edge and chimney stacks with their pots, as in street.png
      const pc = scale(mix(base, [80, 86, 96], 0.5), 0.6);
      const n = 1 + Math.floor(hash01(p.b.id, 61) * 2);
      for (let i = 0; i < n; i++) {
        const cs = p.s0 + (p.s1 - p.s0) * (0.2 + 0.6 * hash01(p.b.id, i, 62));
        const cd = fd + 2.5 + hash01(p.b.id, i, 63) * 3;
        box(ctx, cs - 0.9, cs + 0.9, cd - 0.6, cd + 0.6, h, h + 1.2, scale(base, 0.45), 0);
        for (let j = 0; j < 3; j++) pot(ctx, cs - 0.55 + j * 0.55, cd, h + 1.2, 0.5 + 0.4 * hash01(p.b.id, i, j, 64));
      }
      box(ctx, p.s0, p.s1, fd, fd + 0.45, h, h + 0.8, pc, 0);
      return;
    }
    // end wall toward the camera
    fillQuad(ctx, [P(p.s1, fd, 0), P(p.s1, back, 0), P(p.s1, back, h), P(p.s1, fd, h)], rgb(wallColour(scale(base, 0.62), k * 0.5)));
    // the front
    const front = fillQuad(ctx, [P(p.s0, fd, 0), P(p.s1, fd, 0), P(p.s1, fd, h), P(p.s0, fd, h)], rgb(wallColour(base, k)));
    if (!front) return;
    ctx.save();
    pathOf(ctx, front);
    ctx.clip();
    // lamplight washing up the front
    if (p.near && lit()) {
      ctx.globalCompositeOperation = "lighter";
      for (const l of lampS) {
        if (l < p.s0 - 10 || l > p.s1 + 10) continue;
        const c = cam.project(P(l, 0, 3.4));
        if (!c) continue;
        const r = cam.scaleAt(c[2]) * 7.5;
        const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
        g.addColorStop(0, rgb([150, 86, 38], 0.75 * env.night));
        g.addColorStop(0.45, rgb([96, 52, 26], 0.35 * env.night));
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(c[0] - r, c[1] - r, 2 * r, 2 * r);
      }
      ctx.globalCompositeOperation = "source-over";
    }
    // darker toward the top, where the lamps don't reach
    const t0 = cam.project(P((p.s0 + p.s1) / 2, fd, h)), t1 = cam.project(P((p.s0 + p.s1) / 2, fd, 0));
    if (t0 && t1) {
      const g = ctx.createLinearGradient(0, t0[1], 0, t1[1]);
      g.addColorStop(0, `rgba(6,8,14,${0.35 * env.night})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    // string courses at each floor, and the cornice
    ctx.strokeStyle = "rgba(0,0,0,0.3)";
    ctx.lineWidth = Math.max(1, cam.scaleAt(cam.depthOf(P(p.s1, fd, 0))) * 0.12);
    ctx.beginPath();
    for (let f = 1; f < p.b.floors; f++) {
      const a = cam.project(P(p.s0, fd, floorZ(f) - 0.1)), b = cam.project(P(p.s1, fd, floorZ(f) - 0.1));
      if (a && b) (ctx.moveTo(a[0], a[1]), ctx.lineTo(b[0], b[1]));
    }
    ctx.stroke();
    ctx.restore();
    fillQuad(ctx, [P(p.s0, fd, h - 0.55), P(p.s1, fd, h - 0.55), P(p.s1, fd + (p.near ? 0.35 : -0.35), h), P(p.s0, fd + (p.near ? 0.35 : -0.35), h)], rgb(wallColour(scale(base, 0.55), 0)));
    // windows of the front wall
    const w = p.ex.walls[p.ex.door!.wall]!;
    for (const wv of w.windows) drawWindow(ctx, p, wallS(p, wv.s), floorZ(wv.floor) + wv.sill, wv.w, wv.h, wv.room, wv.blinds, wv.shop, fd);
    // the door
    const ds = doorS(p);
    const door = fillQuad(ctx, [P(ds - 0.7, fd, 0), P(ds + 0.7, fd, 0), P(ds + 0.7, fd, 2.6), P(ds - 0.7, fd, 2.6)], rgb(wallColour([30, 22, 20], 0)));
    if (door) {
      const entry = city.rooms[entranceOf(city, p.b.id)]!;
      if (lightsOn(live.world, entry.id, live.sky())) fillQuad(ctx, [P(ds - 0.6, fd, 2.15), P(ds + 0.6, fd, 2.15), P(ds + 0.6, fd, 2.5), P(ds - 0.6, fd, 2.5)], rgb(PALETTE.amber, 0.85));
      fillQuad(ctx, [P(ds - 0.85, fd + (p.near ? 0.02 : -0.02), 2.6), P(ds + 0.85, fd, 2.6), P(ds + 0.85, fd, 2.82), P(ds - 0.85, fd, 2.82)], rgb(wallColour(scale(base, 0.5), 0)));
    }
    // awning over a shopfront
    if (p.ex.awning && p.near) {
      const a0 = wallS(p, p.ex.awning.s0), a1 = wallS(p, p.ex.awning.s1);
      const lo = Math.min(a0, a1), hi = Math.max(a0, a1);
      // striped canvas
      const n = Math.max(2, Math.round((hi - lo) / 0.6));
      for (let i = 0; i < n; i++) {
        const a = lo + ((hi - lo) * i) / n, b = lo + ((hi - lo) * (i + 1)) / n;
        const c = i % 2 ? scale(p.ex.awning.color, 1.25) : mix(p.ex.awning.color, [200, 190, 170], 0.45);
        fillQuad(ctx, [P(a, 0, 3.6), P(b, 0, 3.6), P(b, 1.1, 3.0), P(a, 1.1, 3.0)], rgb(wallColour(c, k)));
        fillQuad(ctx, [P(a, 1.1, 3.0), P(b, 1.1, 3.0), P(b, 1.1, 2.75), P(a, 1.1, 2.75)], rgb(wallColour(scale(c, 0.75), k)));
      }
    }
    // neon over the door
    if (p.ex.neon) {
      const ns = wallS(p, p.ex.neon.s);
      const c = cam.project(P(ns, fd + (p.near ? 0.1 : -0.1), floorZ(1) + 1.2));
      if (c) {
        const sz = cam.scaleAt(c[2]) * 0.5;
        drawNeonText(ctx, p.ex.neon.text, c[0], c[1], sz, p.ex.neon.color, neonOn(p) ? 1 : 0, { align: "center" });
      }
    }
  }

  function pot(ctx: CanvasRenderingContext2D, s: number, d: number, z: number, hgt: number): void {
    const a = cam.project(P(s, d, z)), b = cam.project(P(s, d, z + hgt));
    if (!a || !b) return;
    const r = cam.scaleAt(a[2]) * 0.2;
    ctx.fillStyle = "rgb(20,22,26)";
    ctx.fillRect(a[0] - r, b[1], r * 2, a[1] - b[1]);
    ctx.fillStyle = "rgb(150,84,44)";
    ctx.fillRect(a[0] + r * 0.45, b[1], r * 0.4, a[1] - b[1]);
    ctx.fillStyle = "rgb(8,8,10)";
    ctx.beginPath();
    ctx.ellipse(b[0], b[1], r, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawWindow(ctx: CanvasRenderingContext2D, p: Plot, s: number, z0: number, w: number, h: number, room: number, blinds: boolean, shop: boolean, fd: number): void {
    const z1 = z0 + h;
    const out = p.near ? 0.01 : -0.01;
    const frame = cam.projectPoly([P(s - w / 2 - 0.12, fd + out, z0 - 0.15), P(s + w / 2 + 0.12, fd + out, z0 - 0.15), P(s + w / 2 + 0.12, fd + out, z1 + 0.1), P(s - w / 2 - 0.12, fd + out, z1 + 0.1)]);
    if (!frame) return;
    ctx.fillStyle = "rgba(10,8,10,0.55)";
    pathOf(ctx, frame);
    ctx.fill();
    const on = lightsOn(live.world, room, live.sky());
    const g0 = cam.project(P(s, fd, z1)), g1 = cam.project(P(s, fd, z0));
    const glass = cam.projectPoly([P(s - w / 2, fd + out * 2, z0), P(s + w / 2, fd + out * 2, z0), P(s + w / 2, fd + out * 2, z1), P(s - w / 2, fd + out * 2, z1)]);
    if (!glass || !g0 || !g1) return;
    let fill: string | CanvasGradient;
    if (on) {
      const g = ctx.createLinearGradient(0, g0[1], 0, g1[1]);
      g.addColorStop(0, rgb([255, 186, 96]));
      g.addColorStop(1, rgb([220, 120, 48]));
      fill = g;
    } else {
      const g = ctx.createLinearGradient(0, g0[1], 0, g1[1]);
      g.addColorStop(0, rgb(mix(env.skyLow, [20, 26, 38], 0.6)));
      g.addColorStop(1, rgb([18, 22, 32]));
      fill = g;
    }
    ctx.fillStyle = fill;
    pathOf(ctx, glass);
    ctx.fill();
    ctx.save();
    pathOf(ctx, glass);
    ctx.clip();
    if (on) {
      // someone inside, against the light
      const there = live.world.life.peopleIn(room).size;
      if (there > 0 && !shop && hash01(room, 3) < 0.7) {
        const c = cam.project(P(s + (hash01(room, 4) - 0.5) * w * 0.5, fd, z0 + 0.1));
        if (c) {
          const sc = cam.scaleAt(c[2]);
          ctx.fillStyle = "rgba(60,28,14,0.8)";
          ctx.beginPath();
          ctx.ellipse(c[0], c[1] - sc * 0.95, sc * 0.16, sc * 0.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillRect(c[0] - sc * 0.3, c[1] - sc * 0.75, sc * 0.6, sc * 0.9);
        }
      }
      if (blinds) {
        ctx.strokeStyle = "rgba(120,60,20,0.45)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let z = z1 - 0.12; z > z0 + h * 0.35; z -= 0.14) {
          const a = cam.project(P(s - w / 2, fd, z)), b = cam.project(P(s + w / 2, fd, z));
          if (a && b) (ctx.moveTo(a[0], a[1]), ctx.lineTo(b[0], b[1]));
        }
        ctx.stroke();
      }
    } else {
      // a faint sky reflection in the upper pane
      ctx.fillStyle = rgb(env.skyLow, 0.12);
      const a = cam.project(P(s - w / 2, fd, z1));
      if (a) ctx.fillRect(a[0], a[1], W, (g1[1] - g0[1]) * 0.3);
    }
    // glazing bars
    ctx.strokeStyle = on ? "rgba(70,34,14,0.9)" : "rgba(8,8,12,0.9)";
    ctx.lineWidth = Math.max(1, cam.scaleAt(g0[2]) * 0.07);
    ctx.beginPath();
    const m0 = cam.project(P(s, fd, z0)), m1 = cam.project(P(s, fd, z1));
    if (m0 && m1) (ctx.moveTo(m0[0], m0[1]), ctx.lineTo(m1[0], m1[1]));
    const zt = shop ? z0 + h * 0.78 : z0 + h * 0.55;
    const c0 = cam.project(P(s - w / 2, fd, zt)), c1 = cam.project(P(s + w / 2, fd, zt));
    if (c0 && c1) (ctx.moveTo(c0[0], c0[1]), ctx.lineTo(c1[0], c1[1]));
    ctx.stroke();
    ctx.restore();
    // glow spilling onto the wall
    if (on && env.night > 0.3) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const c = cam.project(P(s, fd, (z0 + z1) / 2));
      if (c) {
        const r = cam.scaleAt(c[2]) * Math.max(w, h) * 1.1;
        const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
        g.addColorStop(0, rgb([120, 60, 20], 0.35 * env.night));
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(c[0] - r, c[1] - r, 2 * r, 2 * r);
      }
      ctx.restore();
    }
    // sill
    fillQuad(ctx, [P(s - w / 2 - 0.15, fd, z0 - 0.15), P(s + w / 2 + 0.15, fd, z0 - 0.15), P(s + w / 2 + 0.15, fd + (p.near ? 0.12 : -0.12), z0 - 0.05), P(s - w / 2 - 0.15, fd + (p.near ? 0.12 : -0.12), z0 - 0.05)], "rgba(150,130,110,0.35)");
  }

  function drawLamp(ctx: CanvasRenderingContext2D, s: number): void {
    const base = cam.project(P(s, KERB - 0.35, 0));
    const top = cam.project(P(s, KERB - 0.35, 4.6));
    const head = cam.project(P(s, KERB - 1.3, 4.65));
    if (!base || !top || !head) return;
    const sc = cam.scaleAt(base[2]);
    // the cone of light
    if (lit()) {
      const ring: [number, number][] = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const q = cam.project(P(s + Math.cos(a) * 2.6, KERB - 1.3 + Math.sin(a) * 2.2, 0));
        if (q) ring.push([q[0], q[1]]);
      }
      const hull = convexHull([...ring, [head[0], head[1] + sc * 0.2]]);
      const g = ctx.createLinearGradient(0, head[1], 0, Math.max(...ring.map((r) => r[1])));
      g.addColorStop(0, rgb(PALETTE.lampGlow, 0.32 * env.night));
      g.addColorStop(1, rgb(PALETTE.amber, 0.04 * env.night));
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = g;
      pathOf(ctx, hull);
      ctx.fill();
      ctx.restore();
    }
    // post and arm
    ctx.strokeStyle = rgb(mix([22, 22, 26], [120, 80, 40], lit() ? 0.2 * env.night : 0));
    ctx.lineWidth = Math.max(1.5, sc * 0.16);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(base[0], base[1]);
    ctx.lineTo(top[0], top[1]);
    const mid = cam.project(P(s, KERB - 0.6, 5.1));
    if (mid) ctx.quadraticCurveTo(mid[0], mid[1], head[0], head[1] - sc * 0.1);
    ctx.stroke();
    ctx.lineWidth = Math.max(2, sc * 0.3);
    ctx.beginPath();
    ctx.moveTo(base[0], base[1]);
    ctx.lineTo(base[0], base[1] - sc * 0.5);
    ctx.stroke();
    // shade and bulb
    ctx.fillStyle = "rgb(24,22,24)";
    ctx.beginPath();
    ctx.moveTo(head[0] - sc * 0.42, head[1] + sc * 0.22);
    ctx.quadraticCurveTo(head[0], head[1] - sc * 0.4, head[0] + sc * 0.42, head[1] + sc * 0.22);
    ctx.closePath();
    ctx.fill();
    if (lit()) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(head[0], head[1] + sc * 0.22, 0, head[0], head[1] + sc * 0.22, sc * 1.4);
      g.addColorStop(0, rgb([255, 240, 200], 0.95));
      g.addColorStop(0.2, rgb(PALETTE.lampGlow, 0.5));
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(head[0] - sc * 1.4, head[1] - sc * 1.2, sc * 2.8, sc * 2.8);
      ctx.restore();
    }
  }

  /** A box seen from the camera: only the faces that face it. */
  function box(ctx: CanvasRenderingContext2D, s0: number, s1: number, d0: number, d1: number, z0: number, z1: number, c: RGB, k: number): void {
    const eye = cam.pos;
    const faces: [V3[], number][] = [];
    if (eye[2] > z1) faces.push([[P(s0, d0, z1), P(s1, d0, z1), P(s1, d1, z1), P(s0, d1, z1)], 1.15]);
    if (eye[0] > s1) faces.push([[P(s1, d0, z0), P(s1, d1, z0), P(s1, d1, z1), P(s1, d0, z1)], 0.75]);
    if (eye[0] < s0) faces.push([[P(s0, d0, z0), P(s0, d1, z0), P(s0, d1, z1), P(s0, d0, z1)], 0.75]);
    if (eye[1] > d1) faces.push([[P(s0, d1, z0), P(s1, d1, z0), P(s1, d1, z1), P(s0, d1, z1)], 0.9]);
    if (eye[1] < d0) faces.push([[P(s0, d0, z0), P(s1, d0, z0), P(s1, d0, z1), P(s0, d0, z1)], 0.9]);
    for (const [q, sh] of faces) fillQuad(ctx, q, rgb(wallColour(scale(c, sh), k)));
  }

  function drawCar(ctx: CanvasRenderingContext2D, s: number, d: number, dir: number, c: RGB, lights: boolean): void {
    const L = 4.7, Wd = 1.8;
    const k = lampLight(s, d) * 0.6;
    // wheels
    for (const ws of [s - L * 0.32, s + L * 0.32]) {
      const q = cam.project(P(ws, d + Wd / 2 + 0.02, 0.36));
      if (q) {
        const r = cam.scaleAt(q[2]) * 0.36;
        ctx.fillStyle = "rgb(12,12,14)";
        ctx.beginPath();
        ctx.ellipse(q[0], q[1], r * 0.8, r, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgb(70,70,74)";
        ctx.beginPath();
        ctx.ellipse(q[0], q[1], r * 0.35, r * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    box(ctx, s - L / 2, s + L / 2, d - Wd / 2, d + Wd / 2, 0.32, 1.0, c, k);
    // rounded cabin, set back from the bonnet
    const cs = s + dir * 0.25;
    box(ctx, cs - 1.25, cs + 1.25, d - Wd / 2 + 0.12, d + Wd / 2 - 0.12, 1.0, 1.55, scale(c, 0.9), k);
    // windows dark, with a glint
    const wq = cam.projectPoly([P(cs - 1.1, d + Wd / 2 - 0.1, 1.06), P(cs + 1.1, d + Wd / 2 - 0.1, 1.06), P(cs + 1.0, d + Wd / 2 - 0.1, 1.48), P(cs - 1.0, d + Wd / 2 - 0.1, 1.48)]);
    if (wq) {
      ctx.fillStyle = rgb(mix([14, 18, 26], PALETTE.amber, k * 0.25));
      pathOf(ctx, wq);
      ctx.fill();
    }
    // chrome line and lamps
    const a = cam.project(P(s - L / 2, d + Wd / 2 + 0.01, 0.72)), b = cam.project(P(s + L / 2, d + Wd / 2 + 0.01, 0.72));
    if (a && b) {
      ctx.strokeStyle = rgb([200, 190, 170], 0.35 + k * 0.4);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    const rear = cam.project(P(s + L / 2 * (dir < 0 ? 1 : -1), d + Wd / 2 - 0.2, 0.75));
    if (rear && (lights || env.night > 0.5)) {
      ctx.fillStyle = rgb(PALETTE.neonRed, lights ? 0.95 : 0.45);
      const r = cam.scaleAt(rear[2]) * 0.12;
      ctx.fillRect(rear[0] - r, rear[1] - r, r * 2, r * 1.4);
    }
  }

  function drawRain(ctx: CanvasRenderingContext2D): void {
    const rain = env.rain;
    if (rain <= 0) return;
    const n = Math.floor(120 + rain * 5);
    ctx.save();
    ctx.lineWidth = Math.max(1, u * 0.9);
    ctx.strokeStyle = "rgba(190,205,225,0.22)";
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const sp = 0.9 + hash01(i, 2) * 0.6;
      const x = (hash01(i, 1) * W * 1.2 + time * 90 * u) % (W * 1.2) - W * 0.1;
      const y = ((hash01(i, 3) * H + time * H * 1.6 * sp) % (H * 1.2)) - H * 0.1;
      const len = H * (0.035 + 0.04 * hash01(i, 4));
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.18, y + len);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ---- people on this street ----------------------------------------------------------
  interface Passer { id: number; s: number; d: number; dir: number; walked: number; car: boolean; umbrella: boolean }
  function passers(): Passer[] {
    const out: Passer[] = [];
    for (const [id, trip] of live.trips) {
      if (trip.mode === "tram") continue;
      const st = live.travelState(id);
      if (!st) continue;
      const along = fr.horizontal ? Math.abs(st.dy) < 0.3 : Math.abs(st.dx) < 0.3;
      const off = fr.horizontal ? st.y - fr.c : st.x - fr.c;
      if (!along || Math.abs(off) > 14) continue;
      const s = sgn * (fr.horizontal ? st.x : st.y);
      if (s < camS - 150 || s > camS + 25) continue;
      const dir = sgn * (fr.horizontal ? st.dx : st.dy);
      const nearSide = hash01(id, 5) < 0.5;
      const d = trip.mode === "car" ? KERB + (dir < 0 ? 3 : 7) : nearSide ? 0.9 + hash01(id, 6) * 1.6 : FAR - 1.1 - hash01(id, 6) * 1.2;
      out.push({ id, s, d, dir, walked: st.walked, car: trip.mode === "car", umbrella: trip.umbrella });
    }
    return out;
  }

  // ---- frame --------------------------------------------------------------------------
  function frame(ctx: CanvasRenderingContext2D, w: number, h: number, dt: number): void {
    if (shell.live !== live) setup(Number(shell.params.get("b") ?? 0));
    W = w;
    H = h;
    u = Math.max(0.7, Math.min(W / 1400, H / 790));
    time += dt;
    live.speed = 1 / 60;
    env = outside(live);
    // walking
    const lo = near[0]!.s0 + 0.4, hi = near[near.length - 1]!.s1 - 0.4;
    let dir = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    if (dir === 0 && target !== null) {
      if (Math.abs(target - me.x) < 0.1) target = null;
      else dir = Math.sign(target - me.x);
    }
    me = walk(me, dir, held.shift, dt, lo, hi, 2.4);
    if (target !== null && dir !== 0 && Math.abs(target - me.x) < 0.1) target = null;
    camS += (me.x - camS) * Math.min(1, dt * 2.5);
    placeCamera();

    drawSky(ctx);
    drawGround(ctx);
    // far side first, then the near side from far to near
    for (const p of far) if (p.s1 > camS - 260 && p.s0 < camS + 40) drawBlock(ctx, p);
    const cur = current();
    for (const p of near) if (p.s1 > camS - 260 && p.s0 < camS + 40) drawBlock(ctx, p);

    // lamps, cars and people, back to front
    const items: { depth: number; draw: () => void }[] = [];
    for (const l of lampS) {
      if (l < camS - 200 || l > camS + 20) continue;
      items.push({ depth: cam.depthOf(P(l, KERB - 0.35, 0)), draw: () => drawLamp(ctx, l) });
    }
    // parked cars where a building's hash puts one at the kerb
    for (const p of [...near, ...far]) {
      if (hash01(p.b.id, 77) > 0.4 || p.s1 - p.s0 < 7) continue;
      const s = (p.s0 + p.s1) / 2 + (hash01(p.b.id, 78) - 0.5) * 3;
      const d = p.near ? KERB + 1.15 : KERB + ROAD - 1.15;
      if (s < camS - 160 || s > camS + 20) continue;
      if (lampS.some((l) => Math.abs(l - s) < 2.8)) continue;
      const col = ([[22, 26, 34], [30, 30, 32], [44, 30, 30], [34, 44, 40]] as RGB[])[Math.floor(hash01(p.b.id, 79) * 4)]!;
      items.push({ depth: cam.depthOf(P(s, d, 0.5)), draw: () => drawCar(ctx, s, d, p.near ? -1 : 1, col, false) });
    }
    for (const q of passers()) {
      const person = live.world.pop.people[q.id]!;
      if (q.car) {
        items.push({ depth: cam.depthOf(P(q.s, q.d, 0.5)), draw: () => drawCar(ctx, q.s, q.d, q.dir, ([[24, 28, 36], [40, 34, 30]] as RGB[])[q.id % 2]!, true) });
        continue;
      }
      items.push({
        depth: cam.depthOf(P(q.s, q.d, 0)),
        draw: () => {
          const c = cam.project(P(q.s, q.d, 0));
          if (!c) return;
          const ahead = cam.project(P(q.s + q.dir, q.d, 0));
          const facing = ahead && ahead[0] > c[0] ? 1 : -1;
          drawWalker(ctx, c[0], c[1], cam.scaleAt(c[2]), lookOf(person, q.umbrella && env.rain > 0), facing, q.walked / 0.75, true, lightAt(q.s, q.d, c[0]));
        },
      });
    }
    items.push({
      depth: cam.depthOf(P(me.x, WALK_D, 0)),
      draw: () => {
        const c = cam.project(P(me.x, WALK_D, 0));
        if (!c) return;
        const ahead = cam.project(P(me.x + me.facing, WALK_D, 0));
        const facing = ahead && ahead[0] > c[0] ? 1 : -1;
        drawWalker(ctx, c[0], c[1], cam.scaleAt(c[2]), DETECTIVE, facing, me.phase, me.moving, lightAt(me.x, WALK_D, c[0]));
      },
    });
    items.sort((a, b) => b.depth - a.depth);
    for (const it of items) it.draw();

    drawRain(ctx);
    if (env.fog > 0) {
      ctx.fillStyle = rgb(mix(env.skyLow, [120, 126, 134], 0.4), Math.min(0.45, env.fog / 200));
      ctx.fillRect(0, 0, W, H);
    }
    filmTreatment(ctx, W, H, Math.floor(time * 24), 0.95);
    drawUi(ctx, cur);
  }

  function lightAt(s: number, d: number, sx: number): WalkLight {
    const k = lampLight(s, d);
    let best = Infinity, side = 1;
    for (const l of lampS) {
      const dist = Math.abs(l - s);
      if (dist < best) {
        best = dist;
        const q = cam.project(P(l, KERB - 1.3, 4.6));
        side = q ? Math.sign(q[0] - sx) || 1 : 1;
      }
    }
    const lk = Math.min(1, ambient() + k * env.night * 0.9);
    return { k: lk, warm: lit() ? [255, 196, 130] : [200, 210, 225], side, rim: lit() ? k * env.night : 0 };
  }

  // ---- UI -------------------------------------------------------------------------------
  function choices(): string[] {
    return ["Go in", "Wait five minutes", "Back to the map"];
  }

  function flavour(): string {
    const w = live.weather();
    const cur = current();
    const name = cur.name;
    if (w.rain > 50) return `${name}. Rain hammers the awnings and runs in the gutters.`;
    if (w.rain > 0) return `${name}. The street is wet and shows you everything twice.`;
    if (w.fog > 30) return `${name}. The fog has the far end of the street.`;
    if (env.night > 0.6) return `${name}. The lamps make islands on the pavement.`;
    if (env.night > 0.1) return `${name}. The light is going.`;
    return `${name}. Traffic, and people with somewhere to be.`;
  }

  function drawUi(ctx: CanvasRenderingContext2D, cur: Plot): void {
    cornerHint(ctx, "Arrow keys or click to walk. Shift to hurry. Enter to go in.", W, u);
    // the street's name and the time
    ctx.save();
    ctx.font = `${Math.round(13 * u)}px ${FONT.serif}`;
    ctx.fillStyle = rgb(PALETTE.cream, 0.7);
    ctx.textBaseline = "middle";
    const w = live.weather();
    ctx.fillText(`${formatDate(live.tick).split(",")[0]} · ${hhmm(live.time)} · ${w.kind === "rain" ? "Rain" : w.kind === "fog" ? "Fog" : w.kind === "cloudy" ? "Overcast" : "Clear"}`, 20 * u, 32 * u);
    ctx.restore();
    // labels for the next building each way
    labelHits = [];
    const i = near.indexOf(cur);
    const prev = near[i - 1], next = near[i + 1];
    if (prev) {
      const c = cam.project(P((prev.s0 + prev.s1) / 2, 0.5, 3.2));
      if (c) label(ctx, `◂ ${prev.name}`, Math.max(20 * u, c[0] - 40 * u), Math.max(80 * u, c[1]), prev.b.id);
    }
    if (next) label(ctx, `${next.name} ▸`, W - 20 * u, H - 34 * u, next.b.id, true);
    // the panel
    const pw = Math.min(440 * u, W * 0.36);
    const ph = 78 * u + 3 * 25 * u + 18 * u;
    const street = city.streets[fr.street]!.name;
    hits = choicePanel(ctx, {
      x: 20 * u, y: H - ph - 16 * u, w: pw,
      title: flavour(),
      sub: `${cur.b.address}${cur.name !== cur.b.address ? "" : ""}, ${street}. ${hhmm(live.time)}.`,
      choices: choices(), selected: choice, hover: hoverChoice, u, columns: 1,
    });
  }

  function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, to: number, right = false): void {
    ctx.save();
    ctx.font = `${Math.round(13 * u)}px ${FONT.serif}`;
    const w = ctx.measureText(text).width + 20 * u;
    const x0 = right ? x - w : x;
    ctx.fillStyle = "rgba(12,14,18,0.72)";
    ctx.fillRect(x0, y - 12 * u, w, 24 * u);
    ctx.fillStyle = rgb(PALETTE.cream, 0.85);
    ctx.textBaseline = "middle";
    ctx.fillText(text, x0 + 10 * u, y);
    ctx.restore();
    labelHits.push({ x0, y0: y - 12 * u, x1: x0 + w, y1: y + 12 * u, to });
  }

  function act(i: number): void {
    const cur = current();
    if (i === 0) shell.go("room", { room: entranceOf(city, cur.b.id), from: "street" });
    else if (i === 1) live.advanceTo(live.time + 5 / TICK_MINUTES);
    else shell.go("map", { b: cur.b.id });
  }

  function walkTo(id: number): void {
    const p = near.find((q) => q.b.id === id);
    if (p) target = doorS(p);
  }

  return {
    frame,
    pointer(p: PointerInfo) {
      const inBox = (b: { x0: number; y0: number; x1: number; y1: number }) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;
      if (p.type === "move") hoverChoice = hits.find(inBox)?.i ?? -1;
      if (p.type !== "click") return;
      const h = hits.find(inBox);
      if (h) return act(h.i);
      const l = labelHits.find(inBox);
      if (l) return walkTo(l.to);
      // click on the pavement: walk there
      let best = Infinity, bs = me.x;
      for (let s = camS - 120; s < camS + 15; s += 0.25) {
        const q = cam.project(P(s, WALK_D, 0));
        if (!q) continue;
        const dd = Math.abs(q[0] - p.x) + Math.abs(q[1] - p.y) * 0.3;
        if (dd < best) (best = dd), (bs = s);
      }
      target = bs;
    },
    key(e: KeyboardEvent) {
      if (e.key === "Shift") held.shift = true;
      else if (e.key === "ArrowLeft") (held.left = true), (target = null);
      else if (e.key === "ArrowRight") (held.right = true), (target = null);
      else if (e.key === "ArrowUp") choice = (choice + choices().length - 1) % choices().length;
      else if (e.key === "ArrowDown") choice = (choice + 1) % choices().length;
      else if (e.key === "Enter") act(choice);
      else if (e.key === "m" || e.key === "Escape") shell.go("map", { b: current().b.id });
      else if (e.key === "v") shell.go("street", { building: current().b.id });
      else if (e.key === "b") shell.go("building", { b: current().b.id });
    },
    keyUp(e: KeyboardEvent) {
      if (e.key === "Shift") held.shift = false;
      else if (e.key === "ArrowLeft") held.left = false;
      else if (e.key === "ArrowRight") held.right = false;
    },
  };
}

function mult(a: RGB, b: RGB): RGB {
  return [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];
}

function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
