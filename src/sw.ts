/// <reference lib="webworker" />
// The service worker, built by vite-plugin-pwa: Workbox precaches the shell listed in
// __WB_MANIFEST and caches each lazy chunk the first time it loads.
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { ExpirationPlugin } from 'workbox-expiration';

declare const self: ServiceWorkerGlobalScope;

/** Backgrounds, icon drawings and word pools: hashed names, so a cached copy is never stale. */
export const LAZY_CACHE = 'wordfinder-lazy';

// An update takes over at once, as the hand-written worker did; main.ts reloads a page it took
// over the next time that page is hidden.
self.skipWaiting();
clientsClaim();

precacheAndRoute(self.__WB_MANIFEST);
// Only this scope's old precaches: every Pages site on the account shares the origin.
cleanupOutdatedCaches();

// Every navigation is the one page; ?subject= and ?seed= are read by the app.
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

const sameOrigin = (url: URL) => url.origin === self.location.origin;

registerRoute(
  ({ url }) => sameOrigin(url) && url.pathname.includes('/assets/lazy/'),
  new CacheFirst({
    cacheName: LAZY_CACHE,
    // A retry's ?retry=N names the same file. Vary is ignored too: a module request carries an
    // Origin header the page's refetch lacked, and a server that varies on it would never match.
    matchOptions: { ignoreSearch: true, ignoreVary: true },
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      // Builds that change a chunk leave its old copy behind; this bounds what piles up.
      new ExpirationPlugin({ maxEntries: 600, purgeOnQuotaError: true }),
    ],
  }),
);

// Fonts outside the Latin set the shell precaches (Latin Extended, Vietnamese).
registerRoute(
  ({ url }) => sameOrigin(url) && url.pathname.endsWith('.woff2'),
  new CacheFirst({
    cacheName: 'wordfinder-fonts',
    matchOptions: { ignoreVary: true },
    plugins: [new CacheableResponsePlugin({ statuses: [200] })],
  }),
);

// A page the hand-written worker loaded keeps running its modules from src/ after this worker
// takes over, and can still import a background that no longer exists on the server. Its old
// cache has it; main.ts deletes those caches once a page of this build is running.
registerRoute(
  ({ url }) => sameOrigin(url) && /\/src\/.+\.js$/.test(url.pathname),
  async ({ request, url }) => (await caches.match(url.origin + url.pathname)) ?? fetch(request),
);
