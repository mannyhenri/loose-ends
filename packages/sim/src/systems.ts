import { generateCity } from "./city";
import { Hasher } from "./hash";
import { generatePopulation } from "./people";
import type { System } from "./world";

/** The city never changes after generation, so its fingerprint is computed once. */
export function citySystem(): System {
  let digest = "";
  return {
    name: "city",
    init(world) {
      world.city = generateCity(world.seed);
      const c = world.city;
      const h = new Hasher().str(c.name).int(c.nodes.length).int(c.edges.length);
      for (const b of c.buildings) h.str(b.kind).str(b.address).int(b.floors).ints(b.rooms).ints(b.units);
      for (const d of c.doors) h.int(d.from).int(d.to).bool(d.lockable);
      for (const u of c.units) h.int(u.capacity).int(u.jobSlots);
      digest = h.hex();
    },
    hashInto(h) {
      h.str(digest);
    },
  };
}

/** Residents' fixed facts: who they are, where they live and work, who they know. */
export function populationSystem(): System {
  let digest = "";
  return {
    name: "population",
    init(world) {
      world.pop = generatePopulation(world.city, world.seed);
      const p = world.pop;
      const h = new Hasher();
      for (const x of p.people) {
        h.str(x.first).str(x.last).int(x.age).int(x.home).int(x.job?.business ?? -1).str(x.role).str(x.livelihood);
        h.int(x.appearance.heightCm).int(Math.round(x.appearance.shoeSize * 2));
        for (const v of Object.values(x.traits)) h.int(v);
      }
      for (const r of p.relationships) h.int(r.a).int(r.b).str(r.kind).str(r.detail).int(r.strength);
      for (const l of p.lords) {
        h.int(l.person).int(l.front).ints(l.crew);
        for (const r of l.rackets) for (const x of r.pressured) h.str(r.kind).int(x.person).int(x.weekly);
      }
      digest = h.hex();
    },
    hashInto(h) {
      h.str(digest);
    },
  };
}
