import { describe, expect, it } from "vitest";
import { noiseField } from "../src/post";

describe("painterly finish", () => {
  it("noise is the same every time, between 0 and 1, and smooth at its cell size", () => {
    const a = noiseField(64, 32, 8, 7);
    const b = noiseField(64, 32, 8, 7);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(a.length).toBe(64 * 32);
    let lo = 1, hi = 0, jump = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) {
      const v = a[y * 64 + x]!;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      if (x > 0) jump = Math.max(jump, Math.abs(v - a[y * 64 + x - 1]!));
    }
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi).toBeLessThanOrEqual(1);
    expect(hi - lo).toBeGreaterThan(0.3);
    expect(jump).toBeLessThan(0.35);
  });

  it("noise wraps, so a tile repeats without a seam", () => {
    const a = noiseField(32, 32, 8, 3);
    for (let y = 0; y < 32; y++) expect(Math.abs(a[y * 32]! - a[y * 32 + 31]!)).toBeLessThan(0.35);
  });

  it("different seeds give different noise", () => {
    expect(Array.from(noiseField(16, 16, 4, 1))).not.toEqual(Array.from(noiseField(16, 16, 4, 2)));
  });
});
