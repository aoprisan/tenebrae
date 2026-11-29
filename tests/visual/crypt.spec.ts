import { expect, test, type Page } from '@playwright/test';

// The debug hook src/app/main.ts puts on window.
declare global {
  interface Window {
    tenebrae?: {
      tick: number;
      hash: string;
      drawCalls: number;
      player: { x: number; y: number; moving: boolean };
      log: readonly unknown[];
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

test('only palette colours reach the screen, and the lantern lights something', async ({ page }) => {
  await ready(page, '?seed=1&freeze=120');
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
