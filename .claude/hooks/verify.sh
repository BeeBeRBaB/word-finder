#!/usr/bin/env bash
# PostToolUse hook. Runs after any edit to a shipped source file and fails with
# exit 2, which feeds stderr back to Claude as a blocking error it has to fix —
# rather than exit 1, which only shows the user a red line Claude never sees.
#
# It runs only the unit tests that import the edited file, plus tsc, so it can afford to run on
# every edit rather than being something you remember to run at the end.
#
# The one thing this script must never do is exit 0 without having run its checks.
# A skip and a pass are indistinguishable to the caller, so anything that stops it
# from deciding — unreadable input, a path it cannot place — is a hard failure.
set -uo pipefail

root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
payload=$(cat)

fail() { printf '%s\n' "$1" >&2; exit 2; }

# node, not jq: this is a Node project, so node is already required, while jq was an
# undeclared dependency whose absence made `file` empty and sent every edit down the
# "not a shipped file" path — reporting success having checked nothing. realpath
# normalises a relative file_path, a trailing slash on CLAUDE_PROJECT_DIR, an embedded
# "./" and macOS's /tmp -> /private/tmp symlink onto one repo-relative string; before
# it, three of five spellings skipped silently with a real violation planted.
#
# Empty output means the payload named no file, which is not our business. A non-zero
# exit means we could not tell, and that is a hard failure rather than a skip.
rel=$(printf '%s' "$payload" | node -e '
  const path = require("path"), fs = require("fs");
  let s = "";
  process.stdin.on("data", d => s += d).on("end", () => {
    let file;
    try { file = JSON.parse(s)?.tool_input?.file_path; } catch { process.exit(1); }
    if (!file) return;
    const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
    const root = real(process.argv[1]);
    process.stdout.write(path.relative(root, real(path.resolve(root, file))));
  });
' "$root") || fail "verify.sh: could not read a file path from the hook payload. Refusing to report success without running the checks."
[ -n "$rel" ] || exit 0

# Only the files that ship. Editing a test, a spec, or a doc skips all of this.
case "$rel" in
  src/*.ts | src/styles.css | index.html | vite.config.ts | tools/vite/*.ts) ;;
  *) exit 0 ;;
esac

cd "$root" || fail "verify.sh: could not enter $root"

# The unit tests that import the edited file, directly or not (vitest related). A stylesheet or
# the page has no importers, so those run the token and markup tests by name.
case "$rel" in
  *.ts) targets=("$rel") ;;
  *) targets=(tests/unit/tokens.test.ts tests/unit/scorecard.test.ts tests/unit/appearance.test.ts) ;;
esac
# Types: the app and the service worker, each its own program; the build config is in the Node one.
cfgs=(tsconfig.json tsconfig.sw.json)
case "$rel" in vite.config.ts | tools/vite/*.ts) cfgs+=(tsconfig.node.json) ;; esac

# The unit tests and each tsc program run at once; each check's output goes to its own file.
tmp=$(mktemp -d) || fail "verify.sh: could not make a temp dir. Refusing to report success without running the checks."
trap 'rm -rf "$tmp"' EXIT
./node_modules/.bin/vitest related --run --passWithNoTests "${targets[@]}" >"$tmp/unit" 2>&1 &
pids=($!) names=(unit)
for cfg in "${cfgs[@]}"; do
  ./node_modules/.bin/tsc --noEmit -p "$cfg" >"$tmp/$cfg" 2>&1 &
  pids+=($!) names+=("$cfg")
done
report=""
for i in "${!pids[@]}"; do
  wait "${pids[$i]}" && continue
  case "${names[$i]}" in
    unit) report+="unit tests failed (npm run test:unit):"$'\n\n'"$(cat "$tmp/unit")"$'\n\n' ;;
    *) report+="typecheck failed (${names[$i]}, npm run typecheck):"$'\n\n'"$(cat "$tmp/${names[$i]}")"$'\n\n' ;;
  esac
done
[ -z "$report" ] || fail "$report"

exit 0
