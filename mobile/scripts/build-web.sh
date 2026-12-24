#!/bin/bash
# Makes the app's own files for both phone shells: mobile/web (iPhone) and mobile/build/assets/web (Android, a link).
#   sh mobile/scripts/build-web.sh          the real app
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; cd "$HERE/.."
npx vite build --outDir "$HERE/web" --emptyOutDir
rm -rf "$HERE/web/dev" "$HERE/web/service-worker.js" "$HERE/web/firebase-messaging-sw.js"   # no page in a phone shell can use these two workers
mkdir -p "$HERE/build/assets"; ln -sfn "$HERE/web" "$HERE/build/assets/web"
du -sh "$HERE/web"
