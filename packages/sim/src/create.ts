import { lifeSystem } from "./life";
import { citySystem, populationSystem } from "./systems";
import { World } from "./world";

/** Build a complete world from a seed. Later steps register more systems here. */
export function createWorld(seed: number): World {
  return new World(seed).addSystem(citySystem()).addSystem(populationSystem()).addSystem(lifeSystem());
}

export function runWorld(seed: number, days: number): World {
  const w = createWorld(seed);
  w.runDays(days);
  return w;
}
