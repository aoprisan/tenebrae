import { describe, expect, it } from 'vitest';
import { createPrng, fork, nextFloat, nextInt, nextU32 } from '../../src/sim/prng.ts';

describe('prng', () => {
  it('gives the same sequence for the same seed', () => {
    const a = createPrng(1974);
    const b = createPrng(1974);
    for (let i = 0; i < 1000; i++) expect(nextU32(a)).toBe(nextU32(b));
  });

  it('gives different sequences for different seeds', () => {
    const a = createPrng(1);
    const b = createPrng(2);
    const same = Array.from({ length: 16 }, () => nextU32(a) === nextU32(b)).filter(Boolean);
    expect(same.length).toBe(0);
  });

  it('matches the reference mulberry32 output', () => {
    // Pinned so a refactor cannot silently change every seeded level and replay.
    const rng = createPrng(1);
    expect([nextU32(rng), nextU32(rng), nextU32(rng)]).toEqual([2693262067, 11749833, 2265367787]);
  });

  it('resumes from saved state', () => {
    const a = createPrng(7);
    for (let i = 0; i < 10; i++) nextU32(a);
    const b = { state: a.state };
    expect(nextU32(b)).toBe(nextU32(a));
  });

  it('keeps floats in [0, 1) and ints in [0, n)', () => {
    const rng = createPrng(42);
    for (let i = 0; i < 10000; i++) {
      const f = nextFloat(rng);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = nextInt(rng, 12);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(12);
    }
  });

  it('forks a stream that differs from its parent', () => {
    const parent = createPrng(3);
    const child = fork(parent);
    expect(nextU32(child)).not.toBe(nextU32(parent));
  });
});
