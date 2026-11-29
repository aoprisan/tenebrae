import { describe, expect, it } from 'vitest';
import { flicker, fbm2, noise1 } from '../../src/gen/noise.ts';
import { generateTexture, TEXTURE_KINDS, TEXTURE_SIZE } from '../../src/gen/textures.ts';

describe('generators', () => {
  it('textures are deterministic per seed and differ between seeds and kinds', () => {
    for (const kind of TEXTURE_KINDS) {
      const a = generateTexture(kind, 1);
      expect(a.length).toBe(TEXTURE_SIZE * TEXTURE_SIZE * 4);
      expect(generateTexture(kind, 1)).toEqual(a);
      expect(generateTexture(kind, 2)).not.toEqual(a);
    }
    expect(generateTexture('brick', 1)).not.toEqual(generateTexture('wood', 1));
  });

  it('fractal noise tiles across the texture edge', () => {
    for (const v of [0.1, 0.37, 0.9]) expect(fbm2(5, 0, v, 4, 3)).toBeCloseTo(fbm2(5, 1, v, 4, 3), 10);
  });

  it('noise stays in range and is continuous', () => {
    for (let i = 0; i < 2000; i++) {
      const n = noise1(9, i * 0.173);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
      expect(Math.abs(noise1(9, i * 0.173 + 0.001) - n)).toBeLessThan(0.01);
    }
  });

  it('a flame flickers around full brightness, gutters at times, and never goes out', () => {
    let min = Infinity;
    let max = -Infinity;
    for (let t = 0; t < 600; t += 1 / 30) {
      const f = flicker(1, t);
      min = Math.min(min, f);
      max = Math.max(max, f);
    }
    expect(min).toBeGreaterThan(0.4);
    expect(min).toBeLessThan(0.8);
    expect(max).toBeLessThan(1.2);
    expect(flicker(1, 12.5)).toBe(flicker(1, 12.5));
  });
});
