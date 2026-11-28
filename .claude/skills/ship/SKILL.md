---
name: ship
description: Use when putting word-finder changes live — commits, pushes to main, waits for the GitHub Actions deploy to serve the new commit, and verifies the deployed site.
disable-model-invocation: true
---

# Ship

Push to `main` and confirm the change is actually live. There is no PR gate.
[.github/workflows/pages.yml](.github/workflows/pages.yml) runs `npm run typecheck`, the
unit tests and `npm run build` before it deploys `dist/`, but the e2e suite runs only
here: the local `npm test` is the only thing standing between a broken page and the
public site.

Run the steps in order. Stop and report if any step fails — do not continue to the
next one.

## 1. Preflight

```bash
git status --short
npm run typecheck
npm test
```

`npm test` is the unit tests with coverage, then e2e against a fresh `vite build`
(~10 min here). Run the whole thing once, not just `test:unit` — the PostToolUse hook
already covers related unit tests and the app and worker types on every edit, so the
Node program's types and e2e are what this adds. A failure here means don't ship;
report the output.

## 2. Commit

Commits are authored as `BeeBeRBaB <puchkiray@outlook.com>`. The owner's checkout
sets that in its git config; a fresh clone (a cloud or Project thread) has neither, so
run `git config user.name BeeBeRBaB` and `git config user.email puchkiray@outlook.com`
first. **No `Co-Authored-By` trailer**; `.claude/settings.json` suppresses it, and no
commit in this repo's history has one.

Write the subject the way this repo does: imperative, specific about the change,
often two clauses joined by "and". Look at `git log --oneline -10` and match it.

## 3. Push and wait for the deploy

```bash
git push origin main
git rev-parse HEAD
```

The workflow writes the deployed commit's SHA to `version.txt`. The push is live when
it matches `HEAD`; the query string gets past Pages' `max-age=600`:

```bash
curl -s "https://beeberbab.github.io/word-finder/version.txt?cb=$(date +%s)"
```

Poll until it matches (a deploy takes a few minutes). If it has not after that, read
the check runs for your SHA and stop and report on a failure:

```bash
gh api repos/BeeBeRBaB/word-finder/commits/$(git rev-parse HEAD)/check-runs \
  --jq '.check_runs[] | {name,status,conclusion}'
```

## 4. Verify the deployed site

```bash
npm run test:live
```

For anything visual, or anything the live smoke suite does not cover, dispatch the
**deploy-verifier** subagent — it clears the service worker and its caches before
judging, which a plain browser reload does not.

## Report

Give the commit SHA, confirm `version.txt` serves it, and state the live suite
result with its actual output. If you skipped the visual check, say so.
