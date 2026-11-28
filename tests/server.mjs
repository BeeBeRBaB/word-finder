// Static file server for the Playwright suite: serves the build in dist/ with the headers GitHub
// Pages sends. No package dependencies on purpose (`npx serve` would need a network fetch); the
// content types and path handling are shared with the sims' server in tools/sims/site.mjs.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIME, sitePath } from '../tools/sims/site.mjs';

const ROOT = fileURLToPath(new URL('../dist/', import.meta.url));
const PORT = Number(process.env.PORT || 5173);

// As Pages answers: cacheable for ten minutes, readable from any origin, and varying only on the
// encoding (never on Origin, which a module request sends and a plain fetch does not).
const PAGES = { 'Cache-Control': 'max-age=600', 'Access-Control-Allow-Origin': '*', Vary: 'Accept-Encoding' };

// How many times each path was actually served from this process. A request the
// service worker answered from its cache never arrives here, which is what the
// cache-first assertions in sw.spec.ts measure (through /__stats).
const hits = Object.create(null);
// A second build, as sw.spec.ts deploys it: index.html changed, and sw.js's precache manifest
// naming its new revision. Null serves dist/ as built.
let variant = null;

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const path = decodeURIComponent(url.pathname);
  hits[path] = (hits[path] || 0) + 1;

  if (path === '/__stats') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(hits));
  }
  if (path === '/__reset') {
    for (const k of Object.keys(hits)) delete hits[k];
    variant = null;
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end('ok');
  }
  if (path === '/__variant') {
    variant = url.searchParams.get('name');
    res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    return res.end('ok');
  }

  const safe = sitePath(path);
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
