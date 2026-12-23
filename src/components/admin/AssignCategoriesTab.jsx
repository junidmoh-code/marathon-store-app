// ─── ASSIGN CATEGORIES — the new-taxonomy backlog queue ───────────────────────
// Lists every product that has no `categoryKey` yet, with its photo, name, brand
// and its CURRENT LEGACY category / subcategory / productType shown read-only for
// reference, plus a picker. A row disappears the moment it is assigned (the
// products list is a live RTDB subscription).
//
// ── WHAT THIS WRITES ─────────────────────────────────────────────────────────
// products/{id}/categoryKey — THAT IS ALL. The legacy category / subcategory /
// productType fields are NEVER in the update payload, because every existing
// automation (refill sweep, Display Checks, POS browse, POS one-size, Insights,
// the reorder planner, CR flows, scan-to-transfer) still reads them and none of
// them know categoryKey exists. Assigning here is therefore INERT: it records
// what a product actually is without changing how anything behaves. That is the
// whole point — the behaviour switch-over is a later, separate decision.
//
// Legacy sneakers (category "Footwear" AND subcategory "Sneakers") never appear
// in the queue: they are treated as "sneakers" by predicate. The Auto-assign
// button additionally STAMPS categoryKey on them so the data is honest rather
// than depending on a fallback forever — it is an explicit, confirmed action,
// never something that fires on page load.

// ── WHY THIS PAGE IS BUILT THE WAY IT IS (perf) ──────────────────────────────
// Measured 2026-08-04 on live data: 2,586 products in the backlog. Rendering
// them all at once froze every phone. Four compounding causes, all fixed here —
// do not reintroduce any of them:
//
//   1. NO backdrop-filter ON A ROW. Each blurred row is its own GPU compositing
//      layer WITH a backdrop read-back, per paint and per scroll frame. 2,586 of
//      them is not "slow", it is a locked phone. Rows use a flat translucent
//      background; the blur survives only on the handful of chrome elements
//      (batch bar, modals) where the count is fixed and small.
//   2. PAGINATED at PAGE_SIZE. `list.map` over the whole queue also meant
//      ~80,000 <option> nodes, because every row carried its own <select> of 31
//      categories in 2 optgroups.
//   3. NO <select> PER ROW. A row shows a BUTTON; the category list opens once,
//      for the row you tapped. 31 options exist once, not 2,586 times.
//   4. ROWS ARE MEMOISED and the search is DEBOUNCED. Row state (`sel`) lives in
//      the parent, so without memo every keystroke and every checkbox tap
//      re-rendered the entire page — and `products` is a live subscription over
//      the whole 2.5 MB catalogue, so any edit anywhere did too.

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ref, update } from "firebase/database";
import { database } from "../../firebase.js";
import { assignCategoriesFilter } from "./adminSearch";
import {
  groupedCategories, allCategories, labelForKey, isAssignable,
  needsAssignment, isLegacySneaker, isAssigned,
} from "../../utils/productTaxonomy.js";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
/*@engine*/
import {
  SELECT_CAP, PAGE_SIZE, useAssignCategoriesEngine,
} from "./AssignCategoriesTab.engine.jsx";
/*@engine end*/

const BLUE = "#4A7FFF";
const CARD = "rgba(12,16,30,.55)";
/*@lifted core1: SELECT_CAP, WRITE_CHUNK, PAGE_SIZE, SEARCH_DEBOUNCE_MS, chunk (AssignCategoriesTab.engine.jsx)*/

// ── ONE ROW ───────────────────────────────────────────────────────────────────
// memo() with a narrow prop surface, because `sel` lives in the parent: without
// it, one checkbox tap or one keystroke re-rendered every row on the page. The
// callbacks it receives are all useCallback-stable for the same reason.
//
// NOTE THE ABSENCES, both deliberate and both load-bearing:
//   • no backdrop-filter — a blurred row is a GPU layer with a backdrop read
//   • no <select>        — tapping "Pick category" opens the ONE shared sheet
const AssignRow = memo(function AssignRow({ p, on, saving, busy, onToggle, onPhoto, onPick }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 12, padding: "11px 13px",
      // Flat translucent fill. Visually near-identical to the old blurred card,
      // minus the per-row compositing layer that froze phones.
      background: on ? "rgba(74,127,255,.11)" : "rgba(14,18,32,.72)",
      border: `1px solid ${on ? "rgba(74,127,255,.45)" : "rgba(120,150,255,.14)"}`,
      borderRadius: 14,
    }}>
      <input type="checkbox" checked={on} onChange={() => onToggle(p.id)} aria-label={`Select ${p.name || p.id}`}
        style={{ width: 22, height: 22, accentColor: BLUE, cursor: "pointer", flexShrink: 0 }} />

      {p.photoUrl ? (
        <button type="button" onClick={() => onPhoto(p)} title="Open photo"
          aria-label={`Open photo of ${p.name || p.id}`}
          style={{ position: "relative", width: 52, height: 52, borderRadius: 10, overflow: "hidden",
                   flexShrink: 0, padding: 0, cursor: "zoom-in", background: "rgba(255,255,255,.04)",
                   border: "1px solid rgba(255,255,255,.07)" }}>
          <PrimaryPhoto product={p} alt=""
               style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          <span style={{ position: "absolute", right: 2, bottom: 2, width: 15, height: 15, borderRadius: 4,
                         background: "rgba(0,0,0,.62)", color: "#fff", fontSize: 9, lineHeight: "15px",
                         textAlign: "center" }}>⤢</span>
        </button>
      ) : (
        <div style={{ width: 52, height: 52, borderRadius: 10, flexShrink: 0,
                      background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.07)",
                      display: "flex", alignItems: "center", justifyContent: "center" }}>
          <span style={{ fontSize: 17, opacity: .3 }}>▦</span>
        </div>
      )}

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {p.name || p.id}
        </div>
        <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.42)", marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {p.brand ? <b style={{ color: "rgba(233,238,255,.6)" }}>{p.brand}</b> : "no brand"}
          {" · now: "}
          {p.category || "—"}{p.subcategory ? ` / ${p.subcategory}` : ""}
          {" · "}{p.productType || "no type"}
        </div>
        <button type="button" disabled={busy || saving} onClick={() => onPick(p)}
          aria-label={`Assign a category to ${p.name || p.id}`}
          style={{ marginTop: 8, background: "rgba(74,127,255,.12)", border: "1px solid rgba(74,127,255,.42)",
                   color: "#9DBCFF", borderRadius: 10, padding: "10px 14px", fontSize: 13.5, fontWeight: 700,
                   cursor: busy || saving ? "wait" : "pointer", opacity: saving ? .5 : 1, minHeight: 42 }}>
          {saving ? "Saving…" : "Pick category ▾"}
        </button>
      </div>
    </div>
  );
});

export default function AssignCategoriesTab({ products = [], registry }) {/*@lifted useAssignCategoriesEngine (AssignCategoriesTab.engine.jsx)*/
  const {
    q, setQ, legacyFilter, setLegacyFilter, brandFilter, setBrandFilter, sel, setSel, bulkKey, setBulkKey, confirm, setConfirm, busy, savingId, undo,
    baseline, msg, photoView, setPhotoView, setShown, pickFor, setPickFor, cats, groups, remaining, unstampedSneakers, done, pct, legacyOptions,
    brandOptions, list, visible, selectedList, toggle, selectAllMatching, applyAssign, assignOne, doUndo, field, pickerStyle,
  } = useAssignCategoriesEngine({ products, registry });/*@back*/
  // A misconfigured category is shown DISABLED rather than hidden — hiding it
  // would read as "deleted" to someone hunting for it, and letting it be picked
  // would dead-end a batch of 500 at the confirm step.
  const catOptions = groups.map((g) => (
    <optgroup key={g.top} label={g.label.toUpperCase()}>
      {g.options.map((c) => {
        const ok = isAssignable(registry, c.key);
        return (
          <option key={c.key} value={c.key} disabled={!ok}>
            {ok ? c.label : `${c.label} — misconfigured`}
          </option>
        );
      })}
    </optgroup>
  ));

  return (
    <div style={{ padding: "0 14px 40px" }}>
      {/* ── HEADER + PROGRESS ─────────────────────────────────────────────── */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "6px 0 10px" }}>
        <span style={{ fontSize: 19, fontWeight: 800, color: "#fff", letterSpacing: "-0.01em" }}>Assign Categories</span>
        <span style={{ background: "rgba(74,127,255,.15)", border: "1px solid rgba(74,127,255,.35)", color: "#9DBCFF",
                       fontSize: 12.5, fontWeight: 800, padding: "3px 11px", borderRadius: 12, fontVariantNumeric: "tabular-nums" }}>
          {remaining.toLocaleString()} remaining
        </span>
      </div>

      {baseline > 0 && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, color: "rgba(233,238,255,.55)", marginBottom: 5 }}>
            Assigned <b style={{ color: "#4ACA7A" }}>{done.toLocaleString()}</b> of {baseline.toLocaleString()} · {pct}%
          </div>
          <div style={{ height: 6, borderRadius: 4, background: "rgba(255,255,255,.08)", overflow: "hidden" }}>
            <div style={{ width: `${pct}%`, height: "100%", background: "#4ACA7A", transition: "width .3s" }} />
          </div>
        </div>
      )}

      <div style={{ fontSize: 12.5, color: "rgba(233,238,255,.45)", marginBottom: 12, lineHeight: 1.5 }}>
        Records what each product actually is. This writes the new category field <b>only</b> — the existing
        category, product type, refill behaviour and display checks are untouched.
      </div>

      {/* ── AUTO-ASSIGN SNEAKERS ──────────────────────────────────────────── */}
      {unstampedSneakers.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", background: CARD,
                      backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)",
                      border: "1px solid rgba(74,127,255,.20)", borderRadius: 14, padding: "13px 15px", marginBottom: 14 }}>
          <div style={{ flex: "1 1 240px", minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: "#E9EEFF" }}>
              {unstampedSneakers.length.toLocaleString()} legacy sneakers ready to stamp
            </div>
            <div style={{ fontSize: 12, color: "rgba(233,238,255,.45)", marginTop: 2 }}>
              Already treated as Sneakers and hidden from this queue. Stamping makes it real data.
            </div>
          </div>
          <button type="button" disabled={busy} onClick={() => setConfirm({ kind: "sneakers", items: unstampedSneakers, key: "sneakers" })}
            style={{ background: "rgba(74,127,255,.14)", border: `1px solid ${BLUE}`, color: "#9DBCFF", borderRadius: 11,
                     padding: "11px 17px", fontSize: 13, fontWeight: 700, cursor: busy ? "wait" : "pointer", whiteSpace: "nowrap" }}>
            Auto-assign to Sneakers
          </button>
        </div>
      )}

      {/* ── SEARCH + FILTERS ──────────────────────────────────────────────── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10, marginBottom: 12 }}>
        <input placeholder="Search name, brand, SKU…" value={q} onChange={(e) => setQ(e.target.value)} style={{ ...field, fontSize: 16 }} />
        <select value={legacyFilter} onChange={(e) => setLegacyFilter(e.target.value)} style={pickerStyle} aria-label="Filter by current category">
          <option value="">All current categories</option>
          {legacyOptions.map((t) => (
            <optgroup key={t.top} label={`${t.top} (${t.count})`}>
              <option value={t.top}>All {t.top} ({t.count})</option>
              {t.subs.map(([sub, n]) => <option key={sub} value={`sub:${sub}`}>{sub} ({n})</option>)}
            </optgroup>
          ))}
        </select>
        <select value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} style={pickerStyle} aria-label="Filter by brand">
          <option value="">All brands</option>
          {brandOptions.map(([b, n]) => <option key={b} value={b}>{b} ({n})</option>)}
        </select>
      </div>

      {/* ── BATCH BAR ─────────────────────────────────────────────────────── */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", background: CARD,
                    backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)",
                    border: "1px solid rgba(120,150,255,.16)", borderRadius: 14, padding: "12px 14px", marginBottom: 14 }}>
        <button type="button" onClick={selectAllMatching} disabled={!list.length || busy}
          style={{ background: "transparent", border: "1px solid rgba(74,127,255,.35)", color: "#9DBCFF", borderRadius: 10,
                   padding: "9px 14px", fontSize: 12.5, fontWeight: 700, cursor: list.length ? "pointer" : "not-allowed", opacity: list.length ? 1 : .45 }}>
          Select all {list.length.toLocaleString()} shown
        </button>
        {sel.size > 0 && (
          <>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: "#fff", fontVariantNumeric: "tabular-nums" }}>{sel.size.toLocaleString()} selected</span>
            <button type="button" onClick={() => setSel(new Set())} disabled={busy}
              style={{ background: "transparent", border: "none", color: "rgba(233,238,255,.5)", fontSize: 12.5, fontWeight: 600, cursor: "pointer", textDecoration: "underline" }}>
              Clear
            </button>
            <select value={bulkKey} onChange={(e) => setBulkKey(e.target.value)} style={{ ...pickerStyle, flex: "1 1 190px", width: "auto" }} aria-label="Assign selected to">
              <option value="">Assign selected to…</option>
              {catOptions}
            </select>
            <button type="button" disabled={!bulkKey || busy}
              onClick={() => setConfirm({ kind: "bulk", items: selectedList, key: bulkKey })}
              style={{ background: bulkKey ? BLUE : "rgba(255,255,255,.06)", border: "none", color: bulkKey ? "#fff" : "rgba(255,255,255,.35)",
                       borderRadius: 10, padding: "10px 18px", fontSize: 13, fontWeight: 800, cursor: bulkKey && !busy ? "pointer" : "not-allowed" }}>
              Assign
            </button>
          </>
        )}
        {sel.size === 0 && (
          <span style={{ fontSize: 12.5, color: "rgba(233,238,255,.4)" }}>
            Filter to a group, select all, assign in one step.
          </span>
        )}
      </div>

      {/* ── STATUS + UNDO ─────────────────────────────────────────────────── */}
      {(msg || undo) && (
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12,
                      background: "rgba(74,202,122,.08)", border: "1px solid rgba(74,202,122,.25)", borderRadius: 12, padding: "10px 14px" }}>
          <span style={{ fontSize: 12.5, color: "#B7F0CC", flex: "1 1 200px" }}>{msg}</span>
          {undo && (
            <button type="button" onClick={doUndo} disabled={busy}
              style={{ background: "transparent", border: "1px solid rgba(74,202,122,.45)", color: "#7FE0A4", borderRadius: 9,
                       padding: "7px 14px", fontSize: 12.5, fontWeight: 700, cursor: busy ? "wait" : "pointer" }}>
              Undo {undo.items.length.toLocaleString()}
            </button>
          )}
        </div>
      )}

      {/* ── THE LIST ──────────────────────────────────────────────────────── */}
      {remaining === 0 ? (
        <div style={{ textAlign: "center", padding: "48px 16px", color: "rgba(233,238,255,.45)" }}>
          <div style={{ fontSize: 34, marginBottom: 10 }}>✓</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#E9EEFF" }}>Every product has a category.</div>
          <div style={{ fontSize: 12.5, marginTop: 6 }}>New products get one at creation — this queue stays empty.</div>
        </div>
      ) : list.length === 0 ? (
        <div style={{ textAlign: "center", padding: "34px 16px", color: "rgba(233,238,255,.4)", fontSize: 13.5 }}>
          No products match these filters. {remaining.toLocaleString()} still to assign overall.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          {visible.map((p) => (
            <AssignRow key={p.id} p={p} on={sel.has(p.id)} saving={savingId === p.id} busy={busy}
              onToggle={toggle} onPhoto={setPhotoView} onPick={setPickFor} />
          ))}

          {list.length > visible.length && (
            <button type="button" onClick={() => setShown((n) => n + PAGE_SIZE * 2)}
              style={{ background: "rgba(74,127,255,.10)", border: "1px solid rgba(74,127,255,.35)", color: "#9DBCFF",
                       borderRadius: 12, padding: "13px 16px", fontSize: 13.5, fontWeight: 700, cursor: "pointer", marginTop: 3 }}>
              Show more — {(list.length - visible.length).toLocaleString()} more match
            </button>
          )}
          {list.length > 0 && (
            <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.35)", padding: "4px 2px", textAlign: "center" }}>
              Showing {visible.length.toLocaleString()} of {list.length.toLocaleString()}
              {list.length >= SELECT_CAP && ` · “Select all” stops at ${SELECT_CAP.toLocaleString()}`}
            </div>
          )}
        </div>
      )}

      {/* ── CATEGORY PICKER (one, shared) ─────────────────────────────────── */}
      {/* The 31 categories exist ONCE in the DOM, for whichever row was tapped —
          not once per row. This is what removed ~80,000 <option> nodes. */}
      {pickFor && (
        <div onClick={() => setPickFor(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.72)", zIndex: 65,
                   display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ background: "#0B0E18", border: "1px solid rgba(74,127,255,.28)",
                     borderRadius: "18px 18px 0 0", padding: "16px 16px 22px", width: "100%", maxWidth: 520,
                     maxHeight: "82vh", overflowY: "auto", boxShadow: "0 -18px 50px rgba(0,0,0,.6)" }}>
            <div style={{ fontSize: 12, color: "rgba(233,238,255,.45)", marginBottom: 2 }}>Assign category to</div>
            <div style={{ fontSize: 15.5, fontWeight: 800, color: "#fff", marginBottom: 14,
                          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {pickFor.name || pickFor.id}
            </div>

            {groups.map((g) => (
              <div key={g.top} style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: ".08em", color: "rgba(233,238,255,.35)",
                              textTransform: "uppercase", marginBottom: 7 }}>{g.label}</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {g.options.map((c) => {
                    const ok = isAssignable(registry, c.key);
                    return (
                      <button key={c.key} type="button" disabled={!ok || busy}
                        onClick={() => { const t = pickFor; setPickFor(null); assignOne(t, c.key); }}
                        style={{ background: ok ? "rgba(74,127,255,.10)" : "rgba(255,255,255,.03)",
                                 border: `1px solid ${ok ? "rgba(74,127,255,.35)" : "rgba(255,255,255,.10)"}`,
                                 color: ok ? "#CFE0FF" : "rgba(233,238,255,.3)", borderRadius: 10,
                                 padding: "11px 14px", fontSize: 13.5, fontWeight: 700, minHeight: 44,
                                 cursor: ok && !busy ? "pointer" : "not-allowed" }}>
                        {ok ? c.label : `${c.label} — misconfigured`}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <button type="button" onClick={() => setPickFor(null)}
              style={{ width: "100%", background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.16)",
                       color: "rgba(233,238,255,.75)", borderRadius: 11, padding: "13px", fontSize: 13.5,
                       fontWeight: 700, cursor: "pointer", marginTop: 4 }}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ── PHOTO VIEWER ──────────────────────────────────────────────────── */}
      {photoView && (
        <div
          onClick={() => setPhotoView(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.88)", backdropFilter: "blur(6px)",
                   display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 70 }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 620, width: "100%",
                     maxHeight: "100%", overflow: "auto" }}>
            {/* Contain, not cover — a cropped product photo is the opposite of
                useful when the crop is what you are trying to judge. */}
            <img src={photoView.photoUrl} alt={photoView.name || "product photo"}
                 style={{ width: "100%", maxHeight: "62vh", objectFit: "contain", borderRadius: 14,
                          background: "rgba(255,255,255,.03)" }} />

            <div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "#fff", lineHeight: 1.3 }}>
                {photoView.name || photoView.id}
              </div>
              <div style={{ fontSize: 12.5, color: "rgba(233,238,255,.45)", marginTop: 4 }}>
                {photoView.brand ? <b style={{ color: "rgba(233,238,255,.65)" }}>{photoView.brand}</b> : "no brand"}
                {" · now: "}{photoView.category || "—"}{photoView.subcategory ? ` / ${photoView.subcategory}` : ""}
                {" · "}{photoView.productType || "no type"}
                {photoView.sizes?.length ? ` · ${photoView.sizes.join(", ")}` : ""}
              </div>
            </div>

            {/* Assign straight from here — the photo is what the decision is
                based on, so closing first to find the row again is pure friction. */}
            <select
              value=""
              disabled={busy || savingId === photoView.id}
              onChange={(e) => {
                if (!e.target.value) return;
                const target = photoView;
                setPhotoView(null);
                assignOne(target, e.target.value);
              }}
              aria-label={`Assign a category to ${photoView.name || photoView.id}`}
              style={{ ...pickerStyle, minHeight: 50 }}>
              <option value="">{savingId === photoView.id ? "Saving…" : "Pick category…"}</option>
              {catOptions}
            </select>

            <button type="button" onClick={() => setPhotoView(null)}
              style={{ background: "rgba(255,255,255,.07)", border: "1px solid rgba(255,255,255,.16)",
                       color: "rgba(233,238,255,.75)", borderRadius: 11, padding: "12px 18px",
                       fontSize: 13.5, fontWeight: 700, cursor: "pointer" }}>
              Close
            </button>
          </div>
        </div>
      )}

      {/* ── CONFIRM ───────────────────────────────────────────────────────── */}
      {confirm && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.72)", backdropFilter: "blur(4px)",
                      display: "flex", alignItems: "center", justifyContent: "center", padding: 18, zIndex: 60 }}
             onClick={() => !busy && setConfirm(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{
            background: "rgba(10,13,24,.96)", border: "1px solid rgba(74,127,255,.3)", borderRadius: 18,
            padding: "22px 22px 18px", maxWidth: 420, width: "100%", boxShadow: "0 24px 60px rgba(0,0,0,.6)" }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", marginBottom: 8 }}>
              {confirm.kind === "sneakers" ? "Stamp legacy sneakers?" : "Assign category?"}
            </div>
            <div style={{ fontSize: 13.5, color: "rgba(233,238,255,.65)", lineHeight: 1.55, marginBottom: 16 }}>
              {confirm.items.length.toLocaleString()} product{confirm.items.length === 1 ? "" : "s"} →{" "}
              <b style={{ color: "#9DBCFF" }}>{labelForKey(registry, confirm.key)}</b>.
              <br /><br />
              Writes the new category field only. Current category, product type, refill and display checks stay exactly as they are. Reversible with Undo.
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button type="button" onClick={() => setConfirm(null)} disabled={busy}
                style={{ background: "transparent", border: "1px solid rgba(255,255,255,.18)", color: "rgba(233,238,255,.7)",
                         borderRadius: 10, padding: "10px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
                Cancel
              </button>
              <button type="button" disabled={busy}
                onClick={() => applyAssign(confirm.items, confirm.key)}
                style={{ background: BLUE, border: "none", color: "#fff", borderRadius: 10, padding: "10px 20px",
                         fontSize: 13, fontWeight: 800, cursor: busy ? "wait" : "pointer" }}>
                {busy ? "Assigning…" : `Assign ${confirm.items.length.toLocaleString()}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {cats.length === 0 && (
        <div style={{ marginTop: 14, fontSize: 12.5, color: "#FBBF24" }}>
          No categories in the registry — run <code>scripts/seed-product-taxonomy.mjs</code>.
        </div>
      )}
    </div>
  );
}
