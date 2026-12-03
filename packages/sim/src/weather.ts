import type { District } from "./city";
import type { Hasher } from "./hash";
import { Rng } from "./rng";
import {
  lampsOnAt, outdoorLux, roomLux, skyLux, sunElevation, ROOM_LIGHT_THRESHOLD, type Weather,
} from "./sun";
import { dayOf, tickOfDay, TICK_MINUTES, TICKS_PER_DAY, TICKS_PER_HOUR, type Tick } from "./time";
import { businessOpen } from "./life";
import type { SimEvent, System, World } from "./world";

export type { Weather } from "./sun";

/**
 * Hour-by-hour spring weather, produced in sequence so any prefix is the same however
 * far it is extended. Rain comes in episodes that build, hold and ease off; fog forms on
 * calm nights after wet weather and burns off in the morning.
 */
export class WeatherGen {
  private rng: Rng;
  private hours: Weather[] = [];
  private kind: Weather["kind"] = "clear";
  private rain = 0;
  private fog = 0;
  private wind = 3;
  private cloud = 20;
  private humidity = 0.4;
  // current rain episode
  private target = 0;
  private left = 0;

  constructor(seed: number) {
    this.rng = new Rng(seed).fork("weather");
    this.cloud = this.rng.int(0, 40);
    this.wind = this.rng.int(1, 6);
  }

  at(hour: number): Weather {
    while (this.hours.length <= hour) this.hours.push(this.step(this.hours.length));
    return this.hours[hour]!;
  }

  private step(hour: number): Weather {
    const r = this.rng;
    const h = hour % 24;
    // Wind: drifts toward a calm base, stronger in rain; never jumps more than 6 m/s.
    const base = 3 + (this.kind === "rain" ? this.rain / 12 : 0) + (h >= 11 && h <= 17 ? 1.5 : 0);
    const dw = Math.round(r.normal() * 1.4 + 0.25 * (base - this.wind));
    this.wind = Math.max(0, Math.min(22, this.wind + Math.max(-6, Math.min(6, dw))));

    switch (this.kind) {
      case "clear":
      case "cloudy": {
        const night = h <= 7;
        const fogChance = night && this.wind <= 3 ? 0.07 * this.humidity : 0;
        if (r.chance(fogChance)) {
          this.kind = "fog";
          this.fog = r.int(30, 60);
          this.wind = Math.min(this.wind, 3);
        } else if (this.kind === "cloudy" && r.chance(0.05)) {
          this.kind = "rain";
          this.target = [r.int(12, 28), r.int(35, 60), r.int(70, 95)][r.weighted([45, 33, 22])]!;
          this.left = r.int(2, 14);
          this.rain = Math.min(this.target, r.int(8, 25));
        } else if (this.kind === "clear" && r.chance(h >= 12 && h <= 18 ? 0.05 : 0.03)) this.kind = "cloudy";
        else if (this.kind === "cloudy" && r.chance(h >= 10 && h <= 16 ? 0.06 : 0.035)) this.kind = "clear";
        break;
      }
      case "rain": {
        this.left--;
        if (this.left > 0) {
          const toward = this.target - this.rain;
          this.rain += Math.max(-20, Math.min(25, Math.round(toward * 0.6 + r.normal() * 6)));
          this.rain = Math.max(5, Math.min(100, this.rain));
        } else {
          // easing off, then stopping
          if (this.rain <= 20) {
            this.rain = 0;
            this.kind = "cloudy";
          } else this.rain = Math.max(10, this.rain - r.int(15, 30));
        }
        break;
      }
      case "fog": {
        const burn = h >= 9 ? 0.4 : h >= 7 ? 0.15 : 0.04;
        if (this.wind > 5 || r.chance(burn)) {
          this.kind = "cloudy";
          this.fog = 0;
        } else {
          this.fog = Math.max(10, Math.min(95, this.fog + (h < 6 ? r.int(0, 15) : -r.int(5, 20))));
        }
        break;
      }
    }
    // Fog only lies in calm air.
    if (this.kind === "fog" && this.wind > 5) (this.kind = "cloudy"), (this.fog = 0);
    if (this.kind !== "fog") this.fog = 0;
    if (this.kind !== "rain") this.rain = 0;

    const cloudTarget = this.kind === "clear" ? 15 : this.kind === "cloudy" ? 75 : 100;
    this.cloud = Math.max(0, Math.min(100, Math.round(this.cloud + (cloudTarget - this.cloud) * 0.5 + r.normal() * 5)));
    if (this.kind === "rain" || this.kind === "fog") this.cloud = 100;
    this.humidity = Math.max(0.1, Math.min(1, this.humidity * 0.985 + (this.kind === "rain" ? 0.06 : 0)));
    return { kind: this.kind, rain: this.rain, fog: this.fog, wind: this.wind, cloud: this.cloud };
  }
}

export function generateWeather(seed: number, days: number): Weather[] {
  const g = new WeatherGen(seed);
  const out: Weather[] = [];
  for (let h = 0; h < days * 24; h++) out.push(g.at(h));
  return out;
}

// ---------------------------------------------------------------------------

/** Weather, street lamps and light levels in the running world. */
export class WeatherSystem implements System {
  readonly name = "weather";
  private gen!: WeatherGen;
  private lamps = true; // the world starts at midnight
  private edgeDistrict: District[] = [];

  at(t: Tick): Weather {
    return this.gen.at(Math.floor(t / TICKS_PER_HOUR));
  }

  lampsOn(): boolean {
    return this.lamps;
  }

  districtOfEdge(edge: number): District {
    return this.edgeDistrict[edge]!;
  }

  init(world: World): void {
    world.weather = this;
    this.gen = new WeatherGen(world.seed);
    const c = world.city;
    this.edgeDistrict = c.edges.map((e) => {
      const b = c.buildings.find((x) => x.frontEdge === e.id);
      if (b) return b.district;
      const na = c.nodes[e.a]!, nb = c.nodes[e.b]!;
      const mx = (na.x + nb.x) / 2, my = (na.y + nb.y) / 2;
      let best = c.blocks[0]!, bd = Infinity;
      for (const bl of c.blocks) {
        if (bl.use === "river") continue;
        const d = Math.hypot((bl.x0 + bl.x1) / 2 - mx, (bl.y0 + bl.y1) / 2 - my);
        if (d < bd) (bd = d, (best = bl));
      }
      return best.district;
    });
    world.schedule(0, { kind: "weather:day", day: 0 });
  }

  handlers = {
    "weather:day": (w: World, ev: SimEvent) => {
      const day = ev.day as number;
      // hourly weather reports, and the moments the lamps switch on or off
      for (let h = 0; h < 24; h++) w.schedule(day * TICKS_PER_DAY + h * TICKS_PER_HOUR, { kind: "weather:hour", hour: day * 24 + h });
      let on = this.lamps;
      for (let k = 0; k < TICKS_PER_DAY; k++) {
        const t = day * TICKS_PER_DAY + k;
        const now = lampsOnAt(day, k * TICK_MINUTES, this.at(t));
        if (now !== on) {
          w.schedule(t, { kind: "weather:lamps", on: now });
          on = now;
        }
      }
      w.schedule((day + 1) * TICKS_PER_DAY, { kind: "weather:day", day: day + 1 });
    },
    "weather:hour": (w: World, ev: SimEvent) => {
      const hour = ev.hour as number;
      const now = this.gen.at(hour);
      const prev = hour > 0 ? this.gen.at(hour - 1) : undefined;
      if (prev && prev.kind === now.kind && prev.rain === now.rain && prev.fog === now.fog && prev.wind === now.wind) return;
      w.log.append({ tick: w.tick, kind: "weather", place: "city", people: [], data: { ...now } });
    },
    "weather:lamps": (w: World, ev: SimEvent) => {
      this.lamps = ev.on as boolean;
      w.log.append({ tick: w.tick, kind: this.lamps ? "lamps_on" : "lamps_off", place: "city", people: [] });
    },
  };

  hashInto(h: Hasher): void {
    h.bool(this.lamps);
  }
}

export function weatherSystem(): WeatherSystem {
  return new WeatherSystem();
}

/** Light (lux) at a place now: `street:<edge>` or `room:<id>`. */
export function lightLevel(world: World, place: string): number {
  const t = world.tick;
  const w = world.weather.at(t);
  const sky = skyLux(sunElevation(dayOf(t), tickOfDay(t) * TICK_MINUTES), w);
  const lamps = world.weather.lampsOn();
  const [kind, idStr] = place.split(":");
  const id = Number(idStr);
  if (kind === "street") return outdoorLux({ sky, lamps, district: world.weather.districtOfEdge(id), weather: w });
  if (kind === "room") {
    const room = world.city.rooms[id]!;
    return roomLux({ sky, windows: room.windows, type: room.type, lightOn: lightsOn(world, id, sky), streetLamps: lamps });
  }
  throw new Error(`lightLevel: unknown place ${place}`);
}

/** A room's lights are on when it is too dark and someone awake is there, or its business is open. */
export function lightsOn(world: World, roomId: number, sky?: number): boolean {
  const t = world.tick;
  const room = world.city.rooms[roomId]!;
  const s = sky ?? skyLux(sunElevation(dayOf(t), tickOfDay(t) * TICK_MINUTES), world.weather.at(t));
  const daylight = s * Math.min(0.05, 0.012 * room.windows);
  if (daylight >= ROOM_LIGHT_THRESHOLD) return false;
  for (const p of world.life.peopleIn(roomId)) if (world.life.activityOf(p) !== "sleep") return true;
  const biz = world.pop.businesses.find((b) => b.unit === room.unit);
  return biz !== undefined && businessOpen(biz, t) && !["storeroom", "cellar", "vault"].includes(room.type);
}
