import { describe, expect, it } from "vitest";
import { Camera, glyphOf, hash01, mix, strokeWidth, STROKE_ADVANCE } from "@loose-ends/render";

describe("stroke font", () => {
  it("has a glyph for every capital, digit and sign character used on signs", () => {
    const missing: string[] = [];
    const dash = glyphOf("-");
    for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&'.,:/#") if (glyphOf(ch) === dash) missing.push(ch);
    expect(missing).toEqual([]);
  });
  it("keeps every stroke inside the 4 × 6 cell (Q's tail and the comma may dip below)", () => {
    for (const ch of "ABCDEFGHIJKLMNOPRSTUVWXYZ0123456789") {
      for (const line of glyphOf(ch)) {
        for (let i = 0; i < line.length; i += 2) {
          expect(line[i]).toBeGreaterThanOrEqual(0);
          expect(line[i]).toBeLessThanOrEqual(4.2);
          expect(line[i + 1]).toBeGreaterThanOrEqual(0);
          expect(line[i + 1]).toBeLessThanOrEqual(6);
        }
      }
    }
  });
  it("measures text by advance", () => {
    expect(strokeWidth("")).toBe(0);
    expect(strokeWidth("AB")).toBeCloseTo(2 * STROKE_ADVANCE - 1.4);
  });
});

describe("camera", () => {
  const cam = new Camera();
  cam.lookAt([0, 0, 10], [100, 0, 10], 1000, 500, 60);

  it("projects the point it looks at to the centre of the screen", () => {
    const p = cam.project([100, 0, 10])!;
    expect(p[0]).toBeCloseTo(500);
    expect(p[1]).toBeCloseTo(250);
  });
  it("puts south (+y) on the right when looking east, and up as up", () => {
    expect(cam.project([50, 5, 10])![0]).toBeGreaterThan(500);
    expect(cam.project([50, 0, 20])![1]).toBeLessThan(250);
  });
  it("returns nothing for points behind the camera and clips polygons at the near plane", () => {
    expect(cam.project([-5, 0, 10])).toBeNull();
    const poly = cam.projectPoly([[-10, -2, 0], [20, -2, 0], [20, 2, 0], [-10, 2, 0]]);
    expect(poly).not.toBeNull();
    for (const [x, y] of poly!) expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
  });
});

describe("style helpers", () => {
  it("hash01 is deterministic and in [0, 1)", () => {
    for (let i = 0; i < 1000; i++) {
      const v = hash01(i, 7);
      expect(v).toBe(hash01(i, 7));
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it("mix interpolates colours", () => {
    expect(mix([0, 0, 0], [100, 200, 50], 0.5)).toEqual([50, 100, 25]);
  });
});
