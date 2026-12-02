import { describe, expect, it } from "vitest";
import { generateCity, generatePopulation, type Population, type City, POPULATION } from "@loose-ends/sim";

const make = (seed: number) => {
  const city = generateCity(seed);
  return { city, pop: generatePopulation(city, seed) };
};

function components(pop: Population): number[][] {
  const adj = new Map<number, number[]>();
  for (const r of pop.relationships) {
    (adj.get(r.a) ?? adj.set(r.a, []).get(r.a)!).push(r.b);
    (adj.get(r.b) ?? adj.set(r.b, []).get(r.b)!).push(r.a);
  }
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const p of pop.people) {
    if (seen.has(p.id)) continue;
    const comp = [p.id];
    seen.add(p.id);
    for (let i = 0; i < comp.length; i++)
      for (const m of adj.get(comp[i]!) ?? []) if (!seen.has(m)) (seen.add(m), comp.push(m));
    out.push(comp);
  }
  return out;
}

function checkLivelihoods(city: City, pop: Population, seed: number) {
  const byHousehold = new Map(pop.households.map((h) => [h.id, h]));
  const occupancy = new Map<number, number>();
  for (const p of pop.people) {
    const tag = `seed ${seed} person ${p.id}`;
    // a home: a dwelling unit with room for the household
    const home = city.units[p.home];
    expect(home?.kind, tag).toBe("dwelling");
    const hh = byHousehold.get(p.household)!;
    expect(hh.home, tag).toBe(p.home);
    expect(hh.members, tag).toContain(p.id);
    occupancy.set(p.home, (occupancy.get(p.home) ?? 0) + 1);
    // a livelihood
    switch (p.livelihood) {
      case "wage":
      case "business": {
        expect(p.job, tag).not.toBeNull();
        const biz = pop.businesses[p.job!.business]!;
        expect(biz.staff, tag).toContain(p.id);
        if (p.livelihood === "business") expect(biz.owner, tag).toBe(p.id);
        break;
      }
      case "pension":
        expect(p.age, tag).toBeGreaterThanOrEqual(60);
        break;
      case "dependent": {
        const earners = hh.members.filter((m) => m !== p.id && ["wage", "business", "pension", "racket"].includes(pop.people[m]!.livelihood));
        expect(earners.length, tag).toBeGreaterThan(0);
        break;
      }
      case "racket":
        expect(p.role === "lord" || p.role === "crew", tag).toBe(true);
        break;
      default:
        throw new Error(`${tag}: no livelihood`);
    }
  }
  for (const [unit, n] of occupancy) expect(n, `seed ${seed} unit ${unit}`).toBeLessThanOrEqual(city.units[unit]!.capacity);
  for (const b of pop.businesses) {
    expect(b.staff.length, `seed ${seed} business ${b.id}`).toBeLessThanOrEqual(city.units[b.unit]!.jobSlots);
  }
}

describe("residents", () => {
  it("is deterministic", () => {
    const a = make(9).pop, b = make(9).pop;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(make(10).pop)).not.toBe(JSON.stringify(a));
  });

  it("generates 300 residents with full descriptions", () => {
    const { pop } = make(1);
    expect(pop.people).toHaveLength(POPULATION);
    expect(POPULATION).toBe(300);
    for (const p of pop.people) {
      expect(p.first.length).toBeGreaterThan(1);
      expect(p.last.length).toBeGreaterThan(1);
      expect(p.age).toBeGreaterThanOrEqual(0);
      expect(p.age).toBeLessThanOrEqual(95);
      const a = p.appearance;
      expect(a.heightCm).toBeGreaterThan(p.age < 1 ? 45 : p.age < 16 ? 70 : 145);
      expect(a.heightCm).toBeLessThan(205);
      expect(["slight", "average", "stocky", "heavy"]).toContain(a.build);
      expect(a.hair).toBeTruthy();
      expect(a.coat).toBeTruthy();
      expect(a.shoeSize).toBeGreaterThan(0);
      expect(["left", "right"]).toContain(a.handedness);
      for (const v of Object.values(p.traits)) {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(100);
      }
      expect(p.wealth).toBeGreaterThanOrEqual(0);
      expect(p.wealth).toBeLessThanOrEqual(100);
    }
    // a plausible spread
    const kids = pop.people.filter((p) => p.age < 18).length;
    const workers = pop.people.filter((p) => p.job).length;
    expect(kids).toBeGreaterThan(30);
    expect(workers).toBeGreaterThan(120);
    const lefties = pop.people.filter((p) => p.appearance.handedness === "left").length;
    expect(lefties).toBeGreaterThan(10);
    expect(lefties).toBeLessThan(60);
  });

  it("across 200 seeds every resident has a home and a livelihood", () => {
    for (let seed = 0; seed < 200; seed++) {
      const { city, pop } = make(seed);
      expect(pop.people).toHaveLength(300);
      checkLivelihoods(city, pop, seed);
    }
  });

  it("across 200 seeds relationship webs are connected with no isolated person", () => {
    for (let seed = 0; seed < 200; seed++) {
      const { pop } = make(seed);
      const comps = components(pop);
      expect(comps.length, `seed ${seed}`).toBe(1);
      for (const r of pop.relationships) {
        expect(r.a).not.toBe(r.b);
        expect(r.strength).toBeGreaterThanOrEqual(0);
        expect(r.strength).toBeLessThanOrEqual(100);
      }
      const kinds = new Set(pop.relationships.map((r) => r.kind));
      for (const k of ["family", "friend", "neighbor", "coworker", "rival", "lover"]) expect(kinds.has(k as never), `seed ${seed} ${k}`).toBe(true);
    }
  });

  it("family ties follow households, and coworkers share a workplace", () => {
    const { pop } = make(4);
    for (const r of pop.relationships) {
      const a = pop.people[r.a]!, b = pop.people[r.b]!;
      if (r.kind === "coworker") expect(a.job!.business).toBe(b.job!.business);
      if (r.kind === "family" && r.detail === "spouse") {
        expect(a.household).toBe(b.household);
        expect(a.age).toBeGreaterThanOrEqual(18);
        expect(b.age).toBeGreaterThanOrEqual(18);
      }
      if (r.kind === "family" && r.detail === "parent") expect(a.age - b.age).toBeGreaterThanOrEqual(15);
    }
  });

  it("across 200 seeds there are 3-5 crime lords, each with a crew, a front and rackets that touch citizens", () => {
    for (let seed = 0; seed < 200; seed++) {
      const { city, pop } = make(seed);
      expect(pop.lords.length, `seed ${seed}`).toBeGreaterThanOrEqual(3);
      expect(pop.lords.length, `seed ${seed}`).toBeLessThanOrEqual(5);
      for (const lord of pop.lords) {
        const tag = `seed ${seed} lord ${lord.person}`;
        expect(pop.people[lord.person]!.role, tag).toBe("lord");
        expect(lord.crew.length, tag).toBeGreaterThanOrEqual(2);
        for (const c of lord.crew) {
          expect(pop.people[c]!.role, tag).toBe("crew");
          expect(pop.people[c]!.lord, tag).toBe(lord.person);
          expect(pop.people[c]!.age, tag).toBeGreaterThanOrEqual(18);
        }
        const front = pop.businesses[lord.front]!;
        expect(["bar", "club", "pawnshop", "warehouse", "diner"], tag).toContain(city.buildings[front.building]!.kind);
        expect(front.owner, tag).toBe(lord.person);
        expect(lord.rackets.length, tag).toBeGreaterThanOrEqual(1);
        const kinds = new Set(lord.rackets.map((r) => r.kind));
        for (const k of kinds) expect(["protection", "gambling", "smuggling", "loans"], tag).toContain(k);
        const squeezed = lord.rackets.flatMap((r) => r.pressured.map((x) => x.person));
        expect(squeezed.length, tag).toBeGreaterThan(0);
        for (const v of squeezed) expect(pop.people[v]!.role, tag).toBe("citizen");
        for (const r of lord.rackets)
          for (const x of r.pressured) {
            expect(x.weekly, tag).toBeGreaterThan(0);
            if (r.kind === "protection") expect(pop.businesses.some((b) => b.owner === x.person), tag).toBe(true);
          }
      }
      // lords are rivals of one another
      const lordIds = pop.lords.map((l) => l.person);
      const rivalPairs = pop.relationships.filter((r) => r.kind === "rival" && lordIds.includes(r.a) && lordIds.includes(r.b));
      expect(rivalPairs.length, `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it("businesses have opening hours and staff shifts inside a week", () => {
    const { pop } = make(2);
    for (const b of pop.businesses) {
      expect(b.open.days).toBeGreaterThan(0);
      expect(b.open.days).toBeLessThan(128);
      expect(b.open.end).toBeGreaterThan(b.open.start);
    }
    for (const p of pop.people)
      if (p.job) {
        expect(p.job.shift.days).toBeGreaterThan(0);
        expect(p.job.shift.end).toBeGreaterThan(p.job.shift.start);
        expect(p.job.shift.end - p.job.shift.start).toBeLessThanOrEqual(12 * 60);
        expect(p.job.title.length).toBeGreaterThan(2);
      }
  });
});
