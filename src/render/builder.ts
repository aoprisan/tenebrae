import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { Facing } from '../sim/level.ts';
import { textureLayer, type TextureKind } from '../gen/textures.ts';

export type Rgb = readonly [number, number, number];
export type Vec3 = readonly [number, number, number];
export type Vec2 = readonly [number, number];

/**
 * How a face is surfaced. `glow` faces ignore lighting and show `tint` wherever they are in
 * line of sight. `astral` faces glow too, but exist only while second sight is open.
 */
export interface Style {
  texture: TextureKind;
  tint: Rgb;
  glow?: boolean;
  astral?: boolean;
}

/** One generated texture spans this many metres. */
const TEXTURE_METRES = 2;
const BLACK: Style = { texture: 'plain', tint: [0, 0, 0] };

/** Unlit black: the cut plane where the camera slices through masonry. */
export const CUT = BLACK;

const TURN: Record<Facing, Vec2> = { py: [1, 0], px: [0, 1], ny: [-1, 0], nx: [0, -1] };

/**
 * Accumulates flat-shaded triangles for one draw call.
 * Pieces are authored in a local frame whose +z is "front"; `setFrame` places that frame
 * in the level, rotated by quarter turns.
 */
export class MeshBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  private layers: number[] = [];
  private tints: number[] = [];
  private glows: number[] = [];
  private ox = 0;
  private oz = 0;
  private cos = 1;
  private sin = 0;

  get triangles(): number {
    return this.positions.length / 9;
  }

  /** Place the local origin at world (ox, oz) with local +z pointing along `face`. */
  setFrame(ox: number, oz: number, face: Facing = 'py'): void {
    this.ox = ox;
    this.oz = oz;
    [this.cos, this.sin] = TURN[face];
  }

  private vertex(p: Vec3, n: Vec3, style: Style, shade: number): void {
    const { cos: c, sin: s } = this;
    this.positions.push(this.ox + p[0] * c + p[2] * s, p[1], this.oz - p[0] * s + p[2] * c);
    this.normals.push(n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c);
    // Project the texture along the face's dominant axis so it tiles in metres.
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);
    if (ay >= ax && ay >= az) this.uvs.push(p[0] / TEXTURE_METRES, p[2] / TEXTURE_METRES);
    else if (ax >= az) this.uvs.push(p[2] / TEXTURE_METRES, p[1] / TEXTURE_METRES);
    else this.uvs.push(p[0] / TEXTURE_METRES, p[1] / TEXTURE_METRES);
    this.layers.push(textureLayer(style.texture));
    this.tints.push(style.tint[0] * shade, style.tint[1] * shade, style.tint[2] * shade);
    this.glows.push(style.astral ? 2 : style.glow ? 1 : 0);
  }

  /** Triangle, counter-clockwise seen from outside. */
  tri(a: Vec3, b: Vec3, c: Vec3, style: Style, shades: readonly [number, number, number] = [1, 1, 1]): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const n: Vec3 = [nx, ny, nz];
    this.vertex(a, n, style, shades[0]);
    this.vertex(b, n, style, shades[1]);
    this.vertex(c, n, style, shades[2]);
  }

  /** Quad, counter-clockwise seen from outside. `shades` darkens each corner's tint. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, style: Style, shades: readonly [number, number, number, number] = [1, 1, 1, 1]): void {
    this.tri(a, b, c, style, [shades[0], shades[1], shades[2]]);
    this.tri(a, c, d, style, [shades[0], shades[2], shades[3]]);
  }

  /**
   * Axis-aligned box without a bottom. `top` overrides the style of the top face;
   * pass `CUT` where the box runs up out of the lit volume.
   */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, style: Style, top: Style = style): void {
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], style);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], style);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], style);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], style);
  }

  /**
   * Skin between two polygons at heights y0 and y1. Both list (x, z) points in the same order,
   * turning from +x towards +z. `top` caps the upper polygon; omit it where another piece covers it.
   */
  loft(bottom: readonly Vec2[], y0: number, upper: readonly Vec2[], y1: number, style: Style, top?: Style): void {
    const n = bottom.length;
    const at = (poly: readonly Vec2[], i: number, y: number): Vec3 => {
      const p = poly[i % n] ?? [0, 0];
      return [p[0], y, p[1]];
    };
    for (let i = 0; i < n; i++) {
      this.quad(at(bottom, i + 1, y0), at(bottom, i, y0), at(upper, i, y1), at(upper, i + 1, y1), style);
    }
    if (top) for (let i = 1; i < n - 1; i++) this.tri(at(upper, 0, y1), at(upper, i + 1, y1), at(upper, i, y1), top);
  }

  /** A flat bar from (x0, z0) to (x1, z1) at height y, `width` wide, visible from both sides. */
  strip(x0: number, z0: number, x1: number, z1: number, y: number, width: number, style: Style): void {
    const len = Math.hypot(x1 - x0, z1 - z0) || 1;
    const px = (-(z1 - z0) / len) * (width / 2);
    const pz = ((x1 - x0) / len) * (width / 2);
    const a: Vec3 = [x0 + px, y, z0 + pz];
    const b: Vec3 = [x1 + px, y, z1 + pz];
    const c: Vec3 = [x1 - px, y, z1 - pz];
    const d: Vec3 = [x0 - px, y, z0 - pz];
    this.quad(a, b, c, d, style);
    this.quad(d, c, b, a, style);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('layer', new Float32BufferAttribute(this.layers, 1));
    g.setAttribute('tint', new Float32BufferAttribute(this.tints, 3));
    g.setAttribute('glow', new Float32BufferAttribute(this.glows, 1));
    return g;
  }
}

/** Regular polygon as (x, z) points, turning from +x towards +z. */
export function ngon(cx: number, cz: number, rx: number, rz: number, sides: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = ((i + 0.5) / sides) * Math.PI * 2;
    out.push([cx + Math.cos(a) * rx, cz + Math.sin(a) * rz]);
  }
  return out;
}
