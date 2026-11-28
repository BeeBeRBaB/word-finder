import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';
import { lazyChunks } from './tools/vite/lazy-chunks.ts';

export default defineConfig({
  // Relative, so one build serves from /word-finder/ on Pages and from / in tests and preview.
  base: './',
  build: {
    target: 'es2022',
    // Fonts and icons stay files: inlined, they would ride in every CSS and JS download.
    assetsInlineLimit: 0,
  },
  plugins: [
    lazyChunks({
      // Each background exports start(); frame-loop, stage and the other helpers do not.
      backgrounds: { dir: 'src/backgrounds', only: /export function start\b/ },
      icons: { dir: 'src/backgrounds/icons/flat' },
      subjects: { dir: 'src/subjects' },
    }),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      // Registered by main.ts; the manifest is the static one in public/.
      injectRegister: false,
      manifest: false,
      injectManifest: {
        // The shell: the page, its code and styles, the Latin fonts and the icons. Lazy chunks
        // (backgrounds, icon drawings, word pools) are cached by the worker as they are used.
        globPatterns: ['**/*.{html,js,css,webmanifest,png}', 'assets/*-latin-[0-9]*-normal-*.woff2'],
        globIgnores: ['assets/lazy/**', 'sw.js'],
      },
      devOptions: { enabled: false },
    }),
  ],
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Data (word pools, icon drawings), canvas animations that need a browser, the worker, and
      // the DOM-bound modules the e2e suite covers. The old Node gate graded only the files the
      // unit tests loaded; those that none loads are listed here, so a new one is graded at 0%.
      // lazy.ts is a bridge to a Vite virtual module and cannot load under Node.
      exclude: [
        'src/subjects/**', 'src/backgrounds/**', 'src/sw.ts', 'src/vite-env.d.ts',
        'src/account.ts', 'src/effects.ts', 'src/main.ts', 'src/picker.ts', 'src/view.ts', 'src/lazy.ts',
      ],
      // Per file, not in total: one new file at 0% barely moves a total over well-covered ones.
      thresholds: { perFile: true, lines: 90, branches: 90, functions: 90 },
    },
  },
});
