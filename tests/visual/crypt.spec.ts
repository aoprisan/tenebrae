import { expect, test, type Page } from '@playwright/test';

// The debug hook src/app/main.ts puts on window.
declare global {
  interface Window {
    tenebrae?: {
      tick: number;
      hash: string;
      drawCalls: number;
      outcome: string;
      player: { x: number; y: number; moving: boolean; health: number; faith: number; water: number; salt: number; bell: number; sight: boolean; action: string };
      doors: readonly boolean[];
      salted: readonly (readonly [number, number])[];
      enemies: readonly { id: number; kind: string; mode: string; hp: number; x: number; y: number }[];
      log: readonly unknown[];
      project(x: number, y: number, height: number): { x: number; y: number };
    };
  }
}

// The mortal rows of the palette (PLAN.md section 5).
const PALETTE = ['#0b0a0c', '#1c1a1e', '#3a2a26', '#5c1a1b', '#b89b4a', '#e08a2c', '#f2d38a', '#6f8f72', '#cfc6b0'];

async function ready(page: Page, query: string): Promise<void> {
  await page.goto(query);
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1');
}

/** Distinct colours in a PNG, decoded by the browser. */
async function colours(page: Page, png: Buffer): Promise<string[]> {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, img.width, img.height).data;
    const seen = new Set<string>();
    for (let i = 0; i < data.length; i += 4) {
      seen.add('#' + [data[i], data[i + 1], data[i + 2]].map((v) => (v ?? 0).toString(16).padStart(2, '0')).join(''));
    }
    return [...seen];
  }, png.toString('base64'));
}

test('the crypt at seed 1, tick 120', async ({ page }) => {
  await ready(page, '?seed=1&freeze=120');
  await expect(page).toHaveScreenshot('crypt.png');
});

test('a fight in the arena at seed 1, tick 45', async ({ page }) => {
  await ready(page, '?level=arena&seed=1&freeze=45');
  await expect(page).toHaveScreenshot('arena.png');
});

test('second sight in the crypt at seed 1, tick 120', async ({ page }) => {
  await ready(page, '?seed=1&freeze=120&sight=1');
  await expect(page).toHaveScreenshot('crypt-sight.png');
});

test('second sight shows only coal and the astral rows', async ({ page }) => {
  await ready(page, '?seed=1&freeze=120&sight=1&hud=0');
  const seen = await colours(page, await page.screenshot());
  expect(seen.filter((c) => !['#0b0a0c', '#2a2350', '#6b4fa3', '#b9c4ff'].includes(c))).toEqual([]);
  expect(seen).toEqual(expect.arrayContaining(['#2a2350', '#6b4fa3', '#b9c4ff']));
});

// The HUD is DOM: its colours are palette colours, but text edges are anti-aliased by the
// browser. The palette rule is checked on the rendered view alone.
test('only palette colours reach the screen, and the lantern lights something', async ({ page }) => {
  await ready(page, '?seed=1&freeze=120&hud=0');
  const seen = await colours(page, await page.screenshot());
  expect(seen.filter((c) => !PALETTE.includes(c))).toEqual([]);
  expect(seen).toEqual(expect.arrayContaining(['#0b0a0c', '#3a2a26', '#b89b4a', '#f2d38a']));
});

test('a frozen frame is reproducible and stays within the draw-call budget', async ({ page }) => {
  await ready(page, '?seed=1&freeze=120');
  const first = await page.evaluate(() => ({ hash: window.tenebrae?.hash, tick: window.tenebrae?.tick, calls: window.tenebrae?.drawCalls }));
  expect(first.tick).toBe(120);
  expect(first.calls).toBeGreaterThan(0);
  expect(first.calls).toBeLessThan(150);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1');
  expect(await page.evaluate(() => window.tenebrae?.hash)).toBe(first.hash);
});

test('tap to walk: the exorcist goes where the floor is tapped', async ({ page }) => {
  await ready(page, '?seed=1');
  const start = await page.evaluate(() => window.tenebrae?.player);
  const view = page.viewportSize();
  if (!view || !start) throw new Error('page not ready');
  // Screen-right is +x -y on the grid and screen-down is +x +y; the view centres on the
  // exorcist's chest, not his feet. This point is open floor about 2.6 m east, 0.6 m north.
  await page.mouse.click(view.width / 2 + 100, view.height / 2 + 60);
  await expect.poll(() => page.evaluate(() => window.tenebrae?.log.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.tenebrae?.player.moving), { timeout: 15000 }).toBe(false);
  const end = await page.evaluate(() => window.tenebrae?.player);
  expect(end?.x).toBeGreaterThan(start.x + 1.5);
  expect(end?.y).toBeLessThan(start.y);
});

test('the HUD: two candles that burn down, and thumb-sized tool slots', async ({ page }) => {
  await ready(page, '?level=arena&seed=1');
  for (const slot of await page.locator('.slot').all()) {
    const box = await slot.boundingBox();
    expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(48);
  }
  const height = (kind: string): Promise<number> => page.locator(`.candle.${kind} .wax`).evaluate((el) => el.getBoundingClientRect().height);
  const full = await height('health');
  expect(await height('faith')).toBeLessThan(full);
  // Stand still in the arena: the first blow lands within a couple of seconds.
  await expect.poll(() => page.evaluate(() => window.tenebrae?.player.health), { timeout: 15000 }).toBeLessThan(100);
  await expect.poll(() => height('health')).toBeLessThan(full);
});

test('the bell stuns the possessed and a tap on a kneeling host starts the rite', async ({ page }) => {
  await ready(page, '?level=arena&seed=1');
  await page.locator('.slot.bell').click();
  await expect.poll(() => page.evaluate(() => window.tenebrae?.enemies.filter((e) => e.mode === 'stagger').length)).toBe(2);
  expect(await page.evaluate(() => window.tenebrae?.player.bell)).toBeGreaterThan(0);
  const chest = await page.evaluate(() => {
    const e = window.tenebrae?.enemies[0];
    return e ? window.tenebrae?.project(e.x, e.y, 0.9) : undefined;
  });
  if (!chest) throw new Error('no enemy');
  await page.mouse.click(chest.x, chest.y);
  await expect.poll(() => page.evaluate(() => window.tenebrae?.log.length)).toBe(2);
  // He walks to the host and begins: faith is spent on the attempt whether or not it holds.
  await expect.poll(() => page.evaluate(() => window.tenebrae?.player.faith), { timeout: 15000 }).not.toBe(50);
});

test('holy water: arm the slot, tap the floor, a vial is thrown', async ({ page }) => {
  await ready(page, '?level=arena&seed=1');
  await page.locator('.slot.water').click();
  await expect(page.locator('.slot.water')).toHaveClass(/active/);
  const view = page.viewportSize();
  if (!view) throw new Error('no viewport');
  await page.mouse.click(view.width / 2 + 60, view.height / 2 + 40);
  await expect.poll(() => page.evaluate(() => window.tenebrae?.player.water)).toBe(2);
  await expect(page.locator('.slot.water .count')).toHaveText('2');
  await expect(page.locator('.slot.blade')).toHaveClass(/active/);
});

test('the eye opens second sight, and faith burns while it is open', async ({ page }) => {
  await ready(page, '?level=arena&seed=1');
  await page.locator('.slot.eye').click();
  await expect.poll(() => page.evaluate(() => window.tenebrae?.player.sight)).toBe(true);
  await expect(page.locator('.slot.eye')).toHaveClass(/active/);
  await expect.poll(() => page.evaluate(() => window.tenebrae?.player.faith), { timeout: 15000 }).toBeLessThan(50);
  await page.locator('.slot.eye').click();
  await expect.poll(() => page.evaluate(() => window.tenebrae?.player.sight)).toBe(false);
});

test('salt is drawn with the finger, a tile at a time', async ({ page }) => {
  await ready(page, '?seed=1');
  await page.locator('.slot.salt').click();
  await expect(page.locator('.slot.salt')).toHaveClass(/active/);
  const at = (x: number, y: number): Promise<{ x: number; y: number } | undefined> => page.evaluate(([gx, gy]) => window.tenebrae?.project(gx ?? 0, gy ?? 0, 0), [x, y]);
  const from = await at(3.5, 8.5);
  const to = await at(3.5, 10.5);
  if (!from || !to) throw new Error('page not ready');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.tenebrae?.salted)).toEqual([
    [3, 8],
    [3, 9],
    [3, 10],
  ]);
  expect(await page.evaluate(() => window.tenebrae?.player.salt)).toBe(5);
  await expect(page.locator('.slot.salt .count')).toHaveText('5');
  // Pouring salt is not walking.
  expect(await page.evaluate(() => window.tenebrae?.player.x)).toBe(2.5);
});

test('the hidden door: found by walking to it with the sight open', async ({ page }) => {
  await ready(page, '?seed=1');
  expect(await page.evaluate(() => window.tenebrae?.doors)).toEqual([false]);
  await page.locator('.slot.eye').click();
  // Two taps: in portrait the door is off the side of the screen from the stair foot.
  for (const [x, y] of [
    [3.5, 6.5],
    [5.5, 4.6],
  ] as const) {
    const at = await page.evaluate(([gx, gy]) => window.tenebrae?.project(gx ?? 0, gy ?? 0, 0), [x, y]);
    if (!at) throw new Error('page not ready');
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => page.evaluate(() => window.tenebrae?.player.moving)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.tenebrae?.player.moving), { timeout: 20000 }).toBe(false);
  }
  await expect.poll(() => page.evaluate(() => window.tenebrae?.doors), { timeout: 10000 }).toEqual([true]);
});

test('the room can be lost, and begun again', async ({ page }) => {
  await ready(page, '?level=arena&seed=1');
  await expect.poll(() => page.evaluate(() => window.tenebrae?.outcome), { timeout: 30000 }).toBe('dead');
  await expect(page.locator('.notice')).toContainText('You are dead');
  await page.locator('.notice').click();
  await expect(page.locator('.notice')).toBeHidden();
  expect(await page.evaluate(() => window.tenebrae?.player.health)).toBe(100);
  expect(await page.evaluate(() => window.tenebrae?.tick)).toBeLessThan(60);
});

test('is installable: manifest, icons and service worker', async ({ page, request }) => {
  await page.goto('');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const manifestUrl = new URL(href ?? '', page.url());
  const manifest = (await (await request.get(manifestUrl.href)).json()) as {
    start_url: string;
    icons: { src: string; sizes: string }[];
  };
  expect(manifest.start_url).toBe('/tenebrae/');
  expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const icon of manifest.icons) {
    const res = await request.get(new URL(icon.src, manifestUrl).href);
    expect(res.ok(), icon.src).toBe(true);
  }
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe('/tenebrae/');
});
