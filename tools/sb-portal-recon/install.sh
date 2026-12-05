#!/bin/bash
# Install / refresh com.marathon.sbportalrecon on the Mac mini. Idempotent.
#   bash ~/marathon-store-app/tools/sb-portal-recon/install.sh
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
TOOL="$REPO/tools/sb-portal-recon"
NODE="$(command -v node || true)"; [ -x /opt/homebrew/bin/node ] && NODE=/opt/homebrew/bin/node
[ -x "$NODE" ] || { echo "✗ node not found"; exit 1; }
POLLER="$HOME/Library/LaunchAgents/com.marathon.cardreconpoll.plist"
# The SAME service-account key the mailbox poller uses (it mints the poller's identity).
SA="$(/usr/libexec/PlistBuddy -c 'Print :EnvironmentVariables:GOOGLE_APPLICATION_CREDENTIALS' "$POLLER" 2>/dev/null || true)"
[ -n "$SA" ] && [ -f "$SA" ] || { echo "✗ the card recon poller's GOOGLE_APPLICATION_CREDENTIALS was not found in $POLLER"; exit 1; }
[ -d "/Applications/Google Chrome.app" ] || echo "⚠ Google Chrome is not installed — run: (cd $TOOL && npx playwright install chromium)"
(cd "$TOOL" && npm ci --omit=dev --no-audit --no-fund --silent)
(cd "$REPO/functions" && [ -d node_modules/firebase-admin ] || npm ci --omit=dev --no-audit --no-fund --silent)
mkdir -p "$REPO/logs" "$HOME/.marathon/sb-portal"; chmod 700 "$HOME/.marathon/sb-portal"
# The pull runs in the Background session (survives a WindowServer crash, as
# every Marathon agent since 29 Nov 2026); its desktop twin runs in the Aqua
# session, the only one that can open the login Keychain (5 Dec 2026).
U="$(id -u)"
install_one() { # <plist name> <launchd domain>
  local LABEL="${1%.plist}" DOMAIN="$2" DEST="$HOME/Library/LaunchAgents/$1"
  sed -e "s#/opt/homebrew/bin/node#$NODE#" \
      -e "s#/Users/marathonclub/marathon-store-app#$REPO#g" \
      -e "s#/Users/marathonclub/.config/marathon/shopify-reconciler-sa.json#$SA#" \
      "$TOOL/$1" > "$DEST"
  plutil -lint "$DEST" >/dev/null
  launchctl bootout "gui/$U/$LABEL" 2>/dev/null || true
  launchctl bootout "user/$U/$LABEL" 2>/dev/null || true
  for i in 1 2 3 4 5 6 7 8 9 10; do launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1 || break; sleep 1; done
  launchctl bootstrap "$DOMAIN" "$DEST"
  launchctl print "$DOMAIN/$LABEL" | grep -E "state =|path =" | head -2
}
install_one com.marathon.sbportalrecon.plist "user/$U"
# The password lives in the Keychain only (5 Dec 2026): an older password file holds
# the refused password and is removed.
rm -f "$HOME/.marathon/sb-portal/credentials"
launchctl print "gui/$U" >/dev/null 2>&1 || { echo "✗ nobody is logged in to the Mac mini's desktop: the main pull is installed, the desktop twin is not — log in on the screen and run this again"; exit 1; }
install_one com.marathon.sbportalrecon.desktop.plist "gui/$U"
echo "✓ installed: 07:00, 18:00 and 18:20 SAST (+ desktop twin for the Keychain) → $REPO/logs/sb-portal-recon.log"
