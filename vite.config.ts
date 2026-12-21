import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { playgamaHtml } from './scripts/playgama-html.mjs';

const PLAYGAMA_OUT_DIR = 'dist-playgama';

/**
 * `vite build --mode playgama` (npm run build:playgama) makes a separate
 * portal build in dist-playgama/. It never touches dist/, which stays the
 * Vercel and itch.io build.
 */
function playgamaBuild(): Plugin {
  return {
    name: 'count-dawn-playgama',
    transformIndexHtml: { order: 'pre', handler: (html) => playgamaHtml(html) },
    closeBundle() {
      // Google Analytics and the cookie banner ship from public/, which Vite
      // copies as-is. Portals forbid third-party analytics, so drop them.
      for (const file of ['analytics.js', 'consent.js', 'robots.txt', 'sitemap.xml', 'llms.txt']) {
        rmSync(resolve(PLAYGAMA_OUT_DIR, file), { force: true });
      }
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
