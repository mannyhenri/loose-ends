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

  it("has the three reference images", () => {
    for (const img of ["street.png", "interview.png", "board.png"]) {
      const buf = readFileSync(join(root, "docs", "design", img));
      expect(buf.subarray(1, 4).toString("ascii"), img).toBe("PNG");
    }
  });
});
