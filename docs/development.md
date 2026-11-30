# Word Finder — developer notes

How the code is laid out and how to work on it. The [README](../README.md) describes the
game; [CLAUDE.md](../CLAUDE.md) covers how the project fails and how to avoid it.

Word Finder is fully client-side: TypeScript built by Vite into static files, with no
framework and no server code; the only library that ships is Workbox, in the service worker.
`npm run build` writes `dist/`, which is what GitHub Pages serves; nothing in the repo root is
served as is.

## Project layout

| File | Purpose |
| --- | --- |
| `index.html` | Markup, plus a short inline script that resolves the appearance before first paint. Vite's entry: it loads `src/main.ts`. |
| `vite.config.ts` | The build (`base: './'`, so one build serves from `/word-finder/` and from `/`), vite-plugin-pwa, the lazy chunks, and Vitest with its coverage floor. |
| `tools/vite/lazy-chunks.ts` | Vite plugin: makes every background module that exports `start()`, every icon drawings file and every word pool its own chunk under `assets/lazy/`, and exposes their URLs as `virtual:lazy-chunks`. |
| `public/manifest.webmanifest` | PWA manifest, copied to `dist/` as is. |
| `public/icon-192.png`, `public/icon-512.png` | App icons, drawn by `npm run icons`. |
| `tsconfig.json`, `tsconfig.sw.json`, `tsconfig.node.json` | Three strict programs, since their globals clash: the app (DOM), the worker (WebWorker) and Node (config, tests). Shared options are in `tsconfig.base.json`. |
| `.github/workflows/pages.yml` | On a push to `main`: typecheck, unit tests, build, `dist/version.txt`, deploy. |
| `firestore.rules` | Firestore security rules for accounts. The app never loads it; it is pasted into the Firebase console. |

The engine lives in `src/`, split on the pure-logic / DOM boundary. The pure modules
have no DOM access at all, which is what makes them cheap to unit-test:

| File | Purpose | |
| --- | --- | --- |
| `src/rng.ts` | Seeded PRNG (`random`, `int`, `sign()` for a seeded ±1, `shuffle`) and `?seed=` / `?subject=` / `?category=` resolution. | pure |
| `src/puzzle.ts` | Word placement, grid fill, drag snapping, hit-detection. | pure |
| `src/layout.ts` | The board every deal uses, the old phone board a save can still hold (presets, word mixes, `shapeOf`); the layout itself is `styles.css`. | pure |
| `src/storage.ts` | Reads and writes the saved game; discards a save it cannot trust. Also `isRecord`, the plain-object check `progress.ts` and `levels.ts` validate with, and `makeBadgeMemory`, the title card's icons for the last subjects shown. | pure |
| `src/progress.ts` | Word coverage per subject: the shuffle bag, and the draw preference. | pure |
| `src/levels.ts` | Level mode: level n's category, subject and puzzle seed from the account seed alone, so every device deals the same level; the progress record, its merge rule, and its local cache. | pure |
| `src/scoring.ts` | Scores one level from its find/reveal events: words, streak, difficulty, speed against par, reveal costs and completion bonuses, as itemised lines that sum to the total. `formatClock` for times. | pure |
| `src/cloud.ts` | Accounts: username sign-up and sign-in, and one cloud copy of progress, over the Firebase Auth and Firestore REST APIs through an injected `fetch`. Hidden while `FIREBASE` is empty — see [Accounts (Firebase)](#accounts-firebase). | pure |
| `src/view.ts` | Renders cells, selection pills, the word list and the title card's progress count; `make()` builds an element with class, text and attributes for every module that builds DOM. | DOM |
| `src/effects.ts` | Confetti and the WebAudio chime. | DOM |
| `src/picker.ts` | The New game dialog, on one of two sides: the category list (the dock's Category key) or Levels (the Levels key: the account and its level, drawn by `account.ts`). Reports a category id or that the level was asked for; owns no game state. | DOM |
| `src/subpage.ts` | A page inside the Settings card, opened from a row on the main page (Theme, Background) or from outside Settings (Sign in, from Levels, whose Back goes back there): it takes the card's place until Back. Owns no setting. | DOM |
| `src/pane.ts` | A modal pane over the page (New game and Levels, Settings): the page under it inert, the key that opened it expanded, focus on its heading and back to that key. | DOM |
| `src/lookpicker.ts` | The Theme page: a wide swatch per theme split into its light half and its dark half, each a radio and a miniature of the game in that look (a 4x4 board with two found words, its edges, corners, shadow and texture, and a strip of the word band), drawn by the look's own tokens, which are read off the live stylesheet on the first open and set on the half under their own names. The Theme row's small copy. | DOM |
| `src/stylepicker.ts` | The Style page: a card per style (and Random), a radio and a picture of WORD found in that style, drawn by the board's own `.pill` rules, which `styles.css` scopes to the card's `.stylemini[data-style]` as well as to the root. The Style row's small copy, tagged Random under Random. | pure |
| `src/bgpicker.ts` | The Background page's markup: under Manual a dropdown whose menu has an option per entry in the backgrounds registry, under section headings (`MOVING_SECTIONS`: icon motions first, an unlisted scene under More), the note on each way of choosing, and the row's summary (the background showing, tagged Theme or Random). | pure |
| `src/backgrounds.ts` | The backgrounds registry (id, name, tile glyph, module), each background's own look (`LOOKS`, `LOOK_OF`, `lookOf()`: a dark and a light version of a ground, whether it is dark, and six colours, the same in every theme of that flavour), each theme's own background, `resolveBackground()`, which says what a deal shows by Theme, Random (by the seed, never the last pick) or Manual, and `makeBackdrop()`, which runs one background at a time in its host. The modules in `src/backgrounds/` load on first use. | pure-ish |
| `src/glass-shares.ts` | Generated by `tools/sims/backgrounds/glass-shares.mjs` from `glass.mjs` runs: each background's own share of the surface under the board and the words, per flavour, and `glassVars()`, the custom properties `main.ts` sets for it. styles.css takes the lesser of these and the look's own shares. |
| `src/levelplay.ts` | Levels mode's bookkeeping: deals a signed-in player's next level (an unfinished one resumes by its saved subject), times it in active play only, records finds and reveals, then scores and banks it, keeping this device's copy and the cloud's together. | pure |
| `src/account.ts` | The levels screens outside the board: the Levels side of the New game dialog (signed out a pitch and Sign in; signed in the profile, an initial, the username, its points and saving and Sign out, over the level to play), the sign-in form, which also creates accounts, and the win card as a level's score card (`showLevelWin`, `clearLevelWin`). Renders into hosts main.ts gives it and talks only to `levelplay.ts`. | DOM |
| `src/scorecard.ts` | The end-of-level score card inside the win card: plays `scoring.ts`'s breakdown a line at a time (Skip jumps to the end), then counts down to the next level, with Stay to cancel. An optional footnote under the total gives the account's new total. Owns its timers; pauses its reveal while the page is hidden, and `hold()` drops the countdown, which main.ts calls wherever it cancels the plain card's, hiding the page included. | DOM |
| `src/settings.ts` | Player preferences (how the background is chosen, the Manual pick, the style and its Random pick, letter size, difficulty, sound, vibrate, motion, Reveal and auto-start) as one validated record (the retired `play` key, New game's Random or Levels, is dropped on load); the theme and its flavour stay in `appearance.ts`, least-seen in `progress.ts`. | pure |
| `src/backgrounds/frame-loop.ts` | The loop every animated background runs on: exactly 30fps at any refresh rate, nothing while the page is hidden or under reduced motion, and a re-measure when the host's box changes. Not a lazy chunk itself (it exports no `start()`): a shared chunk, precached with the shell. | DOM |
| `src/backgrounds/drifting-icons.ts` | The first subject background: the subject's icons drifting at 30fps. The seed picks one of six variants per subject. Shared code is in `icon-scene.ts`, whose `iconBase` sets up the older icon motions; `subject-icons.ts` and the drawings in `icons/flat/` (Fluent Emoji, one module per category) are generated by `tools/art-src/iconmap/emit.mjs`. Lazy chunks under `assets/lazy/`, kept out of the precache. | DOM |
| `src/backgrounds/subject-motion.ts` | Subject motion: runs the motion its subject is mapped to (`SUBJECT_MOTION`, else its category's `CATEGORY_MOTION`, in `subject-icons.ts`), by a dynamic import of one of the modules below through `importBackground`, so one that failed to load is tried again online or on its next start. | DOM |
| `src/backgrounds/icon-parade.ts`, `icon-bloom.ts`, `icon-tiles.ts`, `icon-orbit.ts`, `icon-swim.ts`, `icon-flutter.ts`, `icon-fall.ts`, `icon-bounce.ts`, `icon-rise.ts`, `icon-pulse.ts`, `icon-sway.ts`, `icon-ripple.ts` | The motions, each moving the subject's icons its own way at 30fps (marching in lanes, opening one at a time, a scrolling wallpaper, a carousel, swimming, fluttering, falling, bouncing, rising, pulsing in waves, swinging on strings, floating among ripples). Parade, Bloom, Wallpaper and Carousel are tiles of their own; the rest are reached through Subject motion. Side-on icons face the way they move (`facingOf` in `icon-scene.ts`, from `tools/art-src/icons/facing.json`). Lazy chunks under `assets/lazy/`, kept out of the precache. | DOM |
| `src/backgrounds/stage.ts`, `icon-stage.ts`, `paint.ts` | The base the styles added from 2026-10-16 share: a canvas at the device pixel ratio drawn in CSS px, the background's own colours, a seeded rng, the variant (0-2) and the 30fps loop; a style gives a scene of `lay`, `step` and `draw`. A small resize calls `lay`; one past `REMAKE` (15%) on either side from the size the scene was made at, a rotation or an iPad Home Screen app's window growing after launch, makes the scene again from the seed, so nothing kept from the launch size survives it. `icon-stage.ts` adds the subject's icons as sprites and `icon(k, x, y, size, rot, alpha, dir)`. `stage.ts` also exports `mix`, `clamp`, `byArea` and `smoothstep`. `paint.ts` is the drawing kit: `rgbOf`, `nearestHue`, `hash01`, `css`, `offscreen`, `radial`, `softDot`, `roundRect` (for browsers without `ctx.roundRect`), `fillRoundRect` and `disc`. Scenes import only `stage.ts` and `paint.ts`, so they never load the icon drawings. Shared chunks, precached with the shell. | DOM |
| `src/backgrounds/*.ts` on `stage.ts` | One style each, named in the registry in `src/backgrounds.ts`: icon motions (`icon-warp.ts`, `icon-kaleido.ts` and on, `perDeal`) and scenes that draw no icons (`rain.ts`, `galaxy.ts`, `fireflies.ts` and on). Each has three variants the seed picks, described in its header. | DOM |
| `src/main.ts` | Entry point: owns game state, wires events, registers the SW. | DOM |
| `src/catalog.ts` | The 25 category names. No subjects, no words — loads on every visit. | data |
| `src/subjects/*.ts` | One category's word pools, 40+ words per subject. A lazy chunk each under `assets/lazy/`, loaded on first use. | data |
| `src/subjects.ts` | Resolves a subject id to its pool, memoising each category module. | pure-ish |
| `src/importer.ts` | A dynamic import that can be tried again after it fails, used for the word pools and backgrounds: each retry asks for a fresh `?retry=N` URL, since a page never retries one it has failed on. | pure |
| `src/appearance.ts` | The look, a theme and its flavour: `setLook` (a Theme page half), `setTheme` and `setDark` (the Theme page's Dark mode switch), resolved onto `<html>` and persisted. Retired theme ids map to the nearest theme now (`RETIRED_THEMES`); display names that are not the id capitalised (`Card table`) are listed. | DOM |
| `src/lazy.ts` | `importLazy()`: loads a background, icon drawings file or word pool by its built URL from `virtual:lazy-chunks` (statically imported by main.ts, so it is in the entry chunk), with `importer.ts`'s retry query on it. | pure-ish |
| `src/styles.css` | All styling. Starts with the Fontsource `@import`s (Atkinson Hyperlegible 400/700, Space Grotesk 500/700, self-hosted), then the token blocks (14 themes, each a dark block of colours and shape tokens (corners, edges, board texture and frame, bead shape, the New game key) and a light block of colours), then the Theme character rules that bring those tokens to the pieces, then the Float layout, edge to edge on every shape with nothing cut off by the screen: upright full-width bars, the board spanning the width and the band filling down to a dock on the bottom edge; on its side whole cards 4px from every screen edge, the board the full height and a rail of the title card, the band and the dock filling the rest, content down to `--home` above the bottom edge. The band is a size container whose rows and words grow to fill it. | |
| `src/sw.ts` | The service worker (Workbox, built by vite-plugin-pwa into `dist/sw.js`): precaches the shell, caches `assets/lazy/` on first use and serves this build's chunk to a page asking under an older build's name. | worker |
| `src/vite-env.d.ts` | Types for Vite's globals and `virtual:lazy-chunks`. | |

### Reproducible puzzles

`?seed=N` pins the puzzle, `?subject=<id>` pins the subject, `?category=<id>` pins the
category and picks a subject inside it — e.g. `/?seed=1&subject=nature/birds`. With
none of them, the clock seeds it and a subject is chosen by coverage (below).

**A pinned `?seed=` bypasses the coverage bag entirely**, so it reproduces the same grid
for every player regardless of what they have already seen, and consumes nothing. Without
that, one seed would deal different grids to different people and the pinned-puzzle
contract the e2e suite rests on would not hold.

### Word coverage

A subject's pool holds 40–105 words and a puzzle draws 12, so one win shows about a
quarter of a subject. `src/progress.ts` gives each subject a **shuffle bag** of the words
not yet drawn this cycle; `pickWords` prefers those, and emptying the bag refills it and
counts a cycle.

Measured by playing it, not by arithmetic:

| Pool | Deals to see every word | Random draw, for comparison |
| --- | --- | --- |
| 48 words (median) | 7 | — |
| 105 words (largest) | 16 | ~70 |

The idealised figure would be `ceil(pool / 12)` — 4 and 9 — and the bag does not reach it,
because the length buckets in `mix` are quotas the bag cannot override. Once one bucket's
unseen words are used up, that bucket re-serves seen words while the others still have
fresh ones, so the last few words arrive slowly. Keeping the mix intact is the deliberate
trade: a deal that is all long words is worse than a deal with a repeat in it.

The subject you are dealt is the least-covered one in its category, which walks you
through all 24 before deepening any of them. The picker's *Favour subjects I've seen
least* checkbox turns that off; with it off the draw is uniform. There is no exhaustion
case to handle — a minimum always exists, so the pool can never empty.

Progress lives in `localStorage` under `wordfinder-progress-v1`, separate from the board
save. Validation is **merge-tolerant**, the opposite of `storage.ts`'s all-or-nothing
rule: one bad field or one bad bag is discarded and everything else survives, because one
corrupt counter must not cost 600 bags. Worst case is 28.7 KB.

### Board sizes

One board on every device since 2026-11-30 (`layout.ts` `DEAL`): **13×13 with 12 words**, at the
difficulty's mix. A phone dealt **10×10 with 8 words** before then; that preset stays only so a board
saved on it (`wordfinder-save-v1`) or a level in progress on it (`size: 10` in the level record)
is put back at 10×10 (`shapeOf`) and played to its end there. The next deal is 13×13. There is no
Board setting; a stored one is dropped. On an iPhone the board is the screen's full width upright and
its full height sideways (cells about 26-34px), with `minCell` 20 as the floor.

### Adding a subject

Add `'<category>/<slug>': 'WORD1,WORD2,...'` to `src/subjects/<category>.ts`. That is the
whole change — nothing registers a subject anywhere else. Its category is the slug's
prefix and its display name is the slug title-cased, so `sports/card-games` is `Card
Games` in `Sports & Games` without a line of configuration.

The word list must hold **40+ words**, bare uppercase A–Z, 3–12 letters, no duplicates,
with at least 6 words of 3–4 letters and 8 in each of 3–5, 5–6, 6–8, 7–9 and 9–12.
No word may appear in more than **6 of its own category's 24 subjects** — that is what a
player notices, since picking a category deals a random subject inside it. Across the
whole corpus the ceiling is a far looser 40, a regression guard rather than a quality bar:
reuse at that range is mostly polysemy, and a music scale, a fish scale and a map scale
are three words that only look alike.

`npm run test:unit` enforces all of it and names the subject, bucket or word that failed.
`npm run words` queries the same content as SQLite when you want to explore rather than
assert. Short words are the scarce ones — write those first, and never count letters by
eye.

### Adding a category

Add the entry to `CATEGORIES` in `src/catalog.ts`, create `src/subjects/<id>.ts`
exporting a `WORDS` record, and add **nothing** to `src/sw.ts` — the build makes the module a
lazy chunk and the worker caches it on first use. The picker reads its options from the catalog.

## Tests

| Path | Purpose |
| --- | --- |
| `tests/unit/` | Vitest specs for the pure `src/` modules (`rng`, `puzzle`, `layout`, `storage`, `progress`, `appearance`, `catalog`, `subjects` and the rest), the word-list and overlap contract every subject must meet (`content`), and a token-parity check on the stylesheet (`tokens`). No browser. `npm run test:unit` runs them with v8 coverage and fails any graded file under 90% lines, branches or functions; `vite.config.ts` lists the files left ungraded (data, canvas backgrounds, the worker, the DOM modules the e2e suite covers). |
| `tests/e2e/` | Playwright specs (`smoke`, `gameplay`, `layout`, `picker`, `regressions`, `ux`, `appearance`, `progress`, `account`, `levels`, `settings`, `themes`, `backgrounds`, `sw`) against the built site: `tests/global-setup.ts` runs `vite build` before every run, and `tests/server.mjs` serves `dist/` with GitHub Pages' headers. Projects: `desktop`, `mobile` (touch), `safari` (the layout spec in WebKit) and `dev`, where the tests tagged `@dev` mount single modules from `/src/*.ts` on a Vite dev server one port up. |
| `tests/live/` | Playwright smoke test against the real deployed GitHub Pages site — see [Development](#development). |
| `tests/viewport.ts` | The screen shapes the app is judged against (with the safe-area insets of the Home Screen and landscape ones), the geometry measurement that decides whether it fits at them, `edges()`, the bare background between the pieces and the screen's edges, which is 0 on an edge-to-edge layout, and `frames()`, whatever the screen cuts off or clips (edges, display corners, insets, the home indicator). Shared by `playwright.config.ts`, `layout.spec.ts`, `npm run shots` and `tools/sims/layout/edges.mjs`. |
| `tools/` | Dev-only, nothing the app imports: `words-db.mjs` (`npm run words`) queries the corpus as SQLite, `shots.mjs` (`npm run shots`) renders every device shape to `.shots/`, `icons.mjs` (`npm run icons`) redraws the app icons in `public/` from the default theme's dark colours, with `--check` to catch a stale pair, `readme-shots.mjs` retakes the README's screenshots in `docs/screenshots/` from the live site. `tools/sims/backgrounds/frames.mjs` hashes every background's frames under a stepped clock, so a refactor can prove it draws identical frames. Scripts that import `src/` run under `npx tsx`, which resolves the `.js` specifiers to the `.ts` files. `tools/vite/` holds the build's own plugin. |

## Development

Vite builds the site; Node 20.19+ or 22.12+.

```bash
npm ci                      # one-time; also run: npx playwright install chromium webkit
npm run dev                 # the source with hot reload; no service worker
npm run build               # writes dist/, what visitors get
npm run preview             # serves dist/
npm test                    # unit + end-to-end, against a local build
npm run test:unit           # Vitest, no browser; fails any graded file under 90% coverage
npm run test:e2e            # Playwright: builds dist/ and starts its servers for you
npm run typecheck           # tsc over the app, the worker and Node at once; emits nothing
npm run test:live           # against the deployed site, AFTER pushing
```

`npm test` (unit + e2e) is offline and deploy-independent; run it in full once before a
push. The e2e suite runs on half the cores' worth of workers (`WORKERS=n` overrides it; more
than that is slower, since each page's animated background keeps about a core busy), with
`sw.spec.ts` in order on a server of its own, and takes about 8 min on a 4-core cloud thread.
`tsc` is TypeScript 7, the native compiler, and keeps its incremental state in
`node_modules/.cache/tsc`: a typecheck takes about 1.6s, and 0.6s when little changed. `npm run test:live` is separate and opt-in: it drives a
real browser against `https://beeberbab.github.io/word-finder/` to check the
things only production can — that the service worker actually registers and
takes control there, and that every asset the service worker precaches actually
resolves on the live site. Run it manually after `git push`, once
`https://beeberbab.github.io/word-finder/version.txt` matches `git rev-parse HEAD`; it is
never invoked by `npm test`.

See [Reproducible puzzles](#reproducible-puzzles) above for `?seed=` / `?subject=` /
`?category=` — the same URL parameters the tests pin puzzles with.

## Host on GitHub Pages

1. Create a repo (e.g. `word-finder`) — or name it `<username>.github.io` to serve at the root.
2. Copy the repo's files into its root, `.github/workflows/pages.yml` included.
3. In the repo: **Settings → Pages → Source: GitHub Actions**, then push to `main`. The workflow
   runs `npm run typecheck`, the unit tests and `npm run build`, writes the commit's SHA to
   `dist/version.txt` and deploys `dist/`. Its check runs are readable with
   `gh api repos/<owner>/<repo>/commits/<sha>/check-runs`.
4. Open `https://<username>.github.io/word-finder/` (or `https://<username>.github.io/`).

> Note: the build uses ES modules, so open it over `http(s)://` (GitHub Pages, `npm run preview` or any local server), not via `file://`.

Works on iPad, phone, laptop. On iPad/iPhone: Share → **Add to Home Screen** to install. On Chrome/Edge: install icon in the address bar. Runs offline after the first visit.

## Accounts (Firebase)

Accounts are optional and stay hidden until `FIREBASE` in `src/cloud.ts` holds both
values. It now holds the `word-finder-10f77` project's. They talk to Firebase Auth and Firestore over REST with `fetch`; there is no
Firebase SDK. Players type a username, which `cloud.ts` turns into a never-delivered
address at `users.word-finder.invalid`. Firebase accepts that domain: on 2026-10-02
`tools/levels-review/firebase-live.mjs` signed up two throwaway accounts with it, saved and
loaded progress, saw the published rules refuse other accounts and extra fields, and deleted
everything it made.

In the game, the dock's Levels key opens the Levels dialog, which signs in or creates an account
(on a Sign in page of Settings that returns to it), shows the account and deals its level. The
title card adds a "Level N" tag after the category while the level is on the board, and its score
card adds the points to the account. A level in progress is saved
on every find and whenever the page is hidden, so leaving it for a random game, reloading, or
picking it up on another device keeps its finds and its clock.

To turn them on:

1. Create a project in the [Firebase console](https://console.firebase.google.com/).
2. **Project settings → General → Your apps → Add app → Web**. Note the `apiKey` and
   `projectId` from the config it shows. Hosting is not needed.
3. **Authentication → Sign-in method → Email/Password → Enable** (leave email link off).
4. **Firestore Database → Create database** in **production mode**.
5. **Firestore → Rules**: paste [`firestore.rules`](../firestore.rules) and **Publish**.
6. In the [Google Cloud console](https://console.cloud.google.com/apis/credentials) for
   the same project, open the **Browser key** and set **Application restrictions →
   Websites** to `https://beeberbab.github.io/*` (add `http://localhost:5173/*` to test
   locally).
7. Paste the two values into `FIREBASE` in `src/cloud.ts` and push.

The web API key is a public identifier, not a secret: it ships to every visitor. What
protects players' data is `firestore.rules`.
