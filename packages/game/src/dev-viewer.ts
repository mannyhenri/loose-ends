import {
  buildingDoorPoint, cityToSvg, createWorld, formatDate, lightsOn, skyLux, sunElevation,
  dayOf, tickOfDay, TICK_MINUTES, TICKS_PER_HOUR, type LogEvent, type World,
} from "@loose-ends/sim";

/**
 * Developer viewer: runs the real simulation in the page and shows where everyone is.
 * It is a window onto the sim for checking behaviour, not the game's art (that starts at
 * Step 19). Nothing here feeds back into the world.
 */

interface Trip { t0: number; t1: number; pts: [number, number][]; cum: number[]; mode: string; purpose: string }

const ACTIVITY_COLOR: Record<string, string> = {
  sleep: "#4b4a55", work: "#2f5f8f", home: "#7a6a4a",
};
const MODE_COLOR: Record<string, string> = { walk: "#1d1a16", tram: "#1f7a7a", car: "#b3332b" };

export interface ViewerUi {
  canvas: HTMLCanvasElement;
  panel: HTMLElement;
}

export function startDevViewer(ui: ViewerUi, initialSeed = 1): void {
  const { canvas, panel } = ui;
  const ctx = canvas.getContext("2d")!;

  let world!: World;
  let logIdx = 0;
  let trips = new Map<number, Trip>();
  let simTime = 0; // fractional ticks
  let speed = 2; // ticks per real second
  let paused = false;
  let bg: HTMLImageElement | null = null;
  let bgBox = [0, 0, 1, 1];
  let litBuildings = new Set<number>();
  let litTick = -1;
  let selected: number | null = null;
  let selectedBuilding: number | null = null;
  let view = { x: 0, y: 0, s: 1 };
  let jitter: [number, number][] = [];
  let rainDrops: [number, number, number][] = [];

  function load(seed: number): void {
    world = createWorld(seed);
    logIdx = 0;
    trips = new Map();
    selected = null;
    selectedBuilding = null;
    litTick = -1;
    const start = 6 * TICKS_PER_HOUR; // begin at 06:00 on day 0
    world.runUntil(start);
    simTime = start;
    consumeLog();

    const svg = cityToSvg(world.city);
    const vb = /viewBox="([-\d. ]+)"/.exec(svg)![1]!.split(" ").map(Number);
    bgBox = vb;
    const hi = svg.replace(/ width="[\d.]+" height="[\d.]+"/, ` width="${vb[2]! * 3}" height="${vb[3]! * 3}"`);
    const img = new Image();
    img.onload = () => (bg = img);
    img.src = URL.createObjectURL(new Blob([hi], { type: "image/svg+xml" }));

    // a fixed spot inside a building for each person, so indoor dots don't stack
    jitter = world.pop.people.map((p) => {
      const h = (p.id * 2654435761) >>> 0;
      return [((h & 0xffff) / 0xffff) * 0.7 + 0.15, (((h >>> 16) & 0xffff) / 0xffff) * 0.7 + 0.15];
    });
    rainDrops = Array.from({ length: 400 }, (_, i) => [((i * 7919) % 1000) / 1000, ((i * 104729) % 1000) / 1000, 0.6 + ((i * 31) % 40) / 100]);
    fit();
    renderPanel();
  }

  function fit(): void {
    const [x, y, w, h] = bgBox as [number, number, number, number];
    const s = Math.min(canvas.width / w, canvas.height / h);
    view = { s, x: (canvas.width - w * s) / 2 - x * s, y: (canvas.height - h * s) / 2 - y * s };
  }

  function buildingOfPlace(place: string): number | null {
    const [k, id] = place.split(":");
    if (k === "room") return world.city.rooms[Number(id)]!.building;
    if (k === "bldg") return Number(id);
    return null;
  }

  function consumeLog(): void {
    const all = world.log.all();
    for (; logIdx < all.length; logIdx++) {
      const e = all[logIdx]!;
      if (e.kind === "depart") {
        const d = e.data as { to: number; route: number[]; eta: number; mode: string; purpose: string };
        const fromB = buildingOfPlace(e.place);
        const toB = world.city.rooms[d.to]!.building;
        const pts: [number, number][] = [];
        if (fromB !== null) pts.push(buildingDoorPoint(world.city, fromB));
        for (const n of d.route) pts.push([world.city.nodes[n]!.x, world.city.nodes[n]!.y]);
        pts.push(buildingDoorPoint(world.city, toB));
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
        trips.set(e.people[0]!, { t0: e.tick, t1: d.eta, pts, cum, mode: d.mode, purpose: d.purpose });
      } else if (e.kind === "arrive" || e.kind === "turned_away") {
        trips.delete(e.people[0]!);
      }
    }
  }

  function positionOf(p: number): [number, number] | null {
    const trip = trips.get(p);
    if (trip) {
      const f = Math.max(0, Math.min(1, (simTime - trip.t0) / Math.max(1, trip.t1 - trip.t0)));
      const total = trip.cum[trip.cum.length - 1]!;
      const d = f * total;
      let i = 1;
      while (i < trip.cum.length - 1 && trip.cum[i]! < d) i++;
      const a = trip.pts[i - 1]!, b = trip.pts[i] ?? a;
      const seg = trip.cum[i]! - trip.cum[i - 1]!;
      const u = seg > 0 ? (d - trip.cum[i - 1]!) / seg : 0;
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    }
    const room = world.life.roomOf(p);
    if (room < 0) return null;
    const b = world.city.buildings[world.city.rooms[room]!.building]!;
    const [jx, jy] = jitter[p]!;
    return [b.x0 + (b.x1 - b.x0) * jx, b.y0 + (b.y1 - b.y0) * jy];
  }

  function updateLights(): void {
    const t = world.tick;
    if (t === litTick) return;
    litTick = t;
    litBuildings = new Set();
    const sky = skyLux(sunElevation(dayOf(t), tickOfDay(t) * TICK_MINUTES), world.weather.at(t));
    for (const r of world.city.rooms) {
      if (litBuildings.has(r.building)) continue;
      if (lightsOn(world, r.id, sky)) litBuildings.add(r.building);
    }
  }

  // ---- drawing -------------------------------------------------------------

  const W = (x: number) => x * view.s + view.x;
  const H = (y: number) => y * view.s + view.y;

  function draw(): void {
    const t = world.tick;
    const weather = world.weather.at(t);
    const sky = skyLux(sunElevation(dayOf(t), tickOfDay(t) * TICK_MINUTES), weather);
    const dark = Math.max(0, Math.min(0.78, (3.5 - Math.log10(Math.max(sky, 0.001))) / 5));

    ctx.fillStyle = "#1a1712";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (bg) ctx.drawImage(bg, W(bgBox[0]!), H(bgBox[1]!), bgBox[2]! * view.s, bgBox[3]! * view.s);

    // night
    ctx.fillStyle = `rgba(12,16,38,${dark})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // lit windows and street lamps glow through the dark
    if (dark > 0.15) {
      updateLights();
      ctx.globalCompositeOperation = "lighter";
      for (const id of litBuildings) {
        const b = world.city.buildings[id]!;
        ctx.fillStyle = `rgba(255,190,90,${0.35 * dark})`;
        ctx.fillRect(W(b.x0) + 1, H(b.y0) + 1, (b.x1 - b.x0) * view.s - 2, (b.y1 - b.y0) * view.s - 2);
      }
      if (world.weather.lampsOn()) {
        for (const e of world.city.edges) {
          const a = world.city.nodes[e.a]!, b = world.city.nodes[e.b]!;
          for (const f of [0, 0.5]) {
            const x = W(a.x + (b.x - a.x) * f), y = H(a.y + (b.y - a.y) * f);
            const r = 14 * view.s;
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, `rgba(255,220,150,${0.5 * dark})`);
            g.addColorStop(1, "rgba(255,220,150,0)");
            ctx.fillStyle = g;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
          }
        }
      }
      ctx.globalCompositeOperation = "source-over";
    }

    // fog
    if (weather.fog > 0) {
      ctx.fillStyle = `rgba(200,200,195,${(weather.fog / 100) * 0.45})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // people
    const r = Math.max(1.6, 2.2 * view.s);
    for (const person of world.pop.people) {
      const pos = positionOf(person.id);
      if (!pos) continue;
      const trip = trips.get(person.id);
      ctx.fillStyle = trip ? MODE_COLOR[trip.mode] ?? "#000" : ACTIVITY_COLOR[world.life.activityOf(person.id)] ?? "#c08a2e";
      if (trip && dark > 0.4) ctx.fillStyle = trip.mode === "walk" ? "#f2e6c8" : ctx.fillStyle;
      ctx.beginPath();
      ctx.arc(W(pos[0]), H(pos[1]), trip ? r * 1.15 : r * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    // selection
    if (selected !== null) {
      const trip = trips.get(selected);
      if (trip) {
        ctx.strokeStyle = "rgba(220,60,40,0.8)";
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        trip.pts.forEach(([x, y], i) => (i ? ctx.lineTo(W(x), H(y)) : ctx.moveTo(W(x), H(y))));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const pos = positionOf(selected);
      if (pos) {
        ctx.strokeStyle = "#e0402c";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(W(pos[0]), H(pos[1]), r * 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (selectedBuilding !== null) {
      const b = world.city.buildings[selectedBuilding]!;
      ctx.strokeStyle = "#e0402c";
      ctx.lineWidth = 2;
      ctx.strokeRect(W(b.x0), H(b.y0), (b.x1 - b.x0) * view.s, (b.y1 - b.y0) * view.s);
    }

    // rain, in screen space
    if (weather.rain > 0) {
      const n = Math.round((weather.rain / 100) * rainDrops.length);
      const slant = 0.15 + weather.wind * 0.03;
      ctx.strokeStyle = `rgba(190,205,220,${0.25 + 0.2 * (1 - dark)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const phase = (performance.now() / 600) % 1;
      for (let i = 0; i < n; i++) {
        const [u, v, len] = rainDrops[i]!;
        const x = u * canvas.width;
        const y = ((v + phase * len * 2) % 1) * canvas.height;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 14 * slant * len, y + 14 * len);
      }
      ctx.stroke();
    }
  }

  // ---- side panel ------------------------------------------------------------

  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const name = (p: number) => `${world.pop.people[p]!.first} ${world.pop.people[p]!.last}`;
  function describeEvent(e: LogEvent, me: number): string {
    const time = formatTick(e.tick);
    if (e.kind === "depart") {
      const d = e.data as { purpose: string; mode: string; to: number };
      return `${time} leaves for ${d.purpose} (${d.mode}) → ${esc(placeName(`room:${d.to}`))}`;
    }
    if (e.kind === "meet") return `${time} with ${e.people.filter((x) => x !== me).map(name).map(esc).join(", ")}`;
    if (e.kind === "turned_away") return `${time} turned away at ${esc(placeName(e.place))}`;
    return `${time} ${e.kind} — ${esc(placeName(e.place))}`;
  }
  function formatTick(t: number): string {
    const m = tickOfDay(t) * TICK_MINUTES;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  }
  function placeName(place: string): string {
    const [k, id] = place.split(":");
    if (k === "room") {
      const r = world.city.rooms[Number(id)]!;
      const b = world.city.buildings[r.building]!;
      return `${r.type}, ${b.name ? b.name + ", " : ""}${b.address}`;
    }
    if (k === "bldg") {
      const b = world.city.buildings[Number(id)]!;
      return `${b.name ? b.name + ", " : ""}${b.address}`;
    }
    return place;
  }

  let panelTick = -1;
  function renderPanel(force = false): void {
    const t = world.tick;
    if (!force && t === panelTick) return;
    panelTick = t;
    const w = world.weather.at(t);
    const sky = skyLux(sunElevation(dayOf(t), tickOfDay(t) * TICK_MINUTES), w);
    const counts: Record<string, number> = {};
    let walk = 0, tram = 0, car = 0;
    for (const p of world.pop.people) {
      const trip = trips.get(p.id);
      if (trip) trip.mode === "walk" ? walk++ : trip.mode === "tram" ? tram++ : car++;
      else counts[world.life.activityOf(p.id)] = (counts[world.life.activityOf(p.id)] ?? 0) + 1;
    }
    const weatherText = w.kind === "rain" ? `rain (${w.rain}/100)` : w.kind === "fog" ? `fog (${w.fog}/100)` : w.kind;
    let html = `
      <h1>${esc(world.city.name)}</h1>
      <div class="when">${esc(formatDate(t))} &nbsp; <b>${formatTick(t)}</b></div>
      <div class="row">Weather: ${weatherText}, wind ${w.wind} m/s, cloud ${w.cloud}%</div>
      <div class="row">Daylight: ${sky < 10 ? sky.toFixed(2) : Math.round(sky).toLocaleString()} lux · street lamps ${world.weather.lampsOn() ? "on" : "off"}</div>
      <h2>Where everyone is</h2>
      <div class="legend">
        <span><i style="background:${MODE_COLOR.walk}"></i>walking ${walk}</span>
        <span><i style="background:${MODE_COLOR.tram}"></i>tram ${tram}</span>
        <span><i style="background:${MODE_COLOR.car}"></i>car ${car}</span>
        ${Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) =>
          `<span><i style="background:${ACTIVITY_COLOR[k] ?? "#c08a2e"}"></i>${esc(k)} ${n}</span>`).join("")}
      </div>`;
    if (selected !== null) {
      const p = world.pop.people[selected]!;
      const job = p.job ? `${esc(p.job.title)}, ${esc(world.pop.businesses[p.job.business]!.name)}` : "no job";
      const trip = trips.get(selected);
      const now = trip ? `on the way (${trip.purpose}, ${trip.mode})` : `${world.life.activityOf(selected)} — ${esc(placeName(`room:${world.life.roomOf(selected)}`))}`;
      const recent: string[] = [];
      const all = world.log.all();
      for (let i = all.length - 1; i >= 0 && recent.length < 14; i--) {
        const e = all[i]!;
        if (e.tick < t - 2 * 288) break;
        if (e.people.includes(selected) && ["depart", "arrive", "meet", "turned_away", "sleep", "wake"].includes(e.kind)) recent.push(describeEvent(e, selected));
      }
      html += `
        <h2>${esc(name(selected))}</h2>
        <div class="row">${p.age}, ${p.sex === "f" ? "woman" : "man"} · ${esc(p.role)} · ${esc(p.wealthClass)}</div>
        <div class="row">${job}</div>
        <div class="row">Home: ${esc(world.city.buildings[p.homeBuilding]!.address)}</div>
        <div class="row"><b>Now:</b> ${now}</div>
        <ul class="log">${recent.map((s) => `<li>${s}</li>`).join("")}</ul>`;
    } else if (selectedBuilding !== null) {
      const b = world.city.buildings[selectedBuilding]!;
      const inside = world.pop.people.filter((p) => !trips.has(p.id) && world.life.roomOf(p.id) >= 0 && world.city.rooms[world.life.roomOf(p.id)]!.building === b.id);
      html += `
        <h2>${esc(b.name ?? b.kind)}</h2>
        <div class="row">${esc(b.address)} · ${b.kind} · ${b.floors} floor${b.floors > 1 ? "s" : ""}</div>
        <div class="row">${inside.length} inside</div>
        <ul class="log">${inside.slice(0, 30).map((p) => `<li><a data-p="${p.id}">${esc(name(p.id))}</a> — ${world.life.activityOf(p.id)}, ${world.city.rooms[world.life.roomOf(p.id)]!.type}</li>`).join("")}</ul>`;
    } else {
      html += `<p class="hint">Click a dot to follow a resident, or a building to see who is inside. Scroll to zoom, drag to pan.</p>`;
    }
    panel.querySelector(".info")!.innerHTML = html;
  }

  // ---- controls ---------------------------------------------------------------

  const controls = panel.querySelector(".controls")!;
  controls.innerHTML = `
    <button data-act="pause">Pause</button>
    <button data-speed="1">5 min/s</button>
    <button data-speed="2" class="on">10 min/s</button>
    <button data-speed="12">1 h/s</button>
    <button data-speed="48">4 h/s</button>
    <label>Seed <input type="number" value="${initialSeed}" min="1" style="width:5em"></label>
    <button data-act="seed">New city</button>`;
  controls.addEventListener("click", (ev) => {
    const btn = (ev.target as HTMLElement).closest("button");
    if (!btn) return;
    if (btn.dataset.speed) {
      speed = Number(btn.dataset.speed);
      controls.querySelectorAll("[data-speed]").forEach((b) => b.classList.toggle("on", b === btn));
    } else if (btn.dataset.act === "pause") {
      paused = !paused;
      btn.textContent = paused ? "Play" : "Pause";
    } else if (btn.dataset.act === "seed") {
      load(Number(controls.querySelector("input")!.value) || 1);
    }
  });
  panel.querySelector(".info")!.addEventListener("click", (ev) => {
    const a = (ev.target as HTMLElement).closest("a[data-p]") as HTMLElement | null;
    if (a) {
      selected = Number(a.dataset.p);
      selectedBuilding = null;
      renderPanel(true);
    }
  });

  let drag: { x: number; y: number; moved: boolean } | null = null;
  canvas.addEventListener("mousedown", (e) => (drag = { x: e.offsetX, y: e.offsetY, moved: false }));
  window.addEventListener("mouseup", () => setTimeout(() => (drag = null)));
  canvas.addEventListener("mousemove", (e) => {
    if (!drag || !(e.buttons & 1)) return;
    const dx = e.offsetX - drag.x, dy = e.offsetY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    view.x += dx * devicePixelRatio;
    view.y += dy * devicePixelRatio;
    drag.x = e.offsetX;
    drag.y = e.offsetY;
  });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const k = Math.exp(-e.deltaY * 0.0015);
    const mx = e.offsetX * devicePixelRatio, my = e.offsetY * devicePixelRatio;
    view.x = mx - (mx - view.x) * k;
    view.y = my - (my - view.y) * k;
    view.s *= k;
  }, { passive: false });
  canvas.addEventListener("click", (e) => {
    if (drag?.moved) return;
    const mx = e.offsetX * devicePixelRatio, my = e.offsetY * devicePixelRatio;
    let best = -1, bd = 12 * devicePixelRatio;
    for (const p of world.pop.people) {
      const pos = positionOf(p.id);
      if (!pos) continue;
      const d = Math.hypot(W(pos[0]) - mx, H(pos[1]) - my);
      if (d < bd) (bd = d, (best = p.id));
    }
    selected = best >= 0 ? best : null;
    selectedBuilding = null;
    if (best < 0) {
      const wx = (mx - view.x) / view.s, wy = (my - view.y) / view.s;
      const b = world.city.buildings.find((b) => wx >= b.x0 && wx <= b.x1 && wy >= b.y0 && wy <= b.y1);
      selectedBuilding = b ? b.id : null;
    }
    renderPanel(true);
  });

  function resize(): void {
    const old = { w: canvas.width, h: canvas.height };
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = canvas.clientHeight * devicePixelRatio;
    if (old.w === 0 || old.h === 0 || !bg) fit();
  }
  window.addEventListener("resize", resize);
  resize();
  load(initialSeed);

  let last = performance.now();
  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!paused) {
      simTime += speed * dt;
      world.runUntil(Math.floor(simTime) + 1);
      consumeLog();
    }
    draw();
    renderPanel();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
