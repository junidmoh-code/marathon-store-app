#!/bin/bash
# Install / refresh com.marathon.tillreport on the Mac mini. Idempotent. The job runs at
# load: before 18:00 that does nothing; after 18:00 it sends today's report if none went
# out, else the once-per-till alert (deduped).
#   bash ~/marathon-store-app/scripts/cardrecon/install-till-report.sh
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
NODE=/opt/homebrew/bin/node; [ -x "$NODE" ] || NODE="$(command -v node)"
SA="$(/usr/libexec/PlistBuddy -c 'Print :EnvironmentVariables:GOOGLE_APPLICATION_CREDENTIALS' "$HOME/Library/LaunchAgents/com.marathon.cardreconpoll.plist")"
[ -f "$SA" ] || { echo "✗ service account not found"; exit 1; }
DEST="$HOME/Library/LaunchAgents/com.marathon.tillreport.plist"
sed -e "s#/opt/homebrew/bin/node#$NODE#" -e "s#/Users/marathonclub/marathon-store-app#$REPO#g" \
    -e "s#/Users/marathonclub/.config/marathon/shopify-reconciler-sa.json#$SA#" \
    "$REPO/scripts/cardrecon/com.marathon.tillreport.plist" > "$DEST"
plutil -lint "$DEST" >/dev/null
U="$(id -u)"
launchctl bootout "user/$U/com.marathon.tillreport" 2>/dev/null || true
for i in 1 2 3 4 5 6 7 8 9 10; do launchctl print "user/$U/com.marathon.tillreport" >/dev/null 2>&1 || break; sleep 1; done
launchctl bootstrap "user/$U" "$DEST"
launchctl print "user/$U/com.marathon.tillreport" | grep -E "state =|path =" | head -2
echo "✓ installed: 18:00 report, 18:45 and 21:00 alerts → $REPO/logs/till-report.log"
