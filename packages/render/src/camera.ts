/**
 * A perspective camera for the high, angled street views of the references. World units
 * are metres: x east, y south (as in the city), z up. Polygons are clipped against the
 * near plane so ground and buildings can pass beside and under the camera.
 */

export type V3 = [number, number, number];

export class Camera {
  pos: V3 = [0, 0, 20];
  private r: V3 = [1, 0, 0];
  private u: V3 = [0, 0, 1];
  private f: V3 = [0, 1, 0];
  focal = 800;
  cx = 0;
  cy = 0;
  near = 0.5;

  lookAt(pos: V3, target: V3, width: number, height: number, fovDeg = 52): void {
    this.pos = pos;
    const f = norm(sub(target, pos));
    // y points south, so the city is left-handed seen from above: right = up × forward
    const r = norm(cross([0, 0, 1], f));
    const u = cross(f, r);
    this.f = f;
    this.r = r;
    this.u = u;
    this.cx = width / 2;
    this.cy = height / 2;
    this.focal = width / 2 / Math.tan((fovDeg * Math.PI) / 360);
  }

  /** Camera-space coordinates: [right, up, depth]. */
  view(p: V3): V3 {
    const d = sub(p, this.pos);
    return [dot(d, this.r), dot(d, this.u), dot(d, this.f)];
  }

  /** Screen position of a world point, or null if behind the near plane. */
  project(p: V3): [number, number, number] | null {
    const v = this.view(p);
    if (v[2] < this.near) return null;
    return [this.cx + (v[0] / v[2]) * this.focal, this.cy - (v[1] / v[2]) * this.focal, v[2]];
  }

  /** Project a polygon, clipping it against the near plane. Returns screen points. */
  projectPoly(pts: V3[]): [number, number][] | null {
    const vs = pts.map((p) => this.view(p));
    const out: V3[] = [];
    const n = this.near;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i]!, b = vs[(i + 1) % vs.length]!;
      const ain = a[2] >= n, bin = b[2] >= n;
      if (ain) out.push(a);
      if (ain !== bin) {
        const t = (n - a[2]) / (b[2] - a[2]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, n]);
      }
    }
    if (out.length < 3) return null;
    return out.map((v) => [this.cx + (v[0] / v[2]) * this.focal, this.cy - (v[1] / v[2]) * this.focal]);
  }

  /** Pixels per metre at a given depth. */
  scaleAt(depth: number): number {
    return this.focal / Math.max(this.near, depth);
  }

  depthOf(p: V3): number {
    return dot(sub(p, this.pos), this.f);
  }

  /** True when the face with this outward normal, through point p, faces the camera. */
  faces(p: V3, normal: V3): boolean {
    return dot(sub(this.pos, p), normal) > 0;
  }
}

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function fillPoly(ctx: CanvasRenderingContext2D, pts: [number, number][]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
  ctx.closePath();
  ctx.fill();
}
