#!/bin/bash
# scripts/split/again.sh <commit just before the move> <the move's commit> <branch with App.jsx edits made before the move> <patch file>
# A branch that still edits the old, whole App.jsx cannot be merged after the move. This merges it into the App.jsx from
# before the move, runs the move again on that (same scripts, same check), and writes the difference to the first move as
# a patch for `git apply -3`. No branch, commit or working file is touched. It stops if the merge or the check fails.
set -euo pipefail
BEFORE=$1; MOVED=$2; BRANCH=$3; OUT=$4
R=$(git rev-parse --show-toplevel); cd "$R"
D=$(mktemp -d "${TMPDIR:-/tmp}/again.XXXXXX"); trap '[ -L "$D/w/node_modules" ] && unlink "$D/w/node_modules"; rm -rf "$D"' EXIT
move() {   # <tree> -> the tree after the move, in $TREE
  [ -L "$D/w/node_modules" ] && unlink "$D/w/node_modules"; rm -rf "$D/w"; mkdir -p "$D/w"
  git archive "$1" src functions/test scripts ':(exclude)src/assets' | tar -xf - -C "$D/w"
  rm -rf "$D/w/scripts/split"; cp -R scripts/split "$D/w/scripts/split"; ln -s "$(cd node_modules && pwd -P)" "$D/w/node_modules"
  cp "$D/w/src/App.jsx" "$D/old.jsx"
  (cd "$D/w" && node scripts/split/split-app.mjs && node scripts/split/point-tests.mjs && node scripts/split/check-move.mjs "$D/old.jsx") > "$D/log" || { cat "$D/log"; exit 1; }
  grep -E "placed once|THE MOVE IS EXACT|RULE DID NOT FIT" "$D/log" || true
  export GIT_INDEX_FILE="$D/index"; git read-tree "$1"; git --work-tree="$D/w" add --ignore-removal src functions/test; TREE=$(git write-tree); unset GIT_INDEX_FILE
}
MERGED=$(git merge-tree --write-tree "$BEFORE" "$BRANCH") || { echo "again: $BRANCH does not merge cleanly into $BEFORE:"; echo "$MERGED"; exit 1; }
MERGED=$(head -1 <<<"$MERGED")
move "$BEFORE^{tree}"; A=$TREE
# The first move must come out the same as the one that was committed, or the patch would carry something else as well.
if ! git diff --quiet "$MOVED" "$A" -- src functions/test; then echo "again: note, $MOVED holds more than the move itself:"; git diff --stat "$MOVED" "$A" -- src functions/test; fi
move "$MERGED"; B=$TREE
git diff --binary "$A" "$B" > "$OUT"
echo "patch: $OUT"; git diff --stat "$A" "$B" | tail -15
