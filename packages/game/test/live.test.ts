import { describe, expect, it } from "vitest";
import { buildingDoorPoint, createWorld, dayOf, sunElevation, TICK_MINUTES, TICKS_PER_HOUR } from "@loose-ends/sim";
import { LiveCity } from "../src/live";
import { buildExterior } from "../src/screens/street-build";

// The screens draw only what the simulation says. These tests pin the two places where
// screen data is derived from the sim: travellers' positions and the buildings' windows.

describe("live city", () => {
  it("does not change the world: running live gives the same hash as running headless", () => {
    const live = new LiveCity(5, 0);
    for (let i = 0; i < 400; i++) live.advanceTo(live.time + 0.37);
    const target = Math.floor(live.time) + 1;
    const ref = createWorld(5);
    ref.runUntil(target);
    expect(live.world.tick).toBe(ref.tick);
    expect(live.world.hash()).toBe(ref.hash());
  });

  it("opens on the first rainy evening once it is dark, by running the world forward", () => {
    for (const seed of [1, 2, 3]) {
      const live = new LiveCity(seed);
      expect(live.weather().rain).toBeGreaterThan(0);
      expect(live.tick % 288).toBeGreaterThanOrEqual(18 * TICKS_PER_HOUR);
      expect(live.tick % 288).toBeLessThanOrEqual(22 * TICKS_PER_HOUR);
      expect(live.sunElevation()).toBeLessThanOrEqual(-6);
      expect(live.world.weather.lampsOn()).toBe(true);
      // nothing earlier that fortnight qualified
      for (let t = 0; t < live.tick; t++) {
        const h = t % 288;
        if (h < 18 * TICKS_PER_HOUR || h > 22 * TICKS_PER_HOUR) continue;
        expect(sunElevation(dayOf(t), h * TICK_MINUTES) <= -6 && live.world.weather.at(t).rain > 0).toBe(false);
      }
    }
  });

  it("places every traveller on their real route, between departure and arrival", () => {
    const live = new LiveCity(2, 8 * TICKS_PER_HOUR);
    let checked = 0;
    for (let step = 0; step < 60; step++) {
      live.advanceTo(live.time + 0.5);
      for (const [p, trip] of live.trips) {
        const st = live.travelState(p)!;
        expect(st.trip).toBe(trip);
        // the point lies on one of the route's segments
        let onRoute = false;
        for (let i = 1; i < trip.pts.length; i++) {
          const [ax, ay] = trip.pts[i - 1]!, [bx, by] = trip.pts[i]!;
          const len = Math.hypot(bx - ax, by - ay) || 1;
          const cross = Math.abs((bx - ax) * (st.y - ay) - (by - ay) * (st.x - ax)) / len;
          const t = ((st.x - ax) * (bx - ax) + (st.y - ay) * (by - ay)) / (len * len);
          if (cross < 1e-6 && t >= -1e-6 && t <= 1 + 1e-6) onRoute = true;
        }
        expect(onRoute).toBe(true);
        // routes run from the door they left to the door they are going to
        const end = buildingDoorPoint(live.world.city, trip.toB);
        expect(trip.pts[trip.pts.length - 1]).toEqual(end);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});

describe("street exteriors", () => {
  const world = createWorld(3);
  const city = world.city;

  it("ties every window to a real room of that building on that floor", () => {
    let windows = 0;
    for (const b of city.buildings) {
      const rooms = city.rooms.filter((r) => r.building === b.id);
      const ex = buildExterior(city, b, rooms, b.name ?? null);
      for (const w of ex.walls) {
        for (const s of w.windows) {
          const room = city.rooms[s.room]!;
          expect(room.building).toBe(b.id);
          expect(room.floor).toBe(s.floor);
          expect(s.floor).toBeLessThan(b.floors);
          windows++;
        }
      }
    }
    expect(windows).toBeGreaterThan(2000);
  });

  it("has exactly one front wall, facing the building's own street, with the door on it", () => {
    for (const b of city.buildings) {
      const ex = buildExterior(city, b, city.rooms.filter((r) => r.building === b.id), null);
      const fronts = ex.walls.filter((w) => w.front);
      expect(fronts.length).toBe(1);
      const e = city.edges[b.frontEdge]!;
      const na = city.nodes[e.a]!;
      const f = fronts[0]!;
      const mid = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2];
      // the front wall's normal points toward the street line
      const toStreet = Math.abs(na.y - city.nodes[e.b]!.y) < 1e-6 ? [0, Math.sign(na.y - mid[1]!)] : [Math.sign(na.x - mid[0]!), 0];
      expect(f.normal).toEqual(toStreet);
      expect(ex.door!.wall).toBe(ex.walls.indexOf(f));
    }
  });

  it("puts neon only on bars, clubs, hotels and diners", () => {
    for (const b of city.buildings) {
      const ex = buildExterior(city, b, [], "The Blue Lantern");
      if (ex.neon) expect(["bar", "club", "hotel", "diner"]).toContain(b.kind);
    }
  });
});
