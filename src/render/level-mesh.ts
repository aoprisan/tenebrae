import type { BufferGeometry } from 'three';
import { Tile, tileAt, type Level, type Recess, type TileKind } from '../sim/level.ts';
import { MeshBuilder } from './builder.ts';
import * as kit from './kit.ts';

function frameRecess(b: MeshBuilder, r: Recess): { width: number; depth: number } {
  switch (r.face) {
    case 'py':
      b.setFrame(r.x, r.y, 'py');
      return { width: r.w, depth: r.h };
    case 'px':
      b.setFrame(r.x, r.y + r.h, 'px');
      return { width: r.h, depth: r.w };
    case 'ny':
      b.setFrame(r.x + r.w, r.y + r.h, 'ny');
      return { width: r.w, depth: r.h };
    case 'nx':
      b.setFrame(r.x + r.w, r.y, 'nx');
      return { width: r.h, depth: r.w };
  }
}

/**
 * All static geometry of a level, merged into one draw call. `doors[d]` says whether hidden
 * door d has been opened: until it has, the door and everything behind it are built as
 * solid wall, exactly like the wall around them.
 */
export function buildLevelGeometry(level: Level, doors: readonly boolean[]): BufferGeometry {
  const { width } = level;
  const doorAt = (x: number, y: number): number => level.doors.findIndex((d) => d.x === x && d.y === y);

  /** The tile as the eye finds it. */
  const tile = (x: number, y: number): TileKind => {
    const kind = tileAt(level, x, y);
    if (x < 0 || y < 0 || x >= width || y >= level.height) return kind;
    const region = level.secret[y * width + x] ?? 0;
    if (region > 0 && !doors[region - 1]) return Tile.Wall;
    const d = doorAt(x, y);
    return d >= 0 && doors[d] ? Tile.Floor : kind;
  };

  /**
   * Height of the masonry on a tile. The camera looks from +x +z, so a wall with floor
   * behind it, within the three tiles its height would cover on screen, would hide that
   * floor: those walls are cut away to nothing.
   */
  const wallHeight = (x: number, y: number): number => {
    if (tile(x, y) !== Tile.Wall) return 0;
    for (let i = 0; i <= 3; i++) {
      for (let j = 0; j <= 3; j++) {
        if ((i !== 0 || j !== 0) && Math.abs(i - j) <= 1 && tile(x - i, y - j) === Tile.Floor) return 0;
      }
    }
    return kit.WALL_HEIGHT;
  };

  const b = new MeshBuilder();
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < width; x++) {
      if (tile(x, y) === Tile.Floor) kit.floor(b, x, y);
      const h = wallHeight(x, y);
      if (h > 0) kit.wall(b, x, y, h, wallHeight(x + 1, y), wallHeight(x, y + 1));
    }
  }
  for (const r of level.recesses) {
    const { width: w, depth } = frameRecess(b, r);
    if (r.kind === 'niche') kit.niche(b, w, depth);
    else kit.stair(b, w, depth);
  }
  b.setFrame(0, 0);
  for (const p of level.props) {
    if (p.kind === 'pillar') kit.pillar(b, p.x, p.y);
    else if (p.kind === 'tomb') kit.tomb(b, p.x, p.y, p.w, p.d);
    else if (p.kind === 'altar') kit.altar(b, p.x, p.y, p.w, p.d);
    else kit.candleStand(b, p.x, p.y);
  }

  // What only second sight shows: marks on the floor, and the outline of a door on the
  // camera-facing side of a wall that is not a wall.
  for (const m of level.marks) if (tile(m.x, m.y) === Tile.Floor) kit.floorSigil(b, m.x, m.y);
  level.doors.forEach((door, d) => {
    if (doors[d]) return;
    if (tile(door.x, door.y + 1) === Tile.Floor) {
      b.setFrame(door.x, door.y + 1, 'py');
      kit.doorSigil(b);
    } else if (tile(door.x + 1, door.y) === Tile.Floor) {
      b.setFrame(door.x + 1, door.y + 1, 'px');
      kit.doorSigil(b);
    }
  });
  return b.build();
}

/** Salt on the floor, one patch per salted tile. Rebuilt when salt is poured. */
export function buildSaltGeometry(level: Level, salt: Uint8Array): BufferGeometry {
  const b = new MeshBuilder();
  salt.forEach((v, i) => {
    if (v !== 0) kit.saltPatch(b, i % level.width, Math.floor(i / level.width));
  });
  return b.build();
}

export function buildPickupGeometry(kind: 'water' | 'salt'): BufferGeometry {
  const b = new MeshBuilder();
  if (kind === 'water') kit.waterVial(b);
  else kit.saltBag(b);
  return b.build();
}
