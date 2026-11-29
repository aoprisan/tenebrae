import { rgb, type PaletteName } from './palette.ts';

/** The rows of the palette used in ordinary sight. */
export const MORTAL_ROWS: readonly PaletteName[] = [
  'coal',
  'soot',
  'dampBrick',
  'oxblood',
  'nicotine',
  'sodium',
  'candle',
  'wardGreen',
  'bone',
];

/** The rows second sight swaps in, darkest first: coal, then the three astral colours. */
export const ASTRAL_ROWS: readonly PaletteName[] = ['coal', 'astralIndigo', 'astralViolet', 'astralPale'];

/**
 * Pairs of colours the dither may mix. Each is a short, deliberate step: the lantern ramp
 * from coal up to bone, and side steps into blood, sodium and damp. A free choice of pairs
 * approximates browns with red-green speckle, which reads as noise, not as light.
 */
const RAMPS: readonly (readonly [PaletteName, PaletteName])[] = [
  ['coal', 'soot'],
  ['soot', 'dampBrick'],
  ['dampBrick', 'nicotine'],
  ['nicotine', 'candle'],
  ['candle', 'bone'],
  ['nicotine', 'bone'],
  ['dampBrick', 'oxblood'],
  ['oxblood', 'sodium'],
  ['nicotine', 'sodium'],
  ['sodium', 'candle'],
  ['soot', 'wardGreen'],
  ['dampBrick', 'wardGreen'],
  ['wardGreen', 'bone'],
];

/** Lookup resolution per channel. */
export const LUT_SIZE = 32;

export interface DitherLut {
  /** RGB = first palette colour, A = share of the second colour (0..255). */
  a: Uint8Array;
  /** RGB = second palette colour. */
  b: Uint8Array;
}

// Rough perceptual weights; green carries most of the luminance.
const WR = 3;
const WG = 5;
const WB = 2;

function dist(a: readonly number[], b: readonly number[]): number {
  const dr = (a[0] ?? 0) - (b[0] ?? 0);
  const dg = (a[1] ?? 0) - (b[1] ?? 0);
  const db = (a[2] ?? 0) - (b[2] ?? 0);
  return WR * dr * dr + WG * dg * dg + WB * db * db;
}

/**
 * For every cell of an RGB cube, the pair of palette colours and the mixing share that an
 * ordered dither should use to stand in for that colour. Only pairs in RAMPS whose two ends
 * are both in `rows` are considered. Layout: x = r + b * LUT_SIZE, y = g.
 */
export function buildDitherLut(rows: readonly PaletteName[]): DitherLut {
  const N = LUT_SIZE;
  const colours = rows.map((name) => rgb(name));
  const pairs: [number, number][] = rows.map((_, i) => [i, i]);
  for (const [from, to] of RAMPS) {
    if (rows.includes(from) && rows.includes(to)) pairs.push([rows.indexOf(from), rows.indexOf(to)]);
  }
  const a = new Uint8Array(N * N * N * 4);
  const b = new Uint8Array(N * N * N * 4);
  for (let bi = 0; bi < N; bi++) {
    for (let gi = 0; gi < N; gi++) {
      for (let ri = 0; ri < N; ri++) {
        const c: [number, number, number] = [(ri / (N - 1)) * 255, (gi / (N - 1)) * 255, (bi / (N - 1)) * 255];
        let best = Infinity;
        let bestI = 0;
        let bestJ = 0;
        let bestT = 0;
        for (const [i, j] of pairs) {
          {
            const p = colours[i] ?? [0, 0, 0];
            const q = colours[j] ?? [0, 0, 0];
            const span = dist(p, q);
            let t = 0;
            if (span > 0) {
              const dot = WR * (c[0] - p[0]) * (q[0] - p[0]) + WG * (c[1] - p[1]) * (q[1] - p[1]) + WB * (c[2] - p[2]) * (q[2] - p[2]);
              t = Math.round(Math.min(1, Math.max(0, dot / span)) * 16) / 16;
            }
            const m = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
            const err = dist(c, m) + span * 0.02 * 4 * t * (1 - t);
            if (err < best) {
              best = err;
              bestI = i;
              bestJ = j;
              bestT = t;
            }
          }
        }
        const o = (gi * N * N + bi * N + ri) * 4;
        const p = colours[bestI] ?? [0, 0, 0];
        const q = colours[bestJ] ?? [0, 0, 0];
        a.set([p[0], p[1], p[2], Math.round(bestT * 255)], o);
        b.set([q[0], q[1], q[2], 255], o);
      }
    }
  }
  return { a, b };
}

function luma(c: readonly number[]): number {
  return 0.3 * (c[0] ?? 0) + 0.59 * (c[1] ?? 0) + 0.11 * (c[2] ?? 0);
}

/**
 * A lookup that ignores hue: each input colour is placed by its brightness alone on a ramp
 * of `rows`, which must run from dark to light, and dithers between the two rows either
 * side of it. Second sight uses this so that everything, whatever its mortal colour, falls
 * into the astral rows. Same layout as buildDitherLut.
 */
export function buildLumaLut(rows: readonly PaletteName[]): DitherLut {
  const N = LUT_SIZE;
  const colours = rows.map((name) => rgb(name));
  const levels = colours.map(luma);
  const a = new Uint8Array(N * N * N * 4);
  const b = new Uint8Array(N * N * N * 4);
  for (let bi = 0; bi < N; bi++) {
    for (let gi = 0; gi < N; gi++) {
      for (let ri = 0; ri < N; ri++) {
        const l = luma([(ri / (N - 1)) * 255, (gi / (N - 1)) * 255, (bi / (N - 1)) * 255]);
        let k = 0;
        while (k < levels.length - 2 && l > (levels[k + 1] ?? Infinity)) k++;
        const lo = levels[k] ?? 0;
        const hi = levels[k + 1] ?? 255;
        const t = Math.round(Math.min(1, Math.max(0, (l - lo) / (hi - lo))) * 16) / 16;
        const o = (gi * N * N + bi * N + ri) * 4;
        const p = colours[k] ?? [0, 0, 0];
        const q = colours[k + 1] ?? [0, 0, 0];
        a.set([p[0], p[1], p[2], Math.round(t * 255)], o);
        b.set([q[0], q[1], q[2], 255], o);
      }
    }
  }
  return { a, b };
}
