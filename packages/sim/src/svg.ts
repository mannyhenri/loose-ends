import type { BuildingKind, City, District } from "./city";

// Map export in the paper-map manner of docs/design/city-map.png.

const PAPER = "#d8c7a0";
const INK = "#2a241c";
const WATER = "#5f7f95";
const DISTRICT_TINT: Record<District, string> = {
  downtown: "#cdb88c",
  entertainment: "#d6b08a",
  residential: "#d3c39a",
  industrial: "#bfae8a",
  waterfront: "#c6b892",
};
const KIND_FILL: Record<BuildingKind, string> = {
  house: "#a8916a", apartment: "#957d58", shop: "#b08d5e", pawnshop: "#9c6b3f", office: "#7f6a4d",
  hotel: "#8a5a3c", bar: "#a2503a", club: "#b23b33", diner: "#b0703f", factory: "#6b6152",
  warehouse: "#7c705c", police: "#3e5a78", exchange: "#3f6b6b", station: "#4f4a6e", bank: "#6e6a3a",
  newspaper: "#5e5348",
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;");
const f = (n: number) => (Math.round(n * 10) / 10).toString();

export function cityToSvg(city: City): string {
  const pad = 70;
  const W = city.width + pad * 2;
  const H = city.height + pad * 2 + 40;
  const o: string[] = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad - 40} ${W} ${H}" width="${W * 1.2}" height="${H * 1.2}" font-family="Georgia, serif">`);
  o.push(`<rect x="${-pad}" y="${-pad - 40}" width="${W}" height="${H}" fill="${PAPER}"/>`);
  for (const b of city.blocks) {
    if (b.use === "river") {
      // embankment and towpath between the streets and the water
      o.push(`<rect x="${b.x0 + 5}" y="${b.y0 + 5}" width="${b.x1 - b.x0 - 10}" height="${b.y1 - b.y0 - 10}" fill="#b9ad8a" opacity="0.6"/>`);
      continue;
    }
    const fill = b.use === "park" ? "#a9b38a" : b.use === "railyard" ? "#b3a98f" : DISTRICT_TINT[b.district];
    o.push(`<rect x="${b.x0 + 5}" y="${b.y0 + 5}" width="${b.x1 - b.x0 - 10}" height="${b.y1 - b.y0 - 10}" fill="${fill}" opacity="0.9"/>`);
    if (b.use === "park")
      for (let i = 0; i < 6; i++)
        o.push(`<circle cx="${f(b.x0 + 20 + ((i * 37) % (b.x1 - b.x0 - 40)))}" cy="${f(b.y0 + 25 + ((i * 23) % (b.y1 - b.y0 - 50)))}" r="6" fill="#7f8f62"/>`);
  }
  // river
  const top = city.river.points.map(([x, y]) => `${f(x)},${f(y - city.river.halfWidth)}`);
  const bot = [...city.river.points].reverse().map(([x, y]) => `${f(x)},${f(y + city.river.halfWidth)}`);
  o.push(`<polygon points="${[...top, ...bot].join(" ")}" fill="${WATER}" stroke="#3d5566" stroke-width="2"/>`);
  // streets
  for (const e of city.edges) {
    const a = city.nodes[e.a]!, b = city.nodes[e.b]!;
    const w = e.bridge ? 16 : 13;
    o.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${INK}" stroke-width="${w + 3}" stroke-linecap="square"/>`);
    o.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${e.bridge ? "#b9a77f" : "#e6d8b4"}" stroke-width="${w}" stroke-linecap="square"/>`);
  }
  // buildings
  for (const b of city.buildings) {
    o.push(`<rect x="${f(b.x0 + 1)}" y="${f(b.y0 + 1)}" width="${f(b.x1 - b.x0 - 2)}" height="${f(b.y1 - b.y0 - 2)}" fill="${KIND_FILL[b.kind]}" stroke="${INK}" stroke-width="0.8"><title>${esc(`${b.name ?? b.kind} — ${b.address}`)}</title></rect>`);
  }
  // rail
  const rail = city.rail.map(([x, y]) => `${f(x)},${f(y)}`).join(" ");
  o.push(`<polyline points="${rail}" fill="none" stroke="${INK}" stroke-width="5"/>`);
  o.push(`<polyline points="${rail}" fill="none" stroke="${PAPER}" stroke-width="2.5" stroke-dasharray="6 6"/>`);
  // tram lines
  const tramColors = ["#1d1d1d", "#5a2e1e", "#20384a"];
  city.tramLines.forEach((t, i) => {
    const pts = t.nodes.map((n) => `${city.nodes[n]!.x + (i - 1) * 3},${city.nodes[n]!.y + (i - 1) * 3}`).join(" ");
    o.push(`<polyline points="${pts}" fill="none" stroke="${tramColors[i % 3]}" stroke-width="2" stroke-dasharray="7 4"/>`);
    for (const s of t.stops) {
      const n = city.nodes[s]!;
      o.push(`<circle cx="${n.x + (i - 1) * 3}" cy="${n.y + (i - 1) * 3}" r="4" fill="${PAPER}" stroke="${tramColors[i % 3]}" stroke-width="2"/>`);
    }
  });
  // civic pins
  for (const b of city.buildings) {
    if (!["police", "exchange", "station", "bank", "newspaper", "hotel"].includes(b.kind)) continue;
    const x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2;
    o.push(`<circle cx="${f(x)}" cy="${f(y)}" r="5" fill="#a3291f" stroke="${INK}"/>`);
    o.push(`<text x="${f(x + 8)}" y="${f(y + 4)}" font-size="10" fill="${INK}" stroke="${PAPER}" stroke-width="3" paint-order="stroke">${esc(b.name ?? b.kind)}</text>`);
  }
  // street names (one label per street)
  const labelled = new Set<number>();
  for (const e of city.edges) {
    if (labelled.has(e.street)) continue;
    const a = city.nodes[e.a]!, b = city.nodes[e.b]!;
    const s = city.streets[e.street]!;
    const vertical = a.x === b.x;
    if (e.bridge) continue;
    labelled.add(e.street);
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    o.push(`<text x="${x}" y="${y}" font-size="7" fill="${INK}" text-anchor="middle" dominant-baseline="middle" letter-spacing="0.6" transform="${vertical ? `rotate(-90 ${x} ${y})` : ""}">${esc(s.name.toUpperCase())}</text>`);
  }
  // neighbourhood names
  for (const n of city.neighborhoods) {
    const bs = n.blocks.map((i) => city.blocks[i]!);
    const x = bs.reduce((t, b) => t + (b.x0 + b.x1) / 2, 0) / bs.length;
    const y = bs.reduce((t, b) => t + (b.y0 + b.y1) / 2, 0) / bs.length;
    o.push(`<text x="${f(x)}" y="${f(y)}" font-size="15" font-weight="bold" fill="${INK}" text-anchor="middle" letter-spacing="2" stroke="${PAPER}" stroke-width="4" paint-order="stroke" opacity="0.85">${esc(n.name.toUpperCase())}</text>`);
  }
  o.push(`<text x="${-pad + 20}" y="${-pad - 8}" font-size="34" letter-spacing="5" fill="${INK}">${esc(city.name.toUpperCase())}</text>`);
  o.push(`<text x="${-pad + 22}" y="${-pad + 10}" font-size="11" letter-spacing="3" fill="${INK}">CITY MAP — SEED ${city.seed}</text>`);
  o.push(`</svg>`);
  return o.join("\n");
}
