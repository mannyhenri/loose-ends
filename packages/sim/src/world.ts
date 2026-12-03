import type { City } from "./city";
import { Hasher } from "./hash";
import type { Life } from "./life";
import { EventLog } from "./log";
import { Rng } from "./rng";
import { Scheduler } from "./scheduler";
import type { Population } from "./people";
import type { WeatherSystem } from "./weather";
import { TICKS_PER_DAY, type Tick } from "./time";

/** Something that will happen at a future tick. `kind` selects the handler. */
export interface SimEvent {
  kind: string;
  [key: string]: unknown;
}

export type Handler = (world: World, ev: SimEvent) => void;

/** A part of the simulation (city, people, weather...). */
export interface System {
  readonly name: string;
  /** Called once when the world is created, in registration order. */
  init?(world: World): void;
  /** Event handlers this system owns, by event kind. */
  handlers?: Record<string, Handler>;
  /** Mix this system's state into the world hash. */
  hashInto?(h: Hasher, world: World): void;
}

export class World {
  readonly seed: number;
  readonly rng: Rng;
  readonly log = new EventLog();
  readonly scheduler = new Scheduler<SimEvent>();
  tick: Tick = 0;
  /** Set by the city system. */
  city!: City;
  /** Set by the population system. */
  pop!: Population;
  /** Set by the life system. */
  life!: Life;
  /** Set by the weather system. */
  weather!: WeatherSystem;
  private systems: System[] = [];
  private handlers = new Map<string, Handler>();

  constructor(seed: number) {
    this.seed = seed;
    this.rng = new Rng(seed);
  }

  addSystem(s: System): this {
    this.systems.push(s);
    for (const [kind, fn] of Object.entries(s.handlers ?? {})) {
      if (this.handlers.has(kind)) throw new Error(`World: duplicate handler for ${kind}`);
      this.handlers.set(kind, fn);
    }
    s.init?.(this);
    return this;
  }

  system<T extends System>(name: string): T {
    const s = this.systems.find((x) => x.name === name);
    if (!s) throw new Error(`World: no system ${name}`);
    return s as T;
  }

  schedule(tick: Tick, ev: SimEvent): void {
    if (tick < this.tick) throw new Error(`World: cannot schedule ${ev.kind} in the past`);
    this.scheduler.schedule(tick, ev);
  }

  /** Process every event up to and including `until - 1`; the clock ends at `until`. */
  runUntil(until: Tick): void {
    for (;;) {
      const next = this.scheduler.peek();
      if (!next || next.tick >= until) break;
      this.scheduler.pop();
      this.tick = next.tick;
      const fn = this.handlers.get(next.payload.kind);
      if (!fn) throw new Error(`World: no handler for ${next.payload.kind}`);
      fn(this, next.payload);
    }
    this.tick = until;
  }

  runDays(days: number): void {
    this.runUntil(this.tick + days * TICKS_PER_DAY);
  }

  /** One fingerprint of the whole world: seed, clock, RNG, log, and every system. */
  hash(): string {
    const h = new Hasher();
    h.int(this.seed).int(this.tick).ints(this.rng.state());
    h.str(this.log.digest()).int(this.log.length).int(this.scheduler.size);
    for (const s of this.systems) {
      h.str(s.name);
      s.hashInto?.(h, this);
    }
    return h.hex();
  }
}
