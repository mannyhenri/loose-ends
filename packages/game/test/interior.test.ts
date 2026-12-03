import { describe, expect, it } from "vitest";
import { createWorld, TICKS_PER_HOUR } from "@loose-ends/sim";
import { layoutRoom, posePeople } from "../src/interior/layout";

// Interiors are laid out from the simulation's rooms. These tests pin that every room of
// the city lays out cleanly and that the people drawn in a room are exactly the people
// the simulation has there.

const ESSENTIAL: Record<string, string[]> = {
  bedroom: ["bed"], guestroom: ["bed"], kitchen: ["stove", "sink", "table"], bathroom: ["tub", "basin"],
  living: ["sofa"], barroom: ["bar", "shelves"], shopfloor: ["counter"], office: ["desk"], lobby: ["stairs", "mailboxes"],
  landing: ["stairs"], stairs: ["stairs"], frontdesk: ["counter", "keyboard"], interview: ["table"],
};

describe("room layouts", () => {
  for (const seed of [1, 2]) {
    const world = createWorld(seed);
    it(`lays out all ${world.city.rooms.length} rooms of seed ${seed} without overlaps`, () => {
      for (const room of world.city.rooms) {
        const L = layoutRoom(world, room.id);
        // every window and door of the room, and no others
        expect(L.openings.filter((o) => o.kind === "window").length).toBe(room.windows);
        expect(L.openings.filter((o) => o.kind === "door").map((o) => o.door).sort()).toEqual([...room.doors].sort());
        for (const o of L.openings) {
          expect(o.x - o.w / 2).toBeGreaterThanOrEqual(0);
          expect(o.x + o.w / 2).toBeLessThanOrEqual(L.width);
          expect(o.z1).toBeLessThanOrEqual(L.height);
        }
        // openings never overlap one another
        const os = [...L.openings].sort((a, b) => a.x - b.x);
        for (let i = 1; i < os.length; i++) expect(os[i]!.x - os[i]!.w / 2).toBeGreaterThanOrEqual(os[i - 1]!.x + os[i - 1]!.w / 2);
        // furniture inside the room, never overlapping in a row, never blocking a door from the back row
        for (const f of L.furniture) {
          expect(f.x - f.w / 2).toBeGreaterThanOrEqual(0);
          expect(f.x + f.w / 2).toBeLessThanOrEqual(L.width + 1e-9);
          for (const g of L.furniture) {
            if (f === g || f.row !== g.row) continue;
            expect(f.x + f.w / 2 <= g.x - g.w / 2 || f.x - f.w / 2 >= g.x + g.w / 2).toBe(true);
          }
          if (f.row === "back") {
            for (const o of L.openings) {
              const overlap = f.x + f.w / 2 > o.x - o.w / 2 && f.x - f.w / 2 < o.x + o.w / 2;
              if (overlap && o.kind === "door") throw new Error(`${room.type} ${room.id}: ${f.kind} blocks a door`);
              if (overlap) expect(f.h).toBeLessThanOrEqual(0.9);
            }
          }
        }
        // wall decoration clear of windows, doors and each other
        for (const d of L.decor) {
          expect(d.z1).toBeLessThanOrEqual(L.height);
          for (const o of L.openings) expect(d.x + d.w / 2 <= o.x - o.w / 2 || d.x - d.w / 2 >= o.x + o.w / 2 || d.z0 >= o.z1).toBe(true);
          for (const e of L.decor) if (e !== d) expect(d.x + d.w / 2 <= e.x - e.w / 2 || d.x - d.w / 2 >= e.x + e.w / 2 || d.z1 <= e.z0 || d.z0 >= e.z1).toBe(true);
        }
        for (const kind of ESSENTIAL[room.type] ?? []) {
          if (!L.furniture.some((f) => f.kind === kind)) throw new Error(`${room.type} ${room.id} (${L.width.toFixed(1)} m) has no ${kind}`);
        }
      }
    });
  }

  it("is the same every time", () => {
    const a = createWorld(3), b = createWorld(3);
    for (let r = 0; r < a.city.rooms.length; r += 7) expect(layoutRoom(a, r)).toEqual(layoutRoom(b, r));
  });
});

describe("people in rooms", () => {
  it("draws exactly the people the simulation has in each room, sleepers in bed", () => {
    const world = createWorld(1);
    let checked = 0, inBed = 0;
    for (const hour of [3, 13, 20]) {
      world.runUntil(2 * 288 + hour * TICKS_PER_HOUR);
      for (const room of world.city.rooms) {
        const there = [...world.life.peopleIn(room.id)].sort((a, b) => a - b);
        const L = layoutRoom(world, room.id);
        const poses = posePeople(world, L);
        expect(poses.map((p) => p.person).sort((a, b) => a - b)).toEqual(there);
        for (const p of poses) {
          checked++;
          if (world.life.activityOf(p.person) === "sleep" && L.furniture.filter((f) => f.kind === "bed").length * 2 > poses.filter((q) => q.kind === "lie").length - 1 && room.type === "bedroom") {
            if (p.kind === "lie") inBed++;
          }
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(L.width);
        }
      }
    }
    expect(checked).toBeGreaterThan(600);
    expect(inBed).toBeGreaterThan(100);
  });
});
