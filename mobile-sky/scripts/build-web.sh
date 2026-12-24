#!/bin/bash
# Makes the app's own files for both phone shells: mobile-sky/web (iPhone) and mobile-sky/build/assets/web (Android, a link).
#   sh mobile-sky/scripts/build-web.sh          the real app
#   sh mobile-sky/scripts/build-web.sh kit      the same app on made-up data, for tests and store pictures
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; cd "$HERE/.."
if [ "${1:-}" = kit ]; then QA_OUT="$HERE/web" npx vite build --config scripts/diag/signal-studio/vite.config.mjs
else npx vite build --outDir "$HERE/web" --emptyOutDir; fi
rm -rf "$HERE/web/dev" "$HERE/web/service-worker.js" "$HERE/web/firebase-messaging-sw.js"   # no page in a phone shell can use these two workers
mkdir -p "$HERE/build/assets"; ln -sfn "$HERE/web" "$HERE/build/assets/web"
du -sh "$HERE/web"
