/** Seeded, stateless noise. Pure functions of (seed, coordinates): safe for render to call. */

/** Integer lattice hash to [0, 1). */
export function hash2(seed: number, x: number, y: number): number {
  let h = (seed ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** 1D value noise in [0, 1). */
export function noise1(seed: number, x: number): number {
  const i = Math.floor(x);
  const t = smooth(x - i);
  return hash2(seed, i, 0) * (1 - t) + hash2(seed, i + 1, 0) * t;
}

/** 2D value noise in [0, 1) that tiles every `period` lattice cells. */
export function noise2(seed: number, x: number, y: number, period: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const tx = smooth(x - xi);
  const ty = smooth(y - yi);
  const w = (n: number): number => ((n % period) + period) % period;
  const a = hash2(seed, w(xi), w(yi));
  const b = hash2(seed, w(xi + 1), w(yi));
  const c = hash2(seed, w(xi), w(yi + 1));
  const d = hash2(seed, w(xi + 1), w(yi + 1));
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}

/** Tiling fractal noise in [0, 1): `octaves` layers starting at `cells` lattice cells across. */
export function fbm2(seed: number, u: number, v: number, cells: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    sum += noise2(seed + o * 101, u * n, v * n, n) * amp;
    total += amp;
    amp *= 0.5;
  }
  return sum / total;
}

/**
 * Brightness of a flame at time `t` seconds, around 1.0.
 * A fast shiver, a slower breath, and now and then a deep gutter that nearly fails.
 */
export function flicker(seed: number, t: number): number {
  const shiver = noise1(seed, t * 11) - 0.5;
  const breath = noise1(seed + 17, t * 1.7) - 0.5;
  const gutter = Math.max(0, noise1(seed + 31, t * 0.23) - 0.72) / 0.28;
  return 1 + shiver * 0.1 + breath * 0.14 - gutter * gutter * 0.4;
}
