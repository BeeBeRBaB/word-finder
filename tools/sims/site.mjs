// Shared by the browser sims: a static server, this tree's Vite build in a temp dir (or SITE=<dir>), a Vite dev
// server, and a git ref exported to a temp dir for comparing builds.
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

/** A decoded URL path as a file under the site root: a directory means its index.html; `..` cannot climb out.
 * @param {string} urlPath */
export function sitePath(urlPath) {
  return path.normalize(urlPath.endsWith('/') ? urlPath + 'index.html' : urlPath).replace(/^(\.\.[/\\])+/, '');
}

/** For context.addInitScript: tsx keeps function names via a `__name` helper that page.evaluate'd
 * functions carry but the page lacks. */
export const NAME_SHIM = 'globalThis.__name = (f) => f;';

let built = '';
/** This tree built into its own temp dir once per process, leaving dist/ alone; SITE=<dir> returns that
 * instead. @returns {string} */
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

/** A Vite dev server over the repo (no service worker), for sims that import source modules in the page.
 * @returns {Promise<{url: string, close: () => Promise<void>}>} */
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

/** Serve `root` (or a per-request function), optionally under `prefix` and through `rewrite(urlPath, body)`.
 * @param {string | (() => string | null)} [root] @param {{port?: number, cacheControl?: string, prefix?: string, rewrite?: (p: string, b: Buffer) => Buffer | string}} [opts] */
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
