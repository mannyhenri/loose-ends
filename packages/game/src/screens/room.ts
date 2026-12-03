import { filmTreatment, FONT, PALETTE, rgb } from "@loose-ends/render";
import { paintRoom, type PaintResult } from "../interior/paint";
import { describeRoom, sceneFor } from "../interior/scene";
import type { PointerInfo, Screen, Shell } from "../shell";
import { captionBar, clockBadge, keyHints, placeBadge } from "./hud";

/**
 * Inside one room, side-on (apartment.png, bar.png, office.png): the room laid out from the
 * simulation, its lamps on or off as the simulation says, the view outside its windows at
 * this hour, and exactly the people the simulation has in it, posed by what they are doing.
 */
export function roomScreen(shell: Shell): Screen {
  let live = shell.live;
  let roomId = pickRoom();
  let hover: number | null = null;
  let selected: number | null = null;
  let mouse = { x: -1, y: -1 };
  let paint: PaintResult = { hits: [] };
  let time = 0;
  let focusX = 0, focusRoom = -1;
  let W = 1, H = 1;

  function pickRoom(): number {
    const city = shell.live.world.city;
    const want = Number(shell.params.get("room"));
    if (shell.params.has("room") && city.rooms[want]) return want;
    // otherwise the busiest lit room right now
    let best = 0, bn = -1;
    for (const r of city.rooms) {
      const n = shell.live.world.life.peopleIn(r.id).size;
      if (n > bn) (bn = n, (best = r.id));
    }
    return best;
  }

  /** The rooms of this building in order: floor by floor, as the cut-away shows them. */
  function siblings(): number[] {
    const city = live.world.city;
    const b = city.buildings[city.rooms[roomId]!.building]!;
    return [...b.rooms].sort((a, c) => city.rooms[a]!.floor - city.rooms[c]!.floor || a - c);
  }

  return {
    frame(ctx, w, h, dt) {
      if (shell.live !== live) (live = shell.live, (roomId = pickRoom()));
      W = w;
      H = h;
      time += dt;
      live.speed = 1 / 60; // five times real time, as the street opens
      const u = Math.max(0.7, Math.min(W / 1400, H / 790));
      ctx.fillStyle = "rgb(8,9,12)";
      ctx.fillRect(0, 0, W, H);
      const sc = sceneFor(live, roomId, 2, time, hover ?? selected);
      // the camera drifts toward the people in the room
      const want = sc.people.length ? sc.people.reduce((a, p) => a + p.pose.x, 0) / sc.people.length : sc.layout.width / 2;
      if (focusRoom !== roomId) (focusRoom = roomId), (focusX = want);
      focusX += (want - focusX) * Math.min(1, dt * 1.5);
      sc.focusX = focusX;
      paint = paintRoom(ctx, 0, 0, W, H - 70 * u, sc);
      filmTreatment(ctx, W, H, Math.floor(time * 24), 0.9);

      const city = live.world.city;
      const r = city.rooms[roomId]!;
      const b = city.buildings[r.building]!;
      const unit = city.units[r.unit]!;
      const title = `${unit.kind === "dwelling" ? (unit.label === "flat" || unit.label === "house" ? unit.label : `flat ${unit.label}`) : unit.label} · ${r.type}`.toUpperCase();
      placeBadge(ctx, title, `${b.address} · floor ${r.floor} · ${sc.lit ? "light on" : "light off"}`, u);
      clockBadge(ctx, live, W, u);
      const y = captionBar(ctx, describeRoom(live, roomId), W, H, u);
      keyHints(ctx, "← → rooms of this building · ↑ ↓ floors · B building · S street · M map · click a person", W, y - 12 * u, u);

      // the selected person's card: what the simulation knows about them
      if (selected !== null && sc.people.some((p) => p.person.id === selected)) {
        const p = live.world.pop.people[selected]!;
        const act = live.world.life.activityOf(selected);
        const lines = [
          `${p.age}, ${p.appearance.heightCm} cm, ${p.appearance.build}, ${p.appearance.hair} hair`,
          `${p.appearance.coatColor} ${p.appearance.coat}${p.appearance.hat ? `, ${p.appearance.hat}` : ""}`,
          p.job ? `${p.job.title} at ${live.world.pop.businesses[p.job.business]?.name ?? "work"}` : p.livelihood,
          `Lives at ${city.buildings[p.homeBuilding]?.address ?? "—"}`,
          `Now: ${act}`,
        ];
        const cw = 330 * u, ch = (52 + lines.length * 20) * u, cx = W - cw - 24 * u, cy = 90 * u;
        ctx.save();
        ctx.fillStyle = "rgba(10,20,26,0.9)";
        ctx.strokeStyle = rgb(PALETTE.cyan);
        ctx.lineWidth = 1.2;
        ctx.fillRect(cx, cy, cw, ch);
        ctx.strokeRect(cx, cy, cw, ch);
        ctx.font = `${Math.round(17 * u)}px ${FONT.label}`;
        ctx.fillStyle = rgb(PALETTE.cyan);
        ctx.textBaseline = "middle";
        ctx.fillText(`${p.first} ${p.last}`.toUpperCase(), cx + 16 * u, cy + 22 * u);
        ctx.font = `${Math.round(14 * u)}px ${FONT.serif}`;
        ctx.fillStyle = rgb(PALETTE.cream, 0.9);
        lines.forEach((l, i) => ctx.fillText(l, cx + 16 * u, cy + (48 + i * 20) * u));
        ctx.restore();
      }
    },

    pointer(p: PointerInfo) {
      if (p.type === "move") {
        mouse = { x: p.x, y: p.y };
        const h = paint.hits.find((h) => p.x >= h.x0 && p.x <= h.x1 && p.y >= h.y0 && p.y <= h.y1);
        hover = h ? h.person : null;
      }
      if (p.type === "click") {
        const h = [...paint.hits].reverse().find((h) => p.x >= h.x0 && p.x <= h.x1 && p.y >= h.y0 && p.y <= h.y1);
        selected = h ? h.person : null;
      }
      void mouse;
    },

    key(e) {
      const city = live.world.city;
      const sib = siblings();
      const i = sib.indexOf(roomId);
      const floor = city.rooms[roomId]!.floor;
      switch (e.key) {
        case "ArrowRight": roomId = sib[(i + 1) % sib.length]!; selected = null; break;
        case "ArrowLeft": roomId = sib[(i - 1 + sib.length) % sib.length]!; selected = null; break;
        case "ArrowUp": case "ArrowDown": {
          const want = floor + (e.key === "ArrowUp" ? 1 : -1);
          const r = sib.find((x) => city.rooms[x]!.floor === want);
          if (r !== undefined) (roomId = r), (selected = null);
          break;
        }
        case "b": case "Escape": shell.go("building", { b: city.rooms[roomId]!.building, room: roomId }); return;
        case "s": shell.go("street", { building: city.rooms[roomId]!.building }); return;
        case "m": shell.go("map"); return;
        default: return;
      }
      history.replaceState(null, "", `${location.search}#room?room=${roomId}`);
    },
  };
}
