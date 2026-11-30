# Word Finder

A client-side word search PWA in TypeScript, built by **Vite** and deployed to GitHub Pages by
a GitHub Actions workflow. `npm run dev` serves the source with hot reload; `npm run build`
writes `dist/`, which is what visitors get. Nothing in the repo root is served as is.

**Read [docs/handoff.md](docs/handoff.md) first.** It has the owner's decisions, what is on
main, and the gaps left open on purpose.

[docs/development.md](docs/development.md) has the file-by-file map and the topic format;
[README.md](README.md) describes the game for visitors. This file covers what neither
does: how the project fails, and how to work on it without causing that.

## Constraints

- **Dependencies:** well-maintained libraries are welcome where they do a job better than
  custom code (owner, 2026-11-28): Vite, vite-plugin-pwa/Workbox, Fontsource, Vitest, tsx.
  Everything is a devDependency; the shipped bundle carries Workbox (in the worker) and nothing
  else. Firebase stays the hand-written REST client in `src/cloud.ts`: the SDK is far heavier
  and adds nothing it lacks.
- **TypeScript, strict**, in three programs because their globals clash: the app
  ([tsconfig.json](tsconfig.json), DOM), the worker ([tsconfig.sw.json](tsconfig.sw.json),
  WebWorker) and Node ([tsconfig.node.json](tsconfig.node.json): config, tests). `npx tsc
  --noEmit` checks the app; `npm run typecheck` checks all three. Imports keep `.js`
  specifiers, which resolve to the `.ts` files.
- **`src/` is split on the pure / DOM boundary.** `rng`, `puzzle`, `layout`,
  `storage`, `catalog` touch no DOM, which is the only reason they are cheap to
  unit-test. Reaching for `document` in one of those files costs that.
  (`appearance` is *not* in that set — it resolves and writes `data-appearance` on
  the root element.)

## Deploying

Push to `main` and it goes live: [.github/workflows/pages.yml](.github/workflows/pages.yml)
runs `npm run typecheck`, the unit tests and `npm run build`, then deploys `dist/` (Pages'
Source is "GitHub Actions" since 2026-11-28). No PRs; the e2e suite runs locally before a push.
The live site serves `version.txt` with the deployed commit's SHA: a push is live when it
matches. A second workflow,
[.github/workflows/prune-branches.yml](.github/workflows/prune-branches.yml), deletes every
branch already merged into main after each push to main: GitHub's "Automatically delete head
branches" fires only on a pull request's merge, and work here never goes through one. **`/ship` is user-invoked** — Claude cannot launch it (the
skill sets `disable-model-invocation`, deliberately: deploying is the user's call).
Ask the user to run it, or follow its steps in `.claude/skills/ship/SKILL.md` by
hand and say that is what you did. It
sequences the steps and waits for the site to actually serve your commit.

`npm test` is deploy-independent and proves nothing about the deployed site.
`npm run test:live` runs against the real thing and only makes sense after a push.

## How much to check

Match the check to what the change can break. The hook already covers the cheap
ground continuously, so re-running everything after every edit buys nothing and is
the main way a small change turns into a long session.

| When | Run | Cost |
| --- | --- | --- |
| Every edit | the PostToolUse hook — automatic, nothing to type | ~1s |
| Before committing | the one e2e spec covering what you touched | ~5s |
| Before pushing | `npm run typecheck`, then `npm test` in full, **once** | ~8 min here |
| After pushing | `npm run test:live` | ~4s |
| Reviewer subagents | on request, **or** any change to `src/styles.css` / `src/sw.ts` | minutes |

The last row is not padding. Those two files are the ones that fail silently (see
below), and the suite structurally cannot catch some of it: `layout.spec.ts` pins
one short subject name, so a rail-width change that wrapped the header for 230 of
the 600 subjects — pushing words off the bottom of a landscape phone — passed all
59 e2e tests. A reviewer found it. Everywhere else, failures are loud and the hook
plus one spec is genuinely enough.

**For anything visual, `npm run shots` beats describing it.** It renders every shape
in `tests/viewport.ts` to `.shots/`, and `--measure` prints the geometry and
shouts about off-screen cells or words below the fold:

```bash
npm run shots -- --measure          # all shapes, with numbers
npm run shots -- landscape          # just the short-landscape ones
npm run shots -- --dark --subject=sports/golf
```

Its default subject is deliberately a long name, because a short one hides exactly
the header-wrapping class of bug the suite already misses.

**Measuring a viewport by hand needs `?subject=` or a cleared save.** Every deal is
13x13, but a restored board is rebuilt at the size it was *saved* at — a phone's 10x10 save
from before 2026-11-30 comes back as 10x10, and a board restored mid-game is not the deal
the shape gets — which looks exactly like a layout bug that isn't there. `npm run shots` is immune (it always
pins a subject); a bare `page.goto('/')` is not. Clear `wordfinder-save-v1` first.

## Verifying a change

**A normal browser reload lies to you.** The service worker answers from its precache, so a
reload shows the *previous* build while the new worker installs in the background; the page
moves to the new build only when the new worker takes over and the page next reloads. Judging a
visual change without first unregistering the service worker and clearing its caches produces a
confident wrong answer. `npm run dev` has no worker at all.

Prefer the deployed site over localhost for anything about appearance, caching, or
first paint. The **deploy-verifier** subagent does the clearing correctly.

## The two files that fail silently

Everywhere else a mistake throws or fails a test. In these two it renders wrong for
one class of visitor, or serves a stale build, with no error anywhere:

- **[src/styles.css](src/styles.css)** — a three-block token layer (after the Fontsource
  `@import`s, which CSS requires first). The bare `:root` block
  holds type tokens and must stay first in the file; `:root, :root[data-appearance="dark"]`
  is the default-and-dark palette; `:root[data-appearance="light"]` is light. Both
  palettes declare the same colour tokens (shape tokens and the few shared ones sit in the dark block
  only, whose bare `:root` covers light too), and new colours must be tokens rather than literals. **A palette edit also repaints the app icon** — `icon-*.png`
  are rendered from the dark palette by `npm run icons`, and `npm run icons -- --check`
  exits non-zero when the committed pair no longer matches. The icons went a full
  re-palette wearing the old teal because nothing checked. They live in `public/` and are
  precached by content revision, so a redrawn icon reaches installed copies with no manual bump.
- **[src/sw.ts](src/sw.ts)** — Workbox, built by vite-plugin-pwa. The precache is the shell
  (every file outside `assets/lazy/`, the Latin fonts, icons, manifest); `assets/lazy/`
  (backgrounds, icon drawings, word pools) is cache-first on first use, ignoring `?retry=N` and
  `Vary`, and a page still running an older build gets this build's chunk under its old name
  (that is why lazy chunks are listed in the manifest). A route serves old `/src/*.js` URLs from
  the pre-Vite worker's caches to pages still running that build; the worker deletes those caches
  (`wordfinder-v<N>`, `wordfinder-subjects`) when a page of this build asks and no other window
  is open. Every Pages site on the account shares the origin, so only Word Finder's caches are
  touched.
  `node tools/sims/sw/upgrade.mjs` plays the upgrade from the pre-Vite build in Chromium and WebKit.

Dispatch the **cascade-and-cache-reviewer** subagent when a change touches either,
or the inline appearance resolver in [index.html](index.html).

**Don't reason about CSS cascade, browser API behaviour, or cache semantics from
first principles — check them.** That is where confident plans in this repo have
been wrong, and all three are cheap to verify directly.

## Adding things

**A module:** create it in `src/` and import it; Vite bundles it and the worker precaches it
with the shell. Add a unit test if the module is pure, and a row to the file table in
docs/development.md.

**A background** is a module in `src/backgrounds/` that exports `start()`, plus its registry
entry in `src/backgrounds.ts`. [tools/vite/lazy-chunks.ts](tools/vite/lazy-chunks.ts) makes
every such module, every icon drawing file and every word pool a lazy chunk under
`assets/lazy/`, kept out of the precache so the shell stays small, and gives the app its URL
(`src/lazy.ts`) so a failed load can be retried. Helpers there that export no `start()`
(`stage.ts`, `frame-loop.ts`, …) stay ordinary shared chunks.

**A subject:** append `'<category>/<slug>': 'WORD1,WORD2,...'` to
`src/subjects/<category>.ts`. That is the whole change — the category comes from the
slug prefix and the display name from the slug title-cased, so nothing else
registers it. 40+ words, uppercase A–Z, 3–12 letters, and six length-bucket floors
that [tests/unit/content.test.ts](tests/unit/content.test.ts) enforces by name. 12
words are drawn per puzzle, on the one 13x13 board every device deals.

**Never count letters by eye when writing content.** It was the single largest
source of wasted time in the session that wrote all 600 subjects — every agent that
hand-counted got lengths wrong. Run the pools through a script and read the failures.

## Automation in this repo

A `PostToolUse` hook ([.claude/hooks/verify.sh](.claude/hooks/verify.sh)) runs after
every edit to `src/**/*.ts`, `src/styles.css`, `index.html`, `vite.config.ts` or
`tools/vite/*.ts`: it runs the unit tests that import the edited file (`vitest related`) and
`tsc` (TypeScript 7, the native compiler) over the app and the worker, all at once and incrementally. It takes about 1s and blocks on failure.

A `SessionStart` hook ([.claude/hooks/cloud-session.sh](.claude/hooks/cloud-session.sh)) runs only
in cloud threads: it runs `npm ci` when `node_modules` is missing and makes Chromium trust the
session's network proxy, without which `npm run test:live` fails on a certificate error. It
prints only when a step failed.

Commits are authored as `BeeBeRBaB <puchkiray@outlook.com>` and carry no
`Co-Authored-By` trailer. The owner's checkout sets this in its git config; a fresh clone
(a cloud or Project thread) has neither, so run `git config user.name BeeBeRBaB` and
`git config user.email puchkiray@outlook.com` before the first commit. Match the
existing subject style: imperative, specific, often two clauses joined by "and".
