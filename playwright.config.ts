import { defineConfig, devices } from '@playwright/test';
import { device } from './tests/viewport';

// PORT moves the whole run, servers included (tests/server.mjs reads it too), so a second
// checkout can test itself instead of reusing a server another checkout left on 5173. The run
// takes PORT, PORT + 1 and PORT + 2.
const PORT = Number(process.env.PORT || 5173);
const BASE = `http://localhost:${PORT}`;
// The Vite dev server, for the tests tagged @dev: they import one of the app's modules into the
// page by URL, which a production bundle has no URL for.
const DEV = `http://localhost:${PORT + 1}`;
// sw.spec.ts alone, on a server of its own: it counts the requests that reach the server
// (/__stats) and swaps in a second build (/__variant), which other workers' pages would disturb.
const SW = `http://localhost:${PORT + 2}`;
// Headless Chromium otherwise acks each drag step a frame late, at about 20fps; a full solve
// takes 9s instead of 5s. The app's own 30fps frame loop is unchanged.
const chromiumFrames = { launchOptions: { args: ['--disable-frame-rate-limit'] } };
const desktop = { ...devices['Desktop Chrome'], viewport: { width: device('Desktop').w, height: device('Desktop').h }, ...chromiumFrames };

export default defineConfig({
  testDir: './tests/e2e',
  // Builds dist/ before every run, so a server left up by an earlier run still serves this code.
  globalSetup: './tests/global-setup.ts',
  // A full solve is a dozen real drags over the frosted board, which headless Chromium blurs in
  // software: 5-10s here on 2 workers, and past the default 30s on a machine a third as fast.
  timeout: 60_000,
  // Tests spread over workers one by one, each in its own browser context; sw.spec.ts stays in order.
  // Half the cores by default: each page's animated background keeps about one core busy, so on
  // 4 cores 2 workers ran the suite in 7.8 min, and 3 or 4 in 8.6. WORKERS=n overrides it.
  fullyParallel: true,
  workers: process.env.WORKERS ? Number(process.env.WORKERS) : '50%',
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
      command: 'node tests/server.mjs',
      url: `${SW}/__stats`,
      env: { PORT: String(PORT + 2) },
      reuseExistingServer: true,
      stdout: 'ignore',
    },
    {
      // --bypass-lock: Vite refuses to start while the last run's dev server is still exiting, and
      // a second server for this checkout could not take the strict port anyway.
      command: `node node_modules/vite/bin/vite.js --port ${PORT + 1} --strictPort --bypass-lock`,
      url: `${DEV}/`,
      reuseExistingServer: true,
      stdout: 'ignore',
    },
  ],
  // Every device deals the 13x13 board; each project's viewport picks the layout it is played in.
  // `window.screen` in headless Chromium always mirrors the viewport (Playwright's `screen` option is
  // accepted and then ignored), so largeScreen's unit tests cover what it reads.
  projects: [
    { name: 'desktop', grepInvert: /@dev/, testIgnore: /sw\.spec\.ts/, use: desktop },
    { name: 'sw', testMatch: /sw\.spec\.ts/, grepInvert: /@dev/, fullyParallel: false, use: { ...desktop, baseURL: SW } },
    // account.ts, picker.ts and scoring.ts mounted on their own in the page, from /src/*.ts.
    { name: 'dev', grep: /@dev/, use: { ...desktop, baseURL: DEV } },
    // Layout again in WebKit, the engine of every iPhone: the board is sized from dvh units, safe
    // areas and a first layout whose timing WebKit has differed on before (it once laid the board
    // out before its styles applied, and it overflowed). Chromium cannot show that class of bug.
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
      use: { ...devices['Desktop Chrome'], viewport: { width: device('iPhone portrait').w, height: device('iPhone portrait').h }, hasTouch: true, ...chromiumFrames },
    },
  ],
});
