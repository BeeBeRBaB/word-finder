// Shared by the browser sims: a static server on a free port, this tree's Vite build in a temp dir
// (what visitors get), a Vite dev server for sims that import internal modules in the page, and a
// git ref exported to a temp dir so a sim can compare two builds. SITE=<dir> serves another built
// site (a `vite build` output) instead of building this tree. The content types and path handling
// are tests/server.mjs's too, and the tsx shim is the screenshot tools'.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = fileURLToPath(new URL('../../', import.meta.url));

/** Content types by extension, as GitHub Pages sends them; tests/server.mjs serves with it too. */
export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/**
 * A request's decoded URL path as a file path under the site root: a directory means its
 * index.html, and no `..` climbs out of the root.
 * @param {string} urlPath
 */
export function sitePath(urlPath) {
  return path.normalize(urlPath.endsWith('/') ? urlPath + 'index.html' : urlPath).replace(/^(\.\.[/\\])+/, '');
}

/**
 * An init script for a browser context driven from tsx: tsx compiles TypeScript (tests/viewport.ts,
 * tests/e2e/helpers.ts) keeping function names through a `__name` helper, which a function sent
 * to page.evaluate takes along but the page does not have. Pass to `context.addInitScript`.
 */
export const NAME_SHIM = 'globalThis.__name = (f) => f;';

let built = '';
/**
 * This tree built by Vite into a temp dir of its own, once per process, so a test run building
 * dist/ meanwhile is left alone. SITE=<dir> returns that dir instead (a build made elsewhere).
 * @returns {string}
 */
export function build() {
  if (process.env.SITE) return process.env.SITE;
  if (built) return built;
  built = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-build-'));
  const dir = built;
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  // stdout off: the worker's own build logs its files whatever the log level. Errors still show.
  execFileSync('npx', ['vite', 'build', '--logLevel', 'error', '--outDir', built, '--emptyOutDir'], { cwd: REPO, stdio: ['ignore', 'ignore', 'inherit'] });
  return built;
}

/**
 * A Vite dev server over the repo on a free port: the source as written, with no service worker,
 * for a sim whose page script does `import('/src/....ts')` of modules the build has bundled away.
 * Files outside src/ (tools/..., tests/...) are served and transformed too.
 * @returns {Promise<{url: string, close: () => Promise<void>}>}
 */
export async function dev() {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: REPO, logLevel: 'error', clearScreen: false,
    server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
  });
  await server.listen();
  const url = (server.resolvedUrls?.local[0] ?? '').replace(/\/$/, '');
  return { url, close: () => server.close() };
}

/**
 * Serve `root` (a dir, or a function returning one per request so a sim can swap builds
 * mid-run). `rewrite(urlPath, body)` may alter a file on the way out. `prefix` serves it under a
 * path, as Pages serves the site under /word-finder/.
 * @param {string | (() => string | null)} [root]
 * @param {{port?: number, cacheControl?: string, prefix?: string, rewrite?: (p: string, b: Buffer) => Buffer | string}} [opts]
 */
export async function serve(root = build(), { port = 0, cacheControl = 'no-store', prefix = '', rewrite } = {}) {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (prefix) {
      if (!p.startsWith(prefix + '/')) { res.writeHead(404); res.end(); return; }
      p = p.slice(prefix.length);
    }
    const dir = typeof root === 'function' ? root() : root;
    // A root of null is a server that has gone away: offline, in every engine alike.
    if (dir === null) { req.socket.destroy(); return; }
    const rel = sitePath(p), f = path.join(dir, rel);
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': cacheControl });
      res.end(rewrite ? rewrite(rel, d) : d);
    });
  });
  await new Promise((r) => srv.listen(port, () => r(undefined)));
  const addr = /** @type {import('node:net').AddressInfo} */ (srv.address());
  return { url: `http://localhost:${addr.port}`, close: () => srv.close() };
}

/** Export a git ref's tree to a temp dir; WORKTREE returns the repo itself. */
export function checkout(ref) {
  if (ref === 'WORKTREE') return REPO;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-' + ref.replace(/[^\w.-]/g, '_') + '-'));
  const tar = execFileSync('git', ['-C', REPO, 'archive', ref], { maxBuffer: 1 << 28 });
  execFileSync('tar', ['-x', '-C', dir], { input: tar });
  return dir;
}
