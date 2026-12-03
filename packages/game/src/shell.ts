import { LiveCity } from "./live";

/**
 * The game window: one full-page canvas, a running city, and screens that take turns
 * drawing it. Screens are chosen by the URL hash (#title, #map, #street) so any one can
 * be opened, reloaded and screenshotted directly.
 */

export interface PointerInfo { x: number; y: number; type: "move" | "down" | "up" | "click" | "wheel"; dy?: number; buttons: number }

export interface Screen {
  frame(ctx: CanvasRenderingContext2D, w: number, h: number, dt: number, frame: number): void;
  pointer?(p: PointerInfo): void;
  key?(e: KeyboardEvent): void;
  keyUp?(e: KeyboardEvent): void;
  dispose?(): void;
}

export interface Shell {
  live: LiveCity;
  go(name: string, params?: Record<string, string | number>): void;
  params: URLSearchParams;
  setSeed(seed: number): void;
}

export type ScreenFactory = (shell: Shell) => Screen;

export function startShell(canvas: HTMLCanvasElement, screens: Record<string, ScreenFactory>, fallback: string): Shell {
  const ctx = canvas.getContext("2d")!;
  const query = new URLSearchParams(location.search);
  let live = new LiveCity(Number(query.get("seed")) || 1, query.has("t") ? Number(query.get("t")) : undefined);
  let current: Screen | null = null;
  let currentName = "";
  let fade = 0; // each screen fades in from black

  const shell: Shell = {
    get live() {
      return live;
    },
    params: new URLSearchParams(),
    go(name, params = {}) {
      const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
      const hash = `#${name}${qs.toString() ? "?" + qs : ""}`;
      if (location.hash !== hash) location.hash = hash;
      else open();
    },
    setSeed(seed: number) {
      live = new LiveCity(seed);
      const u = new URL(location.href);
      u.searchParams.set("seed", String(seed));
      u.searchParams.delete("t");
      history.replaceState(null, "", u);
    },
  };

  function open(): void {
    const raw = location.hash.slice(1) || fallback;
    const [name, qs] = raw.split("?");
    shell.params = new URLSearchParams(qs ?? "");
    const factory = screens[name!] ?? screens[fallback]!;
    current?.dispose?.();
    currentName = screens[name!] ? name! : fallback;
    current = factory(shell);
    fade = 1;
    document.title = `Loose Ends — ${currentName}`;
  }
  window.addEventListener("hashchange", open);
  open();

  const dpr = () => window.devicePixelRatio || 1;
  function resize(): void {
    canvas.width = Math.round(canvas.clientWidth * dpr());
    canvas.height = Math.round(canvas.clientHeight * dpr());
  }
  window.addEventListener("resize", resize);
  resize();

  const send = (type: PointerInfo["type"], e: MouseEvent, dy?: number) =>
    current?.pointer?.({ x: e.offsetX * dpr(), y: e.offsetY * dpr(), type, dy, buttons: e.buttons });
  canvas.addEventListener("mousemove", (e) => send("move", e));
  canvas.addEventListener("mousedown", (e) => send("down", e));
  canvas.addEventListener("mouseup", (e) => send("up", e));
  canvas.addEventListener("click", (e) => send("click", e));
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    send("wheel", e, e.deltaY);
  }, { passive: false });
  window.addEventListener("keydown", (e) => {
    if (e.key.startsWith("Arrow") || e.key === " ") e.preventDefault();
    current?.key?.(e);
  });
  window.addEventListener("keyup", (e) => current?.keyUp?.(e));

  let last = performance.now();
  let frameNo = 0;
  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    live.step(dt);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    current?.frame(ctx, canvas.width, canvas.height, dt, frameNo++);
    if (fade > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(0,0,0,${fade * fade})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      fade = Math.max(0, fade - dt * 2.2);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return shell;
}
