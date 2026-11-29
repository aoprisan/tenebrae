import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS } from '../../src/sim/constants.ts';
import { parseLevel } from '../../src/sim/level.ts';
import { astar, findPath, segmentClear } from '../../src/sim/path.ts';

const OPEN = parseLevel('open', ['#######', '#@....#', '#.....#', '#.....#', '#######']);
const WALLED = parseLevel('walled', ['#######', '#@.#..#', '#..#..#', '#.....#', '#######']);
const SPLIT = parseLevel('split', ['#######', '#@.#..#', '#..#..#', '#######']);

function length(path: number[], sx: number, sy: number): number {
  let total = 0;
  let x = sx;
  let y = sy;
  for (let i = 0; i < path.length; i += 2) {
    total += Math.hypot((path[i] ?? 0) - x, (path[i + 1] ?? 0) - y);
    x = path[i] ?? 0;
    y = path[i + 1] ?? 0;
  }
  return total;
}

describe('pathfinding', () => {
  it('walks straight to a point in open floor', () => {
    expect(findPath(OPEN, 1.5, 1.5, 4.5, 3.5)).toEqual([4.5, 3.5]);
  });

  it('A* finds the shortest tile route round a wall', () => {
    const tiles = astar(WALLED, 1, 1, 5, 1);
    expect(tiles).not.toBeNull();
    // Down two, across, up two: no shorter way exists.
    expect(tiles?.length).toBe(7);
    expect(astar(SPLIT, 1, 1, 5, 1)).toBeNull();
  });

  it('routes round a wall without clipping it', () => {
    const path = findPath(WALLED, 1.5, 1.5, 5.5, 1.5);
    expect(path.slice(-2)).toEqual([5.5, 1.5]);
    let x = 1.5;
    let y = 1.5;
    for (let i = 0; i < path.length; i += 2) {
      expect(segmentClear(WALLED, x, y, path[i] ?? 0, path[i + 1] ?? 0)).toBe(true);
      x = path[i] ?? 0;
      y = path[i + 1] ?? 0;
    }
    // String-pulling beats the tile-centre route (2 + 4 + 2 = 8 m).
    expect(length(path, 1.5, 1.5)).toBeLessThan(8);
  });

  it('does not cut the corner of a wall', () => {
    const level = parseLevel('corner', ['####', '#@##', '#..#', '####']);
    // (1,1) to (2,2) is diagonal past the wall at (2,1): the route must go via (1,2).
    expect(astar(level, 1, 1, 2, 2)?.length).toBe(3);
    expect(segmentClear(level, 1.5, 1.5, 2.5, 2.5)).toBe(false);
  });

  it('ends on the nearest reachable tile when the tap is on something solid', () => {
    const path = findPath(OPEN, 1.5, 1.5, 6.5, 2.5);
    const [x, y] = path.slice(-2);
    expect(x).toBeCloseTo(6 - PLAYER_RADIUS, 4);
    expect(y).toBe(2.5);
  });

  it('ends on the nearest reachable tile when the tap is walled off', () => {
    const path = findPath(SPLIT, 1.5, 1.5, 5.5, 1.5);
    expect(path.slice(-2)[0]).toBeLessThan(3);
  });

  it('keeps the end point clear of the walls of its tile', () => {
    const [x, y] = findPath(OPEN, 3.5, 2.5, 1.02, 1.01).slice(-2);
    expect(x).toBeCloseTo(1 + PLAYER_RADIUS, 4);
    expect(y).toBeCloseTo(1 + PLAYER_RADIUS, 4);
  });

  it('is deterministic', () => {
    expect(findPath(WALLED, 1.5, 1.5, 5.2, 1.7)).toEqual(findPath(WALLED, 1.5, 1.5, 5.2, 1.7));
  });
});
