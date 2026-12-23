// ─── SPECIALS CARD — START AND END SPECIALS ──────────────────────────────────
// The operator surface for /specials (contract in src/utils/specials.js). Top
// half: every ACTIVE special — its price, the parked wasPrice it will return
// to, who started it and when, the advisory planned end (flagged OVERDUE when
// past) — with select-and-end. Bottom half: put products ON special — search
// the catalogue, select, one % off or one fixed price, optional planned end
// date. Both directions preview first and land as one audited batch
// (special_start / special_end); ending restores the pre-special retail price
// exactly. The TV and the sale screen read /specials; this card is its only
// writer.
//
// Reads: one-shot get() of /specials (compact by design — measured ~9 KB at 20
// active specials) with a Refresh button; the catalogue comes from the
// existing products subscription via props. No new onValue anywhere.

import { useEffect, useMemo, useState } from "react";
import { loadSpecials, startSpecials, endSpecials } from "./priceStore";
import { buildSpecialStartPlan, buildSpecialEndPlan } from "../../utils/specials";
import BulkPricePreview from "./BulkPricePreview";
import { serverNowIso } from "../../utils/serverTime";
import { auth } from "../../firebase";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { specialsCandidates } from "./adminSearch";
/*@engine*/
import {
  useSpecialsEngine,
} from "./SpecialsTab.engine.jsx";
/*@engine end*/

const fmt = (v) => (typeof v === "number" ? `R${v.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}` : "—");
const INPUT = { background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 12 };
const BTN = (on) => ({ background: on ? "#4A7FFF" : "rgba(255,255,255,.06)", border: "1px solid " + (on ? "#4A7FFF" : "rgba(255,255,255,.15)"), borderRadius: 8, color: on ? "#fff" : "rgba(255,255,255,.65)", padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" });

export default function SpecialsTab({ products = [] }) {/*@lifted useSpecialsEngine (SpecialsTab.engine.jsx)*/
  const {
    specials, notice, setNotice, busy, endSelected, endPreview, setEndPreview, search, setSearch, addSelected, setAddSelected, mode, setMode,
    percentDraft, setPercentDraft, priceDraft, setPriceDraft, plannedEnd, setPlannedEnd, startPreview, setStartPreview, refresh, liveById, active,
    overdue, candidates, selectedProducts, toggleAdd, toggleEnd, openStartPreview, doStart, openEndPreview, doEnd,
  } = useSpecialsEngine({ products });/*@back*/

  return (
    <div style={{ padding: "0 14px 30px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0 8px" }}>
        <span style={{ fontSize: 18, fontWeight: 700, color: "#fff" }}>Specials</span>
        <span style={{ background: "rgba(74,202,122,.15)", border: "1px solid rgba(74,202,122,.35)", color: "#4ACA7A", fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 12 }}>{active.length} active</span>
        <button onClick={refresh} style={{ ...BTN(false), marginLeft: "auto" }}>Refresh</button>
      </div>
      <div style={{ fontSize: 12, color: "rgba(255,255,255,.45)", marginBottom: 12 }}>
        A special changes the shelf price the till charges; the normal price is parked and comes back exactly when you end it.
        A special ends by itself, back at the normal price, the moment new stock of it is received from a supplier into Central or a hub. Otherwise end it here — the planned end date is a reminder only.
      </div>

      {notice && (
        <div style={{ background: notice.kind === "ok" ? "rgba(74,202,122,.08)" : "rgba(255,99,99,.08)", border: `1px solid ${notice.kind === "ok" ? "rgba(74,202,122,.35)" : "rgba(255,99,99,.4)"}`, borderRadius: 10, padding: "9px 12px", marginBottom: 12, fontSize: 12, color: notice.kind === "ok" ? "#4ACA7A" : "#FF8A8A", display: "flex", gap: 10 }}>
          <span style={{ flex: 1, overflowWrap: "anywhere" }}>{notice.text}</span>
          <button onClick={() => setNotice(null)} style={{ background: "none", border: "none", color: "rgba(255,255,255,.4)", cursor: "pointer" }}>✕</button>
        </div>
      )}

      {/* ── Active specials ── */}
      {specials === null && <div style={{ fontSize: 12, color: "rgba(255,255,255,.4)", padding: "10px 0" }}>Loading…</div>}
      {specials !== null && active.length === 0 && (
        <div style={{ textAlign: "center", padding: "26px 0", color: "rgba(255,255,255,.4)", fontSize: 13, background: "rgba(255,255,255,.02)", border: "1px dashed rgba(255,255,255,.12)", borderRadius: 12, marginBottom: 18 }}>
          No specials running. Search below to put products on special.
        </div>
      )}
      {active.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {active.map((e) => (
              <div key={e.pid} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 10, background: endSelected.has(e.pid) ? "rgba(255,99,99,.07)" : "rgba(255,255,255,.03)", border: "1px solid " + (endSelected.has(e.pid) ? "rgba(255,99,99,.4)" : "rgba(255,255,255,.07)") }}>
                <input type="checkbox" checked={endSelected.has(e.pid)} onChange={() => toggleEnd(e.pid)}
                  aria-label={`End special on ${e.name || e.pid}`}
                  style={{ width: 16, height: 16, accentColor: "#FF6363", cursor: "pointer", flexShrink: 0 }} />
                <PrimaryPhoto product={liveById.get(e.pid)} productId={e.pid} snapshot={e.photoUrl} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: "cover", background: "rgba(255,255,255,.08)", flexShrink: 0 }}
                  fallback={<div style={{ width: 40, height: 40, borderRadius: 8, background: "rgba(255,255,255,.08)", flexShrink: 0 }} />} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.name}</div>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.4)", marginTop: 2 }}>
                    Started {e.startedAt ? new Date(e.startedAt).toLocaleDateString() : "—"}{e.startedByEmail ? ` by ${e.startedByEmail}` : ""}
                    {e.plannedEndAt ? <> · planned end {String(e.plannedEndAt).slice(0, 10)}{overdue(e) && <b style={{ color: "#FBBF24" }}> · OVERDUE</b>}</> : null}
                  </div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: "#4ACA7A" }}>{fmt(e.price)}</div>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.45)", textDecoration: "line-through" }}>{fmt(e.wasPrice)}</div>
                </div>
              </div>
            ))}
          </div>
          {endSelected.size > 0 && (
            <button onClick={openEndPreview} disabled={busy}
              style={{ marginTop: 10, background: "#B33", color: "#fff", border: "none", borderRadius: 10, padding: "10px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
              End special on {endSelected.size} product{endSelected.size === 1 ? "" : "s"}…
            </button>
          )}
        </div>
      )}

      {/* ── Put products on special ── */}
      <div style={{ fontSize: 14, fontWeight: 800, color: "#fff", margin: "4px 0 8px" }}>Put products on special</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, SKU, barcode…" style={{ ...INPUT, flex: 1, minWidth: 150, fontSize: 16 }} />
      </div>
      {candidates.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 10 }}>
          {candidates.map((p) => (
            <label key={p.id}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 9px", borderRadius: 9, cursor: "pointer", background: addSelected.has(p.id) ? "rgba(74,127,255,.08)" : "rgba(255,255,255,.03)", border: "1px solid " + (addSelected.has(p.id) ? "rgba(74,127,255,.4)" : "rgba(255,255,255,.07)") }}>
              <input type="checkbox" checked={addSelected.has(p.id)} onChange={() => toggleAdd(p.id)}
                aria-label={`Select ${p.name || p.id}`}
                style={{ width: 15, height: 15, accentColor: "#4A7FFF", flexShrink: 0 }} />
              {p.photoUrl
                ? <PrimaryPhoto product={p} alt="" style={{ width: 34, height: 34, borderRadius: 7, objectFit: "cover", background: "rgba(255,255,255,.08)", flexShrink: 0 }} />
                : <div style={{ width: 34, height: 34, borderRadius: 7, background: "rgba(255,255,255,.08)", flexShrink: 0 }} />}
              <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
              <div style={{ fontSize: 12, color: "rgba(255,255,255,.6)", fontVariantNumeric: "tabular-nums" }}>{fmt(typeof p.retailPrice === "number" && p.retailPrice > 0 ? p.retailPrice : null)}</div>
            </label>
          ))}
        </div>
      )}
      {search.trim() && candidates.length === 0 && <div style={{ fontSize: 12, color: "rgba(255,255,255,.4)", marginBottom: 10 }}>No matching products (already-on-special ones are hidden).</div>}

      {addSelected.size > 0 && (
        <div style={{ background: "rgba(74,127,255,.07)", border: "1px solid rgba(74,127,255,.35)", borderRadius: 10, padding: 10, display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#9DBCFF" }}>{addSelected.size} selected</span>
            {selectedProducts.slice(0, 4).map((p) => <span key={p.id} style={{ fontSize: 11, color: "rgba(255,255,255,.55)" }}>{(p.name || "").slice(0, 22)}</span>)}
            {addSelected.size > 4 && <span style={{ fontSize: 11, color: "rgba(255,255,255,.4)" }}>+{addSelected.size - 4} more</span>}
            <button onClick={() => setAddSelected(new Set())} style={{ background: "none", border: "none", color: "rgba(255,255,255,.45)", fontSize: 12, cursor: "pointer", marginLeft: "auto" }}>Clear</button>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button onClick={() => setMode("percent")} style={BTN(mode === "percent")}>% off</button>
            <button onClick={() => setMode("absolute")} style={BTN(mode === "absolute")}>Sale price</button>
            {mode === "percent"
              ? <input value={percentDraft} onChange={(e) => setPercentDraft(e.target.value)} placeholder="% off e.g. 20" inputMode="decimal" style={{ ...INPUT, width: 100 }} />
              : <input value={priceDraft} onChange={(e) => setPriceDraft(e.target.value)} placeholder="Sale price (R)" inputMode="decimal" style={{ ...INPUT, width: 110 }} />}
            <label style={{ fontSize: 11.5, color: "rgba(255,255,255,.6)", display: "flex", alignItems: "center", gap: 6 }}>
              Planned end
              <input type="date" value={plannedEnd} onChange={(e) => setPlannedEnd(e.target.value)} style={{ ...INPUT, colorScheme: "dark" }} />
            </label>
            <button onClick={openStartPreview} style={{ background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Preview…</button>
          </div>
        </div>
      )}

      {/* Start preview */}
      {startPreview && (
        <BulkPricePreview
          title={mode === "percent" ? `Start special — ${percentDraft.trim()}% off` : `Start special at ${fmt(Number(priceDraft))}`}
          subtitle={plannedEnd.trim() ? `Planned end ${plannedEnd.trim()} (reminder only)` : "No planned end — runs until you end it"}
          plan={startPreview}
          busy={busy}
          confirmLabel="Start special"
          onConfirm={doStart}
          onCancel={() => setStartPreview(null)}
        />
      )}
      {/* End preview */}
      {endPreview && (
        <BulkPricePreview
          title="End special — normal prices come back"
          plan={endPreview}
          busy={busy}
          confirmLabel="End special"
          onConfirm={doEnd}
          onCancel={() => setEndPreview(null)}
        />
      )}
    </div>
  );
}
