import type { Rng } from "./rng";

// Word lists for generated names. Invented city, mid-century flavour; no real places.

export const CITY_HEADS = [
  "Ash", "Bel", "Cor", "Dun", "Hal", "Mar", "Wes", "Gral", "Stan", "Kel", "Lor", "Brack",
  "Calder", "Fen", "Hart", "Mor", "Thorn", "Ver", "Wick", "Aldren", "Riv", "Sel", "Tarr", "Oster",
];
export const CITY_TAILS = [
  "mere", "ford", "haven", "wick", "ton", "port", "bridge", "field", "gate", "holm", "bury",
  "mouth", "stead", "cross", "water", "dale",
];

export const STREET_WORDS = [
  "Harlan", "Vane", "Mercer", "Larch", "Booth", "Cobb", "Fulton", "Garnet", "Hollis", "Ivers",
  "Jessup", "Kearny", "Lyle", "Morrow", "Nash", "Orchard", "Pruitt", "Quarry", "Rourke", "Sutter",
  "Tanner", "Upton", "Varick", "Walden", "Yardley", "Abbott", "Bramble", "Chandler", "Delancey",
  "Ellery", "Foundry", "Greer", "Hester", "Ingram", "Juniper", "Kestrel", "Linden", "Mulberry",
  "Norris", "Oakum", "Pell", "Ransom", "Sexton", "Thayer", "Ulster", "Vesey", "Whitlock",
  "Calloway", "Dorsey", "Fenwick", "Gilmore", "Hawthorn", "Lockwood", "Pomeroy", "Quill",
  "Rutledge", "Spruce", "Tolliver", "Wexford", "Ashby", "Barrow", "Crane", "Drury", "Emmet",
];
export const SURNAMES = [
  "Abernathy", "Baptiste", "Castellano", "Delacroix", "Esposito", "Fairbanks", "Gallagher",
  "Hargrove", "Ibarra", "Jablonski", "Kowalczyk", "Lindqvist", "McAllister", "Novak", "O'Rourke",
  "Petrakis", "Quintero", "Rosenthal", "Szabo", "Takahashi", "Underhill", "Valente", "Whitaker",
  "Yablonsky", "Zielinski", "Okafor", "Brennan", "Calloway", "Dimitriou", "Engel", "Ferraro",
  "Greenbaum", "Haverford", "Ivanova", "Jansen", "Kaminski", "Lombardi", "Moreau", "Nakamura",
  "Ostrowski", "Pellegrino", "Reyes", "Sorensen", "Thibodeaux", "Vasquez", "Wojcik", "Lindgren",
  "Mahoney", "Castillo", "Fitzgerald", "Halloran", "Kessler", "Marchetti", "Orlov", "Pruett",
];
const ADJ = [
  "Blue", "Gilded", "Silver", "Crimson", "Lucky", "Golden", "Velvet", "Copper", "Black", "Rusty",
  "Green", "Starlit", "Iron", "Scarlet", "Amber", "Midnight", "Little", "Old", "Painted", "Ivory",
];
const NOUN = [
  "Heron", "Lantern", "Anchor", "Fiddle", "Owl", "Swan", "Crown", "Kettle", "Horseshoe", "Gull",
  "Compass", "Pelican", "Thistle", "Lamp", "Rooster", "Stag", "Mermaid", "Tavern", "Star", "Hound",
];
const TRADES = [
  "Hardware", "Grocery", "Tailors", "Pharmacy", "Bakery", "Butcher", "Tobacconist", "Haberdashery",
  "Shoe Repair", "Barber", "Florist", "Stationers", "Radio Repair", "Delicatessen", "Laundry",
  "Watchmaker", "Hatters", "Newsstand", "Dry Goods", "Bookshop",
];
const FIRMS = [
  "Insurance", "Shipping Agents", "Attorneys", "Accountants", "Brokers", "Import Co.",
  "Freight Co.", "Realty", "Advertising", "Surveyors", "Mutual Assurance", "Trust Co.",
];
const WORKS = [
  "Textile Works", "Iron Foundry", "Cannery", "Brewery", "Machine Works", "Paper Mill",
  "Tannery", "Rope Works", "Glassworks", "Soap Works", "Bottling Co.", "Tool & Die",
];
const NEIGHBORHOOD: Record<string, string[]> = {
  downtown: ["Downtown", "Civic Square", "Exchange Row", "Market Center"],
  railyards: ["Rail Yards"],
  waterfront: ["Waterfront", "Lower Wharf", "Quayside", "The Docks", "Pier End"],
  residential: ["Old Quarter", "Elm Heights", "Northfield", "Garden Hill", "Saint Agnes", "Brickhill", "Linden Park", "The Terraces"],
  industrial: ["Millside", "Foundry Flats", "Smoketown", "Kiln Row", "The Works"],
  entertainment: ["The Strip", "Lantern Row", "Theatre Lane", "Bright Lights", "Lower Broadway"],
};

/** Draws names without repeats within one city. */
export class NameBook {
  private used = new Set<string>();
  constructor(private rng: Rng) {}

  private unique(make: () => string): string {
    for (let i = 0; i < 200; i++) {
      const n = make();
      if (!this.used.has(n)) {
        this.used.add(n);
        return n;
      }
    }
    // Deterministic fallback: number the last candidate.
    let k = 2;
    const base = make();
    while (this.used.has(`${base} ${k}`)) k++;
    this.used.add(`${base} ${k}`);
    return `${base} ${k}`;
  }

  city(): string {
    return this.unique(() => {
      const h = this.rng.pick(CITY_HEADS);
      const t = this.rng.pick(CITY_TAILS);
      const s = h + t;
      return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
    });
  }

  street(kind: "Street" | "Avenue"): string {
    return this.unique(() => `${this.rng.pick(STREET_WORDS)} ${kind}`);
  }

  neighborhood(district: string): string {
    const list = NEIGHBORHOOD[district] ?? ["Quarter"];
    const free = list.filter((n) => !this.used.has(n));
    if (free.length === 0) return this.unique(() => `${this.rng.pick(list)}`);
    const n = this.rng.pick(free);
    this.used.add(n);
    return n;
  }

  business(kind: string, cityName: string): string {
    const r = this.rng;
    return this.unique(() => {
      switch (kind) {
        case "shop":
          return r.chance(0.5) ? `${r.pick(SURNAMES)}'s ${r.pick(TRADES)}` : `${r.pick(STREET_WORDS)} ${r.pick(TRADES)}`;
        case "pawnshop":
          return r.chance(0.5) ? `${r.pick(SURNAMES)} Loans & Pawn` : `The ${r.pick(ADJ)} Pawnbroker`;
        case "office":
          return r.chance(0.5)
            ? `${r.pick(SURNAMES)} & ${r.pick(SURNAMES)} ${r.pick(FIRMS)}`
            : `${r.pick(SURNAMES)} ${r.pick(FIRMS)}`;
        case "officeBuilding":
          return `The ${r.pick(SURNAMES)} Building`;
        case "hotel":
          return r.chance(0.5) ? `Hotel ${r.pick(STREET_WORDS)}` : `The ${r.pick(["Grand", "Regent", "Majestic", "Imperial", "Commodore", "Palace", "Excelsior", "Ambassador"])} Hotel`;
        case "bar":
          return `The ${r.pick(ADJ)} ${r.pick(NOUN)}`;
        case "club":
          return `Club ${r.pick(["Paradiso", "Mirage", "Zanzibar", "Tropicana", "Moonglow", "Cascade", "Starlight", "Riviera"])}`;
        case "diner":
          return `${r.pick(SURNAMES)}'s ${r.pick(["Diner", "Lunch Room", "Cafe", "Grill", "Coffee Shop"])}`;
        case "factory":
          return `${r.pick(SURNAMES)} ${r.pick(WORKS)}`;
        case "warehouse":
          return `${r.pick(SURNAMES)} ${r.pick(["Storage", "Warehousing", "Bonded Stores", "Cold Store", "Depot"])}`;
        case "police":
          return `${cityName} Police Headquarters`;
        case "exchange":
          return `${cityName} Telephone Exchange`;
        case "station":
          return `${cityName} Central Station`;
        case "bank":
          return `${cityName} ${r.pick(["Savings Bank", "Merchants Bank", "Trust & Savings", "National Bank"])}`;
        case "newspaper":
          return `The ${cityName} ${r.pick(["Courier", "Herald", "Evening Star", "Gazette", "Ledger"])}`;
        default:
          return `${r.pick(SURNAMES)} ${kind}`;
      }
    });
  }
}
