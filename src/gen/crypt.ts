import { parseLevel, type Level } from '../sim/level.ts';

/**
 * A parish crypt. The stair comes down through the west wall; the altar stands against the
 * north wall between two candles; burial niches line both back walls; a tomb chest sits
 * mid-floor. The south and east walls face away from the camera and are cut away.
 * A cultist keeps the altar; two possessed stand in the dark at the far end.
 *
 * Left of the altar the north wall is false. Marks on the floor, seen only with second
 * sight, lead to a door that opens only to someone who can see it. Behind it is a small
 * reliquary with holy water and salt.
 */
const CRYPT = [
  '################',
  '####w.s#########',
  '####...#########',
  '##nn#D######nn##',
  '##...*cAAAc....#',
  '##......k......#',
  '#n..P*......P..#',
  '#n.............#',
  '##...*.........#',
  'SS@.P..TT...P..#',
  '##.............#',
  '#n...........p.#',
  '#n..P.......P..#',
  '##.............#',
  '##......p......#',
  '################',
] as const;

/** A bare room with all three enemies within reach of the door: for tests and tuning. */
const ARENA = [
  '##########',
  '##.......#',
  '##...p...#',
  '##@....k.#',
  '##...p...#',
  '##.......#',
  '##########',
] as const;

export const LEVEL_NAMES = ['crypt', 'arena'] as const;
export type LevelName = (typeof LEVEL_NAMES)[number];

export function cryptLevel(): Level {
  return parseLevel('crypt', CRYPT);
}

export function arenaLevel(): Level {
  return parseLevel('arena', ARENA);
}

/** The level for a `?level=` name; anything unknown is the crypt. */
export function levelByName(name: string | null): Level {
  return name === 'arena' ? arenaLevel() : cryptLevel();
}
