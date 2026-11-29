import { fbm2, hash2 } from './noise.ts';

/** Edge length of every generated texture, in texels. One texture spans 2 m of world. */
export const TEXTURE_SIZE = 64;

/** Order is the layer order in the texture array. */
export const TEXTURE_KINDS = ['brick', 'plaster', 'flagstone', 'wallpaper', 'wood', 'rust', 'plain'] as const;
export type TextureKind = (typeof TEXTURE_KINDS)[number];

export function textureLayer(kind: TextureKind): number {
  return TEXTURE_KINDS.indexOf(kind);
}

type Rgb = readonly [number, number, number];

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function scale(a: Rgb, s: number): Rgb {
  return [a[0] * s, a[1] * s, a[2] * s];
}

/** Albedo at texel (x, y). Albedo is unlit surface colour; the palette is applied in post. */
function texel(kind: TextureKind, seed: number, x: number, y: number): Rgb {
  const S = TEXTURE_SIZE;
  const u = x / S;
  const v = y / S;
  const grit = hash2(seed, x, y) - 0.5;
  switch (kind) {
    case 'brick': {
      // Running bond, 16x8 texel bricks, with a soot-dark mortar line.
      const row = Math.floor(y / 8);
      const bx = (x + (row % 2) * 8) % S;
      const col = Math.floor(bx / 16);
      const mortar = y % 8 === 0 || bx % 16 === 0;
      const tone = 0.75 + hash2(seed + 1, col, row) * 0.5;
      const damp = fbm2(seed + 2, u, v, 2, 3);
      const brick = mix([0.47, 0.37, 0.31], [0.36, 0.33, 0.29], damp);
      return mortar ? scale([0.24, 0.22, 0.2], 1 + grit * 0.3) : scale(brick, tone * (1 + grit * 0.25));
    }
    case 'plaster': {
      // Pale lime plaster with green-grey blooms of damp.
      const base = fbm2(seed, u, v, 4, 3);
      const bloom = Math.min(1, Math.max(0, (fbm2(seed + 5, u, v, 2, 2) - 0.52) * 6));
      const c = mix([0.62, 0.58, 0.5], [0.34, 0.45, 0.36], bloom);
      return scale(c, 0.8 + base * 0.35 + grit * 0.08);
    }
    case 'flagstone': {
      // Slabs 32x16 texels, staggered by row, with dark joints and worn centres.
      const row = Math.floor(y / 16);
      const sx = (x + (row % 2) * 16) % S;
      const col = Math.floor(sx / 32);
      const joint = y % 16 === 0 || sx % 32 === 0;
      const tone = 0.8 + hash2(seed + 3, col, row) * 0.35;
      const wear = fbm2(seed + 4, u, v, 4, 3);
      return joint ? [0.16, 0.15, 0.14] : scale([0.56, 0.53, 0.47], tone * (0.75 + wear * 0.4 + grit * 0.12));
    }
    case 'wallpaper': {
      // Nicotine-stained stripes with a small diamond repeat.
      const stripe = Math.floor(x / 8) % 2 === 0;
      const dx = Math.abs((x % 16) - 8);
      const dy = Math.abs((y % 16) - 8);
      const motif = dx + dy < 4;
      const stain = fbm2(seed, u, v, 2, 3);
      const c: Rgb = motif ? [0.45, 0.3, 0.2] : stripe ? [0.72, 0.62, 0.34] : [0.62, 0.52, 0.3];
      return scale(c, 0.7 + stain * 0.45 + grit * 0.06);
    }
    case 'wood': {
      // Boards 16 texels wide; grain runs along v.
      const board = Math.floor(x / 16);
      const edge = x % 16 === 0;
      const grain = fbm2(seed + board * 7, u * 4, v, 4, 3);
      const tone = 0.8 + hash2(seed + 9, board, 0) * 0.3;
      return edge ? [0.12, 0.09, 0.07] : scale([0.42, 0.29, 0.19], tone * (0.7 + grain * 0.6 + grit * 0.1));
    }
    case 'rust': {
      const flake = fbm2(seed, u, v, 8, 3);
      const c = mix([0.2, 0.17, 0.16], [0.52, 0.3, 0.14], Math.min(1, Math.max(0, (flake - 0.35) * 3)));
      return scale(c, 0.85 + grit * 0.3);
    }
    case 'plain': {
      // Cloth and skin: near-flat, tinted per vertex.
      return scale([1, 1, 1], 0.88 + fbm2(seed, u, v, 8, 2) * 0.12 + grit * 0.06);
    }
  }
}

/** RGBA8 pixels for one tiling texture. */
export function generateTexture(kind: TextureKind, seed: number): Uint8Array {
  const S = TEXTURE_SIZE;
  const out = new Uint8Array(S * S * 4);
  const kindSeed = (seed ^ Math.imul(textureLayer(kind) + 1, 0x9e3779b1)) >>> 0;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const c = texel(kind, kindSeed, x, y);
      const i = (y * S + x) * 4;
      out[i] = Math.round(Math.min(1, Math.max(0, c[0])) * 255);
      out[i + 1] = Math.round(Math.min(1, Math.max(0, c[1])) * 255);
      out[i + 2] = Math.round(Math.min(1, Math.max(0, c[2])) * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}
