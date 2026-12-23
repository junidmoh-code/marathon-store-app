// ─── "IS IT ALREADY IN THE CATALOGUE?" — THE CLOTHING NAME FIELD'S GATE ───────
// The sneaker half of this question is asked by StyleCodeGate BEFORE the form
// opens, because a sneaker carries a style code and the gate can demand it.
// Clothing carries no such label: the supplier's article code IS the product
// name, and it is typed by hand, in three shops, off the same delivery note.
// So this panel asks the same question in the only place clothing offers to be
// asked it — under the name field, while it is being typed.
//
// ── IT COSTS NOTHING TO SHOW ─────────────────────────────────────────────────
// The Add Product screen already holds the entire catalogue: AdminView receives
// `products` and hands the same array to NewProductForm. Matching therefore
// happens IN MEMORY, against an array that is already there — this panel issues
// ZERO /products reads and there is no query, no index and no whole-node read
// behind it. rankCandidates is pure; see utils/productDupMatch.js.
//
// The ONE thing it reads is unit totals, and it reads them the way the Total
// Stock card does — ten one-shot `/stock/{loc}/{pid}` reads per product, ~1.2 KB
// each, memoised per product for the life of the page (networkTotalsStore.js).
// It never touches the 5.36 MB /stock node. Totals are read only for the
// products actually on screen, so a panel showing three rows costs about 4 KB
// once and nothing thereafter.
//
// ── WHY THE ROW HAS A PHOTO ──────────────────────────────────────────────────
// This is a visual confirmation, not a text list. The operator is holding the
// garment; a photo is the only evidence they can actually check, and "44712" on
// a line of type looks exactly like "44712" on every other line of type. The row
// is CandidateCards — the same component the style-code intake and the count
// flow already use for "is it one of these?" — so all three surfaces ask the
// question the same way rather than growing three answers to it.
//
// ── ONE CODE, ONE PRODUCT ────────────────────────────────────────────────────
// A SOLE exact code match is not presented as a list to choose from — it is
// RESOLVED, and shown as a banner naming the product. Three shops receive the
// same delivery; if each is handed a list, the same printed code is routed to
// two different products by three independent judgement calls. The rule and the
// reasoning live in duplicateGate.js.
//
// ── IT NEVER BLOCKS ──────────────────────────────────────────────────────────
// "None of these — create new" is ALWAYS rendered, on every tier, including when
// an exact code match is on screen; the resolved banner always carries its
// override link. The panel's job is to be impossible to miss, not to be
// impossible to pass.

import { useEffect, useMemo, useState } from "react";
import CandidateCards from "../shared/CandidateCards.jsx";
import { rankCandidates, TIER_EXACT_CODE } from "../../utils/productDupMatch.js";
import { resolveDuplicateChoice, totalsKnowable, DUP_RESOLVED } from "./duplicateGate.js";
import { topCategory } from "../../utils/productCategory.js";
import { loadTotals, cachedTotals, totalsFailed } from "../stock/networkTotalsStore.js";
/*@engine*/
import {
  rowReasons, DEBOUNCE_MS, useDuplicateSuggestEngine,
} from "./DuplicateSuggestPanel.engine.jsx";
export {
  DEBOUNCE_MS, MIN_CHARS, useDebounced,
} from "./DuplicateSuggestPanel.engine.jsx";
/*@engine end*/
/*@lifted core1: DEBOUNCE_MS, MIN_CHARS (DuplicateSuggestPanel.engine.jsx)*/

const HEAD = {
  fontSize: 11, fontWeight: 800, letterSpacing: ".09em", textTransform: "uppercase",
  marginBottom: 9,
};
/*@lifted core2: useDebounced, rowReasons (DuplicateSuggestPanel.engine.jsx)*/

/**
 * @param {object} props
 *   typed        raw contents of the product-name field
 *   products     the catalogue already in memory — never re-read
 *   locationIds  every location to sum units over
 *   onPick       (product) => void — the operator says "that's the one"
 *   onCreateNew  () => void — "none of these"; ALWAYS offered, in every state
 *
 * There is no way to switch the create-new action off. An earlier draft had one,
 * nothing ever passed it, and its own doc comment claimed a wiring that did not
 * exist — a prop whose only caller was its test. (Sonnet architect review, #594.)
 */
export default function DuplicateSuggestPanel({
  typed, products, locationIds = [], onPick, onCreateNew, debounceMs = DEBOUNCE_MS,
}) {/*@lifted useDuplicateSuggestEngine (DuplicateSuggestPanel.engine.jsx)*/
  const engine_ = useDuplicateSuggestEngine({ typed, products, locationIds, onPick, onCreateNew, debounceMs });
  if (engine_?.engineReady !== true) return engine_;   // the piece drew something itself and stopped, as it did here
  const {
    query, setDismissedFor, setOverrideFor, overridden, exact, similar, choice,
  } = engine_;/*@back*/

  const cards = (list, cta) => (
    <CandidateCards
      suggestions={list.map((r) => ({
        product: r.product,
        code: null,
        field: null,
        reasons: rowReasons(
          r.product,
          cachedTotals(r.product.id, locationIds),
          totalsFailed(r.product.id, locationIds),
          totalsKnowable(locationIds),
        ),
      }))}
      onPick={onPick}
      limit={list.length}
      photoSize={64}
      cta={cta}
    />
  );

  // ALWAYS RENDERED, in every state including the resolved banner. The banner
  // is not a choice between products, so offering the escape alongside it does
  // not reintroduce one — and requiring a tap on "Not this one?" before the
  // operator can even SEE the way out is a block, however small.
  // (Fable spec review, PR #594: C2.11.)
  const createNew = (
    <button type="button" onClick={() => { setDismissedFor(query); if (onCreateNew) onCreateNew(); }}
      style={{ alignSelf: "flex-start", background: "transparent", border: "1px solid rgba(120,150,255,.28)",
               color: "rgba(233,238,255,.72)", borderRadius: 10, padding: "9px 14px",
               fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>
      None of these — create new
    </button>
  );

  // ── RESOLVED: one code, one product, no choice offered ────────────────────
  if (choice.kind === DUP_RESOLVED && !overridden) {
    return (
      <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ ...HEAD, color: "#FBBF24", marginBottom: 0 }}>Already in the catalogue</div>
        <div style={{ fontSize: 12.5, color: "rgba(233,238,255,.62)", lineHeight: 1.5 }}>
          This code is already <b style={{ color: "#fff" }}>{choice.row.product.name || "a product"}</b>. Add
          the stock you have typed to it — you do not need to create it again.
        </div>
        {cards([choice.row], "ADD STOCK TO IT →")}
        <button type="button" onClick={() => setOverrideFor(query)}
          style={{ alignSelf: "flex-start", background: "transparent", border: "none", padding: 0,
                   color: "#6A9FFF", fontSize: 12.5, fontWeight: 700, cursor: "pointer",
                   textDecoration: "underline" }}>
          Not this one?
        </button>
        {createNew}
      </div>
    );
  }

  return (
    <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 16 }}>
      {exact.length > 0 && (
        <div>
          <div style={{ ...HEAD, color: "#FBBF24" }}>Already in the catalogue</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{cards(exact, "USE THIS →")}</div>
        </div>
      )}
      {similar.length > 0 && (
        <div>
          <div style={{ ...HEAD, color: "rgba(233,238,255,.55)" }}>Possibly the same</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{cards(similar, "USE THIS →")}</div>
        </div>
      )}
      {createNew}
    </div>
  );
}
