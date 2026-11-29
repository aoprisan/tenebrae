import { STRIDE, TICK_SECONDS, WALK_SPEED } from './constants.ts';
import type { Level } from './level.ts';
import { computeVisibility } from './los.ts';
import { findPath } from './path.ts';
import { createPrng, nextInt, type Prng } from './prng.ts';

export interface Player {
  x: number;
  y: number;
  /** Facing, a unit vector on the grid. */
  fx: number;
  fy: number;
  /** Remaining waypoints, flat [x0, y0, x1, y1, ...]. */
  path: number[];
  /** Total distance walked, metres. Drives footfalls and the walk animation. */
  walked: number;
  moving: boolean;
}

export interface SimState {
  tick: number;
  rng: Prng;
  player: Player;
  /** Line of sight from the player, one 0/1 per tile. Derived from the player's position. */
  visible: Uint8Array;
}

export type Command = { type: 'walkTo'; x: number; y: number } | { type: 'stop' };

/** A command stamped with the tick whose step consumed it. A run replays from (seed, log). */
export interface LoggedCommand {
  tick: number;
  command: Command;
}

export type Surface = 'stone';
export type SimEvent = { type: 'footstep'; surface: Surface; variant: number; x: number; y: number };

export function createState(level: Level, seed: number): SimState {
  const state: SimState = {
    tick: 0,
    rng: createPrng(seed),
    player: { x: level.spawn.x, y: level.spawn.y, fx: 1, fy: 0, path: [], walked: 0, moving: false },
    visible: new Uint8Array(level.width * level.height),
  };
  computeVisibility(level, state.player.x, state.player.y, state.visible);
  return state;
}

function movePlayer(state: SimState, events: SimEvent[]): void {
  const p = state.player;
  let budget = WALK_SPEED * TICK_SECONDS;
  const before = Math.floor(p.walked / STRIDE);
  while (budget > 0 && p.path.length >= 2) {
    const wx = p.path[0] ?? p.x;
    const wy = p.path[1] ?? p.y;
    const dx = wx - p.x;
    const dy = wy - p.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 1e-9) {
      p.fx = dx / dist;
      p.fy = dy / dist;
    }
    if (dist <= budget) {
      p.x = wx;
      p.y = wy;
      p.path.splice(0, 2);
      p.walked += dist;
      budget -= dist;
    } else {
      p.x += p.fx * budget;
      p.y += p.fy * budget;
      p.walked += budget;
      budget = 0;
    }
  }
  p.moving = p.path.length > 0;
  if (Math.floor(p.walked / STRIDE) > before) {
    events.push({ type: 'footstep', surface: 'stone', variant: nextInt(state.rng, 4), x: p.x, y: p.y });
  }
}

/** Advance one tick. Mutates `state`; returns what happened for render and audio to read. */
export function step(state: SimState, level: Level, commands: readonly Command[]): SimEvent[] {
  const events: SimEvent[] = [];
  const p = state.player;
  for (const c of commands) {
    if (c.type === 'walkTo') p.path = findPath(level, p.x, p.y, c.x, c.y);
    else p.path = [];
  }
  movePlayer(state, events);
  computeVisibility(level, p.x, p.y, state.visible);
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

/** FNV-1a over the exact bits of everything that is not derived. */
export function hashState(state: SimState): string {
  const p = state.player;
  const floats = new Float64Array([p.x, p.y, p.fx, p.fy, p.walked, ...p.path]);
  const bytes = new Uint8Array(floats.buffer);
  let h = 0x811c9dc5;
  const mix = (b: number): void => {
    h = Math.imul(h ^ (b & 0xff), 0x01000193) >>> 0;
  };
  for (const v of [state.tick, state.rng.state, p.moving ? 1 : 0, p.path.length]) {
    mix(v);
    mix(v >>> 8);
    mix(v >>> 16);
    mix(v >>> 24);
  }
  for (const b of bytes) mix(b);
  return h.toString(16).padStart(8, '0');
}
