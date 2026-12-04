import { formatDate, lightsOn, type World } from "@loose-ends/sim";
import {
  drawButton, traceStrokeText, finish, hash01, mix, PALETTE, rgb, FONT, drawSpaced, type RGB,
} from "@loose-ends/render";
import type { PointerInfo, Screen, Shell } from "../shell";

/**
 * Title screen, after docs/design/title.png: a wet rooftop at night, the LOOSE ENDS neon
 * sign on a steel lattice, and behind it the skyline of the seed's own city. Skyline
 * silhouettes are the city's real buildings (height from floors) and their windows light
 * up in proportion to the rooms the simulation has lit right now. The rain is the title's
 * mood and always falls; it is heavier when the simulation is raining too.
 */

interface Button { label: string; disabled: boolean; action: () => void }

const ROOF_Y = 0.69;

export function titleScreen(shell: Shell): Screen {
  let time = 0;
  let hover = -1;
  let selected = 0;
  let editingSeed: string | null = null;
  let W = 0, H = 0;

  // caches
  let roof: HTMLCanvasElement | null = null;
  let roofKey = "";
  let sky: HTMLCanvasElement | null = null;
  let skyKey = "";
  let litKey = "";
  let litFraction: number[] = [];

  const buttons: Button[] = [
    { label: "New case", disabled: false, action: () => shell.go("map") },
    { label: "Continue", disabled: true, action: () => {} }, // no saved games until Step 30
    { label: "Enter a seed", disabled: false, action: () => (editingSeed = "") },
    { label: "Settings", disabled: true, action: () => {} },
  ];

  const btnRect = (i: number) => ({ x: 0.035 * W, y: (0.703 + i * 0.0625) * H, w: 0.182 * W, h: 0.047 * H });

  function activate(i: number): void {
    const b = buttons[i];
    if (!b || b.disabled) return;
    selected = i;
    b.action();
  }

  /** Share of each building's windowed rooms the simulation has lit at this tick. */
  function updateLights(world: World): void {
    const key = `${world.seed}:${world.tick}`;
    if (key === litKey) return;
    litKey = key;
    const c = world.city;
    const lit = new Array<number>(c.buildings.length).fill(0);
    const tot = new Array<number>(c.buildings.length).fill(0);
    const s = shell.live.sky();
    for (const r of c.rooms) {
      if (r.windows <= 0) continue;
      tot[r.building]! += r.windows;
      if (lightsOn(world, r.id, s)) lit[r.building]! += r.windows;
    }
    litFraction = lit.map((n, i) => (tot[i]! > 0 ? n / tot[i]! : 0));
    skyKey = ""; // windows changed: redraw the skyline layer
  }

  return {
    frame(ctx, w, h, dt, frame) {
      W = w;
      H = h;
      time += Math.max(0, dt);
      const live = shell.live;
      const world = live.world;
      updateLights(world);

      const sk = `${w}x${h}:${world.seed}`;
      if (!sky || skyKey !== sk) {
        sky = drawSkyline(w, h, world, litFraction);
        skyKey = sk;
      }
      if (!roof || roofKey !== `${w}x${h}`) {
        roof = drawRooftop(w, h);
        roofKey = `${w}x${h}`;
      }

      ctx.drawImage(sky, 0, 0);
      drawSmoke(ctx, w, h, time, live.weather().wind);
      drawSign(ctx, w, h, time);
      ctx.drawImage(roof, 0, 0);
      drawWetRoof(ctx, w, h, time);
      drawRain(ctx, w, h, time, live.weather());
      finish(ctx, w, h, { bloom: 0.8, paint: 0.3, grade: 0.35, vignette: 0.55, grain: 0.06, frame });

      // menu
      buttons.forEach((b, i) => {
        const r = btnRect(i);
        const label = i === 2 && editingSeed !== null ? `Seed: ${editingSeed}${Math.floor(time * 2) % 2 ? "_" : " "}` : b.label;
        drawButton(ctx, r.x, r.y, r.w, r.h, label, {
          selected: i === selected && !b.disabled, hover: i === hover && !b.disabled && i !== selected, disabled: b.disabled,
        });
      });

      // caption: which city this is
      ctx.save();
      ctx.font = `${Math.round(h * 0.017)}px ${FONT.label}`;
      ctx.fillStyle = rgb(PALETTE.cream, 0.62);
      ctx.textBaseline = "alphabetic";
      drawSpaced(ctx, `${world.city.name.toUpperCase()}  ·  SEED ${world.seed}`, w * 0.975, h * 0.955, h * 0.004, "right");
      ctx.font = `italic ${Math.round(h * 0.016)}px ${FONT.serif}`;
      ctx.fillStyle = rgb(PALETTE.cream, 0.45);
      ctx.textAlign = "right";
      const m = live.minuteOfDay();
      ctx.fillText(`${formatDate(world.tick)} · ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`, w * 0.975, h * 0.978);
      if (editingSeed !== null) {
        ctx.textAlign = "left";
        ctx.fillStyle = rgb(PALETTE.cyan, 0.8);
        const r = btnRect(2);
        ctx.fillText("type a number, Enter to build the city, Esc to cancel", r.x + r.w + w * 0.012, r.y + r.h * 0.62);
      }
      ctx.restore();

    },

    pointer(p: PointerInfo) {
      let hit = -1;
      buttons.forEach((_, i) => {
        const r = btnRect(i);
        if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) hit = i;
      });
      if (p.type === "move") hover = hit;
      if (p.type === "click" && hit >= 0) activate(hit);
    },

    key(e: KeyboardEvent) {
      if (editingSeed !== null) {
        if (/^[0-9]$/.test(e.key) && editingSeed.length < 9) editingSeed += e.key;
        else if (e.key === "Backspace") editingSeed = editingSeed.slice(0, -1);
        else if (e.key === "Escape") (editingSeed = null), (selected = 0);
        else if (e.key === "Enter") {
          const n = Number(editingSeed);
          editingSeed = null;
          selected = 0;
          if (n > 0) {
            shell.setSeed(n);
            litKey = "";
            skyKey = "";
          }
        } else return;
        e.preventDefault();
        return;
      }
      const enabled = buttons.map((b, i) => (b.disabled ? -1 : i)).filter((i) => i >= 0);
      const at = enabled.indexOf(selected);
      if (e.key === "ArrowDown") selected = enabled[(at + 1) % enabled.length]!;
      else if (e.key === "ArrowUp") selected = enabled[(at - 1 + enabled.length) % enabled.length]!;
      else if (e.key === "Enter") activate(selected);
      else return;
      e.preventDefault();
    },
  };
}

// ---------------------------------------------------------------------------------------
// Skyline: the city's buildings as silhouettes in three bands fading into the rain haze.

function drawSkyline(W: number, H: number, world: World, lit: number[]): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d")!;
  const seed = world.seed;

  // sky: rain-laden, darkest at the top
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, "rgb(9,13,22)");
  g.addColorStop(0.55, "rgb(24,33,48)");
  g.addColorStop(1, "rgb(44,56,74)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // low cloud banks
  for (let i = 0; i < 9; i++) {
    const x = hash01(seed, i, 1) * W, y = (0.05 + hash01(seed, i, 2) * 0.3) * H;
    const r = (0.18 + hash01(seed, i, 3) * 0.25) * W;
    const cg = ctx.createRadialGradient(x, y, 0, x, y, r);
    cg.addColorStop(0, "rgba(54,66,86,0.1)");
    cg.addColorStop(1, "rgba(54,66,86,0)");
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const bs = world.city.buildings;
  // tallest buildings become the towers
  const byHeight = bs.map((b) => b.id).sort((a, b) => bs[b]!.floors - bs[a]!.floors || a - b);
  const towers = byHeight.slice(0, 3);
  const rest = bs.map((b) => b.id).filter((id) => !towers.includes(id));

  const bands: { base: number; scale: number; body: RGB; edge: RGB; win: number; ids: number[]; x0: number }[] = [
    { base: 0.55, scale: 0.036, body: [38, 50, 70], edge: [54, 68, 90], win: 0.62, ids: rest.slice(0, 46), x0: 0.44 },
    { base: 0.63, scale: 0.034, body: [26, 34, 50], edge: [40, 50, 68], win: 0.85, ids: rest.slice(46, 80), x0: 0.46 },
    { base: 0.7, scale: 0.034, body: [16, 20, 30], edge: [32, 38, 52], win: 1, ids: rest.slice(80, 98), x0: 0.47 },
  ];

  bands.forEach((band, bi) => {
    // haze between bands
    if (bi > 0) {
      const hg = ctx.createLinearGradient(0, H * 0.15, 0, H * band.base);
      hg.addColorStop(0, "rgba(46,58,76,0)");
      hg.addColorStop(1, "rgba(40,52,72,0.42)");
      ctx.fillStyle = hg;
      ctx.fillRect(0, 0, W, H * band.base);
    }
    if (bi === 0) {
      // the towers stand in the far band
      towers.forEach((id, k) => {
        const cx = [0.765, 0.585, 0.935][k]! * W;
        const tw = [0.05, 0.042, 0.03][k]! * W;
        const top = [0.17, 0.2, 0.2][k]! * H;
        drawTower(ctx, cx, top, tw, H * band.base, band, lit[id] ?? 0, seed + id, H, k === 0);
      });
    }
    // silhouettes left to right
    let x = band.x0 * W;
    let i = 0;
    while (x < W * 1.02) {
      const id = band.ids[i % band.ids.length]!;
      const b = bs[id]!;
      const r1 = hash01(seed, bi, i, 7);
      const bw = (0.028 + r1 * 0.04) * W * (bi === 2 ? 1.5 : 1);
      const floors = b.floors + (bi === 0 ? 3 : 2) + Math.floor(hash01(seed, bi, i, 8) * (bi === 0 ? 4 : 3));
      const bh = floors * band.scale * H * (bi === 2 ? 1.1 : 1);
      const top = H * band.base - bh;
      drawBlock(ctx, x, top, bw, H - top, band, lit[id] ?? 0, seed * 31 + id + bi * 977, H, bi);
      // roof furniture and chimney stacks
      if (hash01(seed, bi, i, 9) < 0.35) {
        ctx.fillStyle = rgb(band.body);
        const sw = bw * 0.12, sx = x + bw * (0.2 + hash01(seed, i, 10) * 0.5);
        ctx.fillRect(sx, top - H * 0.012, sw, H * 0.012);
      }
      x += bw * (0.6 + hash01(seed, bi, i, 11) * 0.3);
      i++;
    }
    if (bi === 1) drawViaduct(ctx, W, H, band);
    if (bi === 2) drawWaterTower(ctx, W, H, band);
  });

  // last veil of rain haze over everything distant
  const vg = ctx.createLinearGradient(0, 0, 0, H * 0.7);
  vg.addColorStop(0, "rgba(40,52,70,0.15)");
  vg.addColorStop(1, "rgba(40,52,70,0.1)");
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H * 0.7);
  return cv;
}

type Band = { base: number; body: RGB; edge: RGB; win: number };

function drawBlock(ctx: CanvasRenderingContext2D, x: number, top: number, w: number, h: number, band: Band, lit: number, key: number, H: number, bi: number): void {
  ctx.fillStyle = rgb(band.body);
  ctx.fillRect(x, top, w, h);
  // a lit edge on one side, a cornice line
  ctx.fillStyle = rgb(band.edge);
  ctx.fillRect(x, top, Math.max(1, w * 0.06), h);
  ctx.fillRect(x, top, w, Math.max(1, H * 0.003));
  if (hash01(key, 1) < 0.4) {
    // stepped top
    ctx.fillStyle = rgb(band.body);
    ctx.fillRect(x + w * 0.2, top - H * 0.018, w * 0.55, H * 0.018);
  }
  drawWindows(ctx, x + w * 0.12, top + H * 0.012, w * 0.78, H * band.base - top - H * 0.02, band, lit, key, H, bi);
}

function drawWindows(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, band: Band, lit: number, key: number, H: number, bi: number): void {
  const cellH = H * (0.022 + bi * 0.004);
  const cellW = cellH * 0.8;
  const cols = Math.max(1, Math.floor(w / cellW));
  const rows = Math.max(1, Math.floor(h / cellH));
  const ww = cellW * 0.48, wh = cellH * 0.5;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = x + c * cellW + (cellW - ww) / 2, wy = y + r * cellH;
      // a window is lit when its hash falls under the building's lit share (stable as it changes)
      const on = hash01(key, r, c) < Math.min(0.85, lit * 1.9);
      if (on) {
        const warm = mix(PALETTE.amber, [255, 214, 150], hash01(key, r, c, 3) * 0.6);
        ctx.fillStyle = rgb(mix(band.body, warm, band.win));
      } else {
        ctx.fillStyle = rgb(mix(band.body, [12, 16, 24], 0.35));
      }
      ctx.fillRect(wx, wy, ww, wh);
    }
  }
}

function drawTower(ctx: CanvasRenderingContext2D, cx: number, top: number, w: number, base: number, band: Band, lit: number, key: number, H: number, main: boolean): void {
  // setbacks like an art-deco tower, then a spire
  const tiers = [[1, 0.42], [0.74, 0.22], [0.5, 0.14]] as const;
  let y = base;
  const total = base - top;
  for (const [fw, fh] of tiers) {
    const tw = w * fw, th = total * fh / 0.78;
    ctx.fillStyle = rgb(band.body);
    ctx.fillRect(cx - tw / 2, y - th, tw, th);
    ctx.fillStyle = rgb(band.edge);
    ctx.fillRect(cx - tw / 2, y - th, tw * 0.08, th);
    // vertical light strips on the main tower, windows on the others
    if (main) {
      for (let k = 0; k < 4; k++) {
        const sx = cx - tw / 2 + tw * (0.2 + k * 0.2);
        for (let r = 0; r < th / (H * 0.02); r++) {
          const on = hash01(key, k, r, Math.round(y)) < lit * 1.3 + 0.12;
          ctx.fillStyle = on ? rgb(mix(band.body, PALETTE.amber, 0.7)) : rgb(mix(band.body, [12, 16, 24], 0.3));
          ctx.fillRect(sx, y - th + H * 0.01 + r * H * 0.02, tw * 0.07, H * 0.014);
        }
      }
    } else {
      drawWindows(ctx, cx - tw / 2 + tw * 0.12, y - th + H * 0.01, tw * 0.78, th - H * 0.01, band, lit, key + Math.round(y), H, 0);
    }
    y -= th;
  }
  // spire
  ctx.fillStyle = rgb(band.body);
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.12, y);
  ctx.lineTo(cx, y - H * (main ? 0.1 : 0.06));
  ctx.lineTo(cx + w * 0.12, y);
  ctx.fill();
  ctx.fillRect(cx - 1, y - H * (main ? 0.14 : 0.09), 2, H * 0.05);
}

function drawViaduct(ctx: CanvasRenderingContext2D, W: number, H: number, band: Band): void {
  // an arched bridge across the river, between the middle and near bands
  const y = H * 0.505, x0 = W * 0.63, x1 = W * 0.86, deck = H * 0.022, pier = H * 0.075;
  ctx.fillStyle = rgb(mix(band.body, [20, 26, 36], 0.25));
  ctx.fillRect(x0, y, x1 - x0, deck + pier);
  ctx.fillStyle = rgb(band.edge);
  ctx.fillRect(x0, y, x1 - x0, H * 0.004);
  const n = 5, span = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const cx = x0 + span * (i + 0.5);
    ctx.fillStyle = "rgb(44,56,74)";
    ctx.beginPath();
    ctx.moveTo(cx - span * 0.36, y + deck + pier);
    ctx.lineTo(cx - span * 0.36, y + deck + span * 0.3);
    ctx.arc(cx, y + deck + span * 0.3, span * 0.36, Math.PI, 0);
    ctx.lineTo(cx + span * 0.36, y + deck + pier);
    ctx.fill();
  }
}

function drawWaterTower(ctx: CanvasRenderingContext2D, W: number, H: number, band: Band): void {
  const cx = W * 0.858, top = H * 0.345, tw = W * 0.06, th = H * 0.08, legY = H * 0.535;
  const dark: RGB = [18, 22, 30];
  ctx.strokeStyle = rgb(dark);
  ctx.lineWidth = Math.max(1.5, W * 0.0022);
  ctx.beginPath();
  const lx = [cx - tw * 0.42, cx - tw * 0.14, cx + tw * 0.14, cx + tw * 0.42];
  for (const x of lx) {
    ctx.moveTo(x, top + th);
    ctx.lineTo(x + (x - cx) * 0.25, legY);
  }
  for (let k = 0; k < 3; k++) {
    const y0 = top + th + ((legY - top - th) * k) / 3, y1 = top + th + ((legY - top - th) * (k + 1)) / 3;
    ctx.moveTo(lx[0]!, y0);
    ctx.lineTo(lx[3]! + tw * 0.05, y1);
    ctx.moveTo(lx[3]!, y0);
    ctx.lineTo(lx[0]! - tw * 0.05, y1);
    ctx.moveTo(lx[0]! - tw * 0.06, y1);
    ctx.lineTo(lx[3]! + tw * 0.06, y1);
  }
  ctx.stroke();
  // tank: staves, hoops and a conical roof
  ctx.fillStyle = "rgb(30,36,48)";
  ctx.fillRect(cx - tw / 2, top, tw, th);
  ctx.fillStyle = "rgb(40,48,62)";
  ctx.fillRect(cx - tw / 2, top, tw * 0.18, th);
  ctx.strokeStyle = "rgba(10,12,18,0.8)";
  ctx.lineWidth = 1;
  for (let k = 1; k < 3; k++) {
    ctx.beginPath();
    ctx.moveTo(cx - tw / 2, top + (th * k) / 3);
    ctx.lineTo(cx + tw / 2, top + (th * k) / 3);
    ctx.stroke();
  }
  ctx.fillStyle = rgb(dark);
  ctx.beginPath();
  ctx.moveTo(cx - tw * 0.58, top + H * 0.004);
  ctx.lineTo(cx, top - H * 0.04);
  ctx.lineTo(cx + tw * 0.58, top + H * 0.004);
  ctx.fill();
  ctx.fillRect(cx - tw * 0.62, legY, tw * 1.24, H * 0.006);
  void band;
}

// ---------------------------------------------------------------------------------------
// The neon sign and its lattice.

function drawSign(ctx: CanvasRenderingContext2D, W: number, H: number, t: number): void {
  // steel lattice frame behind the letters
  const steel = "rgb(20,22,28)";
  const x0 = W * 0.115, x1 = W * 0.48, y0 = H * 0.045, y1 = H * 0.595;
  ctx.save();
  ctx.strokeStyle = steel;
  ctx.lineCap = "square";
  const post = Math.max(3, W * 0.006);
  const posts = [x0 + W * 0.055, x0 + W * 0.15, x0 + W * 0.25, x1 - W * 0.01];
  ctx.lineWidth = post;
  ctx.beginPath();
  for (const px of posts) {
    ctx.moveTo(px, y0 + (px - x0) * 0.06);
    ctx.lineTo(px, y1);
  }
  const rails = [0.06, 0.21, 0.36, 0.5, 0.68];
  for (const r of rails) {
    ctx.moveTo(x0 + W * 0.03, y0 + H * r);
    ctx.lineTo(x1, y0 + H * r + H * 0.035);
  }
  ctx.stroke();
  // diagonal bracing
  ctx.lineWidth = post * 0.55;
  ctx.beginPath();
  for (let i = 0; i < posts.length - 1; i++) {
    for (let k = 0; k < rails.length - 1; k++) {
      const ax = posts[i]!, bx = posts[i + 1]!;
      const ay = y0 + H * rails[k]!, by = y0 + H * rails[k + 1]!;
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by + H * 0.01);
      ctx.moveTo(bx, ay + H * 0.01);
      ctx.lineTo(ax, by);
    }
  }
  // the raked support on the left
  ctx.moveTo(x0, y1 * 0.5);
  ctx.lineTo(posts[0]!, y0 + H * 0.02);
  ctx.moveTo(x0 - W * 0.01, y1 * 0.42);
  ctx.lineTo(posts[1]!, y1);
  ctx.stroke();
  // faint lit edge from the neon
  ctx.strokeStyle = "rgba(255,70,60,0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const px of posts) {
    ctx.moveTo(px + post / 2, y0 + H * 0.05);
    ctx.lineTo(px + post / 2, y1);
  }
  ctx.stroke();
  ctx.restore();

  // occasional flicker: a short dip, decided by time slot, never random
  const slot = Math.floor(t * 9);
  const flickA = hash01(slot, 11) < 0.012 ? 0.25 : 1;
  const flickB = hash01(slot, 23) < 0.02 ? (hash01(slot, 24) < 0.5 ? 0.15 : 0.55) : 1;
  const size = H * 0.165;
  const red = PALETTE.neonRed;

  // a broad red wash on the surroundings
  const glow = ctx.createRadialGradient(W * 0.33, H * 0.28, 0, W * 0.33, H * 0.28, W * 0.3);
  glow.addColorStop(0, `rgba(255,40,40,${0.13 * (flickA + flickB) / 2})`);
  glow.addColorStop(1, "rgba(255,40,40,0)");
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W * 0.75, H * 0.8);
  ctx.restore();

  neonWord(ctx, "LOOSE", W * 0.205, H * 0.08, size, red, flickA, 0.3);
  neonWord(ctx, "ENDS", W * 0.225, H * 0.275, size, red, flickB, 0.6);
  neonLine(ctx, W * 0.283, H * 0.472, W * 0.457, H * 0.468, H * 0.007, red, flickA);
  neonLine(ctx, W * 0.283, H * 0.492, W * 0.457, H * 0.49, H * 0.005, red, flickA * 0.8);
}

/** Neon lettering: tube, soft bloom (shadow blur, not banded halos) and a hot core. */
function neonWord(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, c: RGB, lit: number, tracking: number): void {
  const tube = size * 0.085;
  const path = () => {
    ctx.beginPath();
    traceStrokeText(ctx, text, 0, 0, size, { slant: 0.2, tracking });
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(0.74, 1);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  // hollow letters bent from one tube, as in title.png: two parallel tubes round each stroke
  const T = tube * 0.62;
  const ring = (w: number, style: string) => {
    path();
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.stroke();
  };
  if (lit > 0) {
    ctx.shadowColor = rgb(c, 0.9 * lit);
    for (const blur of [size * 0.35, size * 0.1]) {
      ctx.shadowBlur = blur;
      ring(T * 4.2, rgb(c, lit));
    }
    ctx.shadowBlur = 0;
    ring(T * 3.4, `rgba(255,200,180,${0.85 * lit})`);
    ring(T * 2.6, rgb(c, lit));
    ring(T * 1.8, "rgb(40,12,14)");
  } else {
    ring(T * 4.2, "rgb(70,22,24)");
    ring(T * 1.8, "rgb(30,12,14)");
  }
  ctx.restore();
}

function neonLine(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, tube: number, c: RGB, lit: number): void {
  ctx.save();
  ctx.lineCap = "round";
  ctx.globalCompositeOperation = "lighter";
  for (const [w, a] of [[tube * 8, 0.05], [tube * 4, 0.1], [tube * 2.2, 0.22]] as const) {
    ctx.strokeStyle = rgb(c, a * lit);
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.strokeStyle = rgb(c);
  ctx.lineWidth = tube;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.strokeStyle = `rgba(255,230,210,${0.8 * lit})`;
  ctx.lineWidth = tube * 0.35;
  ctx.stroke();
  ctx.restore();
}

// ---------------------------------------------------------------------------------------
// The rooftop: stairwell hut with lamp and door, parapet, chimneys, vent box.

const INK = "rgba(6,8,12,0.85)";

function poly(ctx: CanvasRenderingContext2D, W: number, H: number, pts: number[], fill: string, stroke = INK, lw = 1.2): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i]! * W, y = pts[i + 1]! * H;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function drawRooftop(W: number, H: number): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext("2d")!;

  // the wet roof deck
  const rg = ctx.createLinearGradient(0, H * ROOF_Y, 0, H);
  rg.addColorStop(0, "rgb(30,34,44)");
  rg.addColorStop(1, "rgb(16,19,26)");
  poly(ctx, W, H, [0, ROOF_Y, 0.47, ROOF_Y, 0.6, 0.66, 0.88, 0.74, 0.77, 0.78, 0.77, 1, 0, 1], "", "");
  ctx.fillStyle = rg;
  ctx.fill();

  // base wall under the sign
  poly(ctx, W, H, [0.27, 0.57, 0.48, 0.57, 0.48, 0.69, 0.27, 0.7], "rgb(26,29,37)");
  poly(ctx, W, H, [0.27, 0.565, 0.49, 0.565, 0.49, 0.58, 0.27, 0.58], "rgb(44,46,54)");

  // parapet: a low wall running away to the right, top lit faintly by the neon
  poly(ctx, W, H, [0.465, 0.63, 0.6, 0.628, 0.6, 0.69, 0.465, 0.7], "rgb(30,33,42)");
  poly(ctx, W, H, [0.465, 0.622, 0.6, 0.62, 0.6, 0.633, 0.465, 0.636], "rgb(58,58,66)");
  poly(ctx, W, H, [0.6, 0.628, 0.88, 0.715, 0.88, 0.78, 0.6, 0.69], "rgb(26,29,38)");
  poly(ctx, W, H, [0.6, 0.62, 0.885, 0.705, 0.885, 0.718, 0.6, 0.633], "rgb(54,55,64)");
  // coping joints
  ctx.strokeStyle = "rgba(8,10,14,0.7)";
  ctx.lineWidth = 1;
  for (let k = 1; k < 8; k++) {
    const f = k / 8;
    const x = 0.6 + 0.28 * f, y = 0.62 + 0.085 * f;
    ctx.beginPath();
    ctx.moveTo(x * W, y * H);
    ctx.lineTo(x * W, (y + 0.06) * H);
    ctx.stroke();
  }

  // right: raised block with two chimney pipes and a louvred vent
  poly(ctx, W, H, [0.765, 0.79, 0.8, 0.745, 1, 0.735, 1, 0.78, 0.79, 0.8], "rgb(48,50,60)");
  poly(ctx, W, H, [0.765, 0.79, 0.79, 0.8, 0.79, 1, 0.765, 1], "rgb(24,26,34)");
  poly(ctx, W, H, [0.79, 0.8, 1, 0.78, 1, 1, 0.79, 1], "rgb(32,35,44)");
  ctx.strokeStyle = "rgba(8,10,14,0.85)";
  ctx.lineWidth = Math.max(1, H * 0.003);
  for (let k = 0; k < 8; k++) {
    const y = H * (0.86 + k * 0.016);
    ctx.beginPath();
    ctx.moveTo(W * 0.84, y);
    ctx.lineTo(W * 0.96, y - H * 0.004);
    ctx.stroke();
  }
  chimney(ctx, W * 0.883, W * 0.932, H * 0.585, H * 0.775);
  chimney(ctx, W * 0.942, W * 0.985, H * 0.62, H * 0.79);

  // left: the stairwell hut
  poly(ctx, W, H, [0, 0.155, 0.1, 0.155, 0.1, 0.25, 0, 0.25], "rgb(30,32,40)");
  poly(ctx, W, H, [0, 0.148, 0.105, 0.148, 0.105, 0.163, 0, 0.163], "rgb(46,47,56)");
  poly(ctx, W, H, [0, 0.25, 0.215, 0.25, 0.215, 0.71, 0, 0.71], "rgb(34,35,43)");
  poly(ctx, W, H, [0, 0.238, 0.222, 0.238, 0.222, 0.262, 0, 0.262], "rgb(52,52,60)");
  // side wing with the electrical box and pipe
  poly(ctx, W, H, [0.215, 0.535, 0.27, 0.535, 0.27, 0.71, 0.215, 0.71], "rgb(26,28,35)");
  poly(ctx, W, H, [0.215, 0.53, 0.272, 0.53, 0.272, 0.542, 0.215, 0.542], "rgb(46,46,54)");
  poly(ctx, W, H, [0.197, 0.572, 0.224, 0.572, 0.224, 0.645, 0.197, 0.645], "rgb(46,46,52)");
  ctx.strokeStyle = "rgb(18,20,26)";
  ctx.lineWidth = Math.max(2, W * 0.004);
  ctx.beginPath();
  ctx.moveTo(W * 0.231, H * 0.6);
  ctx.lineTo(W * 0.231, H * 0.675);
  ctx.lineTo(W * 0.262, H * 0.675);
  ctx.lineTo(W * 0.262, H * 0.71);
  ctx.stroke();

  // the door, its wired-glass window lit from the stairs inside
  poly(ctx, W, H, [0.072, 0.38, 0.138, 0.38, 0.138, 0.705, 0.072, 0.705], "rgb(22,23,29)");
  poly(ctx, W, H, [0.078, 0.39, 0.132, 0.39, 0.132, 0.705, 0.078, 0.705], "rgb(40,38,40)");
  const wx0 = 0.087 * W, wy0 = 0.44 * H, ww = 0.035 * W, wh = 0.115 * H;
  const wg = ctx.createLinearGradient(0, wy0, 0, wy0 + wh);
  wg.addColorStop(0, "rgb(255,196,110)");
  wg.addColorStop(1, "rgb(214,128,52)");
  ctx.fillStyle = wg;
  ctx.fillRect(wx0, wy0, ww, wh);
  ctx.save();
  ctx.beginPath();
  ctx.rect(wx0, wy0, ww, wh);
  ctx.clip();
  ctx.strokeStyle = "rgba(90,50,20,0.65)";
  ctx.lineWidth = 1;
  const step = ww / 5;
  for (let k = -8; k < 14; k++) {
    ctx.beginPath();
    ctx.moveTo(wx0 + k * step, wy0);
    ctx.lineTo(wx0 + k * step + wh, wy0 + wh);
    ctx.moveTo(wx0 + k * step, wy0);
    ctx.lineTo(wx0 + k * step - wh, wy0 + wh);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = "rgb(20,20,24)";
  ctx.lineWidth = 2;
  ctx.strokeRect(wx0, wy0, ww, wh);
  // handle and plate
  poly(ctx, W, H, [0.122, 0.575, 0.128, 0.575, 0.128, 0.6, 0.122, 0.6], "rgb(150,120,80)", "rgba(0,0,0,0.5)");

  // gooseneck lamp
  ctx.strokeStyle = "rgb(16,18,22)";
  ctx.lineWidth = Math.max(2, W * 0.0035);
  ctx.beginPath();
  ctx.moveTo(W * 0.138, H * 0.375);
  ctx.quadraticCurveTo(W * 0.14, H * 0.34, W * 0.165, H * 0.345);
  ctx.quadraticCurveTo(W * 0.182, H * 0.35, W * 0.182, H * 0.375);
  ctx.stroke();
  poly(ctx, W, H, [0.134, 0.36, 0.142, 0.36, 0.142, 0.39, 0.134, 0.39], "rgb(20,20,24)");
  poly(ctx, W, H, [0.176, 0.373, 0.188, 0.373, 0.205, 0.41, 0.159, 0.41], "rgb(28,28,32)");
  ctx.fillStyle = "rgb(255,214,140)";
  ctx.beginPath();
  ctx.ellipse(W * 0.182, H * 0.41, W * 0.021, H * 0.006, 0, 0, Math.PI * 2);
  ctx.fill();

  // the lamp's cone and the pool it throws, baked into the static layer
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const cg = ctx.createLinearGradient(0, H * 0.41, 0, H * 0.75);
  cg.addColorStop(0, "rgba(255,165,75,0.17)");
  cg.addColorStop(1, "rgba(255,165,75,0)");
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.moveTo(W * 0.161, H * 0.41);
  ctx.lineTo(W * 0.203, H * 0.41);
  ctx.lineTo(W * 0.27, H * 0.7);
  ctx.lineTo(W * 0.125, H * 0.7);
  ctx.closePath();
  ctx.fill();
  // light falling on the hut wall
  const lg = ctx.createRadialGradient(W * 0.18, H * 0.43, 0, W * 0.18, H * 0.43, W * 0.12);
  lg.addColorStop(0, "rgba(255,160,70,0.38)");
  lg.addColorStop(1, "rgba(255,160,70,0)");
  ctx.fillStyle = lg;
  ctx.fillRect(0, H * 0.25, W * 0.28, H * 0.46);
  const pg = ctx.createRadialGradient(W * 0.2, H * 0.73, 0, W * 0.2, H * 0.73, W * 0.13);
  pg.addColorStop(0, "rgba(255,150,60,0.35)");
  pg.addColorStop(1, "rgba(255,150,60,0)");
  ctx.fillStyle = pg;
  ctx.beginPath();
  ctx.ellipse(W * 0.2, H * 0.73, W * 0.13, H * 0.05, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // hut wall stains and edge light
  return cv;
}

function chimney(ctx: CanvasRenderingContext2D, x0: number, x1: number, top: number, bottom: number): void {
  const w = x1 - x0, ry = w * 0.18;
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, "rgb(52,46,44)");
  g.addColorStop(0.35, "rgb(36,34,36)");
  g.addColorStop(1, "rgb(16,17,22)");
  ctx.fillStyle = g;
  ctx.fillRect(x0, top, w, bottom - top);
  ctx.beginPath();
  ctx.ellipse((x0 + x1) / 2, bottom, w / 2, ry, 0, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = "rgb(60,56,56)";
  ctx.beginPath();
  ctx.ellipse((x0 + x1) / 2, top, w / 2, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgb(8,9,12)";
  ctx.beginPath();
  ctx.ellipse((x0 + x1) / 2, top, w * 0.4, ry * 0.75, 0, 0, Math.PI * 2);
  ctx.fill();
  // warm rim from the hut lamp side
  ctx.strokeStyle = "rgba(255,150,70,0.35)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x0 + 1, top + ry);
  ctx.lineTo(x0 + 1, bottom);
  ctx.stroke();
}

// ---------------------------------------------------------------------------------------
// Moving parts: reflections on the wet roof, ripples, smoke and rain.

function drawWetRoof(ctx: CanvasRenderingContext2D, W: number, H: number, t: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, H * ROOF_Y);
  ctx.lineTo(W * 0.47, H * ROOF_Y);
  ctx.lineTo(W * 0.6, H * 0.69);
  ctx.lineTo(W * 0.88, H * 0.78);
  ctx.lineTo(W * 0.77, H * 0.8);
  ctx.lineTo(W * 0.77, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.clip();
  ctx.globalCompositeOperation = "lighter";

  // the neon letters mirrored in the wet roof, blurred and smeared into vertical streaks
  ctx.filter = `blur(${Math.max(3, W * 0.0045)}px)`;
  const size = H * 0.165;
  // many faint copies, each pushed a little further down: light smeared along the wet surface
  for (let k = 0; k < 9; k++) {
    ctx.save();
    const wob = Math.sin(t * 2.2 + k * 1.7) * W * 0.003;
    ctx.translate(wob, H * (0.7 + k * 0.011));
    ctx.scale(1, -0.55 - k * 0.04);
    ctx.translate(0, -H * 0.5);
    ctx.globalAlpha = 0.09 - k * 0.006;
    neonWord(ctx, "LOOSE", W * 0.205, H * 0.08, size, PALETTE.neonRed, 1, 0.3);
    neonWord(ctx, "ENDS", W * 0.225, H * 0.275, size, PALETTE.neonRed, 1, 0.6);
    ctx.restore();
  }
  ctx.filter = "none";
  // broken horizontal bands where ripples cut the reflection
  ctx.globalCompositeOperation = "destination-out";
  for (let k = 0; k < 11; k++) {
    const y = H * (0.72 + k * 0.025 + hash01(k, 3) * 0.01) + Math.sin(t * 1.5 + k) * H * 0.002;
    ctx.fillStyle = `rgba(0,0,0,${0.2 + 0.25 * hash01(k, Math.floor(t * 2))})`;
    ctx.fillRect(W * (0.2 + hash01(k, 4) * 0.08), y, W * (0.18 + hash01(k, 5) * 0.15), H * 0.003);
  }
  ctx.globalCompositeOperation = "lighter";
  // amber streaks under the door window, the lamp and lit windows beyond the parapet
  ctx.filter = `blur(${Math.max(2, W * 0.003)}px)`;
  for (const [x, s0] of [[0.105, 1], [0.19, 0.9], [0.63, 0.45], [0.79, 0.3]] as const) {
    for (let k = 0; k < 7; k++) {
      const y = H * (0.712 + k * 0.03);
      const wob = Math.sin(t * 2.4 + k + x * 10) * W * 0.003;
      ctx.fillStyle = `rgba(255,160,70,${(0.2 - k * 0.026) * s0})`;
      ctx.fillRect(W * x - W * 0.007 + wob, y, W * 0.014, H * 0.024);
    }
  }
  ctx.filter = "none";
  ctx.globalCompositeOperation = "source-over";

  // ripples where the rain lands
  ctx.lineWidth = 1;
  const n = 46;
  for (let i = 0; i < n; i++) {
    const period = 0.9 + hash01(i, 1) * 0.7;
    const phase = (t / period + hash01(i, 2)) % 1;
    const cyc = Math.floor(t / period + hash01(i, 2));
    const x = W * (0.25 + hash01(i, cyc, 3) * 0.52);
    const y = H * (0.73 + hash01(i, cyc, 4) * 0.26);
    const r = Math.max(0.1, W * 0.018 * phase * (0.6 + (y / H - 0.7)));
    ctx.strokeStyle = `rgba(190,170,150,${0.32 * (1 - phase)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();
    if (phase < 0.6) {
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.5, r * 0.15, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSmoke(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, wind: number): void {
  const sources = [[0.965, 0.42, 1.2], [0.64, 0.45, 0.8], [0.925, 0.49, 0.7]] as const;
  ctx.save();
  for (const [sx, sy, size] of sources) {
    for (let k = 0; k < 14; k++) {
      const age = ((t * 0.18 + k / 14) % 1);
      const x = W * sx - W * 0.03 * age * size + Math.sin(t * 0.7 + k) * W * 0.004 + wind * age * W * 0.002;
      const y = H * sy - H * 0.13 * age * size;
      const r = W * (0.008 + age * 0.03) * size;
      const sg = ctx.createRadialGradient(x, y, 0, x, y, r);
      sg.addColorStop(0, `rgba(160,166,178,${0.14 * (1 - age)})`);
      sg.addColorStop(1, "rgba(160,166,178,0)");
      ctx.fillStyle = sg;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  ctx.restore();
}

function drawRain(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, w: { rain: number; wind: number }): void {
  // Always rain on the title card; the simulation's rain makes it heavier.
  const intensity = Math.max(0.55, w.rain / 100);
  const slant = 0.12 + Math.min(10, w.wind) * 0.012;
  ctx.save();
  ctx.lineCap = "butt";
  for (const [count, len, alpha, speed, lw] of [[700, 0.04, 0.16, 1.5, 0.9], [380, 0.075, 0.24, 2.3, 1.1]] as const) {
    ctx.strokeStyle = `rgba(170,186,210,${alpha})`;
    ctx.lineWidth = lw;
    ctx.beginPath();
    const n = Math.round(count * intensity);
    for (let i = 0; i < n; i++) {
      const u = hash01(i, count, 1), v = hash01(i, count, 2);
      const y = ((v + t * speed * (0.8 + u * 0.4)) % 1.1 - 0.05) * H;
      const x = ((u + (y / H) * slant) % 1) * W;
      const l = len * H * (0.7 + hash01(i, 3) * 0.6);
      ctx.moveTo(x, y);
      ctx.lineTo(x - l * slant, y - l);
    }
    ctx.stroke();
  }
  ctx.restore();
}
