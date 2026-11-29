/**
 * mulberry32. The only source of randomness in the simulation and generators.
 * State is a plain object so it can be saved, hashed and replayed.
 */
export interface Prng {
  state: number;
}

export function createPrng(seed: number): Prng {
  return { state: seed >>> 0 };
}

/** Next 32-bit unsigned integer. */
export function nextU32(rng: Prng): number {
  rng.state = (rng.state + 0x6d2b79f5) >>> 0;
  let t = rng.state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Uniform float in [0, 1). */
export function nextFloat(rng: Prng): number {
  return nextU32(rng) / 4294967296;
}

/** Uniform integer in [0, n). */
export function nextInt(rng: Prng, n: number): number {
  return Math.floor(nextFloat(rng) * n);
}

/** Derive an independent stream, e.g. one per level, without disturbing call order elsewhere. */
export function fork(rng: Prng): Prng {
  return createPrng(nextU32(rng) ^ 0x9e3779b9);
}
