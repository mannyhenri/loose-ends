import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const pkg = (name: string) => fileURLToPath(new URL(`../${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  server: { port: 4747, strictPort: true },
  resolve: {
    alias: {
      "@loose-ends/sim": pkg("sim"),
      "@loose-ends/cases": pkg("cases"),
      "@loose-ends/solver": pkg("solver"),
      "@loose-ends/render": pkg("render"),
      "@loose-ends/game": pkg("game"),
    },
  },
});
