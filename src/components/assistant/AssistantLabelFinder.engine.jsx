// ─── ENGINE of AssistantLabelFinder.jsx ───
// Moved out of AssistantLabelFinder.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useLabelFinderEngine: finding a product by its tongue label
import { useMemo, useState } from "react";
import { labelTokenSet, mergeTokenCandidates, exactCandidateRow, padCandidateRows } from "../stock/hubCleanupCore";
import { lookupStyleClaim, matchLabelAlias, fetchProductFollowingMerge, resolveAnyCodes, lookupCodeAlias } from "../stock/hubCleanupStore";
import { normaliseStyleCode, formatStyleCodeForDisplay } from "../../utils/styleCode";
import { searchProducts } from "../../utils/productSearch";
import { isMergedAway } from "../../utils/mergedProducts";

/*@lift core1*/

const viaLabel = (codes) => (codes || [])
  .map((c) => formatStyleCodeForDisplay(c) || c).filter(Boolean).join(" · ");/*@end core1*/

export {
  viaLabel,
};

export function useLabelFinderEngine({ products, onFound, onClose }) {/*@lift useLabelFinderEngine*/
  const [busy, setBusy] = useState(false);
  // { text, tone, rows: CandidateCards rows, exactCount }
  const [note, setNote] = useState(null);
  const [query, setQuery] = useState("");
  // "It's not one of these — show me everything": the whole offerable
  // catalogue, paged, beneath the same heading (the same escape the count's
  // picker and the merge picker offer).
  const [showAll, setShowAll] = useState(false);
  const [allLimit, setAllLimit] = useState(40);

  const finish = (product) => { onFound(product); };
  // The assistant may only be offered what the CURRENT catalog (mode + store
  // rules) contains — a server-named id is always mapped back onto it.
  const offerable = (p) => !!(p && p.id && !isMergedAway(p));
  const resolveCandidate = async (pid) => {
    const local = (products || []).find((x) => x && x.id === pid) || null;
    if (local) return local;
    const fetched = await fetchProductFollowingMerge(pid).catch(() => null);
    if (!fetched) return null;
    return (products || []).find((x) => x && x.id === fetched.id) || null;
  };

  const exactRow = exactCandidateRow;
  // The ONE never-empty pad (hubCleanupCore.padCandidateRows) the merge
  // picker shares — exact owners lead, the closest catalogue rows fill.
  const padWithSuggestions = (exactRows, args) => padCandidateRows({
    exactRows, products: (products || []).filter(offerable), ...args,
  });
  const showList = (rows, exactCount, display) => {
    const anyReal = rows.some((r) => r.tier === "exact" || !r.weak);
    setNote({
      rows, exactCount,
      tone: exactCount ? "good" : "warn",
      text: exactCount > 1
        ? "This label's numbers are on more than one product — tap the right one. The rows beneath are the closest others:"
        : anyReal
          ? `No product carries ${display} exactly — but these are close. Check the photo against the shoe:`
          : rows.length
            ? `No product carries ${display} exactly — nothing matched closely, but these are the closest we have. Check the photo against the shoe:`
            : `No product carries ${display}, and there is nothing else in this catalog to offer — search by name below.`,
    });
  };

  const handleCode = async (display, meta = null) => {
    setBusy(true);
    setNote(null);
    setShowAll(false);
    setAllLimit(40);
    try {
      const tokens = labelTokenSet(display, meta && meta.allCodes);
      const scanNorm = tokens[0] || normaliseStyleCode(display);
      // Single-key /style_code_index reads, one per token, in parallel; the
      // server sweep (alias-only owners) on multi-token labels, exactly as
      // the count flow gates it. A failed sweep is SAID, never read as
      // "nothing owns it".
      const claimResults = await Promise.all(tokens.map((t) => lookupStyleClaim(t).catch(() => null)));
      const claims = {};
      tokens.forEach((t, i) => { claims[t] = claimResults[i]; });
      let sweep = null;
      let sweepFailed = false;
      if (tokens.length > 1) {
        try { sweep = await resolveAnyCodes(tokens); } catch { sweepFailed = true; }
      }
      const serverOwners = sweep ? sweep.owners : [];
      // A SINGLE-token label never runs the whole-node sweep — but the exact
      // code-alias store (a code filed against a product by an earlier
      // multi-token read, e.g. a Lacoste production line) must still be
      // consulted, the same one-key lookup the count flow makes. A failed
      // lookup is an index failure, said out loud — never "nothing owns it"
      // (CodeRabbit, PR #334; kept on this surface by PR #417 review).
      if (tokens.length === 1) {
        try {
          const owner = await lookupCodeAlias(scanNorm);
          if (owner) serverOwners.push({ productId: owner, code: scanNorm, via: "alias" });
        } catch { sweepFailed = true; }
      }
      const localIds = new Set((products || []).map((p) => p && p.id));
      const wanted = [...new Set(serverOwners.map((o) => o && o.productId))].filter((id) => id && !localIds.has(id));
      const fetched = await Promise.all(wanted.map((id) => resolveCandidate(id)));
      const resolved = {};
      wanted.forEach((id, i) => { if (fetched[i]) resolved[id] = fetched[i]; });
      const merged = mergeTokenCandidates({ tokens, products, claims, serverOwners, resolved });
      const exact = merged.candidates.filter((c) => offerable(c.product))
        .map((c) => exactRow(c.product, `found by ${viaLabel(c.codes)}`, c.codes[0] || null));
      // ONE product over every token — nothing is hidden, it opens.
      if (exact.length === 1 && !merged.unloadedIds.length && !sweepFailed) { finish(exact[0].product); return; }
      const rows = padWithSuggestions(exact, {
        kind: "code", normalised: scanNorm, allCodes: tokens,
        modelName: meta && typeof meta.modelName === "string" ? meta.modelName : null,
        tokens: meta && Array.isArray(meta.tokens) ? meta.tokens : null,
      });
      showList(rows, exact.length, display);
      if (sweepFailed || merged.unloadedIds.length) {
        setNote((n) => n && ({ ...n, warn: sweepFailed
          ? "The label-code index couldn't be reached, so this label's numbers weren't fully checked — the rows are ranked from the catalog alone."
          : `${merged.unloadedIds.length} further product(s) answer to this label but aren't in this catalog — reload before trusting this list.` }));
      }
    } catch (err) {
      // Never a dead screen: say what failed and leave name search open.
      setNote({ rows: [], exactCount: 0, tone: "warn", text: `Couldn't check that label (${err?.message || err}) — try again, or search by name below.` });
    } finally { setBusy(false); }
  };

  const handleTokens = async (tokens, meta = null) => {
    setBusy(true);
    setNote(null);
    setShowAll(false);
    setAllLimit(40);
    try {
      let match = null;
      let failed = false;
      try { match = await matchLabelAlias(tokens); } catch { failed = true; }
      const cands = match && Array.isArray(match.candidates) ? match.candidates : [];
      const exact = [];
      // HIGH/MID alias candidates are exact-tier rows; a lone HIGH opens.
      if (match && (match.band === "high" || match.band === "mid")) {
        for (const c of cands) {
          const p = await resolveCandidate(c.productId);
          if (offerable(p) && !exact.some((r) => r.product.id === p.id)) exact.push(exactRow(p, "found by this label's wording"));
        }
        if (match.band === "high" && exact.length === 1) { finish(exact[0].product); return; }
      }
      const rows = padWithSuggestions(exact, {
        kind: "tokens", tokens, aliasCandidates: cands,
        modelName: meta && typeof meta.modelName === "string" ? meta.modelName : null,
      });
      showList(rows, exact.length, "this wording");
      if (failed) setNote((n) => n && ({ ...n, warn: "Couldn't check that label against the alias store — the rows are ranked from the catalog alone." }));
    } catch (err) {
      setNote({ rows: [], exactCount: 0, tone: "warn", text: `Couldn't check that label (${err?.message || err}) — try again, or search by name below.` });
    } finally { setBusy(false); }
  };

  // Free-text name search — BELOW the suggestions, never instead of them.
  const searchRows = useMemo(() => {
    const q = query.trim();
    if (!q) return [];
    return searchProducts((products || []).filter(offerable), q, { limit: 20 })
      .map((p) => ({ product: p, code: p.styleCodeNormalised || null, field: null, reasons: ["name search"] }));
  }, [products, query]);/*@end useLabelFinderEngine*/
  return {
    busy, setBusy, note, setNote, query, setQuery, showAll, setShowAll, allLimit, setAllLimit, finish, offerable, resolveCandidate, exactRow,
    padWithSuggestions, showList, handleCode, handleTokens, searchRows,
  };
}
