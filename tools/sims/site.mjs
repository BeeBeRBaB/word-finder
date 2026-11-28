// Shared by the browser sims: a static server on a free port, this tree's Vite build in a temp dir
// (what visitors get), a Vite dev server for sims that import internal modules in the page, and a
// git ref exported to a temp dir so a sim can compare two builds. SITE=<dir> serves another built
// site (a `vite build` output) instead of building this tree.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = fileURLToPath(new URL('../../', import.meta.url));

const TYPES = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain',
};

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
    if (p.endsWith('/')) p += 'index.html';
    const dir = typeof root === 'function' ? root() : root;
    // A root of null is a server that has gone away: offline, in every engine alike.
    if (dir === null) { req.socket.destroy(); return; }
    const f = path.join(dir, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    fs.readFile(f, (e, d) => {
      if (e) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': cacheControl });
      res.end(rewrite ? rewrite(p, d) : d);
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
