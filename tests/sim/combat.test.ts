import { describe, expect, it } from 'vitest';
import { arenaLevel, cryptLevel } from '../../src/gen/crypt.ts';
import {
  BELL_COOLDOWN,
  BELL_STUN,
  BLADE_RECOVER,
  BLADE_WINDUP,
  FAITH_START,
  HEALTH_MAX,
  KILL_HOST_FAITH,
  RITE_COST,
  RITE_REWARD,
  RITE_TICKS,
  STAGGER_HEALTH,
  STAGGER_TICKS,
  TICK_HZ,
  WALK_SPEED,
  WATER_FLIGHT,
  WATER_RANGE,
  WATER_START,
} from '../../src/sim/constants.ts';
import { parseLevel, type Level } from '../../src/sim/level.ts';
import { createState, ENEMY_SPECS, isActive, type Command, type Enemy, type SimEvent, type SimState } from '../../src/sim/state.ts';
import { step } from '../../src/sim/step.ts';

const HOST_HP = ENEMY_SPECS.possessed.hp;

// The player at (1.5, 1.5) faces +x; enemies stand along the row.
const DUEL_P = parseLevel('duel-p', ['##########', '#@p......#', '##########']);
const DUEL_K = parseLevel('duel-k', ['##########', '#@k......#', '##########']);
const FAR_P = parseLevel('far-p', ['##############', '#@.........p.#', '##############']);
const PAIR = parseLevel('pair', ['#######', '#.....#', '#@p...#', '#.p...#', '#######']);

function run(state: SimState, level: Level, ticks: number, first: Command[] = []): SimEvent[] {
  const events = step(state, level, first);
  for (let i = 1; i < ticks; i++) events.push(...step(state, level, []));
  return events;
}

function enemy(state: SimState, id = 0): Enemy {
  const e = state.enemies[id];
  if (!e) throw new Error(`no enemy ${id}`);
  return e;
}

/** An enemy that stands where it is and does nothing, for testing what is done to it. */
function hold(e: Enemy): Enemy {
  e.mode = 'recover';
  e.timer = 1e9;
  return e;
}

/** A host on its knees for as long as the test needs. */
function kneel(e: Enemy): Enemy {
  e.mode = 'stagger';
  e.timer = 1e9;
  return e;
}

describe('health and faith', () => {
  it('the player starts whole, with middling faith and three vials', () => {
    const p = createState(DUEL_P, 1).player;
    expect([p.health, p.faith, p.water, p.bell]).toEqual([HEALTH_MAX, FAITH_START, WATER_START, 0]);
  });

  it('a blow that lands takes the enemy’s damage off health', () => {
    const state = createState(DUEL_K, 1);
    const events = run(state, DUEL_K, 1 + ENEMY_SPECS.cultist.windup + 1);
    expect(state.player.health).toBe(HEALTH_MAX - ENEMY_SPECS.cultist.damage);
    expect(events).toContainEqual({ type: 'hit', who: -1, damage: ENEMY_SPECS.cultist.damage, x: 1.5, y: 1.5 });
  });

  it('stepping away during the windup avoids the blow', () => {
    const level = parseLevel('room', ['##########', '#....@p..#', '##########']);
    const state = createState(level, 1);
    step(state, level, []); // it notices
    step(state, level, []); // it starts its blow
    expect(enemy(state).mode).toBe('windup');
    run(state, level, ENEMY_SPECS.possessed.windup, [{ type: 'walkTo', x: 1.5, y: 1.5 }]);
    expect(enemy(state).mode).toBe('recover');
    expect(state.player.health).toBe(HEALTH_MAX);
  });

  it('at zero health the player is dead: the run is lost, commands do nothing, the enemies stop', () => {
    const state = createState(DUEL_P, 1);
    state.player.health = 1;
    const events = run(state, DUEL_P, 30);
    expect(state.player.health).toBe(0);
    expect(state.player.action).toBe('dead');
    expect(state.outcome).toBe('dead');
    expect(events.filter((e) => e.type === 'playerDied').length).toBe(1);
    const mode = enemy(state).mode;
    run(state, DUEL_P, 60, [{ type: 'walkTo', x: 8.5, y: 1.5 }]);
    expect([state.player.x, state.player.moving]).toEqual([1.5, false]);
    expect(enemy(state).mode).toBe(mode);
  });

  it('faith never leaves 0..100', () => {
    const state = createState(DUEL_P, 1);
    state.player.faith = 95;
    kneel(enemy(state));
    run(state, DUEL_P, RITE_TICKS + 2, [{ type: 'engage', target: 0 }]);
    expect(state.player.faith).toBe(100);
    const low = createState(DUEL_P, 1);
    low.player.faith = 3;
    enemy(low).hp = 1;
    run(low, DUEL_P, BLADE_WINDUP + 2, [{ type: 'engage', target: 0 }]);
    expect(low.player.faith).toBe(0);
  });
});

describe('blessed blade', () => {
  it('lands after its windup for 20 to 30 damage, one swing per command', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const state = createState(DUEL_K, seed);
      const events = run(state, DUEL_K, BLADE_WINDUP, [{ type: 'engage', target: 0 }]);
      expect(events.some((e) => e.type === 'hit' && e.who === 0)).toBe(false);
      const hits = run(state, DUEL_K, BLADE_RECOVER + 20).filter((e) => e.type === 'hit' && e.who === 0);
      expect(hits.length).toBe(1);
      const dealt = ENEMY_SPECS.cultist.hp - enemy(state).hp;
      expect(dealt).toBeGreaterThanOrEqual(20);
      expect(dealt).toBeLessThanOrEqual(30);
    }
  });

  it('holds the player still until the swing is over', () => {
    const state = createState(DUEL_K, 1);
    hold(enemy(state));
    step(state, DUEL_K, [{ type: 'engage', target: 0 }]);
    expect(state.player.action).toBe('swing');
    run(state, DUEL_K, BLADE_WINDUP + BLADE_RECOVER - 1, [{ type: 'walkTo', x: 1.5, y: 1.5 }]);
    expect(state.player.x).toBe(1.5);
    run(state, DUEL_K, 2);
    expect(state.player.action).toBe('none');
  });

  it('walks to a distant target, then strikes', () => {
    const state = createState(FAR_P, 1);
    hold(enemy(state));
    const events = run(state, FAR_P, 1, [{ type: 'engage', target: 0 }]);
    expect(state.player.moving).toBe(true);
    events.push(...run(state, FAR_P, 6 * TICK_HZ));
    expect(events.filter((e) => e.type === 'swing' && e.who === -1).length).toBe(1);
    expect(enemy(state).hp).toBeLessThan(ENEMY_SPECS.possessed.hp);
    expect(state.player.x).toBeGreaterThan(9);
  });

  it('harms everything in its arc and nothing behind the player', () => {
    const state = createState(PAIR, 1);
    state.enemies.forEach(hold);
    // Enemy 0 is straight ahead, in reach. Enemy 1 is on the diagonal, 1.41 m off: out of reach.
    run(state, PAIR, BLADE_WINDUP + 1, [{ type: 'engage', target: 0 }]);
    expect(enemy(state, 0).hp).toBeLessThan(HOST_HP);
    expect(enemy(state, 1).hp).toBe(HOST_HP);
    // Bring it in close, but behind the player's back.
    const again = createState(PAIR, 1);
    again.enemies.forEach(hold);
    enemy(again, 1).x = 0.9;
    enemy(again, 1).y = 2.5;
    run(again, PAIR, BLADE_WINDUP + 1, [{ type: 'engage', target: 0 }]);
    expect(enemy(again, 1).hp).toBe(HOST_HP);
  });

  it('a hit makes the enemy flinch and lose the blow it was preparing', () => {
    const state = createState(DUEL_K, 1);
    run(state, DUEL_K, 2);
    expect(enemy(state).mode).toBe('windup');
    run(state, DUEL_K, BLADE_WINDUP + 1, [{ type: 'engage', target: 0 }]);
    expect(enemy(state).mode).toBe('flinch');
    expect(state.player.health).toBe(HEALTH_MAX);
  });

  it('the possessed do not flinch: a hit does not stop their blow', () => {
    const state = createState(DUEL_P, 1);
    run(state, DUEL_P, 2);
    expect(enemy(state).mode).toBe('windup');
    run(state, DUEL_P, ENEMY_SPECS.possessed.windup, [{ type: 'engage', target: 0 }]);
    expect(enemy(state).hp).toBeLessThan(ENEMY_SPECS.possessed.hp);
    expect(state.player.health).toBe(HEALTH_MAX - ENEMY_SPECS.possessed.damage);
  });

  it('killing a cultist costs no faith', () => {
    const state = createState(DUEL_K, 1);
    enemy(state).hp = 5;
    const events = run(state, DUEL_K, BLADE_WINDUP + 1, [{ type: 'engage', target: 0 }]);
    expect(enemy(state).mode).toBe('dead');
    expect(events).toContainEqual({ type: 'death', who: 0, kind: 'cultist' });
    expect(state.player.faith).toBe(FAITH_START);
  });
});

describe('the possessed', () => {
  it('drops to its knees at low health instead of flinching', () => {
    const state = createState(DUEL_P, 1);
    enemy(state).hp = 42;
    const events = run(state, DUEL_P, BLADE_WINDUP + 1, [{ type: 'engage', target: 0 }]);
    expect(enemy(state).hp).toBeGreaterThan(0);
    expect(enemy(state).hp).toBeLessThanOrEqual(HOST_HP * STAGGER_HEALTH);
    expect(enemy(state).mode).toBe('stagger');
    expect(events).toContainEqual({ type: 'stagger', who: 0 });
  });

  it('left alone it gets up again with half its strength', () => {
    const state = createState(FAR_P, 1);
    const e = enemy(state);
    e.hp = 10;
    e.mode = 'stagger';
    e.timer = STAGGER_TICKS;
    run(state, FAR_P, STAGGER_TICKS - 1);
    expect(e.mode).toBe('stagger');
    step(state, FAR_P, []);
    expect([e.mode, e.hp]).toEqual(['chase', Math.ceil(HOST_HP / 2)]);
  });

  it('killing the host costs faith', () => {
    const state = createState(DUEL_P, 1);
    enemy(state).hp = 5;
    run(state, DUEL_P, BLADE_WINDUP + 1, [{ type: 'engage', target: 0 }]);
    expect(enemy(state).mode).toBe('dead');
    expect(state.player.faith).toBe(FAITH_START - KILL_HOST_FAITH);
  });

  it('exorcising a staggered host frees them and restores faith', () => {
    const state = createState(DUEL_P, 1);
    const e = enemy(state);
    e.mode = 'stagger';
    e.timer = 5; // far shorter than the rite: the rite must hold the host down
    const events = run(state, DUEL_P, 1, [{ type: 'engage', target: 0 }]);
    expect(state.player.action).toBe('rite');
    expect(state.player.faith).toBe(FAITH_START - RITE_COST);
    expect(events).toContainEqual({ type: 'riteStart', who: 0 });
    run(state, DUEL_P, RITE_TICKS - 1);
    expect(e.mode).toBe('stagger');
    const done = run(state, DUEL_P, 1);
    expect(e.mode).toBe('freed');
    expect(e.hp).toBeGreaterThan(0);
    expect(state.player.faith).toBe(FAITH_START - RITE_COST + RITE_REWARD);
    expect(done).toContainEqual({ type: 'freed', who: 0, x: e.x, y: e.y });
    expect(state.outcome).toBe('cleared');
  });

  it('a blow breaks the rite, and the faith spent on it is gone', () => {
    const level = parseLevel('three', ['#####', '#k..#', '#@p.#', '#####']);
    const state = createState(level, 1);
    kneel(enemy(state, 1));
    const events = run(state, level, 20, [{ type: 'engage', target: 1 }]);
    expect(events.some((e) => e.type === 'riteStart')).toBe(true);
    expect(events).toContainEqual({ type: 'riteBroken' });
    expect(state.player.action).not.toBe('rite');
    expect(state.player.faith).toBe(FAITH_START - RITE_COST);
    expect(enemy(state, 1).mode).toBe('stagger');
  });

  it('walking away breaks the rite', () => {
    const state = createState(DUEL_P, 1);
    kneel(enemy(state));
    run(state, DUEL_P, 10, [{ type: 'engage', target: 0 }]);
    const events = run(state, DUEL_P, 5, [{ type: 'walkTo', x: 1.5, y: 1.5 }]);
    expect(events).toContainEqual({ type: 'riteBroken' });
    expect(state.player.action).toBe('none');
    expect(enemy(state).mode).toBe('stagger');
  });

  it('at zero faith the rite fails and the blade falls instead', () => {
    const state = createState(DUEL_P, 1);
    state.player.faith = 0;
    const e = kneel(enemy(state));
    e.hp = 10;
    const events = run(state, DUEL_P, BLADE_WINDUP + 1, [{ type: 'engage', target: 0 }]);
    expect(events).toContainEqual({ type: 'riteFail' });
    expect(e.mode).toBe('dead');
    expect(state.player.faith).toBe(0);
  });

  it('outruns the player', () => {
    expect(ENEMY_SPECS.possessed.speed).toBeGreaterThan(WALK_SPEED);
    const state = createState(FAR_P, 1);
    enemy(state).mode = 'chase';
    run(state, FAR_P, TICK_HZ);
    expect(11.5 - enemy(state).x).toBeCloseTo(ENEMY_SPECS.possessed.speed, 1);
  });
});

describe('holy water', () => {
  const level = parseLevel('yard', ['##########', '#@.......#', '#....p...#', '#....k.p.#', '##########']);

  it('lands after its flight, staggers the possessed in its splash and harms no one', () => {
    const state = createState(level, 1);
    state.enemies.forEach(hold);
    const events = run(state, level, WATER_FLIGHT - 1, [{ type: 'throw', x: 5.5, y: 2.5 }]);
    expect(state.player.water).toBe(WATER_START - 1);
    expect(events).toContainEqual({ type: 'throw' });
    expect(state.projectiles.length).toBe(1);
    expect(enemy(state, 0).mode).not.toBe('stagger');
    const landed = run(state, level, 1);
    expect(landed).toContainEqual({ type: 'splash', x: 5.5, y: 2.5 });
    expect(state.projectiles.length).toBe(0);
    expect([enemy(state, 0).mode, enemy(state, 0).timer]).toEqual(['stagger', STAGGER_TICKS - 1]);
    // The cultist a metre off is only wet; the possessed two metres off is out of the splash.
    expect(enemy(state, 1).mode).toBe('flinch');
    expect(enemy(state, 2).mode).not.toBe('stagger');
    expect(state.enemies.map((e) => e.hp)).toEqual([HOST_HP, ENEMY_SPECS.cultist.hp, HOST_HP]);
  });

  it('is spent when thrown, and three is all there is', () => {
    const state = createState(DUEL_K, 1);
    hold(enemy(state));
    for (let i = 0; i < 5; i++) run(state, DUEL_K, WATER_FLIGHT + 1, [{ type: 'throw', x: 5.5, y: 1.5 }]);
    expect(state.player.water).toBe(0);
  });

  it('falls short when thrown too far', () => {
    const state = createState(FAR_P, 1);
    step(state, FAR_P, [{ type: 'throw', x: 12.5, y: 1.5 }]);
    expect(state.projectiles[0]?.x1).toBeCloseTo(1.5 + WATER_RANGE, 9);
  });
});

describe('bell', () => {
  const level = parseLevel('nave', ['################', '#@...p.k....p..#', '################']);

  it('stuns the possessed within five metres and leaves men standing', () => {
    const state = createState(level, 1);
    const events = step(state, level, [{ type: 'bell' }]);
    expect(events).toContainEqual({ type: 'bell', x: 1.5, y: 1.5 });
    expect([enemy(state, 0).mode, enemy(state, 0).timer]).toEqual(['stagger', BELL_STUN - 1]);
    expect(enemy(state, 1).mode).not.toBe('stagger');
    expect(enemy(state, 2).mode).not.toBe('stagger');
  });

  it('is heard further than it stuns: everything within ten metres comes', () => {
    const state = createState(level, 1);
    // 6.5 m and 13 m from the bell; the far one is also too far from the others to be roused by them.
    enemy(state, 2).x = 8;
    enemy(state, 0).x = 14.5;
    step(state, level, [{ type: 'bell' }]);
    expect(enemy(state, 1).mode).toBe('chase');
    expect(enemy(state, 2).mode).toBe('chase');
    expect(enemy(state, 0).mode).toBe('idle');
  });

  it('cannot be rung again until its cooldown has run', () => {
    const empty = parseLevel('empty', ['####', '#@.#', '####']);
    const state = createState(empty, 1);
    step(state, empty, [{ type: 'bell' }]);
    expect(run(state, empty, BELL_COOLDOWN - 1, [{ type: 'bell' }]).some((e) => e.type === 'bell')).toBe(false);
    expect(state.player.bell).toBe(1);
    expect(step(state, empty, [{ type: 'bell' }]).some((e) => e.type === 'bell')).toBe(true);
  });

  it('a stunned host can be exorcised if the priest is already beside it', () => {
    const state = createState(DUEL_P, 1);
    run(state, DUEL_P, 1, [{ type: 'bell' }, { type: 'engage', target: 0 }]);
    expect(state.player.action).toBe('rite');
    run(state, DUEL_P, RITE_TICKS);
    expect(enemy(state).mode).toBe('freed');
  });
});

describe('enemy behaviour', () => {
  it('stands idle until the player comes within sight and range', () => {
    const state = createState(FAR_P, 1);
    run(state, FAR_P, 30);
    expect(enemy(state).mode).toBe('idle');
    const events = run(state, FAR_P, 2 * TICK_HZ, [{ type: 'walkTo', x: 5.5, y: 1.5 }]);
    expect(events).toContainEqual({ type: 'alert', who: 0 });
    expect(enemy(state).mode).not.toBe('idle');
  });

  it('does not notice a player hidden by a pillar', () => {
    const level = parseLevel('pillar', ['#######', '#@.P.p#', '#######']);
    const state = createState(level, 1);
    run(state, level, 60);
    expect(enemy(state).mode).toBe('idle');
  });

  it('one that notices rouses the others near it', () => {
    const level = parseLevel('pack', ['##############', '#@....p..P...#', '#.........k..#', '##############']);
    const state = createState(level, 1);
    // The cultist is 9 m off, beyond its own notice, but within 6 m of the possessed.
    const events = run(state, level, 1);
    expect(events.filter((e) => e.type === 'alert').map((e) => e.who)).toEqual([0, 1]);
  });

  it('a badly hurt cultist runs, once, and then comes back', () => {
    const level = parseLevel('long', ['################', '#@k............#', '################']);
    const state = createState(level, 1);
    const e = enemy(state);
    e.mode = 'chase';
    e.hp = 10;
    run(state, level, 60);
    expect(e.mode).toBe('flee');
    expect(e.x).toBeGreaterThan(5);
    run(state, level, 12 * TICK_HZ);
    expect(e.fled).toBe(true);
    expect(e.mode).not.toBe('flee');
    expect(state.player.health).toBeLessThan(HEALTH_MAX);
  });

  it('bodies keep apart', () => {
    const state = createState(arenaLevel(), 1);
    const level = arenaLevel();
    for (let i = 0; i < 90; i++) {
      step(state, level, []);
      const live = state.enemies.filter(isActive);
      for (const a of live) for (const b of live) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.5);
    }
  });
});

describe('a three-enemy room', () => {
  /** Plays the way a careful player would: bell, then free what kneels, then fight what stands. */
  function fight(level: Level, seed: number, ticks: number): SimState {
    const state = createState(level, seed);
    for (let t = 0; t < ticks && state.outcome === 'none'; t++) {
      const p = state.player;
      const commands: Command[] = [];
      const live = state.enemies.filter(isActive);
      const near = (e: Enemy): number => Math.hypot(e.x - p.x, e.y - p.y);
      const loose = live.filter((e) => e.kind === 'possessed' && e.mode !== 'stagger' && e.mode !== 'idle').sort((a, b) => near(a) - near(b))[0];
      if (loose && near(loose) < 3) {
        if (p.bell === 0) commands.push({ type: 'bell' });
        else if (p.water > 0 && p.action === 'none' && state.projectiles.length === 0) commands.push({ type: 'throw', x: loose.x, y: loose.y });
      }
      if (p.action === 'none' && p.intent < 0) {
        const kneeling = live.filter((e) => e.mode === 'stagger').sort((a, b) => near(a) - near(b))[0];
        const standing = live.filter((e) => e.mode !== 'stagger' && e.mode !== 'idle').sort((a, b) => near(a) - near(b))[0];
        const threatened = live.some((e) => e.mode !== 'stagger' && near(e) < 1.6);
        const target = kneeling && !threatened && p.faith > 0 ? kneeling : (standing ?? kneeling);
        if (target) commands.push({ type: 'engage', target: target.id });
      }
      step(state, level, commands);
    }
    return state;
  }

  it('can be lost: standing still gets the player killed', () => {
    for (const level of [arenaLevel(), cryptLevel()]) {
      const state = createState(level, 1);
      if (level.name === 'crypt') step(state, level, [{ type: 'bell' }]);
      for (let t = 0; t < 60 * TICK_HZ && state.outcome === 'none'; t++) step(state, level, []);
      expect(state.outcome, level.name).toBe('dead');
    }
  });

  it('can be lost by fighting badly: blade alone, no bell, no rites', () => {
    let deaths = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const level = arenaLevel();
      const state = createState(level, seed);
      for (let t = 0; t < 90 * TICK_HZ && state.outcome === 'none'; t++) {
        const p = state.player;
        const target = state.enemies.filter(isActive).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
        step(state, level, target && p.action === 'none' && p.intent < 0 ? [{ type: 'engage', target: target.id }] : []);
      }
      if (state.outcome === 'dead') deaths++;
    }
    expect(deaths).toBeGreaterThan(0);
  });

  it('can be won with the bell and the rite, but not safely', { timeout: 30000 }, () => {
    let wins = 0;
    let hurt = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const state = fight(arenaLevel(), seed, 60 * TICK_HZ);
      if (state.outcome === 'cleared') wins++;
      if (state.player.health < HEALTH_MAX) hurt++;
    }
    expect(wins).toBeGreaterThan(0);
    expect(hurt).toBe(20);
  });
});
