# Simulations and reviewer scripts

Dev-only checks that are too slow or too broad for `npm test`. They need nothing beyond the
repo's own devDependencies (Playwright, Vite, tsx). Each browser script starts its own server on a
free port (`site.mjs`), so nothing needs to be running first: most serve this tree's Vite build,
made once per run into a temp dir by `build()` (what visitors get; `dist/` is left alone), and the
few whose page imports a module from `src/` itself run on a Vite dev server (`dev()`). `SITE=<dir>`
serves another built site instead, such as a baseline build or one with a planted bug. Scripts that
import `src/` run under `npx tsx`, which resolves the `.js` specifiers to the `.ts` files. Most of
them exit 1 when they find a problem.

| Script | What it checks | Run |
| --- | --- | --- |
| `generator/million.mjs` | Million-board check of the generator: about 1M boards per preset (every subject x 1667 seeds, all cores, about 15s). Counts throws, misspellings, touching parallel words, direction balance, coverage and replay drift. | `npx tsx tools/sims/generator/million.mjs` (`SEEDS=`, `LEVEL=easy\|normal\|hard`, `PRESETS=`, `SRC=<other src dir>`) |
| `generator/adjacency.mjs` | Independent pairwise check that parallel words never touch. Can test a candidate `puzzle.ts`. | `npx tsx tools/sims/generator/adjacency.mjs [puzzle.ts] [seeds]` |
| `sw/upgrade.mjs` | Upgrade from the pre-Vite build (hand-written worker) to this tree's Vite build, under `/word-finder/` as Pages serves it, in Chromium and WebKit: the open old page keeps importing what it had loaded once the new worker takes over, reloads into the new build when hidden with its board, settings and theme, only Word Finder's old caches go, and the new build launches with the server gone. | `node tools/sims/sw/upgrade.mjs [old=2a61639]` (`ENGINES=`, `SITE=<built dir>`) |
| `appearance/cascade.mjs` | Theme cascade. Every theme x flavour, and an absent or unknown theme or flavour, computes exactly what its look's own block in `src/styles.css` declares (unknown theme as the default, no flavour as dark), in the built page. | `npx tsx tools/sims/appearance/cascade.mjs` (`CSS=<candidate.css>`) |
| `appearance/resolver.mjs` | Fuzzes the inline resolver in `index.html` against `normalizeTheme` and `normalizePref` with hostile stored values and a throwing `localStorage`. Also checks that theme-color tracks `--bg` through look changes on the Theme page. Chromium and WebKit, on the dev server. | `npx tsx tools/sims/appearance/resolver.mjs` (`ENGINES=chromium`) |
| `settings/measure.mjs` | Settings card (or picker, or one of its pages) geometry per shape: box, overflow, scroll, columns, clipped buttons, wrapped labels. | `node tools/sims/settings/measure.mjs` (`ENGINES=`, `MODES=`, `SHAPES=`, `PANE=picker`, `PAGE=bg\|theme`, `NOFONTS=1`, `RM=reduce`, `SHOT=tag`) |
| `settings/behave.mjs` | Settings behaviour: reduced-motion paths, the sticky header at scroll bottom, and live resize between card and page. | `node tools/sims/settings/behave.mjs` (`ENGINES=`) |
| `layout/edges.mjs` | Edge to edge: for every target shape in `tests/viewport.ts`, with its safe-area insets (CDP, Chromium; WebKit runs without them), the bare background between each piece and the screen's edges and between pieces past the 4px seam, whatever `frames()` finds cut off or clipped, plus what `layout.spec.ts` holds every shape to (nothing off screen, overlapping or under New game), the cell and word size, and a PNG per shape. Exits non-zero on any. | `node --import tsx tools/sims/layout/edges.mjs [shape...]` (`--webkit`, `--dark`, `--other`, `OUT=`, `SITE=<built dir>`) |
| `layout/frames-themes.mjs` | `frames()` and `edges()` for every theme in both flavours on every target shape (Chromium, with insets): each theme draws its own edge, corners and shadow. Exits non-zero on any. | `node --import tsx tools/sims/layout/frames-themes.mjs [shape...]` |
| `settings/safe-area.mjs` | Full-screen Settings under emulated notch and home-bar insets (CDP, Chromium only). | `node tools/sims/settings/safe-area.mjs` |
| `settings/contrast.mjs` | WCAG contrast of every piece of text on every Settings page (main, Theme, Background) against what it sits on, for each theme in each flavour, phone and desktop. | `npx tsx tools/sims/settings/contrast.mjs` (`THEMES=`, `MODES=`) |
| `backgrounds/glass.mjs` | How clear the see-through board and word list can be: per background, look and shape, the least share of the surface each piece of text needs for AA under its own backdrop blur (95% of the 2px ring round each glyph), against the share it gets (the lesser of `--glass-board` / `--glass-list` and the background's own from `src/glass-shares.ts`) and the frosted count row and header. Prints each look's needs; `FRAMES` takes the worst of several moments, `SUBJECTS` runs the icon backgrounds once per subject. About 20 minutes a shape on 4 workers at one frame and subject, an hour at two frames and four subjects. | `npx tsx tools/sims/backgrounds/glass.mjs` (`SHAPES=phone,landscape,desktop`, `ONLY=`, `LOOKS=`, `STYLE=`, `FRAMES=`, `GAP=`, `SUBJECTS=`, `OUT=`) |
| `backgrounds/glass-shares.mjs` | Writes `src/glass-shares.ts` from glass.mjs's `OUT` files: each background's worst board and word need per flavour over every run, plus 10%; the icon backgrounds share the worst of theirs. | `npx tsx tools/sims/backgrounds/glass-shares.mjs a.jsonl b.jsonl ...` |
| `backgrounds/resize.mjs` | Every background started small and grown (an iPad Home Screen app's launch, a rotation) against one started at the large size, seeded and still: flags a scene whose shapes stay the launch size's or that stops at the old edge. About 3 minutes. | `node tools/sims/backgrounds/resize.mjs` (`ONLY=`, `SEED=`, `FROM=`, `TO=`, `SCALE=`, `SHOT=1`) |
| `backgrounds/contrast.mjs` | WCAG contrast of the text and icons over every background, shape and look (`MODES=` keeps the looks of those flavours), measured in the 2px ring around each glyph, and the highest host opacity that would still pass. The board's letters (found, selected and plain) are measured too, over the background seen through the board. Slow (hours with every background). It predates the glass: `glass.mjs` measures the board and the words, and `npx tsx tools/palettes/check.mjs` bounds the frosted header and count row. | `npx tsx tools/sims/backgrounds/contrast.mjs` (`ONLY=`, `MODES=`, `SHAPES=`, `LOOKS=`, `NOHALO=1`, `CSS=`) |

Screenshots go to `.shots/sims/`, which git ignores. `OUT=` overrides
that. `npm run shots` wipes `.shots/`.

Before trusting a green run, plant a failure and check that the script catches it. For
example, run million.mjs with `SRC=` pointing at a copy of `src/` whose `puzzle.ts` lays words
`'relaxed'`, or build a copy whose `src/sw.ts` lacks the old-`/src/` route and run upgrade.mjs with `SITE=` on it.
