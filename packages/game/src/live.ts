import {
  buildingDoorPoint, createWorld, dayOf, skyLux, sunElevation, tickOfDay,
  TICK_MINUTES, TICKS_PER_HOUR, type Weather, type World,
} from "@loose-ends/sim";

/**
 * The running city shared by every screen: advances the simulation clock in real time
 * and keeps, for every traveller, the route they are on, so screens can place people
 * exactly where the simulation says they are. Read-only with respect to the sim.
 */

export interface Trip {
  person: number;
  t0: number;
  t1: number;
  pts: [number, number][];
  cum: number[];
  mode: "walk" | "tram" | "car";
  purpose: string;
  umbrella: boolean;
  fromB: number | null;
  toB: number;
}

export class LiveCity {
  world: World;
  /** Fractional simulation time in ticks. */
  time: number;
  /** Simulated ticks per real second. */
  speed = 1;
  paused = false;
  trips = new Map<number, Trip>();
  private logIdx = 0;
  private listeners: (() => void)[] = [];

  constructor(readonly seed: number, startTick?: number) {
    this.world = createWorld(seed);
    // open on the first rainy evening of the first fortnight, as soon as it is properly
    // dark (the mood of the references, while people are still heading home or out);
    // the world simply runs forward to that moment, nothing is staged
    if (startTick === undefined) startTick = firstRainyDusk(this.world);
    this.world.runUntil(startTick);
    this.time = startTick;
    this.consume();
  }

  /** Advance by real seconds. */
  step(dt: number): void {
    if (this.paused) return;
    this.advanceTo(this.time + this.speed * dt);
  }

  advanceTo(t: number): void {
    const before = this.world.tick;
    this.time = t;
    this.world.runUntil(Math.floor(t) + 1);
    this.consume();
    if (this.world.tick !== before) for (const l of this.listeners) l();
  }

  onTick(fn: () => void): void {
    this.listeners.push(fn);
  }

  get tick(): number {
    return this.world.tick;
  }

  weather(): Weather {
    return this.world.weather.at(this.world.tick);
  }

  /** Sky light in lux at the current fractional time (smooth between ticks). */
  sky(): number {
    const t = this.time;
    const minute = (t % 288) * TICK_MINUTES;
    return skyLux(sunElevation(dayOf(Math.floor(t)), minute), this.weather());
  }

  sunElevation(): number {
    const t = this.time;
    return sunElevation(dayOf(Math.floor(t)), (t % 288) * TICK_MINUTES);
  }

  /** How wet the ground is, 0–1, from the last few hours of rain. */
  wetness(): number {
    const h = Math.floor(this.world.tick / TICKS_PER_HOUR);
    let wet = 0;
    for (let k = 0; k <= 5; k++) {
      if (h - k < 0) break;
      const w = this.world.weather.at((h - k) * TICKS_PER_HOUR);
      wet = Math.max(wet, (w.rain > 0 ? 0.55 + w.rain / 220 : 0) * (1 - k * 0.16));
    }
    return Math.min(1, wet);
  }

  minuteOfDay(): number {
    return tickOfDay(this.world.tick) * TICK_MINUTES;
  }

  private consume(): void {
    const all = this.world.log.all();
    const city = this.world.city;
    for (; this.logIdx < all.length; this.logIdx++) {
      const e = all[this.logIdx]!;
      if (e.kind === "depart") {
        const d = e.data as { to: number; route: number[]; eta: number; mode: Trip["mode"]; purpose: string; umbrella?: boolean };
        const [k, id] = e.place.split(":");
        const fromB = k === "room" ? city.rooms[Number(id)]!.building : k === "bldg" ? Number(id) : null;
        const toB = city.rooms[d.to]!.building;
        const pts: [number, number][] = [];
        if (fromB !== null) pts.push(buildingDoorPoint(city, fromB));
        for (const n of d.route) pts.push([city.nodes[n]!.x, city.nodes[n]!.y]);
        pts.push(buildingDoorPoint(city, toB));
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
        const p = e.people[0]!;
        this.trips.set(p, { person: p, t0: e.tick, t1: d.eta, pts, cum, mode: d.mode, purpose: d.purpose, umbrella: !!d.umbrella, fromB, toB });
      } else if (e.kind === "arrive" || e.kind === "turned_away") {
        this.trips.delete(e.people[0]!);
      }
    }
  }

  /**
   * Where a traveller is now along their route: position, heading and distance walked
   * (for strides). Null when not travelling.
   */
  travelState(p: number): { x: number; y: number; dx: number; dy: number; walked: number; trip: Trip } | null {
    const trip = this.trips.get(p);
    if (!trip) return null;
    const f = Math.max(0, Math.min(1, (this.time - trip.t0) / Math.max(1, trip.t1 - trip.t0)));
    const total = trip.cum[trip.cum.length - 1]!;
    const d = f * total;
    let i = 1;
    while (i < trip.cum.length - 1 && trip.cum[i]! < d) i++;
    const a = trip.pts[i - 1]!, b = trip.pts[i] ?? a;
    const seg = trip.cum[i]! - trip.cum[i - 1]!;
    const u = seg > 0 ? (d - trip.cum[i - 1]!) / seg : 0;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { x: a[0] + (b[0] - a[0]) * u, y: a[1] + (b[1] - a[1]) * u, dx: (b[0] - a[0]) / len, dy: (b[1] - a[1]) / len, walked: d, trip };
  }
}

/** The first tick of the first fortnight between 18:00 and 22:00 that is dark (sun 6° or more below the horizon) and raining; else 21:00 on day 0. */
export function firstRainyDusk(world: World): number {
  for (let d = 0; d < 14; d++) {
    for (let t = d * 288 + 18 * TICKS_PER_HOUR; t <= d * 288 + 22 * TICKS_PER_HOUR; t++) {
      if (sunElevation(dayOf(t), (t % 288) * TICK_MINUTES) > -6) continue;
      if (world.weather.at(t).rain > 0) return t;
    }
  }
  return 21 * TICKS_PER_HOUR;
}
