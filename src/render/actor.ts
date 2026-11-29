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

// Ward green: a hospital gown. It also keeps the figure from vanishing against lit stone.
const GOWN: Style = { texture: 'plain', tint: [0.3, 0.46, 0.34] };
const SICK_SKIN: Style = { texture: 'plain', tint: [0.78, 0.76, 0.66] };
const HAIR: Style = { texture: 'plain', tint: [0.12, 0.1, 0.1] };
const HOOD: Style = { texture: 'plain', tint: [0.42, 0.1, 0.1] };
const SHADOWED: Style = { texture: 'plain', tint: [0.05, 0.04, 0.05] };
const STEEL: Style = { texture: 'plain', tint: [0.85, 0.82, 0.72] };

/**
 * A possessed host: someone in a nightgown, hunched, head hanging, both arms reaching.
 * Green and bone, where the priest and the cultists are dark shapes against the light.
 */
export function buildPossessed(): { body: BufferGeometry; triangles: number } {
  const b = new MeshBuilder();
  b.loft(ngon(0, 0, 0.24, 0.2, 6), 0.12, ngon(0, 0.06, 0.2, 0.15, 6), 1, GOWN);
  b.loft(ngon(0, 0.06, 0.23, 0.15, 6), 1, ngon(0, 0.16, 0.2, 0.13, 6), 1.34, GOWN, GOWN);
  b.loft(ngon(0, 0.24, 0.1, 0.11, 6), 1.3, ngon(0, 0.28, 0.1, 0.11, 6), 1.52, SICK_SKIN, HAIR);
  // Bare shins, and arms held out in front.
  b.box(-0.14, 0, -0.05, -0.05, 0.12, 0.06, SICK_SKIN);
  b.box(0.05, 0, -0.05, 0.14, 0.12, 0.06, SICK_SKIN);
  b.box(-0.3, 1.12, 0.1, -0.21, 1.22, 0.62, SICK_SKIN);
  b.box(0.21, 1.16, 0.1, 0.3, 1.26, 0.58, SICK_SKIN);
  return { body: b.build(), triangles: b.triangles };
}

/** A cultist: oxblood robe, pointed hood with nothing to see inside it, a knife held low. */
export function buildCultist(): { body: BufferGeometry; triangles: number } {
  const b = new MeshBuilder();
  b.loft(ngon(0, 0, 0.3, 0.27, 8), 0, ngon(0, 0, 0.2, 0.16, 8), 1.1, HOOD);
  b.loft(ngon(0, 0, 0.25, 0.16, 8), 1.1, ngon(0, 0, 0.2, 0.14, 8), 1.42, HOOD, HOOD);
  b.loft(ngon(0, 0, 0.15, 0.16, 6), 1.38, ngon(0, -0.05, 0.03, 0.03, 6), 1.86, HOOD, HOOD);
  b.box(-0.08, 1.44, 0.11, 0.08, 1.62, 0.15, SHADOWED);
  b.box(-0.31, 0.74, -0.07, -0.21, 1.36, 0.07, HOOD);
  b.box(0.21, 0.9, -0.07, 0.31, 1.36, 0.07, HOOD);
  b.box(0.22, 0.9, 0.07, 0.3, 0.98, 0.3, HOOD);
  b.box(0.25, 0.92, 0.3, 0.27, 0.96, 0.58, STEEL);
  return { body: b.build(), triangles: b.triangles };
}

/**
 * Flat glowing shapes for brief effects, unit radius, lying in the xz plane and visible
 * from above and below. `sweep` < 1 gives an arc centred on +z (the blade's path).
 */
export function buildRing(tint: readonly [number, number, number], inner: number, sweep = 1, astral = false): BufferGeometry {
  const b = new MeshBuilder();
  const style: Style = { texture: 'plain', tint, glow: true, astral };
  const segments = Math.max(4, Math.round(28 * sweep));
  const start = Math.PI / 2 - Math.PI * sweep;
  for (let i = 0; i < segments; i++) {
    const a0 = start + (i / segments) * Math.PI * 2 * sweep;
    const a1 = start + ((i + 1) / segments) * Math.PI * 2 * sweep;
    const p = (a: number, r: number): [number, number, number] => [Math.cos(a) * r, 0, Math.sin(a) * r];
    b.quad(p(a0, inner), p(a1, inner), p(a1, 1), p(a0, 1), style);
    b.quad(p(a0, 1), p(a1, 1), p(a1, inner), p(a0, inner), style);
  }
  return b.build();
}

/** A thrown vial: a small bright box. */
export function buildVial(): BufferGeometry {
  const b = new MeshBuilder();
  b.box(-0.06, -0.08, -0.06, 0.06, 0.08, 0.06, { texture: 'plain', tint: [0.81, 0.78, 0.69], glow: true });
  return b.build();
}

const SHADE_BODY: Style = { texture: 'plain', tint: [0.42, 0.31, 0.64], astral: true };
const SHADE_CORE: Style = { texture: 'plain', tint: [0.73, 0.77, 1], astral: true };
const SHADE_VOID: Style = { texture: 'plain', tint: [0.04, 0.04, 0.05], astral: true };

/**
 * A shade: a tall figure with no feet and too long in the arm, drawn in light. Every face
 * is astral, so without second sight there is nothing to draw at all.
 */
export function buildShade(): { body: BufferGeometry; triangles: number } {
  const b = new MeshBuilder();
  b.loft(ngon(0, 0, 0.06, 0.05, 6), 0.25, ngon(0, 0, 0.22, 0.16, 6), 1.0, SHADE_BODY);
  b.loft(ngon(0, 0, 0.22, 0.16, 6), 1.0, ngon(0, 0.03, 0.17, 0.12, 6), 1.65, SHADE_BODY, SHADE_BODY);
  b.loft(ngon(0, 0.05, 0.1, 0.11, 6), 1.65, ngon(0, 0.08, 0.07, 0.08, 6), 2.0, SHADE_CORE, SHADE_CORE);
  // Where a face should be.
  b.box(-0.05, 1.74, 0.15, 0.05, 1.9, 0.18, SHADE_VOID);
  b.box(-0.3, 0.55, 0.0, -0.22, 1.6, 0.08, SHADE_BODY);
  b.box(0.22, 0.55, 0.0, 0.3, 1.6, 0.08, SHADE_BODY);
  b.box(-0.3, 0.42, 0.0, -0.22, 0.55, 0.3, SHADE_CORE);
  b.box(0.22, 0.42, 0.0, 0.3, 0.55, 0.3, SHADE_CORE);
  return { body: b.build(), triangles: b.triangles };
}
