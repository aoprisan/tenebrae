import { expect, test } from '@playwright/test';

test('boots to a blank coal screen', async ({ page }) => {
  await page.goto('?seed=1&freeze=0');
  await expect(page.locator('html')).toHaveAttribute('data-ready', '1');
  await expect(page).toHaveScreenshot('blank.png');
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
