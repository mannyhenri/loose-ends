import { startDevViewer } from "@loose-ends/game";

const seed = Number(new URLSearchParams(location.search).get("seed")) || 1;
startDevViewer({ canvas: document.querySelector("canvas")!, panel: document.querySelector("aside")! }, seed);
