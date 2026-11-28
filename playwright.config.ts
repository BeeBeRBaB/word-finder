import { defineConfig, devices } from '@playwright/test';
import { device } from './tests/viewport';

// PORT moves the whole run, servers included (tests/server.mjs reads it too), so a second
// checkout can test itself instead of reusing a server another checkout left on 5173.
const PORT = Number(process.env.PORT || 5173);
const BASE = `http://localhost:${PORT}`;
// The Vite dev server, for the tests tagged @dev: they import one of the app's modules into the
// page by URL, which a production bundle has no URL for.
const DEV = `http://localhost:${PORT + 1}`;
const desktop = { ...devices['Desktop Chrome'], viewport: { width: device('Desktop').w, height: device('Desktop').h } };

export default defineConfig({
  testDir: './tests/e2e',
  // Builds dist/ before every run, so a server left up by an earlier run still serves this code.
  globalSetup: './tests/global-setup.ts',
  // A full solve is a dozen real drags over the frosted board, which headless Chromium blurs in
  // software: about 13s here, and past the default 30s on a machine half as fast.
  timeout: 60_000,
  fullyParallel: false,          // the service-worker tests share one origin's cache
  workers: 1,
  reporter: [['list']],
  use: { baseURL: BASE, trace: 'on-first-retry' },
  webServer: [
    {
      // dist/ with GitHub Pages' headers. Ready before the build exists, so it can start first.
      command: 'node tests/server.mjs',
      url: `${BASE}/__stats`,
      reuseExistingServer: true,   // Playwright still owns and kills the one it starts
      stdout: 'ignore',
    },
    {
      command: `npx vite --port ${PORT + 1} --strictPort`,
      url: `${DEV}/`,
      reuseExistingServer: true,
      stdout: 'ignore',
    },
  ],
  // pickPreset reads window.screen, which in headless Chromium always mirrors the
  // viewport — Playwright's `screen` option is accepted and then ignored. So each
  // project's viewport is what selects its preset: desktop gets the 13x13 board,
  // mobile the 10x10 one. The production behaviour this cannot reach — a real
  // desktop screen staying 1440px wide while its window is dragged narrow — is
  // covered by pickPreset's unit tests instead.
  projects: [
    { name: 'desktop', grepInvert: /@dev/, use: desktop },
    // account.ts, picker.ts and scoring.ts mounted on their own in the page, from /src/*.ts.
    { name: 'dev', grep: /@dev/, use: { ...desktop, baseURL: DEV } },
    // Layout again in WebKit: Safari once applied no stylesheet until a cross-origin font sheet
    // arrived, so the first layout sized the board without #app's padding and overflowed.
    // Chromium cannot show that class of bug, so only this engine catches it.
    {
      name: 'safari',
      testMatch: /layout\.spec\.ts/,
      use: { ...devices['Desktop Safari'], viewport: { width: device('Desktop').w, height: device('Desktop').h } },
    },
    // Only the specs whose behaviour actually depends on the viewport or on touch.
    // `gameplay` is the real reason this project exists: its finger-drag test sends touch
    // pointers, which needs `hasTouch` (page.mouse stays a mouse even then). `smoke` is a cheap
    // "does it render at all on a phone" check. Everything else (service worker,
    // themes, dialogs) is viewport-independent, and running it twice only bought
    // a slower suite. `layout.spec.ts` sets its own viewports, so listing it here
    // would only run the same shapes again.
    {
      name: 'mobile',
      testMatch: /(gameplay|smoke)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: device('iPhone 13 portrait').w, height: device('iPhone 13 portrait').h }, hasTouch: true },
    },
  ],
});
