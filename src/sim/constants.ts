/** Fixed simulation rate. Everything in src/sim advances in whole ticks. */
export const TICK_HZ = 30;
export const TICK_SECONDS = 1 / TICK_HZ;

/** Diablo 1 pace: a deliberate walk, metres per second. */
export const WALK_SPEED = 2.4;
/** Half-width of the player's footprint, metres. Must stay below 0.5 (half a tile). */
export const PLAYER_RADIUS = 0.3;
/** Distance between footfalls, metres. */
export const STRIDE = 0.72;
/** Lantern reach in tiles (PLAN.md section 5, Light). */
export const LANTERN_RADIUS = 6;
