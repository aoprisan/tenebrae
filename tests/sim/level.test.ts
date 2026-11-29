import { describe, expect, it } from 'vitest';
import { cryptLevel } from '../../src/gen/crypt.ts';
import { isOpaque, isSolid, parseLevel, Tile, tileAt } from '../../src/sim/level.ts';
import { isClear, reachable } from '../../src/sim/path.ts';

describe('level', () => {
  it('parses tiles, props, recesses and lights from the map', () => {
    const level = parseLevel('t', ['#####', '#nn##', '#@.c#', 'SS.P#', '#TT.#', '#####']);
    expect([level.width, level.height]).toEqual([5, 6]);
    expect(level.spawn).toEqual({ x: 1.5, y: 2.5 });
    expect(tileAt(level, 1, 1)).toBe(Tile.Niche);
    expect(level.recesses).toEqual([
      { kind: 'niche', x: 1, y: 1, w: 2, h: 1, face: 'py' },
      { kind: 'stair', x: 0, y: 3, w: 2, h: 1, face: 'px' },
    ]);
    expect(level.props).toContainEqual({ kind: 'tomb', x: 2, y: 4.5, w: 2, d: 1 });
    expect(level.lights).toEqual([{ id: 0, x: 3.5, y: 2.5, height: 1.45 }]);
  });

  it('makes walls and pillars block sight, and low furniture block only movement', () => {
    const level = parseLevel('t', ['#####', '#@PT#', '#####']);
    expect([isSolid(level, 2, 1), isOpaque(level, 2, 1)]).toEqual([true, true]);
    expect([isSolid(level, 3, 1), isOpaque(level, 3, 1)]).toEqual([true, false]);
    expect([isSolid(level, 1, 1), isOpaque(level, 1, 1)]).toEqual([false, false]);
  });

  it('treats everything outside the map as solid, opaque wall', () => {
    const level = cryptLevel();
    expect(tileAt(level, -1, 3)).toBe(Tile.Wall);
    expect(isSolid(level, 99, 99)).toBe(true);
    expect(isOpaque(level, 0, -1)).toBe(true);
  });

  it('rejects ragged maps, unknown tiles and maps without a spawn', () => {
    expect(() => parseLevel('t', ['###', '#@'])).toThrow(/length/);
    expect(() => parseLevel('t', ['#?#', '#@#'])).toThrow(/unknown tile/);
    expect(() => parseLevel('t', ['###', '#.#'])).toThrow(/no spawn/);
  });

  it('the crypt: spawn is clear and every open floor tile can be walked to', () => {
    const level = cryptLevel();
    expect(isClear(level, level.spawn.x, level.spawn.y)).toBe(true);
    const seen = reachable(level, Math.floor(level.spawn.x), Math.floor(level.spawn.y));
    for (let i = 0; i < seen.length; i++) {
      if (level.solid[i] === 0) expect(seen[i], `tile ${i % level.width},${Math.floor(i / level.width)}`).toBe(1);
    }
    expect(level.lights.length).toBe(2);
    expect(level.recesses.filter((r) => r.kind === 'niche').length).toBe(4);
  });
});
