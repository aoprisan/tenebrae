import { parseLevel, type Level } from '../sim/level.ts';

/**
 * M1's single hand-authored room: a parish crypt.
 * The stair comes down through the west wall; the altar stands against the north wall
 * between two candles; burial niches line both back walls; a tomb chest sits mid-floor.
 * The south and east walls face away from the camera and are cut away.
 */
const CRYPT = [
  '################',
  '###nn#######nn##',
  '##....cAAAc....#',
  '##.............#',
  '#n..P.......P..#',
  '#n.............#',
  '##.............#',
  'SS@.P..TT...P..#',
  '##.............#',
  '#n.............#',
  '#n..P.......P..#',
  '##.............#',
  '##.............#',
  '################',
] as const;

export function cryptLevel(): Level {
  return parseLevel('crypt', CRYPT);
}
