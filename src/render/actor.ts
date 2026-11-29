import type { BufferGeometry } from 'three';
import { MeshBuilder, ngon, type Style } from './builder.ts';

const CASSOCK: Style = { texture: 'plain', tint: [0.13, 0.12, 0.13] };
const HAT: Style = { texture: 'plain', tint: [0.1, 0.09, 0.1] };
const COLLAR: Style = { texture: 'plain', tint: [0.9, 0.86, 0.75] };
const SKIN: Style = { texture: 'plain', tint: [0.8, 0.62, 0.48] };
const IRON: Style = { texture: 'rust', tint: [0.7, 0.7, 0.7] };
const FLAME: Style = { texture: 'plain', tint: [0.95, 0.83, 0.54], glow: true };

/** Where the lantern hangs from the hand, in the priest's local frame (+z is forward). */
export const LANTERN_PIVOT = [0.3, 0.98, 0.3] as const;
/** The flame, relative to the pivot. */
export const LANTERN_DROP = 0.2;

/**
 * The exorcist: cassock, clerical collar, wide-brimmed hat, right arm out with the lantern.
 * Flat-shaded, well under 200 triangles with the lantern; the silhouette does the work.
 */
export function buildPriest(): { body: BufferGeometry; lantern: BufferGeometry; triangles: number } {
  const b = new MeshBuilder();
  b.loft(ngon(0, 0, 0.3, 0.26, 8), 0, ngon(0, 0, 0.2, 0.15, 8), 1.05, CASSOCK);
  b.loft(ngon(0, 0, 0.25, 0.15, 8), 1.05, ngon(0, 0, 0.22, 0.13, 8), 1.42, CASSOCK, CASSOCK);
  b.loft(ngon(0, 0, 0.09, 0.09, 6), 1.42, ngon(0, 0, 0.09, 0.09, 6), 1.47, COLLAR);
  b.loft(ngon(0, 0.01, 0.1, 0.11, 6), 1.47, ngon(0, 0.01, 0.1, 0.11, 6), 1.69, SKIN);
  b.loft(ngon(0, 0, 0.25, 0.25, 8), 1.68, ngon(0, 0, 0.25, 0.25, 8), 1.71, HAT, HAT);
  b.loft(ngon(0, 0, 0.13, 0.13, 6), 1.71, ngon(0, 0, 0.12, 0.12, 6), 1.82, HAT, HAT);
  // Left arm at the side; right upper arm and forearm reaching forward.
  b.box(-0.31, 0.72, -0.07, -0.21, 1.36, 0.07, CASSOCK);
  b.box(0.21, 0.98, -0.07, 0.31, 1.36, 0.07, CASSOCK);
  b.box(0.25, 0.98, 0.07, 0.35, 1.08, 0.34, CASSOCK);

  // The lantern is its own mesh so it can swing. Its origin is the pivot.
  const l = new MeshBuilder();
  l.box(-0.012, -0.1, -0.012, 0.012, 0, 0.012, IRON);
  l.box(-0.07, -0.13, -0.07, 0.07, -0.1, 0.07, IRON);
  l.box(-0.055, -0.27, -0.055, 0.055, -0.13, 0.055, FLAME);
  l.box(-0.07, -0.3, -0.07, 0.07, -0.27, 0.07, IRON);
  return { body: b.build(), lantern: l.build(), triangles: b.triangles + l.triangles };
}
