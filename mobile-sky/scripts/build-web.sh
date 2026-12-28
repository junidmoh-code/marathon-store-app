#!/bin/bash
# Makes the app's own files for both phone shells: mobile-sky/web (iPhone) and mobile-sky/build/assets/web (Android, a link).
#   sh mobile-sky/scripts/build-web.sh          the real app
#   sh mobile-sky/scripts/build-web.sh kit      the same app on made-up data, for tests and store pictures
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; cd "$HERE/.."
if [ "${1:-}" = kit ]; then QA_OUT="$HERE/web" npx vite build --config scripts/diag/signal-studio/vite.config.mjs
else
  # The stores' checkers' name and PIN are in a private file on Junid's Mac; the build gets only a salted hash (checkers/door.mjs).
  code=0; DOOR="$(node mobile-sky/checkers/door.mjs)" || code=$?
  if [ $code -ne 0 ] && [ $code -ne 3 ]; then exit $code; fi
  SKY_CHECKERS="$DOOR" npx vite build --outDir "$HERE/web" --emptyOutDir
  if [ -n "$DOOR" ]; then npx vite build --config mobile-sky/checkers/vite.config.mjs   # the made-up shop: web/checkers
  else
    printf '\n%s\n' "############################################################" \
      "  NO LOGIN FOR THE STORES' CHECKERS IN THIS BUILD." "  ~/.marathon-sky-app/checkers.json is not on this Mac." "  Do NOT send this build to Apple or Google." \
      "############################################################" >&2
  fi
fi
rm -rf "$HERE/web/dev" "$HERE/web/service-worker.js" "$HERE/web/firebase-messaging-sw.js"   # no page in a phone shell can use these two workers
mkdir -p "$HERE/build/assets"; ln -sfn "$HERE/web" "$HERE/build/assets/web"
du -sh "$HERE/web"
