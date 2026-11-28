// Static file server for the Playwright suite: serves the build in dist/ with the headers GitHub
// Pages sends. Zero dependencies on purpose, and `npx serve` would need a network fetch.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../dist/', import.meta.url));
const PORT = Number(process.env.PORT || 5173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
// As Pages answers: cacheable for ten minutes, readable from any origin, and varying only on the
// encoding (never on Origin, which a module request sends and a plain fetch does not).
const PAGES = { 'Cache-Control': 'max-age=600', 'Access-Control-Allow-Origin': '*', Vary: 'Accept-Encoding' };

// How many times each path was actually served from this process. A request the
// service worker answered from its cache never arrives here, which is what the
// cache-first assertions in regressions.spec.ts measure.
const hits = Object.create(null);
let probeCounter = 0;
// A second build, as sw.spec.ts deploys it: index.html changed, and sw.js's precache manifest
// naming its new revision. Null serves dist/ as built.
let variant = null;

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  let path = decodeURIComponent(url.pathname);
  hits[path] = (hits[path] || 0) + 1;

  if (path === '/__stats') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(hits));
  }
  if (path === '/__reset') {
    for (const k of Object.keys(hits)) delete hits[k];
    probeCounter = 0;
    variant = null;
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end('ok');
  }
  // Body changes on every origin hit, so a stale cached copy is distinguishable
  // from a fresh one.
  if (path === '/__probe.js') {
    probeCounter += 1;
    res.writeHead(200, { ...PAGES, 'Content-Type': MIME['.js'] });
    return res.end(`export const probe = ${probeCounter};\n`);
  }

  if (path === '/__variant') {
    variant = url.searchParams.get('name');
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end('ok');
  }

  if (path.endsWith('/')) path += 'index.html';
  const safe = normalize(path).replace(/^(\.\.[/\\])+/, '');
  try {
    let body = await readFile(join(ROOT, safe));
    if (variant && (safe === '/index.html' || safe === '/sw.js')) body = Buffer.from(rebuilt(safe, body.toString(), variant));
    res.writeHead(200, { ...PAGES, 'Content-Type': MIME[extname(safe)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404');
  }
}).listen(PORT, () => console.log(`serving ${ROOT} on http://localhost:${PORT}`));

/** dist/'s index.html or sw.js as the build named `name` would have them. */
function rebuilt(path, text, name) {
  const page = (html) => `${html}<!-- build ${name} -->\n`;
  if (path === '/index.html') return page(text);
  return text.replace(/"revision":"[0-9a-f]+","url":"index.html"/, () => {
    return `"revision":"${createHash('md5').update(page(readFileSync(join(ROOT, 'index.html'), 'utf8'))).digest('hex')}","url":"index.html"`;
  });
}
