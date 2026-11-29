import {
  ALERT_RADIUS,
  ATTENTION_DECAY_TICKS,
  ATTENTION_NEXT,
  BELL_COOLDOWN,
  BELL_HEARD,
  BELL_RADIUS,
  BELL_STUN,
  BLADE_ARC,
  BLADE_DAMAGE_MIN,
  BLADE_DAMAGE_SPREAD,
  BLADE_REACH,
  BLADE_RECOVER,
  BLADE_WINDUP,
  DOOR_REACH,
  ENEMY_SPACING,
  ENGAGE_RANGE,
  FAITH_MAX,
  FLINCH_TICKS,
  KILL_HOST_FAITH,
  PICKUP_REACH,
  PICKUP_SALT,
  PICKUP_WATER,
  RITE_COST,
  RITE_REWARD,
  RITE_TICKS,
  SALT_REACH,
  SHADE_RISE_MAX,
  SHADE_RISE_MIN,
  SHADES_MAX,
  SIGHT_DRAIN_TICKS,
  STAGGER_HEALTH,
  STAGGER_TICKS,
  STRIDE,
  TICK_SECONDS,
  WALK_SPEED,
  WATER_FLIGHT,
  WATER_RADIUS,
  WATER_RANGE,
  WATER_SPIRIT_DAMAGE,
} from './constants.ts';
import { Tile, tileAt, type Level } from './level.ts';
import { computeVisibility, rayClear } from './los.ts';
import { findPath, isClear, reachable } from './path.ts';
import { nextInt } from './prng.ts';
import {
  createState,
  CULTIST_FLEE_HEALTH,
  CULTIST_FLEE_SPEED,
  CULTIST_FLEE_TICKS,
  ENEMY_SPECS,
  isActive,
  openDoor,
  type Command,
  type Enemy,
  type LoggedCommand,
  type Mover,
  type SimEvent,
  type SimState,
} from './state.ts';

function distance(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
}

function face(m: Mover, x: number, y: number): void {
  const d = distance(m.x, m.y, x, y);
  if (d > 1e-9) {
    m.fx = (x - m.x) / d;
    m.fy = (y - m.y) / d;
  }
}

/** Walk up to `budget` metres along the route. Returns true if a footfall landed. */
function advance(m: Mover, budget: number): boolean {
  const before = Math.floor(m.walked / STRIDE);
  while (budget > 0 && m.path.length >= 2) {
    const wx = m.path[0] ?? m.x;
    const wy = m.path[1] ?? m.y;
    const dist = distance(m.x, m.y, wx, wy);
    face(m, wx, wy);
    if (dist <= budget) {
      m.x = wx;
      m.y = wy;
      m.path.splice(0, 2);
      m.walked += dist;
      budget -= dist;
    } else {
      m.x += m.fx * budget;
      m.y += m.fy * budget;
      m.walked += budget;
      budget = 0;
    }
  }
  return Math.floor(m.walked / STRIDE) > before;
}

function addFaith(state: SimState, amount: number): void {
  state.player.faith = Math.min(FAITH_MAX, Math.max(0, state.player.faith + amount));
}

/** An idle enemy notices the player, and so do idle ones near it. */
function alert(state: SimState, e: Enemy, events: SimEvent[]): void {
  if (e.mode !== 'idle') return;
  e.mode = 'chase';
  e.repath = 0;
  events.push({ type: 'alert', who: e.id });
  for (const other of state.enemies) {
    if (other.mode === 'idle' && distance(e.x, e.y, other.x, other.y) <= ALERT_RADIUS) alert(state, other, events);
  }
}

/** Put a possessed host on its knees, open to exorcism. Never shortens a stagger already running. */
function stagger(e: Enemy, ticks: number, events: SimEvent[]): void {
  if (e.mode !== 'stagger') events.push({ type: 'stagger', who: e.id });
  e.timer = e.mode === 'stagger' ? Math.max(e.timer, ticks) : ticks;
  e.mode = 'stagger';
  e.path = [];
}

function damageEnemy(state: SimState, e: Enemy, damage: number, events: SimEvent[]): void {
  alert(state, e, events);
  e.hp -= damage;
  events.push({ type: 'hit', who: e.id, damage, x: e.x, y: e.y });
  if (e.hp <= 0) {
    e.hp = 0;
    e.mode = 'dead';
    e.path = [];
    events.push({ type: 'death', who: e.id, kind: e.kind });
    // The host was a victim. Killing them is a failure of the office.
    if (e.kind === 'possessed') addFaith(state, -KILL_HOST_FAITH);
  } else if (e.kind === 'possessed' && e.hp <= ENEMY_SPECS.possessed.hp * STAGGER_HEALTH) {
    stagger(e, STAGGER_TICKS, events);
  } else if (e.kind !== 'possessed' && e.mode !== 'stagger') {
    // A man feels the blade, and a shade recoils from it. The possessed do not flinch:
    // only the knees giving way stops them.
    e.mode = 'flinch';
    e.timer = FLINCH_TICKS;
  }
}

function breakRite(state: SimState, events: SimEvent[]): void {
  const p = state.player;
  if (p.action !== 'rite') return;
  p.action = 'none';
  p.riteTarget = -1;
  events.push({ type: 'riteBroken' });
}

function damagePlayer(state: SimState, damage: number, events: SimEvent[]): void {
  const p = state.player;
  if (p.action === 'dead') return;
  p.health = Math.max(0, p.health - damage);
  events.push({ type: 'hit', who: -1, damage, x: p.x, y: p.y });
  breakRite(state, events);
  if (p.health === 0) {
    p.action = 'dead';
    p.path = [];
    p.intent = -1;
    p.moving = false;
    state.outcome = 'dead';
    events.push({ type: 'playerDied' });
  }
}

function startSwing(state: SimState, events: SimEvent[]): void {
  const p = state.player;
  p.action = 'swing';
  p.actionTick = 0;
  events.push({ type: 'swing', who: -1, x: p.x, y: p.y, fx: p.fx, fy: p.fy });
}

function applyCommand(state: SimState, level: Level, c: Command, events: SimEvent[]): void {
  const p = state.player;
  switch (c.type) {
    case 'walkTo':
      breakRite(state, events);
      p.intent = -1;
      p.path = findPath(level, p.x, p.y, c.x, c.y);
      break;
    case 'stop':
      breakRite(state, events);
      p.intent = -1;
      p.path = [];
      break;
    case 'engage': {
      const e = state.enemies[c.target];
      if (!e || !isActive(e) || p.riteTarget === e.id) break;
      breakRite(state, events);
      p.intent = e.id;
      p.repath = 0;
      break;
    }
    case 'throw': {
      if (p.water <= 0 || p.action !== 'none') break;
      // A throw beyond arm's strength falls short along the same line.
      const d = distance(p.x, p.y, c.x, c.y);
      const k = d > WATER_RANGE ? WATER_RANGE / d : 1;
      const x1 = p.x + (c.x - p.x) * k;
      const y1 = p.y + (c.y - p.y) * k;
      p.water--;
      face(p, x1, y1);
      state.projectiles.push({ x0: p.x, y0: p.y, x1, y1, age: 0 });
      events.push({ type: 'throw' });
      break;
    }
    case 'bell': {
      if (p.bell > 0) break;
      p.bell = BELL_COOLDOWN;
      events.push({ type: 'bell', x: p.x, y: p.y });
      for (const e of state.enemies) {
        if (!isActive(e)) continue;
        const d = distance(p.x, p.y, e.x, e.y);
        if (d <= BELL_HEARD) alert(state, e, events);
        // The bell is for spirits: a shade, or the one riding a host. A man with a knife only hears it.
        if (e.kind !== 'cultist' && d <= BELL_RADIUS) stagger(e, BELL_STUN, events);
      }
      break;
    }
    case 'sight':
      // Faith powers the sight: with none left it will not open.
      if (!p.sight && p.faith <= 0) break;
      p.sight = !p.sight;
      p.sightTicks = 0;
      events.push({ type: 'sight', on: p.sight });
      break;
    case 'salt': {
      const i = c.y * level.width + c.x;
      const open = Number.isInteger(c.x) && Number.isInteger(c.y) && tileAt(level, c.x, c.y) === Tile.Floor && level.solid[i] === 0;
      if (!open || p.salt <= 0 || state.salt[i] !== 0 || distance(p.x, p.y, c.x + 0.5, c.y + 0.5) > SALT_REACH) break;
      p.salt--;
      state.salt[i] = 1;
      state.spiritWorld.solid[i] = 1;
      events.push({ type: 'salt', x: c.x, y: c.y });
      break;
    }
  }
}

/** A shade rises somewhere out in the dark, on a tile it can walk from. */
function raiseShade(state: SimState, events: SimEvent[]): void {
  const p = state.player;
  const level = state.spiritWorld;
  const near: number[] = [];
  const far: number[] = [];
  for (let i = 0; i < level.solid.length; i++) {
    if (level.solid[i] !== 0 || level.tiles[i] !== Tile.Floor || (state.world.secret[i] !== 0 && !state.doors[(state.world.secret[i] ?? 1) - 1])) continue;
    const d = distance(p.x, p.y, (i % level.width) + 0.5, Math.floor(i / level.width) + 0.5);
    if (d >= SHADE_RISE_MIN && d <= SHADE_RISE_MAX) near.push(i);
    else if (d >= 2.5) far.push(i);
  }
  const pool = near.length > 0 ? near : far;
  if (pool.length === 0) return;
  const at = pool[nextInt(state.rng, pool.length)] ?? 0;
  const id = state.enemies.length;
  const x = (at % level.width) + 0.5;
  const y = Math.floor(at / level.width) + 0.5;
  state.enemies.push({ id, kind: 'shade', x, y, fx: 0, fy: 1, path: [], walked: 0, hp: ENEMY_SPECS.shade.hp, mode: 'chase', timer: 0, repath: 0, fled: false });
  events.push({ type: 'shadeRise', who: id, x, y });
}

/** Second sight: what it costs, what it draws, and what it opens. */
function updateSight(state: SimState, events: SimEvent[]): void {
  const p = state.player;
  if (p.action === 'dead') return;
  if (p.sight) {
    if (++p.sightTicks >= SIGHT_DRAIN_TICKS) {
      p.sightTicks = 0;
      addFaith(state, -1);
    }
    if (p.faith <= 0) {
      p.sight = false;
      events.push({ type: 'sight', on: false });
    }
    // Looking is being looked at.
    state.attention++;
    if (state.attention >= state.nextShade) {
      state.nextShade += ATTENTION_NEXT;
      if (state.enemies.filter((e) => e.kind === 'shade' && isActive(e)).length < SHADES_MAX) raiseShade(state, events);
    }
    state.world.doors.forEach((door, d) => {
      if (!state.doors[d] && distance(p.x, p.y, door.x + 0.5, door.y + 0.5) <= DOOR_REACH) {
        openDoor(state, d);
        events.push({ type: 'doorFound', door: d, x: door.x, y: door.y });
      }
    });
  } else if (state.attention > 0 && state.tick % ATTENTION_DECAY_TICKS === 0) {
    state.attention--;
  }
}

function updatePickups(state: SimState, events: SimEvent[]): void {
  const p = state.player;
  if (p.action === 'dead') return;
  state.world.pickups.forEach((item, i) => {
    if (state.taken[i] || distance(p.x, p.y, item.x, item.y) > PICKUP_REACH) return;
    state.taken[i] = true;
    if (item.kind === 'water') p.water += PICKUP_WATER;
    else p.salt += PICKUP_SALT;
    events.push({ type: 'pickup', kind: item.kind, x: item.x, y: item.y });
  });
}

function updatePlayer(state: SimState, level: Level, events: SimEvent[]): void {
  const p = state.player;
  if (p.action === 'dead') return;

  if (p.action === 'swing') {
    p.moving = false;
    p.actionTick++;
    if (p.actionTick === BLADE_WINDUP) {
      for (const e of state.enemies) {
        if (!isActive(e)) continue;
        const d = distance(p.x, p.y, e.x, e.y);
        if (d > BLADE_REACH) continue;
        const along = ((e.x - p.x) * p.fx + (e.y - p.y) * p.fy) / Math.max(d, 1e-9);
        if (d < 0.3 || along >= BLADE_ARC) damageEnemy(state, e, BLADE_DAMAGE_MIN + nextInt(state.rng, BLADE_DAMAGE_SPREAD), events);
      }
    }
    if (p.actionTick >= BLADE_WINDUP + BLADE_RECOVER) p.action = 'none';
    return;
  }

  if (p.action === 'rite') {
    p.moving = false;
    const e = state.enemies[p.riteTarget];
    if (!e || e.mode !== 'stagger') {
      breakRite(state, events);
    } else if (++p.actionTick >= RITE_TICKS) {
      e.mode = 'freed';
      p.action = 'none';
      p.riteTarget = -1;
      addFaith(state, RITE_REWARD);
      events.push({ type: 'freed', who: e.id, x: e.x, y: e.y });
    }
    return;
  }

  if (p.intent >= 0) {
    const e = state.enemies[p.intent];
    if (!e || !isActive(e)) {
      p.intent = -1;
      p.path = [];
    } else if (distance(p.x, p.y, e.x, e.y) <= ENGAGE_RANGE) {
      p.intent = -1;
      p.path = [];
      p.moving = false;
      face(p, e.x, e.y);
      if (e.kind === 'possessed' && e.mode === 'stagger') {
        if (p.faith > 0) {
          addFaith(state, -RITE_COST);
          p.action = 'rite';
          p.actionTick = 0;
          p.riteTarget = e.id;
          events.push({ type: 'riteStart', who: e.id });
          return;
        }
        // Without faith the words are only words. What is left is the blade.
        events.push({ type: 'riteFail' });
      }
      startSwing(state, events);
      return;
    } else if (--p.repath <= 0) {
      p.path = findPath(level, p.x, p.y, e.x, e.y);
      p.repath = 6;
    }
  }

  if (advance(p, WALK_SPEED * TICK_SECONDS)) {
    events.push({ type: 'footstep', who: -1, surface: 'stone', variant: nextInt(state.rng, 4), x: p.x, y: p.y });
  }
  p.moving = p.path.length > 0;
}

function updateProjectiles(state: SimState, events: SimEvent[]): void {
  for (const q of state.projectiles) {
    if (++q.age < WATER_FLIGHT) continue;
    events.push({ type: 'splash', x: q.x1, y: q.y1 });
    for (const e of state.enemies) {
      if (!isActive(e) || distance(q.x1, q.y1, e.x, e.y) > WATER_RADIUS) continue;
      alert(state, e, events);
      // Holy water burns the thing inside the host and drops them. On a bare spirit it is
      // ruin; on a man it is only water.
      if (e.kind === 'possessed') stagger(e, STAGGER_TICKS, events);
      else if (e.kind === 'shade') damageEnemy(state, e, WATER_SPIRIT_DAMAGE, events);
      else if (e.mode !== 'flinch') {
        e.mode = 'flinch';
        e.timer = FLINCH_TICKS;
      }
    }
  }
  state.projectiles = state.projectiles.filter((q) => q.age < WATER_FLIGHT);
}

/** Route to the reachable tile furthest from the player. */
function fleeRoute(state: SimState, level: Level, e: Enemy): number[] {
  const p = state.player;
  const seen = reachable(level, Math.floor(e.x), Math.floor(e.y));
  let best = -1;
  let bestD = -1;
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] === 0) continue;
    const d = distance(p.x, p.y, (i % level.width) + 0.5, Math.floor(i / level.width) + 0.5);
    if (d > bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best < 0) return [];
  return findPath(level, e.x, e.y, (best % level.width) + 0.5, Math.floor(best / level.width) + 0.5);
}

function updateEnemy(state: SimState, level: Level, e: Enemy, events: SimEvent[]): void {
  const p = state.player;
  const spec = ENEMY_SPECS[e.kind];
  // With the player dead there is nothing left to hunt.
  if (!isActive(e) || p.action === 'dead') return;
  const d = distance(e.x, e.y, p.x, p.y);
  const step = (speed: number): void => {
    if (advance(e, speed * TICK_SECONDS)) {
      events.push({ type: 'footstep', who: e.id, surface: 'stone', variant: e.id % 4, x: e.x, y: e.y });
    }
  };

  switch (e.mode) {
    case 'idle':
      if (d <= spec.aggro && rayClear(level, e.x, e.y, p.x, p.y)) alert(state, e, events);
      break;
    case 'chase':
      if (e.kind === 'cultist' && !e.fled && e.hp < spec.hp * CULTIST_FLEE_HEALTH) {
        e.mode = 'flee';
        e.fled = true;
        e.timer = CULTIST_FLEE_TICKS;
        e.path = fleeRoute(state, level, e);
      } else if (d <= spec.startReach) {
        e.mode = 'windup';
        e.timer = spec.windup;
        e.path = [];
        face(e, p.x, p.y);
        events.push({ type: 'swing', who: e.id, x: e.x, y: e.y, fx: e.fx, fy: e.fy });
      } else {
        if (--e.repath <= 0 || e.path.length === 0) {
          // A spirit cannot cross salt: it takes the level with salted tiles walled off.
          e.path = findPath(e.kind === 'shade' ? state.spiritWorld : level, e.x, e.y, p.x, p.y);
          e.repath = 10;
        }
        step(spec.speed);
      }
      break;
    case 'windup':
      if (--e.timer <= 0) {
        // The blow falls where the player was when it began: stepping away avoids it.
        const along = ((p.x - e.x) * e.fx + (p.y - e.y) * e.fy) / Math.max(d, 1e-9);
        if (d <= spec.strikeReach && (d < 0.3 || along >= 0.3)) damagePlayer(state, spec.damage, events);
        e.mode = 'recover';
        e.timer = spec.recover;
      }
      break;
    case 'recover':
    case 'flinch':
      if (--e.timer <= 0) {
        e.mode = 'chase';
        e.repath = 0;
      }
      break;
    case 'stagger':
      // The rite holds the host down for as long as it lasts.
      if (p.action === 'rite' && p.riteTarget === e.id) break;
      if (--e.timer <= 0) {
        // Left alone, the thing inside a host gathers itself.
        if (e.kind === 'possessed') e.hp = Math.max(e.hp, Math.ceil(spec.hp / 2));
        e.mode = 'chase';
        e.repath = 0;
      }
      break;
    case 'flee':
      step(CULTIST_FLEE_SPEED);
      if (--e.timer <= 0) {
        e.mode = 'chase';
        e.repath = 0;
      }
      break;
  }
}

/** Keep bodies from standing inside one another. Fixed pair order keeps it deterministic. */
function separate(state: SimState, level: Level): void {
  const list = state.enemies;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      // Shades have no bodies to keep apart.
      if (!a || !b || !isActive(a) || !isActive(b) || a.kind === 'shade' || b.kind === 'shade') continue;
      const d = distance(a.x, a.y, b.x, b.y);
      if (d >= ENEMY_SPACING) continue;
      const ux = d > 1e-9 ? (b.x - a.x) / d : 1;
      const uy = d > 1e-9 ? (b.y - a.y) / d : 0;
      const push = (ENEMY_SPACING - d) / 2;
      if (isClear(level, a.x - ux * push, a.y - uy * push)) {
        a.x -= ux * push;
        a.y -= uy * push;
      }
      if (isClear(level, b.x + ux * push, b.y + uy * push)) {
        b.x += ux * push;
        b.y += uy * push;
      }
    }
  }
}

/**
 * Advance one tick. Mutates `state`; returns what happened for render and audio to read.
 * `level` is the level the state was created from; the rules run on `state.world`, which
 * is that level with any opened doors.
 */
export function step(state: SimState, level: Level, commands: readonly Command[]): SimEvent[] {
  if (level.name !== state.world.name) throw new Error(`state belongs to ${state.world.name}, not ${level.name}`);
  const world = state.world;
  const events: SimEvent[] = [];
  if (state.player.bell > 0) state.player.bell--;
  if (state.player.action !== 'dead') for (const c of commands) applyCommand(state, world, c, events);
  updatePlayer(state, world, events);
  updateSight(state, events);
  updatePickups(state, events);
  updateProjectiles(state, events);
  // Shades can rise during the loop; they first act on the next tick.
  const acting = state.enemies.length;
  for (let i = 0; i < acting; i++) {
    const e = state.enemies[i];
    if (e) updateEnemy(state, world, e, events);
  }
  separate(state, world);
  // The room is cleared when everyone who was in it is dealt with. Shades come and go.
  const residents = state.enemies.filter((e) => e.kind !== 'shade');
  if (state.outcome === 'none' && residents.length > 0 && !residents.some(isActive)) {
    state.outcome = 'cleared';
    events.push({ type: 'cleared' });
  }
  computeVisibility(world, state.player.x, state.player.y, state.visible);
  state.tick++;
  return events;
}

/** Run a whole command log from a fresh state. */
export function replay(level: Level, seed: number, log: readonly LoggedCommand[], ticks: number): SimState {
  const state = createState(level, seed);
  let i = 0;
  while (state.tick < ticks) {
    const commands: Command[] = [];
    while (i < log.length && (log[i]?.tick ?? Infinity) <= state.tick) {
      const entry = log[i++];
      if (entry) commands.push(entry.command);
    }
    step(state, level, commands);
  }
  return state;
}
