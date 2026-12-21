// Turns index.html into the Playgama portal page. Pure string work so the
// node tests can check it without running Vite. Bridge v2 from Playgama's CDN
// is what the Bridge setup docs recommend (requirement 1.1.1: current version).
//
// Playgama's self-check: Bridge loads before the game, no third-party
// analytics, no links to other sites, no emoji in the interface.

/** Brick backdrop copied into the Playgama build by vite.config.ts. */
export const BACKDROP_PATH = 'assets/ui/playgama-backdrop.png';

export const BRIDGE_SCRIPT_URL = 'https://bridge.playgama.com/v2/stable/playgama-bridge.js';

const REMOVALS = [
  // Cookie banner + Google Analytics loader.
  /\s*<script type="module" src="\/src\/game\/privacyBootstrap\.ts"><\/script>/,
  /\s*<meta name="google-site-verification"[^>]*\/>/,
  /\s*<link rel="canonical"[^>]*\/>/,
  // Social cards (some are written over several lines).
  /\s*<meta\s+property="og:[^>]*\/>/g,
  /\s*<meta\s+name="twitter:[^>]*\/>/g,
  /\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/,
  // SEO text with links to itch.io, GitHub and the personal site.
  /\s*<section id="game-description"[\s\S]*?<\/section>/,
  /\s*<noscript>[\s\S]*?<\/noscript>/,
];

export function playgamaHtml(html) {
  let out = html;
  for (const pattern of REMOVALS) {
    const before = out;
    out = out.replace(pattern, '');
    if (out === before) throw new Error(`playgama-html: index.html no longer matches ${pattern}`);
  }
  const entry = '<script type="module" src="/src/game/main.ts"></script>';
  if (!out.includes(entry)) throw new Error('playgama-html: game entry script not found');
  out = out.replace(entry, '<script type="module" src="/src/platform/playgamaMain.ts"></script>');
  out = out.replace('Count Dawn plays best in landscape 🦇', 'Count Dawn plays best in landscape');
  out = out.replace('<head>', `<head>\n    <script src="${BRIDGE_SCRIPT_URL}"></script>`);
  // Bridge says the device is a desktop: never show the rotate overlay, even
  // in a tall or square window or with a coarse pointer (Playgama 1.6.8).
  if (!out.includes('</head>')) throw new Error('playgama-html: </head> not found');
  out = out.replace('</head>', `    <style>html[data-cd-touch="no"] #rotate-overlay { display: none !important; }</style>\n  </head>`);
  // The game keeps its 16:9 picture; in square or tall windows the space
  // around it shows the castle's brick wall instead of empty bars (1.6.8).
  out = out.replace('</head>', `    <style>#game-root { background: #0d0716 url("${BACKDROP_PATH}") repeat; background-size: 128px 64px; }</style>\n  </head>`);
  return out;
}
