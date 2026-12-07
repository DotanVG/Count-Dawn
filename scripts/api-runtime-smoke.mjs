import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ts = createRequire(import.meta.url)('typescript');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, '.tmp-api-out');
const entryTs = [
  'api/leaderboard.ts',
  'api/run/checkpoint.ts',
  'api/run/start.ts',
  'api/run/submit.ts',
];
const entryJs = entryTs.map((p) => p.replace(/\.ts$/, '.js'));

function posix(from, to) {
  return relative(from, to).split('\\').join('/');
}

function resolveSpec(fromFile, spec) {
  const noExt = spec.replace(/\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/, '');
  const base = resolve(dirname(fromFile), noExt);
  for (const ext of ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs']) {
    if (existsSync(base + ext)) return base + ext;
  }
  if (existsSync(base)) return base;
  return null;
}

function isValueModuleRef(node) {
  if (ts.isImportDeclaration(node)) {
    if (node.importClause?.isTypeOnly) return false;
    if (!node.importClause) return true;
    if (node.importClause.name) return true;
    const bindings = node.importClause.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) return true;
    if (bindings && ts.isNamedImports(bindings)) {
      return bindings.elements.some((el) => !el.isTypeOnly);
    }
    return true;
  }
  if (ts.isExportDeclaration(node)) {
    if (node.isTypeOnly) return false;
    if (node.exportClause && ts.isNamedExports(node.exportClause)) {
      return node.exportClause.elements.some((el) => !el.isTypeOnly);
    }
    return true;
  }
  return true;
}

function collectRefs(file) {
  const text = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const refs = [];
  const visit = (node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      refs.push({ spec: node.moduleSpecifier.text, value: isValueModuleRef(node) });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      refs.push({ spec: node.arguments[0].text, value: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { text, refs };
}

const graph = new Set();
const queue = entryTs.map((p) => resolve(root, p));
const bad = [];
while (queue.length) {
  const file = queue.shift();
  if (graph.has(file)) continue;
  graph.add(file);
  const { refs } = collectRefs(file);
  for (const ref of refs) {
    if (!ref.spec.startsWith('.')) continue;
    if (ref.value && /\.(?:ts|tsx|mts|cts)$/.test(ref.spec)) {
      bad.push(`${posix(root, file)}: ${ref.spec}`);
    }
    const target = resolveSpec(file, ref.spec);
    if (
      target &&
      !graph.has(target) &&
      target.startsWith(root) &&
      /\.(?:ts|tsx|mts|cts)$/.test(target)
    ) {
      queue.push(target);
    }
  }
}

let failed = false;
if (bad.length) {
  failed = true;
  console.error('api runtime smoke: relative value import/export specifiers must not end in .ts (api graph):');
  for (const line of bad) console.error(`  ${line}`);
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
for (const file of graph) {
  const { text } = collectRefs(file);
  const emitted = ts.transpileModule(text, {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      isolatedModules: true,
      esModuleInterop: true,
      skipLibCheck: true,
      rewriteRelativeImportExtensions: false,
    },
    reportDiagnostics: true,
  });
  if (emitted.diagnostics?.length) {
    const msg = ts.formatDiagnosticsWithColorAndContext(emitted.diagnostics, {
      getCanonicalFileName: (f) => f,
      getCurrentDirectory: () => root,
      getNewLine: () => '\n',
    });
    console.error(`api runtime smoke: transpile diagnostics for ${posix(root, file)}:\n${msg}`);
    failed = true;
  }
  const relJs = posix(root, file).replace(/\.tsx?$/, '.js');
  const dest = join(outDir, relJs);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, emitted.outputText);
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

for (const entry of entryJs) {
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