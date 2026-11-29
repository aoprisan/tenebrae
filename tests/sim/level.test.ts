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

  it('open floor that only a hidden door leads to is secret', () => {
    const level = parseLevel('t', ['#######', '#w.#..#', '###D###', '#@...s#', '#######']);
    expect(level.doors).toEqual([{ x: 3, y: 2 }]);
    expect([isSolid(level, 3, 2), isOpaque(level, 3, 2)]).toEqual([true, true]);
    const secret = (x: number, y: number): number => level.secret[y * level.width + x] ?? -1;
    // Both rooms above the door are walled from each other and from the spawn; only the
    // tiles the door touches belong to it.
    expect([secret(1, 3), secret(5, 3)]).toEqual([0, 0]);
    expect(level.pickups).toEqual([
      { kind: 'water', x: 1.5, y: 1.5 },
      { kind: 'salt', x: 5.5, y: 3.5 },
    ]);
    const behind = parseLevel('t', ['#####', '#.*.#', '##D##', '#@..#', '#####']);
    expect([1, 2, 3].map((x) => behind.secret[1 * behind.width + x])).toEqual([1, 1, 1]);
    expect(behind.marks).toEqual([{ x: 2, y: 1 }]);
    expect(behind.secret[3 * behind.width + 2]).toBe(0);
  });

  it('the crypt hides a reliquary behind the north wall', () => {
    const level = cryptLevel();
    expect(level.doors).toEqual([{ x: 5, y: 3 }]);
    expect(level.secret.filter((v) => v === 1).length).toBe(6);
    expect(level.pickups.map((q) => q.kind)).toEqual(['water', 'salt']);
    expect(level.marks.length).toBe(3);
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
      if (level.solid[i] === 0 && level.secret[i] === 0) expect(seen[i], `tile ${i % level.width},${Math.floor(i / level.width)}`).toBe(1);
    }
    expect(level.lights.length).toBe(2);
    expect(level.recesses.filter((r) => r.kind === 'niche').length).toBe(4);
  });
});
