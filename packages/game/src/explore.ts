import type { City, RoomType } from "@loose-ends/sim";

/**
 * Walking the city as the detective. A street front is the run of buildings on one side
 * of one straight street, in order, with the buildings across the road behind; a
 * building is entered through a room with a street door; and a room is left through the
 * simulation's own doors. Nothing here is invented: every exit is a real door.
 */

export interface FrontPlot { building: number; s0: number; s1: number; setback: number }

export interface Frontage {
  street: number;
  horizontal: boolean;
  /** The street line's fixed coordinate (y for a horizontal street, x for a vertical one). */
  c: number;
  /** Which side of the line this building stands: +1 for larger y (or x), -1 for smaller. */
  side: 1 | -1;
  near: FrontPlot[];
  far: FrontPlot[];
}

export function frontageOf(city: City, buildingId: number): Frontage {
  const b = city.buildings[buildingId]!;
  const e = city.edges[b.frontEdge]!;
  const a = city.nodes[e.a]!, z = city.nodes[e.b]!;
  const horizontal = Math.abs(a.y - z.y) < 1e-6;
  const c = horizontal ? a.y : a.x;
  const mid = (o: { x0: number; x1: number; y0: number; y1: number }) => (horizontal ? (o.y0 + o.y1) / 2 : (o.x0 + o.x1) / 2);
  const side: 1 | -1 = mid(b) >= c ? 1 : -1;

  const near: FrontPlot[] = [];
  const far: FrontPlot[] = [];
  const cands = city.buildings
    .filter((o) => {
      const oe = city.edges[o.frontEdge]!;
      const oa = city.nodes[oe.a]!, ob = city.nodes[oe.b]!;
      const oh = Math.abs(oa.y - ob.y) < 1e-6;
      return o.street === b.street && oh === horizontal && (horizontal ? oa.y : oa.x) === c;
    })
    .map((o) => ({
      building: o.id,
      s0: horizontal ? o.x0 : o.y0,
      s1: horizontal ? o.x1 : o.y1,
      setback: horizontal ? Math.min(Math.abs(o.y0 - c), Math.abs(o.y1 - c)) : Math.min(Math.abs(o.x0 - c), Math.abs(o.x1 - c)),
      side: mid(o) >= c ? 1 : -1,
    }))
    // this building first, then the nearest to the street, ties by id
    .sort((p, q) => (p.building === buildingId ? -1 : q.building === buildingId ? 1 : p.setback - q.setback || p.building - q.building));
  for (const p of cands) {
    const list = p.side === side ? near : far;
    if (list.some((k) => p.s0 < k.s1 - 1e-6 && p.s1 > k.s0 + 1e-6)) continue;
    list.push({ building: p.building, s0: p.s0, s1: p.s1, setback: p.setback });
  }
  const bySpan = (p: FrontPlot, q: FrontPlot) => p.s0 - q.s0 || p.building - q.building;
  near.sort(bySpan);
  far.sort(bySpan);
  return { street: b.street, horizontal, c, side, near, far };
}

/** The room you walk into from the street: one with a street door, ground floor first. */
export function entranceOf(city: City, buildingId: number): number {
  const b = city.buildings[buildingId]!;
  let best = -1, bestKey = Infinity;
  for (const r of b.rooms) {
    const room = city.rooms[r]!;
    if (!room.doors.some((d) => city.doors[d]!.exterior)) continue;
    const key = Math.abs(room.floor) * 10000 + r;
    if (key < bestKey) (bestKey = key), (best = r);
  }
  return best >= 0 ? best : b.rooms[0]!;
}

export interface Exit { door: number; to: number; label: string }

const ROOM_NAMES: Partial<Record<RoomType, string>> = {
  frontdesk: "Front Desk", barroom: "Bar Room", shopfloor: "Shop Floor", backroom: "Back Room", storeroom: "Storeroom",
  diningroom: "Dining Room", dancefloor: "Dance Floor", workfloor: "Work Floor", loading: "Loading Bay", squadroom: "Squad Room",
  interview: "Interview Room", ticketoffice: "Ticket Office", baggage: "Baggage Room", waiting: "Waiting Room",
  bankhall: "Banking Hall", newsroom: "Newsroom", pressroom: "Press Hall", living: "Living Room", guestroom: "Guest Room",
  lockers: "Locker Room", records: "Records Room", switchboard: "Switchboard Room", equipment: "Equipment Room",
};

export function roomName(type: RoomType): string {
  return ROOM_NAMES[type] ?? type[0]!.toUpperCase() + type.slice(1);
}

/** One exit per door of the room, labelled by where it goes. */
export function exitsOf(city: City, roomId: number): Exit[] {
  const room = city.rooms[roomId]!;
  const street = city.streets[city.buildings[room.building]!.street]!.name;
  return room.doors.map((id) => {
    const d = city.doors[id]!;
    if (d.exterior) return { door: id, to: -1, label: `Out to ${street}` };
    const to = d.from === roomId ? d.to : d.from;
    const other = city.rooms[to]!;
    const name = roomName(other.type);
    const label = other.floor > room.floor ? `Up the stairs to the ${name}`
      : other.floor < room.floor ? `Down the stairs to the ${name}`
      : `Through to the ${name}`;
    return { door: id, to, label };
  });
}

export const WALK_SPEED = 1.4; // metres per second; hurrying doubles it

export interface Walker { x: number; facing: 1 | -1; phase: number; moving: boolean }

/** One step of walking: dir is -1, 0 or 1; the walker stops at min and max. */
export function walk(w: Walker, dir: number, hurry: boolean, dt: number, min: number, max: number, pace = 1): Walker {
  if (dir === 0) return { ...w, moving: false };
  const v = WALK_SPEED * pace * (hurry ? 2 : 1) * Math.sign(dir);
  const x = Math.max(min, Math.min(max, w.x + v * dt));
  const moved = Math.abs(x - w.x);
  return { x, facing: dir > 0 ? 1 : -1, phase: w.phase + moved / (0.75 * Math.sqrt(pace)), moving: moved > 0 };
}
