import { describe, expect, it } from 'vitest';
import { cryptLevel } from '../../src/gen/crypt.ts';
import { STRIDE, TICK_HZ, WALK_SPEED } from '../../src/sim/constants.ts';
import { parseLevel, type Level } from '../../src/sim/level.ts';
import { isClear } from '../../src/sim/path.ts';
import { createState, hashState, type LoggedCommand, type SimEvent } from '../../src/sim/state.ts';
import { replay, step } from '../../src/sim/step.ts';

const HALL = parseLevel('hall', ['############', '#@.........#', '############']);
/** The crypt with nobody in it, for rules that are about walking. */
const emptyCrypt = (): Level => ({ ...cryptLevel(), enemies: [] });

describe('simulation', () => {
  it('starts at the spawn, standing still, seeing its own tile', () => {
    const level = cryptLevel();
    const state = createState(level, 1);
    expect([state.player.x, state.player.y]).toEqual([level.spawn.x, level.spawn.y]);
    expect(state.player.moving).toBe(false);
    expect(state.visible[9 * level.width + 2]).toBe(1);
  });

  it('walks at walking pace and stops on the target', () => {
    const state = createState(HALL, 1);
    step(state, HALL, [{ type: 'walkTo', x: 9.5, y: 1.5 }]);
    expect(state.player.moving).toBe(true);
    for (let i = 1; i < TICK_HZ; i++) step(state, HALL, []);
    expect(state.player.x).toBeCloseTo(1.5 + WALK_SPEED, 6);
    for (let i = 0; i < 4 * TICK_HZ; i++) step(state, HALL, []);
    expect([state.player.x, state.player.y]).toEqual([9.5, 1.5]);
    expect(state.player.moving).toBe(false);
  });

  it('faces the way it walks', () => {
    const state = createState(HALL, 1);
    step(state, HALL, [{ type: 'walkTo', x: 9.5, y: 1.5 }]);
    expect([state.player.fx, state.player.fy]).toEqual([1, 0]);
    step(state, HALL, [{ type: 'walkTo', x: 1.5, y: 1.5 }]);
    expect([state.player.fx, state.player.fy]).toEqual([-1, 0]);
  });

  it('emits one footstep per stride and none while standing', () => {
    const state = createState(HALL, 1);
    const events: SimEvent[] = [];
    for (let i = 0; i < TICK_HZ; i++) events.push(...step(state, HALL, []));
    expect(events).toEqual([]);
    events.push(...step(state, HALL, [{ type: 'walkTo', x: 9.5, y: 1.5 }]));
    for (let i = 0; i < 5 * TICK_HZ; i++) events.push(...step(state, HALL, []));
    expect(events.length).toBe(Math.floor(8 / STRIDE));
    expect(events.every((e) => e.type === 'footstep' && e.who === -1 && e.surface === 'stone' && e.variant >= 0 && e.variant < 4)).toBe(true);
  });

  it('stop halts the walk; a new tap replaces the old route', () => {
    const state = createState(HALL, 1);
    step(state, HALL, [{ type: 'walkTo', x: 9.5, y: 1.5 }]);
    step(state, HALL, [{ type: 'stop' }]);
    const x = state.player.x;
    step(state, HALL, []);
    expect(state.player.x).toBe(x);
    expect(state.player.moving).toBe(false);
    step(state, HALL, [{ type: 'walkTo', x: 9.5, y: 1.5 }, { type: 'walkTo', x: 1.5, y: 1.5 }]);
    expect(state.player.x).toBeLessThan(x);
  });

  it('never stands inside anything solid while crossing the crypt', () => {
    const level = emptyCrypt();
    const state = createState(level, 1);
    const taps = [
      [13.5, 4.5],
      [8, 9.5],
      [2.5, 14.5],
      [8, 4],
      [1.5, 6.5],
    ] as const;
    for (const [x, y] of taps) {
      step(state, level, [{ type: 'walkTo', x, y }]);
      for (let i = 0; i < 12 * TICK_HZ && state.player.moving; i++) {
        step(state, level, []);
        expect(isClear(level, state.player.x, state.player.y)).toBe(true);
      }
      expect(state.player.moving).toBe(false);
    }
  });

  it('updates sight as the player moves', () => {
    const level = emptyCrypt();
    const state = createState(level, 1);
    const tomb = 9 * level.width + 7;
    expect(state.visible[tomb]).toBe(0);
    step(state, level, [{ type: 'walkTo', x: 5.5, y: 10.5 }]);
    for (let i = 0; i < 3 * TICK_HZ; i++) step(state, level, []);
    expect(state.visible[tomb]).toBe(1);
  });
});

describe('replay', () => {
  const level = cryptLevel();
  // A run with walking, the sight, salt, fighting, a throw and the bell in it.
  const log: LoggedCommand[] = [
    { tick: 1, command: { type: 'sight' } },
    { tick: 2, command: { type: 'salt', x: 3, y: 9 } },
    { tick: 3, command: { type: 'walkTo', x: 7.2, y: 7.7 } },
    { tick: 60, command: { type: 'bell' } },
    { tick: 90, command: { type: 'throw', x: 8.5, y: 6.5 } },
    { tick: 120, command: { type: 'engage', target: 0 } },
    { tick: 150, command: { type: 'stop' } },
    { tick: 151, command: { type: 'engage', target: 1 } },
    { tick: 260, command: { type: 'walkTo', x: 3, y: 9.4 } },
    { tick: 300, command: { type: 'sight' } },
  ];

  it('(seed, command log) gives an identical state hash', () => {
    const a = replay(level, 1974, log, 400);
    const b = replay(level, 1974, log, 400);
    expect(hashState(a)).toBe(hashState(b));
    expect(a.tick).toBe(400);
  });

  it('matches a run stepped by hand', () => {
    const state = createState(level, 1974);
    for (let t = 0; t < 400; t++) {
      step(
        state,
        level,
        log.filter((e) => e.tick === t).map((e) => e.command),
      );
    }
    expect(hashState(state)).toBe(hashState(replay(level, 1974, log, 400)));
  });

  it('a different seed or a different log gives a different hash', () => {
    const base = hashState(replay(level, 1974, log, 400));
    expect(hashState(replay(level, 1975, log, 400))).not.toBe(base);
    expect(hashState(replay(level, 1974, log.slice(0, 3), 400))).not.toBe(base);
  });

  it('pins the hash of a known run', () => {
    // If this changes, every recorded run and visual baseline changes with it. Change it on purpose.
    expect(hashState(replay(level, 1, [], 120))).toBe('e0985d76');
  });
});
