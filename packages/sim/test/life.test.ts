import { describe, expect, it } from "vitest";
import {
  createWorld,
  runWorld,
  dayOfWeek,
  isPublicRoom,
  isOpenAt,
  keysOf,
  TICKS_PER_DAY,
  TICK_MINUTES,
  type World,
  type LogEvent,
} from "@loose-ends/sim";

const DAYS = 60;

/**
 * Rebuild everyone's whereabouts from the log alone. Returns, per person, a list of
 * [tick, room] segments where room -1 means "out on the streets".
 */
function replayLocations(w: World) {
  const n = w.pop.people.length;
  const where = new Array<number>(n).fill(0);
  const segs: [number, number, number][][] = Array.from({ length: n }, () => []);
  // everyone starts the world asleep at home
  for (const p of w.pop.people) {
    const first = w.log.all().find((e) => e.kind === "init" && e.people[0] === p.id);
    const room = first ? Number(first.place.slice(5)) : -2;
    where[p.id] = room;
    segs[p.id]!.push([0, room, -1]);
  }
  const errors: string[] = [];
  const moveTo = (e: LogEvent, p: number, room: number) => {
    where[p] = room;
    segs[p]!.push([e.tick, room, e.id]);
  };
  for (const e of w.log.all()) {
    const p = e.people[0]!;
    switch (e.kind) {
      case "depart":
        // you leave from a room, or from a door you were turned away at
        if (where[p]! < 0 && where[p] !== -3) errors.push(`#${e.id} ${p} departs while already out`);
        moveTo(e, p, -1);
        break;
      case "turned_away":
        if (where[p] !== -1) errors.push(`#${e.id} ${p} turned away without travelling`);
        moveTo(e, p, -3);
        break;
      case "arrive":
        if (where[p] !== -1) errors.push(`#${e.id} ${p} arrives without having left (at ${where[p]})`);
        moveTo(e, p, Number(e.place.slice(5)));
        break;
      case "sleep":
      case "wake":
      case "move": {
        const room = Number(e.place.slice(5));
        const from = where[p]!;
        if (from < 0) errors.push(`#${e.id} ${p} ${e.kind} while out`);
        else if (w.city.rooms[from]!.building !== w.city.rooms[room]!.building) errors.push(`#${e.id} ${p} ${e.kind} jumps buildings`);
        moveTo(e, p, room);
        break;
      }
    }
  }
  return { segs, errors };
}

/** Where a person was just before log event `id`. */
function roomBefore(segs: [number, number, number][], id: number): number {
  let r = segs[0]![1];
  for (const s of segs) {
    if (s[2] >= id) break;
    r = s[1];
  }
  return r;
}

function roomAt(segs: [number, number, number][], tick: number): number {
  let lo = 0, hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segs[mid]![0] <= tick) lo = mid;
    else hi = mid - 1;
  }
  return segs[lo]![1];
}

let shared: World | undefined;
const world = () => (shared ??= runWorld(3, DAYS));

describe("daily life", () => {
  it(`simulates ${DAYS} days in under 3 seconds`, () => {
    createWorld(5); // warm up
    const t0 = performance.now();
    const w = runWorld(5, DAYS);
    const ms = performance.now() - t0;
    console.log(`60 days: ${ms.toFixed(0)} ms, ${w.log.length} events`);
    expect(ms).toBeLessThan(3000);
  });

  it("replays to the identical world hash", () => {
    const a = runWorld(8, 10).hash();
    const b = runWorld(8, 10).hash();
    expect(a).toBe(b);
    expect(runWorld(9, 10).hash()).not.toBe(a);
  });

  it("every trip departs, travels for real time along real streets, and arrives", () => {
    const w = world();
    const open = new Map<number, LogEvent>();
    for (const e of w.log.all()) {
      const p = e.people[0]!;
      if (e.kind === "depart") {
        expect(open.has(p), `#${e.id}`).toBe(false);
        open.set(p, e);
        const route = e.data!.route as readonly number[];
        for (let i = 1; i < route.length; i++) {
          const a = route[i - 1]!, b = route[i]!;
          expect(w.city.edges.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a)), `#${e.id} route`).toBe(true);
        }
        expect(["walk", "tram", "car"]).toContain(e.data!.mode);
        expect(e.data!.eta as number).toBeGreaterThan(e.tick);
      } else if (e.kind === "arrive" || e.kind === "turned_away") {
        const d = open.get(p);
        expect(d, `#${e.id} arrive without depart`).toBeDefined();
        expect(e.tick, `#${e.id}`).toBe(d!.data!.eta);
        open.delete(p);
      }
    }
  });

  it("no one is ever in two places, and the live tracker agrees with the log", () => {
    const w = world();
    const { segs, errors } = replayLocations(w);
    expect(errors.slice(0, 5)).toEqual([]);
    const now = w.tick - 1;
    for (const p of w.pop.people) {
      expect(roomAt(segs[p.id]!, now), `person ${p.id}`).toBe(w.life.roomOf(p.id));
    }
  });

  it("no one is ever inside a building without a key, a host, or open doors", () => {
    const w = world();
    const { segs } = replayLocations(w);
    const keys = w.pop.people.map((p) => keysOf(w.pop, w.city, p.id));
    const bad: string[] = [];
    // check every hour of the 60 days
    for (let t = 0; t < w.tick; t += 12) {
      const occupants = new Map<number, number[]>(); // unit -> people
      const rooms = w.pop.people.map((p) => roomAt(segs[p.id]!, t));
      rooms.forEach((r, p) => {
        if (r >= 0) {
          const u = w.city.rooms[r]!.unit;
          (occupants.get(u) ?? occupants.set(u, []).get(u)!).push(p);
        }
      });
      rooms.forEach((r, p) => {
        if (r < 0) return;
        const room = w.city.rooms[r]!;
        const k = keys[p]!;
        if (k.units.has(room.unit)) return;
        if (isPublicRoom(room.type) && isOpenAt(w.pop, w.city, room.unit, t)) return;
        const host = occupants.get(room.unit)!.some((q) => keys[q]!.units.has(room.unit));
        if (host && k.buildings.has(room.building)) return; // a neighbour let in by a host
        if (host && w.city.units[room.unit]!.kind === "dwelling") return;
        bad.push(`tick ${t}: ${p} in room ${r} (${room.type}) of building ${room.building}`);
      });
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it("records meetings when people share a place", () => {
    const w = world();
    const meets = [...w.log.ofKind("meet")];
    expect(meets.length).toBeGreaterThan(1000);
    const { segs } = replayLocations(w);
    for (const e of meets.slice(0, 500)) {
      // the arriver (first) is in the room; the others were there already
      for (const p of e.people.slice(1)) expect(roomBefore(segs[p]!, e.id), `#${e.id} ${p}`).toBe(Number(e.place.slice(5)));
      expect(roomBefore(segs[e.people[0]!]!, e.id + 1)).toBe(Number(e.place.slice(5)));
    }
  });

  it("routines differ between weekdays and weekends", () => {
    const w = world();
    const { segs } = replayLocations(w);
    // people who work only Monday to Friday, on a shift that covers 11 a.m.
    const workers = w.pop.people.filter((p) => p.job && p.job.shift.days === 31 && p.job.shift.start <= 10 * 60 + 30 && p.job.shift.end >= 11 * 60 + 30);
    let wdWork = 0, wdN = 0, weWork = 0, weN = 0;
    const barRooms = new Set(w.city.rooms.filter((r) => r.type === "barroom" || r.type === "dancefloor").map((r) => r.id));
    let wdBar = 0, weBar = 0, wdDays = 0, weDays = 0;
    for (let day = 0; day < DAYS; day++) {
      const weekend = dayOfWeek(day) >= 5;
      weekend ? weDays++ : wdDays++;
      const noon = day * TICKS_PER_DAY + (11 * 60) / TICK_MINUTES;
      for (const p of workers) {
        const r = roomAt(segs[p.id]!, noon);
        const atWork = r >= 0 && w.city.rooms[r]!.unit === p.job!.unit;
        if (weekend) (weN++, atWork && weWork++);
        else (wdN++, atWork && wdWork++);
      }
      const ten = day * TICKS_PER_DAY + (22 * 60) / TICK_MINUTES;
      for (const p of w.pop.people) {
        const r = roomAt(segs[p.id]!, ten);
        if (r >= 0 && barRooms.has(r)) weekend ? weBar++ : wdBar++;
      }
    }
    const wd = wdWork / wdN, we = weWork / weN;
    console.log(`weekday-only workers at work at 11:00: weekdays ${(wd * 100).toFixed(0)}%, weekends ${(we * 100).toFixed(0)}%`);
    console.log(`people in bars at 22:00: weekdays ${(wdBar / wdDays).toFixed(1)}, weekends ${(weBar / weDays).toFixed(1)}`);
    expect(wd).toBeGreaterThan(0.8);
    expect(we).toBeLessThan(0.05);
    expect(weBar / weDays).toBeGreaterThan((wdBar / wdDays) * 1.2);
  });

  it("people sleep at home most nights and go out for errands, meals and visits", () => {
    const w = world();
    const kinds = new Map<string, number>();
    for (const e of w.log.ofKind("depart")) kinds.set(String(e.data!.purpose), (kinds.get(String(e.data!.purpose)) ?? 0) + 1);
    for (const k of ["work", "home", "meal", "errand", "bar", "visit", "stroll"]) expect(kinds.get(k) ?? 0, k).toBeGreaterThan(50);
    const { segs } = replayLocations(w);
    let home = 0, total = 0;
    for (let day = 1; day < DAYS; day++) {
      const t = day * TICKS_PER_DAY + (4 * 60) / TICK_MINUTES;
      for (const p of w.pop.people) {
        if (p.job && (p.job.shift.end > 24 * 60 + 4 * 60 || p.job.shift.start >= 20 * 60 || p.job.shift.start < 5 * 60)) continue;
        const r = roomAt(segs[p.id]!, t);
        total++;
        if (r >= 0 && w.city.rooms[r]!.unit === p.home) home++;
      }
    }
    expect(home / total).toBeGreaterThan(0.95);
  });

  it("travel modes are used and walking takes realistic time", () => {
    const w = world();
    const modes = new Map<string, number>();
    for (const e of w.log.ofKind("depart")) {
      const m = String(e.data!.mode);
      modes.set(m, (modes.get(m) ?? 0) + 1);
      if (m === "walk" && e.data!.purpose !== "stroll") {
        const minutes = ((e.data!.eta as number) - e.tick) * TICK_MINUTES;
        const metres = e.data!.metres as number;
        // 1.0-1.4 m/s, rounded up to whole ticks
        expect(minutes, `#${e.id}`).toBeGreaterThanOrEqual(metres / 1.45 / 60 - 0.01);
        expect(minutes, `#${e.id}`).toBeLessThanOrEqual(metres / 0.95 / 60 + TICK_MINUTES);
      }
    }
    for (const m of ["walk", "tram", "car"]) expect(modes.get(m) ?? 0, m).toBeGreaterThan(20);
  });
});
