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
# PROVE IT NOW, AND FILL THE GAP (Junid, 15 Dec 2026). One sign-in with the saved
# password; a refusal is said here, not found out at 18:00. Every day since the
# last pull that worked is read (at most 31).
HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../.." && pwd)"; mkdir -p "$REPO/logs"
if [ -z "${GOOGLE_APPLICATION_CREDENTIALS:-}" ]; then
  GOOGLE_APPLICATION_CREDENTIALS="$(/usr/libexec/PlistBuddy -c 'Print :EnvironmentVariables:GOOGLE_APPLICATION_CREDENTIALS' "$HOME/Library/LaunchAgents/com.marathon.sbportalrecon.plist" 2>/dev/null || true)"
  export GOOGLE_APPLICATION_CREDENTIALS
fi
DAYS="$(/opt/homebrew/bin/node -e 'const fs=require("fs");let s={};try{s=JSON.parse(fs.readFileSync(process.argv[1],"utf8"))}catch{};const D=864e5,y=(t)=>new Date(t+72e5).toISOString().slice(0,10);const now=Date.now();const from=Math.max(Number(s.lastOkAt)||now-10*D,now-30*D);const out=[];for(let t=now;;t-=D){out.unshift(y(t));if(y(t)<=y(from))break}console.log(out.join(","))' "$DIR/state.json")"
echo "Signing in to check it, and pulling $DAYS ..."
set +e
/opt/homebrew/bin/node "$HERE/run.mjs" --days "$DAYS" 2>&1 | tee -a "$REPO/logs/sb-portal-recon.log"
code=${PIPESTATUS[0]}
set -e
case $code in
  0)  echo "✓ WORKING: signed in, and the missed days were pulled. Later pulls sign in by themselves." ;;
  20) echo "✗ SimplyBLU REFUSED that email or password. Reset it on simplyblu.co.za (Forgot Password), then run this again." ;;
  21) echo "✗ SimplyBLU asked for a one-time PIN, which the Mac mini cannot type." ;;
  *)  echo "✗ Saved, but the pull did not finish (code $code): see the last lines above." ;;
esac
exit "$code"
