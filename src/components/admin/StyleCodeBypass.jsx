// ─── THE STYLE-CODE BYPASS — DELIBERATE, AND COUNTABLE ───────────────────────
// Some footwear genuinely has no manufacturer style code: designer, unbranded,
// handmade. Those products can never satisfy the gate, so a bypass has to exist
// or the gate becomes a wall.
//
// ── WHY IT IS NOT A THIRD BUTTON ─────────────────────────────────────────────
// A bypass sitting as an equal option beside "scan" and "type it" becomes the
// default path inside a week — it is the one that never fails — and we are back
// to duplicates, with extra steps. So it is a subordinate text link, it costs
// more taps than doing the job properly, and it asks two questions.
//
// ── THE DUPLICATE CHECK IS NOT A FORMALITY ───────────────────────────────────
// An exempt product gets NO /style_code_index claim. The name search on this
// screen is therefore the ONLY duplicate protection it will EVER have — not the
// first line, the only line. Skipping it does not defer the problem, it removes
// it permanently. Hence: the results must have come back, and they must belong
// to the name actually being submitted.

import { useEffect, useMemo, useState } from "react";
import { EXEMPT_REASONS, EXEMPT_REASON_KEYS } from "../../config/styleCode";
import {
  bypassReadiness, BYPASS_READY, BYPASS_NEEDS_NAME,
  BYPASS_NEEDS_DUPLICATE_CHECK, BYPASS_NEEDS_REASON,
} from "./styleCodeGateLogic";
import { searchProducts } from "../../utils/productSearch";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { T, R, sg } from "../../theme/tokens";

const BLUE = "#E8730A";
const AMBER = "#FFD15C";
const RED = "#FF8078";

const meta = { fontSize: 12, color: "#A7AFBD", lineHeight: 1.5 };

export default function StyleCodeBypass({ products, onCancel, onConfirm }) {
  const [name, setName] = useState("");
  const [searchedName, setSearchedName] = useState("");
  const [duplicatesShown, setDuplicatesShown] = useState(false);
  const [reason, setReason] = useState(null);

  const trimmed = name.trim();

  // Typing on after a search invalidates it — the results no longer describe
  // the product being created.
  useEffect(() => {
    if (trimmed !== searchedName) setDuplicatesShown(false);
  }, [trimmed, searchedName]);

  const matches = useMemo(() => {
    if (!searchedName) return [];
    try {
      return (searchProducts(products || [], searchedName) || []).slice(0, 8);
    } catch {
      return [];
    }
  }, [products, searchedName]);

  const readiness = bypassReadiness({
    name, duplicatesShown, searchedName, reason, validReasons: EXEMPT_REASON_KEYS,
  });
  const ready = readiness === BYPASS_READY;

  function runSearch() {
    if (trimmed.length < 3) return;
    setSearchedName(trimmed);
    setDuplicatesShown(true);
  }

  return (
    <div style={{ border: `1px solid ${AMBER}55`, background: "rgba(251,191,36,.07)",
                  borderRadius: R.md, padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ fontSize: 14.5, fontWeight: 800, color: AMBER }}>Adding without a style code</div>
      <div style={{ ...meta, lineHeight: 1.6 }}>
        This product won't be protected against duplicates the way coded products are, so the
        name check below is the <b style={{ color: T.label }}>only</b> thing standing
        between this and a second copy of a shoe we already have.
      </div>

      {/* 1 — the name */}
      <div>
        <div style={{ ...meta, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase",
                      color: T.label2, marginBottom: 8 }}>
          1 · What is it called?
        </div>
        <input
          placeholder="e.g. Gucci Ace Leather Sneaker"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } }}
          style={{ ...sg.field,
                   padding: "13px 14px", fontSize: 16, fontWeight: 600, outline: "none",
                   width: "100%", boxSizing: "border-box", minHeight: 48 }}
        />
      </div>

      {/* 2 — the duplicate check, mandatory */}
      <div>
        <div style={{ ...meta, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase",
                      color: T.label2, marginBottom: 8 }}>
          2 · Check we don't already have it
        </div>
        <button type="button" disabled={trimmed.length < 3} onClick={runSearch}
          style={{ background: trimmed.length < 3 ? T.fill2 : T.accentSoft,
                   border: `1px solid ${trimmed.length < 3 ? T.separator : BLUE}`,
                   color: trimmed.length < 3 ? T.label3 : T.accentText,
                   borderRadius: R.pill, padding: "12px 14px", fontSize: 13.5, fontWeight: 700,
                   cursor: trimmed.length < 3 ? "not-allowed" : "pointer", width: "100%", minHeight: 46 }}>
          {duplicatesShown ? "Search again" : "Search existing products"}
        </button>

        {duplicatesShown && (
          <div style={{ marginTop: 10 }}>
            {matches.length === 0 ? (
              <div style={{ ...meta, color: T.greenText }}>
                ✓ No existing product matches “{searchedName}”.
              </div>
            ) : (
              <>
                <div style={{ ...meta, color: AMBER, marginBottom: 8 }}>
                  {matches.length} similar product{matches.length === 1 ? "" : "s"} already exist.
                  If one of these is the shoe in your hand, <b>cancel and add stock to it instead</b>.
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 220, overflowY: "auto" }}>
                  {matches.map((m) => (
                    <div key={m.id} style={{ display: "flex", gap: 10, alignItems: "center",
                                             background: T.fill2, borderRadius: R.sm, padding: 8 }}>
                      <div style={{ width: 40, height: 40, borderRadius: 8, overflow: "hidden", flexShrink: 0,
                                    background: T.elev3 }}>
                        {m.photoUrl && <PrimaryPhoto product={m} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, color: T.label, fontWeight: 600 }}>{m.name || "Unnamed"}</div>
                        <div style={{ ...meta, fontSize: 11 }}>{m.category || ""}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* 3 — the reason */}
      <div>
        <div style={{ ...meta, fontWeight: 800, letterSpacing: ".08em", textTransform: "uppercase",
                      color: T.label2, marginBottom: 8 }}>
          3 · Why is there no code?
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {EXEMPT_REASONS.map((r) => {
            const on = reason === r.key;
            return (
              <button key={r.key} type="button" onClick={() => setReason(r.key)}
                style={{ textAlign: "left", background: on ? T.accentSoft : T.fill2,
                         border: `1px solid ${on ? BLUE : T.separator}`,
                         boxShadow: on ? `inset 0 0 0 1px ${T.accent}` : "none",
                         borderRadius: R.sm, padding: "11px 13px", cursor: "pointer", minHeight: 46 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: on ? T.label : T.label2 }}>{r.label}</div>
                <div style={{ ...meta, fontSize: 11.5, marginTop: 2 }}>{r.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* What is still missing, in the order it must be done. */}
      {!ready && (
        <div style={{ ...meta, fontSize: 11.5, color: RED }}>
          {readiness === BYPASS_NEEDS_NAME && "Enter the product name first."}
          {readiness === BYPASS_NEEDS_DUPLICATE_CHECK && "Run the duplicate search for this name before continuing."}
          {readiness === BYPASS_NEEDS_REASON && "Choose a reason."}
        </div>
      )}

      <button type="button" disabled={!ready}
        onClick={ready ? () => onConfirm({ name: trimmed, reason }) : undefined}
        style={{ background: ready ? AMBER : T.fill2, border: "none",
                 color: ready ? "#3b2c00" : T.label3, borderRadius: R.pill,
                 padding: "14px 20px", fontSize: 14.5, fontWeight: 800,
                 cursor: ready ? "pointer" : "not-allowed", minHeight: 50 }}>
        Add without a style code
      </button>
      <button type="button" onClick={onCancel}
        style={{ ...meta, fontSize: 14, fontWeight: 600, color: T.label2, background: "none", border: "none", cursor: "pointer", padding: 6, minHeight: 44 }}>
        ← Back to the style code
      </button>
    </div>
  );
}
