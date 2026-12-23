// ─── ENGINE of MergeProducts.jsx ───
// Moved out of MergeProducts.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useOutcomePlanEngine: what a merge does at each location
// useMergeProductsEngine: merging two products: the target, the plan and the one merge call
import { useEffect, useMemo, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { isMergedAway } from "../../utils/mergedProducts";
import { RED, AMBER } from "./ui";
import { labelFor } from "./locations";
import { labelTokenSet, mergeTokenCandidates, exactCandidateRow, padCandidateRows } from "./hubCleanupCore";
import { fetchProductFollowingMerge, lookupStyleClaim, resolveAnyCodes, matchLabelAlias } from "./hubCleanupStore";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { mergeTargetPool, mergeTargetMatches } from "./mergeSearch";
import { useLabelIdentity } from "../../utils/labelIdentityStore";
import { planMerge } from "./mergeDisposition";
import { loadCountedFor } from "./mergeDispositionStore";

/*@lift core1*/

const mergeProductsFn = httpsCallable(functions, "mergeProducts");

// How many result rows are on screen before "show more". Not a cap: the list
// below states how many further matches there are, and the button reaches them.
const PAGE = 40;

// The plan has three states, not two: null = still working it out, PLAN_ERROR =
// it could not be worked out, an array = the answer. Collapsing the middle one
// onto an empty array made the screen state the opposite of the truth.
const PLAN_ERROR = "error";/*@end core1*/
/*@lift core2*/

// ─── FINDING THE TARGET BY PHOTOGRAPHING THE LABEL (owner spec 2026-08-22) ───
// THE DEFECT THIS REPLACES: the only camera on this screen was CameraScanner —
// a LIVE barcode stream. A tongue label carries no barcode, so it never
// resolved, and the operator typed a name instead: the exact act that makes
// the duplicates this screen exists to clean up.
//
// The fix is a PORT, not a second implementation. The primary action is the
// shared TongueLabelReader (three-frame burst, ≤1024px downscale, image-hash
// OCR cache) used unchanged by register/count/assistant, and the candidate
// gather is the count flow's own pooling — labelTokenSet + mergeTokenCandidates
// over every code-shaped token the label printed, in ONE merged list. No token
// is auto-picked and no row resolves itself: a merge is destructive, so the
// operator always taps the photo they recognise. The live scanner survives as
// a clearly-secondary action for shop barcode stickers on boxes.
const viaLabel = (codes) => (codes || [])
  .map((c) => formatStyleCodeForDisplay(c) || c)
  .filter(Boolean)
  .join(" · ");/*@end core2*/

export {
  mergeProductsFn, PAGE, PLAN_ERROR, viaLabel,
};

export function useOutcomePlanEngine({ plan, planFailed, loser, survivor, allStock, registry }) {/*@lift useOutcomePlanEngine*/
  if (!allStock) return null;
  if (plan === null) {
    return (
      <div style={{ marginTop: 14, fontSize: 13, color: AMBER }}>
        Checking what has already been counted at each location…
      </div>
    );
  }
  if (plan === PLAN_ERROR) {
    return (
      <div style={{ marginTop: 14, fontSize: 13, color: RED, lineHeight: 1.55 }}>
        The outcome could not be worked out — the count records
        {planFailed.length ? ` at ${planFailed.map((l) => labelFor(l, registry)).join(", ")}` : ""} could not be read.
        Nothing has been changed and this merge cannot go ahead until they can be. Close this and try again.
      </div>
    );
  }
  const survivorAt = (loc) => {
    const node = (allStock[loc] || {})[survivor.id];
    let n = 0;
    for (const [k, cell] of Object.entries(node || {})) {
      if (k === "_meta" || !cell || typeof cell !== "object") continue;
      if (typeof cell.qty === "number") n += cell.qty;
    }
    return n;
  };/*@end useOutcomePlanEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    survivorAt,
  };
}

export function useMergeProductsEngine({
  initialLoser, initialSurvivor = null, products = [], allStock, registry,
  onEnsureStock, onScanLookup, onClose, onMerged,
}) {/*@lift useMergeProductsEngine*/
  const [loser, setLoser] = useState(initialLoser);
  const [survivor, setSurvivor] = useState(initialSurvivor);
  const [query, setQuery] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  // The label read's pooled candidates: { rows: [{ product, codes, via }],
  // tokens, unloadedIds, sweepFailed }. Never auto-applied.
  const [suggest, setSuggest] = useState(null);
  // "It's not one of these — show me everything": the whole offerable
  // catalogue, paged, beneath the same heading. The honest exit when the
  // photos on screen are not the shoe in hand.
  const [showAll, setShowAll] = useState(false);
  const [allLimit, setAllLimit] = useState(40);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);

  // The confirm screen is unusable without the full stock picture, and not
  // every entry point pre-loads it (the duplicate banner doesn't) — so this
  // component asks for it itself rather than trusting its callers.
  useEffect(() => {
    if (!allStock && onEnsureStock) onEnsureStock().catch(() => {});
  }, [allStock, onEnsureStock]);

  // ── THE SEARCH POOL AND THE MATCHES — uncapped, code- and alias-aware ─────
  // Both come from mergeSearch.js, which is where every remaining filter is
  // written down and where the removed ones are listed. The window is a SCREEN
  // concern: everything matched is here, the list shows `limit` of them and
  // says how many more there are.
  const identity = useLabelIdentity();
  const pool = useMemo(() => mergeTargetPool(products, loser), [products, loser]);
  const candidates = useMemo(
    () => mergeTargetMatches(pool, query, identity.map),
    [pool, query, identity.map],
  );
  const [limit, setLimit] = useState(PAGE);
  // A new query starts at the top of its own list — carrying a "show more"
  // depth across searches shows a hundred rows of something nobody asked for.
  // Functional form so React BAILS OUT when the window is already at PAGE.
  // A plain setLimit(PAGE) is a state write on every mount, which costs an
  // extra render pass of the whole screen — including a remount-shaped
  // re-render of the label reader beneath it.
  useEffect(() => { setLimit((n) => (n === PAGE ? n : PAGE)); }, [query, loser]);

  // A product this screen may offer as the survivor: real, loadable, not
  // merged away, and not the record being merged away itself.
  const offerable = (p) => !!(p && p.id && !isMergedAway(p) && p.id !== loser?.id);

  // ── THE LABEL READ → ONE POOLED CANDIDATE LIST ─────────────────────────────
  // Every code-shaped token the label printed is resolved, and everything any
  // of them owns lands in the SAME list with the number that found it. This is
  // the count flow's gather (hubCleanupCore.mergeTokenCandidates), called with
  // this screen's catalogue.
  // The rows CandidateCards renders — the shared admin picker row: PHOTO
  // first, name, the code, and a reason naming WHICH token found it. Exact
  // owners lead; beneath them the ranked suggestions, padded with the closest
  // catalogue rows so THE PANEL IS NEVER EMPTY (owner spec 2026-08-23) — the
  // ONE helper in hubCleanupCore the assistant finder shares.
  const exactRow = exactCandidateRow;
  const padWithSuggestions = (exactRows, args) => padCandidateRows({
    exactRows, products: (products || []).filter(offerable), excludeIds: [loser?.id], ...args,
  });

  const handleLabelCode = async (display, meta = null) => {
    setError("");
    setSuggest(null);
    setShowAll(false);
    setAllLimit(40);
    setReading(true);
    try {
      const tokens = labelTokenSet(display, meta && meta.allCodes);
      if (!tokens.length) { setError("That read carried no number — search by name instead."); return; }
      // Single-key /style_code_index reads, one per token, in parallel.
      const claimResults = await Promise.all(tokens.map((t) => lookupStyleClaim(t).catch(() => null)));
      const claims = {};
      tokens.forEach((t, i) => { claims[t] = claimResults[i]; });
      // The server sweep is the ONLY way an alias-only owner is visible, and it
      // reads /label_aliases whole-node — so it runs on MULTI-token labels
      // only, exactly as the count flow gates it.
      let sweep = null;
      if (tokens.length > 1) {
        try { sweep = await resolveAnyCodes(tokens); } catch { sweep = null; }
      }
      const serverOwners = sweep ? sweep.owners : [];
      const localIds = new Set((products || []).map((p) => p && p.id));
      const wanted = [...new Set(serverOwners.map((o) => o && o.productId))]
        .filter((id) => id && !localIds.has(id));
      const fetched = await Promise.all(wanted.map((id) => fetchProductFollowingMerge(id).catch(() => null)));
      const resolved = {};
      wanted.forEach((id, i) => { if (fetched[i]) resolved[id] = fetched[i]; });
      const merged = mergeTokenCandidates({ tokens, products, claims, serverOwners, resolved });
      const exact = merged.candidates
        .filter((c) => offerable(c.product))
        .map((c) => exactRow(c.product, `found by ${viaLabel(c.codes)}`, c.codes[0] || null));
      const rows = padWithSuggestions(exact, {
        kind: "code", normalised: tokens[0], allCodes: tokens,
        modelName: (meta && meta.modelName) || null, tokens: (meta && meta.tokens) || null,
      });
      setSuggest({ rows, exactCount: exact.length, tokens, unloadedIds: merged.unloadedIds,
                   sweepFailed: tokens.length > 1 && !sweep });
    } catch (err) {
      setError(String(err?.message || err));
    } finally { setReading(false); }
  };

  // A read that yielded no code at all still carries the label's WORDING —
  // the alias store answers it, and its candidates pool into the same list.
  const handleLabelTokens = async (tokens, meta = null) => {
    setError("");
    setSuggest(null);
    setShowAll(false);
    setAllLimit(40);
    setReading(true);
    try {
      const match = await matchLabelAlias(tokens).catch(() => null);
      const cands = (match && Array.isArray(match.candidates)) ? match.candidates : [];
      const exact = [];
      for (const c of cands) {
        const id = c && c.productId;
        if (!id) continue;
        let p = (products || []).find((x) => x && x.id === id) || null;
        if (!p) p = await fetchProductFollowingMerge(id).catch(() => null);
        if (offerable(p) && !exact.some((r) => r.product.id === p.id)) {
          exact.push(exactRow(p, "found by this label's wording"));
        }
      }
      const rows = padWithSuggestions(exact, {
        kind: "tokens", tokens, modelName: (meta && meta.modelName) || null, aliasCandidates: cands,
      });
      setSuggest({ rows, exactCount: exact.length, tokens: [], unloadedIds: [], sweepFailed: false });
    } catch (err) {
      setError(String(err?.message || err));
    } finally { setReading(false); }
  };

  const handleScan = async (code) => {
    setCameraOpen(false);
    setError("");
    try {
      const row = onScanLookup ? await onScanLookup(code) : null;
      let hit = row && row.productId ? products.find((p) => p && p.id === row.productId && !isMergedAway(p)) : null;
      if (!hit && row && row.productId) {
        // The row may point at a product already merged away — follow the
        // pointer to its survivor rather than reporting a dead scan.
        hit = await fetchProductFollowingMerge(row.productId).catch(() => null);
      }
      if (hit && hit.id !== loser?.id) setSurvivor(hit);
      else setError(hit ? "That scan is the same product you're merging away." : `Nothing owns “${code}” — search by name instead.`);
    } catch (err) {
      setError(String(err?.message || err));
    }
  };

  // ── THE PLAN — worked out, not asked ──────────────────────────────────────
  // The moment both parties are known, the count records for those two ids are
  // read (ranged, per location — mergeDispositionStore) and the same pure
  // planner the server runs decides each cell. `plan` is null while it loads;
  // the confirm button waits for it, because a merge must never commit against
  // an outcome nobody was shown.
  const [plan, setPlan] = useState(null);
  const [planFailed, setPlanFailed] = useState([]);
  useEffect(() => {
    if (!loser || !survivor || !allStock) { setPlan(null); return; }
    let alive = true;
    const loserCells = {};
    for (const [loc, prods] of Object.entries(allStock || {})) {
      const node = prods && prods[loser.id];
      if (!node) continue;
      const cells = {};
      for (const [k, cell] of Object.entries(node)) {
        if (k === "_meta" || !cell || typeof cell !== "object") continue;
        cells[k] = cell;
      }
      if (Object.keys(cells).length) loserCells[loc] = cells;
    }
    setPlan(null);
    setPlanFailed([]);
    loadCountedFor({ locations: Object.keys(loserCells), loserId: loser.id, survivorId: survivor.id })
      .then(({ countedByLoc, failed }) => {
        if (!alive) return;
        setPlanFailed(failed);
        // MIRROR THE SERVER. An unreadable count node REFUSES there
        // (product-merge.cjs readOrRefuse) — it is never treated as "nothing
        // counted". So the screen must not promise "that stock will move
        // across" for a location the server will either refuse on, or read
        // fine and REMOVE at. A failed read is the error state, full stop.
        if (failed.length) { setPlan(PLAN_ERROR); return; }
        setPlan(planMerge({ loserId: loser.id, survivorId: survivor.id, loserCells, countedByLoc }));
      })
      .catch(() => {
        // NOT setPlan([]) — an empty plan means "the loser holds nothing
        // anywhere", and printing that about a product holding 22 units while
        // enabling the MERGE button is the worst thing this screen could do.
        // A third state says the truth: we could not work it out.
        if (alive) { setPlanFailed(Object.keys(loserCells)); setPlan(PLAN_ERROR); }
      });
    return () => { alive = false; };
  }, [loser, survivor, allStock]);

  const swap = () => { const l = loser; setLoser(survivor); setSurvivor(l); };

  const commit = async () => {
    // The guard lives in the FUNCTION, not only on the button. A disabled
    // attribute is a UI affordance; this is the rule. A merge must never fire
    // against an outcome nobody was shown.
    if (plan === null || plan === PLAN_ERROR) {
      setError("The outcome hasn't been worked out yet — nothing was changed.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await mergeProductsFn({ loserId: loser.id, survivorId: survivor.id });
      setDone(res.data);
    } catch (err) {
      setError(err?.message || String(err));
    } finally { setBusy(false); }
  };/*@end useMergeProductsEngine*/
  return {
    loser, setLoser, survivor, setSurvivor, query, setQuery, cameraOpen, setCameraOpen, suggest, setSuggest, showAll, setShowAll, allLimit, setAllLimit,
    reading, setReading, busy, setBusy, error, setError, done, setDone, identity, pool, candidates, limit, setLimit, offerable, exactRow,
    padWithSuggestions, handleLabelCode, handleLabelTokens, handleScan, plan, setPlan, planFailed, setPlanFailed, swap, commit,
  };
}
