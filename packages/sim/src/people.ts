import { buildingDistance, type BuildingKind, type City } from "./city";
import { SURNAMES } from "./names";
import { Rng } from "./rng";

// ---------------------------------------------------------------------------
// Types

export const POPULATION = 300;

export type Sex = "m" | "f";
export type WealthClass = "poor" | "modest" | "comfortable" | "rich";
export type Livelihood = "wage" | "business" | "pension" | "dependent" | "racket";
export type Role = "citizen" | "lord" | "crew";

export interface Traits {
  boldness: number;
  honesty: number;
  temper: number;
  sociability: number;
  greed: number;
  loyalty: number;
  nerve: number;
  observance: number;
  impulsiveness: number;
}

export interface Appearance {
  heightCm: number;
  build: "slight" | "average" | "stocky" | "heavy";
  hair: string;
  coat: string;
  coatColor: string;
  hat: string | null;
  /** US shoe size, in half sizes. */
  shoeSize: number;
  handedness: "left" | "right";
  glasses: boolean;
  moustache: boolean;
}

/** Minutes from midnight; `end` may pass 1440 for overnight shifts. `days` bit 0 = Monday. */
export interface Shift { start: number; end: number; days: number }

export interface Job { business: number; unit: number; building: number; title: string; shift: Shift }

export interface Person {
  id: number;
  first: string;
  last: string;
  sex: Sex;
  age: number;
  appearance: Appearance;
  traits: Traits;
  wealth: number;
  wealthClass: WealthClass;
  household: number;
  home: number;
  homeBuilding: number;
  job: Job | null;
  livelihood: Livelihood;
  role: Role;
  /** For crew: the lord they answer to. */
  lord: number | null;
}

export interface Household { id: number; home: number; members: number[]; wealthClass: WealthClass }

export interface Business {
  id: number;
  unit: number;
  building: number;
  kind: BuildingKind;
  name: string;
  owner: number | null;
  open: Shift;
  staff: number[];
}

export type RelKind = "family" | "friend" | "neighbor" | "coworker" | "rival" | "lover" | "crew" | "racket";

export interface Relationship {
  a: number;
  b: number;
  kind: RelKind;
  /** e.g. spouse, parent (a is parent of b), sibling, affair, courting, protection. */
  detail: string;
  strength: number;
}

export type RacketKind = "protection" | "gambling" | "smuggling" | "loans";
export interface Pressure {
  person: number;
  /** Dollars a week. */
  weekly: number;
  /** Whether the citizen pays the racket or is paid to look away. */
  direction: "pays" | "paid";
}
export interface Racket { kind: RacketKind; pressured: Pressure[] }
export interface CrimeLord { person: number; front: number; crew: number[]; rackets: Racket[] }

export interface Population {
  people: Person[];
  households: Household[];
  businesses: Business[];
  relationships: Relationship[];
  lords: CrimeLord[];
}

// ---------------------------------------------------------------------------
// Word lists

const MALE = [
  "Arthur", "Walter", "Harold", "Frank", "George", "Raymond", "Leonard", "Eugene", "Howard", "Stanley",
  "Albert", "Vincent", "Louis", "Joseph", "Samuel", "Edward", "Henry", "Victor", "Ernest", "Clarence",
  "Ralph", "Marcus", "Felix", "Isaac", "Lionel", "Oscar", "Rudolph", "Salvatore", "Tomas", "Wendell",
  "Augustin", "Bernard", "Cyrus", "Desmond", "Elijah", "Floyd", "Gus", "Hiram", "Ignatius", "Jerome",
  "Kenji", "Lorenzo", "Milton", "Nathaniel", "Otis", "Percy", "Reuben", "Sidney", "Thaddeus", "Virgil",
];
const FEMALE = [
  "Evelyn", "Margaret", "Dorothy", "Helen", "Ruth", "Mildred", "Frances", "Lillian", "Irene", "Edith",
  "Lila", "Margot", "Vera", "Rosalind", "Agnes", "Beatrice", "Clara", "Delia", "Esther", "Florence",
  "Gloria", "Hazel", "Ida", "Josephine", "Katherine", "Loretta", "Mabel", "Nora", "Olive", "Pearl",
  "Rita", "Sylvia", "Theresa", "Ursula", "Viola", "Winifred", "Yvonne", "Adele", "Bernice", "Constance",
  "Dolores", "Eleanor", "Faye", "Greta", "Harriet", "Imogen", "June", "Lucille", "Maxine", "Odessa",
];
const HAIR = ["black", "dark brown", "brown", "chestnut", "auburn", "red", "fair", "blond", "sandy"];
const COATS_M = ["overcoat", "trench coat", "raincoat", "pea coat", "wool jacket", "suit jacket", "work jacket", "camel coat"];
const COATS_F = ["swing coat", "trench coat", "raincoat", "wool coat", "fur-collared coat", "cardigan", "belted coat"];
const COAT_COLORS = ["charcoal", "navy", "camel", "brown", "grey", "black", "olive", "burgundy", "tan", "slate"];
const HATS_M = ["fedora", "homburg", "flat cap", "trilby", "porkpie", "fedora", "fedora"];
const HATS_F = ["cloche", "pillbox", "beret", "wide-brimmed hat", "headscarf", "tilt hat"];

const DAYS_ALL = 127;
const WEEKDAYS = 31;
const MON_SAT = 63;
const WED_SUN = 124;

/** Opening hours by kind of business. */
export function openingHours(kind: BuildingKind): Shift {
  switch (kind) {
    case "shop": return { start: 9 * 60, end: 18 * 60, days: MON_SAT };
    case "pawnshop": return { start: 10 * 60, end: 18 * 60, days: MON_SAT };
    case "diner": return { start: 6 * 60, end: 22 * 60, days: DAYS_ALL };
    case "bar": return { start: 16 * 60, end: 26 * 60, days: DAYS_ALL };
    case "club": return { start: 20 * 60, end: 27 * 60, days: WED_SUN };
    case "office": return { start: 9 * 60, end: 17 * 60, days: WEEKDAYS };
    case "factory": return { start: 7 * 60, end: 23 * 60, days: MON_SAT };
    case "warehouse": return { start: 6 * 60, end: 18 * 60, days: MON_SAT };
    case "station": return { start: 5 * 60, end: 24 * 60, days: DAYS_ALL };
    case "bank": return { start: 9 * 60 + 30, end: 15 * 60, days: WEEKDAYS };
    case "newspaper": return { start: 8 * 60, end: 26 * 60, days: MON_SAT };
    case "hotel": case "police": case "exchange": return { start: 0, end: 24 * 60, days: DAYS_ALL };
    default: return { start: 9 * 60, end: 17 * 60, days: WEEKDAYS };
  }
}

const OWNED: BuildingKind[] = ["shop", "pawnshop", "bar", "diner", "club", "warehouse", "factory"];
const FRONT_KINDS: BuildingKind[] = ["bar", "club", "pawnshop", "warehouse", "diner"];

const TITLES: Partial<Record<BuildingKind, string[]>> = {
  shop: ["proprietor", "shop clerk", "shop assistant"],
  pawnshop: ["pawnbroker", "clerk"],
  diner: ["proprietor", "cook", "waitress", "dishwasher", "counterman"],
  bar: ["proprietor", "bartender", "waiter", "barback"],
  club: ["proprietor", "doorman", "bartender", "singer", "cigarette girl", "pianist", "waiter"],
  office: ["clerk", "typist", "bookkeeper", "secretary", "agent", "partner", "office boy"],
  hotel: ["manager", "desk clerk", "night clerk", "porter", "maid", "cook", "bellhop", "doorman"],
  factory: ["owner", "foreman", "machinist", "laborer", "laborer", "packer", "laborer", "fitter"],
  warehouse: ["owner", "warehouseman", "loader", "night watchman", "tally clerk"],
  police: ["captain", "sergeant", "detective", "patrolman", "patrolman", "desk officer", "clerk"],
  exchange: ["supervisor", "switchboard operator", "switchboard operator", "lineman", "records clerk"],
  station: ["stationmaster", "ticket clerk", "porter", "signalman", "baggage clerk", "railway clerk"],
  bank: ["manager", "teller", "teller", "cashier", "guard"],
  newspaper: ["editor", "reporter", "reporter", "typesetter", "pressman", "copy boy", "photographer"],
};

/** Status 0 (manual) .. 3 (professional) of work in each kind of business. */
const STATUS: Partial<Record<BuildingKind, number>> = {
  factory: 0, warehouse: 0, diner: 1, bar: 1, club: 1, hotel: 1, station: 1, shop: 1, pawnshop: 1,
  exchange: 2, police: 2, office: 2.5, bank: 3, newspaper: 2.5,
};
/** Staff a business needs to run; hiring favours places below this. */
const MIN_STAFF: Partial<Record<BuildingKind, number>> = {
  police: 8, exchange: 4, station: 4, hotel: 3, bank: 3, newspaper: 4, factory: 4, diner: 2, bar: 2, club: 3,
};
const WEALTH_STATUS: Record<WealthClass, number> = { poor: 0.3, modest: 1.2, comfortable: 2.3, rich: 3 };

/** The shift worked by the n-th person hired at a business. */
function shiftFor(kind: BuildingKind, n: number, rng: Rng): Shift {
  const sixOfSeven = () => DAYS_ALL & ~(1 << rng.int(0, 6));
  const fiveOfSeven = () => {
    const off = rng.int(0, 6);
    return DAYS_ALL & ~(1 << off) & ~(1 << ((off + 1) % 7));
  };
  const minusWeekday = () => MON_SAT & ~(1 << rng.int(0, 4));
  switch (kind) {
    case "shop": case "pawnshop":
      return n === 0 ? { start: 8 * 60 + 30, end: 18 * 60, days: MON_SAT } : { start: 9 * 60, end: 18 * 60, days: minusWeekday() };
    case "diner":
      return n % 2 === 0 ? { start: 5 * 60 + 30, end: 14 * 60, days: sixOfSeven() } : { start: 14 * 60, end: 22 * 60 + 30, days: sixOfSeven() };
    case "bar":
      return n === 0 ? { start: 15 * 60, end: 25 * 60, days: sixOfSeven() } : { start: 17 * 60, end: 26 * 60 + 30, days: fiveOfSeven() };
    case "club":
      return { start: 19 * 60 + 30, end: 27 * 60 + 30, days: WED_SUN };
    case "office":
      return { start: 9 * 60, end: 17 * 60, days: WEEKDAYS };
    case "bank":
      return { start: 9 * 60, end: 16 * 60, days: WEEKDAYS };
    case "factory":
      return n % 3 === 2 ? { start: 15 * 60, end: 23 * 60, days: WEEKDAYS } : { start: 7 * 60, end: 15 * 60, days: n % 4 === 0 ? MON_SAT : WEEKDAYS };
    case "warehouse":
      return n % 4 === 3 ? { start: 18 * 60, end: 30 * 60, days: fiveOfSeven() } : { start: 6 * 60, end: 14 * 60 + 30, days: MON_SAT & ~(1 << rng.int(0, 5)) };
    case "station":
      return n % 2 === 0 ? { start: 5 * 60, end: 13 * 60, days: fiveOfSeven() } : { start: 13 * 60, end: 21 * 60 + 30, days: fiveOfSeven() };
    case "newspaper":
      return n % 3 === 2 ? { start: 18 * 60, end: 26 * 60, days: MON_SAT & ~(1 << rng.int(0, 4)) } : { start: 9 * 60 + 30, end: 18 * 60, days: MON_SAT & ~(1 << rng.int(0, 4)) };
    case "hotel": case "police": case "exchange": {
      const slot = n % 3;
      const start = [7 * 60, 15 * 60, 23 * 60][slot]!;
      return { start, end: start + 8 * 60, days: fiveOfSeven() };
    }
    default:
      return { start: 9 * 60, end: 17 * 60, days: WEEKDAYS };
  }
}

// ---------------------------------------------------------------------------

export function generatePopulation(city: City, seed: number): Population {
  const root = new Rng(seed).fork("people");
  const rng = root.fork("households");
  const people: Person[] = [];
  const households: Household[] = [];
  const relationships: Relationship[] = [];
  const relKey = new Set<string>();
  const relate = (a: number, b: number, kind: RelKind, detail: string, strength: number) => {
    if (a === b) return;
    const key = `${Math.min(a, b)}-${Math.max(a, b)}-${kind}`;
    if (relKey.has(key)) return;
    relKey.add(key);
    relationships.push({ a, b, kind, detail, strength: Math.max(0, Math.min(100, Math.round(strength))) });
  };

  const usedNames = new Set<string>();
  const trait = () => Math.max(0, Math.min(100, Math.round(50 + root.normal() * 18)));
  const makePerson = (sex: Sex, age: number, last: string, wc: WealthClass): Person => {
    let first = sex === "m" ? rng.pick(MALE) : rng.pick(FEMALE);
    for (let i = 0; i < 20 && usedNames.has(`${first} ${last}`); i++) first = sex === "m" ? rng.pick(MALE) : rng.pick(FEMALE);
    usedNames.add(`${first} ${last}`);
    const traits: Traits = {
      boldness: trait(), honesty: trait(), temper: trait(), sociability: trait(), greed: trait(),
      loyalty: trait(), nerve: trait(), observance: trait(), impulsiveness: trait(),
    };
    const z = Math.max(-2.5, Math.min(2.5, rng.normal()));
    const adultH = sex === "m" ? 175 + z * 7 : 162 + z * 6;
    // Fraction of adult height by age (rough mid-century growth chart).
    const GROWTH = [0.36, 0.45, 0.5, 0.55, 0.59, 0.63, 0.67, 0.7, 0.73, 0.76, 0.79, 0.82, 0.86, 0.9, 0.94, 0.97, 0.99, 1];
    const growth = GROWTH[Math.min(17, age)]!;
    const heightCm = Math.round(adultH * growth);
    const buildRoll = rng.float() + (wc === "rich" ? 0.15 : 0) + (age > 45 ? 0.15 : 0);
    const build = buildRoll < 0.22 ? "slight" : buildRoll < 0.7 ? "average" : buildRoll < 0.93 ? "stocky" : "heavy";
    let hair = rng.pick(HAIR);
    if (age > 70) hair = rng.chance(0.6) ? "white" : "grey";
    else if (age > 52 && rng.chance(0.6)) hair = "grey";
    if (sex === "m" && age > 40 && rng.chance(0.2)) hair = "bald";
    const shoeBase = sex === "m" ? 9.5 + (adultH - 175) / 7 : 7 + (adultH - 162) / 7;
    const shoeSize = age >= 15 ? Math.max(sex === "m" ? 6 : 4, Math.round((shoeBase + rng.normal() * 0.6) * 2) / 2) : Math.max(1, Math.round(age / 2));
    const p: Person = {
      id: people.length, first, last, sex, age,
      appearance: {
        heightCm, build, hair,
        coat: sex === "m" ? rng.pick(COATS_M) : rng.pick(COATS_F),
        coatColor: rng.pick(COAT_COLORS),
        hat: age < 14 ? null : rng.chance(sex === "m" ? 0.85 : 0.6) ? (sex === "m" ? rng.pick(HATS_M) : rng.pick(HATS_F)) : null,
        shoeSize,
        handedness: rng.chance(0.1) ? "left" : "right",
        glasses: rng.chance(age > 45 ? 0.45 : 0.12),
        moustache: sex === "m" && age >= 20 && rng.chance(0.3),
      },
      traits,
      wealth: 0, wealthClass: wc, household: -1, home: -1, homeBuilding: -1,
      job: null, livelihood: "dependent", role: "citizen", lord: null,
    };
    people.push(p);
    return p;
  };

  // --- Households -----------------------------------------------------------
  type Plan = { members: Person[]; wc: WealthClass };
  const plans: Plan[] = [];
  const wcPick = (): WealthClass => (["poor", "modest", "comfortable", "rich"] as const)[rng.weighted([30, 40, 22, 8])]!;
  const opp = (s: Sex): Sex => (s === "m" ? "f" : "m");
  while (people.length < POPULATION) {
    const wc = wcPick();
    const last = rng.pick(SURNAMES);
    const type = rng.weighted([32, 24, 27, 5, 7, 5]);
    const m: Person[] = [];
    const kids = (parentAge: number, n: number) => {
      for (let i = 0; i < n; i++) {
        const age = rng.int(0, Math.min(17, parentAge - 19));
        m.push(makePerson(rng.chance(0.5) ? "m" : "f", age, last, wc));
      }
    };
    if (type === 0) m.push(makePerson(rng.chance(0.5) ? "m" : "f", rng.int(18, 82), last, wc));
    else if (type === 1) {
      const a = rng.int(20, 70);
      const s: Sex = rng.chance(0.5) ? "m" : "f";
      m.push(makePerson(s, a, last, wc), makePerson(opp(s), Math.max(18, a + rng.int(-6, 6)), last, wc));
    } else if (type === 2) {
      const a = rng.int(25, 50);
      m.push(makePerson("m", a, last, wc), makePerson("f", Math.max(20, a + rng.int(-7, 3)), last, wc));
      kids(Math.min(m[0]!.age, m[1]!.age), rng.weighted([0, 40, 35, 18, 7]));
    } else if (type === 3) {
      const a = rng.int(24, 48);
      m.push(makePerson(rng.chance(0.7) ? "f" : "m", a, last, wc));
      kids(a, rng.int(1, 2));
    } else if (type === 4) {
      const a = rng.int(62, 84);
      m.push(makePerson("m", a, last, wc), makePerson("f", Math.max(55, a + rng.int(-6, 3)), last, wc));
    } else {
      const g = rng.int(62, 82);
      const a = rng.int(28, Math.min(48, g - 20));
      m.push(makePerson("m", a, last, wc), makePerson("f", Math.max(20, a + rng.int(-6, 3)), last, wc));
      m.push(makePerson(rng.chance(0.6) ? "f" : "m", g, last, wc));
      kids(Math.min(m[0]!.age, m[1]!.age), rng.weighted([0, 70, 30]));
    }
    plans.push({ members: m, wc });
  }
  // Trim the overshoot from the last households, never removing their last adult.
  while (people.length > POPULATION) {
    const plan = plans[plans.length - 1]!;
    const victim = plan.members.pop()!;
    if (plan.members.length === 0 || !plan.members.some((p) => p.age >= 18)) {
      plans.pop();
      for (const p of plan.members) people.splice(people.indexOf(p), 1);
    }
    people.splice(people.indexOf(victim), 1);
  }
  // Renumber after trimming.
  people.forEach((p, i) => (p.id = i));

  // Homes: score every free dwelling for the household and take the best fit.
  const homeRng = root.fork("homes");
  const occupied = new Set<number>();
  const dwellings = city.units.filter((u) => u.kind === "dwelling");
  const districtPref: Record<WealthClass, Record<string, number>> = {
    poor: { waterfront: 2, industrial: 2, entertainment: 1, residential: 0, downtown: -1 },
    modest: { residential: 1.5, waterfront: 1, industrial: 1, entertainment: 1, downtown: 0 },
    comfortable: { residential: 2, downtown: 1.5, entertainment: 0.5, waterfront: 0, industrial: -1 },
    rich: { residential: 2, downtown: 2, entertainment: 0, waterfront: -1, industrial: -2 },
  };
  // Largest households choose first, so big families are not left without room.
  const order = plans.map((_, i) => i).sort((a, b) => plans[b]!.members.length - plans[a]!.members.length || a - b);
  const homeOf = new Map<number, number>();
  for (const pi of order) {
    const plan = plans[pi]!;
    const size = plan.members.length;
    let best = -1, bestScore = -Infinity;
    for (const u of dwellings) {
      if (occupied.has(u.id) || u.capacity < size) continue;
      const b = city.buildings[u.building]!;
      let score = districtPref[plan.wc][b.district] ?? 0;
      if (b.kind === "house") score += plan.wc === "rich" || plan.wc === "comfortable" ? 2 : plan.wc === "modest" ? 0.5 : -1;
      if (b.kind !== "house" && b.kind !== "apartment") score += plan.wc === "poor" ? 0.5 : -0.5; // flats over shops
      score -= (u.capacity - size) * 0.25; // do not waste big homes
      score += homeRng.float() * 1.5;
      if (score > bestScore) (bestScore = score, best = u.id);
    }
    if (best < 0) throw new Error(`no home for a household of ${size} (seed ${seed})`);
    occupied.add(best);
    homeOf.set(pi, best);
  }
  for (let pi = 0; pi < plans.length; pi++) {
    const plan = plans[pi]!;
    const best = homeOf.get(pi)!;
    const hh: Household = { id: households.length, home: best, members: plan.members.map((p) => p.id), wealthClass: plan.wc };
    households.push(hh);
    for (const p of plan.members) {
      p.household = hh.id;
      p.home = best;
      p.homeBuilding = city.units[best]!.building;
    }
  }
  for (const p of people) {
    const base = { poor: 10, modest: 35, comfortable: 62, rich: 85 }[p.wealthClass];
    p.wealth = Math.max(0, Math.min(100, Math.round(base + root.normal() * 6)));
  }

  // Family ties within households.
  for (const hh of households) {
    const ms = hh.members.map((i) => people[i]!);
    const adults = ms.filter((p) => p.age >= 18);
    const young = ms.filter((p) => p.age < 18);
    // couples are the first two adults planned together
    if (adults.length >= 2 && Math.abs(adults[0]!.age - adults[1]!.age) <= 10 && adults[0]!.sex !== adults[1]!.sex) {
      relate(adults[0]!.id, adults[1]!.id, "family", "spouse", 70 + rng.int(-25, 25));
    }
    for (const c of young)
      for (const a of adults) {
        if (a.age - c.age >= 40) relate(a.id, c.id, "family", "grandparent", 70);
        else if (a.age - c.age >= 15) relate(a.id, c.id, "family", "parent", 80);
      }
    for (let i = 0; i < young.length; i++)
      for (let j = i + 1; j < young.length; j++) relate(young[i]!.id, young[j]!.id, "family", "sibling", 65);
    // a grandparent living with the family is parent of one of the couple
    const elder = adults.find((a) => adults.some((b) => a.age - b.age >= 18));
    if (elder) {
      const child = adults.find((b) => elder.age - b.age >= 18 && b.last === elder.last)!;
      relate(elder.id, child.id, "family", "parent", 70);
    }
    // a lone adult with only another adult (no spouse tie) are siblings
    if (adults.length === 2 && !relKey.has(`${Math.min(adults[0]!.id, adults[1]!.id)}-${Math.max(adults[0]!.id, adults[1]!.id)}-family`)) {
      if (Math.abs(adults[0]!.age - adults[1]!.age) >= 18) {
        const [o, y] = adults[0]!.age > adults[1]!.age ? [adults[0]!, adults[1]!] : [adults[1]!, adults[0]!];
        relate(o.id, y.id, "family", "parent", 70);
      } else relate(adults[0]!.id, adults[1]!.id, "family", "sibling", 60);
    }
  }

  // --- Businesses ------------------------------------------------------------
  const businesses: Business[] = [];
  for (const u of city.units) {
    if (u.kind !== "business" || u.jobSlots <= 0) continue;
    const b = city.buildings[u.building]!;
    businesses.push({
      id: businesses.length, unit: u.id, building: b.id, kind: b.kind,
      name: b.kind === "office" ? u.label : b.name ?? u.label, owner: null, open: openingHours(b.kind), staff: [],
    });
  }
  const shiftRng = root.fork("shifts");
  const hire = (p: Person, biz: Business, title?: string) => {
    const n = biz.staff.length;
    const titles = TITLES[biz.kind] ?? ["worker"];
    const t = title ?? (n === 0 ? titles[0]! : titles[1 + ((n - 1) % (titles.length - 1))] ?? titles[0]!);
    biz.staff.push(p.id);
    p.job = { business: biz.id, unit: biz.unit, building: biz.building, title: t, shift: shiftFor(biz.kind, n, shiftRng) };
    p.livelihood = p.livelihood === "racket" ? "racket" : "wage";
    if (n === 0 && OWNED.includes(biz.kind) && p.role === "citizen") {
      biz.owner = p.id;
      p.livelihood = "business";
    }
  };
  const free = (biz: Business) => city.units[biz.unit]!.jobSlots - biz.staff.length;

  // --- Crime lords and crews (chosen before ordinary hiring) -----------------
  const lrng = root.fork("lords");
  const adultsAll = people.filter((p) => p.age >= 18);
  const lordScore = (p: Person) => p.traits.greed + p.traits.boldness - p.traits.honesty + (p.wealthClass === "rich" ? 30 : p.wealthClass === "comfortable" ? 15 : 0) + lrng.float() * 40;
  const nLords = lrng.int(3, 5);
  const lordCands = adultsAll.filter((p) => p.age >= 30 && p.age <= 66).map((p) => [p, lordScore(p)] as const).sort((x, y) => y[1] - x[1] || x[0].id - y[0].id);
  const lordPeople: Person[] = [];
  const lordHouseholds = new Set<number>();
  for (const [p] of lordCands) {
    if (lordPeople.length >= nLords) break;
    if (lordHouseholds.has(p.household)) continue;
    lordPeople.push(p);
    lordHouseholds.add(p.household);
  }
  const fronts = businesses.filter((b) => FRONT_KINDS.includes(b.kind) && free(b) >= 2);
  const lords: CrimeLord[] = [];
  const takenFronts = new Set<number>();
  for (const p of lordPeople) {
    // the front nearest the lord's home that no other lord holds, spread apart
    let best: Business | undefined, bestD = Infinity;
    for (const f of fronts) {
      if (takenFronts.has(f.id)) continue;
      let d = buildingDistance(city, p.homeBuilding, f.building);
      for (const id of takenFronts) if (buildingDistance(city, businesses[id]!.building, f.building) < 300) d += 2000;
      if (d < bestD) (bestD = d, best = f);
    }
    if (!best) break;
    takenFronts.add(best.id);
    p.role = "lord";
    p.livelihood = "racket";
    best.owner = p.id;
    hire(p, best, "proprietor");
    lords.push({ person: p.id, front: best.id, crew: [], rackets: [] });
  }
  // crews
  const crewCands = adultsAll
    .filter((p) => p.role === "citizen" && p.age <= 52 && !lordHouseholds.has(p.household))
    .map((p) => [p, 100 - p.traits.honesty + p.traits.boldness + p.traits.loyalty * 0.5 + lrng.float() * 40] as const)
    .sort((x, y) => y[1] - x[1] || x[0].id - y[0].id);
  const wants = lords.map(() => lrng.int(3, 5));
  let ci = 0;
  for (let round = 0; round < 5; round++) {
    lords.forEach((lord, i) => {
      if (lord.crew.length >= wants[i]!) return;
      const c = crewCands[ci++]?.[0];
      if (!c) return;
      c.role = "crew";
      c.lord = lord.person;
      c.livelihood = "racket";
      lord.crew.push(c.id);
      const front = businesses[lord.front]!;
      if (lrng.chance(0.5) && free(front) > 0) hire(c, front);
    });
  }

  // --- Ordinary jobs -----------------------------------------------------------
  const jrng = root.fork("jobs");
  const seekers = people.filter((p) => !p.job && p.role !== "lord" && ((p.age >= 18 && p.age < 65) || (p.age >= 16 && jrng.chance(0.3))));
  jrng.shuffle(seekers);
  const homemakerRoll = new Map<number, boolean>();
  for (const p of seekers) {
    if (p.role === "crew" && jrng.chance(0.4)) continue; // full-time hoodlums
    if (p.age >= 18 && p.age < 65) {
      const hh = households[p.household]!;
      const hasKids = hh.members.some((m) => people[m]!.age < 10);
      const home = hasKids && jrng.chance(0.45);
      const idle = jrng.chance(0.07);
      if (home || idle) {
        homemakerRoll.set(p.id, true);
        continue;
      }
    }
    const want = WEALTH_STATUS[p.wealthClass];
    let best: Business | undefined, bestScore = -Infinity;
    for (const b of businesses) {
      if (free(b) <= 0) continue;
      const st = STATUS[b.kind] ?? 1;
      const dist = buildingDistance(city, p.homeBuilding, b.building);
      const short = Math.max(0, (MIN_STAFF[b.kind] ?? 1) - b.staff.length);
      const score = -Math.abs(st - want) * 1.5 - dist / 900 + jrng.float() * 1.2 + (p.age < 18 && st <= 1 ? 1 : 0) + short * 1.5;
      if (score > bestScore) (bestScore = score, best = b);
    }
    if (best) hire(p, best);
  }

  // --- Livelihoods -------------------------------------------------------------
  const earns = (p: Person) => p.livelihood === "wage" || p.livelihood === "business" || p.livelihood === "racket" || p.livelihood === "pension";
  for (const p of people) {
    if (p.job || p.role !== "citizen") continue;
    if (p.age >= 60) p.livelihood = "pension";
    else p.livelihood = "dependent";
  }
  // Every household needs someone bringing money in.
  for (const hh of households) {
    const ms = hh.members.map((i) => people[i]!);
    if (ms.some(earns)) continue;
    const adult = ms.filter((p) => p.age >= 18).sort((a, b) => a.age - b.age || a.id - b.id)[0] ?? ms[0]!;
    const open = businesses.filter((b) => free(b) > 0).sort((a, b) => buildingDistance(city, adult.homeBuilding, a.building) - buildingDistance(city, adult.homeBuilding, b.building) || a.id - b.id)[0];
    if (open) hire(adult, open);
    else adult.livelihood = "pension";
  }
  // Wealth follows work a little.
  for (const p of people) {
    if (p.role === "lord") p.wealth = Math.max(p.wealth, 75);
  }

  // --- Relationships -----------------------------------------------------------
  const rrng = root.fork("relationships");
  const adults = people.filter((p) => p.age >= 18);
  // Extended family across households: grown children and siblings who live apart.
  for (let i = 0; i < 18; i++) {
    const elder = rrng.pick(adults);
    const young = adults.filter((p) => p.household !== elder.household && elder.age - p.age >= 18 && elder.age - p.age <= 40);
    if (young.length) relate(elder.id, rrng.pick(young).id, "family", "parent", 60);
  }
  for (let i = 0; i < 14; i++) {
    const a = rrng.pick(adults);
    const sib = adults.filter((p) => p.household !== a.household && Math.abs(p.age - a.age) <= 8 && p.last === a.last);
    if (sib.length) relate(a.id, rrng.pick(sib).id, "family", "sibling", 55);
  }
  // Neighbours: households in one building, or houses facing the same street segment.
  const byPlace = new Map<string, Household[]>();
  for (const hh of households) {
    const b = city.buildings[city.units[hh.home]!.building]!;
    const key = b.kind === "house" ? `edge${b.frontEdge}` : `b${b.id}`;
    (byPlace.get(key) ?? byPlace.set(key, []).get(key)!).push(hh);
  }
  for (const group of byPlace.values()) {
    for (let i = 0; i < group.length; i++) {
      const others = group.filter((_, j) => j !== i);
      const n = Math.min(others.length, rrng.int(1, 2));
      for (let k = 0; k < n; k++) {
        const ha = group[i]!, hb = rrng.pick(others);
        const pa = ha.members.map((m) => people[m]!).filter((p) => p.age >= 16);
        const pb = hb.members.map((m) => people[m]!).filter((p) => p.age >= 16);
        if (pa.length && pb.length) relate(rrng.pick(pa).id, rrng.pick(pb).id, "neighbor", "", 30 + rrng.int(0, 30));
      }
    }
  }
  // Coworkers.
  for (const b of businesses) {
    const s = b.staff;
    for (let i = 0; i < s.length; i++) {
      const others = s.filter((_, j) => j !== i);
      const n = Math.min(others.length, 3);
      for (let k = 0; k < n; k++) relate(s[i]!, s.length <= 4 ? others[k]! : rrng.pick(others), "coworker", "", 25 + rrng.int(0, 40));
    }
  }
  // Friends.
  const hoodOf = (p: Person) => city.blocks[city.buildings[p.homeBuilding]!.block]!.neighborhood;
  for (const p of people) {
    if (p.age < 6) continue;
    const n = p.age < 18 ? rrng.int(1, 2) : Math.max(1, Math.round(p.traits.sociability / 35) + rrng.int(0, 1));
    const pool = people.filter((q) => q.id !== p.id && q.household !== p.household && (p.age < 18 ? q.age < 18 && Math.abs(q.age - p.age) <= 3 : q.age >= 18));
    if (!pool.length) continue;
    const w = pool.map((q) => {
      let s = 1 / (1 + Math.abs(q.age - p.age) / 6);
      if (hoodOf(q) === hoodOf(p)) s *= 3;
      if (q.job && p.job && q.job.business === p.job.business) s *= 2;
      return s * (0.5 + q.traits.sociability / 100);
    });
    for (let k = 0; k < n; k++) relate(p.id, pool[rrng.weighted(w)]!.id, "friend", "", 40 + rrng.int(0, 45));
  }
  // Rivals.
  for (const p of adults) {
    if (!rrng.chance(0.06 + p.traits.temper / 1500)) continue;
    const near = relationships.filter((r) => (r.a === p.id || r.b === p.id) && (r.kind === "coworker" || r.kind === "neighbor"));
    if (!near.length) continue;
    const r = rrng.pick(near);
    relate(p.id, r.a === p.id ? r.b : r.a, "rival", r.kind === "coworker" ? "work" : "neighbor", 30 + rrng.int(0, 40));
  }
  // Lovers: affairs among the married, and courting singles.
  const spouseOf = new Map<number, number>();
  for (const r of relationships) if (r.kind === "family" && r.detail === "spouse") (spouseOf.set(r.a, r.b), spouseOf.set(r.b, r.a));
  const married = adults.filter((p) => spouseOf.has(p.id) && p.age < 60);
  for (const p of married) {
    if (!rrng.chance(0.04 + p.traits.impulsiveness / 2500)) continue;
    const pool = adults.filter((q) => q.sex !== p.sex && q.household !== p.household && Math.abs(q.age - p.age) <= 12 && q.age < 60);
    if (pool.length) relate(p.id, rrng.pick(pool).id, "lover", "affair", 55 + rrng.int(0, 35));
  }
  const singles = adults.filter((p) => !spouseOf.has(p.id) && p.age < 45);
  for (let i = 0; i < 6; i++) {
    const a = rrng.pick(singles);
    const pool = singles.filter((q) => q.sex !== a.sex && q.household !== a.household && Math.abs(q.age - a.age) <= 8);
    if (pool.length) relate(a.id, rrng.pick(pool).id, "lover", "courting", 50 + rrng.int(0, 40));
  }
  if (!relationships.some((r) => r.kind === "lover") && married.length) {
    const p = married[0]!;
    const q = adults.find((x) => x.sex !== p.sex && x.household !== p.household)!;
    relate(p.id, q.id, "lover", "affair", 60);
  }
  if (!relationships.some((r) => r.kind === "rival")) {
    const r = relationships.find((x) => x.kind === "coworker")!;
    relate(r.a, r.b, "rival", "work", 40);
  }

  // --- Rackets -------------------------------------------------------------------
  const krng = root.fork("rackets");
  const lordIds = new Set(lords.map((l) => l.person));
  for (let i = 0; i < lords.length; i++)
    for (let j = i + 1; j < lords.length; j++)
      if (j === i + 1 || krng.chance(0.3)) relate(lords[i]!.person, lords[j]!.person, "rival", "territory", 60 + krng.int(0, 30));
  const protectedOwners = new Set<number>();
  const squeezedBy = new Map<number, number>();
  for (const lord of lords) {
    const front = businesses[lord.front]!;
    for (const c of lord.crew) relate(lord.person, c, "crew", "boss", 60 + krng.int(0, 30));
    for (let a = 0; a < lord.crew.length; a++)
      for (let b = a + 1; b < lord.crew.length; b++) relate(lord.crew[a]!, lord.crew[b]!, "crew", "", 45 + krng.int(0, 30));
    const citizen = (p: Person) => p.role === "citizen" && p.age >= 18 && !squeezedBy.has(p.id);
    const distTo = (p: Person) => buildingDistance(city, front.building, p.homeBuilding);
    const kinds: RacketKind[] = ["protection", "loans"];
    if (krng.chance(0.6)) kinds.push("gambling");
    if (front.kind === "warehouse" || city.buildings[front.building]!.district === "waterfront" || krng.chance(0.3)) kinds.push("smuggling");
    for (const kind of kinds) {
      const r: Racket = { kind, pressured: [] };
      if (kind === "protection") {
        const owners = businesses
          .filter((b) => b.owner !== null && !lordIds.has(b.owner) && b.id !== front.id && ["shop", "bar", "diner", "pawnshop", "club"].includes(b.kind))
          .filter((b) => !protectedOwners.has(b.owner!) && citizen(people[b.owner!]!))
          .map((b) => [b, buildingDistance(city, front.building, b.building)] as const)
          .filter(([, d]) => d < 900)
          .sort((x, y) => x[1] - y[1] || x[0].id - y[0].id)
          .slice(0, krng.int(2, 5));
        for (const [b] of owners) {
          protectedOwners.add(b.owner!);
          r.pressured.push({ person: b.owner!, weekly: krng.int(5, 20), direction: "pays" });
        }
      } else if (kind === "gambling") {
        const pool = adults.filter((p) => citizen(p) && p.traits.impulsiveness > 55).sort((a, b) => distTo(a) - distTo(b) || a.id - b.id).slice(0, 12);
        krng.shuffle(pool);
        for (const p of pool.slice(0, krng.int(2, 4))) r.pressured.push({ person: p.id, weekly: krng.int(2, 10), direction: "pays" });
      } else if (kind === "loans") {
        const pool = adults.filter((p) => citizen(p) && (p.wealthClass === "poor" || p.wealthClass === "modest")).sort((a, b) => distTo(a) - distTo(b) || a.id - b.id).slice(0, 15);
        krng.shuffle(pool);
        for (const p of pool.slice(0, krng.int(2, 4))) r.pressured.push({ person: p.id, weekly: krng.int(3, 15), direction: "pays" });
      } else {
        const pool = adults.filter((p) => citizen(p) && p.job && ["warehouse", "station", "factory"].includes(businesses[p.job.business]!.kind));
        krng.shuffle(pool);
        for (const p of pool.slice(0, krng.int(1, 3))) r.pressured.push({ person: p.id, weekly: krng.int(5, 25), direction: "paid" });
      }
      for (const x of r.pressured) {
        squeezedBy.set(x.person, lord.person);
        relate(lord.person, x.person, "racket", kind, 20 + krng.int(0, 30));
      }
      if (r.pressured.length) lord.rackets.push(r);
    }
  }

  // --- Connect any stragglers to the main web ------------------------------------
  connect(people, relationships, relate, city);

  return { people, households, businesses, relationships, lords };
}

function connect(
  people: Person[],
  relationships: Relationship[],
  relate: (a: number, b: number, kind: RelKind, detail: string, s: number) => void,
  city: City,
): void {
  for (let guard = 0; guard < people.length; guard++) {
    const adj = new Map<number, number[]>();
    for (const r of relationships) {
      (adj.get(r.a) ?? adj.set(r.a, []).get(r.a)!).push(r.b);
      (adj.get(r.b) ?? adj.set(r.b, []).get(r.b)!).push(r.a);
    }
    const comp = new Array<number>(people.length).fill(-1);
    const sizes: number[] = [];
    for (const p of people) {
      if (comp[p.id]! >= 0) continue;
      const c = sizes.length;
      const q = [p.id];
      comp[p.id] = c;
      for (let i = 0; i < q.length; i++)
        for (const m of adj.get(q[i]!) ?? []) if (comp[m]! < 0) (comp[m] = c, q.push(m));
      sizes.push(q.length);
    }
    if (sizes.length === 1) return;
    const main = sizes.indexOf(Math.max(...sizes));
    // Link the first straggler to the nearest person in the main web, by home distance.
    const lone = people.find((p) => comp[p.id] !== main)!;
    const group = people.filter((p) => comp[p.id] === comp[lone.id]);
    const from = group.find((p) => p.age >= 16) ?? group[0]!;
    let best = -1, bestD = Infinity;
    for (const q of people) {
      if (comp[q.id] !== main || (from.age >= 16) !== (q.age >= 16)) continue;
      const d = buildingDistance(city, from.homeBuilding, q.homeBuilding);
      if (d < bestD) (bestD = d, best = q.id);
    }
    if (best < 0) best = people.find((q) => comp[q.id] === main)!.id;
    relate(from.id, best, from.homeBuilding === people[best]!.homeBuilding ? "neighbor" : "friend", "", 35);
  }
}
