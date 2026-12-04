import { businessOpen, formatDate, lightsOn, TICK_MINUTES, type Building } from "@loose-ends/sim";
import { Camera, drawNeonText, finish, FONT, hash01, mix, PALETTE, rgb, scale, type RGB, type V3 } from "@loose-ends/render";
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

// dark wet stone and soot-black brick, as in street.png
const WALLS: RGB[] = [
  [66, 66, 72], [60, 58, 62], [74, 68, 64], [56, 60, 68], [70, 62, 58], [62, 62, 64],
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
  const ambient = () => 0.52 + (1 - env.night) * 0.45;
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
    cam.lookAt([camS + 13, FAR - 2, 9], [camS - 9, 0.5, 3.6], W, H, 56);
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
    fillQuad(ctx, [P(lo, KERB + ROAD, 0), P(hi, KERB + ROAD, 0), P(hi, FAR + 0.2, 0), P(lo, FAR + 0.2, 0)], rgb(scale(wallColour([70, 72, 78], 0), 0.62)));
    const roadTop = cam.project(P(camS - 120, KERB + ROAD / 2, 0)), roadBot = cam.project(P(camS + 10, KERB + ROAD / 2, 0));
    let roadFill: string | CanvasGradient = rgb(wallColour([52, 58, 68], 0));
    if (roadTop && roadBot) {
      const g = ctx.createLinearGradient(0, roadTop[1], 0, roadBot[1]);
      g.addColorStop(0, rgb(scale(mix(wallColour([58, 66, 78], 0), env.skyLow, 0.35), 0.75)));
      g.addColorStop(1, rgb(scale(wallColour([46, 52, 62], 0), 0.55)));
      roadFill = g;
    }
    const road = fillQuad(ctx, [P(lo, KERB, -0.15), P(hi, KERB, -0.15), P(hi, KERB + ROAD, -0.15), P(lo, KERB + ROAD, -0.15)], roadFill);
    fillQuad(ctx, [P(lo, KERB, 0), P(hi, KERB, 0), P(hi, KERB, -0.15), P(lo, KERB, -0.15)], rgb(wallColour([96, 98, 104], 0.2)));
    const pave = fillQuad(ctx, [P(lo, 0, 0), P(hi, 0, 0), P(hi, KERB, 0), P(lo, KERB, 0)], rgb(scale(wallColour([82, 84, 90], 0), 0.6)));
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
        g.addColorStop(0, rgb(PALETTE.amber, 0.8 * env.night));
        g.addColorStop(0.35, rgb(PALETTE.amberDeep, 0.4 * env.night));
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
      ctx.filter = `blur(${Math.max(1, 2.5 * u)}px)`;
      const streak = (s: number, d: number, z: number, c: RGB, a: number, wide: number) => {
        const top = cam.project(P(s, d, 0));
        const src = cam.project(P(s, d - 0.01, z));
        if (!top || !src) return;
        const len = Math.max(20, (top[1] - src[1]) * 0.7);
        const w = Math.max(2, cam.scaleAt(top[2]) * wide);
        const n = 24;
        const seed = Math.round(s * 10);
        const L: [number, number][] = [], R: [number, number][] = [];
        for (let k = 0; k <= n; k++) {
          const t = k / n, y = top[1] + len * t;
          const half = (w / 2) * (1 - t * 0.55) * (0.75 + 0.5 * hash01(seed, k, Math.floor(time * 3)));
          const wob = Math.sin(t * 9 + time * 2.2 + seed) * w * 0.12;
          L.push([top[0] - half + wob, y]);
          R.push([top[0] + half + wob, y]);
        }
        const g = ctx.createLinearGradient(0, top[1], 0, top[1] + len);
        g.addColorStop(0, rgb(c, a * wet));
        g.addColorStop(0.35, rgb(c, a * wet * 0.55));
        g.addColorStop(1, rgb(c, 0));
        ctx.fillStyle = g;
        pathOf(ctx, [...L, ...R.reverse()]);
        ctx.globalAlpha = 0.8;
        ctx.fill();
        ctx.globalAlpha = 1;
        // broken highlights across the ripples
        let y = top[1];
        let k = 0;
        while (y < top[1] + len) {
          const t = (y - top[1]) / len;
          const step = Math.max(2, len * (0.02 + 0.05 * hash01(seed, k, 5)));
          const half = (w / 2) * (1 - t * 0.5) * (0.5 + 0.9 * hash01(seed, k, Math.floor(time * 4)));
          const wob = Math.sin(t * 11 + time * 2.5 + seed) * w * 0.15;
          ctx.fillStyle = rgb(c, a * wet * 0.5 * Math.pow(1 - t, 1.5));
          ctx.fillRect(top[0] - half + wob, y, half * 2, Math.max(1, step * 0.45));
          y += step;
          k++;
        }
      };
      if (lit()) for (const l of lampS) if (l < camS + 20 && l > camS - 160) streak(l, KERB + 0.5, 4.8, PALETTE.amber, 0.75 * env.night, 0.8);
      for (const p of near) for (const wv of p.ex.walls[p.ex.door!.wall]!.windows) {
        if (wv.floor > 2 || !lightsOn(live.world, wv.room, live.sky())) continue;
        const s = wallS(p, wv.s);
        if (s < camS - 160 || s > camS + 20) continue;
        streak(s - 1.5, KERB + 0.4, floorZ(wv.floor) + wv.sill + wv.h / 2, PALETTE.amber, 0.4 * env.night, wv.w * 0.4);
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
    const under = !p.near && p.s1 > cam.pos[0] - 24;
    const h = under ? Math.min(p.ex.height, cam.pos[2] - 7.5) : p.ex.height;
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
        const r = cam.scaleAt(c[2]) * 9;
        const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
        g.addColorStop(0, rgb([190, 110, 44], 0.95 * env.night));
        g.addColorStop(0.4, rgb([120, 64, 28], 0.45 * env.night));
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
    // stone: a plinth along the bottom and pilasters between the window bays
    {
      const stone = wallColour(mix(base, [150, 140, 124], 0.35), k);
      fillQuad(ctx, [P(p.s0, fd, 0), P(p.s1, fd, 0), P(p.s1, fd, 0.7), P(p.s0, fd, 0.7)], rgb(scale(stone, 0.72)));
      if (p.b.floors >= 2) {
        const cols = [...new Set(p.ex.walls[p.ex.door!.wall]!.windows.filter((w) => w.floor === 1).map((w) => Math.round(wallS(p, w.s) * 100) / 100))].sort((a, b) => a - b);
        const at = [p.s0 + 0.3, ...cols.slice(1).map((c, i) => (c + cols[i]!) / 2), p.s1 - 0.3];
        for (const x of at) {
          fillQuad(ctx, [P(x - 0.25, fd, floorZ(1) - 0.2), P(x + 0.25, fd, floorZ(1) - 0.2), P(x + 0.25, fd, p.ex.height - 0.55), P(x - 0.25, fd, p.ex.height - 0.55)], rgb(scale(stone, 0.95)));
          fillQuad(ctx, [P(x + 0.17, fd, floorZ(1) - 0.2), P(x + 0.25, fd, floorZ(1) - 0.2), P(x + 0.25, fd, p.ex.height - 0.55), P(x + 0.17, fd, p.ex.height - 0.55)], "rgba(0,0,0,0.25)");
        }
        // a stone band over the ground floor
        fillQuad(ctx, [P(p.s0, fd, floorZ(1) - 0.45), P(p.s1, fd, floorZ(1) - 0.45), P(p.s1, fd, floorZ(1) - 0.1), P(p.s0, fd, floorZ(1) - 0.1)], rgb(scale(stone, 0.85)));
      }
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
    ctx.fillStyle = rgb(wallColour([128, 118, 104], p.near ? lampLight(s, 0) * 0.35 : 0), 0.55);
    pathOf(ctx, frame);
    ctx.fill();
    const recess = cam.projectPoly([P(s - w / 2 - 0.05, fd + out, z0 - 0.05), P(s + w / 2 + 0.05, fd + out, z0 - 0.05), P(s + w / 2 + 0.05, fd + out, z1 + 0.04), P(s - w / 2 - 0.05, fd + out, z1 + 0.04)]);
    if (recess) (ctx.fillStyle = "rgba(8,6,8,0.85)"), pathOf(ctx, recess), ctx.fill();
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
      const lk = p.near ? lampLight(s, 0) * env.night : 0;
      g.addColorStop(0, rgb(mix(mix(env.skyLow, [20, 26, 38], 0.6), [150, 90, 40], lk * 0.5)));
      g.addColorStop(1, rgb(mix([18, 22, 32], [90, 50, 22], lk * 0.6)));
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
      if (z0 < 2 && w > 1.6 && hash01(room, 8) < 0.6) {
        // a table lamp on a sill inside, as in street.png's ground-floor bays
        const lx = s + (hash01(room, 9) - 0.5) * w * 0.5;
        const b0 = cam.project(P(lx, fd, z0 + 0.2)), b1 = cam.project(P(lx, fd, z0 + 0.75));
        if (b0 && b1) {
          const sc = cam.scaleAt(b0[2]);
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          const g = ctx.createRadialGradient(b1[0], b1[1], 0, b1[0], b1[1], sc * 0.9);
          g.addColorStop(0, "rgba(255,230,170,0.9)");
          g.addColorStop(1, "rgba(255,180,90,0)");
          ctx.fillStyle = g;
          ctx.fillRect(b1[0] - sc, b1[1] - sc, sc * 2, sc * 2);
          ctx.restore();
          ctx.fillStyle = "rgb(255,226,160)";
          ctx.beginPath();
          ctx.moveTo(b1[0] - sc * 0.18, b1[1] + sc * 0.12);
          ctx.lineTo(b1[0] + sc * 0.18, b1[1] + sc * 0.12);
          ctx.lineTo(b1[0] + sc * 0.1, b1[1] - sc * 0.14);
          ctx.lineTo(b1[0] - sc * 0.1, b1[1] - sc * 0.14);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = "rgba(70,36,16,0.9)";
          ctx.fillRect(b0[0] - sc * 0.03, b1[1] + sc * 0.12, sc * 0.06, b0[1] - b1[1] - sc * 0.12);
          ctx.fillRect(b0[0] - sc * 0.1, b0[1] - sc * 0.04, sc * 0.2, sc * 0.05);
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
      // rain falling through the light catches it
      if (env.rain > 0) {
        pathOf(ctx, hull);
        ctx.clip();
        const x0 = Math.min(...hull.map((q) => q[0])), x1 = Math.max(...hull.map((q) => q[0]));
        const y0 = head[1], y1 = Math.max(...hull.map((q) => q[1]));
        ctx.strokeStyle = rgb([255, 214, 150], 0.5 * env.night);
        ctx.lineWidth = Math.max(1, u * 1.1);
        ctx.beginPath();
        const n = Math.floor(10 + env.rain * 0.5);
        for (let i = 0; i < n; i++) {
          const sp = 0.8 + hash01(s, i, 31) * 0.5;
          const y = y0 + (((hash01(s, i, 32) + time * 1.6 * sp) % 1) * (y1 - y0 + sc * 2)) - sc;
          const x = x0 + hash01(s, i, 33) * (x1 - x0) + (y - y0) * 0.12;
          const len = sc * (0.5 + 0.5 * hash01(s, i, 34));
          ctx.moveTo(x, y);
          ctx.lineTo(x - len * 0.12, y + len);
        }
        ctx.stroke();
      }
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

  /** A 1940s saloon: a side profile extruded across its width, seen from above and the side. */
  function drawCar(ctx: CanvasRenderingContext2D, s: number, d: number, dir: number, c: RGB, lights: boolean): void {
    const Wd = 1.85;
    const k = lampLight(s, d) * 0.7;
    const prof: [number, number][] = ([
      [-2.45, 0.34], [-2.48, 0.6], [-2.25, 0.86], [-1.45, 0.98], [-1.05, 1.46], [0.25, 1.52],
      [0.85, 1.02], [2.05, 0.94], [2.42, 0.74], [2.46, 0.34],
    ] as [number, number][]).map(([ps, pz]) => [s + dir * ps, pz] as [number, number]);
    const dn = d + Wd / 2, df = d - Wd / 2; // side toward the camera, far side
    const body = wallColour(c, k);
    const lit = (cc: RGB, f: number) => rgb(mix(scale(cc, f), [255, 190, 120], k * 0.25));
    // shadow under the car
    const sh = cam.projectPoly([P(s - 2.5, df - 0.1, 0), P(s + 2.5, df - 0.1, 0), P(s + 2.5, dn + 0.25, 0), P(s - 2.5, dn + 0.25, 0)]);
    if (sh) (ctx.fillStyle = "rgba(0,0,0,0.45)"), pathOf(ctx, sh), ctx.fill();
    // the top surfaces: each profile edge swept across the width
    for (let i = 0; i < prof.length - 1; i++) {
      const [s0, z0] = prof[i]!, [s1, z1] = prof[i + 1]!;
      const glass = i === 3 || i === 5;
      const slope = Math.abs(z1 - z0) / Math.max(0.01, Math.abs(s1 - s0));
      const f = glass ? 0 : 1.05 - Math.min(0.45, slope * 0.25);
      const q = cam.projectPoly([P(s0, df, z0), P(s1, df, z1), P(s1, dn, z1), P(s0, dn, z0)]);
      if (!q) continue;
      ctx.fillStyle = glass ? rgb(mix([18, 24, 34], env.skyLow, 0.35)) : lit(body, f * 1.15);
      pathOf(ctx, q);
      ctx.fill();
    }
    // the near side
    const side = cam.projectPoly(prof.map(([ps, pz]) => P(ps, dn, pz)));
    if (side) {
      ctx.fillStyle = lit(body, 0.8);
      pathOf(ctx, side);
      ctx.fill();
    }
    // side windows
    const win = cam.projectPoly([P(s + dir * -1.3, dn + 0.01, 1.02), P(s + dir * -0.95, dn + 0.01, 1.4), P(s + dir * 0.2, dn + 0.01, 1.44), P(s + dir * 0.7, dn + 0.01, 1.04)]);
    if (win) {
      ctx.fillStyle = rgb(mix([16, 20, 28], PALETTE.amber, k * 0.3));
      pathOf(ctx, win);
      ctx.fill();
      const post = [cam.project(P(s + dir * -0.35, dn + 0.02, 1.03)), cam.project(P(s + dir * -0.3, dn + 0.02, 1.45))];
      if (post[0] && post[1]) {
        ctx.strokeStyle = lit(body, 0.7);
        ctx.lineWidth = Math.max(1, cam.scaleAt(post[0][2]) * 0.06);
        ctx.beginPath();
        ctx.moveTo(post[0][0], post[0][1]);
        ctx.lineTo(post[1][0], post[1][1]);
        ctx.stroke();
      }
    }
    // chrome strip and bumpers
    const strip = (pts: V3[], w: number, a: number) => {
      const q = pts.map((p) => cam.project(p));
      if (q.some((x) => !x)) return;
      ctx.strokeStyle = rgb([210, 200, 180], a + k * 0.4);
      ctx.lineWidth = Math.max(1, cam.scaleAt(q[0]![2]) * w);
      ctx.beginPath();
      q.forEach((x, i) => (i ? ctx.lineTo(x![0], x![1]) : ctx.moveTo(x![0], x![1])));
      ctx.stroke();
    };
    strip([P(s - 2.2, dn + 0.01, 0.78), P(s + 2.2, dn + 0.01, 0.78)], 0.03, 0.3);
    strip([P(s + dir * 2.5, df + 0.1, 0.42), P(s + dir * 2.5, dn - 0.05, 0.42)], 0.09, 0.45);
    strip([P(s - dir * 2.5, df + 0.1, 0.42), P(s - dir * 2.5, dn - 0.05, 0.42)], 0.09, 0.35);
    // wheels with the wing over them
    for (const ws of [s - 1.55, s + 1.55]) {
      const q = cam.project(P(ws, dn + 0.03, 0.38));
      if (!q) continue;
      const r = cam.scaleAt(q[2]) * 0.38;
      ctx.fillStyle = "rgb(10,10,12)";
      ctx.beginPath();
      ctx.ellipse(q[0], q[1], r * 0.92, r, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgb([150, 146, 140], 0.6 + k * 0.3);
      ctx.beginPath();
      ctx.ellipse(q[0], q[1], r * 0.38, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lit(body, 0.72);
      ctx.beginPath();
      ctx.ellipse(q[0], q[1] - r * 0.25, r * 1.25, r * 0.75, 0, Math.PI, Math.PI * 2);
      ctx.fill();
    }
    // lamps: headlights burn when it is moving at night, tail lights glow
    const head = cam.project(P(s + dir * 2.42, dn - 0.35, 0.72));
    const tail = cam.project(P(s - dir * 2.45, dn - 0.25, 0.7));
    const on = lights && env.night > 0.3;
    if (head) {
      const r = cam.scaleAt(head[2]) * 0.14;
      ctx.fillStyle = on ? "rgb(255,244,210)" : lit([150, 146, 130], 0.7);
      ctx.beginPath();
      ctx.arc(head[0], head[1], r, 0, Math.PI * 2);
      ctx.fill();
      if (on) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const g = ctx.createRadialGradient(head[0], head[1], 0, head[0], head[1], r * 7);
        g.addColorStop(0, "rgba(255,230,180,0.7)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(head[0] - r * 7, head[1] - r * 7, r * 14, r * 14);
        // the beam on the wet road ahead
        const b0 = cam.project(P(s + dir * 2.6, d - 0.8, 0)), b1 = cam.project(P(s + dir * 11, d - 2.4, 0)), b2 = cam.project(P(s + dir * 11, d + 2.4, 0)), b3 = cam.project(P(s + dir * 2.6, d + 0.8, 0));
        if (b0 && b1 && b2 && b3) {
          const bg = ctx.createLinearGradient(b0[0], b0[1], (b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2);
          bg.addColorStop(0, "rgba(255,226,170,0.3)");
          bg.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = bg;
          pathOf(ctx, [[b0[0], b0[1]], [b1[0], b1[1]], [b2[0], b2[1]], [b3[0], b3[1]]]);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    if (tail && env.night > 0.4) {
      const r = cam.scaleAt(tail[2]) * 0.1;
      ctx.fillStyle = rgb(PALETTE.neonRed, lights ? 0.95 : 0.5);
      ctx.fillRect(tail[0] - r, tail[1] - r, r * 2, r * 2.2);
    }
  }

  /** A blade sign standing out from the wall, its letters in neon down its face, as in street.png. */
  function drawBlade(ctx: CanvasRenderingContext2D, p: Plot): void {
    const n = p.ex.neon!;
    const ns = wallS(p, n.s);
    const on = neonOn(p);
    const fd = p.near ? 0 : FAR, sg = p.near ? 1 : -1;
    const text = n.text.slice(0, 7);
    const z0 = Math.max(3.4, floorZ(1) - 0.4), z1 = Math.min(p.ex.height - 0.3, z0 + 0.9 + text.length * 0.62);
    const d0 = fd + sg * 0.35, d1 = fd + sg * 1.45;
    // brackets
    const br = [cam.project(P(ns, fd, z0 + 0.3)), cam.project(P(ns, d0, z0 + 0.3)), cam.project(P(ns, fd, z1 - 0.3)), cam.project(P(ns, d0, z1 - 0.3))];
    if (br.every(Boolean)) {
      ctx.strokeStyle = "rgb(20,20,22)";
      ctx.lineWidth = Math.max(1, cam.scaleAt(br[0]![2]) * 0.06);
      ctx.beginPath();
      ctx.moveTo(br[0]![0], br[0]![1]);
      ctx.lineTo(br[1]![0], br[1]![1]);
      ctx.moveTo(br[2]![0], br[2]![1]);
      ctx.lineTo(br[3]![0], br[3]![1]);
      ctx.stroke();
    }
    // the board: its edge, then the face toward us
    const face = cam.projectPoly([P(ns + 0.1, d0, z0), P(ns + 0.1, d1, z0), P(ns + 0.1, d1, z1), P(ns + 0.1, d0, z1)]);
    const edge = cam.projectPoly([P(ns - 0.1, d1, z0), P(ns + 0.1, d1, z0), P(ns + 0.1, d1, z1), P(ns - 0.1, d1, z1)]);
    if (edge) (ctx.fillStyle = "rgb(14,12,14)"), pathOf(ctx, edge), ctx.fill();
    if (!face) return;
    ctx.fillStyle = on ? rgb(mix([24, 18, 20], n.color, 0.18)) : "rgb(26,24,26)";
    pathOf(ctx, face);
    ctx.fill();
    const col = n.color;
    // a tube round the edge of the face, inset
    const ring = cam.projectPoly([P(ns + 0.11, d0 + 0.1, z0 + 0.1), P(ns + 0.11, d1 - 0.1, z0 + 0.1), P(ns + 0.11, d1 - 0.1, z1 - 0.1), P(ns + 0.11, d0 + 0.1, z1 - 0.1)]);
    const sc = cam.scaleAt(cam.depthOf(P(ns, (d0 + d1) / 2, (z0 + z1) / 2)));
    ctx.save();
    ctx.lineJoin = "round";
    if (ring) {
      if (on) {
        ctx.shadowColor = rgb(col, 0.9);
        ctx.shadowBlur = Math.min(40, sc * 0.5);
      }
      ctx.strokeStyle = on ? rgb(col) : rgb(scale(col, 0.25));
      ctx.lineWidth = Math.max(1.2, sc * 0.07);
      pathOf(ctx, ring);
      ctx.stroke();
      if (on) {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(255,235,235,0.8)";
        ctx.lineWidth = Math.max(0.6, sc * 0.025);
        ctx.stroke();
      }
    }
    ctx.restore();
    // letters stacked down the face
    for (let i = 0; i < text.length; i++) {
      const z = z1 - 0.55 - i * ((z1 - z0 - 0.8) / Math.max(1, text.length - 1));
      const c = cam.project(P(ns + 0.12, (d0 + d1) / 2, z));
      if (!c) continue;
      drawNeonText(ctx, text[i]!, c[0], c[1], cam.scaleAt(c[2]) * 0.42, col, on ? 1 : 0, { align: "center" });
    }
    // the glow it throws on the wall and the pavement
    if (on) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      for (const [pd, pz, rr, al] of [[fd + sg * 0.05, (z0 + z1) / 2, 4.5, 0.35], [fd + sg * 1.8, 0, 5, 0.3]] as const) {
        const c = cam.project(P(ns, pd, pz));
        if (!c) continue;
        const r = cam.scaleAt(c[2]) * rr;
        const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
        g.addColorStop(0, rgb(col, al));
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(c[0] - r, c[1] - r, 2 * r, 2 * r);
      }
      ctx.restore();
    }
  }

  function drawGrate(ctx: CanvasRenderingContext2D, s: number, d: number, seed: number): void {
    const q = cam.projectPoly([P(s - 0.6, d - 0.35, 0.01), P(s + 0.6, d - 0.35, 0.01), P(s + 0.6, d + 0.35, 0.01), P(s - 0.6, d + 0.35, 0.01)]);
    if (!q) return;
    ctx.fillStyle = "rgb(16,16,18)";
    pathOf(ctx, q);
    ctx.fill();
    ctx.strokeStyle = rgb(mix([90, 84, 76], PALETTE.amber, lampLight(s, d) * 0.5), 0.8);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 7; i++) {
      const a = cam.project(P(s - 0.6 + i * 0.17, d - 0.33, 0.01)), b = cam.project(P(s - 0.6 + i * 0.17, d + 0.33, 0.01));
      if (a && b) (ctx.moveTo(a[0], a[1]), ctx.lineTo(b[0], b[1]));
    }
    ctx.stroke();
    // steam: soft puffs rising and drifting, lit where a lamp is near
    const k = lampLight(s, d);
    const col = mix([150, 156, 166], [255, 200, 150], k * 0.6);
    ctx.save();
    for (let i = 0; i < 9; i++) {
      const age = (time * 0.35 + i / 9 + hash01(seed, i)) % 1;
      const c = cam.project(P(s + age * 1.2 + Math.sin(time + i) * 0.2, d, age * 3.2));
      if (!c) continue;
      const r = cam.scaleAt(c[2]) * (0.3 + age * 0.9);
      const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
      g.addColorStop(0, rgb(col, 0.22 * (1 - age)));
      g.addColorStop(1, rgb(col, 0));
      ctx.fillStyle = g;
      ctx.fillRect(c[0] - r, c[1] - r, 2 * r, 2 * r);
    }
    ctx.restore();
  }

  function drawRain(ctx: CanvasRenderingContext2D): void {
    const rain = env.rain;
    if (rain <= 0) return;
    // three layers: fine and far, middling, and a few big streaks close to the lens
    const layers: [number, number, number, number][] = [[1.2, 0.035, 0.14, 0.7], [0.7, 0.06, 0.22, 1], [0.12, 0.12, 0.3, 1.6]];
    ctx.save();
    ctx.lineCap = "round";
    layers.forEach(([dens, lenK, alpha, wk], li) => {
      const n = Math.floor((80 + rain * 4) * dens);
      ctx.lineWidth = Math.max(1, u * wk);
      ctx.strokeStyle = `rgba(200,214,232,${alpha})`;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const sp = (0.8 + hash01(i, li, 2) * 0.5) * (1 + li * 0.5);
        const x = (hash01(i, li, 1) * W * 1.3 + time * 120 * u * sp) % (W * 1.3) - W * 0.15;
        const y = ((hash01(i, li, 3) * H + time * H * 1.5 * sp) % (H * 1.25)) - H * 0.12;
        const len = H * lenK * (0.7 + 0.6 * hash01(i, li, 4));
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * 0.12, y + len);
      }
      ctx.stroke();
    });
    ctx.restore();
  }

  /** Air: far things fade into the blue haze of a wet night, as in street.png. */
  function drawHaze(ctx: CanvasRenderingContext2D): void {
    const far = cam.project(P(camS - 90, KERB + ROAD / 2, 0));
    const mid = cam.project(P(camS - 25, KERB + ROAD / 2, 0));
    if (!far || !mid) return;
    const k = 0.25 + Math.min(0.35, env.rain / 250 + env.fog / 150);
    const haze = mix(env.skyLow, [70, 86, 110], 0.5);
    const g = ctx.createLinearGradient(0, Math.min(far[1], mid[1]) - H * 0.25, 0, mid[1]);
    g.addColorStop(0, rgb(haze, k * 1.2));
    g.addColorStop(0.55, rgb(haze, k * 0.6));
    g.addColorStop(1, rgb(haze, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, mid[1]);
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
    for (const p of [...near, ...far]) {
      if (!p.ex.neon || p.s1 < camS - 200 || p.s0 > camS + 25) continue;
      if (!p.near && p.s1 > cam.pos[0] - 24) continue; // a roof under the camera
      const ns = wallS(p, p.ex.neon.s);
      items.push({ depth: cam.depthOf(P(ns, p.near ? 0.9 : FAR - 0.9, 5)), draw: () => drawBlade(ctx, p) });
    }
    // parked cars where a building's hash puts one at the kerb
    for (const p of [...near, ...far]) {
      if (hash01(p.b.id, 77) > 0.3 || p.s1 - p.s0 < 7 || !p.near) continue;
      const s = (p.s0 + p.s1) / 2 + (hash01(p.b.id, 78) - 0.5) * 3;
      const d = p.near ? KERB + 1.15 : KERB + ROAD - 1.15;
      if (s < camS - 160 || s > camS + 20) continue;
      if (lampS.some((l) => Math.abs(l - s) < 2.8)) continue;
      const col = ([[22, 26, 34], [30, 30, 32], [44, 30, 30], [34, 44, 40]] as RGB[])[Math.floor(hash01(p.b.id, 79) * 4)]!;
      items.push({ depth: cam.depthOf(P(s, d, 0.5)), draw: () => drawCar(ctx, s, d, p.near ? -1 : 1, col, false) });
    }
    // a grate in the pavement here and there, breathing steam on a cold wet night
    for (const p of near) {
      if (hash01(p.b.id, 81) > 0.35) continue;
      const gs = p.s0 + (p.s1 - p.s0) * (0.25 + 0.5 * hash01(p.b.id, 82));
      if (gs < camS - 120 || gs > camS + 20) continue;
      items.push({ depth: cam.depthOf(P(gs, 2.4, 0)) + 0.5, draw: () => drawGrate(ctx, gs, 2.4, p.b.id) });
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

    drawHaze(ctx);
    drawRain(ctx);
    if (env.fog > 0) {
      ctx.fillStyle = rgb(mix(env.skyLow, [120, 126, 134], 0.4), Math.min(0.45, env.fog / 200));
      ctx.fillRect(0, 0, W, H);
    }
    finish(ctx, W, H, { bloom: 0.9, paint: 0.35, grade: 0.45, vignette: 0.7, grain: 0.07, frame: Math.floor(time * 24) });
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
