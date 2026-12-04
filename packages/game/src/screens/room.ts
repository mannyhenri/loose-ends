import { lightsOn, TICK_MINUTES, type RoomType } from "@loose-ends/sim";
import { finish, FONT, PALETTE, rgb } from "@loose-ends/render";
import { paintRoom, type PaintResult } from "../interior/paint";
import { layoutFor, sceneFor } from "../interior/scene";
import { DETECTIVE, drawWalker } from "../interior/walker";
import { exitsOf, roomName, walk, type Walker } from "../explore";
import type { PointerInfo, Screen, Shell } from "../shell";
import { choicePanel, cornerHint, hhmm, panelHeight, type ChoiceHit } from "./hud";

/**
 * Inside one room, side-on (apartment.png, bar.png, office.png), with the detective in it.
 * Walk with the arrow keys; the panel offers the room's real doors (through, up or down
 * the stairs, out to the street), waiting, and the map. Taking a door walks you to it and
 * through into the next room. The people are exactly those the simulation has here.
 */

const WALK_D = 1.95;

/** A first line for a room, by its type: what you'd notice coming in. */
const FIRST: Partial<Record<RoomType, [string, string]>> = {
  frontdesk: ["A counter, and somebody meant to be behind it.", "A counter, and somebody behind it."],
  reception: ["A desk for visitors, and no one to greet them.", "Someone looks up from the desk."],
  landing: ["The top of the stairs. A board creaks.", "The landing. Someone is on it."],
  stairs: ["Stairs, and the smell of floor polish.", "Stairs. Footsteps above."],
  hall: ["A hallway with coats on hooks.", "A hallway. Voices nearby."],
  lobby: ["The lobby. Brass mailboxes and a cold floor.", "The lobby, and people passing through."],
  office: ["An office after hours. Paper everywhere.", "An office. Typewriters and telephones."],
  newsroom: ["Desks pushed together, all of them waiting for news.", "The newsroom, and the clatter of keys."],
  pressroom: ["The presses, standing still for now.", "The presses, and the people who mind them."],
  barroom: ["The bar. Glasses upside down on the shelf.", "The bar, and the people leaning on it."],
  living: ["A living room, the cushions still dented.", "A living room with somebody in it."],
  kitchen: ["A kitchen. The kettle is cold.", "A kitchen, and someone at the table."],
  bedroom: ["A bedroom. The bed is made.", "A bedroom. Someone is here."],
  bathroom: ["A bathroom. A tap drips.", "A bathroom, and it's occupied."],
  shopfloor: ["The shop, shelves stocked and nobody buying.", "The shop, and customers."],
  diningroom: ["Tables laid, chairs tucked in.", "Tables, and people at them."],
  cellar: ["A cellar. Damp and dark.", "A cellar, and somebody down here."],
  storeroom: ["A storeroom stacked to the ceiling.", "A storeroom. Someone is sorting it."],
  squadroom: ["The squad room, phones quiet for once.", "The squad room, busy."],
  interview: ["A table, two chairs and a bare bulb.", "An interview is going on."],
  vault: ["The vault door, shut.", "The vault, and the people allowed in it."],
};

export function roomScreen(shell: Shell): Screen {
  let live = shell.live;
  let roomId = pickRoom();
  let me: Walker = { x: 0, facing: 1, phase: 0, moving: false };
  let held = { left: false, right: false, shift: false };
  let target: number | null = null;
  let leaving: { to: number; door: number } | null = null;
  let hover: number | null = null;
  let selected: number | null = null;
  let choice = 0, hoverChoice = -1;
  let hits: ChoiceHit[] = [];
  let paint: PaintResult = { hits: [] };
  let time = 0;
  let focusX = 0;
  let W = 1, H = 1, u = 1;
  enter(roomId, Number(shell.params.get("door") ?? -1), shell.params.get("from") === "street");

  function pickRoom(): number {
    const city = shell.live.world.city;
    const want = Number(shell.params.get("room"));
    if (shell.params.has("room") && city.rooms[want]) return want;
    // otherwise the busiest room right now
    let best = 0, bn = -1;
    for (const r of city.rooms) {
      const n = shell.live.world.life.peopleIn(r.id).size;
      if (n > bn) (bn = n, (best = r.id));
    }
    return best;
  }

  /** Arrive in a room: at the doorway you came through, else the street door, else the middle. */
  function enter(id: number, viaDoor: number, fromStreet: boolean): void {
    roomId = id;
    const city = live.world.city;
    const L = layoutFor(live, id);
    let o = L.openings.find((q) => q.kind === "door" && q.door === viaDoor);
    if (!o && fromStreet) o = L.openings.find((q) => q.kind === "door" && q.door !== undefined && city.doors[q.door]!.exterior);
    const x = o ? o.x : L.width / 2;
    me = { x, facing: x < L.width / 2 ? 1 : -1, phase: 0, moving: false };
    focusX = x;
    target = null;
    leaving = null;
    selected = null;
    choice = 0;
  }

  function choices(): { label: string; run: () => void }[] {
    const city = live.world.city;
    const out = exitsOf(city, roomId).map((x) => ({ label: x.label, run: () => takeExit(x.door, x.to) }));
    out.push({ label: "Wait five minutes", run: () => live.advanceTo(live.time + 5 / TICK_MINUTES) });
    out.push({ label: "Back to the map", run: () => shell.go("map", { b: city.rooms[roomId]!.building }) });
    return out;
  }

  function takeExit(door: number, to: number): void {
    const L = layoutFor(live, roomId);
    const o = L.openings.find((q) => q.kind === "door" && q.door === door);
    leaving = { to, door };
    target = o ? o.x : me.x;
  }

  function arrive(): void {
    const city = live.world.city;
    const l = leaving!;
    if (l.to < 0) return shell.go("front", { b: city.rooms[roomId]!.building });
    shell.go("room", { room: l.to, door: l.door });
  }

  function who(): string {
    const world = live.world;
    const there = [...world.life.peopleIn(roomId)].sort((a, c) => a - c);
    if (!there.length) return "Nobody is here.";
    const names = there.slice(0, 2).map((p) => `${world.pop.people[p]!.first} ${world.pop.people[p]!.last}`);
    return there.length === 1 ? `${names[0]} is here.` : there.length === 2 ? `${names[0]} and ${names[1]} are here.` : `${names.join(", ")} and ${there.length - 2} more are here.`;
  }

  return {
    frame(ctx, w, h, dt) {
      if (shell.live !== live) (live = shell.live), enter(pickRoom(), -1, false);
      W = w;
      H = h;
      u = Math.max(0.7, Math.min(W / 1400, H / 790));
      time += dt;
      live.speed = 1 / 60;
      const city = live.world.city;
      const L = layoutFor(live, roomId);
      // walking
      let dir = (held.right ? 1 : 0) - (held.left ? 1 : 0);
      if (dir === 0 && target !== null) dir = Math.abs(target - me.x) < 0.06 ? 0 : Math.sign(target - me.x);
      me = walk(me, dir, held.shift || !!leaving, dt, 0.35, L.width - 0.35);
      if (target !== null && Math.abs(target - me.x) < 0.06) {
        target = null;
        if (leaving) return arrive();
      }
      focusX += (me.x - focusX) * Math.min(1, dt * 2);

      ctx.fillStyle = "rgb(8,9,12)";
      ctx.fillRect(0, 0, W, H);
      const sc = sceneFor(live, roomId, 2, time, hover ?? selected);
      sc.focusX = focusX;
      sc.actor = {
        x: me.x, D: WALK_D,
        draw: (sx, sy, s, light) => drawWalker(ctx, sx, sy, s, DETECTIVE, me.facing, me.phase, me.moving, light),
      };
      const ch = choices();
      const ph = panelHeight(ch.length, 2, u);
      const viewH = H - ph - 34 * u;
      paint = paintRoom(ctx, 0, 0, W, viewH, sc);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, viewH); ctx.clip(); finish(ctx, W, viewH, { bloom: 0.85, paint: 0.35, grade: 0.35, shadow: [44, 40, 52], vignette: 0.75, grain: 0.07, frame: Math.floor(time * 24) }); ctx.restore();
      ctx.fillStyle = "rgb(10,12,16)";
      ctx.fillRect(0, viewH, W, H - viewH);

      const r = city.rooms[roomId]!;
      const b = city.buildings[r.building]!;
      const unit = city.units[r.unit]!;
      const lit = lightsOn(live.world, roomId, live.sky());
      const occupied = live.world.life.peopleIn(roomId).size > 0;
      const first = FIRST[r.type]?.[occupied ? 1 : 0] ?? `${roomName(r.type)}${lit ? "" : ", in the dark"}.`;
      const place = unit.kind === "dwelling" ? `${unit.label === "flat" || unit.label === "house" ? unit.label : `Flat ${unit.label}`}, ${b.address}` : unit.label;
      const pw = Math.min(W - 48 * u, 1120 * u);
      hits = choicePanel(ctx, {
        x: (W - pw) / 2, y: H - ph - 16 * u, w: pw,
        title: first,
        sub: `${roomName(r.type)}, ${place}. ${hhmm(live.time)}. ${who()}`,
        choices: ch.map((c) => c.label), selected: Math.min(choice, ch.length - 1), hover: hoverChoice, u, columns: 2,
        thumb: (x, y, tw, th) => {
          const small = sceneFor(live, roomId, 0, time, null);
          ctx.fillStyle = "rgb(12,12,14)";
          ctx.fillRect(x, y, tw, th);
          paintRoom(ctx, x, y, tw, th, small);
        },
      });
      cornerHint(ctx, "Left and right to walk, Shift to hurry. Up, down and Enter to choose. Click a person.", W, u);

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
        const cw = 330 * u, chh = (52 + lines.length * 20) * u, cx = W - cw - 24 * u, cy = 60 * u;
        ctx.save();
        ctx.fillStyle = "rgba(10,20,26,0.9)";
        ctx.strokeStyle = rgb(PALETTE.cyan);
        ctx.lineWidth = 1.2;
        ctx.fillRect(cx, cy, cw, chh);
        ctx.strokeRect(cx, cy, cw, chh);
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
      const inBox = (b: { x0: number; y0: number; x1: number; y1: number }) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;
      if (p.type === "move") {
        hoverChoice = hits.find(inBox)?.i ?? -1;
        const h = paint.hits.find(inBox);
        hover = h ? h.person : null;
      }
      if (p.type === "click") {
        const c = hits.find(inBox);
        if (c) return (choice = c.i), choices()[c.i]!.run();
        const h = [...paint.hits].reverse().find(inBox);
        selected = h ? h.person : null;
        if (!h && paint.toX && !leaving) target = paint.toX(p.x);
      }
    },

    key(e) {
      const city = live.world.city;
      const n = choices().length;
      switch (e.key) {
        case "Shift": held.shift = true; break;
        case "ArrowRight": held.right = true; target = null; break;
        case "ArrowLeft": held.left = true; target = null; break;
        case "ArrowUp": choice = (choice + n - 1) % n; break;
        case "ArrowDown": choice = (choice + 1) % n; break;
        case "Enter": if (!leaving) choices()[Math.min(choice, n - 1)]!.run(); break;
        case "b": shell.go("building", { b: city.rooms[roomId]!.building, room: roomId }); break;
        case "s": case "Escape": shell.go("front", { b: city.rooms[roomId]!.building }); break;
        case "m": shell.go("map"); break;
      }
    },
    keyUp(e) {
      if (e.key === "Shift") held.shift = false;
      else if (e.key === "ArrowLeft") held.left = false;
      else if (e.key === "ArrowRight") held.right = false;
    },
  };
}
