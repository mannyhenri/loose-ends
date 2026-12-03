import { startShell, type Shell } from "./shell";
import { titleScreen } from "./screens/title";
import { mapScreen } from "./screens/map";
import { streetScreen } from "./screens/street";

export function startGame(canvas: HTMLCanvasElement): Shell {
  return startShell(canvas, { title: titleScreen, map: mapScreen, street: streetScreen }, "title");
}
