import { isOpaque, type Level } from './level.ts';

/**
 * Walk the grid from (x0, y0) to (x1, y1). True if no opaque tile lies strictly
 * between the start tile and the target tile; the target itself may be opaque.
 */
export function rayClear(level: Level, x0: number, y0: number, x1: number, y1: number): boolean {
  let tx = Math.floor(x0);
  let ty = Math.floor(y0);
  const ex = Math.floor(x1);
  const ey = Math.floor(y1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const invX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const invY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let nextX = dx !== 0 ? (dx > 0 ? tx + 1 - x0 : x0 - tx) * invX : Infinity;
  let nextY = dy !== 0 ? (dy > 0 ? ty + 1 - y0 : y0 - ty) * invY : Infinity;
  // Bounded by the number of tile boundaries the segment can cross.
  for (let guard = Math.abs(ex - tx) + Math.abs(ey - ty); guard > 0; guard--) {
    if (nextX < nextY) {
      tx += stepX;
      nextX += invX;
    } else {
      ty += stepY;
      nextY += invY;
    }
    if (tx === ex && ty === ey) return true;
    if (isOpaque(level, tx, ty)) return false;
  }
  return true;
}

const INSET = 0.35;
const SAMPLES: readonly (readonly [number, number])[] = [
  [0, 0],
  [-INSET, -INSET],
  [INSET, -INSET],
  [-INSET, INSET],
  [INSET, INSET],
];

/**
 * Line of sight from an eye position to every tile, written to `out` as 0 or 1.
 * A tile is seen if a clear ray reaches its centre or any of four inset points.
 * Render passes this grid to the shader so walls occlude the lantern (PLAN.md section 5).
 */
export function computeVisibility(level: Level, ex: number, ey: number, out: Uint8Array): void {
  const { width, height } = level;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let seen = 0;
      for (const [ox, oy] of SAMPLES) {
        if (rayClear(level, ex, ey, x + 0.5 + ox, y + 0.5 + oy)) {
          seen = 1;
          break;
        }
      }
      out[y * width + x] = seen;
    }
  }
}
