import { startShell, type Shell } from "./shell";
import { titleScreen } from "./screens/title";
import { mapScreen } from "./screens/map";
import { streetScreen } from "./screens/street";
import { buildingScreen } from "./screens/building";
import { roomScreen } from "./screens/room";

export function startGame(canvas: HTMLCanvasElement): Shell {
  return startShell(canvas, { title: titleScreen, map: mapScreen, street: streetScreen, building: buildingScreen, room: roomScreen }, "title");
}
