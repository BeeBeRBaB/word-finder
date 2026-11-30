# Word Finder — handoff (finished 2026-10-06; moved to TypeScript and Vite 2026-11-28)

Every item on the owner's list has shipped. This file holds the owner's decisions, what is on main
and the gaps left open on purpose; git log has how each got there. CLAUDE.md governs how to work;
docs/development.md has the file map.

## Owner decisions

All answered. A new question goes here, asked in one message with the default marked.

1. **Branches** (2026-10-02): threads fast-forward verified work into `main` themselves.
2. **Ultracode** (2026-10-02): not enabled repo-wide in `.claude/settings.json`.
3. **Background area** (2026-10-16): the whole page only; a stored Word list area is dropped.
4. **Streak after a reveal** (2026-10-02): a reveal restarts the streak (`scoring.ts` clears `lastFind`).
5. **Frame cap** (2026-10-02): every animation draws exactly 30fps at any refresh rate (`frame-loop.ts`;
   measure with `check.mjs --hz=N`).
6. **Themes** (2026-10-03, reworked 2026-11-29): 14 themes, each a shape as well as colours in both
   flavours, Phosphor the default; colour-only themes were rejected. Retired names migrate
   (`RETIRED_THEMES`). Taste for any new one: stylized, minimal, casual; no Toy box, no purple silky look,
   no grainy texture, no italics, mono or tracked capitals; the two faces only.
7. **Firebase** (2026-10-02): project `word-finder-10f77` (`FIREBASE`). The owner does the console steps and
   publishes `firestore.rules`: tell them whenever it changes.
8. **Still backgrounds** (2026-10-20): removed; every background is animated (history at `7386e3a`).
9. **Loud backgrounds** (2026-10-20): contrast is fine, but no big flat slab of one colour and no purple or
   violet silky grounds.
10. **TypeScript and Vite** (2026-11-28): strict TypeScript, Vite, Actions deploy; well-maintained dev
    libraries welcome; Firebase stays the hand-written REST client; still an installable PWA.
11. **One board size** (2026-11-30): one 13x13 board with 12 words on every device, using an iPhone's full
    width upright and full height sideways. The Board setting is gone.
12. **Edge to edge** (2026-11-30): every device edge to edge, nothing cut off by the screen.
13. **Found-word display** (2026-11-30): tied to the theme (Marker or Index), not a setting.

## What is on main
- **Style** (`settings.ts` `style`, Style page `stylepicker.ts`): Beads (default), Blocks, Hexes, Diamonds,
  Stars, Glass, Arrow, Ribbon, Wave, Cloud, Brush, Neon or Random. `main.ts` `applyStyle` sets root
  `data-style`; Random is `pickStyle` by seed, never the last pick, saved with the board. Each style must
  read apart at a glance and in greyscale and cover the letters. Retired styles map to Beads
  (`RETIRED_STYLES`, `savedStyle`). All but Neon set letters in `--found-text` on the pill colour, which
  `tools/palettes/check.mjs` checks, with Neon's tube at 3:1. The drag is the style's shape in a pale
  accent. Known gap: Scratchpad Light's `--pill-4` nearly vanishes over its blue background.
- **Found words in the list:** Marker (Phosphor, Arcade, Poster, Sticker, Comic, Papercraft, Grove, and any
  new theme) or Index (Scratchpad, Graphite, Broadsheet, Drafting, Atlas, Chalkboard, Card table).
- **Float layout** (2026-11-29): a title card (lazy hero-icon badge, category, "Level N" pill, name fitted
  by `main.ts` `fitName`, "3/12" bubble), the board, a word band and a dock (Hint, Category, New game,
  Levels, Settings), with 4px seams and nothing else in the safe area. Upright the pieces are full-width
  square bars; sideways (27:25 and wider) they are whole cards 4px from every safe edge (more where a
  theme's hard shadow reaches, `--reach-*`), the board full height beside a rail of at least 336px. Pieces
  reach into the home-indicator inset with content `--home` (14px) above the edge. Words stay 19px bold
  or more (large text, which the glass shares assume), sized by `main.ts` `fitWords` (`--wide`).
  `tests/viewport.ts` `frames()`/`edges()` hold all of it, run by `layout.spec.ts` and
  `tools/sims/layout/`. The badge is remembered for the last 32 subjects (`storage.ts`
  `makeBadgeMemory`), painted only if `isIconMarkup` passes, since the origin is shared.
- **Settings:** one column fitting 1366x768, a full-screen page on phones and short screens; Theme,
  Background, Style and Sign in open as subpages (`subpage.ts`). Opening a pane focuses its title, never
  a dropdown (an iPhone opens it at once).
- **Theme page** (`lookpicker.ts`): the Dark mode switch and 14 swatches, each split into light and dark
  halves drawn with the look's own tokens. Keys `wordfinder-theme` and `wordfinder-appearance`.
- **Theme shapes:** each theme's dark block declares its shape tokens beside its colours (corners, edge,
  board outline and texture, band texture, thread, FAB), for both flavours. Each theme has its own background
  (`THEME_BACKGROUNDS`).
- **Background page** (`bgpicker.ts`): Theme, Random (by seed, never the last, saved with the board) or
  Manual (a sectioned tile dropdown; a scene missing from `MOVING_SECTIONS` fails a unit test). A
  missing Manual pick falls back to Theme.
  - Backgrounds keep their own colours (`LOOKS`, `LOOK_OF`, dark and light per the theme's flavour; a
    test fails on one left out) at full strength (`liftAlpha` in `frame-loop.ts`).
  - The board and words are clear glass at the lesser of the look's share and the background's own
    (`src/glass-shares.ts`, generated: re-run `glass.mjs` then `glass-shares.mjs` after changing a
    background, ink or layout). Title card and dock frost at 88%, proved by `check.mjs`.
- **Subject backgrounds** (Drifting icons, Parade, Bloom, Wallpaper, Carousel, Subject motion, and the
  icon motions) draw the subject's Fluent Emoji icons (MIT, flat colours only), mapped in
  `subject-icons.ts`. Drawings are one lazy file per category (`src/backgrounds/icons/flat/`), so a
  category seen online works offline (a test holds this). Each category's Subject motion pick is unique
  (a test holds this). 173 animated backgrounds, each one module on `stage.ts` or `icon-stage.ts` plus a
  registry entry. Scenes avoid `ctx.roundRect`, `createConicGradient` and `ctx.filter` for older Safari.
- **Levels and accounts** (`picker.ts` Levels side, `account.ts`, `levelplay.ts`): the dock's Levels key
  ("Level N" once known) opens it; signing in is a Settings subpage reached from there. `main.ts`
  `startLevel`, `reconcileLevel`, `completeLevel`. Levels deal 13x13 on every device; of two games of one
  level the smaller board wins, so a pre-2026-11-30 10x10 game plays out at 10x10. `levels.spec.ts` plays
  it against a stubbed Firebase.
- **Service worker** (`src/sw.ts`): see CLAUDE.md. A page an update took over reloads the next time it is
  hidden, once a level's save has landed and no pane, win card or toast is up. First-visit lazy loads are
  re-fetched through the worker once it controls the page.
- **Tests:** `PORT=<port> npx playwright test` moves the whole e2e run.

## Module and source notes
- **Backgrounds** are lazy chunks (`tools/vite/lazy-chunks.ts`), excluded from the coverage floor. A new one
  is one registry entry in `src/backgrounds.ts`; `perDeal: true` restarts it every deal. A new one passes
  `check.mjs <name>` and the contrast sim (`ONLY=<id>`).
- **Levels:** a level deals by its seed on every device and build, so changing `puzzle.ts`, a mix or the
  deal order re-deals levels in progress; `puzzle.test.ts`, `layout.test.ts` and `levels.test.ts` pin it.
  Scoring, levels, cloud and scorecard were reviewed (`tools/levels-review/README.md`).
- **Art sources:** `tools/art-src/iconmap/<category>.json` maps every subject to 4–6 icons, hero first;
  `tools/art-src/icons/vendor.mjs` copies drawings in; `node tools/art-src/iconmap/emit.mjs` rewrites the
  modules (`--check` is run by a unit test).
- **Theme colours:** the blocks in `src/styles.css` are the source; `npx tsx tools/palettes/check.mjs`
  checks AA and distinctness.

## Cloud environment for Project threads
`docs/environment.sh` installs Node 22.12+, Playwright's Chromium and WebKit (pinned to package-lock's
Playwright) and `certutil`. Owner steps on claude.ai/code: add a cloud environment named `word-finder`
with the script; Network Full, or Custom with the package managers plus `cdn.playwright.dev` and
`beeberbab.github.io`; pick it under Project settings > Environment.

- The script must be plain `sh` (dash) and make no repo steps: it may run where there is no checkout. It
  logs to `/tmp/setup-script.log`, ending `SETUP OK` or `SETUP FAILED:`; `sh -n` checks an edit. It is
  cached only if it finishes in about 5 minutes.
- If a thread's browsers are missing: `npx playwright install --with-deps chromium webkit`.
- The `SessionStart` hook runs `npm ci` and trusts the proxy CA in Chromium's NSS store (`certutil -A -d
  sql:$HOME/.local/share/pki/nssdb -n agent-proxy-ca -t C,, -i $HOME/.ccr/agent-proxy-ca.crt`); without
  it `npm run test:live` fails with `ERR_CERT_AUTHORITY_INVALID`.

## Dev tools for this work (each folder's README says how to run them)
- `tools/art-src/icons/`, `iconmap/`: drawings, subject maps and the module emitter.
- `tools/art-src/prototypes/`: the background gallery and `check.mjs`.
- `tools/levels-review/`: planted bugs, scoring reference, levels fuzz, deal and chi-square, scorecard.
- `tools/sims/`: generator, adjacency, SW upgrade, theme cascade and resolver, layout, Settings, and
  `backgrounds/frames.mjs`, which proves a background refactor draws identical frames.

## Done, in order
1. SW stops caching cross-origin GETs (2026-10-02). 2. Background picker (52cad50). 3. Subject art
(06bd47a, 4c92ca6). 4. Levels and accounts (0101aa9). 5. Browser-tool comparison:
[browser-tools.md](browser-tools.md) picks Playwright scripts via Bash. 6. Themes rework and review rounds
(95b9e9e, 1af5d0d, e0364a2). 7. Known gaps closed (2026-10-06). 8. TypeScript and Vite (2026-11-28).

## Left open on purpose
Targets (owner, 2026-10-03 and 2026-11-29): current iPhones and iPads both ways, as a Home Screen app and
in Safari, and laptops 1280x720 to 1920x1080 (`tests/viewport.ts`). No CSS or JS serves any other shape.
- **Other shapes and browsers** get whichever target's rules apply; `OTHER_SHAPES` checks only that no
  background shows at the edges and nothing is off screen. Tile checked/focus needs `:has()` (Firefox 121+).
- **No color-mix** (Safari < 16.2, Chrome < 111, Firefox < 113): `--hairline` and `--key` draw nothing.
- **Frosted blur:** unmeasured on real GPUs; if a device stutters, drop `#app #gridbox`'s `backdrop-filter`.
- **Theme page:** its first open spends tens of ms reading the 28 looks.
- **A level on two devices:** the higher score wins, but the other card shows its own total until the next
  sync; different difficulties on one size overwrite each other until one finishes.
- **A level across board sizes:** a pre-2026-11-30 10x10 game wins over a 13x13 one, which loses its finds.
- **Signed out mid-level:** banked on signing in again, its clock as last saved.
- **Service worker:** a retry reloads only the failed module itself; a failed import of it stays failed
  until the next launch.
- **Score card countdown bar:** the miss bar is 1.4-1.8:1 on its track (`levels-contrast.mjs` exits 1);
  waits for the owner's colour pick.
- **Real devices:** no check ran on a real iPhone.

## How this project has been run (owner's standing preferences)
- **Shipping:** push to `main` without asking (2026-10-03), authored as BeeBeRBaB <puchkiray@outlook.com>
  with no Claude trailer.
- **Verifying:** on the deployed site with the service worker cleared; simulate rather than eyeball.
- **Showing:** show examples before implementing visual changes. Keep the fonts, no italics.
- **Code:** strict TypeScript modules, well-maintained libraries where better (2026-11-28), and comments of
  one or two lines stating the fact; the story belongs in the commit message.
- **Agents:** workflows for independent tracks; don't waste tokens.
