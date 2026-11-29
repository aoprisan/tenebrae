/** Debug URL parameters (PLAN.md section 4). */
export interface DebugParams {
  /** Run seed. */
  seed: number;
  /** Level to load directly, if given. */
  level: string | null;
  /** Stop the simulation at this tick and hold the frame; used by visual tests. */
  freeze: number | null;
  /** Start with second sight on. */
  sight: boolean;
  /** Skip the post-process pass. */
  nopost: boolean;
  /** Draw the HUD. `?hud=0` hides it, for tests that examine the rendered view alone. */
  hud: boolean;
}

function int(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  return Number(value) >>> 0;
}

export function parseDebugParams(search: string): DebugParams {
  const q = new URLSearchParams(search);
  return {
    seed: int(q.get('seed')) ?? 1,
    level: q.get('level'),
    freeze: int(q.get('freeze')),
    sight: q.get('sight') === '1',
    nopost: q.get('nopost') === '1',
    hud: q.get('hud') !== '0',
  };
}
