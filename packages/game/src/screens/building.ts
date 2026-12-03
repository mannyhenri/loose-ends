import { lightsOn } from "@loose-ends/sim";
import { filmTreatment, FONT, hash01, mix, PALETTE, rgb, scale, type RGB } from "@loose-ends/render";
import { paintRoom } from "../interior/paint";
import { layoutFor, outside, sceneFor } from "../interior/scene";
import type { PointerInfo, Screen, Shell } from "../shell";
import { captionBar, clockBadge, keyHints, placeBadge } from "./hud";

/**
 * A building cut open like a doll's house: every floor and every room the simulation
 * gives it, each drawn with the same painter as the room view, lit or dark as the
 * simulation says, with the people who are in it now. Neighbours stand in silhouette on
 * either side, their windows lit floor by floor from the simulation.
 */
export function buildingScreen(shell: Shell): Screen {
  let live = shell.live;
  let bId = pick();
  let cells: { room: number; x: number; y: number; w: number; h: number }[] = [];
  let hoverRoom: number | null = null;
  let time = 0;
  let W = 1, H = 1;

  function pick(): number {
    const city = shell.live.world.city;
    const want = Number(shell.params.get("b"));
    if (shell.params.has("b") && city.buildings[want]) return want;
    if (shell.params.has("room")) return city.rooms[Number(shell.params.get("room"))]?.building ?? 0;
    // the tallest apartment block, for a first look
    let best = 0;
    for (const b of city.buildings) if (b.kind === "apartment" && b.floors > city.buildings[best]!.floors) best = b.id;
    return best;
  }

  function neighbours(): { left: number[]; right: number[] } {
    const city = live.world.city;
    const b = city.buildings[bId]!;
    const same = city.buildings.filter((o) => o.frontEdge === b.frontEdge || (o.street === b.street && Math.abs((o.y0 + o.y1) / 2 - (b.y0 + b.y1) / 2) < 40 && Math.abs((o.x0 + o.x1) / 2 - (b.x0 + b.x1) / 2) < 200));
    const along = (o: typeof b) => {
      const e = city.edges[b.frontEdge]!;
      const horiz = Math.abs(city.nodes[e.a]!.y - city.nodes[e.b]!.y) < 1e-6;
      return horiz ? (o.x0 + o.x1) / 2 : (o.y0 + o.y1) / 2;
    };
    const me = along(b);
    const sorted = same.filter((o) => o.id !== b.id).sort((p, q) => along(p) - along(q));
    return { left: sorted.filter((o) => along(o) < me).slice(-2).map((o) => o.id), right: sorted.filter((o) => along(o) > me).slice(0, 2).map((o) => o.id) };
  }

  return {
    frame(ctx, w, h, dt) {
      if (shell.live !== live) (live = shell.live, (bId = pick()));
      W = w;
      H = h;
      time += dt;
      live.speed = 1 / 60; // five times real time, as the street opens
      const u = Math.max(0.7, Math.min(W / 1400, H / 790));
      const city = live.world.city;
      const b = city.buildings[bId]!;
      const out = outside(live);
      // sky
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, rgb(out.skyTop));
      g.addColorStop(1, rgb(out.skyLow));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      const rooms = b.rooms.map((r) => city.rooms[r]!);
      const below = rooms.some((r) => r.type === "cellar" || r.type === "vault");
      const rows = b.floors + (below ? 1 : 0);
      const top = 100 * u, ground = H - 150 * u - (below ? 0 : 0);
      const fh = Math.min(170 * u, (ground - top - 40 * u) / rows);
      const groundY = top + 40 * u + fh * b.floors;
      const bw = Math.min(W * 0.62, fh * 5.2 * Math.max(1, Math.min(2.2, (b.x1 - b.x0 + b.y1 - b.y0) / 60)));
      const bx = (W - bw) / 2;

      // neighbours in silhouette, their windows lit from the simulation
      const nb = neighbours();
      const drawNeighbour = (id: number, x: number, wpx: number) => {
        const o = city.buildings[id]!;
        const hpx = fh * o.floors * 0.95;
        const col = mix(out.skyTop, [10, 12, 20], 0.75);
        ctx.fillStyle = rgb(col);
        ctx.fillRect(x, groundY - hpx, wpx, hpx);
        const sky = live.sky();
        for (let f = 0; f < o.floors; f++) {
          const litF = o.rooms.some((r) => city.rooms[r]!.floor === f && lightsOn(live.world, r, sky));
          const n = Math.max(2, Math.round(wpx / (fh * 0.7)));
          for (let k = 0; k < n; k++) {
            const lit = litF && hash01(id, f, k) < 0.6;
            ctx.fillStyle = lit ? rgb(PALETTE.amber, 0.85) : rgb(scale(col, 1.4));
            ctx.fillRect(x + (wpx * (k + 0.3)) / n, groundY - fh * (f + 0.75) * 0.95, (wpx / n) * 0.4, fh * 0.4);
          }
        }
      };
      let lx = bx - 14 * u;
      for (const id of [...nb.left].reverse()) {
        const wpx = fh * 3.4;
        lx -= wpx + 6 * u;
        drawNeighbour(id, lx, wpx);
      }
      let rx = bx + bw + 14 * u;
      for (const id of nb.right) {
        const wpx = fh * 3.4;
        drawNeighbour(id, rx, wpx);
        rx += wpx + 6 * u;
      }

      // street and pavement
      ctx.fillStyle = rgb(mix([40, 42, 48], out.skyLow, 0.1));
      ctx.fillRect(0, groundY, W, H - groundY);
      ctx.fillStyle = rgb([62, 64, 70]);
      ctx.fillRect(0, groundY, W, 10 * u);
      if (below) {
        ctx.fillStyle = "rgb(22,20,20)";
        ctx.fillRect(bx - 8 * u, groundY, bw + 16 * u, fh + 10 * u);
      }

      // the building's shell: outer walls, floor slabs, roof
      const wallC: RGB = [52, 54, 62];
      ctx.fillStyle = rgb(wallC);
      ctx.fillRect(bx - 10 * u, groundY - fh * b.floors - 14 * u, bw + 20 * u, fh * b.floors + 14 * u);
      // roof furniture: chimneys and a water tank on taller blocks
      ctx.fillStyle = rgb(scale(wallC, 0.8));
      const roofY = groundY - fh * b.floors - 14 * u;
      for (let k = 0; k < 2; k++) ctx.fillRect(bx + bw * (0.15 + 0.6 * hash01(bId, k, 4)), roofY - 26 * u, 18 * u, 26 * u);
      if (b.floors >= 4) {
        const tx = bx + bw * 0.72;
        ctx.fillRect(tx, roofY - 70 * u, 50 * u, 40 * u);
        ctx.beginPath();
        ctx.moveTo(tx - 4 * u, roofY - 70 * u);
        ctx.lineTo(tx + 25 * u, roofY - 88 * u);
        ctx.lineTo(tx + 54 * u, roofY - 70 * u);
        ctx.fill();
        ctx.fillRect(tx + 6 * u, roofY - 30 * u, 4 * u, 30 * u);
        ctx.fillRect(tx + 40 * u, roofY - 30 * u, 4 * u, 30 * u);
      }

      // rooms, floor by floor
      cells = [];
      for (let f = below ? -1 : 0; f < b.floors; f++) {
        const onFloor = rooms.filter((r) => (f === -1 ? r.type === "cellar" || r.type === "vault" : r.floor === f && r.type !== "cellar" && r.type !== "vault"));
        if (!onFloor.length) continue;
        const widths = onFloor.map((r) => layoutFor(live, r.id).width);
        const total = widths.reduce((a, x) => a + x, 0);
        const y = f === -1 ? groundY + 6 * u : groundY - fh * (f + 1);
        let x = bx;
        onFloor.forEach((r, i) => {
          const cw = (bw * widths[i]!) / total;
          const detail = cw > 240 * u && fh > 140 * u ? 1 : 0;
          paintRoom(ctx, x, y + 6 * u, cw, fh - 6 * u, sceneFor(live, r.id, detail as 0 | 1, time, null));
          cells.push({ room: r.id, x, y: y + 6 * u, w: cw, h: fh - 6 * u });
          // party walls
          ctx.fillStyle = rgb(wallC);
          ctx.fillRect(x + cw - 3 * u, y, 6 * u, fh);
          x += cw;
        });
        ctx.fillStyle = rgb(scale(wallC, 1.15));
        ctx.fillRect(bx - 10 * u, y, bw + 20 * u, 6 * u);
      }
      ctx.strokeStyle = "rgba(6,6,8,0.9)";
      ctx.lineWidth = 3 * u;
      ctx.strokeRect(bx - 10 * u, roofY, bw + 20 * u, groundY - roofY);

      // a street lamp by the door
      const lampX = bx - 40 * u;
      ctx.fillStyle = "rgb(24,24,28)";
      ctx.fillRect(lampX, groundY - fh * 1.6, 5 * u, fh * 1.6);
      if (out.lamps) {
        const lg = ctx.createRadialGradient(lampX, groundY - fh * 1.6, 0, lampX, groundY - fh * 1.6, fh * 1.4);
        lg.addColorStop(0, rgb(PALETTE.lampGlow, 0.45));
        lg.addColorStop(1, rgb(PALETTE.lampGlow, 0));
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = lg;
        ctx.fillRect(lampX - fh * 1.4, groundY - fh * 3, fh * 2.8, fh * 2.8);
        ctx.restore();
      }

      // rain over everything outside
      if (out.rain > 0) {
        ctx.strokeStyle = rgb([170, 186, 210], 0.28);
        ctx.lineWidth = 1;
        ctx.beginPath();
        const n = Math.round(150 + out.rain * 4);
        for (let i = 0; i < n; i++) {
          const t = (hash01(i, 1) + time * (0.8 + 0.5 * hash01(i, 2))) % 1;
          const x = hash01(i, 3) * W, y = t * (H + 40) - 20;
          ctx.moveTo(x, y);
          ctx.lineTo(x - 4 * u, y + 22 * u);
        }
        ctx.stroke();
      }

      // the hovered room: a cyan frame and its label
      const hc = cells.find((c) => c.room === hoverRoom);
      if (hc) {
        ctx.save();
        ctx.strokeStyle = rgb(PALETTE.cyan);
        ctx.shadowColor = rgb(PALETTE.cyan);
        ctx.shadowBlur = 12;
        ctx.lineWidth = 2;
        ctx.strokeRect(hc.x + 2, hc.y + 2, hc.w - 4, hc.h - 4);
        ctx.restore();
        const r = city.rooms[hc.room]!;
        const unit = city.units[r.unit]!;
        const n = live.world.life.peopleIn(r.id).size;
        const label = `${unit.label} · ${r.type}${n ? ` · ${n} inside` : ""}`;
        ctx.font = `${Math.round(14 * u)}px ${FONT.serif}`;
        const tw = ctx.measureText(label).width + 20 * u;
        ctx.fillStyle = "rgba(10,20,26,0.9)";
        ctx.fillRect(hc.x + hc.w / 2 - tw / 2, hc.y - 30 * u, tw, 26 * u);
        ctx.strokeStyle = rgb(PALETTE.cyan);
        ctx.strokeRect(hc.x + hc.w / 2 - tw / 2, hc.y - 30 * u, tw, 26 * u);
        ctx.fillStyle = rgb(PALETTE.cream);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, hc.x + hc.w / 2, hc.y - 17 * u);
        ctx.textAlign = "left";
      }

      filmTreatment(ctx, W, H, Math.floor(time * 24), 0.8);
      const name = b.name ?? `${b.kind} at ${b.address}`;
      placeBadge(ctx, name.toUpperCase(), `${b.address} · ${b.floors} floor${b.floors > 1 ? "s" : ""} · ${b.rooms.length} rooms`, u);
      clockBadge(ctx, live, W, u);
      const inside = rooms.reduce((a, r) => a + live.world.life.peopleIn(r.id).size, 0);
      const lit = rooms.filter((r) => lightsOn(live.world, r.id, live.sky())).length;
      const y = captionBar(ctx, `${inside} ${inside === 1 ? "person" : "people"} inside · ${lit} of ${rooms.length} rooms lit · click a room to go in`, W, H, u);
      keyHints(ctx, "click a room · ← → next building on the street · S street · M map", W, y - 12 * u, u);
    },

    pointer(p: PointerInfo) {
      const c = cells.find((c) => p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h);
      if (p.type === "move") hoverRoom = c ? c.room : null;
      if (p.type === "click" && c) shell.go("room", { room: c.room });
    },

    key(e) {
      const nb = neighbours();
      if (e.key === "ArrowRight" && nb.right.length) bId = nb.right[0]!;
      else if (e.key === "ArrowLeft" && nb.left.length) bId = nb.left[nb.left.length - 1]!;
      else if (e.key === "s" || e.key === "Escape") return shell.go("street", { building: bId });
      else if (e.key === "m") return shell.go("map");
      else return;
      history.replaceState(null, "", `${location.search}#building?b=${bId}`);
    },
  };
}
