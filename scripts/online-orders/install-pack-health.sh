#!/bin/bash
# Installs the pack health watchdog (S42-PACKFIX, 7 Dec 2026) as launchd com.marathon.packhealth, every 5 minutes.
# Runs from its OWN clone (~/marathon-packhealth), never the live checkout the pollers run from.
# Update later: cd ~/marathon-packhealth && git pull --ff-only   (the next run picks it up; nothing to restart)
# Remove:       launchctl bootout gui/$(id -u)/com.marathon.packhealth && rm ~/Library/LaunchAgents/com.marathon.packhealth.plist
set -euo pipefail
DIR="$HOME/marathon-packhealth"
[ -d "$DIR/.git" ] || git clone -q https://github.com/junidmoh-code/marathon-store-app.git "$DIR"
git -C "$DIR" pull -q --ff-only
# firebase-admin comes from the live checkout's functions install (read-only use; a symlink, never a copy).
[ -e "$DIR/functions/node_modules" ] || ln -s "$HOME/marathon-store-app/functions/node_modules" "$DIR/functions/node_modules"
mkdir -p "$DIR/logs"
NODE="$(command -v node)"
# The same service-account key fast-ship runs with (the clone has no .env).
CREDS="$HOME/.config/marathon/shopify-reconciler-sa.json"
[ -r "$CREDS" ] || { echo "missing $CREDS" >&2; exit 1; }
PLIST="$HOME/Library/LaunchAgents/com.marathon.packhealth.plist"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.marathon.packhealth</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$DIR/scripts/online-orders/pack-health.mjs</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>FASTSHIP_LOG</key><string>$HOME/marathon-store-app/logs/fast-ship.log</string>
    <key>GOOGLE_APPLICATION_CREDENTIALS</key><string>$CREDS</string>
  </dict>
  <key>StartInterval</key><integer>300</integer>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>$DIR/logs/pack-health.log</string>
  <key>StandardErrorPath</key><string>$DIR/logs/pack-health.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/com.marathon.packhealth" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "installed: com.marathon.packhealth (every 5 min) from $DIR"
