import type { City, Room, RoomType, World } from "@loose-ends/sim";
import { hash01 } from "@loose-ends/render";

/**
 * Side-on room layouts (build guide step 27, pulled forward): every room of the city laid
 * out from its type, its windows and doors, and its household's or business's means.
 * Positions are metres along the back wall; furniture stands in three depth rows. Looks
 * vary by hashing ids, never by simulation randomness, and nothing here changes the world.
 */

export type Row = "back" | "mid" | "front";
export type Means = "poor" | "modest" | "comfortable" | "rich";

export type FurnKind =
  | "bed" | "nightstand" | "wardrobe" | "dresser" | "chair" | "armchair" | "sofa" | "sidetable"
  | "radio" | "bookcase" | "coffeetable" | "stove" | "sink" | "icebox" | "table" | "tub" | "basin"
  | "toilet" | "stairs" | "coatrack" | "mailboxes" | "bench" | "desk" | "deskchair" | "filing"
  | "counter" | "shelves" | "register" | "crates" | "barrels" | "bar" | "stool" | "roundtable"
  | "piano" | "booth" | "machine" | "workbench" | "switchboard" | "vaultdoor" | "lockers" | "press"
  | "cell" | "plant" | "radiator" | "suitcase" | "keyboard" | "grille" | "stage" | "trunk";

export type DecorKind = "picture" | "mirror" | "clock" | "calendar" | "shelf" | "bottles" | "noticeboard" | "cupboard" | "keys" | "poster" | "files";

export interface Furn { kind: FurnKind; x: number; w: number; h: number; row: Row; variant: number }
export interface Opening { kind: "window" | "door"; x: number; w: number; z0: number; z1: number; door?: number }
export interface Decor { kind: DecorKind; x: number; w: number; z0: number; z1: number; variant: number }
export interface Seat { x: number; row: Row; kind: "chair" | "stool" | "sofa" | "bed" | "desk" | "bench"; facing: 1 | -1; furn: number }
export interface Spot { x: number; row: Row; facing: 1 | -1 }

export interface RoomLayout {
  room: number;
  type: RoomType;
  width: number;
  height: number;
  means: Means;
  wall: { kind: "paper" | "plaster" | "panel" | "tile" | "brick" | "concrete"; color: [number, number, number]; pattern: number; worn: number };
  floor: "boards" | "tile" | "concrete" | "carpet";
  openings: Opening[];
  furniture: Furn[];
  decor: Decor[];
  lamps: { x: number; kind: "bulb" | "shade" | "chandelier" | "industrial" | "globe" }[];
  seats: Seat[];
  workSpots: Spot[];
  /** How lived-in and untidy, 0–1, from the occupants' habits. */
  clutter: number;
}

interface ItemSpec { kind: FurnKind; w: number; h: number; row: Row; need?: boolean; chance?: number; min?: Means; count?: number }

const MEANS_RANK: Record<Means, number> = { poor: 0, modest: 1, comfortable: 2, rich: 3 };

const BASE_WIDTH: Partial<Record<RoomType, number>> = {
  bedroom: 4.4, guestroom: 4.6, living: 5.8, parlor: 6, kitchen: 4, bathroom: 3, hall: 3.6, landing: 3.6,
  stairs: 3.6, lobby: 6, office: 6, reception: 6, records: 5, shopfloor: 9, backroom: 5, storeroom: 5,
  storage: 6, cellar: 6, loading: 8, barroom: 12, diningroom: 10, dancefloor: 12, frontdesk: 8,
  workfloor: 12, squadroom: 10, interview: 4.4, cells: 7, switchboard: 7, equipment: 6, bankhall: 10,
  vault: 5, newsroom: 9, pressroom: 9, archive: 6, concourse: 14, ticketoffice: 6, platform: 14,
  baggage: 7, waiting: 8, lockers: 5,
};

const S = (kind: FurnKind, w: number, h: number, row: Row, o: Partial<ItemSpec> = {}): ItemSpec => ({ kind, w, h, row, ...o });

/** Furniture for each room type, essentials first (need: always placed). */
const CATALOGUE: Partial<Record<RoomType, ItemSpec[]>> = {
  bedroom: [S("bed", 2.05, 1.05, "back", { need: true }), S("nightstand", 0.5, 0.62, "back"), S("wardrobe", 1.1, 1.95, "back"), S("dresser", 1.0, 0.9, "back", { chance: 0.7 }), S("radiator", 0.9, 0.7, "back", { chance: 0.6 }), S("chair", 0.48, 0.95, "mid", { chance: 0.6 }), S("suitcase", 0.7, 0.45, "front", { chance: 0.25 })],
  guestroom: [S("bed", 2.05, 1.05, "back", { need: true }), S("nightstand", 0.5, 0.62, "back"), S("dresser", 1.0, 0.9, "back"), S("radiator", 0.9, 0.7, "back"), S("chair", 0.48, 0.95, "mid"), S("suitcase", 0.7, 0.45, "front", { chance: 0.5 })],
  living: [S("sofa", 2.0, 0.9, "back", { need: true }), S("sidetable", 0.5, 0.6, "back"), S("radio", 0.6, 1.0, "back", { chance: 0.75 }), S("bookcase", 1.0, 1.9, "back", { min: "modest", chance: 0.7 }), S("radiator", 0.9, 0.7, "back", { chance: 0.6 }), S("coffeetable", 1.0, 0.45, "mid"), S("armchair", 0.95, 1.0, "front", { count: 2 }), S("plant", 0.5, 1.2, "back", { min: "comfortable" })],
  parlor: [S("sofa", 2.0, 0.9, "back", { need: true }), S("sidetable", 0.5, 0.6, "back"), S("bookcase", 1.0, 1.9, "back"), S("radio", 0.6, 1.0, "back"), S("piano", 1.5, 1.3, "back", { min: "comfortable", chance: 0.5 }), S("coffeetable", 1.0, 0.45, "mid"), S("armchair", 0.95, 1.0, "front", { count: 2 }), S("plant", 0.5, 1.2, "back")],
  kitchen: [S("stove", 0.8, 0.9, "back", { need: true }), S("sink", 1.3, 0.9, "back", { need: true }), S("icebox", 0.7, 1.5, "back"), S("radiator", 0.8, 0.7, "back", { chance: 0.4 }), S("table", 1.2, 0.76, "mid", { need: true }), S("chair", 0.48, 0.95, "front", { count: 2 })],
  bathroom: [S("tub", 1.6, 0.6, "back", { need: true }), S("basin", 0.6, 0.85, "back", { need: true }), S("toilet", 0.5, 0.8, "back")],
  hall: [S("stairs", 2.6, 2.8, "back", { need: true }), S("coatrack", 0.5, 1.8, "back"), S("bench", 1.1, 0.5, "mid", { chance: 0.5 })],
  landing: [S("stairs", 2.6, 2.8, "back", { need: true }), S("radiator", 0.8, 0.7, "back", { chance: 0.5 }), S("plant", 0.5, 1.1, "back", { chance: 0.3 })],
  stairs: [S("stairs", 2.6, 2.8, "back", { need: true }), S("mailboxes", 0.9, 1.0, "back", { chance: 0.6 })],
  lobby: [S("stairs", 2.6, 2.8, "back", { need: true }), S("mailboxes", 1.2, 1.0, "back", { need: true }), S("bench", 1.3, 0.5, "mid"), S("plant", 0.5, 1.3, "back")],
  office: [S("desk", 1.6, 0.78, "mid", { need: true }), S("deskchair", 0.55, 1.0, "mid"), S("filing", 0.6, 1.4, "back", { count: 2 }), S("coatrack", 0.5, 1.8, "back"), S("bookcase", 1.0, 1.9, "back", { min: "comfortable" }), S("chair", 0.48, 0.95, "front"), S("plant", 0.5, 1.2, "back", { chance: 0.4 })],
  reception: [S("counter", 2.6, 1.05, "mid", { need: true }), S("bench", 1.4, 0.5, "front"), S("filing", 0.6, 1.4, "back", { count: 2 }), S("plant", 0.5, 1.3, "back"), S("coatrack", 0.5, 1.8, "back")],
  records: [S("filing", 0.6, 1.4, "back", { count: 4, need: true }), S("shelves", 1.4, 2.1, "back", { count: 2 }), S("desk", 1.4, 0.78, "mid"), S("deskchair", 0.55, 1.0, "mid")],
  archive: [S("shelves", 1.4, 2.2, "back", { count: 3, need: true }), S("filing", 0.6, 1.4, "back", { count: 2 }), S("table", 1.6, 0.76, "mid"), S("chair", 0.48, 0.95, "front")],
  shopfloor: [S("shelves", 1.6, 2.1, "back", { count: 3, need: true }), S("counter", 3.0, 1.0, "mid", { need: true }), S("register", 0.5, 1.3, "mid"), S("crates", 0.9, 0.8, "front", { chance: 0.5 })],
  backroom: [S("shelves", 1.4, 2.0, "back", { count: 2 }), S("table", 1.4, 0.76, "mid", { need: true }), S("chair", 0.48, 0.95, "front", { count: 2 }), S("crates", 0.9, 0.8, "back")],
  storeroom: [S("shelves", 1.4, 2.0, "back", { count: 2, need: true }), S("crates", 0.9, 0.8, "mid", { count: 2 }), S("barrels", 0.7, 0.95, "front")],
  storage: [S("shelves", 1.4, 2.0, "back", { count: 2, need: true }), S("crates", 0.9, 0.8, "mid", { count: 3 }), S("trunk", 1.0, 0.6, "front")],
  cellar: [S("barrels", 0.7, 0.95, "back", { count: 4, need: true }), S("crates", 0.9, 0.8, "mid", { count: 2 }), S("shelves", 1.4, 2.0, "back")],
  loading: [S("crates", 0.9, 0.8, "back", { count: 4, need: true }), S("barrels", 0.7, 0.95, "mid", { count: 2 }), S("workbench", 1.8, 0.9, "back")],
  barroom: [S("bar", 4.6, 1.1, "mid", { need: true }), S("shelves", 2.4, 2.2, "back", { need: true }), S("stool", 0.42, 0.78, "front", { count: 4 }), S("roundtable", 0.9, 0.74, "front", { count: 2 }), S("booth", 1.9, 1.15, "back"), S("piano", 1.5, 1.3, "back", { chance: 0.4 })],
  diningroom: [S("counter", 3.6, 1.05, "mid", { need: true }), S("shelves", 1.8, 1.8, "back"), S("stool", 0.42, 0.78, "front", { count: 4 }), S("booth", 1.9, 1.15, "back", { count: 2 })],
  dancefloor: [S("stage", 4.0, 0.9, "back", { need: true }), S("piano", 1.5, 1.3, "back"), S("roundtable", 0.9, 0.74, "front", { count: 4 }), S("bar", 3.0, 1.1, "mid")],
  frontdesk: [S("counter", 3.2, 1.05, "mid", { need: true }), S("keyboard", 1.4, 1.2, "back", { need: true }), S("bench", 1.4, 0.5, "front"), S("plant", 0.5, 1.4, "back", { count: 2 }), S("armchair", 0.95, 1.0, "front")],
  workfloor: [S("machine", 1.8, 1.6, "back", { count: 3, need: true }), S("workbench", 2.0, 0.9, "mid", { count: 2 }), S("crates", 0.9, 0.8, "front")],
  squadroom: [S("desk", 1.5, 0.78, "mid", { count: 3, need: true }), S("deskchair", 0.55, 1.0, "front", { count: 3 }), S("filing", 0.6, 1.4, "back", { count: 3 }), S("coatrack", 0.5, 1.8, "back")],
  interview: [S("table", 1.3, 0.76, "mid", { need: true }), S("chair", 0.48, 0.95, "front", { count: 2 })],
  cells: [S("cell", 2.2, 2.4, "back", { count: 2, need: true }), S("bench", 1.2, 0.5, "mid")],
  switchboard: [S("switchboard", 4.4, 1.7, "back", { need: true }), S("deskchair", 0.55, 1.0, "mid", { count: 3 }), S("filing", 0.6, 1.4, "back")],
  equipment: [S("machine", 1.8, 1.8, "back", { count: 2, need: true }), S("workbench", 2.0, 0.9, "mid")],
  bankhall: [S("grille", 4.6, 2.1, "mid", { need: true }), S("bench", 1.6, 0.5, "front"), S("plant", 0.5, 1.4, "back", { count: 2 }), S("desk", 1.5, 0.78, "back")],
  vault: [S("vaultdoor", 2.0, 2.3, "back", { need: true }), S("shelves", 1.4, 2.0, "back")],
  newsroom: [S("desk", 1.5, 0.78, "mid", { count: 3, need: true }), S("deskchair", 0.55, 1.0, "front", { count: 3 }), S("filing", 0.6, 1.4, "back", { count: 2 })],
  pressroom: [S("press", 3.4, 2.2, "back", { need: true }), S("workbench", 2.0, 0.9, "mid"), S("crates", 0.9, 0.8, "front", { count: 2 })],
  concourse: [S("bench", 2.0, 0.5, "mid", { count: 3, need: true }), S("plant", 0.5, 1.4, "back", { count: 2 })],
  waiting: [S("bench", 2.0, 0.5, "mid", { count: 3, need: true }), S("radiator", 1.0, 0.7, "back")],
  platform: [S("bench", 2.0, 0.5, "mid", { count: 3, need: true }), S("trunk", 1.0, 0.6, "front")],
  ticketoffice: [S("counter", 3.0, 1.05, "mid", { need: true }), S("filing", 0.6, 1.4, "back", { count: 2 }), S("deskchair", 0.55, 1.0, "back")],
  baggage: [S("shelves", 1.6, 2.0, "back", { count: 2, need: true }), S("trunk", 1.0, 0.6, "mid", { count: 3 }), S("counter", 2.4, 1.05, "front")],
  lockers: [S("lockers", 2.4, 2.0, "back", { need: true }), S("bench", 1.6, 0.5, "mid")],
};

const DECOR: Partial<Record<RoomType, DecorKind[]>> = {
  bedroom: ["picture", "mirror", "calendar", "shelf"], guestroom: ["picture", "mirror"], living: ["picture", "clock", "picture", "shelf"],
  parlor: ["picture", "clock", "mirror", "picture"], kitchen: ["cupboard", "calendar", "clock", "shelf"], bathroom: ["mirror", "shelf"],
  hall: ["picture", "mirror"], landing: ["picture"], lobby: ["noticeboard", "clock"], office: ["files", "calendar", "clock", "picture"],
  reception: ["clock", "picture"], records: ["clock"], shopfloor: ["poster", "clock"], backroom: ["calendar", "shelf"],
  barroom: ["bottles", "mirror", "poster", "clock"], diningroom: ["poster", "clock", "poster"], dancefloor: ["poster"], frontdesk: ["clock", "picture"],
  squadroom: ["noticeboard", "clock", "poster"], interview: ["clock"], newsroom: ["clock", "noticeboard", "calendar"], workfloor: ["clock", "noticeboard"],
  switchboard: ["clock"], bankhall: ["clock", "picture"], concourse: ["clock", "poster"], waiting: ["clock", "poster"], ticketoffice: ["clock", "noticeboard"],
};

const DECOR_SIZE: Record<DecorKind, [number, number]> = {
  picture: [0.8, 0.6], mirror: [0.55, 0.8], clock: [0.38, 0.38], calendar: [0.5, 0.65], shelf: [1.0, 0.45], bottles: [2.2, 0.9],
  noticeboard: [1.2, 0.85], cupboard: [1.3, 0.7], keys: [1.2, 0.8], poster: [0.6, 0.85], files: [0.7, 0.5],
};

const SEATS: Partial<Record<FurnKind, Seat["kind"]>> = { chair: "chair", armchair: "chair", sofa: "sofa", stool: "stool", deskchair: "desk", bench: "bench", booth: "bench", bed: "bed" };

/** What a household or business can afford: the grade of the furniture and walls. */
export function meansOf(world: World, room: Room): Means {
  const city = world.city;
  const unit = city.units[room.unit]!;
  if (unit.kind === "dwelling") {
    const hh = world.pop.households.find((h) => h.home === unit.id);
    return hh ? hh.wealthClass : "modest";
  }
  const kind = city.buildings[room.building]!.kind;
  if (kind === "bank" || kind === "hotel" || kind === "exchange") return "rich";
  if (kind === "office" || kind === "club" || kind === "newspaper" || kind === "police") return "comfortable";
  if (kind === "warehouse" || kind === "factory" || kind === "pawnshop") return "poor";
  return hash01(unit.id, 61) < 0.5 ? "modest" : "comfortable";
}

/** Untidiness from the household's habits: impulsive, unobservant people leave things about. */
export function clutterOf(world: World, room: Room): number {
  const unit = world.city.units[room.unit]!;
  if (unit.kind !== "dwelling") return 0.25;
  const hh = world.pop.households.find((h) => h.home === unit.id);
  if (!hh || !hh.members.length) return 0.1;
  let k = 0;
  for (const m of hh.members) {
    const t = world.pop.people[m]!.traits;
    k += (t.impulsiveness + (1 - t.observance)) / 2;
  }
  return Math.max(0, Math.min(1, k / hh.members.length));
}

export function layoutRoom(world: World, roomId: number): RoomLayout {
  // widen the room a metre at a time until every essential piece fits
  for (let extra = 0; ; extra += 1) {
    const L = tryLayout(world, roomId, extra);
    if (L || extra >= 20) return L ?? tryLayout(world, roomId, extra, true)!;
  }
}

function tryLayout(world: World, roomId: number, extra: number, force = false): RoomLayout | null {
  const city: City = world.city;
  const room = city.rooms[roomId]!;
  const means = meansOf(world, room);
  const rank = MEANS_RANK[means];
  const clutter = clutterOf(world, room);
  const h = (n: number) => hash01(roomId, n);
  const specs = (CATALOGUE[room.type] ?? [S("crates", 0.9, 0.8, "back")]).flatMap((s) => {
    if (s.min && rank < MEANS_RANK[s.min]) return [];
    return Array.from({ length: s.count ?? 1 }, () => s);
  });

  // width: enough for the openings and the essentials along the back wall
  const nWin = room.windows, nDoor = room.doors.length;
  const backNeed = specs.filter((s) => s.row === "back" && s.need).reduce((a, s) => a + s.w + 0.2, 0);
  const midNeed = specs.filter((s) => s.row !== "back" && s.need).reduce((a, s) => a + s.w + 0.3, 0);
  const width = extra + Math.max((BASE_WIDTH[room.type] ?? 5) + (rank - 1) * 0.4, nWin * 1.55 + nDoor * 1.35 + 0.8, backNeed + nDoor * 1.3 + 0.6, midNeed + 0.6);
  const big = ["barroom", "diningroom", "dancefloor", "concourse", "platform", "bankhall", "workfloor", "lobby", "frontdesk"].includes(room.type);
  const height = big ? 3.8 : room.type === "cellar" || room.type === "vault" ? 2.5 : 3.0;

  // openings spread evenly: doors at the ends, windows between
  const openings: Opening[] = [];
  const n = nWin + nDoor;
  const order: ("door" | "window")[] = [];
  let left = 0, right = n - 1;
  const slots: ("door" | "window")[] = new Array(n);
  for (let d = 0; d < nDoor; d++) {
    if (d % 2 === 0) slots[left++] = "door";
    else slots[right--] = "door";
  }
  for (let i = 0; i < n; i++) if (!slots[i]) slots[i] = "window";
  order.push(...slots);
  // on a retry, keep a stretch of wall clear for the tall essentials (a staircase, a
  // wardrobe-height piece) and spread the openings over the rest
  const reserve = extra > 0 ? specs.filter((s) => s.need && (s.row === "back" ? s.h > 0.9 : s.h >= 0.8)).reduce((a, s) => a + s.w + 0.3, 0) : 0;
  if (n && !force && (width - reserve) / n < 1.3) return null;
  let doorIdx = 0;
  for (let i = 0; i < n; i++) {
    const x = reserve + ((width - reserve) * (i + 0.5)) / n;
    if (order[i] === "door") openings.push({ kind: "door", x, w: 0.95, z0: 0, z1: 2.15, door: room.doors[doorIdx++] });
    else openings.push({ kind: "window", x, w: Math.min(1.3, (width - reserve) / n - 0.25), z0: 0.85, z1: Math.min(height - 0.45, 2.45) });
  }

  // furniture, row by row; essentials first
  const furniture: Furn[] = [];
  const free = (row: Row, x0: number, x1: number) => furniture.every((f) => f.row !== row || x1 + 0.08 <= f.x - f.w / 2 || x0 - 0.08 >= f.x + f.w / 2);
  const clearOf = (s: ItemSpec, x0: number, x1: number) => openings.every((o) => {
    const ox0 = o.x - o.w / 2, ox1 = o.x + o.w / 2;
    const overlap = x1 > ox0 - 0.1 && x0 < ox1 + 0.1;
    if (!overlap) return true;
    if (o.kind === "door") return s.row === "front" || (s.row === "mid" && s.h < 0.8);
    return s.row !== "back" || s.h <= 0.9;
  });
  // nothing tall stands in front of a bed's pillow end, so a sleeper can be seen
  const clearOfBeds = (s: ItemSpec, x0: number, x1: number) => s.row === "back" || s.h <= 0.5 || furniture.every((f) => f.kind !== "bed" || x1 <= f.x - f.w / 2 || x0 >= f.x - f.w / 2 + 0.8);
  const fromRight = h(1) < 0.5;
  const ordered = [...specs.filter((s) => s.need), ...specs.filter((s) => !s.need)];
  for (let k = 0; k < ordered.length; k++) {
    const s = ordered[k]!;
    if (!s.need && s.chance !== undefined && h(100 + k) >= s.chance) continue;
    // stools line up along the bar or counter they belong to
    // and the bottle shelves stand behind the bar, when there is wall for them
    const counter = s.kind === "stool" || (s.kind === "shelves" && (room.type === "barroom" || room.type === "diningroom")) ? furniture.find((f) => f.kind === "bar" || f.kind === "counter") : undefined;
    let placed = false;
    for (const attach of counter ? (s.kind === "stool" ? [true] : [true, false]) : [false]) {
      if (placed) break;
      const c = attach ? counter : undefined;
      const lo = c ? Math.max(0.1, c.x - c.w / 2 - (s.kind === "shelves" ? 0.4 : -0.1)) : 0.1;
      const hi = c ? Math.min(width - 0.1, c.x + c.w / 2 + (s.kind === "shelves" ? 0.4 : -0.1)) : width - 0.1;
      const span = hi - lo - s.w;
      if (span < 0) continue;
      // try positions in a scattered but fixed order
      const tries = Math.max(1, Math.floor(span / 0.1));
      const start = c ? Math.floor(tries / 2) : Math.floor(h(200 + k) * tries);
    for (let j = 0; j <= tries; j++) {
      const t = c ? (s.kind === "stool" ? j : (start + (j % 2 ? -1 : 1) * Math.ceil(j / 2) + (tries + 1) * 4) % (tries + 1)) : (start + (fromRight ? -j : j) + (tries + 1) * 4) % (tries + 1);
      const x = lo + s.w / 2 + (span * t) / tries;
      const x0 = x - s.w / 2, x1 = x + s.w / 2;
      if (free(s.row, x0, x1) && clearOf(s, x0, x1) && clearOfBeds(s, x0, x1)) {
        furniture.push({ kind: s.kind, x, w: s.w, h: s.h, row: s.row, variant: h(300 + k) });
        placed = true;
        break;
      }
    }
    }
    if (!placed && s.need && !force && !furniture.some((f) => f.kind === s.kind)) return null;
  }

  // wall decoration: above the back row, clear of openings and tall furniture
  const decor: Decor[] = [];
  const wants = DECOR[room.type] ?? [];
  for (let k = 0; k < wants.length; k++) {
    const kind = wants[k]!;
    if (kind === "calendar" && rank >= 3) continue;
    const [dw, dh] = DECOR_SIZE[kind];
    const z0 = kind === "clock" ? height - 0.9 : kind === "bottles" ? 1.25 : kind === "cupboard" ? 1.55 : kind === "shelf" ? 1.7 : 1.35;
    const z1 = z0 + dh;
    if (z1 > height - 0.15) continue;
    const span = width - dw - 0.3;
    if (span < 0) continue;
    const tries = Math.floor(span / 0.1);
    const start = Math.floor(h(400 + k) * (tries + 1));
    for (let j = 0; j <= tries; j++) {
      const x = 0.15 + dw / 2 + (span * ((start + j) % (tries + 1))) / Math.max(1, tries);
      const x0 = x - dw / 2, x1 = x + dw / 2;
      const hitsOpening = openings.some((o) => x1 > o.x - o.w / 2 - 0.15 && x0 < o.x + o.w / 2 + 0.15 && z0 < o.z1 + 0.15);
      const hitsFurn = furniture.some((f) => f.row === "back" && x1 > f.x - f.w / 2 && x0 < f.x + f.w / 2 && (f.h > z0 - 0.05 || (kind === "bottles" ? f.kind !== "shelves" && f.kind !== "bar" : false)));
      const hitsDecor = decor.some((d) => x1 + 0.12 > d.x - d.w / 2 && x0 - 0.12 < d.x + d.w / 2 && z1 > d.z0 && z0 < d.z1);
      if (!hitsOpening && !hitsFurn && !hitsDecor) {
        decor.push({ kind, x, w: dw, z0, z1, variant: h(500 + k) });
        break;
      }
    }
  }

  // lamps across the ceiling
  const lampKind: RoomLayout["lamps"][number]["kind"] =
    ["workfloor", "loading", "storage", "cellar", "storeroom", "pressroom", "equipment", "platform"].includes(room.type) ? "industrial"
      : ["barroom", "diningroom", "dancefloor"].includes(room.type) ? "shade"
        : rank >= 3 && !["bathroom", "kitchen"].includes(room.type) ? "chandelier"
          : rank === 0 ? "bulb" : ["office", "squadroom", "newsroom", "records", "bankhall"].includes(room.type) ? "globe" : "shade";
  const nl = Math.max(1, Math.round(width / 4.5));
  const lamps = Array.from({ length: nl }, (_, i) => ({ x: (width * (i + 0.5)) / nl, kind: lampKind }));

  // where people can sit, lie or work
  const seats: Seat[] = [];
  const workSpots: Spot[] = [];
  furniture.forEach((f, i) => {
    const sk = SEATS[f.kind];
    if (sk === "sofa") (seats.push({ x: f.x - f.w * 0.25, row: f.row, kind: "sofa", facing: 1, furn: i }), seats.push({ x: f.x + f.w * 0.25, row: f.row, kind: "sofa", facing: -1, furn: i }));
    else if (sk === "bed") (seats.push({ x: f.x - f.w * 0.1, row: f.row, kind: "bed", facing: 1, furn: i }), seats.push({ x: f.x + f.w * 0.2, row: f.row, kind: "bed", facing: 1, furn: i }));
    else if (sk === "bench") (seats.push({ x: f.x - f.w * 0.25, row: f.row, kind: "bench", facing: 1, furn: i }), seats.push({ x: f.x + f.w * 0.25, row: f.row, kind: "bench", facing: -1, furn: i }));
    else if (sk) seats.push({ x: f.x, row: f.row, kind: sk, facing: hash01(roomId, i, 7) < 0.5 ? 1 : -1, furn: i });
    if (f.kind === "table" || f.kind === "roundtable") {
      // chairs pulled up either side of a table
      seats.push({ x: f.x - f.w / 2 - 0.15, row: f.row, kind: "chair", facing: 1, furn: i }, { x: f.x + f.w / 2 + 0.15, row: f.row, kind: "chair", facing: -1, furn: i });
    }
    if (f.kind === "bar" || f.kind === "counter" || f.kind === "grille") {
      const n2 = Math.max(1, Math.floor(f.w / 1.6));
      for (let k = 0; k < n2; k++) workSpots.push({ x: f.x - f.w / 2 + (f.w * (k + 0.5)) / n2, row: "back", facing: 1 });
    }
    if (f.kind === "desk") seats.push({ x: f.x, row: f.row, kind: "desk", facing: 1, furn: i });
    if (["machine", "workbench", "switchboard", "press", "stove", "sink", "register", "keyboard"].includes(f.kind)) workSpots.push({ x: f.x, row: f.row === "back" ? "mid" : f.row, facing: 1 });
  });

  const wallKind: RoomLayout["wall"]["kind"] =
    ["cellar", "loading", "storage", "workfloor", "pressroom", "equipment", "cells"].includes(room.type) ? "brick"
      : ["bathroom", "kitchen"].includes(room.type) ? "tile"
        : ["vault", "platform", "lockers", "storeroom"].includes(room.type) ? "concrete"
          : rank >= 2 && ["office", "parlor", "barroom", "bankhall", "frontdesk", "reception", "squadroom", "interview"].includes(room.type) ? "panel"
            : rank >= 1 || ["bedroom", "living", "guestroom", "hall", "landing"].includes(room.type) ? "paper" : "plaster";
  const papers: [number, number, number][] = [[96, 84, 70], [78, 86, 80], [92, 76, 72], [70, 78, 92], [104, 96, 78], [86, 70, 60]];
  const color = wallKind === "brick" ? [92, 62, 52] as [number, number, number] : wallKind === "tile" ? [150, 156, 150] as [number, number, number] : wallKind === "concrete" ? [96, 98, 100] as [number, number, number] : wallKind === "panel" ? [84, 60, 44] as [number, number, number] : papers[Math.floor(h(9) * papers.length)]!;
  const floor: RoomLayout["floor"] = ["bathroom", "kitchen", "lobby", "bankhall", "concourse", "diningroom"].includes(room.type) ? "tile"
    : ["cellar", "loading", "storage", "workfloor", "pressroom", "platform", "vault", "cells", "equipment"].includes(room.type) ? "concrete"
      : rank >= 2 && ["bedroom", "living", "parlor", "guestroom", "office"].includes(room.type) ? "carpet" : "boards";
  for (const s of seats) s.x = Math.max(0.25, Math.min(width - 0.25, s.x));
  return {
    room: roomId, type: room.type, width, height, means,
    wall: { kind: wallKind, color, pattern: Math.floor(h(10) * 4), worn: rank === 0 ? 0.5 + clutter * 0.5 : rank === 1 ? clutter * 0.3 : 0 },
    floor, openings, furniture, decor, lamps, seats, workSpots, clutter,
  };
}

export type Pose = { person: number; kind: "stand" | "sit" | "lie" | "work"; x: number; row: Row; facing: 1 | -1 };

/**
 * Where each person the simulation puts in the room appears: in bed when asleep, behind
 * the counter or at the desk when working here, seated or standing otherwise. Everyone in
 * the room gets exactly one place; no one else is drawn.
 */
export function posePeople(world: World, layout: RoomLayout): Pose[] {
  const ids = [...world.life.peopleIn(layout.room)].sort((a, b) => a - b);
  const room = world.city.rooms[layout.room]!;
  const takenSeat = new Set<number>(), takenSpot = new Set<number>();
  const poses: Pose[] = [];
  const standAt: number[] = [];
  const pickSeat = (kinds: Seat["kind"][]): Seat | null => {
    for (const kind of kinds) {
      for (let i = 0; i < layout.seats.length; i++) {
        const s = layout.seats[i]!;
        if (s.kind === kind && !takenSeat.has(i)) {
          takenSeat.add(i);
          return s;
        }
      }
    }
    return null;
  };
  for (const p of ids) {
    const act = world.life.activityOf(p);
    const person = world.pop.people[p]!;
    const worksHere = act === "work" && person.job?.unit === room.unit;
    if (act === "sleep") {
      const s = pickSeat(["bed", "sofa", "bench", "chair"]);
      if (s) {
        poses.push({ person: p, kind: s.kind === "bed" || s.kind === "sofa" || s.kind === "bench" ? "lie" : "sit", x: s.x, row: s.row, facing: s.facing });
        continue;
      }
    }
    if (worksHere) {
      const i = layout.workSpots.findIndex((_, k) => !takenSpot.has(k));
      if (i >= 0) {
        takenSpot.add(i);
        const w = layout.workSpots[i]!;
        poses.push({ person: p, kind: "work", x: w.x, row: w.row, facing: w.facing });
        continue;
      }
      const s = pickSeat(["desk", "chair", "stool"]);
      if (s) {
        poses.push({ person: p, kind: "sit", x: s.x, row: s.row, facing: s.facing });
        continue;
      }
    }
    if (act !== "work" || !worksHere) {
      const pref: Seat["kind"][] = act === "bar" || act === "club" ? ["stool", "chair", "bench", "sofa"] : act === "meal" ? ["chair", "stool", "bench", "sofa"] : ["sofa", "chair", "bench", "stool", "desk"];
      // half of the waking people in a public room stand, so not everyone is seated
      const stands = act !== "sleep" && hash01(p, layout.room, 3) < (["barroom", "dancefloor", "lobby", "concourse", "platform", "shopfloor"].includes(layout.type) ? 0.45 : 0.25);
      const s = stands ? null : pickSeat(pref);
      if (s) {
        poses.push({ person: p, kind: "sit", x: s.x, row: s.row, facing: s.facing });
        continue;
      }
    }
    // stand in a free stretch of floor: not in front of furniture in that row, not on top of anyone
    let x = layout.width * (0.2 + 0.6 * hash01(p, 5));
    let row: Row = hash01(p, 6) < 0.5 ? "front" : "mid";
    const blocked = (x: number, row: Row) => standAt.some((o) => Math.abs(o - x) < 0.6) || layout.furniture.some((f) => f.row === row && Math.abs(f.x - x) < f.w / 2 + 0.25);
    for (let k = 0; k < 80 && blocked(x, row); k++) {
      x = 0.4 + ((x + 0.37) % Math.max(0.1, layout.width - 0.8));
      if (k === 40) row = row === "front" ? "mid" : "front";
    }
    standAt.push(x);
    poses.push({ person: p, kind: "stand", x, row, facing: hash01(p, 8) < 0.5 ? 1 : -1 });
  }
  return poses;
}
