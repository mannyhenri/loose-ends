import {
  businessOpen, buildingDistance, buildingDoorPoint, dayBit, dayOf, dayOfWeek, shortestPath,
  streetDistances, tickOfDay, TICK_MINUTES, WEEKDAY_NAMES,
  type Building, type Business, type City, type World,
} from "@loose-ends/sim";
import { cutCornerPath, drawPanel, drawSpaced, filmTreatment, finish, FONT, PALETTE, rgb } from "@loose-ends/render";
import type { PointerInfo, Screen, Shell } from "../shell";
import { drawPaperMap, type MapFrame } from "./map-paper";

/**
 * The city map and travel screen (docs/design/city-map.png): the real city printed on an
 * old paper map under a desk lamp, with the places a detective might go and how long the
 * trip takes by the simulation's own travel rules.
 */

/** The detective's walking pace for travel estimates, within residents' 1.05–1.3 m/s. */
const DETECTIVE_WALK = 1.2;

interface Destination {
  building: number;
  name: string;
  kind: Building["kind"];
  businesses: Business[];
  minutes: number;
  mode: "foot" | "tram";
  route: [number, number][];
}

export function mapScreen(shell: Shell): Screen {
  let cache: { key: string; canvas: HTMLCanvasElement; frame: MapFrame } | null = null;
  let dests: Destination[] = [];
  let destKey = "";
  let selected = 0;
  let hover = -1;
  let rows: { y0: number; y1: number; x0: number; x1: number }[] = [];
  let pinHits: { x: number; y: number; i: number }[] = [];
  let here = -1;
  let time = 0;

  function world(): World {
    return shell.live.world;
  }

  function computeDestinations(): void {
    const w = world();
    const city = w.city;
    const key = `${city.seed}:${shell.live.weather().rain >= 30 ? "wet" : "dry"}`;
    if (key === destKey) return;
    destKey = key;
    here = city.buildings.find((b) => b.kind === "police")?.id ?? 0;
    const picks: Building[] = [];
    const add = (b: Building | undefined) => {
      if (b && b.id !== here && !picks.includes(b)) picks.push(b);
    };
    const byKind = (k: Building["kind"]) => city.buildings.filter((b) => b.kind === k);
    add(byKind("station")[0]);
    add(byKind("exchange")[0]);
    for (const b of byKind("hotel").slice(0, 2)) add(b);
    const staffed = (b: Building) => w.pop.businesses.some((x) => x.building === b.id && x.staff.length > 0);
    for (const b of byKind("bar").filter(staffed).slice(0, 2)) add(b);
    add(byKind("bank")[0]);
    const wet = shell.live.weather().rain / 100 >= 0.3;
    dests = picks.slice(0, 5).map((b) => {
      const metres = Math.max(15, buildingDistance(city, here, b.id));
      const walkSec = metres / DETECTIVE_WALK;
      let mode: Destination["mode"] = "foot";
      let sec = walkSec;
      // the same rule residents follow in Life.travelMode, for someone without a car
      if (metres > (wet ? 400 : 600)) {
        const tram = tramSeconds(city, here, b.id, DETECTIVE_WALK);
        if (tram !== null && tram < walkSec * (wet ? 1.25 : 0.85)) (mode = "tram", (sec = tram));
      }
      const businesses = w.pop.businesses.filter((x) => x.building === b.id);
      return {
        building: b.id, name: b.name ?? businesses[0]?.name ?? b.address, kind: b.kind, businesses,
        minutes: Math.max(1, Math.ceil(sec / 60)), mode, route: routePoints(city, here, b.id),
      };
    });
    selected = Math.min(selected, Math.max(0, dests.length - 1));
  }

  function frame(ctx: CanvasRenderingContext2D, w: number, h: number, dt: number, frameNo: number): void {
    time += dt;
    computeDestinations();
    const city = world().city;
    const key = `${w}x${h}:${city.seed}`;
    if (!cache || cache.key !== key) {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const mc = canvas.getContext("2d")!;
      const frame = drawPaperMap(mc, w, h, city, world());
      // aged paper: blotched and brushed, the lamp's glow spilling over it
      finish(mc, w, h, { bloom: 0.45, paint: 0.6, grade: 0.2, shadow: [60, 44, 30], vignette: 0, grain: 0 });
      cache = { key, canvas, frame };
    }
    ctx.drawImage(cache.canvas, 0, 0);
    const f = cache.frame;
    const u = h / 800;

    drawTravellers(ctx, f, u);
    drawRoute(ctx, f, u);
    drawPins(ctx, f, u);
    drawDetective(ctx, f, u);
    drawHeader(ctx, w, h, u);
    drawDestinations(ctx, w, h, u);
    filmTreatment(ctx, w, h, frameNo, 0.8);
  }

  // ---- dynamic layers ------------------------------------------------------------

  function drawTravellers(ctx: CanvasRenderingContext2D, f: MapFrame, u: number): void {
    ctx.save();
    ctx.beginPath();
    f.clip(ctx);
    ctx.clip();
    ctx.fillStyle = "rgba(40,28,18,0.55)";
    for (const p of shell.live.trips.keys()) {
      const s = shell.live.travelState(p);
      if (!s) continue;
      ctx.beginPath();
      ctx.arc(f.X(s.x), f.Y(s.y), 1.6 * u, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawRoute(ctx: CanvasRenderingContext2D, f: MapFrame, u: number): void {
    const d = dests[hover >= 0 ? hover : selected];
    if (!d) return;
    const pts = d.route.map(([x, y]) => [f.X(x), f.Y(y)] as [number, number]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
    const total = cum[cum.length - 1]!;
    const gap = 13 * u;
    const head = ((time * 60 * u) % (total + 80 * u));
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let s = 0, i = 1; s <= total; s += gap) {
      while (i < pts.length - 1 && cum[i]! < s) i++;
      const a = pts[i - 1]!, b = pts[i]!;
      const seg = cum[i]! - cum[i - 1]! || 1;
      const t = (s - cum[i - 1]!) / seg;
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      const near = Math.max(0, 1 - Math.abs(s - head) / (70 * u));
      const r = (2.6 + near * 1.6) * u;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
      g.addColorStop(0, rgb(PALETTE.cyan, 0.35 + near * 0.4));
      g.addColorStop(1, rgb(PALETTE.cyan, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r * 3.2, y - r * 3.2, r * 6.4, r * 6.4);
      ctx.fillStyle = "rgb(190,250,255)";
      ctx.beginPath();
      ctx.arc(x, y, r * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, color: readonly [number, number, number], glow: boolean): void {
    const r = 9 * u, tip = 22 * u;
    ctx.save();
    if (glow) {
      ctx.shadowColor = rgb(PALETTE.cyan, 0.9);
      ctx.shadowBlur = 16 * u;
    } else {
      ctx.shadowColor = "rgba(0,0,0,0.5)";
      ctx.shadowBlur = 5 * u;
      ctx.shadowOffsetY = 2 * u;
    }
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x - r * 0.4, y - tip * 0.45, x - r, y - tip * 0.6, x - r, y - tip);
    ctx.arc(x, y - tip, r, Math.PI, 0);
    ctx.bezierCurveTo(x + r, y - tip * 0.6, x + r * 0.4, y - tip * 0.45, x, y);
    ctx.fillStyle = rgb(color);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 1.4 * u;
    ctx.strokeStyle = "rgba(30,20,10,0.9)";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y - tip, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(40,26,14,0.95)";
    ctx.fill();
    ctx.restore();
  }

  function drawPins(ctx: CanvasRenderingContext2D, f: MapFrame, u: number): void {
    const city = world().city;
    pinHits = [];
    const tags: [number, number, number, number][] = [];
    const sel = hover >= 0 ? hover : selected;
    // name tags first, then the pins over them, so a tag never hides a neighbouring pin
    dests.forEach((d, i) => {
      const [bx, by] = centre(city.buildings[d.building]!);
      const x = f.X(bx), y = f.Y(by);
      const isSel = i === sel;
      // name tag
      ctx.save();
      ctx.font = `${Math.round(13.5 * u)}px ${FONT.serif}`;
      const label = d.name;
      const tw = ctx.measureText(label).width;
      const th = 24 * u, tw2 = tw + 22 * u;
      let tx = x + 14 * u, ty = y - 34 * u;
      for (let k = 0; k < 6 && tags.some((r) => tx < r[2] && tx + tw2 > r[0] && ty < r[3] && ty + th > r[1]); k++) ty -= th + 5 * u;
      tags.push([tx, ty, tx + tw2, ty + th]);
      if (ty < y - 40 * u) {
        ctx.strokeStyle = "rgba(40,28,16,0.8)";
        ctx.lineWidth = 1 * u;
        ctx.beginPath();
        ctx.moveTo(x, y - 30 * u);
        ctx.lineTo(tx, ty + th / 2);
        ctx.stroke();
      }
      if (isSel) {
        cutCornerPath(ctx, tx, ty, tw + 22 * u, th + (d.name.length > 20 ? 0 : 0), 5 * u);
        ctx.fillStyle = "rgba(10,36,42,0.92)";
        ctx.fill();
        ctx.strokeStyle = rgb(PALETTE.cyan);
        ctx.lineWidth = 1.6 * u;
        ctx.shadowColor = rgb(PALETTE.cyan, 0.8);
        ctx.shadowBlur = 10 * u;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgb(214,250,252)";
      } else {
        ctx.shadowColor = "rgba(0,0,0,0.45)";
        ctx.shadowBlur = 4 * u;
        ctx.shadowOffsetY = 2 * u;
        ctx.fillStyle = "rgb(230,214,178)";
        ctx.fillRect(tx, ty, tw + 22 * u, th);
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.strokeStyle = "rgba(40,28,16,0.85)";
        ctx.lineWidth = 1.2 * u;
        ctx.strokeRect(tx, ty, tw + 22 * u, th);
        ctx.fillStyle = rgb(PALETTE.ink);
      }
      ctx.textBaseline = "middle";
      ctx.fillText(label, tx + 11 * u, ty + th / 2 + 1);
      ctx.restore();
    });
    dests.forEach((d, i) => {
      const [bx, by] = centre(city.buildings[d.building]!);
      const x = f.X(bx), y = f.Y(by);
      drawPin(ctx, x, y, u, i === sel ? PALETTE.cyan : [232, 150, 48], i === sel);
      pinHits.push({ x, y: y - 22 * u, i });
    });
  }

  function drawDetective(ctx: CanvasRenderingContext2D, f: MapFrame, u: number): void {
    const city = world().city;
    if (here < 0) return;
    const [dx, dy] = buildingDoorPoint(city, here);
    const x = f.X(dx), y = f.Y(dy);
    const r = 17 * u;
    ctx.save();
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
    ctx.globalCompositeOperation = "lighter";
    const g = ctx.createRadialGradient(x, y, r * 0.8, x, y, r * (2 + pulse * 0.4));
    g.addColorStop(0, rgb(PALETTE.cyan, 0.45));
    g.addColorStop(1, rgb(PALETTE.cyan, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 3, y - r * 3, r * 6, r * 6);
    ctx.globalCompositeOperation = "source-over";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgb(16,22,30)";
    ctx.fill();
    ctx.lineWidth = 2.6 * u;
    ctx.strokeStyle = rgb(PALETTE.cyan);
    ctx.stroke();
    ctx.clip();
    // fedora and coat collar, in flat planes
    ctx.fillStyle = "rgb(214,206,190)";
    ctx.beginPath();
    ctx.moveTo(x - r * 0.42, y + r * 1.1);
    ctx.lineTo(x - r * 0.5, y + r * 0.45);
    ctx.lineTo(x - r * 0.18, y + r * 0.18);
    ctx.lineTo(x + r * 0.18, y + r * 0.18);
    ctx.lineTo(x + r * 0.5, y + r * 0.45);
    ctx.lineTo(x + r * 0.42, y + r * 1.1);
    ctx.fill();
    ctx.fillStyle = "rgb(40,42,48)";
    ctx.beginPath();
    ctx.moveTo(x - r * 0.95, y + r * 1.1);
    ctx.lineTo(x - r * 0.62, y + r * 0.42);
    ctx.lineTo(x - r * 0.18, y + r * 0.3);
    ctx.lineTo(x, y + r * 0.8);
    ctx.lineTo(x + r * 0.18, y + r * 0.3);
    ctx.lineTo(x + r * 0.62, y + r * 0.42);
    ctx.lineTo(x + r * 0.95, y + r * 1.1);
    ctx.fill();
    ctx.fillStyle = "rgb(196,184,166)";
    ctx.beginPath();
    ctx.moveTo(x - r * 0.24, y - r * 0.2);
    ctx.lineTo(x + r * 0.26, y - r * 0.2);
    ctx.lineTo(x + r * 0.22, y + r * 0.22);
    ctx.lineTo(x, y + r * 0.34);
    ctx.lineTo(x - r * 0.2, y + r * 0.2);
    ctx.fill();
    ctx.fillStyle = "rgb(28,30,36)";
    ctx.fillRect(x - r * 0.24, y - r * 0.08, r * 0.5, r * 0.09);
    ctx.beginPath();
    ctx.moveTo(x - r * 0.72, y - r * 0.18);
    ctx.lineTo(x + r * 0.74, y - r * 0.2);
    ctx.lineTo(x + r * 0.6, y - r * 0.3);
    ctx.lineTo(x + r * 0.36, y - r * 0.32);
    ctx.lineTo(x + r * 0.3, y - r * 0.74);
    ctx.lineTo(x + r * 0.04, y - r * 0.62);
    ctx.lineTo(x - r * 0.28, y - r * 0.74);
    ctx.lineTo(x - r * 0.36, y - r * 0.32);
    ctx.lineTo(x - r * 0.62, y - r * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawHeader(ctx: CanvasRenderingContext2D, w: number, h: number, u: number): void {
    const city = world().city;
    const t = world().tick;
    const y = 36 * u;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.fillStyle = rgb(PALETTE.cream);
    ctx.font = `${Math.round(34 * u)}px ${FONT.serif}`;
    const nameW = drawSpaced(ctx, city.name.toUpperCase(), w * 0.045, y, 4 * u);
    const divX = w * 0.045 + nameW + 26 * u;
    ctx.strokeStyle = rgb(PALETTE.cream, 0.6);
    ctx.lineWidth = 1.2 * u;
    ctx.beginPath();
    ctx.moveTo(divX, y - 17 * u);
    ctx.lineTo(divX, y + 17 * u);
    ctx.stroke();
    ctx.font = `${Math.round(15 * u)}px ${FONT.label}`;
    ctx.fillStyle = rgb(PALETTE.cream, 0.85);
    drawSpaced(ctx, "CITY MAP — TRAVEL", divX + 26 * u, y + 1, 3.4 * u);
    ctx.strokeStyle = rgb(PALETTE.cream, 0.35);
    ctx.beginPath();
    ctx.moveTo(w * 0.085, 64 * u);
    ctx.lineTo(w * 0.975, 64 * u);
    ctx.stroke();

    // clock
    const m = tickOfDay(t) * TICK_MINUTES;
    const hh = Math.floor(m / 60), mm = m % 60;
    const clock = `${WEEKDAY_NAMES[dayOfWeek(dayOf(t))]!.toUpperCase()}   ${((hh + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${hh < 12 ? "AM" : "PM"}`;
    ctx.font = `${Math.round(16 * u)}px ${FONT.label}`;
    let cw = 0;
    for (const ch of clock) cw += ctx.measureText(ch).width + 3 * u;
    const bw = cw + 44 * u, bh = 32 * u;
    const bx = w * 0.915 - bw, by = y - bh / 2;
    cutCornerPath(ctx, bx, by, bw, bh, bh / 2.2);
    ctx.fillStyle = "rgba(10,12,18,0.7)";
    ctx.fill();
    ctx.strokeStyle = rgb(PALETTE.cream, 0.8);
    ctx.lineWidth = 1.3 * u;
    ctx.stroke();
    ctx.fillStyle = rgb(PALETTE.cream);
    drawSpaced(ctx, clock, bx + bw / 2, y + 1, 3 * u, "center");
    ctx.strokeStyle = rgb(PALETTE.cream, 0.6);
    ctx.beginPath();
    ctx.moveTo(w * 0.932, y - 17 * u);
    ctx.lineTo(w * 0.932, y + 17 * u);
    ctx.stroke();
    drawWeatherIcon(ctx, w * 0.958, y, u);
    ctx.restore();
  }

  function drawWeatherIcon(ctx: CanvasRenderingContext2D, x: number, y: number, u: number): void {
    const wx = shell.live.weather();
    const night = shell.live.sky() < 50;
    ctx.save();
    ctx.strokeStyle = rgb(PALETTE.cream);
    ctx.fillStyle = rgb(PALETTE.cream);
    ctx.lineWidth = 1.6 * u;
    ctx.lineCap = "round";
    const cloud = (cx: number, cy: number, k: number) => {
      ctx.beginPath();
      ctx.moveTo(cx - 13 * k, cy + 5 * k);
      ctx.arc(cx - 8 * k, cy + 1 * k, 5 * k, Math.PI * 0.7, Math.PI * 1.5);
      ctx.arc(cx, cy - 3 * k, 7.5 * k, Math.PI * 1.15, Math.PI * 1.95);
      ctx.arc(cx + 9 * k, cy + 1 * k, 5 * k, Math.PI * 1.5, Math.PI * 0.35);
      ctx.closePath();
      ctx.stroke();
    };
    if (wx.kind === "rain") {
      cloud(x, y - 5 * u, u);
      const n = wx.rain > 60 ? 5 : wx.rain > 25 ? 4 : 3;
      for (let i = 0; i < n; i++) {
        const lx = x - 10 * u + i * (20 / (n - 1)) * u;
        ctx.beginPath();
        ctx.moveTo(lx, y + 6 * u);
        ctx.lineTo(lx - 3 * u, y + 13 * u);
        ctx.stroke();
      }
    } else if (wx.kind === "fog") {
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(x - 13 * u + (i % 2) * 4 * u, y - 9 * u + i * 6 * u);
        ctx.lineTo(x + 13 * u - ((i + 1) % 2) * 4 * u, y - 9 * u + i * 6 * u);
        ctx.stroke();
      }
    } else {
      if (night) {
        ctx.beginPath();
        ctx.arc(x - 3 * u, y - 4 * u, 8 * u, Math.PI * 0.35, Math.PI * 1.65);
        ctx.arc(x + 1 * u, y - 6 * u, 6.5 * u, Math.PI * 1.5, Math.PI * 0.55, true);
        ctx.closePath();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(x - 3 * u, y - 4 * u, 5 * u, 0, Math.PI * 2);
        ctx.stroke();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(x - 3 * u + Math.cos(a) * 8 * u, y - 4 * u + Math.sin(a) * 8 * u);
          ctx.lineTo(x - 3 * u + Math.cos(a) * 11 * u, y - 4 * u + Math.sin(a) * 11 * u);
          ctx.stroke();
        }
      }
      if (wx.kind === "cloudy") cloud(x + 4 * u, y + 4 * u, u * 0.8);
    }
    ctx.restore();
  }

  function drawDestinations(ctx: CanvasRenderingContext2D, w: number, h: number, u: number): void {
    const px = w * 0.8, py = 96 * u, pw = w * 0.185, ph = (176 + dests.length * 66) * u;
    drawPanel(ctx, px, py, pw, ph, 16 * u);
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.fillStyle = rgb(PALETTE.cream);
    ctx.font = `${Math.round(19 * u)}px ${FONT.label}`;
    drawSpaced(ctx, "DESTINATIONS", px + 26 * u, py + 40 * u, 3.4 * u);
    ctx.strokeStyle = rgb(PALETTE.cream, 0.45);
    ctx.lineWidth = 1.1 * u;
    ctx.beginPath();
    ctx.moveTo(px + 24 * u, py + 66 * u);
    ctx.lineTo(px + pw - 24 * u, py + 66 * u);
    ctx.stroke();

    rows = [];
    const sel = selected;
    let y = py + 80 * u;
    dests.forEach((d, i) => {
      const rh = 58 * u;
      const isSel = i === sel, isHover = i === hover && !isSel;
      const rx = px + (isSel ? -12 * u : 12 * u), rw = pw - (isSel ? -2 * u : 24 * u);
      if (isSel) {
        ctx.save();
        cutCornerPath(ctx, rx, y, rw, rh, rh / 2.3);
        ctx.fillStyle = "rgba(10,40,46,0.95)";
        ctx.fill();
        ctx.shadowColor = rgb(PALETTE.cyan, 0.9);
        ctx.shadowBlur = 18 * u;
        ctx.strokeStyle = rgb(PALETTE.cyan);
        ctx.lineWidth = 2 * u;
        ctx.stroke();
        ctx.restore();
      } else if (isHover) {
        cutCornerPath(ctx, rx, y, rw, rh, rh / 2.3);
        ctx.fillStyle = "rgba(72,220,230,0.07)";
        ctx.fill();
      }
      // diamond
      const dx = px + 30 * u, dy = y + rh * 0.36;
      ctx.beginPath();
      ctx.moveTo(dx, dy - 7 * u);
      ctx.lineTo(dx + 7 * u, dy);
      ctx.lineTo(dx, dy + 7 * u);
      ctx.lineTo(dx - 7 * u, dy);
      ctx.closePath();
      if (isSel) {
        ctx.fillStyle = "rgb(200,252,255)";
        ctx.fill();
      } else {
        ctx.strokeStyle = rgb(PALETTE.cream, 0.9);
        ctx.lineWidth = 1.4 * u;
        ctx.stroke();
      }
      ctx.fillStyle = isSel ? "rgb(214,250,252)" : rgb(PALETTE.cream);
      ctx.font = `${Math.round(17 * u)}px ${FONT.serif}`;
      ctx.fillText(fit(ctx, d.name, pw - 74 * u), px + 52 * u, dy);
      ctx.font = `italic ${Math.round(14 * u)}px ${FONT.serif}`;
      ctx.fillStyle = isSel ? "rgba(200,240,244,0.9)" : rgb(PALETTE.cream, 0.78);
      ctx.fillText(`${d.minutes} min ${d.mode === "tram" ? "by tram" : "on foot"}`, px + 52 * u, y + rh * 0.72);
      rows.push({ x0: px, x1: px + pw, y0: y, y1: y + rh });
      y += rh + 8 * u;
    });

    // opening hours for the selected place
    const d = dests[sel];
    if (d) {
      y += 6 * u;
      ctx.strokeStyle = rgb(PALETTE.cream, 0.35);
      ctx.beginPath();
      ctx.moveTo(px + 24 * u, y);
      ctx.lineTo(px + pw - 24 * u, y);
      ctx.stroke();
      const iy = y + 32 * u;
      ctx.strokeStyle = "rgb(226,160,60)";
      ctx.fillStyle = "rgb(226,160,60)";
      ctx.lineWidth = 1.5 * u;
      ctx.beginPath();
      ctx.arc(px + 32 * u, iy, 10 * u, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = `italic bold ${Math.round(13 * u)}px ${FONT.serif}`;
      ctx.textAlign = "center";
      ctx.fillText("i", px + 32 * u, iy + 1);
      ctx.textAlign = "left";
      ctx.font = `italic ${Math.round(15 * u)}px ${FONT.serif}`;
      ctx.fillStyle = rgb(PALETTE.cream, 0.9);
      ctx.fillText(fit(ctx, hoursNote(d), pw - 70 * u), px + 54 * u, iy + 1);
      ctx.font = `${Math.round(12 * u)}px ${FONT.serif}`;
      ctx.fillStyle = rgb(PALETTE.cream, 0.5);
      ctx.fillText("Click again or press Enter to go there", px + 24 * u, iy + 34 * u);
    }
    ctx.restore();
  }

  function hoursNote(d: Destination): string {
    const t = world().tick;
    if (d.kind === "police" || d.kind === "exchange" || d.kind === "hotel") return "Open day and night.";
    const biz = d.businesses[0];
    if (!biz) return "Private premises.";
    if (biz.staff.length === 0) return "Shut — nobody works here.";
    if (businessOpen(biz, t)) {
      const end = biz.open.end % 1440;
      return `Open now. Closes ${clock12(end)}.`;
    }
    const day = dayOf(t), m = tickOfDay(t) * TICK_MINUTES;
    for (let k = 0; k < 8; k++) {
      const dd = day + k;
      if (!(biz.open.days & dayBit(dd))) continue;
      if (k === 0 && biz.open.start <= m) continue;
      const when = clock12(biz.open.start);
      if (k === 0) return `Opens ${when}.`;
      if (k === 1) return `Opens ${when} tomorrow.`;
      return `Opens ${WEEKDAY_NAMES[dayOfWeek(dd)]} ${when}.`;
    }
    return "Closed.";
  }

  return {
    frame,
    pointer(p: PointerInfo) {
      if (p.type === "move") {
        hover = rows.findIndex((r) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1);
        if (hover < 0) {
          const hit = pinHits.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 16);
          hover = hit ? hit.i : -1;
        }
      } else if (p.type === "click") {
        let i = rows.findIndex((r) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1);
        if (i < 0) i = pinHits.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 16)?.i ?? -1;
        if (i < 0) return;
        if (i === selected) shell.go("front", { b: dests[i]!.building });
        else selected = i;
      }
    },
    key(e: KeyboardEvent) {
      if (e.key === "ArrowDown") selected = Math.min(dests.length - 1, selected + 1);
      else if (e.key === "ArrowUp") selected = Math.max(0, selected - 1);
      else if (e.key === "Enter" && dests[selected]) shell.go("front", { b: dests[selected]!.building });
      else if (e.key === "Escape") shell.go("title");
    },
  };
}

// ---- helpers ------------------------------------------------------------------------

function clock12(min: number): string {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`;
}

function fit(ctx: CanvasRenderingContext2D, s: string, max: number): string {
  if (ctx.measureText(s).width <= max) return s;
  while (s.length > 3 && ctx.measureText(s + "…").width > max) s = s.slice(0, -1);
  return s + "…";
}

function centre(b: Building): [number, number] {
  return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
}

/** The street path between two buildings' doors, chosen as Life.route chooses it. */
function routePoints(city: City, fromB: number, toB: number): [number, number][] {
  const A = city.buildings[fromB]!, B = city.buildings[toB]!;
  const ea = city.edges[A.frontEdge]!, eb = city.edges[B.frontEdge]!;
  const pts: [number, number][] = [buildingDoorPoint(city, fromB)];
  if (ea.id !== eb.id) {
    const d = streetDistances(city);
    let best: [number, number] = [ea.a, eb.a];
    let bestD = Infinity;
    for (const [na, da] of [[ea.a, A.frontT * ea.length], [ea.b, (1 - A.frontT) * ea.length]] as const)
      for (const [nb, db] of [[eb.a, B.frontT * eb.length], [eb.b, (1 - B.frontT) * eb.length]] as const) {
        const v = da + d(na, nb) + db;
        if (v < bestD) (bestD = v, (best = [na, nb]));
      }
    for (const n of shortestPath(city, best[0], best[1])) pts.push([city.nodes[n]!.x, city.nodes[n]!.y]);
  }
  pts.push(buildingDoorPoint(city, toB));
  return pts;
}

/** Tram journey time in seconds, mirroring Life.tramSeconds; null when no line serves it. */
function tramSeconds(city: City, fromB: number, toB: number, walk: number): number | null {
  const d = streetDistances(city);
  const door = (b: number) => city.edges[city.buildings[b]!.frontEdge]!.a;
  const a = door(fromB), b = door(toB);
  let best: number | null = null;
  for (const line of city.tramLines) {
    let sa = -1, sb = -1, da = Infinity, db = Infinity;
    for (const s of line.stops) {
      if (d(a, s) < da) (da = d(a, s), (sa = s));
      if (d(b, s) < db) (db = d(b, s), (sb = s));
    }
    if (sa === sb || da > 450 || db > 450) continue;
    const ia = line.nodes.indexOf(sa), ib = line.nodes.indexOf(sb);
    let ride = 0;
    for (let i = Math.min(ia, ib) + 1; i <= Math.max(ia, ib); i++) ride += d(line.nodes[i - 1]!, line.nodes[i]!);
    const sec = (da + db) / walk + 300 + ride / 6;
    if (best === null || sec < best) best = sec;
  }
  return best;
}

