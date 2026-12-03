import { NameBook } from "./names";
import { Rng } from "./rng";

// ---------------------------------------------------------------------------
// Types

export const DISTRICTS = ["downtown", "waterfront", "residential", "industrial", "entertainment"] as const;
export type District = (typeof DISTRICTS)[number];

export type BuildingKind =
  | "house" | "apartment" | "shop" | "pawnshop" | "office" | "hotel" | "bar" | "club" | "diner"
  | "factory" | "warehouse" | "police" | "exchange" | "station" | "bank" | "newspaper";

export type RoomType =
  | "hall" | "kitchen" | "parlor" | "bedroom" | "bathroom" | "landing" | "living"
  | "lobby" | "stairs" | "shopfloor" | "backroom" | "storeroom" | "reception" | "office"
  | "frontdesk" | "guestroom" | "barroom" | "cellar" | "diningroom" | "dancefloor"
  | "workfloor" | "loading" | "lockers" | "storage" | "squadroom" | "interview" | "cells"
  | "records" | "switchboard" | "equipment" | "concourse" | "ticketoffice" | "platform"
  | "baggage" | "waiting" | "bankhall" | "vault" | "newsroom" | "pressroom" | "archive";

export interface StreetNode { id: number; x: number; y: number }
export interface Street { id: number; name: string; kind: "street" | "avenue" | "bridge" }
export interface Edge { id: number; a: number; b: number; street: number; length: number; bridge: boolean }

export interface Block {
  id: number;
  col: number;
  row: number;
  x0: number; y0: number; x1: number; y1: number;
  district: District;
  use: "built" | "park" | "railyard" | "river" | "vacant";
  /** Which half of the block is above water: a block the river clips builds on its dry half. */
  dry: "all" | "north" | "south";
  /** Which bank of the river the block is on. */
  bank: "north" | "south";
  neighborhood: number;
}

export interface Neighborhood { id: number; name: string; district: District; blocks: number[] }

export interface Unit {
  id: number;
  building: number;
  kind: "dwelling" | "business" | "common";
  rooms: number[];
  /** Beds, for dwellings. */
  capacity: number;
  /** Jobs, for businesses. */
  jobSlots: number;
  label: string;
}

export interface Room {
  id: number;
  building: number;
  unit: number;
  floor: number;
  type: RoomType;
  windows: number;
  doors: number[];
}

/** A door joins two rooms, or a room and the street (from = -1). */
export interface Door { id: number; from: number; to: number; lockable: boolean; exterior: boolean }

export interface Building {
  id: number;
  kind: BuildingKind;
  district: District;
  block: number;
  frontEdge: number;
  /** Position of the front door along the front edge, 0 at edge.a, 1 at edge.b. */
  frontT: number;
  x0: number; y0: number; x1: number; y1: number;
  floors: number;
  number: number;
  street: number;
  address: string;
  name: string | undefined;
  units: number[];
  rooms: number[];
}

export interface TramLine { id: number; name: string; nodes: number[]; stops: number[] }

export interface City {
  seed: number;
  name: string;
  width: number;
  height: number;
  nodes: StreetNode[];
  streets: Street[];
  edges: Edge[];
  blocks: Block[];
  neighborhoods: Neighborhood[];
  buildings: Building[];
  units: Unit[];
  rooms: Room[];
  doors: Door[];
  river: { points: [number, number][]; halfWidth: number };
  rail: [number, number][];
  tramLines: TramLine[];
}

// ---------------------------------------------------------------------------
// Layout constants (metres)

export const GRID_COLS = 8; // street nodes across
export const GRID_ROWS = 6; // street nodes down
export const BLOCK_DX = 150;
export const BLOCK_DY = 120;
export const STREET_WIDTH = 14;
const RIVER_HALF = 34;
const TARGET_DWELLINGS = 230;
const TARGET_JOBS = 420;

const KIND_DISTRICT_WEIGHTS: Record<District, Partial<Record<BuildingKind, number>>> = {
  downtown: { office: 30, hotel: 3, shop: 26, apartment: 28, diner: 6, bar: 4 },
  entertainment: { bar: 28, club: 12, diner: 12, shop: 12, hotel: 4, apartment: 32 },
  residential: { house: 58, apartment: 28, shop: 9, bar: 2, diner: 3 },
  industrial: { factory: 30, warehouse: 20, apartment: 22, house: 18, bar: 5, diner: 5 },
  waterfront: { warehouse: 18, apartment: 36, house: 12, bar: 14, shop: 10, diner: 6, factory: 4 },
};

const WIDTH_RANGE: Record<BuildingKind, [number, number]> = {
  house: [18, 26], apartment: [30, 44], shop: [18, 26], pawnshop: [16, 22], office: [34, 50],
  hotel: [36, 50], bar: [20, 28], club: [28, 38], diner: [18, 26], factory: [64, 136],
  warehouse: [44, 70], police: [30, 40], exchange: [24, 32], station: [40, 60], bank: [20, 28],
  newspaper: [22, 30],
};

// ---------------------------------------------------------------------------

/** Vertical position of the river centre at x. */
function riverFn(rng: Rng, height: number): (x: number) => number {
  const base = height * rng.range(0.42, 0.6);
  const a1 = rng.range(20, 50);
  const l1 = rng.range(700, 1400);
  const p1 = rng.range(0, Math.PI * 2);
  const a2 = rng.range(8, 25);
  const l2 = rng.range(250, 450);
  const p2 = rng.range(0, Math.PI * 2);
  return (x) => base + a1 * Math.sin((2 * Math.PI * x) / l1 + p1) + a2 * Math.sin((2 * Math.PI * x) / l2 + p2);
}

export function generateCity(seed: number): City {
  const root = new Rng(seed).fork("city");
  const rng = root.fork("layout");
  const names = new NameBook(root.fork("names"));
  const width = (GRID_COLS - 1) * BLOCK_DX;
  const height = (GRID_ROWS - 1) * BLOCK_DY;
  const cityName = names.city();

  // --- River -------------------------------------------------------------
  const riverY = riverFn(rng, height);
  const riverPts: [number, number][] = [];
  for (let x = -60; x <= width + 60; x += 20) riverPts.push([x, Math.round(riverY(x) * 10) / 10]);
  const wet = (x: number, y: number, margin: number) => Math.abs(y - riverY(x)) < RIVER_HALF + margin;

  // --- Street grid ----------------------------------------------------------
  const gid = (c: number, r: number) => r * GRID_COLS + c;
  const gx = (c: number) => c * BLOCK_DX;
  const gy = (r: number) => r * BLOCK_DY;
  const landNode: boolean[] = [];
  for (let r = 0; r < GRID_ROWS; r++)
    for (let c = 0; c < GRID_COLS; c++) landNode[gid(c, r)] = !wet(gx(c), gy(r), 10);

  const segWet = (x0: number, y0: number, x1: number, y1: number) => {
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      if (wet(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 6)) return true;
    }
    return false;
  };

  const rowStreets: number[] = [];
  const colStreets: number[] = [];
  const streets: Street[] = [];
  for (let r = 0; r < GRID_ROWS; r++) {
    rowStreets.push(streets.length);
    streets.push({ id: streets.length, name: names.street("Street"), kind: "street" });
  }
  for (let c = 0; c < GRID_COLS; c++) {
    colStreets.push(streets.length);
    streets.push({ id: streets.length, name: names.street("Avenue"), kind: "avenue" });
  }

  // Raw edges in grid ids, before pruning.
  interface RawEdge { a: number; b: number; street: number; bridge: boolean }
  const raw: RawEdge[] = [];
  const hEdge = new Map<number, number>(); // gid of west node -> raw index
  for (let r = 0; r < GRID_ROWS; r++)
    for (let c = 0; c + 1 < GRID_COLS; c++) {
      const a = gid(c, r), b = gid(c + 1, r);
      if (!landNode[a] || !landNode[b] || segWet(gx(c), gy(r), gx(c + 1), gy(r))) continue;
      hEdge.set(a, raw.length);
      raw.push({ a, b, street: rowStreets[r]!, bridge: false });
    }
  const crossings: { c: number; north: number; south: number }[] = [];
  for (let c = 0; c < GRID_COLS; c++) {
    let lastNorth = -1;
    let crossed = false;
    for (let r = 0; r + 1 < GRID_ROWS; r++) {
      const a = gid(c, r), b = gid(c, r + 1);
      if (landNode[a] && !crossed) lastNorth = a;
      if (landNode[a] && landNode[b] && !segWet(gx(c), gy(r), gx(c), gy(r + 1))) {
        raw.push({ a, b, street: colStreets[c]!, bridge: false });
      } else if (!crossed && lastNorth >= 0) {
        // find the first land node south of the water
        for (let r2 = r + 1; r2 < GRID_ROWS; r2++) {
          const s = gid(c, r2);
          if (landNode[s]) {
            crossings.push({ c, north: lastNorth, south: s });
            crossed = true;
            r = r2 - 1;
            break;
          }
        }
      }
    }
  }
  // Bridges: three or four spread across the river.
  const nBridges = Math.min(crossings.length, rng.int(3, 4));
  const chosen = new Set<number>();
  for (let i = 0; i < nBridges; i++) {
    const target = ((i + 0.5) / nBridges) * (GRID_COLS - 1) + rng.range(-0.8, 0.8);
    let best = -1;
    for (let k = 0; k < crossings.length; k++) {
      if (chosen.has(k)) continue;
      if (best < 0 || Math.abs(crossings[k]!.c - target) < Math.abs(crossings[best]!.c - target)) best = k;
    }
    if (best >= 0) chosen.add(best);
  }
  for (const k of [...chosen].sort((x, y) => x - y)) {
    const cr = crossings[k]!;
    const sid = streets.length;
    streets.push({ id: sid, name: `${streets[colStreets[cr.c]!]!.name.replace(/ Avenue$/, "")} Bridge`, kind: "bridge" });
    raw.push({ a: cr.north, b: cr.south, street: sid, bridge: true });
  }

  // Drop a few avenue segments for character, keeping the network connected.
  const connectedWithout = (skip: number) => {
    const adj = new Map<number, number[]>();
    for (let i = 0; i < raw.length; i++) {
      if (i === skip) continue;
      const e = raw[i]!;
      (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push(e.b);
      (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push(e.a);
    }
    const nodes = [...adj.keys()];
    if (nodes.length === 0) return false;
    const seen = new Set([nodes[0]!]);
    const q = [nodes[0]!];
    while (q.length) for (const m of adj.get(q.pop()!) ?? []) if (!seen.has(m)) (seen.add(m), q.push(m));
    return seen.size === nodes.length;
  };
  let dropped = 0;
  const dropTarget = Math.floor(raw.filter((e) => streets[e.street]!.kind === "avenue").length * 0.08);
  for (let guard = 0; dropped < dropTarget && guard < 50; guard++) {
    const cands = raw.map((e, i) => (!e.bridge && streets[e.street]!.kind === "avenue" ? i : -1)).filter((i) => i >= 0);
    const i = cands[rng.int(0, cands.length - 1)]!;
    if (connectedWithout(i)) {
      raw.splice(i, 1);
      dropped++;
    }
  }

  // Keep only the largest connected component.
  const comp = new Map<number, number>();
  {
    const adj = new Map<number, number[]>();
    for (const e of raw) {
      (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push(e.b);
      (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push(e.a);
    }
    let cid = 0;
    for (const start of [...adj.keys()].sort((x, y) => x - y)) {
      if (comp.has(start)) continue;
      comp.set(start, cid);
      const q = [start];
      while (q.length) for (const m of adj.get(q.pop()!) ?? []) if (!comp.has(m)) (comp.set(m, cid), q.push(m));
      cid++;
    }
  }
  const compSize = new Map<number, number>();
  for (const c of comp.values()) compSize.set(c, (compSize.get(c) ?? 0) + 1);
  let mainComp = 0;
  for (const [c, n] of compSize) if (n > (compSize.get(mainComp) ?? 0)) mainComp = c;

  const nodes: StreetNode[] = [];
  const gridToNode = new Map<number, number>();
  for (let g = 0; g < GRID_COLS * GRID_ROWS; g++) {
    if (comp.get(g) !== mainComp) continue;
    gridToNode.set(g, nodes.length);
    nodes.push({ id: nodes.length, x: gx(g % GRID_COLS), y: gy(Math.floor(g / GRID_COLS)) });
  }
  const edges: Edge[] = [];
  const edgeByGrid = new Map<string, number>();
  for (const e of raw) {
    const a = gridToNode.get(e.a), b = gridToNode.get(e.b);
    if (a === undefined || b === undefined) continue;
    const na = nodes[a]!, nb = nodes[b]!;
    const id = edges.length;
    edges.push({ id, a, b, street: e.street, bridge: e.bridge, length: Math.hypot(nb.x - na.x, nb.y - na.y) });
    edgeByGrid.set(`${e.a}-${e.b}`, id);
  }
  const hEdgeId = (c: number, r: number) => edgeByGrid.get(`${gid(c, r)}-${gid(c + 1, r)}`);

  // --- Blocks and districts -------------------------------------------------
  const cellsW = GRID_COLS - 1, cellsH = GRID_ROWS - 1;
  const blocks: Block[] = [];
  for (let r = 0; r < cellsH; r++)
    for (let c = 0; c < cellsW; c++) {
      const x0 = gx(c), x1 = gx(c + 1), y0 = gy(r), y1 = gy(r + 1);
      const ym = (y0 + y1) / 2;
      let wetN = false, wetS = false;
      for (let x = x0; x <= x1; x += 10) {
        const ry = riverY(x);
        if (ry + RIVER_HALF > y0 + STREET_WIDTH / 2 && ry - RIVER_HALF < ym) wetN = true;
        if (ry + RIVER_HALF > ym && ry - RIVER_HALF < y1 - STREET_WIDTH / 2) wetS = true;
      }
      const use = wetN && wetS ? "river" : "built";
      const dry = wetN ? "south" : wetS ? "north" : "all";
      const bank = ym < riverY((x0 + x1) / 2) ? "north" : "south";
      blocks.push({ id: blocks.length, col: c, row: r, x0, y0, x1, y1, district: "residential", use, dry, bank, neighborhood: -1 });
    }
  const cell = (c: number, r: number) => (c >= 0 && r >= 0 && c < cellsW && r < cellsH ? blocks[r * cellsW + c] : undefined);
  const land = blocks.filter((b) => b.use !== "river");
  const assigned = new Set<number>();
  const cx = width / 2 + rng.range(-150, 150), cy = height / 2 + rng.range(-120, 120);
  const center = (b: Block) => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2] as const;
  const nearRiver = (b: Block) => {
    for (let dc = -1; dc <= 1; dc++)
      for (let dr = -1; dr <= 1; dr++) {
        const n = cell(b.col + dc, b.row + dr);
        if (n && (n.use === "river" || n.dry !== "all")) return true;
      }
    return false;
  };
  // downtown: closest non-river-adjacent cell to the jittered centre, plus neighbours
  const dtCandidates = land.filter((b) => !nearRiver(b));
  const byDist = (px: number, py: number) => (a: Block, b: Block) => {
    const [ax, ay] = center(a), [bx, by] = center(b);
    return Math.hypot(ax - px, ay - py) - Math.hypot(bx - px, by - py) || a.id - b.id;
  };
  const dtCenter = [...(dtCandidates.length ? dtCandidates : land)].sort(byDist(cx, cy))[0]!;
  for (const b of land) {
    if (Math.abs(b.col - dtCenter.col) + Math.abs(b.row - dtCenter.row) <= 2) {
      b.district = "downtown";
      assigned.add(b.id);
    }
  }
  for (const b of land) if (!assigned.has(b.id) && nearRiver(b)) (b.district = "waterfront", assigned.add(b.id));
  // entertainment: a cluster just outside downtown
  const ring = land.filter((b) => !assigned.has(b.id) && Math.abs(b.col - dtCenter.col) + Math.abs(b.row - dtCenter.row) === 3);
  const entSeed = ring.length ? rng.pick(ring) : land.filter((b) => !assigned.has(b.id))[0];
  if (entSeed) {
    for (const b of land)
      if (!assigned.has(b.id) && Math.abs(b.col - entSeed.col) + Math.abs(b.row - entSeed.row) <= 1) {
        b.district = "entertainment";
        assigned.add(b.id);
      }
  }
  // industrial: around the free corner farthest from downtown
  const free = land.filter((b) => !assigned.has(b.id));
  const [dcx, dcy] = center(dtCenter);
  const indSeed = [...free].sort((a, b) => -byDist(dcx, dcy)(a, b))[0];
  if (indSeed) {
    const ind = [...free].sort(byDist(...center(indSeed))).slice(0, Math.max(3, Math.round(free.length * 0.18)));
    for (const b of ind) (b.district = "industrial", assigned.add(b.id));
  }
  // Guarantee each district exists: borrow the block farthest from downtown from
  // whichever district has the most blocks to spare.
  for (const d of DISTRICTS) {
    if (land.some((b) => b.district === d)) continue;
    const count = (x: District) => land.filter((b) => b.district === x).length;
    const richest = [...DISTRICTS].filter((x) => x !== "downtown").sort((x, y) => count(y) - count(x))[0]!;
    const donors = land.filter((b) => b.district === richest);
    const pick = [...donors].sort(byDist(...center(dtCenter)))[donors.length - 1]!;
    pick.district = d;
  }
  // rail yards: the waterfront cells nearest the industrial seed
  const wf = land.filter((b) => b.district === "waterfront");
  const indRef = indSeed ?? dtCenter;
  const yardBank0 = [...wf].sort(byDist(...center(indRef)))[0]?.bank;
  const yards = [...wf].filter((b) => b.bank === yardBank0).sort(byDist(...center(indRef))).slice(0, Math.min(3, Math.max(1, wf.length - 2)));
  for (const b of yards) b.use = "railyard";
  // a park or two among residential cells
  const res = land.filter((b) => b.district === "residential");
  for (let i = 0; i < Math.min(2, Math.floor(res.length / 8)); i++) rng.pick(res).use = "park";

  // Neighbourhoods: connected regions of one district.
  const neighborhoods: Neighborhood[] = [];
  for (const b of land) {
    if (b.neighborhood >= 0) continue;
    const id = neighborhoods.length;
    const members: number[] = [];
    const q = [b];
    b.neighborhood = id;
    while (q.length) {
      const x = q.pop()!;
      members.push(x.id);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const y = cell(x.col + dc, x.row + dr);
        if (y && y.use !== "river" && y.neighborhood < 0 && y.district === x.district) {
          y.neighborhood = id;
          q.push(y);
        }
      }
    }
    members.sort((p, q2) => p - q2);
    const hasYards = members.some((m) => blocks[m]!.use === "railyard");
    const name = hasYards ? names.neighborhood("railyards") : names.neighborhood(b.district);
    neighborhoods.push({ id, name, district: b.district, blocks: members });
  }

  // --- Lots and buildings ---------------------------------------------------
  const buildings: Building[] = [];
  const units: Unit[] = [];
  const rooms: Room[] = [];
  const doors: Door[] = [];
  const streetNumbers = new Map<number, number>();

  interface Lot { block: Block; edge: number; north: boolean; x0: number; x1: number; y0: number; y1: number; kind: BuildingKind }
  const lots: Lot[] = [];
  const lotRng = root.fork("lots");
  for (const b of blocks) {
    if (b.use === "river" || b.use === "park") continue;
    const nEdge = hEdgeId(b.col, b.row);
    const sEdge = hEdgeId(b.col, b.row + 1);
    if (nEdge === undefined && sEdge === undefined) {
      b.use = "vacant";
      continue;
    }
    const inX0 = b.x0 + STREET_WIDTH / 2, inX1 = b.x1 - STREET_WIDTH / 2;
    const inY0 = b.y0 + STREET_WIDTH / 2, inY1 = b.y1 - STREET_WIDTH / 2;
    const mid = (inY0 + inY1) / 2;
    const sides: { edge: number; north: boolean; y0: number; y1: number }[] = [];
    const useN = nEdge !== undefined && b.dry !== "south";
    const useS = sEdge !== undefined && b.dry !== "north";
    if (useN) sides.push({ edge: nEdge, north: true, y0: inY0, y1: useS || b.dry === "north" ? mid : inY1 });
    if (useS) sides.push({ edge: sEdge, north: false, y0: useN || b.dry === "south" ? mid : inY0, y1: inY1 });
    if (sides.length === 0) {
      b.use = "vacant";
      continue;
    }
    const weights = b.use === "railyard" ? { warehouse: 80, bar: 20 } : KIND_DISTRICT_WEIGHTS[b.district];
    const kinds = Object.keys(weights) as BuildingKind[];
    const ws = kinds.map((k) => weights[k]!);
    for (const s of sides) {
      let x = inX0;
      const sideLots: Lot[] = [];
      while (inX1 - x >= 10) {
        const kind = kinds[lotRng.weighted(ws)]!;
        const [lo, hi] = WIDTH_RANGE[kind];
        let w = Math.round(lotRng.range(lo, hi));
        if (inX1 - x - w < 10) w = inX1 - x; // absorb the remainder
        sideLots.push({ block: b, edge: s.edge, north: s.north, x0: x, x1: x + w, y0: s.y0, y1: s.y1, kind });
        x += w;
      }
      lots.push(...sideLots);
    }
  }

  // Unique civic buildings and the guaranteed mix.
  const dtLots = lots.filter((l) => l.block.district === "downtown");
  const takeLot = (pool: Lot[], kind: BuildingKind, prefer?: (l: Lot) => number) => {
    const avail = pool.filter((l) => !["police", "exchange", "station", "bank", "newspaper", "pawnshop"].includes(l.kind));
    if (avail.length === 0) return;
    const sorted = prefer ? [...avail].sort((a, b) => prefer(a) - prefer(b) || lots.indexOf(a) - lots.indexOf(b)) : avail;
    const l = prefer ? sorted[0]! : lotRng.pick(avail);
    l.kind = kind;
  };
  const wideFirst = (l: Lot) => -(l.x1 - l.x0);
  takeLot(dtLots.length ? dtLots : lots, "police", wideFirst);
  takeLot(dtLots.length ? dtLots : lots, "exchange", wideFirst);
  takeLot(dtLots.length ? dtLots : lots, "bank", wideFirst);
  takeLot(dtLots.length ? dtLots : lots, "newspaper", wideFirst);
  const wfLots = lots.filter((l) => l.block.district === "waterfront");
  const yardBank = yards[0]?.bank;
  const stationPool = wfLots.filter((l) => l.block.use !== "railyard" && l.block.bank === yardBank);
  takeLot(stationPool.length ? stationPool : wfLots.length ? wfLots : lots, "station", (l) => {
    const [x, y] = [(l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2];
    return Math.hypot(x - dcx, y - dcy) - (l.x1 - l.x0) * 2;
  });

  const shops = lots.filter((l) => l.kind === "shop" && l.block.district !== "downtown");
  takeLot(shops.length ? shops : lots.filter((l) => l.kind === "shop" || l.kind === "house"), "pawnshop");
  const REQUIRED: [BuildingKind, District][] = [
    ["house", "residential"], ["apartment", "residential"], ["shop", "downtown"], ["office", "downtown"],
    ["hotel", "downtown"], ["bar", "entertainment"], ["factory", "industrial"], ["warehouse", "waterfront"],
  ];
  for (const [k, d] of REQUIRED) {
    if (lots.some((l) => l.kind === k)) continue;
    const pool = lots.filter((l) => l.block.district === d);
    takeLot(pool.length ? pool : lots, k, wideFirst);
  }

  // Build each lot. Apartments and offices are sized last, against a budget, so the
  // city has roughly 1.7 homes per household and 1.5 jobs per worker.
  const bRng = root.fork("buildings");
  const deferred: Building[] = [];
  for (const lot of lots) {
    const e = edges[lot.edge]!;
    const na = nodes[e.a]!, nb = nodes[e.b]!;
    const doorX = (lot.x0 + lot.x1) / 2;
    const frontT = Math.min(1, Math.max(0, (doorX - na.x) / (nb.x - na.x)));
    const streetId = e.street;
    // Numbers rise west to east; odd on the north side, even on the south.
    const hundred = (lot.block.col + 1) * 100;
    const number = hundred + Math.round(((lot.x0 - lot.block.x0) / BLOCK_DX) * 48) * 2 + (lot.north ? 1 : 0);
    const id = buildings.length;
    const b: Building = {
      id, kind: lot.kind, district: lot.block.district, block: lot.block.id, frontEdge: lot.edge, frontT,
      x0: lot.x0, y0: lot.y0, x1: lot.x1, y1: lot.y1, floors: 1, number, street: streetId,
      address: `${number} ${streets[streetId]!.name}`, name: undefined, units: [], rooms: [],
    };
    buildings.push(b);
    if (b.kind === "apartment" || b.kind === "office") deferred.push(b);
    else furnishBuilding(b, bRng, { units, rooms, doors }, names, cityName, 0);
  }
  const apts = deferred.filter((b) => b.kind === "apartment");
  const offices = deferred.filter((b) => b.kind === "office");
  const dwellingsSoFar = units.filter((u) => u.kind === "dwelling").length;
  const jobsSoFar = units.reduce((t, u) => t + u.jobSlots, 0);
  const flatsEach = apts.length ? Math.max(3, Math.min(14, (TARGET_DWELLINGS - dwellingsSoFar) / apts.length)) : 0;
  const jobsEach = offices.length ? Math.max(4, Math.min(30, (TARGET_JOBS - jobsSoFar) / offices.length)) : 0;
  for (const b of deferred) {
    furnishBuilding(b, bRng, { units, rooms, doors }, names, cityName, b.kind === "apartment" ? flatsEach : jobsEach);
  }
  // Addresses must be unique: if two lots round to one number, bump the later one.
  const seenAddr = new Set<string>();
  for (const b of buildings) {
    while (seenAddr.has(b.address)) {
      b.number += 2;
      b.address = `${b.number} ${streets[b.street]!.name}`;
    }
    seenAddr.add(b.address);
  }

  topUpCapacity(buildings, bRng, { units, rooms, doors }, names, cityName);

  // --- Tram lines and rail -------------------------------------------------
  const city: City = {
    seed, name: cityName, width, height, nodes, streets, edges, blocks, neighborhoods, buildings, units, rooms, doors,
    river: { points: riverPts, halfWidth: RIVER_HALF }, rail: [], tramLines: [],
  };
  const nearestNode = (x: number, y: number) =>
    nodes.reduce((best, n) => (Math.hypot(n.x - x, n.y - y) < Math.hypot(best.x - x, best.y - y) ? n : best), nodes[0]!).id;
  const dt = nearestNode(dcx, dcy);
  const routes: [string, number[]][] = [];
  const tramRoute = (from: number, via: number, to: number) => {
    const p1 = shortestPath(city, from, via);
    const p2 = shortestPath(city, via, to);
    const path = [...p1, ...p2.slice(1)];
    // remove back-and-forth loops (a, b, a) that concatenation can create
    const out: number[] = [];
    for (const n of path) {
      const at = out.indexOf(n);
      if (at >= 0) out.length = at + 1;
      else out.push(n);
    }
    return out;
  };
  routes.push(["Crosstown Line", tramRoute(nearestNode(0, dcy), dt, nearestNode(width, dcy))]);
  routes.push(["River Line", tramRoute(nearestNode(dcx, 0), dt, nearestNode(dcx, height))]);
  const station = buildings.find((b) => b.kind === "station")!;
  const indB = buildings.find((b) => b.district === "industrial") ?? buildings[0]!;
  routes.push(["Harbour Line", tramRoute(edges[station.frontEdge]!.a, dt, edges[indB.frontEdge]!.b)]);
  for (const [name, path] of routes) {
    if (path.length < 3) continue;
    let stops = path.filter((_, i) => i === 0 || i === path.length - 1 || i % 2 === 0 || path[i] === dt);
    if (stops.length < 3) stops = [...path]; // a short line stops everywhere
    city.tramLines.push({ id: city.tramLines.length, name, nodes: path, stops: [...new Set(stops)] });
  }
  // Rail: from the map edge nearest the yards, through the yards, to the station.
  // Rail: enters at the map edge nearest the yards, runs along the yards' side of the
  // block rows, and ends at the station.
  const sx = (station.x0 + station.x1) / 2, sy = (station.y0 + station.y1) / 2;
  const yardPts = yards.map((y) => center(y));
  const ref = yardPts[0] ?? [sx, sy];
  const edgeX = ref[0] < sx ? -40 : width + 40;
  yardPts.sort((p, q) => Math.abs(p[0] - edgeX) - Math.abs(q[0] - edgeX));
  const railY = ref[1];
  city.rail = [[edgeX, railY], ...yardPts.map(([x, y]) => [x, y] as [number, number]), [sx, railY], [sx, sy]];

  return city;
}

// ---------------------------------------------------------------------------
// Interiors

interface Store { units: Unit[]; rooms: Room[]; doors: Door[] }

const WINDOWS: Partial<Record<RoomType, [number, number]>> = {
  hall: [0, 1], kitchen: [1, 2], parlor: [2, 3], bedroom: [1, 2], bathroom: [0, 1], landing: [0, 1],
  living: [2, 3], lobby: [1, 3], stairs: [0, 1], shopfloor: [2, 3], backroom: [0, 1], storeroom: [0, 0],
  reception: [1, 2], office: [1, 3], frontdesk: [0, 1], guestroom: [1, 2], barroom: [2, 3], cellar: [0, 0],
  diningroom: [2, 3], dancefloor: [0, 2], workfloor: [4, 8], loading: [0, 1], lockers: [0, 1], storage: [1, 3],
  squadroom: [2, 4], interview: [1, 1], cells: [0, 1], records: [1, 1], switchboard: [3, 5], equipment: [0, 1],
  concourse: [4, 8], ticketoffice: [1, 2], platform: [0, 0], baggage: [0, 1], waiting: [2, 3], bankhall: [3, 5],
  vault: [0, 0], newsroom: [3, 5], pressroom: [1, 2], archive: [0, 1],
};

/** `budget` is the target number of flats (apartments) or jobs (offices); 0 elsewhere. */
function furnishBuilding(b: Building, rng: Rng, s: Store, names: NameBook, cityName: string, budget: number): void {
  const unit = (kind: Unit["kind"], label: string): Unit => {
    const u: Unit = { id: s.units.length, building: b.id, kind, rooms: [], capacity: 0, jobSlots: 0, label };
    s.units.push(u);
    b.units.push(u.id);
    return u;
  };
  const room = (u: Unit, floor: number, type: RoomType): number => {
    const [lo, hi] = WINDOWS[type] ?? [0, 1];
    const r: Room = { id: s.rooms.length, building: b.id, unit: u.id, floor, type, windows: rng.int(lo, hi), doors: [] };
    s.rooms.push(r);
    u.rooms.push(r.id);
    b.rooms.push(r.id);
    return r.id;
  };
  const door = (from: number, to: number, lockable: boolean): number => {
    const d: Door = { id: s.doors.length, from, to, lockable, exterior: from === -1 };
    s.doors.push(d);
    if (from >= 0) s.rooms[from]!.doors.push(d.id);
    s.rooms[to]!.doors.push(d.id);
    return d.id;
  };
  const STREET = -1;

  /** A flat: living room off the stair, kitchen and bedrooms off the living room. */
  const flat = (common: number, floor: number, bedrooms: number, tag: string): Unit => {
    const u = unit("dwelling", tag);
    const living = room(u, floor, "living");
    door(common, living, true);
    door(living, room(u, floor, "kitchen"), false);
    for (let i = 0; i < bedrooms; i++) door(living, room(u, floor, "bedroom"), false);
    u.capacity = bedrooms * 2 + 1; // a sofa bed in the living room
    return u;
  };
  /** Stairs on every floor, the ground one opening onto `ground`. */
  const stairwell = (u: Unit, ground: number, floors: number): number[] => {
    const st: number[] = [];
    for (let f = 0; f < floors; f++) {
      const r = room(u, f, f === 0 ? "stairs" : "landing");
      door(f === 0 ? ground : st[f - 1]!, r, false);
      st.push(r);
    }
    return st;
  };
  const business = (title: string, jobs: number): Unit => {
    const u = unit("business", title);
    u.jobSlots = jobs;
    return u;
  };
  /** A flat above a ground-floor business, with its own street door. */
  const flatAbove = () => {
    const c = unit("common", "stair");
    const entry = room(c, 0, "stairs");
    door(STREET, entry, true);
    const landing = room(c, 1, "landing");
    door(entry, landing, false);
    flat(landing, 1, rng.int(1, 2), "flat");
  };

  switch (b.kind) {
    case "house": {
      b.floors = rng.int(1, 2);
      const u = unit("dwelling", "house");
      const hall = room(u, 0, "hall");
      door(STREET, hall, true);
      const kitchen = room(u, 0, "kitchen");
      door(hall, kitchen, false);
      door(STREET, kitchen, true); // back door
      door(hall, room(u, 0, "parlor"), false);
      let beds = 0;
      if (b.floors === 2) {
        const landing = room(u, 1, "landing");
        door(hall, landing, false);
        beds = rng.int(2, 4);
        for (let i = 0; i < beds; i++) door(landing, room(u, 1, "bedroom"), false);
        door(landing, room(u, 1, "bathroom"), false);
      } else {
        beds = rng.int(1, 2);
        for (let i = 0; i < beds; i++) door(hall, room(u, 0, "bedroom"), false);
      }
      u.capacity = beds * 2 + 1; // a sofa bed in the parlor
      break;
    }
    case "apartment": {
      const flats = Math.max(2, Math.round(budget + rng.range(-1.5, 1.5)));
      const perFloor = flats <= 4 ? 1 : flats <= 9 ? 2 : 3;
      b.floors = Math.min(8, 1 + Math.ceil(flats / perFloor));
      const c = unit("common", "lobby");
      const lobby = room(c, 0, "lobby");
      door(STREET, lobby, true);
      const st = stairwell(c, lobby, b.floors);
      let made = 0;
      for (let f = 1; f < b.floors; f++) {
        for (let i = 0; i < perFloor && made < flats; i++, made++) {
          flat(st[f]!, f, rng.chance(0.2) ? 3 : rng.int(1, 2), `${f}${String.fromCharCode(65 + i)}`);
        }
      }
      break;
    }
    case "shop": case "pawnshop": case "diner": case "bar": {
      b.floors = rng.int(1, 3);
      b.name = names.business(b.kind, cityName);
      const jobs = b.kind === "shop" ? rng.int(1, 3) : b.kind === "pawnshop" ? rng.int(1, 2) : rng.int(2, 4);
      const u = business(b.name, jobs);
      const front = room(u, 0, b.kind === "bar" ? "barroom" : b.kind === "diner" ? "diningroom" : "shopfloor");
      door(STREET, front, true);
      const back = room(u, 0, b.kind === "diner" ? "kitchen" : "backroom");
      door(front, back, false);
      door(STREET, back, true);
      door(back, room(u, 0, b.kind === "bar" ? "cellar" : "storeroom"), true);
      if (b.floors >= 2) flatAbove();
      if (b.floors === 3) b.floors = 2;
      break;
    }
    case "club": {
      b.floors = 2;
      b.name = names.business("club", cityName);
      const u = business(b.name, rng.int(4, 7));
      const lobby = room(u, 0, "lobby");
      door(STREET, lobby, true);
      const floor = room(u, 0, "dancefloor");
      door(lobby, floor, false);
      const bar = room(u, 0, "barroom");
      door(floor, bar, false);
      const back = room(u, 0, "backroom");
      door(bar, back, true);
      door(STREET, back, true);
      const office = room(u, 1, "office");
      door(back, office, true);
      break;
    }
    case "office": {
      const jobs = Math.max(3, Math.round(budget + rng.range(-2, 2)));
      b.floors = Math.max(3, Math.min(9, 1 + Math.ceil(jobs / 4)));
      b.name = names.business("officeBuilding", cityName);
      const c = unit("common", "lobby");
      const lobby = room(c, 0, "lobby");
      door(STREET, lobby, true);
      const st = stairwell(c, lobby, b.floors);
      // Firms take whole floors; any floors beyond the job budget stand vacant.
      let left = jobs;
      for (let f = 1; f < b.floors; f++) {
        const n = Math.min(left, rng.int(2, 5));
        const u = business(n > 0 ? names.business("office", cityName) : "vacant", n);
        left -= n;
        const rec = room(u, f, "reception");
        door(st[f]!, rec, true);
        const k = rng.int(1, 3);
        for (let j = 0; j < k; j++) door(rec, room(u, f, "office"), true);
      }
      break;
    }
    case "hotel": {
      b.floors = rng.int(4, 9);
      b.name = names.business("hotel", cityName);
      const u = business(b.name, rng.int(5, 9));
      const lobby = room(u, 0, "lobby");
      door(STREET, lobby, true);
      door(lobby, room(u, 0, "frontdesk"), true);
      door(lobby, room(u, 0, "barroom"), false);
      const kitchen = room(u, 0, "kitchen");
      door(lobby, kitchen, false);
      door(STREET, kitchen, true);
      const st = stairwell(u, lobby, b.floors);
      for (let f = 1; f < b.floors; f++) {
        const n = rng.int(4, 8);
        for (let i = 0; i < n; i++) door(st[f]!, room(u, f, "guestroom"), true);
      }
      break;
    }
    case "factory": {
      b.floors = rng.int(1, 3);
      b.name = names.business("factory", cityName);
      const u = business(b.name, rng.int(8, 18));
      const fl = room(u, 0, "workfloor");
      door(STREET, fl, true);
      const load = room(u, 0, "loading");
      door(fl, load, false);
      door(STREET, load, true);
      door(fl, room(u, 0, "lockers"), false);
      let prev = fl;
      for (let f = 1; f < b.floors; f++) {
        const r = room(u, f, "workfloor");
        door(prev, r, false);
        prev = r;
      }
      door(fl, room(u, b.floors > 1 ? 1 : 0, "office"), true);
      break;
    }
    case "warehouse": {
      b.floors = rng.int(1, 2);
      b.name = names.business("warehouse", cityName);
      const u = business(b.name, rng.int(2, 5));
      const st = room(u, 0, "storage");
      door(STREET, st, true);
      const load = room(u, 0, "loading");
      door(st, load, false);
      door(STREET, load, true);
      door(st, room(u, 0, "office"), true);
      if (b.floors === 2) door(st, room(u, 1, "storage"), false);
      break;
    }
    case "police": {
      b.floors = 3;
      b.name = names.business("police", cityName);
      const u = business(b.name, rng.int(12, 16));
      const desk = room(u, 0, "lobby"); // the public front desk
      door(STREET, desk, true);
      const squad = room(u, 1, "squadroom");
      door(desk, squad, true);
      door(squad, room(u, 1, "office"), true);
      door(squad, room(u, 1, "interview"), true);
      door(squad, room(u, 1, "interview"), true);
      door(desk, room(u, 0, "cells"), true);
      door(squad, room(u, 2, "records"), true);
      door(squad, room(u, 2, "lockers"), false);
      break;
    }
    case "exchange": {
      b.floors = 3;
      b.name = names.business("exchange", cityName);
      const u = business(b.name, rng.int(8, 12));
      const lobby = room(u, 0, "lobby");
      door(STREET, lobby, true);
      const sw = room(u, 1, "switchboard");
      door(lobby, sw, true);
      door(sw, room(u, 1, "office"), true);
      door(sw, room(u, 2, "records"), true);
      door(lobby, room(u, 0, "equipment"), true);
      break;
    }
    case "station": {
      b.floors = 1;
      b.name = names.business("station", cityName);
      const u = business(b.name, rng.int(8, 12));
      const hall = room(u, 0, "concourse");
      door(STREET, hall, false);
      door(hall, room(u, 0, "ticketoffice"), true);
      door(hall, room(u, 0, "waiting"), false);
      door(hall, room(u, 0, "platform"), false);
      door(hall, room(u, 0, "baggage"), true);
      door(hall, room(u, 0, "office"), true);
      break;
    }
    case "bank": {
      b.floors = rng.int(2, 3);
      b.name = names.business("bank", cityName);
      const u = business(b.name, rng.int(6, 10));
      const hall = room(u, 0, "bankhall");
      door(STREET, hall, true);
      door(hall, room(u, 0, "vault"), true);
      door(hall, room(u, 1, "office"), true);
      door(hall, room(u, 1, "records"), true);
      break;
    }
    case "newspaper": {
      b.floors = 3;
      b.name = names.business("newspaper", cityName);
      const u = business(b.name, rng.int(8, 14));
      const lobby = room(u, 0, "lobby");
      door(STREET, lobby, true);
      door(lobby, room(u, 0, "pressroom"), true);
      const news = room(u, 1, "newsroom");
      door(lobby, news, false);
      door(news, room(u, 2, "office"), true);
      door(news, room(u, 2, "archive"), true);
      break;
    }
  }
}

/** If a city is short of homes or jobs, add floors to apartment and office buildings. */
function topUpCapacity(buildings: Building[], rng: Rng, s: Store, names: NameBook, cityName: string): void {
  const dwellings = () => s.units.filter((u) => u.kind === "dwelling");
  const beds = () => dwellings().reduce((t, u) => t + u.capacity, 0);
  const jobs = () => s.units.reduce((t, u) => t + u.jobSlots, 0);
  const addFloor = (b: Building, kind: "dwelling" | "business") => {
    const top = s.rooms.filter((r) => b.rooms.includes(r.id) && (r.type === "landing" || r.type === "stairs") && r.floor === b.floors - 1)[0];
    if (!top) return false;
    const f = b.floors;
    const common = s.units[top.unit]!;
    const land: Room = { id: s.rooms.length, building: b.id, unit: common.id, floor: f, type: "landing", windows: 1, doors: [] };
    s.rooms.push(land);
    common.rooms.push(land.id);
    b.rooms.push(land.id);
    const link = (from: number, to: number, lockable: boolean) => {
      const d: Door = { id: s.doors.length, from, to, lockable, exterior: false };
      s.doors.push(d);
      s.rooms[from]!.doors.push(d.id);
      s.rooms[to]!.doors.push(d.id);
    };
    link(top.id, land.id, false);
    const mk = (u: Unit, type: RoomType) => {
      const r: Room = { id: s.rooms.length, building: b.id, unit: u.id, floor: f, type, windows: rng.int(1, 2), doors: [] };
      s.rooms.push(r);
      u.rooms.push(r.id);
      b.rooms.push(r.id);
      return r.id;
    };
    const n = rng.int(2, 3);
    for (let i = 0; i < n; i++) {
      const u: Unit = { id: s.units.length, building: b.id, kind, rooms: [], capacity: 0, jobSlots: 0, label: "" };
      s.units.push(u);
      b.units.push(u.id);
      if (kind === "dwelling") {
        u.label = `${f}${String.fromCharCode(65 + i)}`;
        const living = mk(u, "living");
        link(land.id, living, true);
        link(living, mk(u, "kitchen"), false);
        link(living, mk(u, "bedroom"), false);
        u.capacity = 3;
      } else {
        u.label = names.business("office", cityName);
        u.jobSlots = rng.int(3, 6);
        const rec = mk(u, "reception");
        link(land.id, rec, true);
        link(rec, mk(u, "office"), true);
      }
    }
    b.floors++;
    return true;
  };
  for (let guard = 0; guard < 200 && (dwellings().length < 160 || beds() < 360); guard++) {
    const c = buildings.filter((b) => b.kind === "apartment" && b.floors < 9);
    if (!c.length || !addFloor(rng.pick(c), "dwelling")) break;
  }
  for (let guard = 0; guard < 200 && jobs() < 240; guard++) {
    const c = buildings.filter((b) => b.kind === "office" && b.floors < 12);
    if (!c.length || !addFloor(rng.pick(c), "business")) break;
  }
}

// ---------------------------------------------------------------------------
// Street routing

const distCache = new WeakMap<City, Float64Array>();

/** All-pairs shortest street distances (metres). */
export function streetDistances(city: City): (a: number, b: number) => number {
  let d = distCache.get(city);
  const n = city.nodes.length;
  if (!d) {
    d = new Float64Array(n * n).fill(Infinity);
    for (let i = 0; i < n; i++) d[i * n + i] = 0;
    for (const e of city.edges) {
      d[e.a * n + e.b] = Math.min(d[e.a * n + e.b]!, e.length);
      d[e.b * n + e.a] = Math.min(d[e.b * n + e.a]!, e.length);
    }
    for (let k = 0; k < n; k++)
      for (let i = 0; i < n; i++) {
        const ik = d[i * n + k]!;
        if (ik === Infinity) continue;
        for (let j = 0; j < n; j++) {
          const v = ik + d[k * n + j]!;
          if (v < d[i * n + j]!) d[i * n + j] = v;
        }
      }
    distCache.set(city, d);
  }
  const m = d;
  return (a, b) => m[a * n + b]!;
}

/** Node path along streets from a to b (inclusive), ties broken by node id. */
export function shortestPath(city: City, a: number, b: number): number[] {
  const dist = streetDistances(city);
  const adj = adjacency(city);
  const path = [a];
  let cur = a;
  for (let guard = 0; cur !== b && guard < city.nodes.length; guard++) {
    let best = -1;
    for (const { node, length } of adj[cur]!) {
      if (Math.abs(length + dist(node, b) - dist(cur, b)) < 1e-6 && (best < 0 || node < best)) best = node;
    }
    if (best < 0) break;
    path.push(best);
    cur = best;
  }
  return path;
}

const adjCache = new WeakMap<City, { node: number; edge: number; length: number }[][]>();
export function adjacency(city: City): { node: number; edge: number; length: number }[][] {
  let a = adjCache.get(city);
  if (!a) {
    a = city.nodes.map(() => []);
    for (const e of city.edges) {
      a[e.a]!.push({ node: e.b, edge: e.id, length: e.length });
      a[e.b]!.push({ node: e.a, edge: e.id, length: e.length });
    }
    adjCache.set(city, a);
  }
  return a;
}

/** Walking distance in metres between the front doors of two buildings. */
export function buildingDistance(city: City, from: number, to: number): number {
  if (from === to) return 0;
  const A = city.buildings[from]!, B = city.buildings[to]!;
  const ea = city.edges[A.frontEdge]!, eb = city.edges[B.frontEdge]!;
  if (ea.id === eb.id) return Math.abs(A.frontT - B.frontT) * ea.length;
  const d = streetDistances(city);
  const aOpts: [number, number][] = [[ea.a, A.frontT * ea.length], [ea.b, (1 - A.frontT) * ea.length]];
  const bOpts: [number, number][] = [[eb.a, B.frontT * eb.length], [eb.b, (1 - B.frontT) * eb.length]];
  let best = Infinity;
  for (const [na, da] of aOpts) for (const [nb, db] of bOpts) best = Math.min(best, da + d(na, nb) + db);
  return best;
}

/** Front-door position of a building on the map. */
export function buildingDoorPoint(city: City, id: number): [number, number] {
  const b = city.buildings[id]!;
  const e = city.edges[b.frontEdge]!;
  const na = city.nodes[e.a]!, nb = city.nodes[e.b]!;
  return [na.x + (nb.x - na.x) * b.frontT, na.y + (nb.y - na.y) * b.frontT];
}
