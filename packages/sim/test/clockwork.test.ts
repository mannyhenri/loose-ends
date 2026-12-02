import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import {
  Rng,
  Scheduler,
  EventLog,
  Hasher,
  createWorld,
  runWorld,
  TICK_MINUTES,
  TICKS_PER_DAY,
} from "@loose-ends/sim";

const root = join(__dirname, "..", "..", "..");

describe("time units", () => {
  it("one tick is five minutes", () => {
    expect(TICK_MINUTES).toBe(5);
    expect(TICKS_PER_DAY).toBe(288);
  });
});

describe("Rng", () => {
  it("replays the same sequence for the same seed", () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 1000; i++) expect(a.nextU32()).toBe(b.nextU32());
  });

  it("gives different sequences for different seeds", () => {
    const a = new Rng(1);
    const b = new Rng(2);
    const sa = Array.from({ length: 8 }, () => a.nextU32());
    const sb = Array.from({ length: 8 }, () => b.nextU32());
    expect(sa).not.toEqual(sb);
  });

  it("forks independent named streams that do not disturb the parent", () => {
    const a = new Rng(9);
    const b = new Rng(9);
    const fa = a.fork("city");
    a.fork("people").nextU32();
    const fb = b.fork("city");
    expect(fa.nextU32()).toBe(fb.nextU32());
    expect(a.nextU32()).toBe(b.nextU32());
    expect(new Rng(9).fork("city").nextU32()).not.toBe(new Rng(9).fork("people").nextU32());
  });

  it("produces roughly uniform floats and in-range integers", () => {
    const r = new Rng(5);
    let sum = 0;
    for (let i = 0; i < 20000; i++) {
      const f = r.float();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      sum += f;
      const n = r.int(3, 7);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(7);
    }
    expect(sum / 20000).toBeGreaterThan(0.48);
    expect(sum / 20000).toBeLessThan(0.52);
  });
});

describe("Scheduler", () => {
  it("pops events by tick, then by insertion order", () => {
    const s = new Scheduler<string>();
    s.schedule(10, "c");
    s.schedule(5, "a");
    s.schedule(10, "d");
    s.schedule(5, "b");
    const out: string[] = [];
    while (s.size > 0) out.push(s.pop()!.payload);
    expect(out).toEqual(["a", "b", "c", "d"]);
  });
});

describe("EventLog", () => {
  it("assigns sequential ids and records time, place and people", () => {
    const log = new EventLog();
    const e1 = log.append({ tick: 3, kind: "test", place: "street:1", people: [4, 2] });
    const e2 = log.append({ tick: 3, kind: "test", place: "room:9", people: [] });
    expect(e1.id).toBe(0);
    expect(e2.id).toBe(1);
    expect(log.get(0)).toMatchObject({ tick: 3, place: "street:1", people: [4, 2] });
    expect(log.length).toBe(2);
  });

  it("refuses entries that go back in time", () => {
    const log = new EventLog();
    log.append({ tick: 5, kind: "x", place: "p", people: [] });
    expect(() => log.append({ tick: 4, kind: "x", place: "p", people: [] })).toThrow();
  });

  it("is append-only: stored entries are frozen", () => {
    const log = new EventLog();
    const e = log.append({ tick: 0, kind: "x", place: "p", people: [1] });
    expect(Object.isFrozen(e)).toBe(true);
    expect(Object.isFrozen(e.people)).toBe(true);
  });

  it("hashes content, so different logs hash differently", () => {
    const a = new EventLog();
    const b = new EventLog();
    a.append({ tick: 0, kind: "x", place: "p", people: [1] });
    b.append({ tick: 0, kind: "x", place: "p", people: [2] });
    expect(a.digest()).not.toBe(b.digest());
  });
});

describe("Hasher", () => {
  it("is stable and sensitive to order", () => {
    const h = (xs: (number | string)[]) => {
      const x = new Hasher();
      for (const v of xs) typeof v === "number" ? x.int(v) : x.str(v);
      return x.hex();
    };
    expect(h([1, "a", 2])).toBe(h([1, "a", 2]));
    expect(h([1, "a", 2])).not.toBe(h([2, "a", 1]));
    expect(h([1, "a", 2])).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("world hash", () => {
  it("the same seed gives the same hash 100 times in a row", () => {
    const first = runWorld(1234, 2).hash();
    for (let i = 0; i < 99; i++) expect(runWorld(1234, 2).hash()).toBe(first);
  });

  it("different seeds give different hashes", () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 50; seed++) seen.add(runWorld(seed, 1).hash());
    expect(seen.size).toBe(50);
  });

  it("time advances in whole ticks and the world reaches the requested day", () => {
    const w = createWorld(7);
    w.runDays(3);
    expect(w.tick).toBe(3 * TICKS_PER_DAY);
    expect(Number.isInteger(w.tick)).toBe(true);
  });

  it("running in pieces gives the same hash as running at once", () => {
    const a = createWorld(77);
    a.runDays(2);
    const b = createWorld(77);
    b.runDays(1);
    b.runDays(1);
    expect(b.hash()).toBe(a.hash());
  });

  it("matches across separate runs of the program", () => {
    const run = () =>
      execFileSync(
        join(root, "node_modules", ".bin", "tsx"),
        [join(root, "packages", "headless", "src", "cli.ts"), "run", "--seed", "31", "--days", "2"],
        { cwd: root, encoding: "utf8" },
      );
    const parse = (s: string) => /hash=([0-9a-f]{16})/.exec(s)?.[1];
    const a = parse(run());
    const b = parse(run());
    expect(a).toBeDefined();
    expect(a).toBe(b);
    expect(a).toBe(runWorld(31, 2).hash());
  });
});
