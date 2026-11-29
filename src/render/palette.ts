// The only colours that may reach the screen. Mirrors the table in PLAN.md section 5;
// add a colour there first, then here.
export const PALETTE = {
  coal: '#0b0a0c',
  soot: '#1c1a1e',
  dampBrick: '#3a2a26',
  oxblood: '#5c1a1b',
  nicotine: '#b89b4a',
  sodium: '#e08a2c',
  candle: '#f2d38a',
  wardGreen: '#6f8f72',
  bone: '#cfc6b0',
  astralIndigo: '#2a2350',
  astralViolet: '#6b4fa3',
  astralPale: '#b9c4ff',
} as const;

export type PaletteName = keyof typeof PALETTE;

/** `#rrggbb` -> [r, g, b] in 0..255. */
export function rgb(name: PaletteName): [number, number, number] {
  const n = parseInt(PALETTE[name].slice(1), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}
