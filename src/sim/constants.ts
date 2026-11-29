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

// --- Combat (PLAN.md section 7). Durations are in ticks. ---

export const HEALTH_MAX = 100;
export const FAITH_MAX = 100;
export const FAITH_START = 50;

/** Distance at which the player stops closing and acts on a target. */
export const ENGAGE_RANGE = 1.1;

export const BLADE_REACH = 1.35;
/** Cosine of the half-angle of the blade's arc (about 35 degrees either side): one target, or two shoulder to shoulder. */
export const BLADE_ARC = 0.82;
export const BLADE_WINDUP = 5;
export const BLADE_RECOVER = 9;
export const BLADE_DAMAGE_MIN = 20;
export const BLADE_DAMAGE_SPREAD = 11;

/** A struck enemy loses its footing and whatever blow it was preparing. */
export const FLINCH_TICKS = 8;
/** A possessed host at or below this share of health drops to its knees. */
export const STAGGER_HEALTH = 0.3;
export const STAGGER_TICKS = 120;

export const RITE_TICKS = 60;
export const RITE_COST = 5;
export const RITE_REWARD = 20;
/** Faith lost for killing the host instead of freeing them. */
export const KILL_HOST_FAITH = 15;

export const WATER_START = 3;
export const WATER_RANGE = 7;
export const WATER_FLIGHT = 14;
export const WATER_RADIUS = 1.5;

export const BELL_COOLDOWN = 300;
export const BELL_RADIUS = 5;
export const BELL_STUN = 75;
/** The bell carries: everything this close hears it and comes. */
export const BELL_HEARD = 10;

/** Enemies this close to one that notices the player notice too. */
export const ALERT_RADIUS = 6;
/** Bodies closer than this push apart. */
export const ENEMY_SPACING = 0.7;

// --- Second sight, shades and salt (PLAN.md section 7). ---

/** Second sight costs one point of faith every this many ticks. */
export const SIGHT_DRAIN_TICKS = 20;
/** Attention gathered before the first shade comes, in ticks of second sight. */
export const ATTENTION_FIRST = 240;
/** Attention between one shade and the next. */
export const ATTENTION_NEXT = 180;
/** With the sight closed, attention drains one point every this many ticks. */
export const ATTENTION_DECAY_TICKS = 2;
export const SHADES_MAX = 4;
/** Shades rise between these distances from the player, metres. */
export const SHADE_RISE_MIN = 5;
export const SHADE_RISE_MAX = 9;
/** Holy water is heavy damage to a spirit. */
export const WATER_SPIRIT_DAMAGE = 60;

export const SALT_START = 8;
/** How far from the player a tile can be salted, metres to its centre. */
export const SALT_REACH = 2.3;
/** A hidden door opens to a player this close who has the sight open. */
export const DOOR_REACH = 1.6;
export const PICKUP_REACH = 0.7;
export const PICKUP_WATER = 2;
export const PICKUP_SALT = 8;
