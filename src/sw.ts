/// <reference lib="webworker" />
// The service worker, built by vite-plugin-pwa: Workbox precaches the shell listed in
// __WB_MANIFEST and caches each lazy chunk the first time it loads.
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';

declare const self: ServiceWorkerGlobalScope;

// An update takes over at once; main.ts reloads a page it took over the next time that page is
// hidden.
self.skipWaiting();
clientsClaim();

// Lazy chunks are in the manifest only so the worker knows this build's name for each.
const entries = self.__WB_MANIFEST;
const urlOf = (e: PrecacheEntry | string) => new URL(typeof e === 'string' ? e : e.url, self.registration.scope);
const isLazy = (url: URL) => url.origin === self.location.origin && url.pathname.includes('/assets/lazy/');
/** A chunk's path without its content hash: the same module in every build. */
const stem = (path: string) => path.replace(/-[\w-]{8}\.js$/, '');
const lazyNow = new Map(entries.map(urlOf).filter(isLazy).map((u) => [stem(u.pathname), u.href]));

precacheAndRoute(entries.filter((e) => !isLazy(urlOf(e))));
// Only this scope's old precaches: every Pages site on the account shares the origin.
cleanupOutdatedCaches();

// The one page, with or without ?subject= and ?seed=; any other file is left to its own route.
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { allowlist: [/\/(?:index\.html)?(?:\?.*)?$/] }));

/** Backgrounds, icon drawings and word pools: hashed names, so a cached copy is never stale. */
const lazy = new CacheFirst({
  cacheName: 'wordfinder-lazy',
  // A retry's ?retry=N names the same file. Vary is ignored too: a module request carries an
  // Origin header the page's refetch lacked, and a server that varies on it would never match.
  matchOptions: { ignoreSearch: true, ignoreVary: true },
  plugins: [
    new CacheableResponsePlugin({ statuses: [200] }),
    // Builds that change a chunk leave its old copy behind; this bounds what piles up.
    new ExpirationPlugin({ maxEntries: 600, purgeOnQuotaError: true }),
  ],
});
registerRoute(({ url }) => isLazy(url), async (options) => {
  // A page of an older build asks for a chunk under that build's name: this build's copy first,
  // since the old copy's shared imports left the precache with that build. Offline, the old one.
  const now = lazyNow.get(stem(options.url.pathname));
  if (now && now !== options.url.origin + options.url.pathname) {
    const res = await lazy.handle({ ...options, request: new Request(now) }).catch(() => undefined);
    if (res?.ok) return res;
  }
  return lazy.handle(options);
});

// Fonts outside the Latin set the shell precaches (Latin Extended, Vietnamese).
registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname.endsWith('.woff2'),
  new CacheFirst({
    cacheName: 'wordfinder-fonts',
    matchOptions: { ignoreVary: true },
    plugins: [new CacheableResponsePlugin({ statuses: [200] })],
  }),
);

// The caches of the worker before Vite, whose pages import modules from src/. Only these:
// every Pages site on the account shares the origin.
const legacyCaches = async () => (await caches.keys()).filter((k) => /^wordfinder-(v\d+|subjects)$/.test(k));

// A page of that build keeps running after this worker takes over, and can still import a module
// the server no longer has. Its old cache has it.
registerRoute(
  ({ url }) => url.origin === self.location.origin && /\/src\/.+\.js$/.test(url.pathname),
  async ({ request, url }) => {
    for (const name of await legacyCaches()) {
      const hit = await (await caches.open(name)).match(url.origin + url.pathname);
      if (hit) return hit;
    }
    return fetch(request);
  },
);

// Sent by main.ts from a page this worker controls. With another window open, that one may be
// a page of the old build still importing from those caches, so they wait for a later launch.
self.addEventListener('message', (e) => {
  if (e.data !== 'drop-legacy-caches') return;
  e.waitUntil((async () => {
    if ((await self.clients.matchAll({ type: 'window' })).length > 1) return;
    await Promise.all((await legacyCaches()).map((k) => caches.delete(k)));
  })());
});
