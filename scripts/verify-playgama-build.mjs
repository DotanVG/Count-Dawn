// Checks dist-playgama/ against the parts of Playgama's self-check that a
// build can break: Bridge first, no Google Analytics or cookie banner, no
// links out to other sites, and the normal game entry swapped out.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BRIDGE_SCRIPT_URL } from './playgama-html.mjs';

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

let bytes = 0;
const walk = (path) => {
  for (const name of readdirSync(path)) {
    const full = join(path, name);
    const info = statSync(full);
    if (info.isDirectory()) { walk(full); continue; }
    bytes += info.size;
    if (name.endsWith('.js') && /googletagmanager|google-analytics\.com/.test(readFileSync(full, 'utf8'))) {
      problems.push(`${full} loads Google Analytics`);
    }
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
