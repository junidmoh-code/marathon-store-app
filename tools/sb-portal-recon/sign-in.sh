#!/bin/bash
# ─── SIGN IN TO SIMPLYBLU BY HAND, THEN PULL (Junid, 6 Dec 2026) ─────────────
# Junid types no password into any script. This opens a Chrome window (the
# pull's own Chrome profile) at the SimplyBLU portal; sign in there, on
# SimplyBLU's own page. As soon as the portal's report opens, the pull reads
# the missed days in that same signed-in window and records them, then the
# window closes. Nothing here reads, copies or stores the password, and the
# profile has Chrome's "Save password" switched off.
#
#   bash ~/marathon-store-app/tools/sb-portal-recon/sign-in.sh
#
# Run it at the Mac mini's screen (or Screen Sharing): the window has to
# appear on the desktop.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
if [ -n "${SSH_CONNECTION:-}" ]; then
  echo "Note: this looks like an ssh session. The Chrome window opens on the Mac mini's own screen, so run this there (or by Screen Sharing)."
fi
NODE="$(command -v node || echo /opt/homebrew/bin/node)"
mkdir -p "$REPO/logs"
# Reset the trap first, so the TERM sent to our own group does not run it again.
trap 'trap - INT TERM; kill 0' INT TERM
# The same service account the launchd pull uses (install.sh puts it in the plists).
if [ -z "${GOOGLE_APPLICATION_CREDENTIALS:-}" ]; then
  SA="$(/usr/libexec/PlistBuddy -c 'Print :EnvironmentVariables:GOOGLE_APPLICATION_CREDENTIALS' "$HOME/Library/LaunchAgents/com.marathon.sbportalrecon.plist" 2>/dev/null || true)"
  if [ -n "$SA" ] && [ -f "$SA" ]; then export GOOGLE_APPLICATION_CREDENTIALS="$SA"
  else echo "✗ the pull's service account was not found (run install.sh first) — the days could not be recorded" >&2; exit 1; fi
fi
echo "A Chrome window is opening at SimplyBLU. Sign in there (email, password, and the PIN if it asks)."
echo "You have 15 minutes. When the report opens, the last ten days are pulled and the window closes by itself."
"$NODE" "$HERE/run.mjs" --login 2>&1 | tee -a "$REPO/logs/sb-portal-recon.log"
code=${PIPESTATUS[0]}
case $code in
  0)  echo "Done: signed in and the missed days were pulled." ;;
  20) echo "Not done: nobody signed in within 15 minutes. Run this again when ready." ;;
  21) echo "Not done: the portal asked for a one-time PIN that was not completed. Run this again." ;;
  *)  echo "Not done (code $code): see the last lines above, or logs/sb-portal-recon.log." ;;
esac
exit $code
