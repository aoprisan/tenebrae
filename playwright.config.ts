import { defineConfig } from '@playwright/test';

// Visual tests run against the production build (`just visual` builds first).
export default defineConfig({
  testDir: 'tests/visual',
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}-{projectName}{ext}',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173/tenebrae/',
    deviceScaleFactor: 1,
  },
  // Tight enough that a missing HUD candle fails; loose enough for font differences in the one HUD digit.
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.003 } },
  projects: [
    { name: 'portrait', use: { viewport: { width: 390, height: 844 } } },
    { name: 'landscape', use: { viewport: { width: 844, height: 390 } } },
  ],
  webServer: {
    command: 'npx vite preview',
    url: 'http://localhost:4173/tenebrae/',
    reuseExistingServer: true,
  },
});
