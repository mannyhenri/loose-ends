import type { Building, City, District, World } from "@loose-ends/sim";
import { drawSpaced, FONT, hash01, PALETTE, rgb, type RGB } from "@loose-ends/render";

/**
 * The static part of the travel screen: the desk, the lamp, and the city printed on an
 * aged paper map. Drawn once per window size and seed into an offscreen canvas. Every
 * street, block, building, tram line and label comes from the generated city.
 */

export interface MapFrame {
  X(x: number): number;
  Y(y: number): number;
  scale: number;
  /** Adds the paper outline to the current path (for clipping). */
  clip(ctx: CanvasRenderingContext2D): void;
}

const PAPER: RGB = [208, 184, 140];
const INK = "rgba(38,28,18,0.92)";
const DISTRICT_TONE: Record<District, RGB> = {
  downtown: [178, 154, 116],
  entertainment: [184, 150, 112],
  residential: [190, 166, 124],
  industrial: [166, 146, 114],
  waterfront: [174, 156, 120],
};
const BUILDING_TONE: Record<District, RGB> = {
  downtown: [118, 100, 78],
  entertainment: [124, 96, 74],
  residential: [138, 116, 88],
  industrial: [108, 98, 84],
  waterfront: [114, 102, 84],
};

export function drawPaperMap(ctx: CanvasRenderingContext2D, w: number, h: number, city: City, world: World): MapFrame {
  const u = h / 800;
  const seed = city.seed;
  const rnd = (...k: number[]) => hash01(seed, ...k);

  // ---- desk ---------------------------------------------------------------------
  const desk = ctx.createLinearGradient(0, 0, w, h);
  desk.addColorStop(0, "rgb(30,28,30)");
  desk.addColorStop(0.5, "rgb(20,22,28)");
  desk.addColorStop(1, "rgb(14,16,22)");
  ctx.fillStyle = desk;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(255,240,220,0.018)";
  ctx.lineWidth = 2 * u;
  for (let i = 0; i < 70; i++) {
    const y = rnd(900, i) * h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.3, y + (rnd(901, i) - 0.5) * 20 * u, w * 0.7, y + (rnd(902, i) - 0.5) * 20 * u, w, y);
    ctx.stroke();
  }

  // ---- paper outline ------------------------------------------------------------
  const P = { x0: w * 0.045, y0: 84 * u, x1: w * 0.775, y1: h - 62 * u };
  const outline: [number, number][] = [];
  const side = (ax: number, ay: number, bx: number, by: number, k: number) => {
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(4, Math.round(len / (14 * u)));
    const nx = -(by - ay) / len, ny = (bx - ax) / len;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      let j = (rnd(10, k, i) - 0.5) * 3.2 * u;
      if (rnd(11, k, i) < 0.05) j -= rnd(12, k, i) * 7 * u; // small tears
      outline.push([ax + (bx - ax) * t + nx * j, ay + (by - ay) * t + ny * j]);
    }
  };
  side(P.x0 + 6 * u, P.y0 + 4 * u, P.x1 - 4 * u, P.y0, 0);
  side(P.x1, P.y0 + 6 * u, P.x1 + 3 * u, P.y1 - 4 * u, 1);
  side(P.x1 - 5 * u, P.y1, P.x0 + 2 * u, P.y1 + 3 * u, 2);
  side(P.x0, P.y1 - 6 * u, P.x0 + 2 * u, P.y0 + 6 * u, 3);
  const tracePaper = (c: CanvasRenderingContext2D) => {
    c.moveTo(outline[0]![0], outline[0]![1]);
    for (const [x, y] of outline) c.lineTo(x, y);
    c.closePath();
  };

  // shadow under the paper
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.7)";
  ctx.shadowBlur = 26 * u;
  ctx.shadowOffsetX = 6 * u;
  ctx.shadowOffsetY = 10 * u;
  ctx.beginPath();
  tracePaper(ctx);
  ctx.fillStyle = rgb(PAPER);
  ctx.fill();
  ctx.restore();

  // ---- city transform -------------------------------------------------------------
  const pad = 46;
  const inner = { x0: P.x0 + 24 * u, y0: P.y0 + 24 * u, x1: P.x1 - 24 * u, y1: P.y1 - 24 * u };
  const s = Math.min((inner.x1 - inner.x0) / (city.width + pad * 2), (inner.y1 - inner.y0) / (city.height + pad * 2));
  const ox = Math.min(inner.x1 - city.width * s - pad * s * 0.4, (inner.x0 + inner.x1) / 2 + 95 * u - (city.width / 2) * s);
  const oy = (inner.y0 + inner.y1) / 2 - (city.height / 2) * s;
  const X = (x: number) => ox + x * s;
  const Y = (y: number) => oy + y * s;

  ctx.save();
  ctx.beginPath();
  tracePaper(ctx);
  ctx.clip();

  // paper tone variation
  for (let i = 0; i < 40; i++) {
    const cx = P.x0 + rnd(20, i) * (P.x1 - P.x0), cy = P.y0 + rnd(21, i) * (P.y1 - P.y0);
    const r = (60 + rnd(22, i) * 180) * u;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    const dark = rnd(23, i) < 0.5;
    g.addColorStop(0, dark ? "rgba(120,90,50,0.07)" : "rgba(240,224,190,0.08)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  // ---- outskirts: the street grid fading out beyond the city -----------------------
  const xs = [...new Set(city.nodes.map((n) => n.x))].sort((a, b) => a - b);
  const ys = [...new Set(city.nodes.map((n) => n.y))].sort((a, b) => a - b);
  const stepX = xs.length > 1 ? xs[1]! - xs[0]! : 150, stepY = ys.length > 1 ? ys[1]! - ys[0]! : 120;
  ctx.strokeStyle = "rgba(70,52,32,0.1)";
  ctx.lineWidth = 1.1 * u;
  for (let x = xs[0]! - stepX * 6; x <= xs[xs.length - 1]! + stepX * 6; x += stepX / 2) {
    ctx.beginPath();
    ctx.moveTo(X(x), P.y0);
    ctx.lineTo(X(x), P.y1);
    ctx.stroke();
  }
  for (let y = ys[0]! - stepY * 6; y <= ys[ys.length - 1]! + stepY * 6; y += stepY / 2) {
    ctx.beginPath();
    ctx.moveTo(P.x0, Y(y));
    ctx.lineTo(P.x1, Y(y));
    ctx.stroke();
  }
  // faint outlying lots
  for (let gx = -6; gx < xs.length + 6; gx++)
    for (let gy = -6; gy < ys.length + 6; gy++) {
      const bx = xs[0]! + gx * stepX / 2, by = ys[0]! + gy * stepY / 2;
      if (bx >= -10 && bx <= city.width + 10 && by >= -10 && by <= city.height + 10) continue;
      if (rnd(30, gx, gy) < 0.35) continue;
      ctx.fillStyle = `rgba(110,88,62,${0.1 + rnd(31, gx, gy) * 0.12})`;
      const m = 6;
      ctx.fillRect(X(bx + m), Y(by + m), (stepX / 2 - 2 * m) * s, (stepY / 2 - 2 * m) * s);
    }
  // soften the outskirts toward the edges
  const fade = ctx.createRadialGradient(X(city.width / 2), Y(city.height / 2), Math.min(city.width, city.height) * s * 0.5,
    X(city.width / 2), Y(city.height / 2), Math.max(city.width, city.height) * s * 0.9);
  fade.addColorStop(0, "rgba(208,184,140,0)");
  fade.addColorStop(1, "rgba(208,184,140,0.55)");
  ctx.fillStyle = fade;
  ctx.fillRect(P.x0, P.y0, P.x1 - P.x0, P.y1 - P.y0);

  // ---- streets (ink casing, then the light carriageway) ------------------------------
  ctx.lineCap = "square";
  ctx.strokeStyle = "rgba(52,40,26,0.85)";
  ctx.lineWidth = 11 * s;
  for (const e of city.edges) line(ctx, X, Y, city, e.a, e.b);
  ctx.strokeStyle = "rgb(224,206,168)";
  ctx.lineWidth = 7.5 * s;
  for (const e of city.edges) line(ctx, X, Y, city, e.a, e.b);
  // avenues a touch wider and paler
  ctx.strokeStyle = "rgb(232,216,180)";
  ctx.lineWidth = 9 * s;
  for (const e of city.edges) if (city.streets[e.street]?.kind === "avenue") line(ctx, X, Y, city, e.a, e.b);

  // ---- blocks and buildings ------------------------------------------------------------
  for (const b of city.blocks) {
    if (b.use === "river") continue;
    const m = 6;
    const x0 = X(b.x0 + m), y0 = Y(b.y0 + m), x1 = X(b.x1 - m), y1 = Y(b.y1 - m);
    const tone: RGB = b.use === "park" ? [160, 160, 112] : b.use === "railyard" ? [176, 160, 128] : DISTRICT_TONE[b.district];
    ctx.fillStyle = rgb(tone);
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = "rgba(60,44,28,0.55)";
    ctx.lineWidth = 0.9 * u;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    if (b.use !== "park" && b.use !== "railyard") {
      // yards and back lots, hatched as an engraver would
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
      ctx.clip();
      ctx.strokeStyle = "rgba(60,42,24,0.22)";
      ctx.lineWidth = 0.7 * u;
      ctx.beginPath();
      const gap = 3.2 * u;
      for (let t = -(y1 - y0); t < x1 - x0; t += gap) {
        ctx.moveTo(x0 + t, y1);
        ctx.lineTo(x0 + t + (y1 - y0), y0);
      }
      ctx.stroke();
      ctx.restore();
    }
    if (b.use === "park") {
      for (let i = 0; i < 26; i++) {
        const tx = x0 + rnd(40, b.id, i) * (x1 - x0), ty = y0 + rnd(41, b.id, i) * (y1 - y0);
        const r = (2.2 + rnd(42, b.id, i) * 2.2) * u;
        ctx.fillStyle = "rgba(78,84,52,0.75)";
        ctx.beginPath();
        ctx.arc(tx, ty, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(40,36,22,0.7)";
        ctx.lineWidth = 0.7 * u;
        ctx.stroke();
      }
      // a path through the park
      ctx.strokeStyle = "rgba(226,208,170,0.9)";
      ctx.lineWidth = 2 * u;
      ctx.beginPath();
      ctx.moveTo(x0, y0 + (y1 - y0) * 0.3);
      ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 20 * u, x1, y0 + (y1 - y0) * 0.75);
      ctx.stroke();
    }
    if (b.use === "railyard") {
      ctx.strokeStyle = "rgba(48,38,26,0.75)";
      ctx.lineWidth = 0.8 * u;
      const n = 7;
      for (let i = 0; i < n; i++) {
        const yy = y0 + ((i + 0.5) / n) * (y1 - y0);
        ctx.beginPath();
        ctx.moveTo(x0 + 4 * u, yy);
        ctx.lineTo(x1 - 4 * u, yy + (i % 2 ? 3 : -3) * u);
        ctx.stroke();
      }
      // goods sheds
      for (let i = 0; i < 3; i++) {
        const sx = x0 + (0.1 + rnd(50, b.id, i) * 0.6) * (x1 - x0), sy = y0 + (0.15 + i * 0.28) * (y1 - y0);
        ctx.fillStyle = "rgb(102,92,78)";
        ctx.fillRect(sx, sy, (x1 - x0) * 0.22, 7 * u);
        ctx.strokeStyle = INK;
        ctx.strokeRect(sx, sy, (x1 - x0) * 0.22, 7 * u);
      }
    }
  }

  for (const b of city.buildings) drawFootprint(ctx, b, X, Y, u, rnd);

  // ---- river ----------------------------------------------------------------------------
  const rp = city.river.points;
  const riverPath = () => {
    ctx.beginPath();
    ctx.moveTo(X(rp[0]![0]), Y(rp[0]![1]));
    for (let i = 1; i < rp.length - 1; i++) {
      const mx = (rp[i]![0] + rp[i + 1]![0]) / 2, my = (rp[i]![1] + rp[i + 1]![1]) / 2;
      ctx.quadraticCurveTo(X(rp[i]![0]), Y(rp[i]![1]), X(mx), Y(my));
    }
    const last = rp[rp.length - 1]!;
    ctx.lineTo(X(last[0]), Y(last[1]));
  };
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";
  riverPath();
  ctx.strokeStyle = "rgb(150,136,104)"; // embankment
  ctx.lineWidth = (city.river.halfWidth * 2 + 14) * s;
  ctx.stroke();
  riverPath();
  ctx.strokeStyle = "rgba(40,32,22,0.9)";
  ctx.lineWidth = (city.river.halfWidth * 2 + 2) * s;
  ctx.stroke();
  riverPath();
  ctx.strokeStyle = "rgb(76,100,112)";
  ctx.lineWidth = city.river.halfWidth * 2 * s;
  ctx.stroke();
  riverPath();
  ctx.strokeStyle = "rgba(110,136,146,0.6)";
  ctx.lineWidth = city.river.halfWidth * 1.1 * s;
  ctx.stroke();
  // ripples
  ctx.strokeStyle = "rgba(150,176,184,0.45)";
  ctx.lineWidth = 1 * u;
  for (let i = 0; i < rp.length - 1; i++) {
    const [ax, ay] = rp[i]!, [bx, by] = rp[i + 1]!;
    for (let k = 0; k < 2; k++) {
      const t = rnd(60, i, k);
      const off = (rnd(61, i, k) - 0.5) * city.river.halfWidth * 1.3;
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t + off;
      ctx.beginPath();
      ctx.moveTo(X(x - 8), Y(y));
      ctx.quadraticCurveTo(X(x - 4), Y(y - 2.5), X(x), Y(y));
      ctx.quadraticCurveTo(X(x + 4), Y(y + 2.5), X(x + 8), Y(y));
      ctx.stroke();
    }
  }

  // ---- bridges -------------------------------------------------------------------------
  for (const e of city.edges) {
    if (!e.bridge) continue;
    const a = city.nodes[e.a]!, b = city.nodes[e.b]!;
    const vertical = Math.abs(a.x - b.x) < Math.abs(a.y - b.y);
    ctx.lineCap = "butt";
    ctx.strokeStyle = "rgba(30,22,14,0.95)";
    ctx.lineWidth = 15 * s;
    line(ctx, X, Y, city, e.a, e.b);
    ctx.strokeStyle = "rgb(196,180,146)";
    ctx.lineWidth = 10 * s;
    line(ctx, X, Y, city, e.a, e.b);
    // parapet ticks
    ctx.strokeStyle = "rgba(30,22,14,0.8)";
    ctx.lineWidth = 1 * u;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let d = 8; d < len - 4; d += 9) {
      const t = d / len;
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      if (vertical) {
        tick(ctx, X(x - 7.5), Y(y), X(x - 10.5), Y(y));
        tick(ctx, X(x + 7.5), Y(y), X(x + 10.5), Y(y));
      } else {
        tick(ctx, X(x), Y(y - 7.5), X(x), Y(y - 10.5));
        tick(ctx, X(x), Y(y + 7.5), X(x), Y(y + 10.5));
      }
    }
  }

  // ---- rail ---------------------------------------------------------------------------
  if (city.rail.length > 1) {
    const rail = city.rail;
    ctx.lineCap = "butt";
    ctx.strokeStyle = "rgba(30,22,14,0.95)";
    ctx.lineWidth = 2.2 * u;
    ctx.beginPath();
    rail.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
    ctx.stroke();
    ctx.lineWidth = 1.2 * u;
    for (let i = 1; i < rail.length; i++) {
      const [ax, ay] = rail[i - 1]!, [bx, by] = rail[i]!;
      const len = Math.hypot(bx - ax, by - ay) * s;
      const nx = -(by - ay) / (len / s || 1), ny = (bx - ax) / (len / s || 1);
      for (let d = 3 * u; d < len; d += 5.5 * u) {
        const t = d / len;
        const x = X(ax + (bx - ax) * t), y = Y(ay + (by - ay) * t);
        tick(ctx, x - nx * 4 * u, y - ny * 4 * u, x + nx * 4 * u, y + ny * 4 * u);
      }
    }
  }

  // ---- tram lines ---------------------------------------------------------------------
  city.tramLines.forEach((tl, li) => {
    const off = (li - (city.tramLines.length - 1) / 2) * 3.2 * u;
    const pts = tl.nodes.map((n) => {
      const nd = city.nodes[n]!;
      return [X(nd.x) + off, Y(nd.y) + off] as [number, number];
    });
    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.strokeStyle = "rgb(236,226,204)";
    ctx.lineWidth = 3.6 * u;
    ctx.stroke();
    ctx.setLineDash([5 * u, 3.5 * u]);
    ctx.strokeStyle = "rgb(22,18,14)";
    ctx.lineWidth = 2.4 * u;
    ctx.stroke();
    ctx.setLineDash([]);
    for (const st of tl.stops) {
      const nd = city.nodes[st]!;
      ctx.beginPath();
      ctx.arc(X(nd.x) + off, Y(nd.y) + off, 3.6 * u, 0, Math.PI * 2);
      ctx.fillStyle = "rgb(240,232,214)";
      ctx.fill();
      ctx.lineWidth = 1.5 * u;
      ctx.strokeStyle = "rgb(22,18,14)";
      ctx.stroke();
    }
  });

  // ---- landmarks --------------------------------------------------------------------------
  drawLandmarks(ctx, city, X, Y, s, u, rnd);

  // ---- labels -------------------------------------------------------------------------------
  drawRiverLabel(ctx, city, X, Y, u);
  drawNeighbourhoodLabels(ctx, city, X, Y, u);

  // ---- ageing: creases, stains, speckle, worn edges ---------------------------------------
  const pw = P.x1 - P.x0, ph = P.y1 - P.y0;
  const folds: [number, number, number, number][] = [
    [P.x0 + pw / 3, P.y0, P.x0 + pw / 3 + 3 * u, P.y1],
    [P.x0 + (2 * pw) / 3, P.y0, P.x0 + (2 * pw) / 3 - 2 * u, P.y1],
    [P.x0, P.y0 + ph / 2, P.x1, P.y0 + ph / 2 + 2 * u],
  ];
  for (const [ax, ay, bx, by] of folds) {
    const vertical = Math.abs(bx - ax) < Math.abs(by - ay);
    const g = vertical
      ? ctx.createLinearGradient(ax - 30 * u, 0, ax + 30 * u, 0)
      : ctx.createLinearGradient(0, ay - 30 * u, 0, ay + 30 * u);
    g.addColorStop(0, "rgba(255,240,210,0)");
    g.addColorStop(0.48, "rgba(255,240,210,0.16)");
    g.addColorStop(0.5, "rgba(70,50,30,0.22)");
    g.addColorStop(0.56, "rgba(70,50,30,0.06)");
    g.addColorStop(1, "rgba(70,50,30,0)");
    ctx.fillStyle = g;
    if (vertical) ctx.fillRect(ax - 30 * u, P.y0, 60 * u, ph);
    else ctx.fillRect(P.x0, ay - 30 * u, pw, 60 * u);
    ctx.strokeStyle = "rgba(255,244,220,0.35)";
    ctx.lineWidth = 1 * u;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  for (let i = 0; i < 7; i++) {
    const cx = P.x0 + (0.1 + rnd(70, i) * 0.8) * pw, cy = P.y0 + (0.1 + rnd(71, i) * 0.8) * ph;
    const r = (14 + rnd(72, i) * 40) * u;
    if (rnd(73, i) < 0.45) {
      ctx.strokeStyle = `rgba(110,70,30,${0.08 + rnd(74, i) * 0.08})`;
      ctx.lineWidth = (1.5 + rnd(75, i) * 2.5) * u;
      ctx.beginPath();
      ctx.arc(cx, cy, r, rnd(76, i) * 6, rnd(76, i) * 6 + Math.PI * (1.3 + rnd(77, i) * 0.7));
      ctx.stroke();
    } else {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, "rgba(120,80,36,0.10)");
      g.addColorStop(0.8, "rgba(120,80,36,0.06)");
      g.addColorStop(1, "rgba(120,80,36,0)");
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
  }
  for (let i = 0; i < 2600; i++) {
    const x = P.x0 + rnd(80, i) * pw, y = P.y0 + rnd(81, i) * ph;
    ctx.fillStyle = rnd(82, i) < 0.6 ? `rgba(60,40,20,${0.05 + rnd(83, i) * 0.1})` : `rgba(255,245,225,${0.05 + rnd(83, i) * 0.1})`;
    ctx.fillRect(x, y, (0.6 + rnd(84, i)) * u, (0.6 + rnd(85, i)) * u);
  }
  // worn, darkened edges
  for (let k = 0; k < 6; k++) {
    ctx.beginPath();
    tracePaper(ctx);
    ctx.strokeStyle = `rgba(96,64,30,${0.07})`;
    ctx.lineWidth = (8 + k * 12) * u;
    ctx.stroke();
  }

  // ---- cartouche, legend, north arrow ---------------------------------------------------------
  drawCartouche(ctx, city, P.x0 + 64 * u, P.y0 + 22 * u, u);
  drawLegend(ctx, P.x0 + 34 * u, P.y1 - 196 * u, u, s);
  drawNorthArrow(ctx, P.x1 - 46 * u, P.y0 + 52 * u, u);

  ctx.restore(); // end paper clip

  // paper edge
  ctx.beginPath();
  tracePaper(ctx);
  ctx.strokeStyle = "rgba(70,50,30,0.7)";
  ctx.lineWidth = 1.2 * u;
  ctx.stroke();

  // ---- props on the desk ---------------------------------------------------------------------
  drawPapers(ctx, w, h, u);
  drawMug(ctx, w * 0.9, h * 0.79, u);
  drawAshtray(ctx, w * 0.965, h * 0.955, u);

  // ---- lamp light: a warm pool from the top-left, darkness beyond -------------------------------
  const lx = w * 0.09, ly = h * 0.24;
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  const dark = ctx.createRadialGradient(lx, ly, h * 0.2, lx + w * 0.15, ly + h * 0.15, w * 0.95);
  dark.addColorStop(0, "rgba(255,236,200,1)");
  dark.addColorStop(0.5, "rgba(226,200,166,1)");
  dark.addColorStop(1, "rgba(110,100,100,1)");
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "lighter";
  const warm = ctx.createRadialGradient(lx, ly, 0, lx, ly, h * 0.75);
  warm.addColorStop(0, "rgba(255,170,70,0.3)");
  warm.addColorStop(0.5, "rgba(255,150,60,0.1)");
  warm.addColorStop(1, "rgba(255,140,50,0)");
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
  drawLamp(ctx, w, h, u);

  return {
    X, Y, scale: s,
    clip: tracePaper,
  };
}

// ---- pieces ---------------------------------------------------------------------------------

function line(ctx: CanvasRenderingContext2D, X: (x: number) => number, Y: (y: number) => number, city: City, a: number, b: number): void {
  const na = city.nodes[a]!, nb = city.nodes[b]!;
  ctx.beginPath();
  ctx.moveTo(X(na.x), Y(na.y));
  ctx.lineTo(X(nb.x), Y(nb.y));
  ctx.stroke();
}

function tick(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number): void {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

/** A building lot drawn as two or three abutting footprints, as on a city plan. */
function drawFootprint(ctx: CanvasRenderingContext2D, b: Building, X: (x: number) => number, Y: (y: number) => number, u: number, rnd: (...k: number[]) => number): void {
  const x0 = X(b.x0), y0 = Y(b.y0), x1 = X(b.x1), y1 = Y(b.y1);
  const tone = BUILDING_TONE[b.district];
  const parts: [number, number, number, number][] = [];
  const wide = x1 - x0 > y1 - y0;
  const n = b.floors >= 4 || b.kind === "factory" || b.kind === "warehouse" ? 1 : 1 + Math.floor(rnd(90, b.id) * 3);
  let at = 0;
  for (let i = 0; i < n; i++) {
    const next = i === n - 1 ? 1 : at + (1 - at) * (0.35 + rnd(91, b.id, i) * 0.35);
    if (wide) parts.push([x0 + (x1 - x0) * at, y0, x0 + (x1 - x0) * next, y1]);
    else parts.push([x0, y0 + (y1 - y0) * at, x1, y0 + (y1 - y0) * next]);
    at = next;
  }
  const split: [number, number, number, number][] = [];
  parts.forEach(([a, b2, c, d], i) => {
    const deep = wide ? d - b2 : c - a;
    if (deep > 22 * u && rnd(93, b.id, i) < 0.75 && b.kind !== "factory" && b.kind !== "warehouse") {
      const t = 0.45 + rnd(94, b.id, i) * 0.2;
      if (wide) split.push([a, b2, c, b2 + (d - b2) * t], [a, b2 + (d - b2) * t, c, d]);
      else split.push([a, b2, a + (c - a) * t, d], [a + (c - a) * t, b2, c, d]);
    } else split.push([a, b2, c, d]);
  });
  split.forEach(([a, b2, c, d], i) => {
    const k = 0.72 + rnd(92, b.id, i) * 0.22 - Math.min(0.2, b.floors * 0.025);
    ctx.fillStyle = `rgb(${(tone[0] * k) | 0},${(tone[1] * k) | 0},${(tone[2] * k) | 0})`;
    ctx.fillRect(a, b2, c - a, d - b2);
    ctx.strokeStyle = "rgba(34,24,14,0.85)";
    ctx.lineWidth = 0.8 * u;
    ctx.strokeRect(a, b2, c - a, d - b2);
  });
  // tall buildings get a darker inner court line to read as height
  if (b.floors >= 4) {
    ctx.strokeStyle = "rgba(30,20,12,0.45)";
    ctx.strokeRect(x0 + 2.5 * u, y0 + 2.5 * u, x1 - x0 - 5 * u, y1 - y0 - 5 * u);
  }
}

function drawLandmarks(ctx: CanvasRenderingContext2D, city: City, X: (x: number) => number, Y: (y: number) => number, s: number, u: number, rnd: (...k: number[]) => number): void {
  ctx.save();
  const ink = "rgb(40,32,24)";
  const mid = "rgb(84,74,62)";
  // station: a hall with an arched front
  for (const b of city.buildings.filter((b) => b.kind === "station")) {
    const cx = X((b.x0 + b.x1) / 2), cy = Y((b.y0 + b.y1) / 2);
    const w = Math.max(40 * u, (b.x1 - b.x0) * s * 1.1), hgt = w * 0.45;
    ctx.fillStyle = mid;
    ctx.fillRect(cx - w / 2, cy - hgt / 2, w, hgt);
    ctx.fillStyle = ink;
    ctx.fillRect(cx - w / 2 - 4 * u, cy - hgt / 2 - 6 * u, 10 * u, hgt + 6 * u);
    ctx.fillRect(cx + w / 2 - 6 * u, cy - hgt / 2 - 6 * u, 10 * u, hgt + 6 * u);
    ctx.beginPath();
    ctx.arc(cx, cy + hgt / 2, w * 0.28, Math.PI, 0);
    ctx.fillStyle = "rgb(196,176,136)";
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.2 * u;
    ctx.stroke();
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * w * 0.1, cy + hgt / 2);
      ctx.lineTo(cx + i * w * 0.09, cy + hgt / 2 - w * 0.25);
      ctx.stroke();
    }
    ctx.strokeRect(cx - w / 2, cy - hgt / 2, w, hgt);
  }
  // factories: sawtooth roofs and smoking chimneys
  for (const b of city.buildings.filter((b) => b.kind === "factory")) {
    const cx = X((b.x0 + b.x1) / 2), cy = Y((b.y0 + b.y1) / 2);
    const w = 30 * u, hgt = 14 * u;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy + hgt / 2);
    for (let i = 0; i < 4; i++) {
      const x = cx - w / 2 + (i * w) / 4;
      ctx.lineTo(x, cy - hgt * 0.1);
      ctx.lineTo(x + w / 4, cy - hgt / 2);
      ctx.lineTo(x + w / 4, cy - hgt * 0.1);
    }
    ctx.lineTo(cx + w / 2, cy + hgt / 2);
    ctx.closePath();
    ctx.fill();
    for (let k = 0; k < 2; k++) {
      const x = cx + (k ? 6 : -10) * u;
      ctx.fillRect(x, cy - hgt * 1.6, 4 * u, hgt * 1.4);
      for (let p = 0; p < 4; p++) {
        ctx.fillStyle = `rgba(60,54,48,${0.35 - p * 0.07})`;
        ctx.beginPath();
        ctx.arc(x + 2 * u + p * 5 * u, cy - hgt * 1.7 - p * 5 * u, (3 + p * 1.5) * u, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = ink;
    }
  }
  // warehouses: low sheds with a ridge
  for (const b of city.buildings.filter((b) => b.kind === "warehouse")) {
    const cx = X((b.x0 + b.x1) / 2), cy = Y((b.y0 + b.y1) / 2);
    ctx.fillStyle = mid;
    ctx.fillRect(cx - 12 * u, cy - 5 * u, 24 * u, 10 * u);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1 * u;
    ctx.strokeRect(cx - 12 * u, cy - 5 * u, 24 * u, 10 * u);
    tick(ctx, cx - 12 * u, cy, cx + 12 * u, cy);
  }
  // cranes along the waterfront bank
  const shore = city.blocks.filter((b) => b.district === "waterfront" && b.use !== "river" && b.dry !== "all");
  const banks = shore.length ? shore : city.blocks.filter((b) => b.district === "waterfront" && b.use !== "river");
  banks.slice(0, 3).forEach((b, i) => {
    const bx = X(b.x0 + (b.x1 - b.x0) * (0.3 + rnd(100, i) * 0.4));
    const by = Y(b.dry === "north" ? b.y1 - 30 : b.dry === "south" ? b.y0 + 30 : (b.y0 + b.y1) / 2);
    drawCrane(ctx, bx, by, u, i % 2 === 0);
  });
  // water tower beside the rail yards
  const yard = city.blocks.find((b) => b.use === "railyard");
  if (yard) drawWaterTower(ctx, X(yard.x1 - 20), Y(yard.y0 + 26), u);
  ctx.restore();
}

function drawCrane(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, flip: boolean): void {
  const k = flip ? -1 : 1;
  ctx.save();
  ctx.strokeStyle = "rgb(36,28,20)";
  ctx.lineWidth = 1.4 * u;
  const h = 30 * u;
  ctx.beginPath();
  ctx.moveTo(x - 5 * u, y);
  ctx.lineTo(x - 2 * u, y - h);
  ctx.moveTo(x + 5 * u, y);
  ctx.lineTo(x + 2 * u, y - h);
  for (let i = 0; i < 4; i++) {
    const y0 = y - (i * h) / 4, y1 = y - ((i + 1) * h) / 4;
    ctx.moveTo(x - 5 * u + i * 0.75 * u, y0);
    ctx.lineTo(x + 5 * u - (i + 1) * 0.75 * u, y1);
  }
  ctx.moveTo(x - 6 * k * u, y - h);
  ctx.lineTo(x + 20 * k * u, y - h - 4 * u);
  ctx.moveTo(x, y - h - 8 * u);
  ctx.lineTo(x + 20 * k * u, y - h - 4 * u);
  ctx.moveTo(x, y - h - 8 * u);
  ctx.lineTo(x - 6 * k * u, y - h);
  ctx.moveTo(x + 16 * k * u, y - h - 3 * u);
  ctx.lineTo(x + 16 * k * u, y - h + 10 * u);
  ctx.stroke();
  ctx.fillStyle = "rgb(36,28,20)";
  ctx.fillRect(x - 7 * u, y - 2 * u, 14 * u, 3 * u);
  ctx.restore();
}

function drawWaterTower(ctx: CanvasRenderingContext2D, x: number, y: number, u: number): void {
  ctx.save();
  ctx.strokeStyle = "rgb(36,28,20)";
  ctx.fillStyle = "rgb(50,40,30)";
  ctx.lineWidth = 1.3 * u;
  ctx.beginPath();
  ctx.moveTo(x - 7 * u, y);
  ctx.lineTo(x - 5 * u, y - 16 * u);
  ctx.moveTo(x + 7 * u, y);
  ctx.lineTo(x + 5 * u, y - 16 * u);
  ctx.moveTo(x - 6.5 * u, y - 5 * u);
  ctx.lineTo(x + 6.5 * u, y - 11 * u);
  ctx.moveTo(x + 6.5 * u, y - 5 * u);
  ctx.lineTo(x - 6.5 * u, y - 11 * u);
  ctx.stroke();
  ctx.fillRect(x - 8 * u, y - 28 * u, 16 * u, 12 * u);
  ctx.beginPath();
  ctx.moveTo(x - 9 * u, y - 28 * u);
  ctx.lineTo(x, y - 34 * u);
  ctx.lineTo(x + 9 * u, y - 28 * u);
  ctx.fill();
  ctx.restore();
}

function drawRiverLabel(ctx: CanvasRenderingContext2D, city: City, X: (x: number) => number, Y: (y: number) => number, u: number): void {
  const pts = city.river.points.map(([x, y]) => [X(x), Y(y)] as [number, number]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = cum[cum.length - 1]!;
  const text = `${city.name.toUpperCase()}  RIVER`;
  ctx.save();
  ctx.font = `${Math.round(15 * u)}px ${FONT.serif}`;
  ctx.fillStyle = "rgba(214,224,222,0.85)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const spacing = 6 * u;
  let width = 0;
  for (const ch of text) width += ctx.measureText(ch).width + spacing;
  // in the middle of the river's visible run, a little toward the left like the reference
  let at = total * 0.42 - width / 2;
  const posAt = (d: number) => {
    let i = 1;
    while (i < pts.length - 1 && cum[i]! < d) i++;
    const a = pts[i - 1]!, b = pts[i]!;
    const t = (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1);
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  };
  for (const ch of text) {
    const cw = ctx.measureText(ch).width;
    const p = posAt(at + cw / 2);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.ang);
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    at += cw + spacing;
  }
  ctx.restore();
}

function drawNeighbourhoodLabels(ctx: CanvasRenderingContext2D, city: City, X: (x: number) => number, Y: (y: number) => number, u: number): void {
  const placed: [number, number, number, number][] = [];
  ctx.save();
  ctx.font = `bold ${Math.round(15 * u)}px ${FONT.serif}`;
  ctx.textBaseline = "middle";
  for (const n of city.neighborhoods) {
    const blocks = n.blocks.map((i) => city.blocks[i]!).filter((b) => b.use !== "river");
    if (!blocks.length) continue;
    let cx = 0, cy = 0;
    for (const b of blocks) (cx += (b.x0 + b.x1) / 2, (cy += (b.y0 + b.y1) / 2));
    cx /= blocks.length;
    cy /= blocks.length;
    // snap to the block nearest the centroid so labels sit on land
    let best = blocks[0]!, bd = Infinity;
    for (const b of blocks) {
      const d = Math.hypot((b.x0 + b.x1) / 2 - cx, (b.y0 + b.y1) / 2 - cy);
      if (d < bd) (bd = d, (best = b));
    }
    const label = n.name.toUpperCase();
    let width = 0;
    for (const ch of label) width += ctx.measureText(ch).width + 2.2 * u;
    const bw = width + 22 * u, bh = 26 * u;
    let x = X((best.x0 + best.x1) / 2) - bw / 2, y = Y((best.y0 + best.y1) / 2) - bh / 2;
    for (let k = 0; k < 6 && placed.some((r) => x < r[2] && x + bw > r[0] && y < r[3] && y + bh > r[1]); k++) y += bh + 6 * u;
    placed.push([x, y, x + bw, y + bh]);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 4 * u;
    ctx.shadowOffsetY = 1.5 * u;
    ctx.fillStyle = "rgb(226,210,176)";
    ctx.fillRect(x, y, bw, bh);
    ctx.restore();
    ctx.strokeStyle = "rgba(40,28,16,0.9)";
    ctx.lineWidth = 1.3 * u;
    ctx.strokeRect(x + 0.5, y + 0.5, bw - 1, bh - 1);
    ctx.fillStyle = rgb(PALETTE.ink);
    drawSpaced(ctx, label, x + bw / 2, y + bh / 2 + 1, 2.2 * u, "center");
  }
  ctx.restore();
}

function drawCartouche(ctx: CanvasRenderingContext2D, city: City, x: number, y: number, u: number): void {
  const w = 240 * u, h = 140 * u;
  ctx.save();
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, "rgba(220,200,160,0.96)");
  g.addColorStop(1, "rgba(212,190,148,0.96)");
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = rgb(PALETTE.ink);
  ctx.textBaseline = "middle";
  ctx.font = `${Math.round(36 * u)}px ${FONT.serif}`;
  drawSpaced(ctx, city.name.toUpperCase(), x + w / 2, y + 40 * u, 2.5 * u, "center");
  ctx.font = `${Math.round(15 * u)}px ${FONT.serif}`;
  drawSpaced(ctx, "CITY MAP", x + w / 2, y + 76 * u, 4 * u, "center");
  ctx.font = `${Math.round(12 * u)}px ${FONT.serif}`;
  ctx.strokeStyle = "rgba(40,28,16,0.85)";
  ctx.lineWidth = 1 * u;
  const tw = drawSpaced(ctx, "CIRCA 1947", x + w / 2, y + 106 * u, 3 * u, "center");
  ctx.beginPath();
  ctx.moveTo(x + w / 2 - tw / 2 - 40 * u, y + 106 * u);
  ctx.lineTo(x + w / 2 - tw / 2 - 10 * u, y + 106 * u);
  ctx.moveTo(x + w / 2 + tw / 2 + 10 * u, y + 106 * u);
  ctx.lineTo(x + w / 2 + tw / 2 + 40 * u, y + 106 * u);
  ctx.stroke();
  ctx.restore();
}

function drawLegend(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, s: number): void {
  // scale bar: one eighth of a mile (201 m) in real map metres
  const metres = 201.2;
  const len = metres * s;
  const w = Math.max(164 * u, len + 40 * u), h = 152 * u;
  ctx.save();
  ctx.fillStyle = "rgba(222,204,166,0.97)";
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(40,28,16,0.85)";
  ctx.lineWidth = 1.2 * u;
  ctx.strokeRect(x, y, w, h);
  ctx.strokeRect(x + 4 * u, y + 4 * u, w - 8 * u, h - 8 * u);
  ctx.font = `${Math.round(11.5 * u)}px ${FONT.serif}`;
  ctx.fillStyle = rgb(PALETTE.ink);
  ctx.textBaseline = "middle";
  const row = (i: number) => y + 24 * u + i * 24 * u;
  const sx0 = x + 16 * u, sx1 = x + 60 * u, tx = x + 72 * u;
  // tram
  ctx.strokeStyle = "rgb(236,226,204)";
  ctx.lineWidth = 3.6 * u;
  tick(ctx, sx0, row(0), sx1, row(0));
  ctx.setLineDash([5 * u, 3.5 * u]);
  ctx.strokeStyle = "rgb(22,18,14)";
  ctx.lineWidth = 2.4 * u;
  tick(ctx, sx0, row(0), sx1, row(0));
  ctx.setLineDash([]);
  drawSpaced(ctx, "TRAM LINE", tx, row(0), 1.2 * u);
  // rail
  ctx.lineWidth = 2 * u;
  tick(ctx, sx0, row(1), sx1, row(1));
  ctx.lineWidth = 1.1 * u;
  for (let xx = sx0 + 3 * u; xx < sx1; xx += 5.5 * u) tick(ctx, xx, row(1) - 4 * u, xx, row(1) + 4 * u);
  drawSpaced(ctx, "RAIL LINE", tx, row(1), 1.2 * u);
  // bridge
  ctx.fillStyle = "rgb(30,22,14)";
  ctx.fillRect(sx0, row(2) - 5 * u, sx1 - sx0, 10 * u);
  ctx.fillStyle = "rgb(196,180,146)";
  ctx.fillRect(sx0, row(2) - 3 * u, sx1 - sx0, 6 * u);
  ctx.fillStyle = rgb(PALETTE.ink);
  drawSpaced(ctx, "BRIDGE", tx, row(2), 1.2 * u);
  // river
  ctx.fillStyle = "rgb(76,100,112)";
  ctx.fillRect(sx0, row(3) - 6 * u, sx1 - sx0, 12 * u);
  ctx.fillStyle = rgb(PALETTE.ink);
  drawSpaced(ctx, "RIVER", tx, row(3), 1.2 * u);
  const by = row(4) + 6 * u;
  ctx.strokeStyle = "rgb(22,18,14)";
  ctx.lineWidth = 1.2 * u;
  tick(ctx, sx0, by, sx0 + len, by);
  for (const k of [0, 0.5, 1]) tick(ctx, sx0 + len * k, by - 4 * u, sx0 + len * k, by + 4 * u);
  ctx.fillStyle = rgb(PALETTE.ink);
  ctx.font = `${Math.round(10 * u)}px ${FONT.serif}`;
  ctx.textAlign = "center";
  ctx.fillText("0", sx0, by - 10 * u);
  ctx.fillText("100 M", sx0 + len / 2, by - 10 * u);
  ctx.fillText("1/8 MI", sx0 + len, by - 10 * u);
  ctx.restore();
}

function drawNorthArrow(ctx: CanvasRenderingContext2D, x: number, y: number, u: number): void {
  ctx.save();
  ctx.fillStyle = "rgb(30,22,14)";
  ctx.font = `bold ${Math.round(16 * u)}px ${FONT.serif}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("N", x, y - 26 * u);
  ctx.beginPath();
  ctx.moveTo(x, y - 14 * u);
  ctx.lineTo(x + 9 * u, y + 18 * u);
  ctx.lineTo(x, y + 10 * u);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x, y - 14 * u);
  ctx.lineTo(x - 9 * u, y + 18 * u);
  ctx.lineTo(x, y + 10 * u);
  ctx.closePath();
  ctx.strokeStyle = "rgb(30,22,14)";
  ctx.lineWidth = 1.2 * u;
  ctx.stroke();
  ctx.restore();
}

function drawLamp(ctx: CanvasRenderingContext2D, w: number, h: number, u: number): void {
  // an angled desk lamp reaching in from the top-left corner
  const cx = w * 0.035, cy = h * 0.115;
  ctx.save();
  // arm
  ctx.strokeStyle = "rgb(24,24,28)";
  ctx.lineWidth = 9 * u;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-20 * u, h * 0.5);
  ctx.lineTo(w * 0.012, h * 0.26);
  ctx.lineTo(cx - 26 * u, cy - 26 * u);
  ctx.stroke();
  ctx.fillStyle = "rgb(30,30,34)";
  ctx.beginPath();
  ctx.arc(w * 0.012, h * 0.26, 9 * u, 0, Math.PI * 2);
  ctx.fill();
  ctx.translate(cx, cy);
  ctx.rotate(-0.42);
  const sw = 124 * u, sh = 78 * u;
  // shade: a flat dark cone in three tones
  ctx.beginPath();
  ctx.moveTo(-sw * 0.2, -sh * 0.55);
  ctx.lineTo(sw * 0.2, -sh * 0.55);
  ctx.lineTo(sw * 0.5, sh * 0.42);
  ctx.lineTo(-sw * 0.5, sh * 0.42);
  ctx.closePath();
  const g = ctx.createLinearGradient(-sw * 0.5, 0, sw * 0.5, 0);
  g.addColorStop(0, "rgb(20,20,24)");
  g.addColorStop(0.55, "rgb(46,46,52)");
  g.addColorStop(0.72, "rgb(88,84,82)");
  g.addColorStop(1, "rgb(30,30,34)");
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = "rgb(10,10,12)";
  ctx.lineWidth = 2 * u;
  ctx.stroke();
  ctx.fillStyle = "rgb(36,36,40)";
  ctx.fillRect(-sw * 0.08, -sh * 0.72, sw * 0.16, sh * 0.2);
  // rim and bulb
  ctx.beginPath();
  ctx.ellipse(0, sh * 0.42, sw * 0.5, sh * 0.11, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgb(255,214,140)";
  ctx.fill();
  const glow = ctx.createRadialGradient(0, sh * 0.42, 0, 0, sh * 0.42, sw * 0.9);
  glow.addColorStop(0, "rgba(255,210,130,0.55)");
  glow.addColorStop(0.3, "rgba(255,180,90,0.18)");
  glow.addColorStop(1, "rgba(255,160,60,0)");
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = glow;
  ctx.fillRect(-sw, -sh * 0.2, sw * 2, sh * 1.6);
  ctx.globalCompositeOperation = "source-over";
  ctx.beginPath();
  ctx.ellipse(0, sh * 0.42, sw * 0.5, sh * 0.11, 0, 0, Math.PI * 2);
  ctx.strokeStyle = "rgb(60,56,52)";
  ctx.lineWidth = 3 * u;
  ctx.stroke();
  ctx.restore();
}

function drawMug(ctx: CanvasRenderingContext2D, x: number, y: number, u: number): void {
  const r = 58 * u, hgt = 112 * u;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 20 * u;
  ctx.shadowOffsetX = -8 * u;
  ctx.shadowOffsetY = 6 * u;
  const g = ctx.createLinearGradient(x - r, 0, x + r, 0);
  g.addColorStop(0, "rgb(150,140,128)");
  g.addColorStop(0.35, "rgb(176,166,150)");
  g.addColorStop(0.8, "rgb(96,90,84)");
  g.addColorStop(1, "rgb(60,56,54)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - r, y);
  ctx.lineTo(x - r, y + hgt);
  ctx.ellipse(x, y + hgt, r, r * 0.26, 0, Math.PI, 0, true);
  ctx.lineTo(x + r, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // handle
  ctx.save();
  ctx.strokeStyle = "rgb(110,102,94)";
  ctx.lineWidth = 13 * u;
  ctx.beginPath();
  ctx.ellipse(x + r + 4 * u, y + hgt * 0.45, 28 * u, 34 * u, 0, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  ctx.strokeStyle = "rgb(70,66,62)";
  ctx.lineWidth = 3 * u;
  ctx.stroke();
  // rim and coffee
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 0.26, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgb(196,186,170)";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x, y + 4 * u, r * 0.86, r * 0.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgb(34,22,14)";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x - r * 0.3, y + 2 * u, r * 0.3, r * 0.05, 0, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,200,140,0.18)";
  ctx.fill();
  ctx.restore();
}

function drawAshtray(ctx: CanvasRenderingContext2D, x: number, y: number, u: number): void {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = 14 * u;
  ctx.fillStyle = "rgb(70,66,60)";
  ctx.beginPath();
  ctx.moveTo(x - 56 * u, y - 18 * u);
  ctx.lineTo(x + 60 * u, y - 22 * u);
  ctx.lineTo(x + 64 * u, y + 10 * u);
  ctx.lineTo(x - 60 * u, y + 14 * u);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.fillStyle = "rgb(40,38,36)";
  ctx.beginPath();
  ctx.moveTo(x - 44 * u, y - 14 * u);
  ctx.lineTo(x + 48 * u, y - 17 * u);
  ctx.lineTo(x + 50 * u, y + 2 * u);
  ctx.lineTo(x - 46 * u, y + 5 * u);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgb(214,206,190)";
  ctx.lineWidth = 6 * u;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - 4 * u, y - 6 * u);
  ctx.lineTo(x + 34 * u, y - 18 * u);
  ctx.stroke();
  ctx.strokeStyle = "rgb(120,60,40)";
  ctx.beginPath();
  ctx.moveTo(x - 6 * u, y - 5 * u);
  ctx.lineTo(x - 4 * u, y - 6 * u);
  ctx.stroke();
  ctx.restore();
}

function drawPapers(ctx: CanvasRenderingContext2D, w: number, h: number, u: number): void {
  const sheets: [number, number, number, string][] = [
    [w * 0.045, h - 40 * u, -0.05, "rgb(168,148,112)"],
    [w * 0.06, h - 26 * u, 0.03, "rgb(196,176,136)"],
    [w * 0.075, h - 14 * u, -0.02, "rgb(214,196,156)"],
  ];
  for (const [x, y, a, col] of sheets) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 10 * u;
    ctx.fillStyle = col;
    ctx.fillRect(0, 0, 260 * u, 120 * u);
    ctx.restore();
  }
  // paperclip
  ctx.save();
  ctx.translate(w * 0.1, h - 30 * u);
  ctx.rotate(-0.3);
  ctx.strokeStyle = "rgb(170,170,176)";
  ctx.lineWidth = 2.6 * u;
  ctx.beginPath();
  ctx.moveTo(0, 30 * u);
  ctx.lineTo(0, 4 * u);
  ctx.arc(7 * u, 4 * u, 7 * u, Math.PI, 0);
  ctx.lineTo(14 * u, 38 * u);
  ctx.arc(5 * u, 38 * u, 9 * u, 0, Math.PI);
  ctx.lineTo(-4 * u, 8 * u);
  ctx.stroke();
  ctx.restore();
}
