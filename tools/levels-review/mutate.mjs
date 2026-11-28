// Plants one bug at a time in a temp copy of the repo and reports whether the module's unit
// tests catch it. The repo itself is never written.
//   node tools/levels-review/mutate.mjs <scorecard|scoring|levels|cloud|levelplay> [name filter]
// The tests run under Vitest in the copy, which shares the repo's node_modules through a symlink.
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const SETS = readdirSync(new URL('./mutants/', import.meta.url)).map((f) => f.replace(/\.json$/, ''));
const [set, only] = process.argv.slice(2);
if (!SETS.includes(set)) {
  console.error(`usage: node tools/levels-review/mutate.mjs <${SETS.join('|')}> [name filter]`);
  process.exit(2);
}

/** @type {{tests: string[], mutants: [string, string, string, string, string?][]}} */
const { tests, mutants } = JSON.parse(readFileSync(new URL(`./mutants/${set}.json`, import.meta.url), 'utf8'));
const copy = mkdtempSync(join(tmpdir(), `wf-mutate-${set}-`));
// Vitest's config is vite.config.ts, which imports tools/vite/; the unit tests also read
// index.html, public/manifest.webmanifest and tools/art-src/icons/facing.json.
for (const p of ['src', 'tests', 'public', 'index.html', 'package.json', 'vite.config.ts',
  ...readdirSync(REPO).filter((f) => /^tsconfig.*\.json$/.test(f)), 'tools/vite', 'tools/art-src/icons/facing.json']) {
  cpSync(join(REPO, p), join(copy, p), { recursive: true });
}
symlinkSync(join(REPO, 'node_modules'), join(copy, 'node_modules'), 'dir');
// A mutant can deadlock a test, so the whole run has a timeout. A failed assert on a fake
// element prints megabytes, which past the default buffer would read as a hang.
const vitest = join(REPO, 'node_modules', 'vitest', 'vitest.mjs');
const run = () => spawnSync(process.execPath, [vitest, 'run', '--reporter=verbose', '--no-color', ...tests],
  { cwd: copy, encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 28, env: { ...process.env, NO_COLOR: '1', CI: '1' } });

let caught = 0, missed = 0, skipped = 0, hung = 0, equiv = 0;
try {
  // A copy that already fails would make every mutant look caught.
  const base = run();
  if (base.status !== 0) {
    throw new Error(`the unmutated copy fails ${tests.join(' ')}:\n${(base.stdout + base.stderr + (base.error ?? '')).split('\n').slice(-15).join('\n')}`);
  }
  for (const [name, file, from, to, note] of mutants) {
    if (only && !name.includes(only)) continue;
    const path = join(copy, file);
    const orig = readFileSync(path, 'utf8');
    const count = orig.split(from).length - 1;
    if (count !== 1) { skipped++; console.log(`SKIP    ${name}: anchor found ${count}x in ${file}`); continue; }
    writeFileSync(path, orig.replace(from, () => to));
    const r = run();
    writeFileSync(path, orig);
    // Vitest's verbose reporter marks each failed test with ×.
    const fails = [...new Set((r.stdout.match(/^\s*[×✗] .*$/gm) || [])
      .map((l) => l.trim().replace(/^[×✗] /, '✖ ').replace(/\s*\d+m?s$/, '')))];
    if (r.error || r.signal) { hung++; console.log(`HUNG    ${name}`); }
    else if (r.status !== 0) { caught++; console.log(`caught  ${name}  <- ${fails.slice(0, 2).join(' | ')}`); }
    else if (note) { equiv++; console.log(`equiv   ${name}  (${note})`); }
    else { missed++; console.log(`MISSED  ${name}`); }
  }
} finally {
  // The link first, so nothing can reach through it into the repo's node_modules.
  unlinkSync(join(copy, 'node_modules'));
  rmSync(copy, { recursive: true, force: true });
}
console.log(`${set}: caught ${caught}, missed ${missed}, known-equivalent ${equiv}, skipped ${skipped}, hung ${hung}`);
process.exitCode = missed || skipped || hung ? 1 : 0;
