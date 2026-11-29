import { CUT, ngon, type MeshBuilder, type Style, type Vec2 } from './builder.ts';

/**
 * The geometry kit (PLAN.md section 5, Scene). Every piece is drawn in the builder's
 * local frame with +z as its front. M1 needs wall, arch, pillar, stair, coffin and altar
 * (plus the tomb chest and candle stand); door, pew, shelf, pipe and rail arrive with
 * the levels that use them.
 */
export const WALL_HEIGHT = 2.6;

const BRICK: Style = { texture: 'brick', tint: [1, 1, 1] };
const PLASTER: Style = { texture: 'plaster', tint: [1, 1, 1] };
const FLAG: Style = { texture: 'flagstone', tint: [1, 1, 1] };
const PALE_STONE: Style = { texture: 'flagstone', tint: [1.25, 1.22, 1.15] };
const WOOD: Style = { texture: 'wood', tint: [1, 1, 1] };
const IRON: Style = { texture: 'rust', tint: [0.8, 0.8, 0.8] };
const BRASS: Style = { texture: 'plain', tint: [0.75, 0.6, 0.28] };
const LINEN: Style = { texture: 'plain', tint: [0.85, 0.8, 0.68] };
const FRONTAL: Style = { texture: 'plain', tint: [0.5, 0.11, 0.11] };
const WAX: Style = { texture: 'plain', tint: [0.85, 0.8, 0.66] };
const FLAME: Style = { texture: 'plain', tint: [0.95, 0.83, 0.54], glow: true };

/** One floor tile at the local origin. */
export function floor(b: MeshBuilder, x: number, z: number): void {
  b.quad([x, 0, z + 1], [x + 1, 0, z + 1], [x + 1, 0, z], [x, 0, z], FLAG);
}

/**
 * The two camera-facing sides of a wall tile, from the neighbour's height up to `h`.
 * Brick darkens towards the floor, where the damp sits.
 */
export function wall(b: MeshBuilder, x: number, z: number, h: number, hPlusX: number, hPlusZ: number): void {
  const shade = (y: number): number => 0.62 + 0.38 * Math.min(1, y / 1.4);
  if (hPlusX < h) {
    const s0 = shade(hPlusX);
    const s1 = shade(h);
    b.quad([x + 1, hPlusX, z + 1], [x + 1, hPlusX, z], [x + 1, h, z], [x + 1, h, z + 1], BRICK, [s0, s0, s1, s1]);
  }
  if (hPlusZ < h) {
    const s0 = shade(hPlusZ);
    const s1 = shade(h);
    b.quad([x, hPlusZ, z + 1], [x + 1, hPlusZ, z + 1], [x + 1, h, z + 1], [x, h, z + 1], BRICK, [s0, s0, s1, s1]);
  }
}

/**
 * Arch: masonry from a curved soffit up to wall height, filling a recess `width` wide and
 * `depth` deep. The curve is stepped; at 270 lines that reads as voussoirs.
 */
export function arch(b: MeshBuilder, width: number, depth: number, spring: number, rise: number): void {
  const n = Math.max(4, Math.round(width * 5));
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * 2 - 1;
    const y = spring + rise * Math.sqrt(1 - t * t);
    b.box((i / n) * width, y, 0, ((i + 1) / n) * width, WALL_HEIGHT, depth, BRICK, CUT);
  }
}

/** Hexagonal coffin lying along x, centred on (cx, cz), resting at height y. */
export function coffin(b: MeshBuilder, cx: number, cz: number, length: number, y: number): void {
  const l = length / 2;
  const sh = -l + length * 0.28;
  const outline: Vec2[] = [
    [cx + l, cz - 0.15],
    [cx + l, cz + 0.15],
    [cx + sh, cz + 0.31],
    [cx - l, cz + 0.2],
    [cx - l, cz - 0.2],
    [cx + sh, cz - 0.31],
  ];
  b.loft(outline, y, outline, y + 0.3, WOOD, WOOD);
  // A raised lid panel.
  const lid = outline.map(([px, pz]): Vec2 => [cx + (px - cx) * 0.8, cz + (pz - cz) * 0.62]);
  b.loft(lid, y + 0.3, lid, y + 0.34, { texture: 'wood', tint: [0.75, 0.75, 0.75] }, WOOD);
}

/** Burial niche: a plastered shelf under an arch, with a coffin on it. */
export function niche(b: MeshBuilder, width: number, depth: number): void {
  b.box(0, 0, 0, width, 0.55, depth, PLASTER);
  coffin(b, width / 2, depth / 2, Math.min(width - 0.3, 1.8), 0.55);
  arch(b, width, depth, 1.25, 0.75);
}

/** Stair climbing away from the opening at local z = depth, up into an arched passage. */
export function stair(b: MeshBuilder, width: number, depth: number): void {
  const tread = 0.25;
  const riser = 0.2;
  const steps = Math.round(depth / tread);
  for (let i = 0; i < steps; i++) {
    const z1 = depth - i * tread;
    b.box(0, 0, z1 - tread, width, (i + 1) * riser, z1, FLAG);
  }
  arch(b, width, depth, 1.9, 0.4);
}

/** Octagonal pier on a square base, running up out of the light. */
export function pillar(b: MeshBuilder, cx: number, cz: number): void {
  const r = 0.36;
  b.box(cx - r, 0, cz - r, cx + r, 0.22, cz + r, FLAG);
  const shaft = ngon(cx, cz, 0.26, 0.26, 8);
  b.loft(shaft, 0.22, shaft, WALL_HEIGHT, PLASTER, CUT);
}

/** Stone tomb chest with a cross cut in relief on the lid. */
export function tomb(b: MeshBuilder, cx: number, cz: number, w: number, d: number): void {
  const hx = w / 2;
  const hz = d / 2;
  b.box(cx - hx + 0.06, 0, cz - hz + 0.06, cx + hx - 0.06, 0.1, cz + hz - 0.06, FLAG);
  b.box(cx - hx + 0.16, 0.1, cz - hz + 0.16, cx + hx - 0.16, 0.68, cz + hz - 0.16, PLASTER);
  b.box(cx - hx + 0.08, 0.68, cz - hz + 0.08, cx + hx - 0.08, 0.8, cz + hz - 0.08, PALE_STONE);
  const long = w >= d;
  const lx = long ? hx - 0.25 : 0.05;
  const lz = long ? 0.05 : hz - 0.25;
  b.box(cx - lx, 0.8, cz - lz, cx + lx, 0.83, cz + lz, PALE_STONE);
  const ax = long ? cx - hx + 0.55 : cx;
  const az = long ? cz : cz - hz + 0.55;
  b.box(ax - (long ? 0.05 : 0.2), 0.8, az - (long ? 0.2 : 0.05), ax + (long ? 0.05 : 0.2), 0.83, az + (long ? 0.2 : 0.05), PALE_STONE);
}

/** Altar against a wall behind it: footpace, block with an oxblood frontal, mensa, linen and cross. */
export function altar(b: MeshBuilder, cx: number, cz: number, w: number, d: number): void {
  const hx = w / 2;
  const back = cz - d / 2;
  const front = cz + d / 2;
  b.box(cx - hx + 0.05, 0, back, cx + hx - 0.05, 0.12, front - 0.05, FLAG);
  b.box(cx - hx + 0.35, 0.12, back, cx + hx - 0.35, 1, front - 0.3, PLASTER);
  b.box(cx - hx + 0.37, 0.2, front - 0.3, cx + hx - 0.37, 1, front - 0.27, FRONTAL);
  b.box(cx - hx + 0.25, 1, back, cx + hx - 0.25, 1.1, front - 0.2, PALE_STONE);
  b.box(cx - hx + 0.5, 1.1, back + 0.05, cx + hx - 0.5, 1.12, front - 0.22, LINEN);
  b.box(cx - 0.035, 1.12, back + 0.12, cx + 0.035, 1.8, back + 0.19, BRASS);
  b.box(cx - 0.2, 1.52, back + 0.12, cx + 0.2, 1.59, back + 0.19, BRASS);
}

/** Wrought-iron candle stand. The flame sits at about 1.45 m. */
export function candleStand(b: MeshBuilder, cx: number, cz: number): void {
  b.box(cx - 0.15, 0, cz - 0.15, cx + 0.15, 0.04, cz + 0.15, IRON);
  b.box(cx - 0.03, 0.04, cz - 0.03, cx + 0.03, 1.1, cz + 0.03, IRON);
  b.box(cx - 0.12, 1.1, cz - 0.12, cx + 0.12, 1.14, cz + 0.12, IRON);
  b.box(cx - 0.045, 1.14, cz - 0.045, cx + 0.045, 1.38, cz + 0.045, WAX);
  b.box(cx - 0.035, 1.39, cz - 0.035, cx + 0.035, 1.5, cz + 0.035, FLAME);
}
