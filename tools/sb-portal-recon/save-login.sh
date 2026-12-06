#!/bin/bash
# One-time (and whenever the SimplyBLU password changes): save the SimplyBLU
# sign-in on the Mac mini so the scheduled pulls can sign in by themselves. The
# portal ends every session within about 20 minutes to an hour, so each pull signs in again
# with email + password (the portal's login has no PIN step; linking a store does).
#
# Run it in Terminal ON the Mac mini (at its screen or by Screen Sharing):
#   bash ~/marathon-store-app/tools/sb-portal-recon/save-login.sh
#
# The password is typed by Junid into the Keychain's own hidden prompt: it is
# never echoed, never in a command line or shell variable, never logged and
# NEVER written to a file (5 Dec 2026, S26-SIMPLYBLU: the old chmod-600 file
# fallback is gone). Over ssh the Keychain is locked, so this stops and says so.
# Background jobs cannot open the Keychain either; the pull hands itself to its
# desktop twin (com.marathon.sbportalrecon.desktop), which can.
set -euo pipefail
DIR="$HOME/.marathon/sb-portal"; mkdir -p "$DIR"; chmod 700 "$DIR"
read -r -p "SimplyBLU email: " EMAIL
[ -n "$EMAIL" ] || { echo "✗ the email is needed"; exit 1; }
echo "The Keychain now asks for the SimplyBLU password twice (nothing shows while you type):"
if security add-generic-password -U -s marathon-simplyblu -a "$EMAIL" -T /usr/bin/security -w; then
  # An older password file (from before 5 Dec 2026) would be read first: remove it.
  rm -f "$DIR/credentials"
  echo "✓ saved in the login Keychain"
else
  echo "✗ not saved: the Keychain is locked here (over ssh it always is)."
  echo "  Run this in Terminal on the Mac mini's own screen (or Screen Sharing), or unlock it first with:"
  echo "    security unlock-keychain ~/Library/Keychains/login.keychain-db"
  exit 1
fi
# A sign-in that failed before no longer blocks the next pull.
/opt/homebrew/bin/node -e 'const f=process.argv[1];const fs=require("fs");let s={};try{s=JSON.parse(fs.readFileSync(f,"utf8"))}catch{};s.loginAt=Date.now();fs.writeFileSync(f,JSON.stringify(s,null,2),{mode:0o600})' "$DIR/state.json"
echo "Done. The next pull (07:00, 18:00 or 18:20) signs in with it by itself."
