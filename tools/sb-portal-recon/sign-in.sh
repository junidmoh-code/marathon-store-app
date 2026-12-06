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
# Run it at the Mac mini's screen (or Screen Sharing), not over ssh: the
# window has to appear on the desktop.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
if [ -n "${SSH_CONNECTION:-}" ]; then
  echo "This opens a Chrome window, so run it at the Mac mini's screen (or Screen Sharing), not over ssh." >&2
  exit 2
fi
NODE="$(command -v node || echo /opt/homebrew/bin/node)"
mkdir -p "$REPO/logs"
echo "A Chrome window is opening at SimplyBLU. Sign in there (email, password, and the PIN if it asks)."
echo "You have 15 minutes. When the report opens, the missed days are pulled and the window closes by itself."
"$NODE" "$HERE/run.mjs" --login 2>&1 | tee -a "$REPO/logs/sb-portal-recon.log"
