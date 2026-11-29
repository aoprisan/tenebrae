import { PLAYER_RADIUS } from './constants.ts';
import { isSolid, type Level } from './level.ts';

const SQRT2 = Math.SQRT2;
// Offsets in a fixed order so ties always resolve the same way.
const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
];

/** True if a square of half-width `r` centred on (x, y) touches no solid tile. */
export function isClear(level: Level, x: number, y: number, r: number = PLAYER_RADIUS): boolean {
  const x0 = Math.floor(x - r);
  const x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r);
  const y1 = Math.floor(y + r);
  return !isSolid(level, x0, y0) && !isSolid(level, x1, y0) && !isSolid(level, x0, y1) && !isSolid(level, x1, y1);
}

/** True if the player can walk the straight segment without clipping a solid tile. */
export function segmentClear(level: Level, x0: number, y0: number, x1: number, y1: number): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.sqrt(dx * dx + dy * dy) / 0.1));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (!isClear(level, x0 + dx * t, y0 + dy * t)) return false;
  }
  return true;
}

function canStep(level: Level, x: number, y: number, dx: number, dy: number): boolean {
  if (isSolid(level, x + dx, y + dy)) return false;
  // No cutting corners: a diagonal needs both orthogonal neighbours open.
  return dx === 0 || dy === 0 || (!isSolid(level, x + dx, y) && !isSolid(level, x, y + dy));
}

/** Tiles reachable from the start tile, as a 0/1 grid. */
export function reachable(level: Level, sx: number, sy: number): Uint8Array {
  const { width, height } = level;
  const seen = new Uint8Array(width * height);
  if (isSolid(level, sx, sy)) return seen;
  const queue = [sy * width + sx];
  seen[sy * width + sx] = 1;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head] ?? 0;
    const x = i % width;
    const y = (i - x) / width;
    for (const [dx, dy] of NEIGHBOURS) {
      const j = (y + dy) * width + x + dx;
      if (canStep(level, x, y, dx, dy) && seen[j] === 0) {
        seen[j] = 1;
        queue.push(j);
      }
    }
  }
  return seen;
}

/** A* over tiles, 8-connected. Returns tile indices from start to goal inclusive, or null. */
export function astar(level: Level, sx: number, sy: number, gx: number, gy: number): number[] | null {
  const { width, height } = level;
  const n = width * height;
  const start = sy * width + sx;
  const goal = gy * width + gx;
  if (isSolid(level, sx, sy) || isSolid(level, gx, gy)) return null;
  const g = new Float64Array(n).fill(Infinity);
  const f = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const state = new Uint8Array(n); // 0 unseen, 1 open, 2 closed
  const h = (i: number): number => {
    const dx = Math.abs((i % width) - gx);
    const dy = Math.abs(Math.floor(i / width) - gy);
    return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
  };
  g[start] = 0;
  f[start] = h(start);
  state[start] = 1;
  const open = [start];
  while (open.length > 0) {
    // The grids are small; a linear scan keeps tie-breaking explicit (lowest f, then lowest index).
    let best = 0;
    for (let k = 1; k < open.length; k++) {
      const a = open[k] ?? 0;
      const b = open[best] ?? 0;
      const fa = f[a] ?? Infinity;
      const fb = f[b] ?? Infinity;
      if (fa < fb || (fa === fb && a < b)) best = k;
    }
    const cur = open[best] ?? 0;
    open[best] = open[open.length - 1] ?? 0;
    open.pop();
    if (cur === goal) {
      const path = [cur];
      for (let p = from[cur] ?? -1; p >= 0; p = from[p] ?? -1) path.push(p);
      return path.reverse();
    }
    state[cur] = 2;
    const x = cur % width;
    const y = (cur - x) / width;
    for (const [dx, dy] of NEIGHBOURS) {
      if (!canStep(level, x, y, dx, dy)) continue;
      const j = (y + dy) * width + x + dx;
      if (state[j] === 2) continue;
      const cost = (g[cur] ?? Infinity) + (dx !== 0 && dy !== 0 ? SQRT2 : 1);
      if (cost < (g[j] ?? Infinity)) {
        g[j] = cost;
        f[j] = cost + h(j);
        from[j] = cur;
        if (state[j] === 0) {
          state[j] = 1;
          open.push(j);
        }
      }
    }
  }
  return null;
}

/**
 * Route from a position to a tapped point. If the point is on a solid or unreachable tile,
 * the route ends on the reachable tile nearest to it. Returns waypoints as a flat
 * [x0, y0, x1, y1, ...] list that excludes the start; empty if there is nowhere to go.
 */
export function findPath(level: Level, sx: number, sy: number, tx: number, ty: number): number[] {
  const { width } = level;
  const stx = Math.floor(sx);
  const sty = Math.floor(sy);
  const seen = reachable(level, stx, sty);
  let goal = -1;
  let bestD = Infinity;
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] === 0) continue;
    const cx = (i % width) + 0.5;
    const cy = Math.floor(i / width) + 0.5;
    const d = (cx - tx) * (cx - tx) + (cy - ty) * (cy - ty);
    if (d < bestD) {
      bestD = d;
      goal = i;
    }
  }
  if (goal < 0) return [];
  const gx = goal % width;
  const gy = (goal - gx) / width;
  const tiles = astar(level, stx, sty, gx, gy);
  if (!tiles) return [];

  // End as close to the tap as the goal tile allows while keeping clearance.
  const r = PLAYER_RADIUS + 1e-6;
  const ex = Math.min(Math.max(tx, gx + r), gx + 1 - r);
  const ey = Math.min(Math.max(ty, gy + r), gy + 1 - r);

  const px = [sx];
  const py = [sy];
  for (let k = 1; k < tiles.length; k++) {
    const t = tiles[k] ?? 0;
    px.push((t % width) + 0.5);
    py.push(Math.floor(t / width) + 0.5);
  }
  px.push(ex);
  py.push(ey);

  // String-pull: from each point, skip ahead to the furthest one in a clear straight line.
  const out: number[] = [];
  let i = 0;
  const last = px.length - 1;
  while (i < last) {
    let j = last;
    while (j > i + 1 && !segmentClear(level, px[i] ?? 0, py[i] ?? 0, px[j] ?? 0, py[j] ?? 0)) j--;
    out.push(px[j] ?? 0, py[j] ?? 0);
    i = j;
  }
  return out;
}
