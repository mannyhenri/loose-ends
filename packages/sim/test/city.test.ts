import { describe, expect, it } from "vitest";
import {
  generateCity,
  cityToSvg,
  streetDistances,
  type City,
  type BuildingKind,
  DISTRICTS,
} from "@loose-ends/sim";

/** Independent breadth-first search over the street graph (does not reuse city code). */
function reachableNodes(city: City, start: number): Set<number> {
  const adj = new Map<number, number[]>();
  for (const e of city.edges) {
    (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push(e.b);
    (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push(e.a);
  }
  const seen = new Set([start]);
  const q = [start];
  while (q.length) {
    const n = q.shift()!;
    for (const m of adj.get(n) ?? []) if (!seen.has(m)) (seen.add(m), q.push(m));
  }
  return seen;
}

function roomsReachableFromStreet(city: City, buildingId: number): Set<number> {
  const b = city.buildings[buildingId]!;
  const inB = new Set(b.rooms);
  const seen = new Set<number>();
  const q: number[] = [];
  for (const r of b.rooms) {
    for (const did of city.rooms[r]!.doors) {
      const d = city.doors[did]!;
      if (d.from === -1 && inB.has(d.to)) (seen.add(d.to), q.push(d.to));
    }
  }
  while (q.length) {
    const r = q.shift()!;
    for (const did of city.rooms[r]!.doors) {
      const d = city.doors[did]!;
      const other = d.from === r ? d.to : d.from;
      if (other >= 0 && !seen.has(other)) (seen.add(other), q.push(other));
    }
  }
  return seen;
}

const REQUIRED: BuildingKind[] = [
  "house", "apartment", "shop", "office", "hotel", "bar", "factory", "warehouse",
  "police", "exchange", "station",
];

describe("city generation", () => {
  it("is deterministic", () => {
    expect(JSON.stringify(generateCity(5))).toBe(JSON.stringify(generateCity(5)));
    expect(JSON.stringify(generateCity(5))).not.toBe(JSON.stringify(generateCity(6)));
  });

  it("500 seeds give connected cities where every building and room can be reached", () => {
    for (let seed = 0; seed < 500; seed++) {
      const city = generateCity(seed);
      const reach = reachableNodes(city, city.edges[0]!.a);
      // every street node with an edge is connected
      for (const e of city.edges) {
        expect(reach.has(e.a) && reach.has(e.b), `seed ${seed} edge ${e.id}`).toBe(true);
      }
      for (const b of city.buildings) {
        const front = city.edges[b.frontEdge]!;
        expect(reach.has(front.a), `seed ${seed} building ${b.id}`).toBe(true);
        const rooms = roomsReachableFromStreet(city, b.id);
        expect(rooms.size, `seed ${seed} building ${b.id} rooms`).toBe(b.rooms.length);
      }
    }
  });

  it("500 seeds have enough homes and workplaces for 300 people", () => {
    for (let seed = 0; seed < 500; seed++) {
      const city = generateCity(seed);
      const dwellings = city.units.filter((u) => u.kind === "dwelling");
      const beds = dwellings.reduce((s, u) => s + u.capacity, 0);
      const jobs = city.units.reduce((s, u) => s + u.jobSlots, 0);
      expect(dwellings.length, `seed ${seed}`).toBeGreaterThanOrEqual(160);
      expect(beds, `seed ${seed}`).toBeGreaterThanOrEqual(360);
      expect(jobs, `seed ${seed}`).toBeGreaterThanOrEqual(240);
      // ...but not a ghost town: most homes and jobs should be taken by the 300
      expect(dwellings.length, `seed ${seed}`).toBeLessThanOrEqual(320);
      expect(jobs, `seed ${seed}`).toBeLessThanOrEqual(600);
    }
  });

  it("every city has every district, required building, tram lines, a river and bridges", () => {
    for (let seed = 0; seed < 100; seed++) {
      const city = generateCity(seed);
      const districts = new Set(city.blocks.filter((b) => b.use !== "river").map((b) => b.district));
      for (const d of DISTRICTS) expect(districts.has(d), `seed ${seed} ${d}`).toBe(true);
      const kinds = new Set(city.buildings.map((b) => b.kind));
      for (const k of REQUIRED) expect(kinds.has(k), `seed ${seed} ${k}`).toBe(true);
      expect(city.buildings.filter((b) => b.kind === "police")).toHaveLength(1);
      expect(city.buildings.filter((b) => b.kind === "exchange")).toHaveLength(1);
      expect(city.buildings.filter((b) => b.kind === "station")).toHaveLength(1);
      expect(city.tramLines.length).toBeGreaterThanOrEqual(2);
      for (const t of city.tramLines) {
        expect(t.stops.length).toBeGreaterThanOrEqual(3);
        for (let i = 1; i < t.nodes.length; i++) {
          const a = t.nodes[i - 1]!, b = t.nodes[i]!;
          expect(city.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))).toBe(true);
        }
      }
      expect(city.river.points.length).toBeGreaterThan(5);
      expect(city.edges.filter((e) => e.bridge).length).toBeGreaterThanOrEqual(2);
      expect(city.rail.length).toBeGreaterThanOrEqual(2);
      // named neighbourhoods cover every non-river block (as on city-map.png)
      for (const blk of city.blocks) {
        if (blk.use === "river") continue;
        const n = city.neighborhoods[blk.neighborhood];
        expect(n?.name, `seed ${seed} block ${blk.id}`).toMatch(/^[A-Z]/);
        expect(n!.district).toBe(blk.district);
      }
    }
  });

  it("buildings have floors, rooms, doors, windows, an address and sit in their district", () => {
    const city = generateCity(11);
    for (const b of city.buildings) {
      expect(b.floors).toBeGreaterThanOrEqual(1);
      expect(b.rooms.length).toBeGreaterThan(0);
      expect(b.address).toMatch(/^\d+ .+/);
      expect(city.blocks[b.block]!.district).toBe(b.district);
      for (const r of b.rooms) {
        const room = city.rooms[r]!;
        expect(room.building).toBe(b.id);
        expect(room.floor).toBeGreaterThanOrEqual(0);
        expect(room.floor).toBeLessThan(b.floors);
        expect(room.doors.length).toBeGreaterThan(0);
      }
      expect(b.rooms.some((r) => city.rooms[r]!.windows > 0)).toBe(true);
    }
    const addrs = city.buildings.map((b) => b.address);
    expect(new Set(addrs).size).toBe(addrs.length);
  });

  it("names the city, streets and businesses without duplicates", () => {
    for (let seed = 0; seed < 50; seed++) {
      const city = generateCity(seed);
      expect(city.name).toMatch(/^[A-Z][a-z]+$/);
      const streetNames = city.streets.map((s) => s.name);
      expect(new Set(streetNames).size).toBe(streetNames.length);
      const biz = city.buildings.filter((b) => b.name).map((b) => b.name);
      expect(new Set(biz).size).toBe(biz.length);
      for (const b of city.buildings) {
        if (!["house", "apartment"].includes(b.kind)) expect(b.name, `${seed} ${b.kind}`).toBeTruthy();
      }
    }
  });

  it("street distances are symmetric shortest paths", () => {
    const city = generateCity(3);
    const d = streetDistances(city);
    const n = city.nodes.length;
    for (let i = 0; i < n; i += 7) {
      for (let j = 0; j < n; j += 5) {
        expect(d(i, j)).toBeCloseTo(d(j, i), 6);
        for (let k = 0; k < n; k += 11) expect(d(i, j)).toBeLessThanOrEqual(d(i, k) + d(k, j) + 1e-6);
      }
    }
  });

  it("exports an SVG map", () => {
    const svg = cityToSvg(generateCity(2));
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("</svg>");
    expect(svg.length).toBeGreaterThan(10000);
  });
});
