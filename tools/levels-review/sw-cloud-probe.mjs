// Does the service worker (src/sw.ts, as the Vite build ships it) cache a cross-origin,
// Bearer-authenticated GET (the shape of cloud.load())? It did once, in the hand-written sw.js
// before accounts shipped; this keeps a new Workbox route from bringing that back. PASS when every
// such GET reaches the network and nothing lands in a cache. SITE=<built dir> probes another build.
//   node tools/levels-review/sw-cloud-probe.mjs
import { createServer } from 'node:http';
import { chromium } from '@playwright/test';
import { serve } from '../sims/site.mjs';

let apiHits = 0;
const api = createServer((req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, PATCH' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  apiHits++;
  res.writeHead(200, { ...cors, 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ fields: { data: { stringValue: JSON.stringify({ n: apiHits, auth: req.headers.authorization }) } } }));
});
await new Promise((r) => api.listen(0, () => r(undefined)));
const API = /** @type {import('node:net').AddressInfo} */ (api.address()).port;
const app = await serve(undefined, { cacheControl: 'max-age=600' });
const browser = await chromium.launch();
try {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${app.url}/?subject=sports/golf`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  const url = `http://localhost:${API}/v1/projects/p/databases/(default)/documents/users/u1`;
  const get = (token) => page.evaluate(async ([u, t]) => {
    const r = await fetch(u, { method: 'GET', headers: { Authorization: `Bearer ${t}` } });
    return JSON.parse((await r.json()).fields.data.stringValue);
  }, [url, token]);
  const a = await get('alice-1');
  const b = await get('alice-2');
  const c = await get('someone-else');
  console.log(JSON.stringify({ controlled, a, b, c, apiHits }));
  const cached = await page.evaluate(async () => {
    const out = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (r.url.includes('/users/')) out.push(`${k}: ${r.url}`);
    return out;
  });
  console.log('cache entries for /users/:', cached);
  const pass = controlled && apiHits === 3 && cached.length === 0;
  console.log(pass ? 'PASS: every authenticated GET reached the network, nothing cached'
    : !controlled ? 'FAIL: the page was never controlled by the service worker, so this proves nothing'
      : 'FAIL: the service worker answered an authenticated cross-origin GET from its cache');
  process.exitCode = pass ? 0 : 1;
} finally {
  await browser.close(); app.close(); api.close();
}
