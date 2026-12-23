// ─── ASSISTANT LABEL FINDER — find a product by its TONGUE LABEL ─────────────
// (Owner fix 4, 2026-08-06; lifted out of App.jsx 2026-08-23 so it can be
// rendered in a test like every other label surface.) A shortcut for when name
// and barcode both fail: the SAME shared reader the hub cleanup, register,
// merge picker and intake gate use (stock/TongueLabelReader.jsx — three-frame
// capture, QR first, image-hash-cached OCR: a retake re-bills nothing).
//
// READ-ONLY. It FINDS registered products; it never registers, claims or files
// anything (assistants hold no write role, and the pin test forbids any alias
// or label-code WRITE call from ever appearing in this file).
//
// THE LABEL IS A SET (owner spec 2026-08-23). Every code-shaped token the label
// printed is resolved — the style-code index, the alias store, stamped products
// — and everything any of them owns lands in ONE pooled list (the count flow's
// own gather, hubCleanupCore.mergeTokenCandidates). No token is auto-picked
// and nothing is hidden behind a first hit:
//   • exactly ONE product over every token → it opens (nothing was hidden)
//   • several → the shared CandidateCards picker: photo large, name, and the
//     number that found each row; the assistant taps the shoe in hand
//   • none → the panel is NEVER empty: the ranked near-matches (code family,
//     misreads, the printed model line, the label's words) padded with the
//     closest catalogue rows under an honest heading, and name search beneath
// The same rules run for a code-less reading (the label's wording → the alias
// store's candidates → the same list).

import React, { useMemo, useState } from "react";
import { TongueLabelReader } from "../stock/TongueLabelReader";
import CandidateCards from "../shared/CandidateCards";
import { labelTokenSet, mergeTokenCandidates, exactCandidateRow, padCandidateRows } from "../stock/hubCleanupCore";
import { lookupStyleClaim, matchLabelAlias, fetchProductFollowingMerge, resolveAnyCodes, lookupCodeAlias } from "../stock/hubCleanupStore";
import { normaliseStyleCode, formatStyleCodeForDisplay } from "../../utils/styleCode";
import { searchProducts } from "../../utils/productSearch";
import { isMergedAway } from "../../utils/mergedProducts";
/*@engine*/
import {
  useLabelFinderEngine,
} from "./AssistantLabelFinder.engine.jsx";
/*@engine end*/

const FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
/*@lifted core1: viaLabel (AssistantLabelFinder.engine.jsx)*/

export default function AssistantLabelFinder({ products, onFound, onClose }) {/*@lifted useLabelFinderEngine (AssistantLabelFinder.engine.jsx)*/
  const {
    busy, note, query, setQuery, showAll, setShowAll, allLimit, setAllLimit, finish, offerable, handleCode, handleTokens, searchRows,
  } = useLabelFinderEngine({ products, onFound, onClose });/*@back*/

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 900, background: "#05070C", overflowY: "auto",
                  fontFamily: FONT, color: "#fff", paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "14px 16px 60px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0 10px" }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: "#9DBCFF" }}>Find by the tongue label</div>
          <button type="button" onClick={onClose}
            style={{ background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.16)", color: "rgba(233,238,255,.75)",
                     borderRadius: 12, padding: "10px 18px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>✕ Close</button>
        </div>
        <div style={{ fontSize: 12.5, color: "rgba(233,238,255,.55)", lineHeight: 1.5, marginBottom: 12 }}>
          Fold the tongue forward and photograph the printed label <u>inside</u> it — the small one with the
          style number and sizes. Not the shop barcode sticker, not the box.
        </div>
        <TongueLabelReader big busy={busy} onCode={handleCode} onTokens={handleTokens} />
        {note && (
          <div style={{ marginTop: 14, background: "rgba(251,191,36,.07)", border: "1px solid rgba(251,191,36,.25)",
                        borderRadius: 12, padding: "11px 13px", fontSize: 13.5, color: "#FDE9B0", lineHeight: 1.5 }}>
            {note.text}
            {note.warn && <div style={{ fontSize: 12, marginTop: 6, color: "#FDE9B0" }}>{note.warn}</div>}
            {/* THE SHARED PICKER ROW (shared/CandidateCards) — photo first,
                name, the registered code and WHY each row is offered. Tap =
                select for this sale; nothing is filed from here. */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
              <CandidateCards suggestions={note.rows} limit={note.rows.length} photoSize={96} cta="TAP"
                              disabled={busy} onPick={(p) => finish(p)} />
            </div>
            {!showAll && (
              <button type="button" onClick={() => setShowAll(true)}
                style={{ width: "100%", minHeight: 46, marginTop: 10, fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT,
                         background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.16)", color: "rgba(233,238,255,.75)", borderRadius: 12 }}>
                It's not one of these — show me everything
              </button>
            )}
            {showAll && (() => {
              const shownIds = new Set(note.rows.map((r) => r.product.id));
              const rest = (products || []).filter(offerable).filter((p) => !shownIds.has(p.id))
                .map((p) => ({ product: p, code: p.styleCodeNormalised || null, field: null, reasons: ["everything else in the catalog"] }));
              return (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 12.5, marginBottom: 8 }}>Everything else — {rest.length} product{rest.length === 1 ? "" : "s"}. Narrow it with the name search below.</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <CandidateCards suggestions={rest} limit={allLimit} photoSize={64} cta="TAP" disabled={busy} onPick={(p) => finish(p)} />
                  </div>
                  {rest.length > allLimit && (
                    <button type="button" onClick={() => setAllLimit((n) => n + 40)}
                      style={{ width: "100%", minHeight: 44, marginTop: 8, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: FONT,
                               background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.16)", color: "rgba(233,238,255,.75)", borderRadius: 12 }}>Show more</button>
                  )}
                </div>
              );
            })()}
          </div>
        )}
        {/* Free text sits BELOW the suggestions — the escape, not the design. */}
        <div style={{ marginTop: 16 }}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="…or search by name"
                 style={{ width: "100%", boxSizing: "border-box", minHeight: 50, fontSize: 15, borderRadius: 12, padding: "0 14px",
                          background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.14)", color: "#fff", fontFamily: FONT }} />
          {searchRows.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
              <CandidateCards suggestions={searchRows} limit={searchRows.length} photoSize={64} cta="TAP" onPick={(p) => finish(p)} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
