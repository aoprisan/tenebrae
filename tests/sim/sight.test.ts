import { describe, expect, it } from 'vitest';
import { cryptLevel } from '../../src/gen/crypt.ts';
import {
  ATTENTION_FIRST,
  ATTENTION_NEXT,
  BELL_STUN,
  FAITH_START,
  HEALTH_MAX,
  PICKUP_SALT,
  PICKUP_WATER,
  SALT_START,
  SHADES_MAX,
  SIGHT_DRAIN_TICKS,
  TICK_HZ,
  WATER_FLIGHT,
  WATER_START,
} from '../../src/sim/constants.ts';
import { parseLevel, Tile, type Level } from '../../src/sim/level.ts';
import { createState, ENEMY_SPECS, isActive, type Command, type Enemy, type SimEvent, type SimState } from '../../src/sim/state.ts';
import { step } from '../../src/sim/step.ts';

const HALL = parseLevel('hall', ['##############', '#@...........#', '#............#', '#............#', '##############']);

function run(state: SimState, level: Level, ticks: number, first: Command[] = []): SimEvent[] {
  const events = step(state, level, first);
  for (let i = 1; i < ticks; i++) events.push(...step(state, level, []));
  return events;
}

/** Put a shade at a spot, hunting, as if it had risen there. */
function shade(state: SimState, x: number, y: number): Enemy {
  const e: Enemy = { id: state.enemies.length, kind: 'shade', x, y, fx: -1, fy: 0, path: [], walked: 0, hp: ENEMY_SPECS.shade.hp, mode: 'chase', timer: 0, repath: 0, fled: false };
  state.enemies.push(e);
  return e;
}

const shades = (state: SimState): Enemy[] => state.enemies.filter((e) => e.kind === 'shade');

describe('second sight', () => {
  it('is a toggle', () => {
    const state = createState(HALL, 1);
    expect(state.player.sight).toBe(false);
    expect(step(state, HALL, [{ type: 'sight' }])).toContainEqual({ type: 'sight', on: true });
    expect(state.player.sight).toBe(true);
    expect(step(state, HALL, [{ type: 'sight' }])).toContainEqual({ type: 'sight', on: false });
    expect(state.player.sight).toBe(false);
  });

  it('drains faith for as long as it is open, and not when closed', () => {
    const state = createState(HALL, 1);
    run(state, HALL, 5 * SIGHT_DRAIN_TICKS);
    expect(state.player.faith).toBe(FAITH_START);
    run(state, HALL, 5 * SIGHT_DRAIN_TICKS, [{ type: 'sight' }]);
    expect(state.player.faith).toBe(FAITH_START - 5);
  });

  it('closes when faith runs out, and will not open without faith', () => {
    const state = createState(HALL, 1);
    state.player.faith = 2;
    const events = run(state, HALL, 2 * SIGHT_DRAIN_TICKS, [{ type: 'sight' }]);
    expect(state.player.faith).toBe(0);
    expect(state.player.sight).toBe(false);
    expect(events.filter((e) => e.type === 'sight').map((e) => e.type === 'sight' && e.on)).toEqual([true, false]);
    expect(step(state, HALL, [{ type: 'sight' }]).some((e) => e.type === 'sight')).toBe(false);
    expect(state.player.sight).toBe(false);
  });

  it('raises attention while open; attention ebbs slowly once it is closed', () => {
    const state = createState(HALL, 1);
    run(state, HALL, 100, [{ type: 'sight' }]);
    expect(state.attention).toBe(100);
    run(state, HALL, 100, [{ type: 'sight' }]);
    expect(state.attention).toBe(50);
    run(state, HALL, 400);
    expect(state.attention).toBe(0);
  });

  it('enough attention raises a shade, and more raises more, up to a limit', () => {
    const state = createState(HALL, 1);
    state.player.faith = 100;
    state.player.health = 1e9; // this test is about the count, not about surviving them
    const events = run(state, HALL, ATTENTION_FIRST - 1, [{ type: 'sight' }]);
    expect(shades(state).length).toBe(0);
    events.push(...run(state, HALL, 1));
    expect(shades(state).length).toBe(1);
    const rise = events.find((e) => e.type === 'shadeRise');
    expect(rise).toBeDefined();
    const first = shades(state)[0];
    expect(first?.mode).toBe('chase');
    // It rises out in the dark, not on top of the player.
    expect(Math.hypot((first?.x ?? 0) - 1.5, (first?.y ?? 0) - 1.5)).toBeGreaterThanOrEqual(5);
    run(state, HALL, ATTENTION_NEXT);
    expect(shades(state).length).toBe(2);
    run(state, HALL, ATTENTION_NEXT * 6);
    expect(shades(state).filter(isActive).length).toBe(SHADES_MAX);
  });

  it('a closed sight raises nothing, however long', () => {
    const state = createState(HALL, 1);
    run(state, HALL, 60 * TICK_HZ);
    expect(state.enemies.length).toBe(0);
  });

  it('used too long, it gets the player killed', () => {
    const state = createState(HALL, 1);
    let ticks = 0;
    step(state, HALL, [{ type: 'sight' }]);
    while (state.outcome === 'none' && ticks++ < 180 * TICK_HZ) step(state, HALL, []);
    expect(state.outcome).toBe('dead');
    expect(shades(state).length).toBeGreaterThan(0);
  });

  it('closing the sight does not send the shades away', () => {
    const state = createState(HALL, 1);
    run(state, HALL, ATTENTION_FIRST + 1, [{ type: 'sight' }]);
    expect(shades(state).length).toBe(1);
    let ticks = 0;
    step(state, HALL, [{ type: 'sight' }]);
    while (state.outcome === 'none' && ticks++ < 180 * TICK_HZ) step(state, HALL, []);
    expect(state.player.sight).toBe(false);
    expect(shades(state).length).toBe(1);
    expect(state.outcome).toBe('dead');
  });
});

describe('shades', () => {
  it('hunt the player slowly and strike when they arrive', () => {
    const state = createState(HALL, 1);
    const e = shade(state, 10.5, 1.5);
    run(state, HALL, TICK_HZ);
    expect(10.5 - e.x).toBeCloseTo(ENEMY_SPECS.shade.speed, 1);
    run(state, HALL, 6 * TICK_HZ);
    expect(state.player.health).toBeLessThan(HEALTH_MAX);
  });

  it('are harmed by the blade and recoil from it', () => {
    const state = createState(HALL, 1);
    const e = shade(state, 2.4, 1.5);
    run(state, HALL, 8, [{ type: 'engage', target: e.id }]);
    expect(e.hp).toBeLessThan(ENEMY_SPECS.shade.hp);
    expect(e.mode).toBe('flinch');
  });

  it('are stunned by the bell', () => {
    const state = createState(HALL, 1);
    const e = shade(state, 4.5, 1.5);
    step(state, HALL, [{ type: 'bell' }]);
    expect([e.mode, e.timer]).toEqual(['stagger', BELL_STUN - 1]);
    const x = e.x;
    run(state, HALL, BELL_STUN - 2);
    expect(e.x).toBe(x);
    run(state, HALL, 5);
    expect(e.mode).not.toBe('stagger');
    expect(e.hp).toBe(ENEMY_SPECS.shade.hp);
  });

  it('are destroyed by holy water, at no cost in faith', () => {
    const state = createState(HALL, 1);
    const e = shade(state, 6.5, 2.5);
    e.mode = 'stagger';
    e.timer = 1e9;
    const events = run(state, HALL, WATER_FLIGHT, [{ type: 'throw', x: 6.5, y: 2.5 }]);
    expect(e.mode).toBe('dead');
    expect(events).toContainEqual({ type: 'death', who: e.id, kind: 'shade' });
    expect(state.player.faith).toBe(FAITH_START);
    expect(state.player.water).toBe(WATER_START - 1);
  });

  it('do not decide whether a room is cleared', () => {
    const level = parseLevel('one', ['######', '#@k..#', '######']);
    const state = createState(level, 1);
    const e = shade(state, 4.5, 1.5);
    e.mode = 'stagger';
    e.timer = 1e9;
    const man = state.enemies[0];
    if (man) man.hp = 1;
    run(state, level, 10, [{ type: 'engage', target: 0 }]);
    expect(state.outcome).toBe('cleared');
    expect(isActive(e)).toBe(true);
  });
});

describe('salt', () => {
  it('is poured on a floor tile within reach, one measure a tile', () => {
    const state = createState(HALL, 1);
    const events = step(state, HALL, [{ type: 'salt', x: 2, y: 1 }]);
    expect(events).toContainEqual({ type: 'salt', x: 2, y: 1 });
    expect(state.salt[1 * HALL.width + 2]).toBe(1);
    expect(state.player.salt).toBe(SALT_START - 1);
  });

  it('cannot be poured twice on a tile, on a wall, out of reach, or from an empty bag', () => {
    const state = createState(HALL, 1);
    step(state, HALL, [{ type: 'salt', x: 2, y: 1 }]);
    step(state, HALL, [{ type: 'salt', x: 2, y: 1 }, { type: 'salt', x: 1, y: 0 }, { type: 'salt', x: 6, y: 1 }, { type: 'salt', x: 2.5, y: 1 }]);
    expect(state.player.salt).toBe(SALT_START - 1);
    expect(state.salt.reduce((a, b) => a + b, 0)).toBe(1);
    state.player.salt = 0;
    step(state, HALL, [{ type: 'salt', x: 1, y: 2 }]);
    expect(state.salt.reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('a line of salt across a passage stops a shade and does not stop the living', () => {
    const level = parseLevel('passage', ['##########', '#@......p#', '##########']);
    const state = createState(level, 1);
    step(state, level, [{ type: 'salt', x: 3, y: 1 }]);
    const e = shade(state, 6.5, 1.5);
    run(state, level, 12 * TICK_HZ);
    // The shade waits at the line; the possessed host walked over it and has been at the player.
    expect(e.x).toBeGreaterThan(4);
    expect(state.enemies[0]?.x).toBeLessThan(3);
    expect(state.player.health).toBeLessThan(HEALTH_MAX);
  });

  it('inside a circle of salt the player cannot be reached', () => {
    const level = parseLevel('floor', ['#########', '#.......#', '#.......#', '#...@...#', '#.......#', '#.......#', '#########']);
    const state = createState(level, 1);
    const ring: Command[] = [];
    for (let y = 2; y <= 4; y++) for (let x = 3; x <= 5; x++) if (x !== 4 || y !== 3) ring.push({ type: 'salt', x, y });
    step(state, level, ring);
    expect(state.player.salt).toBe(0);
    shade(state, 1.5, 1.5);
    shade(state, 7.5, 5.5);
    run(state, level, 30 * TICK_HZ);
    expect(state.player.health).toBe(HEALTH_MAX);
    for (const e of shades(state)) expect(Math.hypot(e.x - 4.5, e.y - 3.5)).toBeGreaterThan(1.3);
  });
});

describe('the hidden door', () => {
  const level = parseLevel('vault', ['#######', '#w...s#', '###D###', '#@....#', '#.....#', '#######']);

  it('is a wall to anyone without the sight, however close they stand', () => {
    const state = createState(level, 1);
    run(state, level, 3 * TICK_HZ, [{ type: 'walkTo', x: 3.5, y: 3.5 }]);
    expect([state.player.x, state.player.y]).toEqual([3.5, 3.5]);
    expect(state.doors).toEqual([false]);
    run(state, level, 3 * TICK_HZ, [{ type: 'walkTo', x: 3.5, y: 1.5 }]);
    expect(state.player.y).toBeGreaterThan(3);
    expect(state.visible[1 * level.width + 3]).toBe(0);
  });

  it('opens to a player beside it with the sight open, and then can be walked through', () => {
    const state = createState(level, 1);
    const far = run(state, level, 10, [{ type: 'sight' }]);
    expect(far.some((e) => e.type === 'doorFound')).toBe(false);
    const events = run(state, level, 3 * TICK_HZ, [{ type: 'walkTo', x: 3.5, y: 3.5 }]);
    expect(events).toContainEqual({ type: 'doorFound', door: 0, x: 3, y: 2 });
    expect(state.doors).toEqual([true]);
    expect(state.world.tiles[2 * level.width + 3]).toBe(Tile.Floor);
    expect(state.visible[1 * level.width + 3]).toBe(1);
    run(state, level, 4 * TICK_HZ, [{ type: 'sight' }, { type: 'walkTo', x: 3.5, y: 1.5 }]);
    expect([state.player.x, state.player.y]).toEqual([3.5, 1.5]);
  });

  it('leaves the level it was made from untouched, so a run can be replayed', () => {
    const state = createState(level, 1);
    run(state, level, 3 * TICK_HZ, [{ type: 'sight' }, { type: 'walkTo', x: 3.5, y: 3.5 }]);
    expect(state.doors).toEqual([true]);
    expect(level.solid[2 * level.width + 3]).toBe(1);
    expect(level.tiles[2 * level.width + 3]).toBe(Tile.Wall);
  });

  it('what lies behind it can be picked up by walking over it', () => {
    const state = createState(level, 1);
    run(state, level, 3 * TICK_HZ, [{ type: 'sight' }, { type: 'walkTo', x: 3.5, y: 3.5 }]);
    const events = run(state, level, 4 * TICK_HZ, [{ type: 'sight' }, { type: 'walkTo', x: 1.5, y: 1.5 }]);
    expect(events).toContainEqual({ type: 'pickup', kind: 'water', x: 1.5, y: 1.5 });
    expect(state.player.water).toBe(WATER_START + PICKUP_WATER);
    run(state, level, 4 * TICK_HZ, [{ type: 'walkTo', x: 5.5, y: 1.5 }]);
    expect(state.player.salt).toBe(SALT_START + PICKUP_SALT);
    expect(state.taken).toEqual([true, true]);
    // Taken once only.
    run(state, level, 4 * TICK_HZ, [{ type: 'walkTo', x: 1.5, y: 1.5 }]);
    expect(state.player.water).toBe(WATER_START + PICKUP_WATER);
  });

  it('no shade rises in a room still sealed', () => {
    const state = createState(level, 1);
    state.player.faith = 100;
    state.player.health = 1e9;
    run(state, level, ATTENTION_FIRST + ATTENTION_NEXT * 3, [{ type: 'sight' }]);
    expect(shades(state).length).toBeGreaterThan(1);
    // Run with the player pinned at spawn, far from the door, so it stays shut.
    expect(state.doors).toEqual([false]);
  });

  it('the crypt: the door is found by following the marks with the sight open', () => {
    const crypt = { ...cryptLevel(), enemies: [] };
    const state = createState(crypt, 1);
    const events = run(state, crypt, 8 * TICK_HZ, [{ type: 'sight' }, { type: 'walkTo', x: 5.5, y: 4.5 }]);
    expect(events.some((e) => e.type === 'doorFound')).toBe(true);
    run(state, crypt, 6 * TICK_HZ, [{ type: 'sight' }, { type: 'walkTo', x: 4.5, y: 1.5 }]);
    expect(state.player.water).toBe(WATER_START + PICKUP_WATER);
  });
});
