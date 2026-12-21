// Checks dist-playgama/ against the parts of Playgama's self-check that a
// build can break: Bridge first, no Google Analytics or cookie banner, no
// links out to other sites, the normal game entry swapped out, the Bridge
// config shipped, no Vercel analytics and plain Latin file names.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BACKDROP_PATH, BRIDGE_SCRIPT_URL } from './playgama-html.mjs';

const dir = process.argv[2] ?? 'dist-playgama';
const problems = [];
const html = readFileSync(join(dir, 'index.html'), 'utf8');

const firstScript = html.match(/<script\b[^>]*>/)?.[0] ?? '';
if (!firstScript.includes(BRIDGE_SCRIPT_URL)) problems.push('Bridge is not the first script in index.html');
for (const url of html.match(/https?:\/\/[^\s"'<>)]+/g) ?? []) {
  if (url !== BRIDGE_SCRIPT_URL && !url.startsWith('http://www.w3.org/')) problems.push(`index.html links out: ${url}`);
}
for (const banned of ['privacyBootstrap', 'analytics.js', 'consent.js', 'src/game/main.ts']) {
  if (html.includes(banned)) problems.push(`index.html still references ${banned}`);
}
for (const file of ['analytics.js', 'consent.js']) {
  if (existsSync(join(dir, file))) problems.push(`${file} was copied into the build`);
}

// Bridge required step 1: a valid config next to index.html, or the upload's
// automatic check fails.
const configPath = join(dir, 'playgama-bridge-config.json');
if (!existsSync(configPath)) {
  problems.push('playgama-bridge-config.json is missing next to index.html');
} else {
  try {
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    const placements = config?.advertisement?.interstitial?.placements ?? [];
    if (!placements.some((p) => p?.id === 'night_end')) problems.push('Bridge config has no night_end interstitial placement');
  } catch {
    problems.push('playgama-bridge-config.json is not valid JSON');
  }
}

// 1.6.8: the backdrop that fills square and tall windows ships with the build.
if (!existsSync(join(dir, BACKDROP_PATH)) || !html.includes(BACKDROP_PATH)) problems.push(`backdrop ${BACKDROP_PATH} is missing`);

let bytes = 0;
const walk = (path) => {
  for (const name of readdirSync(path)) {
    const full = join(path, name);
    const info = statSync(full);
    if (info.isDirectory()) {
      if (!/^[\x21-\x7e]+$/.test(name)) problems.push(`folder name is not plain Latin: ${full}`);
      walk(full);
      continue;
    }
    bytes += info.size;
    if (name.endsWith('.js')) {
      const code = readFileSync(full, 'utf8');
      if (/googletagmanager|google-analytics\.com/.test(code)) problems.push(`${full} loads Google Analytics`);
      if (/\/_vercel\/|vercel-scripts\.com/.test(code)) problems.push(`${full} loads Vercel analytics`);
    }
    // 1.3.2: file and folder names use only Latin characters (no spaces either).
    if (!/^[\x21-\x7e]+$/.test(name)) problems.push(`file name is not plain Latin: ${full}`);
  }
};
walk(dir);
// YouTube Playables and TikTok cap the initial build at 30 MB.
const mb = bytes / 1024 / 1024;
if (mb > 30) problems.push(`build is ${mb.toFixed(1)} MB, over the 30 MB portal cap`);

if (problems.length) {
  console.error(`Playgama build check failed:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`Playgama build OK (${mb.toFixed(1)} MB in ${dir}/)`);
