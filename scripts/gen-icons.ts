// Generates the PWA icons from code: a single lit candle on coal.
// Drawn on a 32x32 grid and scaled up with nearest-neighbour, palette colours only.
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { rgb, type PaletteName } from '../src/render/palette.ts';

const GRID = 32;

/** Palette name for a cell of the 32x32 design. */
function cell(x: number, y: number): PaletteName {
  const cx = x - 15.5;
  // Flame: a teardrop, pointed at the top.
  const fy = y - 11.5;
  const halfWidth = fy < 0 ? 2.6 * (1 + fy / 6.5) : Math.sqrt(Math.max(0, 1 - (fy / 2.5) ** 2)) * 2.6;
  if (fy >= -6.5 && fy <= 2.5 && Math.abs(cx) < halfWidth) {
    return Math.abs(cx) < halfWidth - 1.2 && fy > -3.5 ? 'bone' : 'candle';
  }
  // Wick.
  if (Math.abs(cx) < 0.6 && y >= 14 && y <= 15) return 'soot';
  // Candle body, with a lit side and a shaded side.
  if (y >= 16 && y <= 25 && Math.abs(cx) < 3) return cx < -1 ? 'bone' : cx < 2 ? 'nicotine' : 'dampBrick';
  // Pricket.
  if (y >= 26 && y <= 27 && Math.abs(cx) < 6) return 'dampBrick';
  // Glow.
  const d = Math.hypot(cx, y - 11.5);
  if (d < 7.5 && (x + y) % 2 === 0) return 'oxblood';
  if (d < 10.5 && x % 2 === 0 && y % 2 === 0) return 'soot';
  return 'coal';
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/** `scale` < 1 shrinks the design inside a coal margin (maskable safe zone). */
function png(size: number, scale: number): Buffer {
  const stride = size * 3 + 1;
  const raw = Buffer.alloc(stride * size);
  const cellPx = Math.max(1, Math.floor((size * scale) / GRID));
  const offset = Math.floor((size - cellPx * GRID) / 2);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = Math.floor((x - offset) / cellPx);
      const gy = Math.floor((y - offset) / cellPx);
      const inside = gx >= 0 && gy >= 0 && gx < GRID && gy < GRID;
      const [r, g, b] = rgb(inside ? cell(gx, gy) : 'coal');
      const i = y * stride + 1 + x * 3;
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

const outDir = new URL('../public/icons/', import.meta.url);
mkdirSync(outDir, { recursive: true });
const icons: [name: string, size: number, scale: number][] = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['icon-maskable-512.png', 512, 0.7],
  ['apple-touch-icon.png', 180, 1],
  ['favicon-48.png', 48, 1],
];
for (const [name, size, scale] of icons) {
  writeFileSync(new URL(name, outDir), png(size, scale));
}
console.log(`wrote ${icons.length} icons to public/icons/`);
