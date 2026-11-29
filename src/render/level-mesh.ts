import type { BufferGeometry } from 'three';
import { Tile, tileAt, type Level, type Recess } from '../sim/level.ts';
import { MeshBuilder } from './builder.ts';
import * as kit from './kit.ts';

/**
 * Height of the masonry on a tile. The camera looks from +x +z, so a wall with floor
 * directly behind it would hide the room: those walls are cut away to nothing.
 */
function wallHeight(level: Level, x: number, y: number): number {
  if (tileAt(level, x, y) !== Tile.Wall) return 0;
  const floor = (tx: number, ty: number): boolean => tileAt(level, tx, ty) === Tile.Floor;
  return floor(x - 1, y) || floor(x, y - 1) || floor(x - 1, y - 1) ? 0 : kit.WALL_HEIGHT;
}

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

/** All static geometry of a level, merged into one draw call. */
export function buildLevelGeometry(level: Level): BufferGeometry {
  const b = new MeshBuilder();
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const tile = tileAt(level, x, y);
      if (tile === Tile.Floor) kit.floor(b, x, y);
      const h = wallHeight(level, x, y);
      if (h > 0) kit.wall(b, x, y, h, wallHeight(level, x + 1, y), wallHeight(level, x, y + 1));
    }
  }
  for (const r of level.recesses) {
    const { width, depth } = frameRecess(b, r);
    if (r.kind === 'niche') kit.niche(b, width, depth);
    else kit.stair(b, width, depth);
  }
  b.setFrame(0, 0);
  for (const p of level.props) {
    if (p.kind === 'pillar') kit.pillar(b, p.x, p.y);
    else if (p.kind === 'tomb') kit.tomb(b, p.x, p.y, p.w, p.d);
    else if (p.kind === 'altar') kit.altar(b, p.x, p.y, p.w, p.d);
    else kit.candleStand(b, p.x, p.y);
  }
  return b.build();
}
