#!/bin/bash
# FIND BOX — install / update the Mac mini box finder from THIS checkout (run from merged main).
# Copies the finder and the shared brand table to ~/.marathon-boxfinder/app, installs its two packages,
# and (re)loads the launchd job com.marathon.boxfinder (KeepAlive). Writes nothing else.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$HOME/.marathon-boxfinder/app"
mkdir -p "$APP" "$HOME/.marathon-boxfinder/logs"
cp "$HERE/boxfinder.mjs" "$HERE/engines.mjs" "$HERE/generator.mjs" "$HERE/package.json" "$APP/"
cp "$HERE/../../functions/lib/box-brands.cjs" "$APP/box-brands.cjs"
cp "$HERE/../../functions/lib/box-kinds.mjs" "$APP/box-kinds.mjs"
(cd "$APP" && npm install --omit=dev --silent --no-audit --no-fund)
PLIST="$HOME/Library/LaunchAgents/com.marathon.boxfinder.plist"
NODE="$(command -v node)"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.marathon.boxfinder</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$APP/boxfinder.mjs</string></array>
  <key>WorkingDirectory</key><string>$APP</string>
  <key>EnvironmentVariables</key><dict>
    <key>HOME</key><string>$HOME</string>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>GOOGLE_APPLICATION_CREDENTIALS</key><string>$HOME/.config/marathon/shopify-reconciler-sa.json</string>
    <key>CLAUDE_BIN</key><string>/opt/homebrew/bin/claude</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Background</string>
  <key>Nice</key><integer>10</integer>
  <key>StandardOutPath</key><string>$HOME/.marathon-boxfinder/logs/boxfinder.log</string>
  <key>StandardErrorPath</key><string>$HOME/.marathon-boxfinder/logs/boxfinder.err.log</string>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/com.marathon.boxfinder" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "box finder installed and loaded"
