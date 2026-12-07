import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, '.tmp-api-out');
const entries = [
  'api/leaderboard.js',
  'api/run/checkpoint.js',
  'api/run/start.js',
  'api/run/submit.js',
];

function walkTs(dir) {
  const files = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, ent.name);
    if (ent.isDirectory()) files.push(...walkTs(path));
    else if (ent.name.endsWith('.ts')) files.push(path);
  }
  return files;
}

const specifierRe = /(?:from\s+|import\s*\(\s*)['"](\.[^'"]+)['"]/g;
const bad = [];
for (const file of walkTs(join(root, 'api'))) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(specifierRe)) {
    const spec = match[1];
    if (!spec.endsWith('.js')) {
      bad.push(`${relative(root, file)}: ${spec}`);
    }
  }
}
if (bad.length) {
  console.error('api runtime smoke: relative import/export specifiers must end in .js:');
  for (const line of bad) console.error(`  ${line}`);
  process.exit(1);
}

rmSync(outDir, { recursive: true, force: true });
const tsc = spawnSync(
  process.execPath,
  [join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.api.json'],
  { cwd: root, encoding: 'utf8' },
);
if (tsc.stdout) process.stdout.write(tsc.stdout);
if (tsc.stderr) process.stderr.write(tsc.stderr);
if (tsc.status !== 0) {
  console.error(`api runtime smoke: tsc failed with exit ${tsc.status}`);
  process.exit(tsc.status ?? 1);
}

const keep = new Set([
  'PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC',
  'TMP', 'TEMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'PWD', 'LANG', 'LC_ALL', 'TZ', 'NODE_PATH', 'ProgramFiles', 'ProgramData',
  'APPDATA', 'LOCALAPPDATA',
]);
const cleanEnv = {};
for (const key of keep) {
  if (process.env[key]) cleanEnv[key] = process.env[key];
}

let failed = false;
for (const entry of entries) {
  const file = join(outDir, entry);
  const href = pathToFileURL(file).href;
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', `await import(${JSON.stringify(href)})`],
    { cwd: root, env: cleanEnv, encoding: 'utf8' },
  );
  if (result.status !== 0) {
    failed = true;
    console.error(`api runtime smoke: import failed for ${entry} (exit ${result.status})`);
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  } else {
    console.log(`api runtime smoke: import ok ${entry}`);
  }
}
if (failed) process.exit(1);
console.log('api runtime smoke: all entries imported with env unset');