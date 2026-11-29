/**
 * Level data: a tile grid (1 tile = 1 m) plus props and fixed lights.
 * Grid x maps to world x and grid y to world z; (0, 0) is the far corner on screen.
 */
export const Tile = { Wall: 0, Floor: 1, Niche: 2, Stair: 3 } as const;
export type TileKind = (typeof Tile)[keyof typeof Tile];

export type PropKind = 'pillar' | 'tomb' | 'altar' | 'candle';

/** A solid object standing on floor tiles. `x`, `y` is its centre; `w`, `d` its footprint in metres. */
export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  w: number;
  d: number;
}

export type EnemyKind = 'possessed' | 'cultist';

export interface EnemySpawn {
  kind: EnemyKind;
  x: number;
  y: number;
}

/** Direction a recess opens towards: plus/minus grid x or y. */
export type Facing = 'px' | 'nx' | 'py' | 'ny';

/** A run of niche or stair tiles set into a wall. */
export interface Recess {
  kind: 'niche' | 'stair';
  x: number;
  y: number;
  w: number;
  h: number;
  face: Facing;
}

/** A fixed secondary light. `id` seeds its flicker. */
export interface LightSource {
  id: number;
  x: number;
  y: number;
  height: number;
}

export interface Level {
  name: string;
  width: number;
  height: number;
  tiles: Uint8Array;
  /** 1 where an actor cannot stand. */
  solid: Uint8Array;
  /** 1 where sight and lantern light are blocked. */
  opaque: Uint8Array;
  props: Prop[];
  recesses: Recess[];
  lights: LightSource[];
  spawn: { x: number; y: number };
  enemies: EnemySpawn[];
}

export function inBounds(level: Level, tx: number, ty: number): boolean {
  return tx >= 0 && ty >= 0 && tx < level.width && ty < level.height;
}

export function tileAt(level: Level, tx: number, ty: number): TileKind {
  if (!inBounds(level, tx, ty)) return Tile.Wall;
  return (level.tiles[ty * level.width + tx] ?? Tile.Wall) as TileKind;
}

export function isSolid(level: Level, tx: number, ty: number): boolean {
  return !inBounds(level, tx, ty) || level.solid[ty * level.width + tx] !== 0;
}

export function isOpaque(level: Level, tx: number, ty: number): boolean {
  return !inBounds(level, tx, ty) || level.opaque[ty * level.width + tx] !== 0;
}

interface Run {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Group equal characters into straight runs, preferring horizontal ones. */
function runs(rows: readonly string[], ch: string): Run[] {
  const seen = new Set<string>();
  const out: Run[] = [];
  const at = (x: number, y: number): boolean => rows[y]?.[x] === ch && !seen.has(`${x},${y}`);
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < (rows[y]?.length ?? 0); x++) {
      if (!at(x, y)) continue;
      let w = 1;
      let h = 1;
      if (at(x + 1, y)) while (at(x + w, y)) w++;
      else while (at(x, y + h)) h++;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) seen.add(`${x + i},${y + j}`);
      out.push({ x, y, w, h });
    }
  }
  return out;
}

/**
 * Build a level from an ASCII map.
 *
 *   #  wall            .  floor           @  floor, player spawn
 *   n  burial niche    S  stair           P  pillar
 *   T  tomb chest      A  altar           c  candle stand (a light)
 *   p  floor, a possessed host            k  floor, a cultist with a knife
 *
 * Adjacent n, S, T and A tiles merge into one piece.
 */
export function parseLevel(name: string, rows: readonly string[]): Level {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const level: Level = {
    name,
    width,
    height,
    tiles: new Uint8Array(width * height),
    solid: new Uint8Array(width * height),
    opaque: new Uint8Array(width * height),
    props: [],
    recesses: [],
    lights: [],
    spawn: { x: 0.5, y: 0.5 },
    enemies: [],
  };
  let spawned = false;
  for (let y = 0; y < height; y++) {
    const row = rows[y] ?? '';
    if (row.length !== width) throw new Error(`${name}: row ${y} has length ${row.length}, expected ${width}`);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const ch = row[x];
      let tile: TileKind = Tile.Floor;
      let solid = false;
      let opaque = false;
      switch (ch) {
        case '#':
          tile = Tile.Wall;
          solid = opaque = true;
          break;
        case '.':
          break;
        case '@':
          level.spawn = { x: x + 0.5, y: y + 0.5 };
          spawned = true;
          break;
        case 'p':
          level.enemies.push({ kind: 'possessed', x: x + 0.5, y: y + 0.5 });
          break;
        case 'k':
          level.enemies.push({ kind: 'cultist', x: x + 0.5, y: y + 0.5 });
          break;
        case 'n':
          tile = Tile.Niche;
          solid = true;
          break;
        case 'S':
          tile = Tile.Stair;
          solid = true;
          break;
        case 'P':
          level.props.push({ kind: 'pillar', x: x + 0.5, y: y + 0.5, w: 1, d: 1 });
          solid = opaque = true;
          break;
        case 'c':
          level.props.push({ kind: 'candle', x: x + 0.5, y: y + 0.5, w: 1, d: 1 });
          level.lights.push({ id: level.lights.length, x: x + 0.5, y: y + 0.5, height: 1.45 });
          solid = true;
          break;
        case 'T':
        case 'A':
          solid = true;
          break;
        default:
          throw new Error(`${name}: unknown tile '${ch}' at ${x},${y}`);
      }
      level.tiles[i] = tile;
      level.solid[i] = solid ? 1 : 0;
      level.opaque[i] = opaque ? 1 : 0;
    }
  }
  if (!spawned) throw new Error(`${name}: no spawn`);

  for (const [ch, kind] of [['T', 'tomb'], ['A', 'altar']] as const) {
    for (const r of runs(rows, ch)) level.props.push({ kind, x: r.x + r.w / 2, y: r.y + r.h / 2, w: r.w, d: r.h });
  }

  const floor = (x: number, y: number): boolean => tileAt(level, x, y) === Tile.Floor;
  for (const r of runs(rows, 'n')) {
    // A niche opens along its long side.
    let face: Facing;
    if (r.h === 1 && (r.w > 1 || floor(r.x, r.y + 1) || floor(r.x, r.y - 1))) face = floor(r.x, r.y + 1) ? 'py' : 'ny';
    else face = floor(r.x + 1, r.y) ? 'px' : 'nx';
    level.recesses.push({ kind: 'niche', ...r, face });
  }
  for (const r of runs(rows, 'S')) {
    // A stair opens at one end and climbs away from it.
    let face: Facing;
    if (floor(r.x + r.w, r.y)) face = 'px';
    else if (floor(r.x - 1, r.y)) face = 'nx';
    else if (floor(r.x, r.y + r.h)) face = 'py';
    else face = 'ny';
    level.recesses.push({ kind: 'stair', ...r, face });
  }
  return level;
}
