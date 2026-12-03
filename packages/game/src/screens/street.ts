import {
  businessOpen, dateOf, dayOf, formatDate, lightsOn, sunAzimuth, TICK_MINUTES, TICKS_PER_HOUR,
  type Building, type Person, type Weather,
} from "@loose-ends/sim";
import {
  add, Camera, COAT_COLORS, cutCornerPath, drawNeonText, drawPanel, drawSpaced, fillPoly, filmTreatment,
  FONT, hash01, mix, PALETTE, rgb, scale, type RGB, type V3,
} from "@loose-ends/render";
import type { PointerInfo, Screen, Shell } from "../shell";
import type { LiveCity, Trip } from "../live";
import { buildExterior, GROUND_FLOOR, UPPER_FLOOR, type Exterior, type Wall, type WindowSlot } from "./street-build";

/**
 * The street at eye level from a high window, as in docs/design/street.png and
 * street-dawn.png. Everything shown comes from the running simulation: the buildings
 * and their rooms (a window is lit when the room's light is on), the street lamps, the
 * sky from the sun's position, rain, fog and wet ground from the weather, and every
 * figure, car and tram is a resident exactly where their trip puts them.
 */

const ROAD_HALF = 4;
const LAMP_SPACING = 30;
const SPEEDS: { label: string; ticksPerSec: number }[] = [
  { label: "1×", ticksPerSec: 1 / 300 },
  { label: "5×", ticksPerSec: 1 / 60 },
  { label: "20×", ticksPerSec: 1 / 15 },
  { label: "1 min/s", ticksPerSec: 1 / 5 },
  { label: "5 min/s", ticksPerSec: 1 },
  { label: "1 h/s", ticksPerSec: 12 },
];

interface Env {
  amb: number;
  night: number;
  dawn: number;
  sky: number;
  sunDir: [number, number];
  sunUp: number;
  weather: Weather;
  wet: number;
  fogDist: number;
  haze: RGB;
  skyTop: RGB;
  skyHorizon: RGB;
  lamps: boolean;
}

interface Drawable { depth: number; draw: () => void }

interface StreetLine { id: number; horizontal: boolean; c: number; min: number; max: number; name: string }

export function streetScreen(shell: Shell): Screen {
  let live = shell.live;
  let city = live.world.city;
  let exteriors: Exterior[] = [];
  let lamps: { x: number; y: number; ox: number; oy: number }[] = [];
  let grates: { x: number; y: number; seed: number }[] = [];
  let streets: StreetLine[] = [];
  const cam = new Camera();
  let litRooms = new Set<number>();
  let awake = new Map<number, number>(); // room -> first awake occupant
  let openBuildings = new Set<number>();
  let litTick = -1;

  // view state
  let streetIdx = 0;
  let along = 0;
  let dirSign = 1;
  let lookSide = 1; // which side of the street the camera faces: 1 right, -1 left
  let follow: number | null = null;
  let selected: number | null = null;
  let selectedBuilding: number | null = null;
  let speedIdx = 1;
  let anchor: [number, number] = [0, 0];
  let focusPt: [number, number] | null = null;
  let camZ = 14;
  let roofUnder: Exterior | null = null; // the building the camera stands on
  let windowOf: Exterior | null = null; // or the one it looks out of (not drawn)
  let heading: [number, number] = [1, 0];
  let hover: { x: number; y: number } = { x: -1, y: -1 };
  let figureHits: { p: number; x0: number; y0: number; x1: number; y1: number; depth: number }[] = [];
  let buildingHits: { id: number; poly: [number, number][]; depth: number }[] = [];
  let time = 0;
  let W = 1, H = 1;

  function setup(): void {
    live = shell.live;
    city = live.world.city;
    const roomsBy = new Map<number, typeof city.rooms>();
    for (const r of city.rooms) {
      if (!roomsBy.has(r.building)) roomsBy.set(r.building, []);
      roomsBy.get(r.building)!.push(r);
    }
    const bizByBuilding = new Map<number, string>();
    for (const b of live.world.pop.businesses) if (!bizByBuilding.has(b.building) || ["bar", "club", "hotel", "diner"].includes(b.kind)) bizByBuilding.set(b.building, b.name);
    exteriors = city.buildings.map((b) => buildExterior(city, b, roomsBy.get(b.id) ?? [], bizByBuilding.get(b.id) ?? b.name ?? null));

    // straight streets: group edges by street id and line (a street with a jog is two lines)
    const byStreet = new Map<string, StreetLine>();
    for (const e of city.edges) {
      const a = city.nodes[e.a]!, b = city.nodes[e.b]!;
      const horizontal = Math.abs(a.y - b.y) < 1e-6;
      const vertical = Math.abs(a.x - b.x) < 1e-6;
      if (!horizontal && !vertical) continue;
      const lo = horizontal ? Math.min(a.x, b.x) : Math.min(a.y, b.y);
      const hi = horizontal ? Math.max(a.x, b.x) : Math.max(a.y, b.y);
      const c = horizontal ? a.y : a.x;
      const key = `${e.street}:${horizontal ? "h" : "v"}:${c}`;
      const s = byStreet.get(key);
      if (s) {
        s.min = Math.min(s.min, lo);
        s.max = Math.max(s.max, hi);
      } else byStreet.set(key, { id: e.street, horizontal, c, min: lo, max: hi, name: city.streets[e.street]!.name });
    }
    streets = [...byStreet.values()].filter((s) => s.max - s.min >= 140);
    // only streets with something to look at: at least two buildings front them
    streets = streets.filter((st) => city.buildings.filter((b) => streets[lineOf(city.edges[b.frontEdge]!)] === st).length >= 2);

    lamps = [];
    grates = [];
    for (const e of city.edges) {
      const a = city.nodes[e.a]!, b = city.nodes[e.b]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
      const nx = -uy, ny = ux;
      const n = Math.max(1, Math.floor((len - 16) / LAMP_SPACING) + 1);
      for (let k = 0; k < n; k++) {
        const s = 12 + k * ((len - 24) / Math.max(1, n - 1 || 1));
        const side = (k + e.id) % 2 === 0 ? 1 : -1;
        const off = side * (ROAD_HALF + 0.55);
        lamps.push({ x: a.x + ux * s + nx * off, y: a.y + uy * s + ny * off, ox: -nx * side, oy: -ny * side });
      }
      if (!e.bridge) {
        const s = len * (0.3 + 0.4 * hash01(e.id, 77));
        const side = hash01(e.id, 78) < 0.5 ? 1 : -1;
        grates.push({ x: a.x + ux * s + nx * side * (ROAD_HALF + 1.8), y: a.y + uy * s + ny * side * (ROAD_HALF + 1.8), seed: e.id });
      }
    }

    // where to start: a building asked for, or the liveliest street at night
    const want = Number(shell.params.get("building"));
    let startB: Building | undefined = Number.isFinite(want) && shell.params.has("building") ? city.buildings[want] : undefined;
    if (!startB) {
      const score = new Map<number, number>();
      for (const b of city.buildings) {
        // a lively frontage of tall buildings: neon businesses and storeys both count
        const w = b.kind === "bar" || b.kind === "club" ? 3 : b.kind === "hotel" ? 6 : b.kind === "diner" ? 1.5 : 0;
        score.set(b.frontEdge, (score.get(b.frontEdge) ?? 0) + w + Math.max(0, b.floors - 2) * 1.6);
      }
      // and the streets people are walking along right now
      const passing = new Map<number, number>();
      for (const trip of live.trips.values()) {
        if (trip.mode !== "walk") continue;
        for (const st of streets) {
          const on = trip.pts.some(([x, y]) => (st.horizontal ? Math.abs(y - st.c) < 1 && x >= st.min && x <= st.max : Math.abs(x - st.c) < 1 && y >= st.min && y <= st.max));
          if (on) passing.set(streets.indexOf(st), (passing.get(streets.indexOf(st)) ?? 0) + 1);
        }
      }
      let best = 0, bestScore = -1;
      for (const [edge, sc0] of score) {
        const li = lineOf(city.edges[edge]!);
        if (li < 0) continue;
        const sc = sc0 + 1.5 * (passing.get(li) ?? 0);
        if (sc > bestScore) (bestScore = sc, (best = edge));
      }
      startB = city.buildings.find((b) => b.frontEdge === best) ?? city.buildings[0]!;
    }
    viewBuilding(startB, true);
    follow = null;
    litTick = -1;
    camZ = 10;
  }
  setup();

  /** Index of the straight street line an edge lies on, or -1. */
  function lineOf(e: { a: number; b: number; street: number }): number {
    const a = city.nodes[e.a]!, b = city.nodes[e.b]!;
    const horizontal = Math.abs(a.y - b.y) < 1e-6;
    const c = horizontal ? a.y : a.x;
    return streets.findIndex((s) => s.id === e.street && s.horizontal === horizontal && Math.abs(s.c - c) < 1e-6);
  }

  /** Stand across the street from a building, looking along the street with it on the right. */
  function viewBuilding(b: Building, snap: boolean): void {
    const idx = lineOf(city.edges[b.frontEdge]!);
    if (idx < 0) return;
    streetIdx = idx;
    const s = streets[idx]!;
    const bx = (b.x0 + b.x1) / 2, by = (b.y0 + b.y1) / 2;
    dirSign = s.horizontal ? (by >= s.c ? 1 : -1) : (bx >= s.c ? -1 : 1);
    lookSide = 1;
    along = (s.horizontal ? bx : by) - 34 * dirSign;
    if (snap) {
      heading = s.horizontal ? [dirSign, 0] : [0, dirSign];
      anchor = s.horizontal ? [along, s.c] : [s.c, along];
    }
  }

  /** The tallest, liveliest building fronting a street. */
  function bestOn(st: StreetLine): Building | undefined {
    let best: Building | undefined, bestScore = -1;
    for (const b of city.buildings) {
      if (streets[lineOf(city.edges[b.frontEdge]!)] !== st) continue;
      const sc = b.floors + (["bar", "club", "hotel", "diner"].includes(b.kind) ? 2 : 0);
      if (sc > bestScore) (bestScore = sc, (best = b));
    }
    return best;
  }

  // ---- simulation lookups ---------------------------------------------------

  function refreshLights(): void {
    if (live.tick === litTick) return;
    litTick = live.tick;
    litRooms = new Set();
    awake = new Map();
    const sky = live.sky();
    for (const r of city.rooms) if (lightsOn(live.world, r.id, sky)) litRooms.add(r.id);
    for (const p of live.world.pop.people) {
      if (live.trips.has(p.id)) continue;
      const room = live.world.life.roomOf(p.id);
      if (room >= 0 && live.world.life.activityOf(p.id) !== "sleep" && !awake.has(room)) awake.set(room, p.id);
    }
    openBuildings = new Set();
    for (const b of live.world.pop.businesses) if (businessOpen(b, live.tick)) openBuildings.add(b.building);
  }

  function environment(): Env {
    const weather = live.weather();
    const sky = live.sky();
    const elev = live.sunElevation();
    const L = Math.log10(Math.max(sky, 0.001));
    const amb = Math.max(0.16, Math.min(1, 0.16 + 0.84 * ((L + 0.5) / 4.6)));
    const night = Math.max(0, Math.min(1, (2.6 - L) / 2.6));
    const dawn = Math.max(0, 1 - Math.abs(elev - 1) / 9) * (1 - weather.cloud / 160);
    const minute = (live.time % 288) * TICK_MINUTES;
    const az = sunAzimuth(dayOf(live.tick), minute) * (Math.PI / 180);
    const overcast = weather.cloud / 100;

    let skyTop: RGB, skyHorizon: RGB;
    if (elev < -10) (skyTop = [8, 11, 20]), (skyHorizon = [28, 36, 54]);
    else if (elev < -3) {
      const t = (elev + 10) / 7;
      skyTop = mix([8, 11, 20], [30, 36, 62], t);
      skyHorizon = mix([28, 36, 54], [120, 90, 110], t);
    } else if (elev < 6) {
      const t = (elev + 3) / 9;
      skyTop = mix([30, 36, 62], [92, 104, 128], t);
      skyHorizon = mix([214, 128, 110], [238, 176, 140], t);
    } else {
      const t = Math.min(1, (elev - 6) / 20);
      skyTop = mix([92, 104, 128], [104, 122, 146], t);
      skyHorizon = mix([214, 176, 150], [170, 176, 180], t);
    }
    const grey = mix(skyTop, [skyTop[0] * 0.6 + 30, skyTop[1] * 0.6 + 32, skyTop[2] * 0.6 + 36], 1);
    skyTop = mix(skyTop, grey, overcast * 0.7);
    skyHorizon = mix(skyHorizon, scale(mix(skyHorizon, [120, 124, 130], 0.7), 0.4 + 0.6 * amb), overcast * 0.6);
    let fogDist = 420 - overcast * 80;
    if (weather.rain > 0) fogDist = Math.min(fogDist, 190 - weather.rain * 0.9);
    if (weather.fog > 0) fogDist = Math.min(fogDist, Math.max(28, 150 - weather.fog * 1.3));
    const haze = mix(skyHorizon, [60, 70, 86], 0.45 * night);
    return {
      amb, night, dawn, sky, weather, wet: live.wetness(), fogDist, haze, skyTop, skyHorizon,
      sunDir: [Math.sin(az), -Math.cos(az)], sunUp: Math.max(0, Math.sin(elev * Math.PI / 180)),
      lamps: live.world.weather.lampsOn(),
    };
  }

  // ---- colour helpers -----------------------------------------------------------

  let env!: Env;
  const hazeF = (depth: number) => 1 - Math.exp(-depth / env.fogDist);
  function surface(c: RGB, normal: [number, number] | null, depth: number, up = 0): RGB {
    let k = env.amb;
    let col: RGB = scale(c, 1);
    const day = 1 - env.night;
    k *= 1 + 0.85 * day;
    if (normal) {
      // flat sun shading by face: lit faces warm, the rest in cool shade
      const facing = Math.max(0, normal[0] * env.sunDir[0] + normal[1] * env.sunDir[1]);
      const sunK = (1 - env.weather.cloud / 130) * Math.min(1, env.sunUp * 6 + env.dawn);
      k *= 0.74 + 0.5 * facing * sunK;
      if (facing > 0) col = add(col, env.dawn > 0.2 ? PALETTE.dawnPink : [40, 26, 8], 0.35 * facing * sunK * Math.max(env.dawn, 0.4));
      else col = add(col, [0, 6, 18], 0.6 * day);
    } else k *= 0.9 + up * 0.15;
    const lit = scale(col, k);
    // at night surfaces settle toward a readable slate blue, keeping their relative tone
    // ground stays darker than walls so lamp pools and reflections carry the street
    const nightCol = scale([42, 50, 68], (0.7 + 0.45 * (c[0] + c[1] + c[2]) / 240) * (normal ? 1 : 0.62));
    const night = mix(lit, nightCol, env.night * 0.72);
    return mix(night, env.haze, hazeF(depth));
  }
  const lightA = (depth: number) => Math.max(0, 1 - hazeF(depth) * 0.85);

  // ---- camera -----------------------------------------------------------------------

  function placeCamera(): void {
    const s = streets[streetIdx]!;
    if (follow !== null) {
      const st = live.travelState(follow);
      if (st) {
        const dom: [number, number] = Math.abs(st.dx) > Math.abs(st.dy) ? [Math.sign(st.dx), 0] : [0, Math.sign(st.dy)];
        heading = turnToward(heading, dom, 0.06);
        const target: [number, number] = [st.x - heading[0] * 26, st.y - heading[1] * 26];
        anchor = [anchor[0] + (target[0] - anchor[0]) * 0.08, anchor[1] + (target[1] - anchor[1]) * 0.08];
      }
    } else {
      along = Math.max(s.min - 30, Math.min(s.max + 30, along));
      const target: [number, number] = s.horizontal ? [along, s.c] : [s.c, along];
      const hd: [number, number] = s.horizontal ? [dirSign, 0] : [0, dirSign];
      anchor = [anchor[0] + (target[0] - anchor[0]) * 0.15, anchor[1] + (target[1] - anchor[1]) * 0.15];
      heading = turnToward(heading, hd, 0.15);
    }
    // looking down the street with one row of façades filling that side (street.png)
    const n: [number, number] = [-heading[1] * lookSide, heading[0] * lookSide];
    if (follow !== null) {
      const st = live.travelState(follow);
      if (st) {
        // camera rides above the street's centreline behind them, looking at them
        const q = personPose(live.world.pop.people[follow]!, st);
        focusPt = focusPt ? [focusPt[0] + (st.x - focusPt[0]) * 0.1, focusPt[1] + (st.y - focusPt[1]) * 0.1] : [st.x, st.y];
        const eye: V3 = [focusPt[0] - heading[0] * 22, focusPt[1] - heading[1] * 22, 13];
        cam.lookAt(eye, [q.x + heading[0] * 8, q.y + heading[1] * 8, 0.5], W, H, 50);
        return;
      }
    }
    focusPt = null;
    // camera height follows the buildings along this stretch: low streets get a low eye
    let hsum = 0, hn = 0;
    for (const ex of exteriors) {
      const cx = (ex.b.x0 + ex.b.x1) / 2, cy = (ex.b.y0 + ex.b.y1) / 2;
      const ahead = (cx - anchor[0]) * heading[0] + (cy - anchor[1]) * heading[1];
      const side = Math.abs((cx - anchor[0]) * n[0] + (cy - anchor[1]) * n[1]);
      if (ahead > -10 && ahead < 80 && side < 45) (hsum += ex.height), hn++;
    }
    // as in street.png: standing on the roof of the building across the street, at its
    // front parapet, looking down the street with the façades opposite filling the right
    const behind: [number, number] = [anchor[0] - n[0] * 9 - heading[0] * 3, anchor[1] - n[1] * 9 - heading[1] * 3];
    const own = exteriors.find((ex) => behind[0] >= ex.b.x0 && behind[0] <= ex.b.x1 && behind[1] >= ex.b.y0 && behind[1] <= ex.b.y1);
    // a low building: stand on its roof; a tall one: look out of a third-floor window
    const onRoof = !!own && own.height + 1.7 <= 16;
    roofUnder = onRoof ? own! : null;
    windowOf = !onRoof && own ? own : null;
    const wantZ = onRoof ? Math.max(8, own!.height + 1.7) : 11;
    const lateral = onRoof ? 8.2 : 6.4;
    camZ += (wantZ - camZ) * 0.08;
    if (Math.abs(camZ - wantZ) > 6) camZ = wantZ;
    const eye: V3 = [anchor[0] - n[0] * lateral - heading[0] * 3, anchor[1] - n[1] * lateral - heading[1] * 3, camZ];
    const tgt: V3 = [anchor[0] + heading[0] * 34 + n[0] * 5, anchor[1] + heading[1] * 34 + n[1] * 5, 1.5];
    cam.lookAt(eye, tgt, W, H, 58);
  }

  // ---- ground ------------------------------------------------------------------------

  function drawSky(ctx: CanvasRenderingContext2D): number {
    const far = cam.project([cam.pos[0] + heading[0] * 4000, cam.pos[1] + heading[1] * 4000, 0]);
    const hy = far ? far[1] : H * 0.3;
    const g = ctx.createLinearGradient(0, 0, 0, Math.max(10, hy));
    g.addColorStop(0, rgb(env.skyTop));
    g.addColorStop(1, rgb(env.skyHorizon));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // distant city beyond the edge of the map: layered hazy blocks on the horizon
    for (let layer = 0; layer < 3; layer++) {
      const col = mix(env.skyHorizon, scale(env.skyTop, 0.7), 0.25 + layer * 0.2);
      ctx.fillStyle = rgb(mix(col, env.haze, 0.3));
      ctx.beginPath();
      ctx.moveTo(0, hy + 2);
      const unit = W / 60;
      let x = 0, i = 0;
      while (x < W) {
        const bw = unit * (1 + hash01(layer, i, 3) * 2.5);
        const bh = (H * 0.02) * (1 + hash01(layer, i, 4) * (3 - layer)) * (hash01(layer, i, 9) < 0.06 ? 3 : 1);
        ctx.lineTo(x, hy - bh * (1.6 - layer * 0.35));
        ctx.lineTo(x + bw, hy - bh * (1.6 - layer * 0.35));
        x += bw;
        i++;
      }
      ctx.lineTo(W, hy + 2);
      ctx.closePath();
      ctx.fill();
      if (env.night > 0.4 && layer > 0) {
        // far lit windows: sparse amber specks
        ctx.fillStyle = rgb(PALETTE.amber, 0.35 * env.night * (layer / 2));
        for (let k = 0; k < 90; k++) {
          const px = hash01(layer, k, 21) * W;
          const py = hy - hash01(layer, k, 22) * H * 0.05 * (1.6 - layer * 0.35);
          ctx.fillRect(px, py, 2, 2);
        }
      }
    }
    return hy;
  }

  function quad(ctx: CanvasRenderingContext2D, pts: V3[], color: string): [number, number][] | null {
    const p = cam.projectPoly(pts);
    if (!p) return null;
    ctx.fillStyle = color;
    fillPoly(ctx, p);
    return p;
  }

  function drawGround(ctx: CanvasRenderingContext2D): void {
    const m = 600;
    const asphalt = surface(env.wet > 0 ? scale(PALETTE.asphalt, 0.8) : PALETTE.asphalt, null, 60);
    quad(ctx, [[-m, -m, 0], [city.width + m, -m, 0], [city.width + m, city.height + m, 0], [-m, city.height + m, 0]], rgb(asphalt));
    // river
    const rp = city.river.points;
    const hw = city.river.halfWidth;
    const waterCol = rgb(surface(PALETTE.water, null, 120));
    for (let i = 0; i + 1 < rp.length; i++) {
      const [ax, ay] = rp[i]!, [bx, by] = rp[i + 1]!;
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const nx = -(by - ay) / l, ny = (bx - ax) / l;
      const depth = cam.depthOf([(ax + bx) / 2, (ay + by) / 2, 0]);
      if (depth < -40) continue;
      quad(ctx, [[ax + nx * hw, ay + ny * hw, -0.6], [bx + nx * hw, by + ny * hw, -0.6], [bx - nx * hw, by - ny * hw, -0.6], [ax - nx * hw, ay - ny * hw, -0.6]], waterCol);
    }
    // pavements: each block inset from the street centrelines
    for (const bl of city.blocks) {
      if (bl.use === "river") continue;
      const cxy: V3 = [(bl.x0 + bl.x1) / 2, (bl.y0 + bl.y1) / 2, 0];
      const depth = cam.depthOf(cxy);
      if (depth < -120 || depth > env.fogDist * 3.5) continue;
      const i = ROAD_HALF;
      let y0 = bl.y0 + i, y1 = bl.y1 - i;
      if (bl.dry === "north") y1 = (bl.y0 + bl.y1) / 2 - 6;
      if (bl.dry === "south") y0 = (bl.y0 + bl.y1) / 2 + 6;
      const kerb = surface(PALETTE.kerb, null, Math.max(1, depth));
      quad(ctx, [[bl.x0 + i, y0, 0.15], [bl.x1 - i, y0, 0.15], [bl.x1 - i, y1, 0.15], [bl.x0 + i, y1, 0.15]], rgb(kerb));
      const pave = surface(bl.use === "park" ? [52, 64, 50] : env.wet > 0 ? scale(PALETTE.pavement, 0.85) : PALETTE.pavement, null, Math.max(1, depth));
      const k = 0.3;
      quad(ctx, [[bl.x0 + i + k, y0 + k, 0.16], [bl.x1 - i - k, y0 + k, 0.16], [bl.x1 - i - k, y1 - k, 0.16], [bl.x0 + i + k, y1 - k, 0.16]], rgb(pave));
      // paving joints near the camera
      if (depth < 90 && bl.use !== "park") {
        ctx.strokeStyle = rgb(scale(pave, 0.82), 0.6);
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = bl.x0 + i + 1.8; x < bl.x1 - i; x += 1.8) {
          for (const [ya, yb] of [[y0, y0 + 3], [y1 - 3, y1]] as const) {
            const p0 = cam.project([x, ya, 0.17]), p1 = cam.project([x, yb, 0.17]);
            if (p0 && p1) (ctx.moveTo(p0[0], p0[1]), ctx.lineTo(p1[0], p1[1]));
          }
        }
        for (let y = y0 + 1.8; y < y1; y += 1.8) {
          for (const [xa, xb] of [[bl.x0 + i, bl.x0 + i + 3], [bl.x1 - i - 3, bl.x1 - i]] as const) {
            const p0 = cam.project([xa, y, 0.17]), p1 = cam.project([xb, y, 0.17]);
            if (p0 && p1) (ctx.moveTo(p0[0], p0[1]), ctx.lineTo(p1[0], p1[1]));
          }
        }
        ctx.stroke();
      }
    }
    // building shadows from the sun's real position
    const sunK = (1 - env.weather.cloud / 120) * Math.min(1, env.sunUp * 8);
    if (sunK > 0.05 && env.sunUp > 0.02) {
      const len = Math.min(160, 1 / Math.tan(Math.asin(Math.max(0.05, env.sunUp))));
      const sx = -env.sunDir[0] * len, sy = -env.sunDir[1] * len;
      ctx.fillStyle = rgb([16, 20, 34], 0.42 * sunK);
      for (const ex of exteriors) {
        const b = ex.b;
        const d = cam.depthOf([(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, 0]);
        if (d < -150 || d > env.fogDist * 2.5) continue;
        const h = ex.height;
        const pts: [number, number][] = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
        const all = [...pts, ...pts.map(([x, y]) => [x + sx * h, y + sy * h] as [number, number])];
        const hull = convexHull(all);
        const pr = cam.projectPoly(hull.map(([x, y]) => [x, y, 0.17] as V3));
        if (pr) fillPoly(ctx, pr);
      }
    }
    // bridges, lane markings, tram rails
    const tramEdges = new Set<string>();
    for (const tl of city.tramLines) for (let i = 0; i + 1 < tl.nodes.length; i++) tramEdges.add(`${Math.min(tl.nodes[i]!, tl.nodes[i + 1]!)}-${Math.max(tl.nodes[i]!, tl.nodes[i + 1]!)}`);
    for (const e of city.edges) {
      const a = city.nodes[e.a]!, b = city.nodes[e.b]!;
      const depth = cam.depthOf([(a.x + b.x) / 2, (a.y + b.y) / 2, 0]);
      if (depth < -100 || depth > env.fogDist * 3) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, nx = -uy, ny = ux;
      if (e.bridge) {
        const w = ROAD_HALF + 2.5;
        quad(ctx, [[a.x + nx * w, a.y + ny * w, 0.1], [b.x + nx * w, b.y + ny * w, 0.1], [b.x - nx * w, b.y - ny * w, 0.1], [a.x - nx * w, a.y - ny * w, 0.1]], rgb(surface([70, 66, 62], null, depth)));
        ctx.strokeStyle = rgb(surface([110, 104, 96], null, depth));
        ctx.lineWidth = Math.max(1, cam.scaleAt(Math.max(5, depth)) * 0.12);
        for (const side of [1, -1]) {
          ctx.beginPath();
          for (let s = 0; s <= len; s += 3) {
            const top = cam.project([a.x + ux * s + nx * w * side, a.y + uy * s + ny * w * side, 1.1]);
            const bot = cam.project([a.x + ux * s + nx * w * side, a.y + uy * s + ny * w * side, 0.1]);
            if (top && bot) (ctx.moveTo(top[0], top[1]), ctx.lineTo(bot[0], bot[1]));
          }
          ctx.stroke();
        }
      }
      // centre dashes, painted on the road
      const lw = cam.scaleAt(Math.max(3, depth)) * 0.13;
      const paint = rgb(surface([176, 170, 150], null, depth), 0.75);
      for (let s = 9; s + 2.4 < len - 8; s += 7) {
        const w2 = 0.08;
        quad(ctx, [
          [a.x + ux * s + nx * w2, a.y + uy * s + ny * w2, 0.02], [a.x + ux * (s + 2.6) + nx * w2, a.y + uy * (s + 2.6) + ny * w2, 0.02],
          [a.x + ux * (s + 2.6) - nx * w2, a.y + uy * (s + 2.6) - ny * w2, 0.02], [a.x + ux * s - nx * w2, a.y + uy * s - ny * w2, 0.02],
        ], paint);
      }
      if (tramEdges.has(`${Math.min(e.a, e.b)}-${Math.max(e.a, e.b)}`)) {
        ctx.strokeStyle = rgb(surface([120, 120, 124], null, depth), 0.8);
        ctx.lineWidth = Math.max(0.5, lw * 0.6);
        ctx.beginPath();
        for (const off of [-1.6, -0.9, 0.9, 1.6]) {
          const p0 = cam.project([a.x + nx * off, a.y + ny * off, 0.02]);
          const p1 = cam.project([b.x + nx * off, b.y + ny * off, 0.02]);
          if (p0 && p1) (ctx.moveTo(p0[0], p0[1]), ctx.lineTo(p1[0], p1[1]));
        }
        ctx.stroke();
      }
    }
    // puddles: dark mirror patches that pick up the sky
    if (env.wet > 0.15) {
      for (const e of city.edges) {
        const a = city.nodes[e.a]!, b = city.nodes[e.b]!;
        const mid: V3 = [(a.x + b.x) / 2, (a.y + b.y) / 2, 0];
        const depth = cam.depthOf(mid);
        if (depth < -80 || depth > 220) continue;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, nx = -uy, ny = ux;
        for (let k = 0; k < 7; k++) {
          const s = len * hash01(e.id, k, 61), o = (hash01(e.id, k, 62) - 0.5) * 2 * (ROAD_HALF + 2);
          const rx = 1.5 + hash01(e.id, k, 63) * 4 * env.wet, ry = 0.8 + hash01(e.id, k, 64) * 1.6;
          const cx = a.x + ux * s + nx * o, cy = a.y + uy * s + ny * o;
          const pts: V3[] = [];
          for (let j = 0; j < 10; j++) {
            const ang = (j / 10) * Math.PI * 2;
            const wob = 0.75 + 0.5 * hash01(e.id, k, j, 65);
            pts.push([cx + (ux * Math.cos(ang) * rx + nx * Math.sin(ang) * ry) * wob, cy + (uy * Math.cos(ang) * rx + ny * Math.sin(ang) * ry) * wob, 0.18]);
          }
          quad(ctx, pts, rgb(mix(env.skyHorizon, [20, 24, 34], 0.55 + 0.3 * env.night), 0.55 * env.wet));
        }
      }
    }
  }

  // ---- lights and reflections -------------------------------------------------------

  interface LightSrc { x: number; y: number; z: number; color: RGB; w: number; power: number }

  function gatherLights(): LightSrc[] {
    const out: LightSrc[] = [];
    if (env.lamps) for (const l of lamps) out.push({ x: l.x + l.ox * 1.3, y: l.y + l.oy * 1.3, z: 5.1, color: PALETTE.lampGlow, w: 0.5, power: 1 });
    for (const ex of exteriors) {
      const c: V3 = [(ex.b.x0 + ex.b.x1) / 2, (ex.b.y0 + ex.b.y1) / 2, 0];
      const d = cam.depthOf(c);
      if (d < -40 || d > 260) continue;
      if (ex.neon && neonLit(ex)) {
        const w = ex.walls[ex.neon.wall]!;
        const p = wallPoint(w, ex.neon.s);
        out.push({ x: p[0] + w.normal[0] * 0.9, y: p[1] + w.normal[1] * 0.9, z: 6, color: ex.neon.color, w: 0.8, power: 1.3 });
      }
      for (const w of ex.walls) {
        if (!w.front) continue;
        for (const s of w.windows) {
          if (!windowLit(ex, s) || !s.shop) continue;
          const p = wallPoint(w, s.s);
          out.push({ x: p[0] + w.normal[0] * 0.2, y: p[1] + w.normal[1] * 0.2, z: floorZ(s.floor) + s.sill + s.h / 2, color: PALETTE.amber, w: s.w * 0.6, power: 0.35 });
        }
      }
    }
    return out;
  }

  function drawLightPools(ctx: CanvasRenderingContext2D, lights: LightSrc[]): void {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const L of lights) {
      if (L.z > 7) continue;
      const g0 = cam.project([L.x, L.y, 0.2]);
      if (!g0) continue;
      const depth = g0[2];
      const r = (L.power >= 1 ? 7 : 3.2) * cam.scaleAt(depth);
      if (r < 2) continue;
      const a = (L.power >= 1 ? 0.22 : 0.12) * env.night * lightA(depth) * (1 + env.wet * 0.6);
      const grd = ctx.createRadialGradient(g0[0], g0[1], 0, g0[0], g0[1], r);
      grd.addColorStop(0, rgb(L.color, a));
      grd.addColorStop(1, rgb(L.color, 0));
      ctx.fillStyle = grd;
      ctx.save();
      ctx.translate(g0[0], g0[1]);
      ctx.scale(1, 0.42);
      ctx.translate(-g0[0], -g0[1]);
      ctx.fillRect(g0[0] - r, g0[1] - r, r * 2, r * 2);
      ctx.restore();
    }
    // reflections on wet ground: broken vertical streaks under every light
    if (env.wet > 0.05) {
      for (const L of lights) {
        const top = cam.project([L.x, L.y, 0.2]);
        const bot = cam.project([L.x, L.y, -L.z * 1.6]);
        if (!top || !bot) continue;
        const depth = top[2];
        const width = Math.max(1, L.w * 0.55 * cam.scaleAt(depth));
        const a = 0.5 * env.wet * L.power * lightA(depth) * (0.35 + 0.65 * env.night);
        // a soft wide smear and a brighter broken core that ripples with the rain
        for (const [wk, ak] of [[2.6, 0.35], [1, 1]] as const) {
          const grd = ctx.createLinearGradient(top[0], top[1], bot[0], bot[1]);
          grd.addColorStop(0, rgb(L.color, a * ak));
          grd.addColorStop(0.6, rgb(L.color, a * ak * 0.4));
          grd.addColorStop(1, rgb(L.color, 0));
          ctx.strokeStyle = grd;
          ctx.lineWidth = width * wk;
          ctx.beginPath();
          const steps = 10;
          for (let i = 0; i <= steps; i++) {
            const f = i / steps;
            const wob = Math.sin(time * 3 + f * 9 + L.x * 0.7) * width * 0.35 * f * (0.4 + env.weather.rain / 100);
            const x = top[0] + (bot[0] - top[0]) * f + wob, y = top[1] + (bot[1] - top[1]) * f;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  // ---- buildings ----------------------------------------------------------------------

  const floorZ = (f: number) => (f === 0 ? 0 : GROUND_FLOOR + (f - 1) * UPPER_FLOOR);
  function wallPoint(w: Wall, s: number): [number, number] {
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    return [w.a[0] + ((w.b[0] - w.a[0]) / len) * s, w.a[1] + ((w.b[1] - w.a[1]) / len) * s];
  }
  function wallQuad(w: Wall, s0: number, s1: number, z0: number, z1: number, out = 0.02): V3[] {
    const p0 = wallPoint(w, s0), p1 = wallPoint(w, s1);
    const ox = w.normal[0] * out, oy = w.normal[1] * out;
    return [[p0[0] + ox, p0[1] + oy, z0], [p1[0] + ox, p1[1] + oy, z0], [p1[0] + ox, p1[1] + oy, z1], [p0[0] + ox, p0[1] + oy, z1]];
  }
  function windowLit(ex: Exterior, s: WindowSlot): boolean {
    if (s.shop) return openBuildings.has(ex.b.id) && (env.night > 0.15 || litRooms.has(s.room)) || litRooms.has(s.room);
    return litRooms.has(s.room);
  }
  function neonLit(ex: Exterior): boolean {
    if (!ex.neon) return false;
    const on = openBuildings.has(ex.b.id) || (ex.b.kind === "hotel" && env.night > 0.3);
    if (!on || env.night < 0.25) return false;
    // occasional flicker
    const f = hash01(ex.b.id, Math.floor(time * 9));
    return !(f < 0.025);
  }

  function drawBuilding(ctx: CanvasRenderingContext2D, ex: Exterior, depth: number): void {
    const b = ex.b;
    const h = ex.height;
    const visibleWalls = ex.walls
      .map((w, i) => ({ w, i, mid: [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2] as [number, number] }))
      .filter(({ w, mid }) => cam.faces([mid[0], mid[1], h / 2], [w.normal[0], w.normal[1], 0]))
      .sort((p, q) => cam.depthOf([q.mid[0], q.mid[1], 0]) - cam.depthOf([p.mid[0], p.mid[1], 0]));
    const ink = rgb(mix([12, 14, 20], env.haze, hazeF(depth) * 0.8), 0.9);
    for (const { w, i } of visibleWalls) {
      const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
      const wd = cam.depthOf([(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2, h / 2]);
      const base = surface(ex.base, w.normal, wd);
      const p = quad(ctx, wallQuad(w, 0, len, 0, h, 0), rgb(base));
      if (!p) continue;
      if (w.front) buildingHits.push({ id: b.id, poly: p, depth: wd });
      // masonry courses on near walls
      const scNear = cam.scaleAt(wd);
      if (scNear > 6) {
        ctx.strokeStyle = rgb(scale(base, 0.8), Math.min(0.5, (scNear - 6) / 20));
        ctx.lineWidth = 1;
        ctx.beginPath();
        const step = ex.b.kind === "warehouse" || ex.b.kind === "factory" ? 0.3 : 0.55;
        for (let z = 0.7 + step; z < h - 0.8; z += step) {
          const a = cam.project([w.a[0], w.a[1], z]), c = cam.project([w.b[0], w.b[1], z]);
          if (a && c) (ctx.moveTo(a[0], a[1]), ctx.lineTo(c[0], c[1]));
        }
        ctx.stroke();
      }
      // wet darkening at the foot of the wall, then the plinth
      if (env.wet > 0.1) quad(ctx, wallQuad(w, 0, len, 0, 1.6, 0.01), rgb([10, 12, 18], 0.25 * env.wet));
      quad(ctx, wallQuad(w, 0, len, 0, 0.7), rgb(scale(base, 0.72)));
      if (b.floors > 1) quad(ctx, wallQuad(w, 0, len, GROUND_FLOOR - 0.35, GROUND_FLOOR, 0.05), rgb(surface(ex.trim, w.normal, wd)));
      // string courses between upper floors on the front
      if (w.front && b.floors > 2) {
        for (let f = 2; f < b.floors; f++) quad(ctx, wallQuad(w, 0, len, floorZ(f) - 0.14, floorZ(f), 0.03), rgb(scale(base, 0.86)));
      }
      const scaleNear = cam.scaleAt(wd);
      // pilasters between the window bays of taller fronts
      if (w.front && b.floors >= 3 && scaleNear > 2) {
        const upper = w.windows.filter((x) => x.floor === 1).map((x) => x.s).sort((x, y) => x - y);
        const pil = rgb(surface(scale(ex.base, 1.12), w.normal, wd));
        for (let k = 1; k < upper.length; k++) {
          const m = (upper[k - 1]! + upper[k]!) / 2;
          quad(ctx, wallQuad(w, m - 0.22, m + 0.22, GROUND_FLOOR, h - 0.75, 0.08), pil);
        }
      }
      // windows
      for (const s of w.windows) drawWindow(ctx, ex, w, s, wd, scaleNear);
      // door
      if (ex.door && ex.door.wall === i) drawDoor(ctx, ex, w, wd);
      // light thrown onto the wall by street lamps, lit windows and neon
      if (env.night > 0.12 && wd < env.fogDist * 2.2) washWall(ctx, ex, w, p, len, wd);
      // cornice
      if (ex.cornice) {
        quad(ctx, wallQuad(w, -0.3, len + 0.3, h - 0.75, h - 0.45, 0.35), rgb(surface(scale(ex.trim, 1.25), w.normal, wd)));
        quad(ctx, wallQuad(w, -0.3, len + 0.3, h - 0.45, h - 0.3, 0.35), rgb(surface(scale(ex.trim, 0.7), w.normal, wd)));
      }
      // outline
      ctx.strokeStyle = ink;
      ctx.lineWidth = Math.max(0.6, Math.min(2.2, scaleNear * 0.06));
      ctx.beginPath();
      ctx.moveTo(p[0]![0], p[0]![1]);
      for (let k = 1; k < p.length; k++) ctx.lineTo(p[k]![0], p[k]![1]);
      ctx.closePath();
      ctx.stroke();
    }
    // roof: tar paper with seams, a parapet with a lit coping edge
    if (cam.pos[2] > h) {
      const roofCol = surface(mix(scale(ex.base, 0.45), [30, 34, 44], 0.5), null, depth, 0);
      const rp = quad(ctx, [[b.x0, b.y0, h], [b.x1, b.y0, h], [b.x1, b.y1, h], [b.x0, b.y1, h]], rgb(scale(roofCol, 1.18)));
      if (rp) {
        const inset = 0.45;
        quad(ctx, [[b.x0 + inset, b.y0 + inset, h], [b.x1 - inset, b.y0 + inset, h], [b.x1 - inset, b.y1 - inset, h], [b.x0 + inset, b.y1 - inset, h]], rgb(roofCol));
        if (depth < 140) {
          ctx.strokeStyle = rgb(scale(roofCol, 0.8), 0.8);
          ctx.lineWidth = 1;
          ctx.beginPath();
          const along = b.x1 - b.x0 > b.y1 - b.y0;
          const span = along ? b.y1 - b.y0 : b.x1 - b.x0;
          for (let k = 1.1; k < span - 0.5; k += 1.1) {
            const a = along ? cam.project([b.x0 + inset, b.y0 + k, h]) : cam.project([b.x0 + k, b.y0 + inset, h]);
            const c = along ? cam.project([b.x1 - inset, b.y0 + k, h]) : cam.project([b.x0 + k, b.y1 - inset, h]);
            if (a && c) (ctx.moveTo(a[0], a[1]), ctx.lineTo(c[0], c[1]));
          }
          ctx.stroke();
          // puddles on a flat roof after rain
          if (env.wet > 0.2) {
            const px = b.x0 + (b.x1 - b.x0) * (0.2 + 0.6 * hash01(b.id, 55)), py = b.y0 + (b.y1 - b.y0) * (0.2 + 0.6 * hash01(b.id, 56));
            const pts: V3[] = [];
            for (let j = 0; j < 10; j++) {
              const ang = (j / 10) * Math.PI * 2, rr = (1.2 + 2 * hash01(b.id, j, 57)) * env.wet;
              pts.push([px + Math.cos(ang) * rr * 1.6, py + Math.sin(ang) * rr, h + 0.01]);
            }
            quad(ctx, pts, rgb(mix(env.skyHorizon, roofCol, 0.45), 0.7));
          }
        }
        ctx.strokeStyle = rgb(add(roofCol, [40, 40, 44], 1), 0.85);
        ctx.lineWidth = Math.max(1, Math.min(3, cam.scaleAt(depth) * 0.18));
        ctx.beginPath();
        rp.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.stroke();
      }
      // roof clutter right under the camera reads as floating shapes: leave it out
      const far = (x: number, y: number) => cam.depthOf([x, y, h]) > 12;
      for (const [x, y] of ex.vents) if (far(x, y)) box(ctx, x, y, h, 1.8, 1.4, 1.1, [1, 0], scale(ex.base, 0.6), depth);
      for (const [x, y] of ex.chimneys) if (far(x, y)) cylinder(ctx, x, y, h, 0.38, 1.9, scale(ex.trim, 0.8), depth);
      if (ex.waterTower) waterTower(ctx, (b.x0 + b.x1) / 2 + (b.x1 - b.x0) * 0.18, (b.y0 + b.y1) / 2, h, depth);
    }
    // awning and neon go last, they stand off the wall
    if (ex.awning) drawAwning(ctx, ex, depth);
    if (ex.neon) drawNeon(ctx, ex, depth);
  }

  function washWall(ctx: CanvasRenderingContext2D, ex: Exterior, w: Wall, poly: [number, number][], len: number, wd: number): void {
    const tx = (w.b[0] - w.a[0]) / len, ty = (w.b[1] - w.a[1]) / len;
    const glows: { s: number; z: number; r: number; col: RGB; a: number }[] = [];
    if (env.lamps) {
      for (const l of lamps) {
        const dx = l.x + l.ox * 1.3 - w.a[0], dy = l.y + l.oy * 1.3 - w.a[1];
        const off = dx * w.normal[0] + dy * w.normal[1];
        if (off < 0 || off > 7) continue;
        const s = dx * tx + dy * ty;
        if (s < -8 || s > len + 8) continue;
        glows.push({ s, z: 3.4, r: 8.5 - off * 0.6, col: PALETTE.lampGlow, a: 0.36 - off * 0.03 });
      }
    }
    for (const x of w.windows) {
      if (!windowLit(ex, x)) continue;
      glows.push({ s: x.s, z: floorZ(x.floor) + x.sill + x.h * 0.45, r: x.w * 1.1 + (x.shop ? 1.6 : 0.7), col: PALETTE.amber, a: x.shop ? 0.3 : 0.13 });
    }
    if (ex.neon && ex.neon.wall === ex.walls.indexOf(w) && neonLit(ex)) glows.push({ s: ex.neon.s, z: GROUND_FLOOR + 1.2, r: 6.5, col: ex.neon.color, a: 0.4 });
    if (!glows.length) return;
    // close walls get less: the camera is past the brightest part of the pool
    const la = lightA(wd) * Math.min(1, env.night * 1.4);
    ctx.save();
    ctx.beginPath();
    poly.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.clip();
    ctx.globalCompositeOperation = "lighter";
    for (const g of glows) {
      const q = wallPoint(w, g.s);
      const c = cam.project([q[0] + w.normal[0] * 0.05, q[1] + w.normal[1] * 0.05, g.z]);
      if (!c) continue;
      const r = g.r * cam.scaleAt(c[2]);
      if (r < 1.5) continue;
      // glows right beside the camera (whose lamps are out of shot) fade away
      const k = la * Math.max(0, Math.min(1, (c[2] - 5) / 14));
      if (k <= 0) continue;
      const grd = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], r);
      grd.addColorStop(0, rgb(g.col, g.a * k));
      grd.addColorStop(0.45, rgb(g.col, g.a * k * 0.35));
      grd.addColorStop(1, rgb(g.col, 0));
      ctx.fillStyle = grd;
      ctx.fillRect(c[0] - r, c[1] - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  function drawWindow(ctx: CanvasRenderingContext2D, ex: Exterior, w: Wall, s: WindowSlot, wd: number, sc: number): void {
    const z0 = floorZ(s.floor) + s.sill, z1 = z0 + s.h;
    // stone surround, a shade lighter than the wall
    if (!s.shop && sc > 1.5) {
      const sur = s.arched ? archPts(w, { ...s, w: s.w + 0.3 }, z0 - 0.05, z1 + 0.15) : wallQuad(w, s.s - s.w / 2 - 0.15, s.s + s.w / 2 + 0.15, z0 - 0.05, z1 + 0.2, 0.025);
      quad(ctx, sur, rgb(surface(scale(ex.trim, 1.55), w.normal, wd)));
    }
    const pts = s.arched ? archPts(w, s, z0, z1) : wallQuad(w, s.s - s.w / 2, s.s + s.w / 2, z0, z1, 0.03);
    const p = cam.projectPoly(pts);
    if (!p) return;
    const lit = windowLit(ex, s);
    const frame = rgb(mix([16, 18, 24], env.haze, hazeF(wd) * 0.7));
    // reveal (dark frame)
    ctx.fillStyle = frame;
    fillPoly(ctx, p);
    const inner = cam.projectPoly(s.arched ? archPts(w, s, z0 + 0.1, z1 - 0.1, 0.1) : wallQuad(w, s.s - s.w / 2 + 0.1, s.s + s.w / 2 - 0.1, z0 + 0.1, z1 - 0.1, 0.04));
    if (!inner) return;
    const la = lightA(wd);
    if (lit) {
      const glowK = 0.45 + 0.55 * env.night;
      const top = cam.project([...wallPoint(w, s.s), z1] as V3), bot = cam.project([...wallPoint(w, s.s), z0] as V3);
      const warm = hash01(s.room, 9) < 0.2 ? ([236, 210, 150] as RGB) : PALETTE.amber;
      const col = mix(surface([120, 120, 118], w.normal, wd), warm, glowK * la);
      if (top && bot) {
        const g = ctx.createLinearGradient(top[0], top[1], bot[0], bot[1]);
        g.addColorStop(0, rgb(scale(col, 0.78)));
        g.addColorStop(1, rgb(add(col, [30, 20, 0], 1)));
        ctx.fillStyle = g;
      } else ctx.fillStyle = rgb(col);
      fillPoly(ctx, inner);
      if (sc > 6) {
        ctx.save();
        ctx.beginPath();
        inner.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.clip();
        // a person at the window: the room's occupant, as a dark shape
        const who = awake.get(s.room);
        if (who !== undefined && hash01(s.room, s.s | 0, 13) < 0.7) {
          const base = wallPoint(w, s.s + (hash01(who, 2) - 0.5) * s.w * 0.4);
          const f = cam.project([base[0] - w.normal[0] * 0.6, base[1] - w.normal[1] * 0.6, z0 + 0.2]);
          if (f) {
            const k = cam.scaleAt(f[2]);
            ctx.fillStyle = rgb(scale(col, 0.32));
            ctx.beginPath();
            ctx.ellipse(f[0], f[1] - 1.05 * k, 0.15 * k, 0.19 * k, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(f[0] - 0.3 * k, f[1] + 0.2 * k);
            ctx.lineTo(f[0] - 0.24 * k, f[1] - 0.72 * k);
            ctx.lineTo(f[0] + 0.24 * k, f[1] - 0.72 * k);
            ctx.lineTo(f[0] + 0.3 * k, f[1] + 0.2 * k);
            ctx.fill();
          }
        } else if (s.lamp) {
          const base = wallPoint(w, s.s + s.w * 0.22);
          const f = cam.project([base[0] - w.normal[0] * 0.5, base[1] - w.normal[1] * 0.5, z0 + 0.05]);
          if (f) {
            const k = cam.scaleAt(f[2]);
            ctx.fillStyle = rgb(scale(col, 0.45));
            ctx.fillRect(f[0] - 0.03 * k, f[1] - 0.45 * k, 0.06 * k, 0.45 * k);
            ctx.fillStyle = rgb(add(col, [40, 40, 30]));
            ctx.beginPath();
            ctx.moveTo(f[0] - 0.12 * k, f[1] - 0.45 * k);
            ctx.lineTo(f[0] + 0.12 * k, f[1] - 0.45 * k);
            ctx.lineTo(f[0] + 0.07 * k, f[1] - 0.68 * k);
            ctx.lineTo(f[0] - 0.07 * k, f[1] - 0.68 * k);
            ctx.fill();
          }
        }
        if (s.blinds) {
          ctx.strokeStyle = rgb(scale(col, 0.55), 0.85);
          ctx.lineWidth = Math.max(0.6, sc * 0.035);
          ctx.beginPath();
          const n = Math.round(s.h / 0.16);
          const drop = hash01(s.room, 3) * 0.6;
          for (let k = 0; k < n * (1 - drop * 0.8); k++) {
            const z = z1 - 0.1 - k * 0.16;
            const a = cam.project([...wallPoint(w, s.s - s.w / 2), z] as V3), bpt = cam.project([...wallPoint(w, s.s + s.w / 2), z] as V3);
            if (a && bpt) (ctx.moveTo(a[0], a[1]), ctx.lineTo(bpt[0], bpt[1]));
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    } else {
      // dark glass picks up the sky at the top and the street's glow below
      const glass = mix(surface([34, 40, 52], w.normal, wd), env.skyHorizon, 0.14 + 0.25 * (1 - env.night));
      const top = cam.project([...wallPoint(w, s.s), z1] as V3), bot = cam.project([...wallPoint(w, s.s), z0] as V3);
      if (top && bot) {
        const g = ctx.createLinearGradient(top[0], top[1], bot[0], bot[1]);
        g.addColorStop(0, rgb(mix(glass, env.skyHorizon, 0.3)));
        g.addColorStop(0.5, rgb(scale(glass, 0.75)));
        g.addColorStop(1, rgb(scale(glass, 0.55)));
        ctx.fillStyle = g;
      } else ctx.fillStyle = rgb(glass);
      fillPoly(ctx, inner);
      // a drawn curtain in some dark windows
      if (sc > 6 && hash01(s.room, s.s | 0, 17) < 0.35) {
        const side = hash01(s.room, 18) < 0.5 ? -1 : 1;
        quad(ctx, wallQuad(w, s.s + side * s.w * 0.5 - (side > 0 ? 0.32 : 0), s.s + side * s.w * 0.5 + (side < 0 ? 0.32 : 0) - (side > 0 ? 0.1 : -0.1), z0 + 0.1, z1 - 0.1, 0.035), rgb(surface([62, 48, 46], w.normal, wd)));
      }
    }
    // glazing bars
    if (sc > 5 && !s.shop) {
      ctx.strokeStyle = frame;
      ctx.lineWidth = Math.max(0.7, sc * 0.05);
      ctx.beginPath();
      const zm = z0 + s.h * 0.58;
      const a = cam.project([...wallPoint(w, s.s - s.w / 2), zm] as V3), c = cam.project([...wallPoint(w, s.s + s.w / 2), zm] as V3);
      const t = cam.project([...wallPoint(w, s.s), z0] as V3), u = cam.project([...wallPoint(w, s.s), z1] as V3);
      if (a && c) (ctx.moveTo(a[0], a[1]), ctx.lineTo(c[0], c[1]));
      if (t && u) (ctx.moveTo(t[0], t[1]), ctx.lineTo(u[0], u[1]));
      ctx.stroke();
    }
    // sill
    if (!s.shop) quad(ctx, wallQuad(w, s.s - s.w / 2 - 0.12, s.s + s.w / 2 + 0.12, z0 - 0.12, z0, 0.12), rgb(surface(scale(ex.base, 1.25), w.normal, wd)));
  }

  function archPts(w: Wall, s: WindowSlot, z0: number, z1: number, inset = 0): V3[] {
    const r = s.w / 2 - inset;
    const zs = z1 - r;
    const pts: V3[] = [];
    const out = 0.03 + inset * 0.1;
    const p = (ds: number, z: number): V3 => {
      const q = wallPoint(w, s.s + ds);
      return [q[0] + w.normal[0] * out, q[1] + w.normal[1] * out, z];
    };
    pts.push(p(-r, z0), p(r, z0));
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8) * Math.PI;
      pts.push(p(Math.cos(a) * r, zs + Math.sin(a) * r));
    }
    return pts;
  }

  function drawDoor(ctx: CanvasRenderingContext2D, ex: Exterior, w: Wall, wd: number): void {
    const s = ex.door!.s;
    const big = ex.b.kind === "hotel" || ex.b.kind === "bank" || ex.b.kind === "police" || ex.b.kind === "exchange";
    const dw = big ? 2.4 : 1.2, dh = big ? 3.2 : 2.5;
    quad(ctx, wallQuad(w, s - dw / 2 - 0.2, s + dw / 2 + 0.2, 0, dh + 0.25, 0.04), rgb(surface(scale(ex.trim, 0.8), w.normal, wd)));
    const lobbyLit = ex.walls.some((ww) => ww.windows.some((x) => x.floor === 0 && litRooms.has(x.room))) || openBuildings.has(ex.b.id);
    const doorCol = lobbyLit && (big || ["bar", "club", "diner", "hotel"].includes(ex.b.kind))
      ? mix(surface([60, 40, 30], w.normal, wd), PALETTE.amber, 0.55 * lightA(wd) * (0.4 + 0.6 * env.night))
      : surface([46, 34, 28], w.normal, wd);
    quad(ctx, wallQuad(w, s - dw / 2, s + dw / 2, 0.05, dh, 0.06), rgb(doorCol));
    // transom light
    quad(ctx, wallQuad(w, s - dw / 2, s + dw / 2, dh + 0.05, dh + 0.22, 0.06), rgb(lobbyLit ? mix(doorCol, PALETTE.amber, 0.6) : surface([30, 34, 42], w.normal, wd)));
    // centre split for double doors
    if (big) quad(ctx, wallQuad(w, s - 0.04, s + 0.04, 0.05, dh, 0.07), rgb(surface([20, 18, 18], w.normal, wd)));
  }

  function drawAwning(ctx: CanvasRenderingContext2D, ex: Exterior, depth: number): void {
    const a = ex.awning!;
    const w = ex.walls[a.wall]!;
    const n = 10;
    const len = a.s1 - a.s0;
    for (let k = 0; k < n; k++) {
      const s0 = a.s0 + (len / n) * k, s1 = s0 + len / n;
      const p0 = wallPoint(w, s0), p1 = wallPoint(w, s1);
      const out = 1.9;
      const pts: V3[] = [
        [p0[0] + w.normal[0] * 0.05, p0[1] + w.normal[1] * 0.05, 3.55],
        [p1[0] + w.normal[0] * 0.05, p1[1] + w.normal[1] * 0.05, 3.55],
        [p1[0] + w.normal[0] * out, p1[1] + w.normal[1] * out, 2.75],
        [p0[0] + w.normal[0] * out, p0[1] + w.normal[1] * out, 2.75],
      ];
      const col = k % 2 === 0 ? a.color : mix(a.color, [190, 180, 160], 0.65);
      quad(ctx, pts, rgb(surface(col, w.normal, depth, 0.5)));
      // valance
      quad(ctx, [pts[3]!, pts[2]!, [pts[2]![0], pts[2]![1], 2.45], [pts[3]![0], pts[3]![1], 2.45]], rgb(surface(scale(col, 0.8), w.normal, depth)));
    }
  }

  function drawNeon(ctx: CanvasRenderingContext2D, ex: Exterior, depth: number): void {
    const n = ex.neon!;
    const w = ex.walls[n.wall]!;
    const lit = neonLit(ex) ? lightA(depth) : 0;
    const p = wallPoint(w, n.s);
    // a sign right beside the camera would fill the screen: leave it out of shot
    if (cam.depthOf([p[0], p[1], GROUND_FLOOR]) < 9) return;
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const t: [number, number] = [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len];
    if (n.blade) {
      // a blade sign standing out from the wall, letters stacked downward
      const letters = n.text.slice(0, 6);
      const top = GROUND_FLOOR + 0.6 + letters.length * 0.95;
      const o: V3 = [p[0] + w.normal[0] * 0.25, p[1] + w.normal[1] * 0.25, top];
      const face = facingSign(o, [w.normal[0], w.normal[1], 0]);
      const O = cam.project(o);
      const U = cam.project([o[0] + w.normal[0] * face, o[1] + w.normal[1] * face, top]);
      const V = cam.project([o[0], o[1], top - 1]);
      if (!O || !U || !V) return;
      // backing board
      const board: V3[] = [
        [p[0] + w.normal[0] * 0.25, p[1] + w.normal[1] * 0.25, top + 0.3],
        [p[0] + w.normal[0] * 1.55, p[1] + w.normal[1] * 1.55, top + 0.3],
        [p[0] + w.normal[0] * 1.55, p[1] + w.normal[1] * 1.55, GROUND_FLOOR + 0.2],
        [p[0] + w.normal[0] * 0.25, p[1] + w.normal[1] * 0.25, GROUND_FLOOR + 0.2],
      ];
      quad(ctx, board, rgb(surface([26, 24, 28], [t[0], t[1]], depth)));
      ctx.save();
      ctx.setTransform(U[0] - O[0], U[1] - O[1], V[0] - O[0], V[1] - O[1], O[0], O[1]);
      // tubes around the board edge, like the curved neon in street.png
      ctx.lineJoin = "round";
      const col = n.color;
      const frameLine = (lw: number, a: number) => {
        ctx.beginPath();
        ctx.moveTo(face > 0 ? 0.35 : -0.35, 0.1);
        ctx.lineTo(face > 0 ? 1.15 : -1.15, 0.1);
        ctx.lineTo(face > 0 ? 1.15 : -1.15, top - GROUND_FLOOR - 0.6);
        ctx.strokeStyle = rgb(col, a);
        ctx.lineWidth = lw;
        ctx.stroke();
      };
      if (lit > 0) {
        ctx.shadowColor = rgb(col, 0.9 * lit);
        ctx.shadowBlur = Math.min(40, Math.hypot(U[0] - O[0], U[1] - O[1]) * 0.6);
      }
      frameLine(0.07, lit > 0 ? 1 : 0.25);
      ctx.shadowBlur = 0;
      for (let k = 0; k < letters.length; k++) {
        drawNeonText(ctx, letters[k]!, face > 0 ? 0.75 : -0.75, 0.35 + k * 0.95, 0.72, col, lit, { align: "center" });
      }
      ctx.restore();
    } else {
      // read left to right from the camera: flip the run direction if needed
      const flip = facingSign([p[0], p[1], GROUND_FLOOR], [t[0], t[1], 0]);
      const tt: [number, number] = [t[0] * flip, t[1] * flip];
      const o: V3 = [p[0] + w.normal[0] * 0.12 - tt[0] * 1.6, p[1] + w.normal[1] * 0.12 - tt[1] * 1.6, GROUND_FLOOR - 0.5];
      const O = cam.project(o);
      const U = cam.project([o[0] + tt[0], o[1] + tt[1], o[2]]);
      const V = cam.project([o[0], o[1], o[2] - 1]);
      if (!O || !U || !V) return;
      ctx.save();
      ctx.setTransform(U[0] - O[0], U[1] - O[1], V[0] - O[0], V[1] - O[1], O[0], O[1]);
      drawNeonText(ctx, n.text, 0, -0.6, 0.6, n.color, lit, {});
      ctx.restore();
    }
    // neon light thrown on the street
    if (lit > 0 && env.night > 0.2) {
      const g = cam.project([p[0] + w.normal[0] * 2.5, p[1] + w.normal[1] * 2.5, 0.2]);
      if (g) {
        const r = 6 * cam.scaleAt(g[2]);
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const grd = ctx.createRadialGradient(g[0], g[1], 0, g[0], g[1], r);
        grd.addColorStop(0, rgb(n.color, 0.16 * lit * env.night));
        grd.addColorStop(1, rgb(n.color, 0));
        ctx.fillStyle = grd;
        ctx.fillRect(g[0] - r, g[1] - r, r * 2, r * 2);
        ctx.restore();
      }
    }
  }

  function facingSign(o: V3, normal: V3): number {
    // draw the blade's text so it reads left-to-right from where the camera is
    const a = cam.project(o), b = cam.project([o[0] + normal[0], o[1] + normal[1], o[2]]);
    return a && b && b[0] < a[0] ? -1 : 1;
  }

  function box(ctx: CanvasRenderingContext2D, x: number, y: number, z0: number, len: number, wid: number, hgt: number, dir: [number, number], color: RGB, depth: number): void {
    const n: [number, number] = [-dir[1], dir[0]];
    const c = (a: number, b: number, z: number): V3 => [x + dir[0] * a + n[0] * b, y + dir[1] * a + n[1] * b, z];
    const hl = len / 2, hw = wid / 2, z1 = z0 + hgt;
    const faces: { pts: V3[]; nrm: [number, number] | null }[] = [
      { pts: [c(hl, -hw, z0), c(hl, hw, z0), c(hl, hw, z1), c(hl, -hw, z1)], nrm: dir },
      { pts: [c(-hl, hw, z0), c(-hl, -hw, z0), c(-hl, -hw, z1), c(-hl, hw, z1)], nrm: [-dir[0], -dir[1]] },
      { pts: [c(-hl, hw, z0), c(hl, hw, z0), c(hl, hw, z1), c(-hl, hw, z1)], nrm: n },
      { pts: [c(hl, -hw, z0), c(-hl, -hw, z0), c(-hl, -hw, z1), c(hl, -hw, z1)], nrm: [-n[0], -n[1]] },
    ];
    for (const f of faces) {
      const mid = f.pts.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4] as V3, [0, 0, 0] as V3);
      if (!cam.faces(mid, [f.nrm![0], f.nrm![1], 0])) continue;
      quad(ctx, f.pts, rgb(surface(color, f.nrm, depth)));
    }
    if (cam.pos[2] > z1) quad(ctx, [c(-hl, -hw, z1), c(hl, -hw, z1), c(hl, hw, z1), c(-hl, hw, z1)], rgb(surface(scale(color, 1.15), null, depth, 1)));
  }

  function cylinder(ctx: CanvasRenderingContext2D, x: number, y: number, z0: number, r: number, hgt: number, color: RGB, depth: number): void {
    // an octagonal prism: flat-shaded faces, as the angular style wants
    const n = 8;
    const ring = (z: number): V3[] => Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return [x + Math.cos(a) * r, y + Math.sin(a) * r, z] as V3;
    });
    const lo = ring(z0), hi = ring(z0 + hgt);
    const faces = Array.from({ length: n }, (_, i) => {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      const nrm: [number, number] = [Math.cos(a), Math.sin(a)];
      const mid: V3 = [x + nrm[0] * r, y + nrm[1] * r, z0 + hgt / 2];
      return { i, nrm, mid, d: cam.depthOf(mid) };
    }).filter((f) => cam.faces(f.mid, [f.nrm[0], f.nrm[1], 0])).sort((a, b) => b.d - a.d);
    for (const f of faces) {
      const k = (f.i + 1) % n;
      quad(ctx, [lo[f.i]!, lo[k]!, hi[k]!, hi[f.i]!], rgb(surface(color, f.nrm, depth)));
    }
    if (cam.pos[2] > z0 + hgt) {
      quad(ctx, hi, rgb(surface(scale(color, 0.5), null, depth)));
    }
  }

  function waterTower(ctx: CanvasRenderingContext2D, x: number, y: number, z0: number, depth: number): void {
    const legH = 3.2, r = 1.6, tankH = 3.0;
    const col = surface([70, 56, 46], [1, 0], depth);
    ctx.strokeStyle = rgb(scale(col, 0.7));
    const k0 = cam.project([x, y, z0]);
    if (!k0) return;
    ctx.lineWidth = Math.max(0.8, cam.scaleAt(k0[2]) * 0.12);
    ctx.beginPath();
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const a = cam.project([x + dx! * r * 0.8, y + dy! * r * 0.8, z0]), b = cam.project([x + dx! * r * 0.7, y + dy! * r * 0.7, z0 + legH]);
      if (a && b) (ctx.moveTo(a[0], a[1]), ctx.lineTo(b[0], b[1]));
    }
    ctx.stroke();
    cylinder(ctx, x, y, z0 + legH, r, tankH, [72, 58, 48], depth);
    const t = cam.project([x, y, z0 + legH + tankH]), apex = cam.project([x, y, z0 + legH + tankH + 1.3]);
    if (t && apex) {
      const rw = r * 1.08 * cam.scaleAt(t[2]);
      ctx.fillStyle = rgb(surface([50, 44, 40], null, depth));
      ctx.beginPath();
      ctx.moveTo(t[0] - rw, t[1]);
      ctx.lineTo(apex[0], apex[1]);
      ctx.lineTo(t[0] + rw, t[1]);
      ctx.closePath();
      ctx.fill();
    }
  }

  // ---- lamps --------------------------------------------------------------------------

  function drawLamp(ctx: CanvasRenderingContext2D, l: { x: number; y: number; ox: number; oy: number }, depth: number): void {
    const base = cam.project([l.x, l.y, 0.15]);
    const top = cam.project([l.x, l.y, 5.4]);
    if (!base || !top) return;
    const k = Math.min(cam.scaleAt(depth), 120);
    const col = rgb(surface([30, 32, 36], null, depth));
    ctx.save();
    ctx.strokeStyle = col;
    ctx.lineCap = "butt";
    ctx.lineWidth = Math.max(1, k * 0.16);
    ctx.beginPath();
    ctx.moveTo(base[0], base[1]);
    ctx.lineTo(top[0], top[1]);
    ctx.stroke();
    // base collar
    ctx.lineWidth = Math.max(1.4, k * 0.3);
    const b2 = cam.project([l.x, l.y, 1.0]);
    if (b2) (ctx.beginPath(), ctx.moveTo(base[0], base[1]), ctx.lineTo(b2[0], b2[1]), ctx.stroke());
    // curved arm over the pavement edge
    const arm: V3[] = [];
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * Math.PI * 0.5;
      arm.push([l.x + l.ox * Math.sin(a) * 1.3, l.y + l.oy * Math.sin(a) * 1.3, 5.4 + Math.cos(a) * 0.0 + Math.sin(a * 2) * 0.35]);
    }
    ctx.lineWidth = Math.max(0.8, k * 0.1);
    ctx.beginPath();
    arm.forEach((p, i) => {
      const q = cam.project(p);
      if (q) i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]);
    });
    ctx.stroke();
    ctx.restore();
    const head = cam.project([l.x + l.ox * 1.3, l.y + l.oy * 1.3, 5.2]);
    if (!head) return;
    // shade
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(head[0] - 0.42 * k, head[1] + 0.12 * k);
    ctx.lineTo(head[0] - 0.16 * k, head[1] - 0.22 * k);
    ctx.lineTo(head[0] + 0.16 * k, head[1] - 0.22 * k);
    ctx.lineTo(head[0] + 0.42 * k, head[1] + 0.12 * k);
    ctx.closePath();
    ctx.fill();
    if (!env.lamps) return;
    const la = lightA(depth);
    ctx.fillStyle = rgb(mix(PALETTE.lampGlow, [255, 250, 230], 0.5), la);
    ctx.beginPath();
    ctx.ellipse(head[0], head[1] + 0.13 * k, 0.3 * k, 0.1 * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const r = 2.6 * k;
    const g = ctx.createRadialGradient(head[0], head[1] + 0.1 * k, 0, head[0], head[1] + 0.1 * k, r);
    g.addColorStop(0, rgb(PALETTE.lampGlow, 0.55 * la * env.night));
    g.addColorStop(0.25, rgb(PALETTE.lampGlow, 0.16 * la * env.night));
    g.addColorStop(1, rgb(PALETTE.lampGlow, 0));
    ctx.fillStyle = g;
    ctx.fillRect(head[0] - r, head[1] - r, r * 2, r * 2);
    // a visible cone of light in rain and fog
    const murk = Math.min(1, env.weather.rain / 60 + env.weather.fog / 50 + 0.25);
    const g0 = cam.project([l.x + l.ox * 1.3, l.y + l.oy * 1.3, 0.2]);
    if (g0 && env.night > 0.3) {
      const spread = 3.4 * cam.scaleAt(g0[2]);
      const cg = ctx.createLinearGradient(head[0], head[1], g0[0], g0[1]);
      cg.addColorStop(0, rgb(PALETTE.lampGlow, 0.2 * murk * la * env.night));
      cg.addColorStop(1, rgb(PALETTE.lampGlow, 0.03 * murk * la * env.night));
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.moveTo(head[0] - 0.3 * k, head[1] + 0.1 * k);
      ctx.lineTo(head[0] + 0.3 * k, head[1] + 0.1 * k);
      ctx.lineTo(g0[0] + spread, g0[1]);
      ctx.lineTo(g0[0] - spread, g0[1]);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- people and vehicles ---------------------------------------------------------

  function personPose(p: Person, st: NonNullable<ReturnType<LiveCity["travelState"]>>): { x: number; y: number } {
    const trip = st.trip;
    const nx = -st.dy, ny = st.dx;
    if (trip.mode === "car") return { x: st.x + nx * 2, y: st.y + ny * 2 };
    if (trip.mode === "tram") return { x: st.x + nx * 1.25, y: st.y + ny * 1.25 };
    // walkers keep to a pavement; at the start and end they step to or from the door
    const side = hash01(p.id, 71) < 0.5 ? 1 : -1;
    const total = trip.cum[trip.cum.length - 1]!;
    const doorBlend = Math.min(1, st.walked / 6, (total - st.walked) / 6);
    const off = 6.4 - 1.2 * Math.max(0, doorBlend);
    return { x: st.x + nx * off * side, y: st.y + ny * off * side };
  }

  function drawFigure(ctx: CanvasRenderingContext2D, p: Person, x: number, y: number, dir: [number, number], walked: number, trip: Trip, depth: number): void {
    const foot = cam.project([x, y, 0.16]);
    if (!foot) return;
    const k = cam.scaleAt(foot[2]);
    if (k < 1.2) return;
    const ahead = cam.project([x + dir[0], y + dir[1], 0.16]);
    const face = ahead && ahead[0] < foot[0] ? -1 : 1;
    const H = p.appearance.heightCm / 100;
    const bw = { slight: 0.88, average: 1, stocky: 1.12, heavy: 1.28 }[p.appearance.build];
    const stride = 0.415 * H * 1.0;
    const phase = (walked / stride) * Math.PI;
    const swing = Math.sin(phase) * 0.42;
    const female = p.sex === "f";
    const coat = COAT_COLORS[p.appearance.coatColor] ?? ([70, 70, 74] as RGB);
    const raining = env.weather.rain > 0;
    const umbrella = trip.umbrella && raining;

    // light on the figure: ambient plus nearby lamps and neon
    let rim = 0;
    let rimCol: RGB = PALETTE.lampGlow;
    if (env.lamps) {
      for (const l of lamps) {
        const d = Math.hypot(l.x - x, l.y - y);
        if (d < 9) rim = Math.max(rim, (1 - d / 9) * env.night);
      }
    }
    const body = surface(coat, null, depth);
    const shade = scale(body, 0.7);
    const skin = surface(female ? [196, 160, 136] : [186, 146, 118], null, depth);
    const dark = surface([24, 24, 28], null, depth);

    ctx.save();
    ctx.translate(foot[0], foot[1]);
    ctx.scale(k * face, k);
    // shadow
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.42 * bw, 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    const hip = H * 0.47, knee = H * 0.27;
    const hem = female ? H * 0.3 : H * 0.33;
    // legs: back leg first
    const leg = (a: number, col: RGB) => {
      ctx.fillStyle = rgb(col);
      const fx = Math.sin(a) * hip;
      const kx = Math.sin(a) * (hip - knee) + Math.max(0, -a) * 0.08;
      ctx.beginPath();
      ctx.moveTo(-0.07, -hip);
      ctx.lineTo(0.07, -hip);
      ctx.lineTo(kx + 0.065, -knee);
      ctx.lineTo(fx + 0.06, -0.06);
      ctx.lineTo(fx - 0.06, -0.06);
      ctx.lineTo(kx - 0.065, -knee);
      ctx.closePath();
      ctx.fill();
      // shoe
      ctx.fillStyle = rgb(dark);
      ctx.beginPath();
      ctx.moveTo(fx - 0.08, 0);
      ctx.lineTo(fx + 0.17, 0);
      ctx.lineTo(fx + 0.14, -0.07);
      ctx.lineTo(fx - 0.07, -0.08);
      ctx.closePath();
      ctx.fill();
    };
    const trousers = female ? skin : scale(dark, 1.4);
    leg(-swing, scale(trousers, 0.8));
    leg(swing, trousers);
    // back arm
    const shoulderY = -H * 0.81;
    const arm = (a: number, col: RGB, raised: boolean) => {
      ctx.fillStyle = rgb(col);
      const hx = raised ? 0.16 : Math.sin(a) * 0.3, hy = raised ? -H * 0.72 : -H * 0.47;
      ctx.beginPath();
      ctx.moveTo(-0.07, shoulderY);
      ctx.lineTo(0.08, shoulderY);
      ctx.lineTo(hx + 0.06, hy);
      ctx.lineTo(hx - 0.06, hy);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgb(skin);
      ctx.fillRect(hx - 0.04, hy - 0.01, 0.08, 0.08);
    };
    arm(swing * 0.8, shade, false);
    // coat: angular trapezoid, flared hem, belted
    const sw = 0.22 * bw, ww = 0.17 * bw, hw = (female ? 0.27 : 0.25) * bw;
    const flap = Math.sin(phase) * 0.03 + env.weather.wind * 0.004;
    ctx.fillStyle = rgb(body);
    ctx.beginPath();
    ctx.moveTo(-sw, shoulderY + 0.02);
    ctx.lineTo(-sw * 0.5, shoulderY - 0.04);
    ctx.lineTo(sw * 0.6, shoulderY - 0.04);
    ctx.lineTo(sw, shoulderY + 0.04);
    ctx.lineTo(ww, -H * 0.56);
    ctx.lineTo(hw + flap, -hem);
    ctx.lineTo(-hw - flap * 1.5, -hem + 0.02);
    ctx.lineTo(-ww, -H * 0.56);
    ctx.closePath();
    ctx.fill();
    // back plane in shadow, lapel and belt
    ctx.fillStyle = rgb(shade);
    ctx.beginPath();
    ctx.moveTo(-sw, shoulderY + 0.02);
    ctx.lineTo(-sw * 0.2, shoulderY);
    ctx.lineTo(-ww * 0.3, -H * 0.56);
    ctx.lineTo(-hw * 0.4 - flap, -hem + 0.01);
    ctx.lineTo(-hw - flap * 1.5, -hem + 0.02);
    ctx.lineTo(-ww, -H * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgb(scale(body, 0.6));
    ctx.fillRect(-ww, -H * 0.575, ww * 2, 0.04);
    ctx.beginPath();
    ctx.moveTo(sw * 0.55, shoulderY - 0.03);
    ctx.lineTo(sw * 0.1, -H * 0.68);
    ctx.lineTo(sw * 0.75, shoulderY + 0.03);
    ctx.closePath();
    ctx.fill();
    // rim light from a nearby lamp on the front edge
    if (rim > 0.05) {
      ctx.strokeStyle = rgb(rimCol, 0.65 * rim);
      ctx.lineWidth = 0.035;
      ctx.beginPath();
      ctx.moveTo(sw, shoulderY + 0.04);
      ctx.lineTo(ww, -H * 0.56);
      ctx.lineTo(hw + flap, -hem);
      ctx.stroke();
    }
    // head
    ctx.fillStyle = rgb(skin);
    ctx.beginPath();
    ctx.moveTo(-0.07, -H * 0.86);
    ctx.lineTo(0.09, -H * 0.86);
    ctx.lineTo(0.115, -H * 0.915);
    ctx.lineTo(0.1, -H * 0.975);
    ctx.lineTo(-0.06, -H * 0.99);
    ctx.lineTo(-0.1, -H * 0.93);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = rgb(scale(skin, 0.7));
    ctx.fillRect(-0.1, -H * 0.97, 0.07, H * 0.1);
    // hat
    const hat = p.appearance.hat;
    if (hat) {
      ctx.fillStyle = rgb(hat === "cap" || hat === "flat cap" ? scale(body, 0.8) : dark);
      if (female && hat !== "cap" && hat !== "flat cap") {
        ctx.beginPath();
        ctx.moveTo(-0.14, -H * 0.955);
        ctx.lineTo(0.16, -H * 0.955);
        ctx.lineTo(0.1, -H * 1.02);
        ctx.lineTo(-0.08, -H * 1.025);
        ctx.closePath();
        ctx.fill();
      } else if (hat === "cap" || hat === "flat cap") {
        ctx.beginPath();
        ctx.moveTo(-0.11, -H * 0.975);
        ctx.lineTo(0.2, -H * 0.97);
        ctx.lineTo(0.1, -H * 1.01);
        ctx.lineTo(-0.1, -H * 1.0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-0.2, -H * 0.975, 0.42, 0.035);
        ctx.beginPath();
        ctx.moveTo(-0.11, -H * 0.975);
        ctx.lineTo(0.12, -H * 0.975);
        ctx.lineTo(0.1, -H * 1.04);
        ctx.lineTo(0.0, -H * 1.035);
        ctx.lineTo(-0.1, -H * 1.04);
        ctx.closePath();
        ctx.fill();
      }
    } else {
      ctx.fillStyle = rgb(surface(p.appearance.hair === "blond" ? [150, 120, 70] : p.appearance.hair === "grey" ? [130, 128, 124] : p.appearance.hair === "red" ? [130, 60, 36] : [40, 30, 26], null, depth));
      ctx.beginPath();
      ctx.moveTo(-0.11, -H * 0.93);
      ctx.lineTo(-0.08, -H * 0.995);
      ctx.lineTo(0.1, -H * 0.995);
      ctx.lineTo(0.11, -H * 0.96);
      ctx.lineTo(-0.02, -H * 0.965);
      ctx.lineTo(-0.06, -H * 0.92);
      ctx.closePath();
      ctx.fill();
    }
    // front arm, holding the umbrella when it rains
    arm(-swing * 0.8, body, umbrella);
    if (umbrella) {
      const top = -H * 1.22;
      ctx.strokeStyle = rgb(dark);
      ctx.lineWidth = 0.025;
      ctx.beginPath();
      ctx.moveTo(0.16, -H * 0.7);
      ctx.lineTo(0.12, top);
      ctx.stroke();
      ctx.fillStyle = rgb(surface([22, 22, 26], null, depth));
      ctx.beginPath();
      ctx.moveTo(-0.5, top + 0.24);
      ctx.quadraticCurveTo(-0.44, top - 0.12, 0.12, top - 0.18);
      ctx.quadraticCurveTo(0.68, top - 0.12, 0.74, top + 0.24);
      for (let i = 0; i < 6; i++) ctx.quadraticCurveTo(0.74 - (i + 0.5) * 0.207, top + 0.15, 0.74 - (i + 1) * 0.207, top + 0.24);
      ctx.closePath();
      ctx.fill();
      if (rim > 0.05) {
        ctx.strokeStyle = rgb(rimCol, 0.5 * rim);
        ctx.lineWidth = 0.03;
        ctx.beginPath();
        ctx.moveTo(-0.44, top + 0.05);
        ctx.quadraticCurveTo(-0.3, top - 0.12, 0.12, top - 0.18);
        ctx.stroke();
      }
    }
    ctx.restore();
    figureHits.push({ p: p.id, x0: foot[0] - 0.5 * k, x1: foot[0] + 0.5 * k, y0: foot[1] - H * 1.25 * k, y1: foot[1], depth });
  }

  function drawCar(ctx: CanvasRenderingContext2D, p: Person, x: number, y: number, dir: [number, number], depth: number): void {
    const palette: RGB[] = [[30, 32, 38], [52, 40, 36], [40, 54, 48], [70, 64, 56], [30, 40, 60], [90, 30, 30]];
    const col = palette[Math.floor(hash01(p.id, 81) * palette.length)]!;
    const d = Math.abs(dir[0]) > Math.abs(dir[1]) ? ([Math.sign(dir[0]), 0] as [number, number]) : ([0, Math.sign(dir[1])] as [number, number]);
    box(ctx, x, y, 0.35, 4.9, 1.9, 0.75, d, col, depth);
    box(ctx, x - d[0] * 0.35, y - d[1] * 0.35, 1.1, 2.5, 1.6, 0.55, d, scale(col, 0.9), depth);
    // windows of the cabin
    const n: [number, number] = [-d[1], d[0]];
    for (const side of [1, -1]) {
      const pts: V3[] = [
        [x - d[0] * 1.45 + n[0] * 0.81 * side, y - d[1] * 1.45 + n[1] * 0.81 * side, 1.15],
        [x + d[0] * 0.75 + n[0] * 0.81 * side, y + d[1] * 0.75 + n[1] * 0.81 * side, 1.15],
        [x + d[0] * 0.65 + n[0] * 0.81 * side, y + d[1] * 0.65 + n[1] * 0.81 * side, 1.58],
        [x - d[0] * 1.35 + n[0] * 0.81 * side, y - d[1] * 1.35 + n[1] * 0.81 * side, 1.58],
      ];
      const mid: V3 = [x + n[0] * side, y + n[1] * side, 1.3];
      if (cam.faces(mid, [n[0] * side, n[1] * side, 0])) quad(ctx, pts, rgb(mix(surface([40, 48, 60], null, depth), env.skyHorizon, 0.2)));
    }
    // wheels
    for (const s of [-1.55, 1.55]) for (const side of [1, -1]) {
      const c = cam.project([x + d[0] * s + n[0] * 0.96 * side, y + d[1] * s + n[1] * 0.96 * side, 0.38]);
      if (c) {
        const k = cam.scaleAt(c[2]);
        ctx.fillStyle = "rgb(12,12,14)";
        ctx.beginPath();
        ctx.ellipse(c[0], c[1], 0.36 * k, 0.38 * k, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // headlights and their beams; tail lights
    const night = env.night > 0.25 || env.weather.rain > 40 || env.weather.fog > 30;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const side of [0.62, -0.62]) {
      const h = cam.project([x + d[0] * 2.46 + n[0] * side, y + d[1] * 2.46 + n[1] * side, 0.8]);
      if (h && night) {
        const k = cam.scaleAt(h[2]);
        const g = ctx.createRadialGradient(h[0], h[1], 0, h[0], h[1], 1.6 * k);
        g.addColorStop(0, "rgba(255,240,200,0.9)");
        g.addColorStop(0.2, "rgba(255,220,150,0.3)");
        g.addColorStop(1, "rgba(255,220,150,0)");
        ctx.fillStyle = g;
        ctx.fillRect(h[0] - 1.6 * k, h[1] - 1.6 * k, 3.2 * k, 3.2 * k);
        const far = cam.project([x + d[0] * 16 + n[0] * side * 2.2, y + d[1] * 16 + n[1] * side * 2.2, 0.2]);
        const far2 = cam.project([x + d[0] * 16 + n[0] * side * -0.4, y + d[1] * 16 + n[1] * side * -0.4, 0.2]);
        if (far && far2) {
          const bg = ctx.createLinearGradient(h[0], h[1], far[0], far[1]);
          bg.addColorStop(0, "rgba(255,226,170,0.16)");
          bg.addColorStop(1, "rgba(255,226,170,0)");
          ctx.fillStyle = bg;
          ctx.beginPath();
          ctx.moveTo(h[0], h[1]);
          ctx.lineTo(far[0], far[1]);
          ctx.lineTo(far2[0], far2[1]);
          ctx.closePath();
          ctx.fill();
        }
      }
      const t = cam.project([x - d[0] * 2.46 + n[0] * side, y - d[1] * 2.46 + n[1] * side, 0.8]);
      if (t && night) {
        const k = cam.scaleAt(t[2]);
        ctx.fillStyle = "rgba(255,40,30,0.85)";
        ctx.fillRect(t[0] - 0.08 * k, t[1] - 0.06 * k, 0.16 * k, 0.12 * k);
      }
    }
    ctx.restore();
    const c = cam.project([x, y, 0]);
    if (c) {
      const k = cam.scaleAt(c[2]);
      figureHits.push({ p: p.id, x0: c[0] - 2.4 * k, x1: c[0] + 2.4 * k, y0: c[1] - 1.8 * k, y1: c[1] + 0.3 * k, depth });
    }
  }

  function drawTram(ctx: CanvasRenderingContext2D, x: number, y: number, dir: [number, number], depth: number, riders: number[]): void {
    const d = Math.abs(dir[0]) > Math.abs(dir[1]) ? ([Math.sign(dir[0]), 0] as [number, number]) : ([0, Math.sign(dir[1])] as [number, number]);
    box(ctx, x, y, 0.4, 12, 2.5, 1.2, d, [46, 70, 58], depth);
    box(ctx, x, y, 1.6, 12, 2.5, 1.3, d, [176, 164, 132], depth);
    box(ctx, x, y, 2.9, 11, 2.2, 0.35, d, [60, 58, 54], depth);
    // lit windows along both sides
    const n: [number, number] = [-d[1], d[0]];
    for (const side of [1, -1]) {
      const mid: V3 = [x + n[0] * side * 1.3, y + n[1] * side * 1.3, 2];
      if (!cam.faces(mid, [n[0] * side, n[1] * side, 0])) continue;
      for (let k = 0; k < 6; k++) {
        const s = -5 + k * 1.95;
        const pts: V3[] = [
          [x + d[0] * s + n[0] * 1.27 * side, y + d[1] * s + n[1] * 1.27 * side, 1.75],
          [x + d[0] * (s + 1.5) + n[0] * 1.27 * side, y + d[1] * (s + 1.5) + n[1] * 1.27 * side, 1.75],
          [x + d[0] * (s + 1.5) + n[0] * 1.27 * side, y + d[1] * (s + 1.5) + n[1] * 1.27 * side, 2.7],
          [x + d[0] * s + n[0] * 1.27 * side, y + d[1] * s + n[1] * 1.27 * side, 2.7],
        ];
        quad(ctx, pts, rgb(mix(surface([60, 60, 60], null, depth), PALETTE.amber, 0.75 * lightA(depth))));
      }
    }
    // trolley pole
    const a = cam.project([x - d[0] * 2, y - d[1] * 2, 3.25]), b = cam.project([x + d[0] * 1.5, y + d[1] * 1.5, 5.6]);
    if (a && b) {
      ctx.strokeStyle = "rgb(20,20,22)";
      ctx.lineWidth = Math.max(1, cam.scaleAt(depth) * 0.06);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    }
    const c = cam.project([x, y, 0]);
    if (c) {
      const k = cam.scaleAt(c[2]);
      for (const r of riders) figureHits.push({ p: r, x0: c[0] - 5 * k, x1: c[0] + 5 * k, y0: c[1] - 3.4 * k, y1: c[1], depth });
    }
  }

  // ---- weather overlays --------------------------------------------------------------

  function drawRain(ctx: CanvasRenderingContext2D): void {
    const rain = env.weather.rain;
    if (rain <= 0) return;
    const n = Math.round(600 + rain * 30);
    const slant = 0.12 + env.weather.wind * 0.025;
    const speed = H * 1.6;
    ctx.save();
    ctx.lineCap = "round";
    for (let layer = 0; layer < 2; layer++) {
      const a = layer === 0 ? 0.2 + 0.12 * (1 - env.night) : 0.32;
      ctx.strokeStyle = rgb(mix([170, 184, 200], env.skyHorizon, 0.3), a);
      ctx.lineWidth = layer === 0 ? 1 : 1.6;
      ctx.beginPath();
      const count = layer === 0 ? n : n / 4;
      for (let i = 0; i < count; i++) {
        const len = (layer === 0 ? 30 : 60) * (0.6 + hash01(i, layer, 2) * 0.8) * (H / 900);
        const v = speed * (layer === 0 ? 0.8 : 1.4) * (0.8 + hash01(i, layer, 3) * 0.4);
        const y = (hash01(i, layer, 4) * (H + 80) + time * v) % (H + 80) - 40;
        const x = (hash01(i, layer, 5) * (W + 200) - 100 - y * slant * 0.3 + time * v * slant * 0.05) % (W + 200);
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * slant, y + len);
      }
      ctx.stroke();
    }
    // ripples on the ground near the camera
    ctx.strokeStyle = rgb([170, 184, 200], 0.28);
    ctx.lineWidth = 1;
    const nr = Math.round(rain * 1.1);
    for (let i = 0; i < nr; i++) {
      const period = 0.7 + hash01(i, 91) * 0.5;
      const tt = time / period + hash01(i, 92);
      const cyc = Math.floor(tt), f = tt - cyc;
      const u = 4 + hash01(i, cyc, 93) * 60, v = (hash01(i, cyc, 94) - 0.5) * 22;
      const n2: [number, number] = [-heading[1], heading[0]];
      const gx = anchor[0] + heading[0] * u + n2[0] * v, gy = anchor[1] + heading[1] * u + n2[1] * v;
      const c = cam.project([gx, gy, 0.2]);
      if (!c) continue;
      const k = cam.scaleAt(c[2]);
      const r = (0.1 + f * 0.45) * k;
      ctx.globalAlpha = 1 - f;
      ctx.beginPath();
      ctx.ellipse(c[0], c[1], r, r * 0.33, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSteam(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const g of grates) {
      const c = cam.project([g.x, g.y, 0.18]);
      if (!c || c[2] > 140 || c[2] < 14) continue;
      const k = cam.scaleAt(c[2]);
      // the grate
      ctx.fillStyle = "rgba(10,10,12,0.8)";
      ctx.fillRect(c[0] - 0.6 * k, c[1] - 0.12 * k, 1.2 * k, 0.24 * k);
      ctx.strokeStyle = "rgba(60,60,64,0.7)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = -4; i <= 4; i++) (ctx.moveTo(c[0] + i * 0.13 * k, c[1] - 0.12 * k), ctx.lineTo(c[0] + i * 0.13 * k, c[1] + 0.12 * k));
      ctx.stroke();
      for (let i = 0; i < 9; i++) {
        const life = (time * 0.35 + i / 9 + hash01(g.seed, i)) % 1;
        const rise = life * 3.2;
        const drift = life * env.weather.wind * 0.35;
        const q = cam.project([g.x + heading[0] * drift, g.y + heading[1] * drift, 0.3 + rise]);
        if (!q) continue;
        const r = Math.min(90, (0.25 + life * 0.8) * cam.scaleAt(q[2]));
        const a = 0.13 * (1 - life) * (0.6 + env.wet * 0.6);
        const grd = ctx.createRadialGradient(q[0], q[1], 0, q[0], q[1], r);
        grd.addColorStop(0, rgb(mix([190, 186, 180], PALETTE.lampGlow, env.night * 0.25), a));
        grd.addColorStop(1, "rgba(190,186,180,0)");
        ctx.fillStyle = grd;
        ctx.fillRect(q[0] - r, q[1] - r, r * 2, r * 2);
      }
    }
    ctx.restore();
  }

  // ---- interface -----------------------------------------------------------------------

  function nameOf(p: number): string {
    const q = live.world.pop.people[p]!;
    return `${q.first} ${q.last}`;
  }
  function jobOf(p: number): string {
    const q = live.world.pop.people[p]!;
    if (q.job) return q.job.title;
    return q.age < 16 ? "child" : q.livelihood === "pension" ? "retired" : q.livelihood === "dependent" ? "at home" : q.livelihood === "racket" ? "no visible work" : q.livelihood;
  }
  function hhmm(t: number): string {
    const m = Math.floor((t % 288) * TICK_MINUTES);
    const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, "0");
    return `${((h + 11) % 12) + 1}:${mm} ${h < 12 ? "AM" : "PM"}`;
  }

  function drawHud(ctx: CanvasRenderingContext2D, people: number, cars: number): void {
    const u = Math.max(1, Math.min(W / 1400, H / 790));
    const s = streets[streetIdx]!;
    // where we are
    const nb = neighbourhoodAt(anchor[0], anchor[1]);
    const label = follow !== null ? `FOLLOWING ${nameOf(follow).toUpperCase()}` : s.name.toUpperCase();
    ctx.font = `${Math.round(22 * u)}px ${FONT.label}`;
    ctx.fillStyle = rgb(PALETTE.cream);
    ctx.textBaseline = "middle";
    const tw = drawSpacedMeasure(ctx, label, 22 * u * 0.22);
    drawPanel(ctx, 20 * u, 18 * u, tw + 48 * u, 66 * u, 12 * u);
    ctx.fillStyle = rgb(PALETTE.cream);
    drawSpaced(ctx, label, 44 * u, 42 * u, 22 * u * 0.22);
    ctx.font = `italic ${Math.round(14 * u)}px ${FONT.serif}`;
    ctx.fillStyle = rgb(PALETTE.cream, 0.7);
    ctx.fillText(`${nb} · ${city.name}`, 44 * u, 66 * u);

    // the clock, top right
    const w = env.weather;
    const day = dayOf(live.tick);
    const d = dateOf(day);
    const wk = formatDate(live.tick).split(" ")[0]!.toUpperCase();
    const wx = w.kind === "rain" ? (w.rain > 60 ? "HEAVY RAIN" : "RAIN") : w.kind === "fog" ? "FOG" : w.kind === "cloudy" ? "OVERCAST" : env.night > 0.5 ? "CLEAR NIGHT" : "CLEAR";
    const clock = `${wk} ${hhmm(live.time)} — ${wx}`;
    ctx.font = `${Math.round(18 * u)}px ${FONT.label}`;
    ctx.fillStyle = rgb(PALETTE.cream);
    const cw = drawSpacedMeasure(ctx, clock, 18 * u * 0.18);
    drawSpaced(ctx, clock, W - 30 * u - cw, 34 * u, 18 * u * 0.18);
    ctx.fillRect(W - 30 * u - cw, 50 * u, cw, 1.2 * u);
    ctx.font = `italic ${Math.round(13 * u)}px ${FONT.serif}`;
    ctx.fillStyle = rgb(PALETTE.cream, 0.65);
    ctx.textAlign = "right";
    ctx.fillText(`${d.day} March ${d.year} · street lamps ${env.lamps ? "lit" : "off"} · ${people} on foot${cars ? `, ${cars} in cars` : ""} here`, W - 30 * u, 68 * u);
    ctx.textAlign = "left";

    // selected or followed person: a cyan tag like bar.png
    const focus = follow ?? selected;
    if (focus !== null) {
      const hit = figureHits.find((h) => h.p === focus);
      if (hit) {
        const cx = (hit.x0 + hit.x1) / 2;
        const tag = nameOf(focus);
        const sub = ` - ${jobOf(focus)}`;
        ctx.font = `${Math.round(16 * u)}px ${FONT.serif}`;
        const t1 = ctx.measureText(tag).width;
        ctx.font = `italic ${Math.round(14 * u)}px ${FONT.serif}`;
        const t2 = ctx.measureText(sub).width;
        const bw = t1 + t2 + 26 * u, bh = 30 * u;
        const bx = Math.min(W - bw - 10, Math.max(10, cx - bw / 2)), by = Math.max(90 * u, hit.y0 - 60 * u);
        ctx.save();
        ctx.shadowColor = rgb(PALETTE.cyan, 0.9);
        ctx.shadowBlur = 12;
        cutCornerPath(ctx, bx, by, bw, bh, 6 * u);
        ctx.fillStyle = "rgba(10,22,28,0.88)";
        ctx.fill();
        ctx.strokeStyle = rgb(PALETTE.cyan);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = rgb(PALETTE.cream);
        ctx.font = `${Math.round(16 * u)}px ${FONT.serif}`;
        ctx.fillText(tag, bx + 13 * u, by + bh / 2 + 1);
        ctx.font = `italic ${Math.round(14 * u)}px ${FONT.serif}`;
        ctx.fillStyle = rgb(PALETTE.cream, 0.8);
        ctx.fillText(sub, bx + 13 * u + t1, by + bh / 2 + 1);
        ctx.strokeStyle = rgb(PALETTE.cyan, 0.9);
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx, by + bh);
        ctx.lineTo(cx, hit.y0 - 4);
        ctx.stroke();
        // outline glow around the figure
        ctx.save();
        ctx.strokeStyle = rgb(PALETTE.cyan, 0.85);
        ctx.shadowColor = rgb(PALETTE.cyan);
        ctx.shadowBlur = 10;
        ctx.lineWidth = 1.5;
        cutCornerPath(ctx, hit.x0 - 3, hit.y0 - 3, hit.x1 - hit.x0 + 6, hit.y1 - hit.y0 + 6, 5 * u);
        ctx.stroke();
        ctx.restore();
      }
      drawPersonCard(ctx, focus, u);
    } else if (selectedBuilding !== null) drawBuildingCard(ctx, selectedBuilding, u);

    // controls line along the bottom
    const sp = SPEEDS[speedIdx]!.label;
    const hint = follow !== null
      ? `N next person   ·   ESC stop following   ·   SPEED ${sp} [ - / + ]   ·   M map`
      : `← → walk   ·   ↑ ↓ change street   ·   TAB turn round   ·   N follow someone (${[...live.trips.values()].filter((t) => t.mode === "walk").length} out on foot)   ·   click a person or building (twice to go in)   ·   E enter   ·   SPEED ${sp} [ - / + ]   ·   SPACE ${live.paused ? "resume" : "pause"}   ·   M map`;
    ctx.font = `${Math.round(13 * u)}px ${FONT.label}`;
    const hw = drawSpacedMeasure(ctx, hint.toUpperCase(), 13 * u * 0.12);
    drawPanel(ctx, (W - hw) / 2 - 22 * u, H - 50 * u, hw + 44 * u, 32 * u, 8 * u);
    ctx.fillStyle = rgb(PALETTE.cream, 0.85);
    drawSpaced(ctx, hint.toUpperCase(), (W - hw) / 2, H - 34 * u, 13 * u * 0.12);
  }

  function drawSpacedMeasure(ctx: CanvasRenderingContext2D, text: string, spacing: number): number {
    let w = 0;
    for (const ch of text) w += ctx.measureText(ch).width + spacing;
    return w - spacing;
  }

  function neighbourhoodAt(x: number, y: number): string {
    const bl = city.blocks.find((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
    if (!bl) return "outskirts";
    return city.neighborhoods[bl.neighborhood]?.name ?? bl.district;
  }

  function cardLines(ctx: CanvasRenderingContext2D, title: string, lines: string[], u: number): void {
    const w = 360 * u, lh = 20 * u;
    const h = 48 * u + lines.length * lh;
    const x = W - w - 20 * u, y = H - 70 * u - h;
    drawPanel(ctx, x, y, w, h, 12 * u);
    ctx.fillStyle = rgb(PALETTE.cyan);
    ctx.font = `${Math.round(17 * u)}px ${FONT.label}`;
    drawSpaced(ctx, title.toUpperCase(), x + 18 * u, y + 24 * u, 17 * u * 0.15);
    ctx.font = `${Math.round(14 * u)}px ${FONT.serif}`;
    ctx.fillStyle = rgb(PALETTE.cream, 0.88);
    lines.forEach((l, i) => {
      let s = l;
      while (ctx.measureText(s).width > w - 36 * u && s.length > 4) s = s.slice(0, -2);
      ctx.fillText(s === l ? s : s + "…", x + 18 * u, y + 50 * u + i * lh);
    });
  }

  function drawPersonCard(ctx: CanvasRenderingContext2D, id: number, u: number): void {
    const p = live.world.pop.people[id]!;
    const a = p.appearance;
    const st = live.travelState(id);
    const lines: string[] = [];
    lines.push(`${p.age}, ${(a.heightCm / 2.54 / 12) | 0}'${Math.round((a.heightCm / 2.54) % 12)}", ${a.build}, ${a.hair} hair`);
    lines.push(`${a.coatColor} ${a.coat}${a.hat ? `, ${a.hat}` : ""}${a.glasses ? ", glasses" : ""}${a.moustache ? ", moustache" : ""}`);
    lines.push(p.job ? `${p.job.title}, ${live.world.pop.businesses[p.job.business]!.name}` : jobOf(id));
    lines.push(`Lives at ${city.buildings[p.homeBuilding]!.address}`);
    if (st) {
      const to = city.buildings[st.trip.toB]!;
      lines.push(`Now: ${st.trip.purpose} — ${st.trip.mode === "walk" ? "on foot" : `by ${st.trip.mode}`}${st.trip.umbrella && env.weather.rain > 0 ? ", umbrella up" : ""}`);
      lines.push(`To ${to.name ?? to.address}, due ${hhmm(st.trip.t1)}`);
    } else {
      const room = live.world.life.roomOf(id);
      lines.push(`Now: ${live.world.life.activityOf(id)}${room >= 0 ? ` — ${city.rooms[room]!.type}, ${city.buildings[city.rooms[room]!.building]!.address}` : ""}`);
    }
    if (p.role !== "citizen") lines.push(p.role === "lord" ? "Runs rackets in this city" : "Works for one of the city's bosses");
    cardLines(ctx, `${p.first} ${p.last}`, lines, u);
  }

  function drawBuildingCard(ctx: CanvasRenderingContext2D, id: number, u: number): void {
    const b = city.buildings[id]!;
    const inside = live.world.pop.people.filter((p) => !live.trips.has(p.id) && live.world.life.roomOf(p.id) >= 0 && city.rooms[live.world.life.roomOf(p.id)]!.building === id);
    const biz = live.world.pop.businesses.filter((x) => x.building === id);
    const lines = [
      `${b.address} · ${b.kind} · ${b.floors} floor${b.floors > 1 ? "s" : ""}`,
      ...biz.slice(0, 2).map((x) => `${x.name}: ${openBuildings.has(id) ? "open" : "closed"}`),
      `${inside.length} inside${inside.length ? ":" : ""}`,
      ...inside.slice(0, 6).map((p) => `  ${p.first} ${p.last} — ${live.world.life.activityOf(p.id)}, ${city.rooms[live.world.life.roomOf(p.id)]!.type}`),
    ];
    if (inside.length > 6) lines.push(`  and ${inside.length - 6} more`);
    cardLines(ctx, b.name ?? b.address, lines, u);
  }

  // ---- frame ------------------------------------------------------------------------------

  return {
    frame(ctx, w, h, dt) {
      if (shell.live !== live) setup();
      W = w;
      H = h;
      time += dt;
      live.speed = SPEEDS[speedIdx]!.ticksPerSec;
      if (follow !== null && !live.trips.has(follow)) follow = null;
      refreshLights();
      env = environment();
      placeCamera();
      figureHits = [];
      buildingHits = [];

      drawSky(ctx);
      drawGround(ctx);
      const lights = gatherLights();
      drawLightPools(ctx, lights);

      const items: Drawable[] = [];
      for (const ex of exteriors) {
        if (ex === windowOf && follow === null) continue;
        const c: V3 = [(ex.b.x0 + ex.b.x1) / 2, (ex.b.y0 + ex.b.y1) / 2, ex.height / 2];
        const depth = cam.depthOf(c);
        const r = Math.hypot(ex.b.x1 - ex.b.x0, ex.b.y1 - ex.b.y0) / 2;
        if (depth + r < 0.5 || depth - r > env.fogDist * 3.2) continue;
        items.push({ depth, draw: () => drawBuilding(ctx, ex, Math.max(1, depth)) });
      }
      for (const l of lamps) {
        const depth = cam.depthOf([l.x, l.y, 2]);
        if (depth < 7 || depth > env.fogDist * 2.4) continue;
        items.push({ depth, draw: () => drawLamp(ctx, l, depth) });
      }
      let walking = 0, driving = 0;
      const trams = new Map<string, { x: number; y: number; dir: [number, number]; riders: number[] }>();
      for (const person of live.world.pop.people) {
        const st = live.travelState(person.id);
        if (!st) continue;
        const pos = personPose(person, st);
        const depth = cam.depthOf([pos.x, pos.y, 1]);
        if (depth < 1 || depth > env.fogDist * 2.2) continue;
        const scr = cam.project([pos.x, pos.y, 0]);
        if (!scr || scr[0] < -200 || scr[0] > W + 200) continue;
        if (st.trip.mode === "walk") {
          walking++;
          items.push({ depth, draw: () => drawFigure(ctx, person, pos.x, pos.y, [st.dx, st.dy], st.walked, st.trip, depth) });
        } else if (st.trip.mode === "car") {
          driving++;
          items.push({ depth, draw: () => drawCar(ctx, person, pos.x, pos.y, [st.dx, st.dy], depth) });
        } else {
          const key = `${Math.round(pos.x / 14)}:${Math.round(pos.y / 14)}`;
          const t = trams.get(key);
          if (t) t.riders.push(person.id);
          else trams.set(key, { x: pos.x, y: pos.y, dir: [st.dx, st.dy], riders: [person.id] });
        }
      }
      for (const t of trams.values()) {
        const depth = cam.depthOf([t.x, t.y, 1]);
        items.push({ depth, draw: () => drawTram(ctx, t.x, t.y, t.dir, depth, t.riders) });
      }
      items.sort((a, b) => b.depth - a.depth);
      for (const it of items) it.draw();

      drawSteam(ctx);
      // fog veil, thicker toward the horizon
      if (env.weather.fog > 0 || env.weather.rain > 0) {
        const a = Math.min(0.45, env.weather.fog / 170 + env.weather.rain / 3200);
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, rgb(env.haze, a));
        g.addColorStop(0.55, rgb(env.haze, a * 0.6));
        g.addColorStop(1, rgb(env.haze, a * 0.15));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
      drawRain(ctx);
      filmTreatment(ctx, W, H, Math.floor(time * 24), 1);
      const shadeTop = ctx.createLinearGradient(0, 0, 0, H * 0.14);
      shadeTop.addColorStop(0, "rgba(6,8,14,0.7)");
      shadeTop.addColorStop(1, "rgba(6,8,14,0)");
      ctx.fillStyle = shadeTop;
      ctx.fillRect(0, 0, W, H * 0.14);
      drawHud(ctx, walking, driving);
    },

    pointer(p: PointerInfo) {
      if (p.type === "move") hover = { x: p.x, y: p.y };
      if (p.type !== "click") return;
      const hit = figureHits.filter((h) => p.x >= h.x0 && p.x <= h.x1 && p.y >= h.y0 && p.y <= h.y1).sort((a, b) => a.depth - b.depth)[0];
      if (hit) {
        if (selected === hit.p) follow = hit.p;
        selected = hit.p;
        selectedBuilding = null;
        return;
      }
      selected = null;
      const bh = buildingHits.filter((b) => pointIn(p.x, p.y, b.poly)).sort((a, b) => a.depth - b.depth)[0];
      // a second click on the same building goes inside
      if (bh && selectedBuilding === bh.id) return shell.go("building", { b: bh.id });
      selectedBuilding = bh ? bh.id : null;
    },

    key(e: KeyboardEvent) {
      const s = streets[streetIdx]!;
      switch (e.key) {
        case "ArrowRight": case "d": along += 12 * dirSign; follow = null; break;
        case "ArrowLeft": case "a": along -= 12 * dirSign; follow = null; break;
        case "ArrowUp": case "ArrowDown": {
          // move to the next parallel or crossing street nearest the current spot
          const step = e.key === "ArrowUp" ? 1 : -1;
          streetIdx = (streetIdx + step + streets.length) % streets.length;
          const ns = streets[streetIdx]!;
          const b = bestOn(ns);
          if (b) viewBuilding(b, false);
          else along = (ns.min + ns.max) / 2;
          follow = null;
          break;
        }
        case "Tab": e.preventDefault(); dirSign = -dirSign; lookSide = -lookSide; along += 70 * -dirSign; break;
        case "Escape": follow = null; selected = null; selectedBuilding = null; break;
        case "f": if (selected !== null) follow = selected; break;
        case "n": {
          // follow the next resident who is out on foot, nearest first
          const out = [...live.trips.values()].filter((t) => t.mode === "walk" && t.t1 - live.time > 0.2);
          if (!out.length) break;
          const dist = (t: Trip) => {
            const st = live.travelState(t.person)!;
            return Math.hypot(st.x - anchor[0], st.y - anchor[1]);
          };
          out.sort((a, b) => dist(a) - dist(b) || a.person - b.person);
          const i = follow === null ? 0 : (out.findIndex((t) => t.person === follow) + 1) % out.length;
          follow = selected = out[i]!.person;
          selectedBuilding = null;
          const st = live.travelState(follow)!;
          anchor = [st.x - st.dx * 26, st.y - st.dy * 26];
          heading = Math.abs(st.dx) > Math.abs(st.dy) ? [Math.sign(st.dx), 0] : [0, Math.sign(st.dy)];
          break;
        }
        case "-": speedIdx = Math.max(0, speedIdx - 1); break;
        case "+": case "=": speedIdx = Math.min(SPEEDS.length - 1, speedIdx + 1); break;
        case " ": e.preventDefault(); live.paused = !live.paused; break;
        case "m": shell.go("map"); break;
        case "e": {
          // go into the selected building, or the one the camera is looking at
          let id = selectedBuilding;
          if (id === null) {
            const n: [number, number] = [-heading[1] * lookSide, heading[0] * lookSide];
            const tx = anchor[0] + heading[0] * 30 + n[0] * 12, ty = anchor[1] + heading[1] * 30 + n[1] * 12;
            let bd = 1e9;
            for (const b of city.buildings) {
              const d = Math.hypot((b.x0 + b.x1) / 2 - tx, (b.y0 + b.y1) / 2 - ty);
              if (d < bd) (bd = d, (id = b.id));
            }
          }
          if (id !== null) shell.go("building", { b: id });
          break;
        }
        case "t": shell.go("title"); break;
      }
      void hover;
    },
  };
}

function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], hi: [number, number][] = [];
  for (const q of p) {
    while (lo.length >= 2 && cr(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop();
    lo.push(q);
  }
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (hi.length >= 2 && cr(hi[hi.length - 2]!, hi[hi.length - 1]!, q) <= 0) hi.pop();
    hi.push(q);
  }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

function pointIn(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Ease a unit direction toward another; when they point opposite ways, swing round through the side. */
function turnToward(h: [number, number], to: [number, number], k: number): [number, number] {
  let goal = to;
  if (h[0] * to[0] + h[1] * to[1] < -0.95) goal = [-h[1], h[0]];
  const x = h[0] + (goal[0] - h[0]) * k, y = h[1] + (goal[1] - h[1]) * k;
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}
