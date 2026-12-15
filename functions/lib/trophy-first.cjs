// ─── TROPHY FIRST (functions copy) ───────────────────────────────────────────
// Same body as the store app's src/components/stock/trophyFirst.js. The text
// between the BEGIN/END markers is pinned identical by
// src/components/stock/trophyFirst.parity.test.js. PURE.
"use strict";

// ── BEGIN SHARED BODY ────────────────────────────────────────────────────────
// TROPHY FIRST, THEN PINE, ONE PIECE AT A TIME (Junid, 15 Dec 2026 11:52).
// One size of a new product at Central where Trophy is the chosen shop:
// Trophy 1, Pine 1, Trophy 2, Pine 2 … each only up to its own want (its
// policy less what it holds). Nobody gets a second piece of a size while the
// other still has none and needs one; a lone piece goes to Trophy. Never more
// than `avail`. Hub 2 and Central get what is left — not decided here.
//   1 → T1 P0 · 2 → T1 P1 · 3 → T2 P1 · 4+ → T2 P2 (policy 2 each)
const TROPHY_FIRST_SHOP = "trophy";
const TROPHY_FIRST_SIDE = "marathon-pine";
function trophyFirstSize(avail, wantTrophy, wantPine) {
  const whole = (x) => Math.max(Math.floor(Number(x) || 0), 0);
  let left = whole(avail);
  const wt = whole(wantTrophy), wp = whole(wantPine);
  let trophy = 0, pine = 0;
  while (left > 0 && (trophy < wt || pine < wp)) {
    if (trophy < wt) { trophy += 1; left -= 1; }
    if (left > 0 && pine < wp) { pine += 1; left -= 1; }
  }
  return { trophy, pine };
}
// ── END SHARED BODY ──────────────────────────────────────────────────────────

module.exports = { trophyFirstSize, TROPHY_FIRST_SHOP, TROPHY_FIRST_SIDE };
