/**
 * A small 64-bit streaming hash (two independent 32-bit lanes, murmur3-style mixing).
 * Only integers and strings go in; floats must be quantised by the caller.
 */
export class Hasher {
  private a = 0x9e3779b9 | 0;
  private b = 0x85ebca6b | 0;
  private n = 0;

  int(v: number): this {
    if (!Number.isFinite(v)) throw new Error(`Hasher.int: non-finite ${v}`);
    // Split into low and high 32-bit words so integers up to 2^53 hash exactly.
    const lo = v | 0;
    const hi = Math.floor(v / 0x100000000) | 0;
    this.word(lo);
    this.word(hi);
    return this;
  }

  str(s: string): this {
    this.word(s.length);
    for (let i = 0; i < s.length; i++) this.word(s.charCodeAt(i));
    return this;
  }

  bool(v: boolean): this {
    return this.word(v ? 1 : 0);
  }

  ints(xs: readonly number[]): this {
    this.word(xs.length);
    for (const x of xs) this.int(x);
    return this;
  }

  private word(k: number): this {
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    this.a ^= k;
    this.a = (this.a << 13) | (this.a >>> 19);
    this.a = (Math.imul(this.a, 5) + 0xe6546b64) | 0;
    this.b ^= Math.imul(k ^ (k >>> 16), 0x85ebca6b);
    this.b = (this.b << 17) | (this.b >>> 15);
    this.b = (Math.imul(this.b, 0x27d4eb2f) + this.a) | 0;
    this.n++;
    return this;
  }

  private fmix(h: number): number {
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
  }

  hex(): string {
    const a = this.fmix(this.a ^ this.n);
    const b = this.fmix(this.b ^ a);
    return a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0");
  }
}

/** 32-bit hash of a string, used to derive RNG seeds from labels. */
export function hashString32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}
