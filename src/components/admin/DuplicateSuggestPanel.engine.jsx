// ─── ENGINE of DuplicateSuggestPanel.jsx ───
// Moved out of DuplicateSuggestPanel.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useDuplicateSuggestEngine: products that may already be the one being typed
import { useEffect, useMemo, useState } from "react";
import { rankCandidates, TIER_EXACT_CODE } from "../../utils/productDupMatch.js";
import { resolveDuplicateChoice } from "./duplicateGate.js";
import { topCategory } from "../../utils/productCategory.js";
import { loadTotals } from "../stock/networkTotalsStore.js";

/*@lift core1*/

// ── THE TWO NUMBERS, NAMED ───────────────────────────────────────────────────
// 250ms is long enough that a typed article code is matched once rather than
// five times, and short enough that the panel is on screen before the operator's
// hand has left the keyboard.
export const DEBOUNCE_MS = 250;
// Under three characters every code in the catalogue is a candidate, so the
// panel would open on the first keystroke and say nothing.
export const MIN_CHARS = 3;/*@end core1*/
/*@lift core2*/

/**
 * Debounce a value. Returns the previous value until `ms` has passed with no
 * further change.
 *
 * NO LOADING STATE, DELIBERATELY. A spinner between keystrokes is flicker: the
 * work is a synchronous in-memory scan that takes under a millisecond, so there
 * is nothing to wait for and nothing honest to show. The panel simply holds the
 * last answer until the next one is ready.
 */
export function useDebounced(value, ms = DEBOUNCE_MS) {
  const [held, setHeld] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setHeld(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return held;
}

// The line under the name: what it is, and how many are on the shelves. Both are
// what the operator needs to recognise a product they have handled before — a
// category tells them which shelf, a unit count tells them whether this is the
// live record or an abandoned twin.
function rowReasons(product, totals, failed, knowable = true) {
  const cat = topCategory(product);
  const units = totals
    ? `${totals.total} unit${totals.total === 1 ? "" : "s"} on hand`
    // No locations to sum over — /locations has not answered, or could not be
    // read. Saying "counting…" here would wait for a read that is never issued.
    : !knowable ? "units unknown — no locations to count"
    // A FAILED READ IS NOT ZERO. Saying "0 units" about a product whose stock we
    // could not read invites exactly the wrong conclusion ("this one is dead, I
    // will make a new one") — the same rule networkTotalsStore enforces for the
    // Total Stock card, for the same reason.
    : failed ? "units unknown — could not read stock"
    : "counting units…";
  return [cat, units];
}/*@end core2*/

export {
  rowReasons,
};

export function useDuplicateSuggestEngine({
  typed, products, locationIds = [], onPick, onCreateNew, debounceMs = DEBOUNCE_MS,
}) {/*@lift useDuplicateSuggestEngine*/
  const held = useDebounced(typed, debounceMs);
  const query = typeof held === "string" ? held.trim() : "";
  const enough = query.length >= MIN_CHARS;

  const rows = useMemo(
    () => (enough ? rankCandidates(query, products) : []),
    [enough, query, products],
  );

  // ── "NONE OF THESE" DISMISSES THIS ANSWER, NOT THE FEATURE ────────────────
  // Keyed to the query it was tapped for, so the panel comes back the moment the
  // operator types something else. A dismissal that outlived the name it was
  // about would silently disarm the guard for the rest of the session — and the
  // operator would have no way of knowing it had.
  const [dismissedFor, setDismissedFor] = useState(null);
  const dismissed = dismissedFor !== null && dismissedFor === query;

  // The override on a resolved banner, keyed the same way and for the same
  // reason: it is an escape from THIS answer, not a setting.
  const [overrideFor, setOverrideFor] = useState(null);
  const overridden = overrideFor !== null && overrideFor === query;

  // ── UNIT TOTALS: only for what is on screen ──────────────────────────────
  // `tick` exists to re-render as reads land; the numbers themselves live in
  // networkTotalsStore's module-scope cache, so re-typing a query already asked
  // costs nothing at all.
  const [, setTick] = useState(0);
  // ── NO "IS IT STILL MOUNTED" FLAG ─────────────────────────────────────────
  // There was one, and it was a bug: a mount-scoped ref cleared in the effect's
  // cleanup. This app renders inside React 18 StrictMode, which runs a mount
  // effect as setup → cleanup → setup IN DEVELOPMENT, so the flag went false on
  // the first cleanup and nothing turned it back on — from then on every
  // arriving total was dropped and the rows sat on "counting units…" with the
  // numbers already cached one module away.
  //
  // DEV-ONLY, and worth saying plainly: StrictMode does not double-invoke in a
  // production build, so operators never saw this. It is still a real defect —
  // it made the feature look broken to anyone developing it, which is how a
  // working feature gets "fixed" into a broken one.
  //
  // The flag is GONE rather than repaired. It was guarding against a warning
  // React 18 deliberately removed: setting state on an unmounted component is a
  // no-op, not a leak. A guard against nothing that can silence a real feature
  // is worse than no guard. (CodeRabbit, PR #594.)
  const locKey = locationIds.join(",");
  useEffect(() => {
    if (!rows.length || !locationIds.length) return;
    loadTotals(rows.map((r) => r.product.id), locationIds, () => setTick((n) => n + 1));
    // locKey stands in for locationIds — a new array identity every render must
    // not re-issue reads that have not changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, locKey]);

  if (!enough || !rows.length || dismissed) return null;

  const exact = rows.filter((r) => r.tier === TIER_EXACT_CODE);
  const similar = rows.filter((r) => r.tier !== TIER_EXACT_CODE);
  const choice = resolveDuplicateChoice(rows);/*@end useDuplicateSuggestEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    held, query, enough, rows, dismissedFor, setDismissedFor, dismissed, overrideFor, setOverrideFor, overridden, setTick, locKey, exact, similar,
    choice,
  };
}
