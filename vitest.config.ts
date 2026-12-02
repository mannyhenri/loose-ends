import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const pkg = (name: string) =>
  fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@loose-ends/sim": pkg("sim"),
      "@loose-ends/cases": pkg("cases"),
      "@loose-ends/solver": pkg("solver"),
      "@loose-ends/render": pkg("render"),
      "@loose-ends/game": pkg("game"),
      "@loose-ends/headless": pkg("headless"),
    },
  },
  test: {
    include: ["packages/*/test/**/*.test.ts", "test/**/*.test.ts"],
    testTimeout: 120_000,
  },
});
