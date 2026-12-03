import { businessOpen, lightsOn } from "@loose-ends/sim";
import { hash01, mix, PALETTE, type RGB } from "@loose-ends/render";
import type { LiveCity } from "../live";
import { layoutRoom, posePeople, type RoomLayout } from "./layout";
import type { RoomScene } from "./paint";

/** Everything a room painter needs, read from the live simulation at this moment. */

const NEON_KINDS = new Set(["bar", "club", "hotel", "diner"]);
const layouts = new WeakMap<LiveCity, Map<number, RoomLayout>>();

export function layoutFor(live: LiveCity, room: number): RoomLayout {
  let m = layouts.get(live);
  if (!m) layouts.set(live, (m = new Map()));
  let L = m.get(room);
  if (!L) m.set(room, (L = layoutRoom(live.world, room)));
  return L;
}

export function outside(live: LiveCity): { night: number; skyTop: RGB; skyLow: RGB; rain: number; fog: number; lamps: boolean } {
  const elev = live.sunElevation();
  const w = live.weather();
  let skyTop: RGB, skyLow: RGB;
  if (elev < -10) (skyTop = [10, 14, 26]), (skyLow = [34, 42, 62]);
  else if (elev < -3) (skyTop = mix([10, 14, 26], [36, 42, 70], (elev + 10) / 7)), (skyLow = mix([34, 42, 62], [130, 96, 116], (elev + 10) / 7));
  else if (elev < 6) (skyTop = mix([36, 42, 70], [96, 110, 136], (elev + 3) / 9)), (skyLow = mix([214, 130, 112], [236, 180, 146], (elev + 3) / 9));
  else (skyTop = [104, 124, 150]), (skyLow = [176, 184, 190]);
  const grey = w.cloud / 100;
  skyTop = mix(skyTop, [skyTop[0] * 0.6 + 30, skyTop[1] * 0.6 + 32, skyTop[2] * 0.6 + 36], grey * 0.7);
  skyLow = mix(skyLow, [skyLow[0] * 0.5 + 50, skyLow[1] * 0.5 + 52, skyLow[2] * 0.5 + 56], grey * 0.5);
  const night = Math.max(0, Math.min(1, (2 - elev) / 10));
  return { night, skyTop, skyLow, rain: w.rain, fog: w.fog, lamps: live.world.weather.lampsOn() };
}

/** A lit neon sign on the same street within 50 m, open now: what the window shows. */
export function neonOutside(live: LiveCity, buildingId: number): RGB | null {
  const city = live.world.city;
  const b = city.buildings[buildingId]!;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  let best: RGB | null = null, bd = 50;
  for (const biz of live.world.pop.businesses) {
    const nb = city.buildings[biz.building]!;
    if (!NEON_KINDS.has(nb.kind) || !businessOpen(biz, live.tick)) continue;
    const d = Math.hypot((nb.x0 + nb.x1) / 2 - cx, (nb.y0 + nb.y1) / 2 - cy);
    // the same colour the street view gives that sign
    if (d < bd) (bd = d, (best = hash01(nb.id, 31) < 0.62 ? PALETTE.neonRed : PALETTE.neonCyan));
  }
  return best;
}

export function sceneFor(live: LiveCity, room: number, detail: RoomScene["detail"], time: number, hover: number | null): RoomScene {
  const world = live.world;
  const L = layoutFor(live, room);
  const r = world.city.rooms[room]!;
  const out = outside(live);
  const people = posePeople(world, L).map((pose) => {
    const person = world.pop.people[pose.person]!;
    const activity = world.life.activityOf(pose.person);
    return { pose, person, activity, asleep: activity === "sleep", indoorsAtHome: person.home === r.unit };
  });
  return {
    layout: L, lit: lightsOn(world, room, live.sky()), ...out,
    neon: out.night > 0.4 && r.windows > 0 ? neonOutside(live, r.building) : null,
    time, people, hover, detail, seed: live.seed,
  };
}

const DOING: Record<string, string> = {
  sleep: "asleep", home: "at home", work: "working", meal: "eating", errand: "on an errand", bar: "drinking",
  club: "out for the night", visit: "visiting", stroll: "passing through", front: "minding the front",
};

/** One line for the caption bar, only from the simulation's facts. */
export function describeRoom(live: LiveCity, room: number): string {
  const world = live.world;
  const city = world.city;
  const r = city.rooms[room]!;
  const b = city.buildings[r.building]!;
  const unit = city.units[r.unit]!;
  const where = unit.kind === "dwelling" ? `${unit.label === "flat" ? "Flat" : unit.label === "house" ? "House" : `Flat ${unit.label}`}, ${b.address}` : `${unit.label}, ${b.address}`;
  const there = [...world.life.peopleIn(room)].sort((a, c) => a - c);
  const L = layoutFor(live, room);
  let who: string;
  if (!there.length) who = lightsOn(world, room, live.sky()) ? "Nobody here; the light is on." : "Nobody here.";
  else {
    const parts = there.slice(0, 3).map((p) => `${world.pop.people[p]!.first} ${world.pop.people[p]!.last}, ${DOING[world.life.activityOf(p)] ?? world.life.activityOf(p)}`);
    who = parts.join("; ") + (there.length > 3 ? `; and ${there.length - 3} more` : "") + ".";
  }
  const hh = unit.kind === "dwelling" ? world.pop.households.find((h) => h.home === unit.id) : undefined;
  const means = hh ? ` The household is ${L.means}.` : "";
  return `${where} — ${r.type}, floor ${r.floor}. ${who}${means}`;
}
