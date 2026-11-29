import { describe, expect, it } from 'vitest';
import { cryptLevel } from '../../src/gen/crypt.ts';
import { parseLevel, type Level } from '../../src/sim/level.ts';
import { computeVisibility, rayClear } from '../../src/sim/los.ts';

function sight(level: Level, x: number, y: number): (tx: number, ty: number) => boolean {
  const out = new Uint8Array(level.width * level.height);
  computeVisibility(level, x, y, out);
  return (tx, ty) => out[ty * level.width + tx] === 1;
}

describe('line of sight', () => {
  const level = parseLevel('t', ['#########', '#.......#', '#@..P...#', '#.......#', '#...T...#', '#########']);

  it('sees open floor and the walls that bound it', () => {
    const sees = sight(level, 1.5, 2.5);
    expect(sees(1, 2)).toBe(true);
    expect(sees(3, 3)).toBe(true);
    expect(sees(0, 2)).toBe(true);
    expect(sees(3, 0)).toBe(true);
  });

  it('a pillar hides what is behind it but is itself seen', () => {
    const sees = sight(level, 1.5, 2.5);
    expect(sees(4, 2)).toBe(true);
    expect(sees(5, 2)).toBe(false);
    expect(sees(7, 2)).toBe(false);
  });

  it('low furniture does not block sight', () => {
    const sees = sight(level, 4.5, 3.5);
    expect(sees(4, 4)).toBe(true);
    expect(rayClear(level, 4.5, 3.5, 4.5, 4.9)).toBe(true);
    expect(sight(level, 1.5, 4.5)(7, 4)).toBe(true);
  });

  it('walls block sight between rooms', () => {
    const two = parseLevel('two', ['#######', '#@.#..#', '#..#..#', '#######']);
    const sees = sight(two, 1.5, 1.5);
    expect(sees(3, 1)).toBe(true);
    expect(sees(4, 1)).toBe(false);
    expect(sees(5, 2)).toBe(false);
  });

  it('is symmetric between open tile centres in the crypt', () => {
    const crypt = cryptLevel();
    for (const [ax, ay, bx, by] of [
      [2.5, 9.5, 13.5, 9.5],
      [2.5, 9.5, 8.5, 5.5],
      [3.5, 6.5, 5.5, 6.5],
      [3.5, 12.5, 13.5, 4.5],
    ] as const) {
      expect(rayClear(crypt, ax, ay, bx, by)).toBe(rayClear(crypt, bx, by, ax, ay));
    }
  });

  it('from the foot of the crypt stair the first pillar hides the tomb', () => {
    const sees = sight(cryptLevel(), 2.5, 9.5);
    expect(sees(4, 9)).toBe(true);
    expect(sees(7, 9)).toBe(false);
    expect(sees(7, 4)).toBe(true);
  });
});
