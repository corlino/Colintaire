/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { scoresDevApi } from './server/devPlugin.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
// Vercel builds without a .git folder but exposes the commit in an env var.
let sha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? 'dev';
if (sha === 'dev') {
  try {
    sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    /* not a git checkout */
  }
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // /api/scores from memory in dev and preview; Vercel serves api/scores.mjs in production.
    scoresDevApi(),
    // Web manifest + precaching service worker (TAD §15.2–15.3, U26). Updates are applied by src/pwa.ts.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon-32.png'],
      manifest: {
        name: 'Colintaire',
        short_name: 'Colintaire',
        description: 'Klondike Solitaire with a 5+2 tableau.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#101010',
        theme_color: '#101010',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
        // Full-size card art is only for the inspect view: fetch on demand, then keep it for offline use.
        globIgnores: ['**/art/**/large/**'],
        runtimeCaching: [
          {
            // URLs carry ?v=<content hash> (npm run assets), so replaced art is a new URL; the cached copy is shown at once and refreshed in the background.
            urlPattern: /\/art\/.+\/large\/.+\.webp(\?v=[0-9a-f]+)?$/,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'card-art-large', expiration: { maxEntries: 120 } },
          },
        ],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  define: { __APP_VERSION__: JSON.stringify(`v${pkg.version} · ${sha}`) },
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    coverage: { include: ['src/engine/**'], provider: 'v8' },
  },
});
