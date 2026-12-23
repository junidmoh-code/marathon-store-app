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
import { T, R, TYPE, sg } from "../../theme/tokens";

const fmt = (v) => (typeof v === "number" ? `R${v.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}` : "—");
const INPUT = { background: "rgba(140,155,180,.12)", border: "1px solid rgba(160,175,200,.16)", borderRadius: 12, color: "#FFFFFF", padding: "10px 12px", minHeight: 44, boxSizing: "border-box", fontSize: 16 };
const BTN = (on) => ({ background: on ? "rgba(232,115,10,.18)" : "rgba(140,155,180,.12)", border: "1px solid " + (on ? "rgba(232,115,10,.5)" : "rgba(160,175,200,.16)"), borderRadius: 999, color: on ? "#FF9A3D" : "#D3D8E2", padding: "10px 16px", minHeight: 44, fontSize: 13, fontWeight: 700, cursor: "pointer" });

export default function SpecialsTab({ products = [] }) {
  const [specials, setSpecials] = useState(null); // null = loading
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  // End flow
  const [endSelected, setEndSelected] = useState(() => new Set());
  const [endPreview, setEndPreview] = useState(null); // a built plan
  // Start flow
  const [search, setSearch] = useState("");
  const [addSelected, setAddSelected] = useState(() => new Set());
  const [mode, setMode] = useState("percent");
  const [percentDraft, setPercentDraft] = useState("");
  const [priceDraft, setPriceDraft] = useState("");
  const [plannedEnd, setPlannedEnd] = useState("");
  const [startPreview, setStartPreview] = useState(null); // a built plan

  const refresh = () => {
    loadSpecials().then((s) => {
      setSpecials(s || {});
      setEndSelected(new Set());
    }).catch((e) => setNotice({ kind: "err", text: `Could not load specials: ${e?.message || e}` }));
  };
  useEffect(() => { refresh(); }, []);

  const liveById = useMemo(() => new Map(products.filter((p) => p && p.id).map((p) => [p.id, p])), [products]);
  const active = useMemo(() => Object.entries(specials || {})
    .map(([pid, e]) => ({ pid, ...e }))
    .sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || ""))), [specials]);

  const nowIso = serverNowIso();
  const today = nowIso.slice(0, 10);
  const overdue = (e) => e.plannedEndAt && String(e.plannedEndAt).slice(0, 10) < today;

  // Start-flow candidates: catalogue minus active specials, searched.
  const candidates = useMemo(() => {
    return specialsCandidates(products, specials, search, 30);
  }, [products, specials, search]);
  const selectedProducts = useMemo(() => {
    const byId = new Map(products.filter((p) => p && p.id).map((p) => [p.id, p]));
    return [...addSelected].map((id) => byId.get(id)).filter(Boolean);
  }, [products, addSelected]);

  const toggle = (set, setter) => (id) => setter((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAdd = toggle(addSelected, setAddSelected);
  const toggleEnd = toggle(endSelected, setEndSelected);

  const openStartPreview = () => {
    const user = auth.currentUser;
    const plan = buildSpecialStartPlan({
      products, specials: specials || {}, selectedIds: [...addSelected],
      mode, percentDraft, priceDraft, plannedEndAt: plannedEnd.trim() || null,
      startedAt: serverNowIso(), startedBy: user ? user.uid : null, startedByEmail: user?.email || null,
    });
    if (!plan.ok) { setNotice({ kind: "err", text: plan.error }); return; }
    setNotice(null);
    setStartPreview(plan);
  };

  // try/finally on every handler so a rejection can never strand the controls
  // disabled (CodeRabbit, PR #355).
  const doStart = async () => {
    if (!startPreview || busy) return;
    setBusy(true);
    try {
      const res = await startSpecials(startPreview);
      setStartPreview(null);
      if (!res.ok) { setNotice({ kind: "err", text: "Nothing was written: " + res.message }); refresh(); return; }
      setNotice({ kind: "ok", text: `Special started on ${res.count} product${res.count === 1 ? "" : "s"} (batch ${res.batchId}). End it from the list above — the old price comes back exactly.` });
      setAddSelected(new Set()); setSearch(""); setPercentDraft(""); setPriceDraft(""); setPlannedEnd("");
      refresh();
    } catch (e) {
      setNotice({ kind: "err", text: "Nothing was written: " + (e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const openEndPreview = () => {
    const plan = buildSpecialEndPlan({ products, specials: specials || {}, selectedIds: [...endSelected] });
    if (!plan.ok) { setNotice({ kind: "err", text: plan.error }); return; }
    setNotice(null);
    setEndPreview(plan);
  };

  const doEnd = async () => {
    if (!endPreview || busy) return;
    setBusy(true);
    try {
      const res = await endSpecials(endPreview);
      setEndPreview(null);
      if (!res.ok) { setNotice({ kind: "err", text: "Nothing was written: " + res.message }); refresh(); return; }
      setNotice({ kind: "ok", text: `Special ended on ${res.count} product${res.count === 1 ? "" : "s"} — normal prices restored (batch ${res.batchId}).` });
      refresh();
    } catch (e) {
      setNotice({ kind: "err", text: "Nothing was written: " + (e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: "0 16px 30px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0 8px" }}>
        <span style={{ ...TYPE.title1, color: T.label }}>Specials</span>
        <span style={{ background: T.greenSoft, border: "1px solid rgba(48,209,88,.45)", color: T.greenText, fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: R.pill, fontVariantNumeric: "tabular-nums" }}>{active.length} active</span>
        <button onClick={refresh} style={{ ...BTN(false), marginLeft: "auto" }}>Refresh</button>
      </div>
      <div style={{ fontSize: 13, lineHeight: 1.45, color: T.label2, marginBottom: 14 }}>
        A special changes the shelf price the till charges; the normal price is parked and comes back exactly when you end it.
        A special ends by itself, back at the normal price, the moment new stock of it is received from a supplier into Central or a hub. Otherwise end it here — the planned end date is a reminder only.
      </div>

      {notice && (
        <div style={{ background: notice.kind === "ok" ? T.greenSoft : T.redSoft, border: `1px solid ${notice.kind === "ok" ? "rgba(48,209,88,.45)" : "rgba(255,69,58,.45)"}`, borderRadius: 14, padding: "11px 14px", marginBottom: 12, fontSize: 13, lineHeight: 1.45, color: notice.kind === "ok" ? T.greenText : T.redText, display: "flex", alignItems: "flex-start", gap: 10 }}>
          <span style={{ flex: 1, overflowWrap: "anywhere" }}>{notice.text}</span>
          <button onClick={() => setNotice(null)} style={{ background: "none", border: "none", color: T.label2, cursor: "pointer", padding: "12px 14px", margin: "-11px -13px -11px 0" }}>✕</button>
        </div>
      )}

      {/* ── Active specials ── */}
      {specials === null && <div style={{ fontSize: 13, color: T.label2, padding: "10px 0" }}>Loading…</div>}
      {specials !== null && active.length === 0 && (
        <div style={{ textAlign: "center", padding: "26px 0", color: T.label2, fontSize: 13, background: T.card, border: `1px dashed ${T.cardRim}`, borderRadius: R.lg, marginBottom: 18 }}>
          No specials running. Search below to put products on special.
        </div>
      )}
      {active.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {active.map((e) => (
              <div key={e.pid} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", borderRadius: 14, background: endSelected.has(e.pid) ? T.redSoft : T.card, border: "1px solid " + (endSelected.has(e.pid) ? "rgba(255,69,58,.45)" : T.separator) }}>
                <input type="checkbox" checked={endSelected.has(e.pid)} onChange={() => toggleEnd(e.pid)}
                  aria-label={`End special on ${e.name || e.pid}`}
                  style={{ width: 20, height: 20, accentColor: "#FF453A", cursor: "pointer", flexShrink: 0 }} />
                <PrimaryPhoto product={liveById.get(e.pid)} productId={e.pid} snapshot={e.photoUrl} alt="" style={{ width: 44, height: 44, borderRadius: 10, objectFit: "cover", background: T.elev3, flexShrink: 0 }}
                  fallback={<div style={{ width: 44, height: 44, borderRadius: 10, background: T.elev3, flexShrink: 0 }} />} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: T.label, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.name}</div>
                  <div style={{ fontSize: 11, color: T.label3, marginTop: 2 }}>
                    Started {e.startedAt ? new Date(e.startedAt).toLocaleDateString() : "—"}{e.startedByEmail ? ` by ${e.startedByEmail}` : ""}
                    {e.plannedEndAt ? <> · planned end {String(e.plannedEndAt).slice(0, 10)}{overdue(e) && <b style={{ color: T.amberText }}> · OVERDUE</b>}</> : null}
                  </div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: T.greenText }}>{fmt(e.price)}</div>
                  <div style={{ fontSize: 11, color: T.label3, textDecoration: "line-through" }}>{fmt(e.wasPrice)}</div>
                </div>
              </div>
            ))}
          </div>
          {endSelected.size > 0 && (
            <button onClick={openEndPreview} disabled={busy}
              style={{ ...sg.danger, marginTop: 10, borderRadius: R.pill, padding: "10px 18px", minHeight: 44, fontSize: 14, cursor: "pointer" }}>
              End special on {endSelected.size} product{endSelected.size === 1 ? "" : "s"}…
            </button>
          )}
        </div>
      )}

      {/* ── Put products on special ── */}
      <div style={{ ...sg.groupLabel, color: T.label2, margin: "20px 0 8px" }}>Put products on special</div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, SKU, barcode…" style={{ ...INPUT, flex: 1, minWidth: 150 }} />
      </div>
      {candidates.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 5, marginBottom: 10 }}>
          {candidates.map((p) => (
            <label key={p.id}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", borderRadius: 14, cursor: "pointer", background: addSelected.has(p.id) ? T.accentSoft : T.card, border: "1px solid " + (addSelected.has(p.id) ? T.accentLine : T.separator) }}>
              <input type="checkbox" checked={addSelected.has(p.id)} onChange={() => toggleAdd(p.id)}
                aria-label={`Select ${p.name || p.id}`}
                style={{ width: 20, height: 20, accentColor: "#E8730A", flexShrink: 0 }} />
              {p.photoUrl
                ? <PrimaryPhoto product={p} alt="" style={{ width: 36, height: 36, borderRadius: 8, objectFit: "cover", background: T.elev3, flexShrink: 0 }} />
                : <div style={{ width: 36, height: 36, borderRadius: 8, background: T.elev3, flexShrink: 0 }} />}
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: T.label, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
              <div style={{ fontSize: 12, color: T.label2, fontVariantNumeric: "tabular-nums" }}>{fmt(typeof p.retailPrice === "number" && p.retailPrice > 0 ? p.retailPrice : null)}</div>
            </label>
          ))}
        </div>
      )}
      {search.trim() && candidates.length === 0 && <div style={{ fontSize: 12, color: T.label2, marginBottom: 10 }}>No matching products (already-on-special ones are hidden).</div>}

      {addSelected.size > 0 && (
        <div style={{ background: T.card, border: `1px solid ${T.accentLine}`, borderRadius: R.md, padding: 12, display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: T.accentPale }}>{addSelected.size} selected</span>
            {selectedProducts.slice(0, 4).map((p) => <span key={p.id} style={{ fontSize: 11, color: T.label2 }}>{(p.name || "").slice(0, 22)}</span>)}
            {addSelected.size > 4 && <span style={{ fontSize: 11, color: T.label3 }}>+{addSelected.size - 4} more</span>}
            <button onClick={() => setAddSelected(new Set())} style={{ background: "none", border: "none", color: T.label2, fontSize: 13, fontWeight: 600, cursor: "pointer", marginLeft: "auto", minHeight: 44, padding: "0 8px" }}>Clear</button>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <button onClick={() => setMode("percent")} style={BTN(mode === "percent")}>% off</button>
            <button onClick={() => setMode("absolute")} style={BTN(mode === "absolute")}>Sale price</button>
            {mode === "percent"
              ? <input value={percentDraft} onChange={(e) => setPercentDraft(e.target.value)} placeholder="% off e.g. 20" inputMode="decimal" style={{ ...INPUT, width: 100 }} />
              : <input value={priceDraft} onChange={(e) => setPriceDraft(e.target.value)} placeholder="Sale price (R)" inputMode="decimal" style={{ ...INPUT, width: 110 }} />}
            <label style={{ fontSize: 12, color: T.label2, display: "flex", alignItems: "center", gap: 6 }}>
              Planned end
              <input type="date" value={plannedEnd} onChange={(e) => setPlannedEnd(e.target.value)} style={{ ...INPUT, colorScheme: "dark" }} />
            </label>
            <button onClick={openStartPreview} style={{ ...sg.primary, borderRadius: R.pill, padding: "10px 22px", minHeight: 44, fontSize: 14, cursor: "pointer", marginLeft: "auto" }}>Preview…</button>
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
