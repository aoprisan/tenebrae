import { ATTENTION_FIRST, FAITH_START, HEALTH_MAX, SALT_START, WATER_START } from './constants.ts';
import { Tile, type EnemyKind, type Level, type PickupKind } from './level.ts';
import { computeVisibility } from './los.ts';
import { createPrng, type Prng } from './prng.ts';

/** Anything that walks a route across the grid. */
export interface Mover {
  x: number;
  y: number;
  /** Facing, a unit vector on the grid. */
  fx: number;
  fy: number;
  /** Remaining waypoints, flat [x0, y0, x1, y1, ...]. */
  path: number[];
  /** Total distance walked, metres. Drives footfalls and the walk animation. */
  walked: number;
}

export const PLAYER_ACTIONS = ['none', 'swing', 'rite', 'dead'] as const;
export type PlayerAction = (typeof PLAYER_ACTIONS)[number];

export interface Player extends Mover {
  moving: boolean;
  /** Physical harm. At 0 the player is dead. */
  health: number;
  /** 0..100. Powers rites; at 0 they fail. */
  faith: number;
  /** Holy water vials carried. */
  water: number;
  /** Ticks until the bell can be rung again. */
  bell: number;
  /** Measures of salt carried; one salts one tile. */
  salt: number;
  /** Second sight is open. */
  sight: boolean;
  /** Ticks the sight has been open since faith was last charged for it. */
  sightTicks: number;
  action: PlayerAction;
  /** Ticks spent in the current action. */
  actionTick: number;
  /** Enemy id the player is closing on to strike or exorcise, or -1. */
  intent: number;
  /** Enemy id being exorcised, or -1. */
  riteTarget: number;
  /** Ticks until the route to the intent is recomputed. */
  repath: number;
}

export const ENEMY_MODES = ['idle', 'chase', 'windup', 'recover', 'flinch', 'stagger', 'flee', 'dead', 'freed'] as const;
export type EnemyMode = (typeof ENEMY_MODES)[number];

export interface Enemy extends Mover {
  id: number;
  kind: EnemyKind;
  hp: number;
  mode: EnemyMode;
  /** Ticks left in a timed mode. */
  timer: number;
  repath: number;
  /** A cultist's nerve breaks only once. */
  fled: boolean;
}

/** A thrown vial of holy water in flight. */
export interface Projectile {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  age: number;
}

export type Outcome = 'none' | 'dead' | 'cleared';

export interface SimState {
  tick: number;
  rng: Prng;
  player: Player;
  enemies: Enemy[];
  projectiles: Projectile[];
  outcome: Outcome;
  /** Hidden: what the sight has drawn towards the player. Never shown. */
  attention: number;
  /** The attention at which the next shade rises. */
  nextShade: number;
  /** Per hidden door: has it been opened. */
  doors: boolean[];
  /** Per pickup: has it been taken. */
  taken: boolean[];
  /** 1 on tiles that have been salted. */
  salt: Uint8Array;
  /**
   * The level as it now stands: a copy whose tiles, `solid` and `opaque` change when a
   * hidden door opens. Derived from the level and `doors`.
   */
  world: Level;
  /** The same level as a spirit finds it: salted tiles are walls. Derived from `world` and `salt`. */
  spiritWorld: Level;
  /** Line of sight from the player, one 0/1 per tile. Derived from the player's position. */
  visible: Uint8Array;
}

export type Command =
  | { type: 'walkTo'; x: number; y: number }
  | { type: 'stop' }
  /** Close on an enemy and strike it once; if it is a staggered host, exorcise it instead. */
  | { type: 'engage'; target: number }
  | { type: 'throw'; x: number; y: number }
  | { type: 'bell' }
  /** Open or close second sight. */
  | { type: 'sight' }
  /** Pour salt on the tile (x, y). */
  | { type: 'salt'; x: number; y: number };

/** A command stamped with the tick whose step consumed it. A run replays from (seed, log). */
export interface LoggedCommand {
  tick: number;
  command: Command;
}

export type Surface = 'stone';

/** `who` is an enemy id, or -1 for the player. */
export type SimEvent =
  | { type: 'footstep'; who: number; surface: Surface; variant: number; x: number; y: number }
  | { type: 'swing'; who: number; x: number; y: number; fx: number; fy: number }
  | { type: 'hit'; who: number; damage: number; x: number; y: number }
  | { type: 'alert'; who: number }
  | { type: 'stagger'; who: number }
  | { type: 'death'; who: number; kind: EnemyKind }
  | { type: 'freed'; who: number; x: number; y: number }
  | { type: 'riteStart'; who: number }
  | { type: 'riteBroken' }
  | { type: 'riteFail' }
  | { type: 'throw' }
  | { type: 'splash'; x: number; y: number }
  | { type: 'bell'; x: number; y: number }
  | { type: 'sight'; on: boolean }
  | { type: 'shadeRise'; who: number; x: number; y: number }
  | { type: 'salt'; x: number; y: number }
  | { type: 'doorFound'; door: number; x: number; y: number }
  | { type: 'pickup'; kind: PickupKind; x: number; y: number }
  | { type: 'playerDied' }
  | { type: 'cleared' };

/** True while an enemy can still act or be acted on. */
export function isActive(e: Enemy): boolean {
  return e.mode !== 'dead' && e.mode !== 'freed';
}

export function createState(level: Level, seed: number): SimState {
  const world: Level = { ...level, tiles: level.tiles.slice(), solid: level.solid.slice(), opaque: level.opaque.slice() };
  const state: SimState = {
    tick: 0,
    rng: createPrng(seed),
    player: {
      x: level.spawn.x,
      y: level.spawn.y,
      fx: 1,
      fy: 0,
      path: [],
      walked: 0,
      moving: false,
      health: HEALTH_MAX,
      faith: FAITH_START,
      water: WATER_START,
      bell: 0,
      salt: SALT_START,
      sight: false,
      sightTicks: 0,
      action: 'none',
      actionTick: 0,
      intent: -1,
      riteTarget: -1,
      repath: 0,
    },
    enemies: level.enemies.map((spawn, id) => ({
      id,
      kind: spawn.kind,
      x: spawn.x,
      y: spawn.y,
      fx: -1,
      fy: 0,
      path: [],
      walked: 0,
      hp: ENEMY_SPECS[spawn.kind].hp,
      mode: 'idle',
      timer: 0,
      repath: 0,
      fled: false,
    })),
    projectiles: [],
    outcome: 'none',
    attention: 0,
    nextShade: ATTENTION_FIRST,
    doors: level.doors.map(() => false),
    taken: level.pickups.map(() => false),
    salt: new Uint8Array(level.width * level.height),
    world,
    spiritWorld: { ...world, solid: world.solid.slice() },
    visible: new Uint8Array(level.width * level.height),
  };
  computeVisibility(level, state.player.x, state.player.y, state.visible);
  return state;
}

export interface EnemySpec {
  hp: number;
  /** Metres per second. The player walks at 2.4. */
  speed: number;
  /** Notices the player within this distance, given line of sight. */
  aggro: number;
  /** Starts a blow when the player is this close. */
  startReach: number;
  /** The blow lands if the player is still this close when it falls. */
  strikeReach: number;
  windup: number;
  recover: number;
  damage: number;
}

export const ENEMY_SPECS: Record<EnemyKind, EnemySpec> = {
  // Fast melee: it outruns the player, but its blow is slow enough to step out of.
  possessed: { hp: 75, speed: 3, aggro: 7, startReach: 1.1, strikeReach: 1.5, windup: 12, recover: 18, damage: 20 },
  // A man with a knife: slower, quicker to strike, and he runs when badly hurt.
  cultist: { hp: 45, speed: 2, aggro: 7, startReach: 1, strikeReach: 1.4, windup: 9, recover: 20, damage: 12 },
  // Slow and certain. It cannot be seen without the sight, and it does not stop coming.
  shade: { hp: 40, speed: 1.7, aggro: Infinity, startReach: 0.9, strikeReach: 1.3, windup: 14, recover: 22, damage: 14 },
};

const KINDS: readonly EnemyKind[] = ['possessed', 'cultist', 'shade'];

/** Open a hidden door: the tile becomes floor in the level as it stands. */
export function openDoor(state: SimState, door: number): void {
  const at = state.world.doors[door];
  if (!at || state.doors[door]) return;
  const i = at.y * state.world.width + at.x;
  state.doors[door] = true;
  state.world.tiles[i] = Tile.Floor;
  state.world.solid[i] = 0;
  state.world.opaque[i] = 0;
  state.spiritWorld.solid[i] = state.salt[i] ?? 0;
}

/** A cultist below this share of health runs. */
export const CULTIST_FLEE_HEALTH = 0.35;
export const CULTIST_FLEE_TICKS = 120;
export const CULTIST_FLEE_SPEED = 2.7;

/** FNV-1a over the exact bits of everything that is not derived. */
export function hashState(state: SimState): string {
  const p = state.player;
  const n: number[] = [state.tick, state.rng.state, ['none', 'dead', 'cleared'].indexOf(state.outcome)];
  const mover = (m: Mover): void => {
    n.push(m.x, m.y, m.fx, m.fy, m.walked, m.path.length, ...m.path);
  };
  mover(p);
  n.push(p.moving ? 1 : 0, p.health, p.faith, p.water, p.bell, p.salt, p.sight ? 1 : 0, p.sightTicks, PLAYER_ACTIONS.indexOf(p.action), p.actionTick, p.intent, p.riteTarget, p.repath);
  for (const e of state.enemies) {
    mover(e);
    n.push(e.id, KINDS.indexOf(e.kind), e.hp, ENEMY_MODES.indexOf(e.mode), e.timer, e.repath, e.fled ? 1 : 0);
  }
  for (const q of state.projectiles) n.push(q.x0, q.y0, q.x1, q.y1, q.age);
  n.push(state.attention, state.nextShade, ...state.doors.map(Number), ...state.taken.map(Number));
  state.salt.forEach((v, i) => {
    if (v !== 0) n.push(i);
  });
  const bytes = new Uint8Array(new Float64Array(n).buffer);
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}
