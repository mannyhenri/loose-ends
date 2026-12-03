import { dayBit, dayOfWeek, isMarketDay, isPayday, isWeekend } from "./calendar";
import {
  adjacency, buildingDistance, shortestPath, streetDistances,
  type BuildingKind, type City, type RoomType,
} from "./city";
import type { Hasher } from "./hash";
import type { Business, Person, Population } from "./people";
import { Rng } from "./rng";
import { dayOf, TICK_MINUTES, TICKS_PER_DAY, TICKS_PER_HOUR, type Tick } from "./time";
import type { SimEvent, System, World } from "./world";

// ---------------------------------------------------------------------------
// Access rules (shared with tests)

const PUBLIC_ROOMS = new Set<RoomType>([
  "shopfloor", "barroom", "diningroom", "dancefloor", "lobby", "concourse", "waiting", "platform", "bankhall",
]);
export const isPublicRoom = (t: RoomType): boolean => PUBLIC_ROOMS.has(t);

export interface Keys { buildings: Set<number>; units: Set<number> }

/** Keys a person carries: home, workplace, and (for lords and crew) the front. */
export function keysOf(pop: Population, city: City, id: number): Keys {
  const p = pop.people[id]!;
  const buildings = new Set<number>();
  const units = new Set<number>();
  const addBuilding = (b: number) => {
    buildings.add(b);
    for (const u of city.buildings[b]!.units) if (city.units[u]!.kind === "common") units.add(u);
  };
  addBuilding(p.homeBuilding);
  units.add(p.home);
  if (p.job) {
    addBuilding(p.job.building);
    units.add(p.job.unit);
  }
  const lordId = p.role === "lord" ? p.id : p.role === "crew" ? p.lord : null;
  const lord = lordId === null ? undefined : pop.lords.find((l) => l.person === lordId);
  if (lord) {
    const f = pop.businesses[lord.front]!;
    addBuilding(f.building);
    units.add(f.unit);
  }
  return { buildings, units };
}

const bizIndex = new WeakMap<Population, { byUnit: Map<number, Business>; byBuilding: Map<number, Business[]> }>();
function index(pop: Population) {
  let x = bizIndex.get(pop);
  if (!x) {
    const byUnit = new Map<number, Business>();
    const byBuilding = new Map<number, Business[]>();
    for (const b of pop.businesses) {
      byUnit.set(b.unit, b);
      (byBuilding.get(b.building) ?? byBuilding.set(b.building, []).get(b.building)!).push(b);
    }
    x = { byUnit, byBuilding };
    bizIndex.set(pop, x);
  }
  return x;
}

/** Whether a business is open (by its hours, and it has staff) at a tick. */
export function businessOpen(b: Business, t: Tick): boolean {
  if (b.staff.length === 0) return false;
  const m = t * TICK_MINUTES;
  const day = Math.floor(m / 1440);
  for (const d of [day - 1, day]) {
    if (d < 0 || !(b.open.days & dayBit(d))) continue;
    const s = d * 1440 + b.open.start, e = d * 1440 + b.open.end;
    if (m >= s && m < e) return true;
  }
  return false;
}

/** Whether the public may be in a unit at a tick: its business, or any in its building, is open. */
export function isOpenAt(pop: Population, city: City, unit: number, t: Tick): boolean {
  const { byUnit, byBuilding } = index(pop);
  const own = byUnit.get(unit);
  if (own) return businessOpen(own, t);
  if (city.units[unit]!.kind === "common") {
    return (byBuilding.get(city.units[unit]!.building) ?? []).some((b) => businessOpen(b, t));
  }
  return false;
}

// ---------------------------------------------------------------------------

export type Activity = "sleep" | "home" | "work" | "meal" | "errand" | "bar" | "club" | "visit" | "stroll" | "front";
export type Mode = "walk" | "tram" | "car";

interface Profile {
  keys: Keys;
  hub: number;
  bed: number;
  workRoom: number;
  hasCar: boolean;
  walk: number; // m/s
  wakeMin: number; // usual waking minute on a weekday
  bedMin: number; // usual bedtime minute (may exceed 1440)
  bars: number[]; // business ids
  clubs: number[];
  diners: number[];
  errands: number[];
  visits: number[]; // person ids
  front: number; // room id or -1
  umbrella: boolean;
}

interface Trip {
  to: number; // room
  purpose: Activity;
  until: Tick;
  visitHostUnit: number;
}

/** Ways the weather (step 5) bends behaviour. Defaults: always fair. */
export interface WeatherHooks {
  /** 0 (dry) .. 1 (downpour) at a tick. */
  rain(t: Tick): number;
}

export class Life implements System {
  readonly name = "life";
  private w!: World;
  private city!: City;
  private pop!: Population;
  private loc!: Int32Array; // room, -1 travelling, -3 at a door
  private at!: Int32Array; // building last stood in (for doors)
  private activity: Activity[] = [];
  private until!: Int32Array;
  private gen!: Int32Array;
  private trips: (Trip | null)[] = [];
  private rngs: Rng[] = [];
  private prof: Profile[] = [];
  private roomPeople: Set<number>[] = [];
  private household!: Int32Array;
  weather: WeatherHooks = { rain: () => 0 };
  /** Listeners for other systems (umbrellas, traces...). */
  onDepart: ((p: number, t: Tick, mode: Mode, purpose: Activity) => void)[] = [];

  ownsUmbrella(p: number): boolean {
    return this.prof[p]!.umbrella;
  }
  roomOf(p: number): number {
    return this.loc[p]!;
  }
  activityOf(p: number): Activity {
    return this.activity[p]!;
  }
  peopleIn(room: number): ReadonlySet<number> {
    return this.roomPeople[room] ?? EMPTY;
  }

  init(world: World): void {
    this.w = world;
    this.city = world.city;
    this.pop = world.pop;
    world.life = this;
    const n = this.pop.people.length;
    this.loc = new Int32Array(n);
    this.at = new Int32Array(n);
    this.until = new Int32Array(n);
    this.gen = new Int32Array(n);
    this.household = new Int32Array(n);
    this.roomPeople = this.city.rooms.map(() => new Set<number>());
    if (world.weather) {
      const ws = world.weather;
      this.weather = { rain: (t) => ws.at(t).rain / 100 };
    }
    const root = world.rng.fork("life");
    for (const p of this.pop.people) {
      this.rngs.push(root.fork(`p${p.id}`));
      this.prof.push(this.makeProfile(p));
      this.household[p.id] = p.household;
    }
    for (const p of this.pop.people) {
      const bed = this.prof[p.id]!.bed;
      this.loc[p.id] = bed;
      this.at[p.id] = p.homeBuilding;
      this.activity.push("sleep");
      this.trips.push(null);
      this.roomPeople[bed]!.add(p.id);
      world.log.append({ tick: 0, kind: "init", place: `room:${bed}`, people: [p.id] });
    }
    for (const p of this.pop.people) this.scheduleDecide(p.id, 0);
  }

  handlers = {
    "life:decide": (w: World, ev: SimEvent) => {
      const p = ev.p as number;
      if (ev.gen !== this.gen[p]) return; // superseded
      this.decide(p, w.tick);
    },
    "life:arrive": (w: World, ev: SimEvent) => this.arrive(ev.p as number, w.tick),
  };

  hashInto(h: Hasher): void {
    for (let i = 0; i < this.loc.length; i++) h.int(this.loc[i]!).int(this.until[i]!).str(this.activity[i]!);
  }

  // -------------------------------------------------------------------------
  // Profiles

  private makeProfile(p: Person): Profile {
    const city = this.city;
    const rng = new Rng(`${this.w.seed}/profile/${p.id}`);
    const unitRooms = (u: number) => city.units[u]!.rooms.map((r) => city.rooms[r]!);
    const home = unitRooms(p.home);
    const hub = (home.find((r) => r.type === "living" || r.type === "parlor") ?? home.find((r) => r.type === "hall") ?? home[0]!).id;
    const beds = home.filter((r) => r.type === "bedroom");
    const hh = this.pop.households[p.household]!;
    const idx = hh.members.indexOf(p.id);
    const bed = beds.length ? beds[Math.min(idx, beds.length - 1) % beds.length]!.id : hub;
    let workRoom = -1;
    if (p.job) {
      const rs = unitRooms(p.job.unit).filter((r) => !["storeroom", "cellar", "vault", "stairs", "landing", "cells"].includes(r.type));
      workRoom = (rs[p.id % rs.length] ?? unitRooms(p.job.unit)[0]!).id;
    }
    const near = (kinds: BuildingKind[], k: number) =>
      this.pop.businesses
        .filter((b) => kinds.includes(b.kind) && b.staff.length > 0)
        .map((b) => [b.id, buildingDistance(city, p.homeBuilding, b.building) * (0.7 + rng.float() * 0.6)] as const)
        .sort((a, b) => a[1] - b[1] || a[0] - b[0])
        .slice(0, k)
        .map(([id]) => id);
    const visits = this.pop.relationships
      .filter((r) => (r.a === p.id || r.b === p.id) && (r.kind === "friend" || r.kind === "family" || r.kind === "lover" || r.kind === "crew"))
      .map((r) => (r.a === p.id ? r.b : r.a))
      .filter((q) => this.pop.people[q]!.household !== p.household);
    let front = -1;
    const lordId = p.role === "lord" ? p.id : p.role === "crew" ? p.lord : null;
    if (lordId !== null) {
      const lord = this.pop.lords.find((l) => l.person === lordId)!;
      const f = this.pop.businesses[lord.front]!;
      const rs = unitRooms(f.unit);
      front = (rs.find((r) => r.type === "backroom") ?? rs[0]!).id;
    }
    const early = p.traits.nerve > 60 ? -20 : 0;
    return {
      keys: keysOf(this.pop, city, p.id),
      hub, bed, workRoom,
      hasCar: p.role === "lord" || (p.age >= 21 && rng.chance(p.wealthClass === "rich" ? 0.85 : p.wealthClass === "comfortable" ? 0.4 : p.wealthClass === "modest" ? 0.1 : 0.02)),
      walk: p.age >= 65 ? 1.05 : p.age < 12 ? 1.15 : 1.3,
      wakeMin: (p.age < 12 ? 7 * 60 : 6 * 60 + 30) + rng.int(0, 6) * 15 + early,
      bedMin: p.age < 10 ? 20 * 60 + rng.int(0, 4) * 15 : p.age < 16 ? 21 * 60 + rng.int(0, 4) * 15 : 22 * 60 + rng.int(0, 7) * 15 + Math.round(p.traits.sociability / 2),
      bars: p.age >= 21 ? near(["bar"], 4) : [],
      clubs: p.age >= 21 && p.age <= 55 ? near(["club"], 2) : [],
      diners: p.age >= 14 ? near(["diner", "hotel"], 3) : [],
      errands: p.age >= 14 ? near(["shop", "pawnshop", "bank", "station"], 6) : [],
      visits,
      front,
      umbrella: p.role === "lord" || (p.age >= 14 ? rng.chance(0.85) : p.age >= 8 ? rng.chance(0.4) : false),
    };
  }

  // -------------------------------------------------------------------------
  // Decisions

  private scheduleDecide(p: number, t: Tick): void {
    this.gen[p]!++;
    this.w.schedule(t, { kind: "life:decide", p, gen: this.gen[p] });
  }

  /** The shift (start, end ticks) in progress or next to come, if any. */
  private nextShift(p: Person, t: Tick): [Tick, Tick] | null {
    if (!p.job) return null;
    const s = p.job.shift;
    const day = dayOf(t);
    for (let d = day - 1; d <= day + 2; d++) {
      if (d < 0 || !(s.days & dayBit(d))) continue;
      const a = d * TICKS_PER_DAY + Math.floor(s.start / TICK_MINUTES);
      const b = d * TICKS_PER_DAY + Math.ceil(s.end / TICK_MINUTES);
      if (b > t) return [a, b];
    }
    return null;
  }

  private lastShiftEnd(p: Person, t: Tick): Tick {
    if (!p.job) return -1;
    const s = p.job.shift;
    const day = dayOf(t);
    let best = -1;
    for (let d = day - 2; d <= day; d++) {
      if (d < 0 || !(s.days & dayBit(d))) continue;
      const b = d * TICKS_PER_DAY + Math.ceil(s.end / TICK_MINUTES);
      if (b <= t) best = Math.max(best, b);
    }
    return best;
  }

  /** Bedtime and wake ticks for the night that contains or follows t. */
  private night(p: Person, t: Tick): [Tick, Tick] {
    const pr = this.prof[p.id]!;
    const day = dayOf(t);
    for (let d = day - 1; d <= day; d++) {
      const late = dayOfWeek(d) === 4 || dayOfWeek(d) === 5 ? 60 : 0; // Friday and Saturday nights
      const bed = d * TICKS_PER_DAY + Math.floor((pr.bedMin + (p.age >= 16 ? late : 0)) / TICK_MINUTES);
      const lie = isWeekend(d + 1) ? 75 : 0;
      const wake = (d + 1) * TICKS_PER_DAY + Math.floor((pr.wakeMin + lie) / TICK_MINUTES);
      if (wake > t) return [bed, wake];
    }
    return [t, t + 1];
  }

  private decide(p: number, t: Tick): void {
    if (this.loc[p] === -1) return; // travelling; arrival decides
    const person = this.pop.people[p]!;
    let plan = this.choose(person, t);
    // A guest whose hosts have all gone must leave the home, whatever they had in mind.
    const cur = this.loc[p]!;
    if (cur >= 0) {
      const unit = this.city.rooms[cur]!.unit;
      const stranded = this.city.units[unit]!.kind === "dwelling" && !this.prof[p]!.keys.units.has(unit) && !this.keyholderIn(unit, p);
      if (stranded && (plan.to < 0 || this.city.rooms[plan.to]!.unit === unit || !this.mayEnter(p, plan.to, t, plan.visitHostUnit))) {
        const pr = this.prof[p]!;
        plan = { to: pr.hub, purpose: "home", until: Math.max(plan.until, t + 6), visitHostUnit: -1 };
      }
    }
    this.go(p, t, plan);
  }

  private choose(person: Person, t: Tick): Trip {
    const p = person.id;
    const pr = this.prof[p]!;
    const rng = this.rngs[p]!;
    const here = this.at[p]!;
    const homeTrip = (until: Tick, purpose: Activity = "home"): Trip => ({ to: purpose === "sleep" ? pr.bed : pr.hub, purpose, until, visitHostUnit: -1 });

    // 1. Work.
    const shift = this.nextShift(person, t);
    let freeUntil = Infinity;
    if (shift) {
      const [s, e] = shift;
      const commute = this.travelTicks(person, here, person.job!.building);
      if (t >= s || s - t <= commute + 1) return { to: pr.workRoom, purpose: "work", until: e, visitHostUnit: -1 };
      freeUntil = s - commute - 2;
    }

    // 2. Sleep: after a late shift, or in the usual night.
    const [bed, wake] = this.night(person, t);
    const lse = this.lastShiftEnd(person, t);
    const lateEnd = lse >= 0 && t - lse < 3 * TICKS_PER_HOUR && ((lse % TICKS_PER_DAY) >= 21 * TICKS_PER_HOUR || (lse % TICKS_PER_DAY) < 9 * TICKS_PER_HOUR);
    if (lateEnd) {
      const until = Math.min(freeUntil, Math.max(wake, lse + Math.round(7.5 * TICKS_PER_HOUR)));
      if (until - t > 6) return homeTrip(until, "sleep");
    }
    if (t >= bed && t < wake) return homeTrip(Math.min(wake, freeUntil), "sleep");

    // 3. Free time until bed or work.
    const limit = Math.min(freeUntil, bed);
    const avail = limit - t;
    if (avail < 6) return homeTrip(Math.max(t + 1, limit), "home");
    const tod = (t % TICKS_PER_DAY) * TICK_MINUTES;
    const day = dayOf(t);
    const dow = dayOfWeek(day);
    const weekend = dow >= 5;
    const rain = this.weather.rain(t);
    const outdoorDamp = 1 - 0.9 * rain; // heavy rain keeps people in
    const tr = person.traits;
    const adult = person.age >= 18;
    const kid = person.age < 12;

    type Option = [number, () => Trip | null];
    const opts: Option[] = [];
    const dur = (lo: number, hi: number) => Math.max(1, Math.round(rng.range(lo, hi) / TICK_MINUTES));
    const clip = (d: number, closeAt: Tick) => Math.min(t + d, limit, closeAt);
    const atBusiness = (ids: number[], purpose: Activity, lo: number, hi: number, roomType: RoomType[]): Trip | null => {
      if (!ids.length) return null;
      const order = rng.shuffle([...ids]);
      for (const id of order) {
        const b = this.pop.businesses[id]!;
        const eta = t + this.travelTicks(person, here, b.building);
        if (!businessOpen(b, eta) || !businessOpen(b, eta + 3)) continue;
        const close = this.closingTick(b, eta);
        const rooms = this.city.units[b.unit]!.rooms.filter((r) => roomType.includes(this.city.rooms[r]!.type));
        const room = rooms[0] ?? this.city.units[b.unit]!.rooms[0]!;
        const until = clip(eta - t + dur(lo, hi), close);
        if (until - eta < 2) continue;
        return { to: room, purpose, until, visitHostUnit: -1 };
      }
      return null;
    };

    opts.push([(kid ? 4 : 2.2) * (1 + 1.5 * rain), () => homeTrip(clip(dur(60, 180), Infinity))]);
    if (pr.front >= 0 && (tod >= 11 * 60 || tod < 2 * 60)) {
      opts.push([2.5, () => {
        const eta = t + this.travelTicks(person, here, this.city.rooms[pr.front]!.building);
        return { to: pr.front, purpose: "front", until: clip(eta - t + dur(60, 240), Infinity), visitHostUnit: -1 };
      }]);
    }
    const mealTime = (tod >= 11 * 60 + 30 && tod < 13 * 60 + 30) || (tod >= 17 * 60 + 30 && tod < 20 * 60 + 30) || (tod >= 7 * 60 && tod < 9 * 60);
    if (mealTime && !kid) opts.push([0.5 + person.wealth / 120, () => atBusiness(pr.diners, "meal", 30, 65, ["diningroom", "barroom"])]);
    const flush = isPayday(day, "weekly") || isPayday(day, "monthly") ? 1.3 : 1;
    if (tod >= 9 * 60 && tod < 18 * 60 && !kid) {
      const w = (dow === 5 ? 1.8 : dow === 6 ? 0.3 : 0.8) * (isMarketDay(day) ? 1.4 : 1) * flush * (0.3 + 0.7 * outdoorDamp);
      opts.push([w, () => atBusiness(pr.errands, "errand", 15, 40, ["shopfloor", "bankhall", "concourse"])]);
    }
    if (pr.bars.length && (tod >= 17 * 60 || tod < 60)) {
      const w = ((tr.sociability + tr.impulsiveness) / 260) * (dow >= 4 ? 2.4 : 1) * flush * (adult ? 1 : 0) * (0.6 + 0.4 * outdoorDamp);
      opts.push([w, () => atBusiness(pr.bars, "bar", 60, 180, ["barroom"])]);
    }
    if (pr.clubs.length && (tod >= 20 * 60 || tod < 120)) {
      opts.push([(tr.sociability / 120) * (dow >= 4 ? 2 : 0.6), () => atBusiness(pr.clubs, "club", 90, 210, ["dancefloor", "barroom"])]);
    }
    if (pr.visits.length && tod >= (kid ? 10 * 60 : 10 * 60) && tod < (kid ? 18 * 60 : 21 * 60 + 30)) {
      const w = (tr.sociability / 70) * (dow === 6 ? 2.2 : weekend ? 1.5 : 1) * (0.3 + 0.7 * outdoorDamp);
      opts.push([w, () => {
        const q = rng.pick(pr.visits);
        const other = this.pop.people[q]!;
        if (kid && other.age >= 14) return null;
        const prof = this.prof[q]!;
        const eta = t + this.travelTicks(person, here, other.homeBuilding);
        return { to: prof.hub, purpose: "visit", until: clip(eta - t + dur(50, 150), Infinity), visitHostUnit: other.home };
      }]);
    }
    if (tod >= 8 * 60 && tod < 21 * 60 && person.age >= 8) {
      opts.push([0.45 * outdoorDamp * outdoorDamp, () => ({ to: -1, purpose: "stroll", until: clip(dur(20, 50), Infinity), visitHostUnit: -1 })]);
    }

    for (let tries = 0; tries < 4 && opts.length; tries++) {
      const i = rng.weighted(opts.map((o) => o[0]));
      const trip = opts[i]![1]();
      if (trip && trip.until > t) return trip;
      opts.splice(i, 1);
    }
    return homeTrip(clip(dur(60, 120), Infinity));
  }

  private closingTick(b: Business, t: Tick): Tick {
    let c = t;
    while (c < t + 2 * TICKS_PER_DAY && businessOpen(b, c)) c++;
    return c;
  }

  // -------------------------------------------------------------------------
  // Movement

  private go(p: number, t: Tick, trip: Trip): void {
    const person = this.pop.people[p]!;
    const fromRoom = this.loc[p]!;
    if (trip.purpose === "stroll") {
      this.depart(p, t, trip, person);
      return;
    }
    const toB = this.city.rooms[trip.to]!.building;
    if (fromRoom >= 0 && this.city.rooms[fromRoom]!.building === toB) {
      if (fromRoom !== trip.to) {
        if (!this.mayEnter(p, trip.to, t, trip.visitHostUnit)) {
          // cannot get in (no host home): stay put a little and think again
          this.activity[p] = "home";
          this.until[p] = t + 3;
          this.scheduleDecide(p, t + 3);
          return;
        }
        const kind = trip.purpose === "sleep" ? "sleep" : this.activity[p] === "sleep" ? "wake" : "move";
        this.leaveRoom(p, t);
        this.enterRoom(p, trip.to, t, kind);
      }
      this.activity[p] = trip.purpose;
      this.until[p] = Math.max(t + 1, trip.until);
      this.scheduleDecide(p, this.until[p]!);
      return;
    }
    this.depart(p, t, trip, person);
  }

  private depart(p: number, t: Tick, trip: Trip, person: Person): void {
    const fromB = this.at[p]!;
    let route: number[], metres: number, mode: Mode, ticks: number;
    if (trip.purpose === "stroll") {
      ({ route, metres } = this.strollRoute(fromB, this.rngs[p]!));
      mode = "walk";
      // a stroll loops round the nearby streets and ends at home
      trip = { ...trip, to: this.prof[p]!.hub };
      const home = this.city.rooms[trip.to]!.building;
      if (home !== fromB) {
        const tail = this.route(fromB, home);
        route = [...route, ...tail.route.slice(route[route.length - 1] === tail.route[0] ? 1 : 0)];
        metres += tail.metres;
      }
      ticks = Math.max(1, Math.ceil(metres / (this.prof[p]!.walk * 0.85) / 60 / TICK_MINUTES));
    } else {
      const toB = this.city.rooms[trip.to]!.building;
      ({ route, metres } = this.route(fromB, toB));
      ({ mode, ticks } = this.travelMode(person, fromB, toB, metres, t));
    }
    const umbrella = mode !== "car" && this.weather.rain(t) > 0 && this.prof[p]!.umbrella;
    const fromPlace = this.loc[p]! >= 0 ? `room:${this.loc[p]}` : `bldg:${fromB}`;
    if (this.loc[p]! >= 0) this.leaveRoom(p, t);
    this.loc[p] = -1;
    const eta = t + ticks;
    this.activity[p] = trip.purpose;
    this.trips[p] = { ...trip, until: Math.max(trip.until, eta + 1) };
    this.until[p] = eta;
    this.w.log.append({
      tick: t, kind: "depart", place: fromPlace, people: [p],
      data: { to: trip.to, mode, route, eta, metres: Math.round(metres), purpose: trip.purpose, umbrella },
    });
    for (const f of this.onDepart) f(p, t, mode, trip.purpose);
    this.w.schedule(eta, { kind: "life:arrive", p });
  }

  private arrive(p: number, t: Tick): void {
    const trip = this.trips[p]!;
    this.trips[p] = null;
    const room = this.city.rooms[trip.to]!;
    this.at[p] = room.building;
    if (!this.mayEnter(p, trip.to, t, trip.visitHostUnit)) {
      this.loc[p] = -3;
      this.w.log.append({ tick: t, kind: "turned_away", place: `bldg:${room.building}`, people: [p], data: { room: trip.to } });
      this.activity[p] = "home";
      this.scheduleDecide(p, t);
      return;
    }
    this.enterRoom(p, trip.to, t, "arrive");
    this.until[p] = Math.max(t + 1, trip.until);
    this.scheduleDecide(p, this.until[p]!);
  }

  private mayEnter(p: number, roomId: number, t: Tick, hostUnit: number): boolean {
    const room = this.city.rooms[roomId]!;
    const keys = this.prof[p]!.keys;
    if (keys.units.has(room.unit)) return true;
    if (isPublicRoom(room.type) && isOpenAt(this.pop, this.city, room.unit, t)) return true;
    if (hostUnit >= 0 || this.city.units[room.unit]!.kind === "dwelling") return this.keyholderIn(room.unit, -1);
    return false;
  }

  private keyholderIn(unit: number, except: number): boolean {
    for (const r of this.city.units[unit]!.rooms)
      for (const q of this.roomPeople[r]!) if (q !== except && this.prof[q]!.keys.units.has(unit)) return true;
    return false;
  }

  private enterRoom(p: number, roomId: number, t: Tick, kind: "arrive" | "sleep" | "wake" | "move"): void {
    this.loc[p] = roomId;
    const room = this.city.rooms[roomId]!;
    this.at[p] = room.building;
    const occ = this.roomPeople[roomId]!;
    this.w.log.append({ tick: t, kind, place: `room:${roomId}`, people: [p] });
    if (occ.size > 0) {
      let stranger = false;
      for (const q of occ) if (this.household[q] !== this.household[p]) (stranger = true);
      if (stranger) this.w.log.append({ tick: t, kind: "meet", place: `room:${roomId}`, people: [p, ...occ] });
    }
    occ.add(p);
  }

  private leaveRoom(p: number, t: Tick): void {
    const roomId = this.loc[p]!;
    if (roomId < 0) return;
    this.roomPeople[roomId]!.delete(p);
    const unit = this.city.rooms[roomId]!.unit;
    // Guests leave a home when the last person with a key goes.
    if (this.city.units[unit]!.kind === "dwelling" && this.prof[p]!.keys.units.has(unit) && !this.keyholderIn(unit, p)) {
      for (const r of this.city.units[unit]!.rooms)
        for (const q of [...this.roomPeople[r]!]) {
          if (!this.prof[q]!.keys.units.has(unit)) {
            this.activity[q] = "home";
            this.until[q] = t;
            this.scheduleDecide(q, t);
          }
        }
    }
  }

  // -------------------------------------------------------------------------
  // Travel

  private route(fromB: number, toB: number): { route: number[]; metres: number } {
    const city = this.city;
    if (fromB === toB) {
      const e = city.edges[city.buildings[fromB]!.frontEdge]!;
      return { route: [e.a], metres: 0 };
    }
    const A = city.buildings[fromB]!, B = city.buildings[toB]!;
    const ea = city.edges[A.frontEdge]!, eb = city.edges[B.frontEdge]!;
    const d = streetDistances(city);
    let best: [number, number] = [ea.a, eb.a];
    let bestD = Infinity;
    for (const [na, da] of [[ea.a, A.frontT * ea.length], [ea.b, (1 - A.frontT) * ea.length]] as const)
      for (const [nb, db] of [[eb.a, B.frontT * eb.length], [eb.b, (1 - B.frontT) * eb.length]] as const) {
        const v = da + d(na, nb) + db;
        if (v < bestD) (bestD = v, (best = [na, nb]));
      }
    const metres = ea.id === eb.id ? Math.abs(A.frontT - B.frontT) * ea.length : bestD;
    return { route: ea.id === eb.id ? [ea.a, ea.b] : shortestPath(city, best[0], best[1]), metres: Math.max(metres, 15) };
  }

  private strollRoute(fromB: number, rng: Rng): { route: number[]; metres: number } {
    const city = this.city;
    const start = city.edges[city.buildings[fromB]!.frontEdge]!.a;
    const adj = adjacency(city);
    const route = [start];
    let cur = start;
    const steps = rng.int(2, 4);
    for (let i = 0; i < steps; i++) {
      const next = adj[cur]!;
      const step = next[rng.int(0, next.length - 1)]!;
      route.push(step.node);
      cur = step.node;
    }
    const back = shortestPath(city, cur, start).slice(1);
    route.push(...back);
    let metres = 0;
    const d = streetDistances(city);
    for (let i = 1; i < route.length; i++) metres += d(route[i - 1]!, route[i]!);
    return { route, metres: Math.max(metres, 100) };
  }

  private travelTicks(person: Person, fromB: number, toB: number, t?: Tick): number {
    if (fromB === toB) return 0;
    const m = buildingDistance(this.city, fromB, toB);
    return this.travelMode(person, fromB, toB, m, t ?? this.w.tick).ticks;
  }

  private travelMode(person: Person, fromB: number, toB: number, metres: number, t: Tick): { mode: Mode; ticks: number } {
    const pr = this.prof[person.id]!;
    const secWalk = metres / pr.walk;
    const toTicks = (sec: number) => Math.max(1, Math.ceil(sec / 60 / TICK_MINUTES));
    // In rain people drive or take the tram for shorter trips, and put up with a slower ride.
    const wet = this.weather.rain(t) >= 0.3;
    let mode: Mode = "walk", sec = secWalk;
    if (metres > (wet ? 300 : 700) && pr.hasCar) {
      const car = metres / 9 + 120;
      if (car < sec * (wet ? 1.5 : 1)) (mode = "car", sec = car);
    }
    if (metres > (wet ? 400 : 600) && mode === "walk" && person.age >= 10) {
      const tram = this.tramSeconds(fromB, toB, pr.walk);
      if (tram !== null && tram < sec * (wet ? 1.25 : 0.85)) (mode = "tram", sec = tram);
    }
    return { mode, ticks: toTicks(sec) };
  }

  private tramCache = new Map<string, number | null>();
  private tramSeconds(fromB: number, toB: number, walk: number): number | null {
    const key = `${fromB}-${toB}-${walk}`;
    const hit = this.tramCache.get(key);
    if (hit !== undefined) return hit;
    const city = this.city;
    const d = streetDistances(city);
    const door = (b: number) => {
      const e = city.edges[city.buildings[b]!.frontEdge]!;
      return e.a;
    };
    const a = door(fromB), b = door(toB);
    let best: number | null = null;
    for (const line of city.tramLines) {
      let sa = -1, sb = -1, da = Infinity, db = Infinity;
      for (const s of line.stops) {
        if (d(a, s) < da) (da = d(a, s), (sa = s));
        if (d(b, s) < db) (db = d(b, s), (sb = s));
      }
      if (sa === sb || da > 450 || db > 450) continue;
      const ia = line.nodes.indexOf(sa), ib = line.nodes.indexOf(sb);
      let ride = 0;
      for (let i = Math.min(ia, ib) + 1; i <= Math.max(ia, ib); i++) ride += d(line.nodes[i - 1]!, line.nodes[i]!);
      const sec = (da + db) / walk + 300 /* average wait */ + ride / 6;
      if (best === null || sec < best) best = sec;
    }
    this.tramCache.set(key, best);
    return best;
  }
}

const EMPTY: ReadonlySet<number> = new Set();

export function lifeSystem(): Life {
  return new Life();
}
