import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const PACKAGES = ["sim", "cases", "solver", "render", "game", "app", "headless"];

describe("project setup (step 0)", () => {
  it("has every package with an entry point", () => {
    for (const p of PACKAGES) {
      expect(existsSync(join(root, "packages", p, "package.json")), p).toBe(true);
      expect(existsSync(join(root, "packages", p, "src", "index.ts")), p).toBe(true);
    }
  });

  it("has the rules, progress and design files", () => {
    const claude = readFileSync(join(root, "CLAUDE.md"), "utf8");
    expect(claude).toMatch(/Write the tests first/);
    expect(claude).toMatch(/No AI or machine learning/);
    const progress = readFileSync(join(root, "PROGRESS.md"), "utf8");
    for (let s = 0; s <= 45; s++) expect(progress).toMatch(new RegExp(`\\| ${s} \\|`));
    const design = readFileSync(join(root, "docs", "DESIGN.md"), "utf8");
    expect(design).toMatch(/5 minutes/);
    expect(design).toMatch(/60 days/);
    expect(design).toMatch(/300 residents/);
    expect(design).toMatch(/5 to 8 pieces/);
    expect(design).toMatch(/3 or 4/);
  });

  it("has a browser viewer that `npm run dev` serves", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    expect(pkg.scripts.dev).toMatch(/vite packages\/app/);
    const html = readFileSync(join(root, "packages/app/index.html"), "utf8");
    expect(html).toContain("<canvas");
    expect(html).toContain("/src/main.ts");
    expect(readFileSync(join(root, "packages/app/src/main.ts"), "utf8")).toContain("startGame");
    expect(readFileSync(join(root, "packages/app/viewer.html"), "utf8")).toContain("/src/viewer.ts");
    expect(readFileSync(join(root, "packages/app/src/viewer.ts"), "utf8")).toContain("startDevViewer");
    expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toContain("npm run dev");
  });

  it("has the three reference images", () => {
    for (const img of ["street.png", "interview.png", "board.png"]) {
      const buf = readFileSync(join(root, "docs", "design", img));
      expect(buf.subarray(1, 4).toString("ascii"), img).toBe("PNG");
    }
  });
});
