import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

// Comments naming `<name>.js` where only `<name>.ts` exists mislead. Imports keep `.js` on purpose,
// so only comments are scanned; `sw.js` names the built worker.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ALLOWED = new Set(['sw']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', 'test-results', '.git', '.shots', '.claude', '.scratch']);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(join(dir, e.name), out); }
    else out.push(join(dir, e.name));
  }
  return out;
}

const all = walk(ROOT);
const tsNames = new Set(all.filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts')).map((f) => basename(f, '.ts')));

/** Every comment in a piece of TypeScript/JavaScript, as [offset, text], from Vite's parser (oxc),
 * so strings, templates and regex literals are never mistaken for comments. */
function scriptComments(code: string): [number, string][] {
  const { comments, errors } = parseSync('x.ts', code);
  if (errors.length) throw new Error(`could not parse: ${errors[0].message}`);
  return comments.map((c): [number, string] => [c.start, code.slice(c.start, c.end)]);
}

function cssComments(css: string, base = 0): [number, string][] {
  return [...css.matchAll(/\/\*[\s\S]*?\*\//g)].map((m) => [base + m.index, m[0]]);
}

function htmlComments(html: string): [number, string][] {
  const out: [number, string][] = [...html.matchAll(/<!--[\s\S]*?-->/g)].map((m) => [m.index, m[0]]);
  for (const m of html.matchAll(/(<script\b[^>]*>)([\s\S]*?)<\/script>/gi)) {
    const base = m.index + m[1].length;
    out.push(...scriptComments(m[2]).map(([i, t]): [number, string] => [base + i, t]));
  }
  for (const m of html.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/gi)) out.push(...cssComments(m[2], m.index + m[1].length));
  return out;
}

/** file:line for every comment naming `<name>.js` (or `.spec.js` / `.test.js`) where `<name>.ts` exists. */
export function staleNames(file: string, text: string): string[] {
  const comments = file.endsWith('.css') ? cssComments(text) : file.endsWith('.html') ? htmlComments(text) : scriptComments(text);
  const out: string[] = [];
  for (const [at, body] of comments) {
    for (const m of body.matchAll(/([\w-]+(?:\.[\w-]+)*)\.js\b/g)) {
      const name = m[1];
      if (ALLOWED.has(name) || !tsNames.has(name)) continue;
      const line = text.slice(0, at + m.index).split('\n').length;
      out.push(`${relative(ROOT, file)}:${line} ${name}.js`);
    }
  }
  return out;
}

const scanned = all.filter((f) => {
  const rel = relative(ROOT, f);
  return ((rel.startsWith('src/') || rel.startsWith('tests/')) && rel.endsWith('.ts') && !rel.endsWith('.d.ts'))
    || rel === 'index.html' || rel === 'src/styles.css';
});

// Every .ts file through the parser: well under 1s here, with room for a slow CI runner.
test('no comment names a .js module whose .ts now exists', { timeout: 30_000 }, () => {
  assert.ok(scanned.length > 20, 'the scan found too few files to mean anything');
  const stale = scanned.flatMap((f) => staleNames(f, readFileSync(f, 'utf8')));
  assert.deepEqual(stale, [], `comments name .js files that are now .ts:\n${stale.join('\n')}`);
});

test('the scan sees comments and not code', () => {
  const f = join(ROOT, 'src/x.ts');
  assert.deepEqual(staleNames(f, "import './puzzle.js';\nconst re = /a\\/\\/ puzzle.js/;\n// see puzzle.js and sw.js\n"),
    ['src/x.ts:3 puzzle.js']);
  assert.deepEqual(staleNames(join(ROOT, 'index.html'), '<!-- puzzle.js -->\n<script>\n// layout.js\nconst s = "rng.js";\n</script>'),
    ['index.html:1 puzzle.js', 'index.html:3 layout.js']);
});
