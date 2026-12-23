import { copyFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { BACKDROP_PATH, playgamaHtml } from './scripts/playgama-html.mjs';

const PLAYGAMA_OUT_DIR = 'dist-playgama';

/**
 * `vite build --mode playgama` (npm run build:playgama) makes a separate
 * portal build in dist-playgama/. It never touches dist/, which stays the
 * Vercel and itch.io build.
 */
function playgamaBuild() {
  return {
    name: 'count-dawn-playgama',
    transformIndexHtml: { order: 'pre', handler: playgamaHtml },
    closeBundle() {
      // Google Analytics and the cookie banner ship from public/, which Vite
      // copies as-is. Portals forbid third-party analytics, so drop them.
      for (const file of ['analytics.js', 'consent.js', 'robots.txt', 'sitemap.xml', 'llms.txt']) {
        rmSync(resolve(PLAYGAMA_OUT_DIR, file), { force: true });
      }
      // Source art the game never loads; its file names also have spaces (1.3.2).
      rmSync(resolve(PLAYGAMA_OUT_DIR, 'assets/RAW'), { recursive: true, force: true });
      // Bridge loads its config from next to index.html (Bridge required step 1).
      copyFileSync(resolve('playgama/playgama-bridge-config.json'), resolve(PLAYGAMA_OUT_DIR, 'playgama-bridge-config.json'));
      // Brick wall behind the 16:9 picture in square or tall windows (1.6.8).
      copyFileSync(resolve('playgama/backdrop.png'), resolve(PLAYGAMA_OUT_DIR, BACKDROP_PATH));
    },
  };
}

// Relative base so the static build works on Vercel and itch.io
// (itch serves the zip from a random subpath).
export default defineConfig(({ mode }) => {
  const playgama = mode === 'playgama';
  return {
    base: './',
    define: {
      __CD_TARGET__: JSON.stringify(playgama ? 'playgama' : 'web'),
    },
    plugins: playgama ? [playgamaBuild()] : [],
    // Portals forbid external analytics (Playgama 1.2.4): the Vercel loaders
    // are swapped for no-ops so they never ship in the portal build.
    resolve: playgama
      ? {
          alias: [
            { find: /^@vercel\/(analytics|speed-insights)$/, replacement: resolve('src/platform/noAnalytics.ts') },
          ],
        }
      : {},
    build: {
      target: 'es2020',
      chunkSizeWarningLimit: 2000,
      assetsInlineLimit: 0,
      ...(playgama ? { outDir: PLAYGAMA_OUT_DIR } : {}),
    },
    server: {
      host: true,
      port: 5173,
    },
  };
});
