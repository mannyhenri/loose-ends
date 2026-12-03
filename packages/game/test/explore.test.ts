import { describe, expect, it } from "vitest";
import { createWorld } from "@loose-ends/sim";
import { entranceOf, exitsOf, frontageOf, walk, WALK_SPEED } from "../src/explore";
import { layoutRoom } from "../src/interior/layout";

// Walking the city as the detective: along a street front from one building to the next,
// in through the front door, and from room to room through the simulation's real doors.

describe("street fronts", () => {
  const world = createWorld(1);
  const city = world.city;

  it("lines every building up with its neighbours on the same side of the same street", () => {
    for (const b of city.buildings) {
      const f = frontageOf(city, b.id);
      const me = f.near.find((n) => n.building === b.id);
      expect(me).toBeDefined();
      // in order along the street, never overlapping
      for (let i = 1; i < f.near.length; i++) expect(f.near[i]!.s0).toBeGreaterThanOrEqual(f.near[i - 1]!.s1 - 1e-6);
      // every neighbour really fronts the same street line on the same side
      for (const n of f.near) {
        const o = city.buildings[n.building]!;
        const e = city.edges[o.frontEdge]!, a = city.nodes[e.a]!;
        if (f.horizontal) {
          expect(a.y).toBe(f.c);
          expect(Math.sign((o.y0 + o.y1) / 2 - f.c)).toBe(f.side);
        } else {
          expect(a.x).toBe(f.c);
          expect(Math.sign((o.x0 + o.x1) / 2 - f.c)).toBe(f.side);
        }
      }
      // across the street, the other side only
      for (const n of f.far) {
        const o = city.buildings[n.building]!;
        const mid = f.horizontal ? (o.y0 + o.y1) / 2 : (o.x0 + o.x1) / 2;
        expect(Math.sign(mid - f.c)).toBe(-f.side);
      }
    }
  });

  it("enters every building through a room that has a street door", () => {
    for (const b of city.buildings) {
      const r = entranceOf(city, b.id);
      const room = city.rooms[r]!;
      expect(room.building).toBe(b.id);
      expect(room.doors.some((d) => city.doors[d]!.exterior)).toBe(true);
    }
  });
});

describe("room exits", () => {
  const world = createWorld(1);
  const city = world.city;

  it("offers exactly one exit per real door, each leading where the door leads", () => {
    let n = 0;
    for (const room of city.rooms) {
      const ex = exitsOf(city, room.id);
      expect(ex.length).toBe(room.doors.length);
      for (const x of ex) {
        const d = city.doors[x.door]!;
        expect(room.doors).toContain(x.door);
        if (d.exterior) expect(x.to).toBe(-1);
        else expect(x.to).toBe(d.from === room.id ? d.to : d.from);
        if (x.to >= 0) {
          const other = city.rooms[x.to]!;
          if (other.floor > room.floor) expect(x.label.startsWith("Up")).toBe(true);
          if (other.floor < room.floor) expect(x.label.startsWith("Down")).toBe(true);
        } else expect(x.label.startsWith("Out to")).toBe(true);
        n++;
      }
    }
    expect(n).toBeGreaterThan(city.rooms.length);
  });

  it("puts each exit at its doorway in the room's layout", () => {
    for (const room of city.rooms.slice(0, 400)) {
      const L = layoutRoom(world, room.id);
      for (const x of exitsOf(city, room.id)) {
        const o = L.openings.find((o) => o.door === x.door)!;
        expect(o).toBeDefined();
      }
    }
  });
});

describe("walking", () => {
  it("walks at a steady pace, hurries at twice that, and stops at the ends", () => {
    let s = { x: 5, facing: 1 as 1 | -1, phase: 0, moving: false };
    s = walk(s, 1, false, 1, 0, 10);
    expect(s.x).toBeCloseTo(5 + WALK_SPEED, 6);
    expect(s.moving).toBe(true);
    s = walk(s, -1, true, 1, 0, 10);
    expect(s.x).toBeCloseTo(5 + WALK_SPEED - 2 * WALK_SPEED, 6);
    expect(s.facing).toBe(-1);
    s = walk(s, -1, true, 100, 0, 10);
    expect(s.x).toBe(0);
    s = walk(s, 0, false, 1, 0, 10);
    expect(s.moving).toBe(false);
  });
});
