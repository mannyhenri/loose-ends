import { Hasher } from "./hash";
import type { Tick } from "./time";

/** A place id: "street:<edge>", "room:<id>", "bldg:<id>", "transit", ... */
export type PlaceId = string;
export type EventData = Readonly<Record<string, number | string | boolean | readonly number[]>>;

export interface LogEventInput {
  tick: Tick;
  kind: string;
  place: PlaceId;
  people: readonly number[];
  data?: EventData;
}

export interface LogEvent extends LogEventInput {
  readonly id: number;
}

/** Append-only record of everything that happens. Entries are frozen once written. */
export class EventLog {
  private entries: LogEvent[] = [];
  private hasher = new Hasher();
  private lastTick = -Infinity;

  get length(): number {
    return this.entries.length;
  }

  append(e: LogEventInput): LogEvent {
    if (e.tick < this.lastTick) {
      throw new Error(`EventLog: event at tick ${e.tick} is before last tick ${this.lastTick}`);
    }
    this.lastTick = e.tick;
    const people = Object.freeze([...e.people]);
    const data = e.data ? Object.freeze({ ...e.data }) : undefined;
    const entry: LogEvent = Object.freeze({
      id: this.entries.length,
      tick: e.tick,
      kind: e.kind,
      place: e.place,
      people,
      ...(data ? { data } : {}),
    });
    this.entries.push(entry);
    this.hashEntry(entry);
    return entry;
  }

  get(id: number): LogEvent | undefined {
    return this.entries[id];
  }

  all(): readonly LogEvent[] {
    return this.entries;
  }

  *ofKind(kind: string): Iterable<LogEvent> {
    for (const e of this.entries) if (e.kind === kind) yield e;
  }

  /** Rolling hash of every entry written so far. */
  digest(): string {
    return this.hasher.hex();
  }

  private hashEntry(e: LogEvent): void {
    const h = this.hasher;
    h.int(e.id).int(e.tick).str(e.kind).str(e.place).ints(e.people);
    if (e.data) {
      const keys = Object.keys(e.data).sort();
      h.int(keys.length);
      for (const k of keys) {
        h.str(k);
        const v = e.data[k]!;
        if (typeof v === "string") h.str(v);
        else if (typeof v === "boolean") h.bool(v);
        else if (typeof v === "number") h.int(Math.round(v * 1000));
        else h.ints(v as readonly number[]);
      }
    } else h.int(-1);
  }
}
