import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { PALETTE } from './src/render/palette.ts';

const base = '/tenebrae/';

export default defineConfig({
  base,
  // The real budget is 500 kB gzipped (PLAN.md section 10); three.js alone trips the raw-size warning.
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  preview: { port: 4173, strictPort: true },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'tenebrae',
        short_name: 'tenebrae',
        description: 'A parish exorcist in 1970s London. Fifteen candles; one goes out each time you fail.',
        lang: 'en-GB',
        start_url: base,
        scope: base,
        display: 'fullscreen',
        display_override: ['fullscreen', 'standalone'],
        orientation: 'any',
        theme_color: PALETTE.coal,
        background_color: PALETTE.coal,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,png,webmanifest}'] },
    }),
  ],
});
