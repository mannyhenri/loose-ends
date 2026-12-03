import type { Building, City, Room } from "@loose-ends/sim";
import { hash01, PALETTE, type RGB } from "@loose-ends/render";

/**
 * Exterior geometry for the street view, derived from the city: every building's walls,
 * window slots (each tied to a real room on that floor), shopfront, awning, neon and
 * rooftop furniture. Looks are picked by hashing ids, never by simulation randomness.
 */

export const GROUND_FLOOR = 4.4;
export const UPPER_FLOOR = 3.5;

export interface WindowSlot {
  /** Position along the wall (metres from the wall's start corner) and floor. */
  s: number;
  floor: number;
  w: number;
  h: number;
  sill: number;
  room: number;
  arched: boolean;
  blinds: boolean;
  lamp: boolean;
  shop: boolean;
}

export interface Wall {
  a: [number, number];
  b: [number, number];
  normal: [number, number];
  front: boolean;
  windows: WindowSlot[];
}

export interface Exterior {
  b: Building;
  height: number;
  walls: Wall[];
  base: RGB;
  trim: RGB;
  door: { wall: number; s: number } | null;
  awning: { wall: number; s0: number; s1: number; color: RGB } | null;
  neon: { wall: number; s: number; text: string; color: RGB; blade: boolean } | null;
  waterTower: boolean;
  chimneys: [number, number][];
  vents: [number, number][];
  cornice: boolean;
}

const MATERIALS: RGB[] = [
  [74, 72, 76], // stone grey
  [86, 64, 56], // brown brick
  [64, 66, 74], // slate
  [96, 86, 74], // sandstone
  [70, 56, 52], // dark brick
  [58, 60, 64], // charcoal render
];

const SHOP_KINDS = new Set(["shop", "pawnshop", "diner", "bar", "club", "hotel", "bank", "newspaper"]);
const NEON_KINDS = new Set(["bar", "club", "hotel", "diner"]);

export function heightOf(b: Building): number {
  return GROUND_FLOOR + (b.floors - 1) * UPPER_FLOOR + (b.floors >= 3 ? 0.9 : 0.4);
}

export function buildExterior(city: City, b: Building, rooms: Room[], businessName: string | null): Exterior {
  const e = city.edges[b.frontEdge]!;
  const na = city.nodes[e.a]!, nb = city.nodes[e.b]!;
  const horizontal = Math.abs(na.y - nb.y) < 1e-6;
  const h = heightOf(b);
  const corners: [number, number][] = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
  // which wall faces the front street
  let frontIdx: number;
  if (horizontal) frontIdx = Math.abs(b.y0 - na.y) < Math.abs(b.y1 - na.y) ? 0 : 2;
  else frontIdx = Math.abs(b.x1 - na.x) < Math.abs(b.x0 - na.x) ? 1 : 3;
  const normals: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

  const byFloor = new Map<number, Room[]>();
  for (const r of rooms) {
    if (!byFloor.has(r.floor)) byFloor.set(r.floor, []);
    byFloor.get(r.floor)!.push(r);
  }
  const windowed = (f: number) => {
    const list = byFloor.get(f) ?? [];
    const w = list.filter((r) => r.windows > 0 && !["stairs", "landing", "storeroom", "vault", "cellar"].includes(r.type));
    return w.length ? w : list;
  };

  const shopfront = SHOP_KINDS.has(b.kind);
  const grand = b.kind === "hotel" || b.kind === "bank" || b.kind === "office" || b.kind === "exchange" || b.kind === "police";
  const industrial = b.kind === "factory" || b.kind === "warehouse";
  const hb = hash01(b.id, 11);
  const walls: Wall[] = [];
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!, c = corners[(i + 1) % 4]!;
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const front = i === frontIdx;
    const windows: WindowSlot[] = [];
    const pitch = industrial ? 5.2 : b.kind === "house" ? 4.2 : 3.4;
    const cols = Math.max(1, Math.floor((len - 2.4) / pitch));
    const margin = (len - (cols - 1) * pitch) / 2;
    for (let f = 0; f < b.floors; f++) {
      const rs = windowed(f);
      if (!rs.length) continue;
      // ground floor of a shop: big display windows on the front only
      if (f === 0 && shopfront && front) {
        const n = Math.max(1, Math.floor(len / 7));
        for (let k = 0; k < n; k++) {
          const s = (len / n) * (k + 0.5);
          windows.push({ s, floor: 0, w: Math.min(5, len / n - 1.6), h: 2.7, sill: 0.6, room: rs[k % rs.length]!.id, arched: grand && b.kind !== "office", blinds: hash01(b.id, k, 3) < 0.4, lamp: hash01(b.id, k, 4) < 0.5, shop: true });
        }
        continue;
      }
      if (!front && hash01(b.id, i, f, 7) < 0.25) continue; // some blank side walls
      for (let k = 0; k < cols; k++) {
        const s = margin + k * pitch;
        const room = rs[(k + f) % rs.length]!;
        const big = f === 0 && grand && front;
        windows.push({
          s, floor: f,
          w: industrial ? 3.2 : big ? 2.2 : b.kind === "house" ? 1.2 : 1.35,
          h: industrial ? 2.2 : big ? 3.0 : 1.95,
          sill: f === 0 ? 0.9 : 0.95,
          room: room.id,
          arched: (big || (grand && f === b.floors - 1 && hb < 0.5)),
          blinds: hash01(room.id, k, 5) < 0.45,
          lamp: hash01(room.id, k, 6) < 0.3,
          shop: false,
        });
      }
    }
    walls.push({ a, b: c, normal: normals[i]!, front, windows });
  }

  // door at the front-door position along the front edge
  const fw = walls[frontIdx]!;
  const doorPt: [number, number] = [na.x + (nb.x - na.x) * b.frontT, na.y + (nb.y - na.y) * b.frontT];
  const along = (p: [number, number]) => {
    const dx = fw.b[0] - fw.a[0], dy = fw.b[1] - fw.a[1];
    const len = Math.hypot(dx, dy);
    return Math.max(1.2, Math.min(len - 1.2, ((p[0] - fw.a[0]) * dx + (p[1] - fw.a[1]) * dy) / len));
  };
  const doorS = along(doorPt);
  // keep windows clear of the door
  fw.windows = fw.windows.filter((w) => w.floor > 0 || Math.abs(w.s - doorS) > w.w / 2 + 1.1);

  const frontLen = Math.hypot(fw.b[0] - fw.a[0], fw.b[1] - fw.a[1]);
  const awningColors: RGB[] = [[120, 46, 44], [52, 76, 66], [140, 112, 76], [64, 62, 92], [150, 140, 120]];
  const awning = (b.kind === "shop" || b.kind === "diner" || b.kind === "pawnshop" || (b.kind === "bar" && hb < 0.4))
    ? { wall: frontIdx, s0: 0.8, s1: frontLen - 0.8, color: awningColors[Math.floor(hash01(b.id, 21) * awningColors.length)]! }
    : null;
  const neonText = businessName ? signText(businessName, b.kind) : null;
  const neon = NEON_KINDS.has(b.kind) && neonText
    ? { wall: frontIdx, s: Math.min(frontLen - 1.5, doorS + 3.2), text: neonText, color: hash01(b.id, 31) < 0.62 ? PALETTE.neonRed : PALETTE.neonCyan, blade: b.floors >= 3 }
    : null;

  const base = industrial ? ([62, 58, 54] as RGB) : MATERIALS[Math.floor(hash01(b.id, 1) * MATERIALS.length)]!;
  const trim: RGB = [base[0] * 0.72, base[1] * 0.72, base[2] * 0.75];
  const w = b.x1 - b.x0, d = b.y1 - b.y0;
  const chimneys: [number, number][] = [];
  const vents: [number, number][] = [];
  const nCh = b.kind === "house" ? 2 : industrial ? 2 : 1 + Math.floor(hash01(b.id, 41) * 3);
  for (let k = 0; k < nCh; k++) chimneys.push([b.x0 + w * (0.2 + 0.6 * hash01(b.id, k, 42)), b.y0 + d * (0.2 + 0.6 * hash01(b.id, k, 43))]);
  if (b.floors >= 2) vents.push([b.x0 + w * (0.25 + 0.5 * hash01(b.id, 44)), b.y0 + d * (0.25 + 0.5 * hash01(b.id, 45))]);
  if (b.floors >= 3 && hash01(b.id, 46) < 0.6) vents.push([b.x0 + w * (0.15 + 0.7 * hash01(b.id, 47)), b.y0 + d * (0.15 + 0.7 * hash01(b.id, 48))]);
  return {
    b, height: h, walls, base, trim,
    door: { wall: frontIdx, s: doorS },
    awning, neon,
    waterTower: b.floors >= 4 && hash01(b.id, 51) < 0.45,
    chimneys, vents,
    cornice: b.floors >= 2,
  };
}

function signText(name: string, kind: string): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9& ']/g, "").split(/\s+/).filter((w) => w && !["THE", "AND", "OF"].includes(w));
  if (kind === "hotel") return "HOTEL";
  if (kind === "diner") return words.includes("DINER") ? "DINER" : (words[0] ?? "EATS").slice(0, 7);
  if (kind === "club") return (words[0] ?? "CLUB").slice(0, 7);
  return words.find((w) => w.length >= 3 && w !== "BAR" && w !== "TAVERN" && w !== "LOUNGE")?.slice(0, 7) ?? "BAR";
}
