import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// The deterministic packages must not touch randomness, clocks or browser/Node APIs.
const BANNED: [RegExp, string][] = [
  [/\bMath\.random\b/, "Math.random"],
  [/\bDate\b/, "Date"],
  [/\bperformance\./, "performance"],
  [/\bprocess\./, "process"],
  [/\bwindow\./, "window"],
  [/\bdocument\./, "document"],
  [/\bcrypto\./, "crypto"],
  [/\bsetTimeout\b|\bsetInterval\b/, "timers"],
  [/from\s+["']node:/, "node imports"],
  [/\brequire\(/, "require"],
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

describe("deterministic packages are pure", () => {
  for (const pkg of ["sim", "cases", "solver"]) {
    it(`${pkg} uses no banned APIs`, () => {
      const files = walk(join(__dirname, "..", "..", pkg, "src"));
      const hits: string[] = [];
      for (const f of files) {
        const src = readFileSync(f, "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/\/\/.*$/gm, "");
        for (const [re, label] of BANNED) if (re.test(src)) hits.push(`${f}: ${label}`);
      }
      expect(hits).toEqual([]);
    });
  }
});
