import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// Comments that still name a module by its pre-TypeScript `.js` file once `<name>.ts` exists send
// a reader looking for a file that is not there. Import specifiers keep `.js` on purpose (they
// resolve to the .ts), so only comments are scanned. `sw.js` names the built worker and stays.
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

/** Every comment in a piece of TypeScript/JavaScript, as [offset, text], taken from the parsed tree
 * so strings, templates and regex literals are never mistaken for comments. */
function scriptComments(code: string): [number, string][] {
  const sf = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true);
  const seen = new Map<number, string>();
  const take = (ranges: ts.CommentRange[] | undefined) => {
    for (const r of ranges ?? []) seen.set(r.pos, code.slice(r.pos, r.end));
  };
  const visit = (n: ts.Node) => {
    take(ts.getLeadingCommentRanges(code, n.getFullStart()));
    take(ts.getTrailingCommentRanges(code, n.end));
    n.forEachChild(visit);
  };
  visit(sf);
  take(ts.getLeadingCommentRanges(code, sf.endOfFileToken.getFullStart()));
  return [...seen];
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

// Every .ts file through the TypeScript scanner: about 5s on a CI runner, so it gets more than the default.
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
