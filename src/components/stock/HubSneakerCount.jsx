// ─── HUB SNEAKER COUNT — THE COUNT VIEW ───────────────────────────────────────
// TEMPORARY module for one physical sneaker stock-take at the hubs. Behind the
// single master flag in src/config/hubSneakerCount.js — flip it off and this
// screen and its home card both disappear.
//
// ── READ MODEL: ONE SHOT, THEN FROZEN ────────────────────────────────────────
// There is NO onValue in this feature. On entering a hub we take three one-shot
// reads — /stock/{hub}, the session record, the session's recorded cells — and
// hold them in component state for the rest of the count. The catalogue comes in
// as a prop (App already holds it; opening a second subscription would just
// re-download 3,952 products) and is FROZEN into state on entry, so a background
// catalogue update cannot re-order the list under a counter's thumb mid-tap.
//
// The only thing ever re-read is the single cell being written, at the moment of
// writing it — that re-read IS the concurrency fence (see hubCountStore.js).
//
// ── RENDER MODEL: PAGINATED ──────────────────────────────────────────────────
// Hub 2 holds cells for 1,971 products. Rows are paginated at 50 rather than
// windowed, because a row's height changes when it expands into size rows and a
// windowed list would have to re-measure on every tap.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get, ref } from "firebase/database";
import { database } from "../../firebase";
import { setUpdateBusy } from "../../update/updateChecker";
import { searchProducts } from "../../utils/productSearch";
import { isFootwearProduct } from "./missingFootwearCore";
import { labelFor } from "./locations";
import { Card, Empty, Toast } from "./widgets";
import { FONT, BG, CARD, BORDER, GRAY, GREEN, RED, AMBER, BLUE_L, bGreen, bGray, bBlue, bGhost, input, tabOn, tabOff } from "./ui";
import {
  HUB_COUNT_PAGE_SIZE,
  canAdjustHubCount,
} from "../../config/hubSneakerCount";
import {
  hubOptions, buildHubRows, seededRowFor, mergeSeededRows, progressOf,
  isRowSettled, historyRows, filterRows, cellKey, recoverSeededRows, recordIsCurrent, countsAllCategories,
} from "./hubCountCore";
import {
  loadHubStock, openOrResumeSession, loadCounted, publishSessionTotal,
  confirmCell, adjustCell, flagCell, useLocationRegistryOnce, rememberHub, rememberedHub,
  COUNT_MODE_HUBS,
} from "./hubCountStore";
import { CountModeToggle } from "./CountModeToggle.jsx";
import { EnginePauseToggle } from "./EnginePauseToggle.jsx";
import { loadOffShelfSources, offShelfForCell, expectedOnShelf } from "./offShelf";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
/*@engine*/
import {
  relTime, useHubCountEngine, useHubCountRowEngine, useHubCountSizeEngine, useHubCountHistoryEngine,
} from "./HubSneakerCount.engine.jsx";
/*@engine end*/

function Thumb({ product, onOpen, size = 44 }) {
  const url = primaryPhotoUrl(product);
  // "Image if cheap": the catalogue's existing thumbnail URL, lazy-loaded, and
  // only ever for the ≤50 rows on the current page. Tappable when a photo
  // exists — a counter matching a physical shoe to a row needs to SEE the shoe,
  // and a 44px thumb is not seeing it.
  if (url) {
    return (
      <PrimaryPhoto product={product} alt=""
        onClick={onOpen ? (e) => { e.stopPropagation(); onOpen(url); } : undefined}
        onError={(e) => { e.currentTarget.style.display = "none"; }}
        style={{ width: size, height: size, objectFit: "cover", borderRadius: 10, flexShrink: 0,
                 cursor: onOpen ? "zoom-in" : "default", border: "1px solid rgba(255,255,255,.08)" }} />
    );
  }
  return <div style={{ width: size, height: size, borderRadius: 10, background: "rgba(120,150,255,.08)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0 }}>👟</div>;
}

// Full-screen photo view. Tap anywhere to close — a counter holding a shoe in
// one hand gets a one-thumb close, no hunt for an ✕.
function PhotoLightbox({ url, onClose }) {
  if (!url) return null;
  return (
    <div onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,.9)",
               display: "flex", alignItems: "center", justifyContent: "center", padding: 18, cursor: "zoom-out" }}>
      <img src={url} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 14 }} />
    </div>
  );
}

// The boxed size label. Owner feedback 2026-08-03: a bare "8" sitting beside
// "expected 4" read as just another quantity — the word "Size" plus the box is
// what separates WHICH SHOE from HOW MANY.
function SizeBox({ label }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 62,
                   padding: "7px 10px", borderRadius: 9, background: "rgba(74,127,255,.13)",
                   border: "1px solid rgba(74,127,255,.4)", color: "#CFE0FF",
                   fontSize: 12, fontWeight: 800, flexShrink: 0, whiteSpace: "nowrap" }}>
      Size {label}
    </span>
  );
}

export default function HubSneakerCount({ products = [], actorRole, viewer, onExit }) {/*@lifted useHubCountEngine (HubSneakerCount.engine.jsx)*/
  const {
    registry, hubs, hub, setHub, snapshot, session, counted, offError, loading, loadError, query, setQuery, addQuery, setAddQuery, setPage, openRow,
    setOpenRow, inputs, setInputs, busyCell, toast, tab, setTab, photo, setPhoto, recounting, progress, filtered, pageCount, safePage, visible,
    addMatches, addProduct, offFor, onConfirm, onAdjust, onFlag, busyVariance, applyVariance, onRecount, refreshRecorded, history, pendingApply,
    canAdjust, writesBlocked,
  } = useHubCountEngine({ products, actorRole, viewer, onExit });/*@back*/

  return (
    <div style={{ minHeight: "100vh", background: BG, fontFamily: FONT, padding: "14px 12px 60px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <button onClick={onExit} style={{ ...bGray, padding: "7px 12px" }}>← Back</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#fff" }}>{countsAllCategories(hub) ? "Hub Count — every category" : "Hub Sneaker Count"}</div>
          <div style={{ fontSize: 11, color: GRAY }}>Temporary stock-take · counts are recorded, corrections are ledgered</div>
        </div>
      </div>

      <Card>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
          {hubs.map((h) => (
            <button key={h.id} onClick={() => setHub(h.id)} style={hub === h.id ? tabOn : tabOff}>{h.label}</button>
          ))}
        </div>
        {hub && (
          <div style={{ marginTop: 10, fontSize: 12.5, color: "#fff" }}>
            <strong style={{ color: progress.done === progress.total && progress.total > 0 ? GREEN : BLUE_L }}>
              {progress.done} of {progress.total}
            </strong>{" "}
            size cells counted at {labelFor(hub, registry)}
            {session?.sessionId && <span style={{ color: GRAY }}> · session {session.sessionId.slice(-6)}</span>}
          </div>
        )}
        {COUNT_MODE_HUBS.includes(hub) && canAdjust && (
          <CountModeToggle hub={hub} />
        )}
        {/* Pine shop count (Junid, 11 Nov 2026): engine pause only, any hub tab. */}
        {canAdjust && <EnginePauseToggle loc="marathon-pine" label="Pine shop" />}
      </Card>

      {/* For non-admin counters this is a supported flow, not a failure — say
          what their taps do, in their language, once, at the door. */}
      {!canAdjust && (
        <div style={{ background: "rgba(74,127,255,.08)", border: "1px solid rgba(74,127,255,.3)", borderRadius: 11, padding: "9px 11px", margin: "10px 0", fontSize: 12, color: BLUE_L, lineHeight: 1.5 }}>
          <strong>Count freely — nothing you enter here moves stock.</strong> Where your count matches, tap
          Confirm. Where it differs, type what is really on the shelf and tap Record — an admin applies the
          correction afterwards.
        </div>
      )}

      {!hub ? (
        <Empty>Pick a hub to start. The count list loads once and stays put — no live updates while you work.</Empty>
      ) : loadError ? (
        <Empty><span style={{ color: RED }}>Could not load: {loadError}</span></Empty>
      ) : loading || !snapshot ? (
        // `!snapshot` also covers waiting for the catalogue on a resumed session.
        // Without it the list would render empty and claim the hub holds nothing.
        <Empty>Loading {labelFor(hub, registry)}…</Empty>
      ) : (
        <>
          <div style={{ display: "flex", gap: 7, margin: "12px 0", alignItems: "center" }}>
            <button onClick={() => setTab("count")} style={tab === "count" ? tabOn : tabOff}>Count</button>
            <button onClick={() => setTab("history")} style={tab === "history" ? tabOn : tabOff}>
              History{history.length ? ` (${history.length})` : ""}{pendingApply && canAdjust ? ` · ${pendingApply} to apply` : ""}
            </button>
            <button onClick={refreshRecorded} style={{ ...tabOff, marginLeft: "auto" }}
              title="Re-read what every counter has recorded (one-shot, no live subscription)">↻ Refresh</button>
          </div>

          {writesBlocked && (
            <div style={{ background: "rgba(248,113,113,.08)", border: "1px solid rgba(248,113,113,.4)", borderRadius: 11,
                          padding: "10px 12px", margin: "0 0 10px", fontSize: 12, color: "#FFC9C9", lineHeight: 1.5 }}>
              The off-shelf picture (displays at shops, waiting orders) could not load
              {offError ? ` (${offError})` : ""} — counting is paused so nothing gets recorded against bare
              booked totals. Tap ↻ Refresh to retry.
            </div>
          )}
          {tab === "count" ? (
            <CountList
              rows={visible} totalRows={filtered.length} counted={counted} query={query} setQuery={setQuery}
              page={safePage} pageCount={pageCount} setPage={setPage}
              openRow={openRow} setOpenRow={setOpenRow}
              inputs={inputs} setInputs={setInputs} busyCell={busyCell}
              onConfirm={onConfirm} onAdjust={onAdjust} onFlag={onFlag} onRecount={onRecount}
              recounting={recounting} canAdjust={canAdjust} onOpenPhoto={setPhoto} offFor={offFor}
              addQuery={addQuery} setAddQuery={setAddQuery} addMatches={addMatches} onAdd={addProduct}
            />
          ) : (
            <HistoryList rows={history} canAdjust={canAdjust} onApply={applyVariance} busyKey={busyVariance} />
          )}
        </>
      )}
      <PhotoLightbox url={photo} onClose={() => setPhoto(null)} />
      <Toast msg={toast} />
    </div>
  );
}

// ── The paginated product list ────────────────────────────────────────────────
function CountList({
  rows, totalRows, counted, query, setQuery, page, pageCount, setPage,
  openRow, setOpenRow, inputs, setInputs, busyCell, onConfirm, onAdjust, onFlag, onRecount,
  recounting, canAdjust, onOpenPhoto, offFor, addQuery, setAddQuery, addMatches, onAdd,
}) {
  return (
    <>
      <Card>
        <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }}
          placeholder="Filter this hub's list — name or code…"
          style={{ ...input, width: "100%", boxSizing: "border-box" }} />

        <div style={{ marginTop: 10, fontSize: 11, color: GRAY, textTransform: "uppercase", letterSpacing: ".04em" }}>
          On the shelf but not on the list?
        </div>
        <input value={addQuery} onChange={(e) => setAddQuery(e.target.value)}
          placeholder="Search any sneaker to add it from zero…"
          style={{ ...input, width: "100%", boxSizing: "border-box", marginTop: 5 }} />
        {addQuery.trim() && (
          <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 5, maxHeight: 220, overflowY: "auto" }}>
            {addMatches.length === 0 ? (
              <div style={{ fontSize: 12, color: GRAY, padding: "5px 2px" }}>
                No sneaker matches “{addQuery.trim()}” that isn’t already listed.
              </div>
            ) : addMatches.map((p) => (
              <button key={p.id} onClick={() => onAdd(p)}
                style={{ display: "flex", alignItems: "center", gap: 9, textAlign: "left", background: CARD, border: BORDER, borderRadius: 9, padding: "6px 9px", cursor: "pointer" }}>
                <Thumb product={p} onOpen={onOpenPhoto} size={38} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p.name}</div>
                  <div style={{ fontSize: 10, color: GRAY }}>no stock cell at this hub — seeds from 0</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>

      {totalRows === 0 ? (
        // Two different states, and conflating them tells the counter something
        // false: a filtered-out list is not an empty hub.
        <Empty>
          {query.trim()
            ? <>Nothing on this hub’s list matches “{query.trim()}”.</>
            : "No sneaker products hold stock cells here."}
        </Empty>
      ) : (
        <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 7 }}>
          {rows.map((row) => (
            <ProductRow key={row.id} row={row} counted={counted}
              open={openRow === row.id} onToggle={() => setOpenRow(openRow === row.id ? "" : row.id)}
              inputs={inputs} setInputs={setInputs} busyCell={busyCell}
              onConfirm={onConfirm} onAdjust={onAdjust} onFlag={onFlag} onRecount={onRecount}
              recounting={recounting} canAdjust={canAdjust} onOpenPhoto={onOpenPhoto} offFor={offFor} />
          ))}
        </div>
      )}

      {pageCount > 1 && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 14 }}>
          <button disabled={page === 0} onClick={() => setPage(page - 1)} style={{ ...bGray, opacity: page === 0 ? 0.4 : 1 }}>← Prev</button>
          <div style={{ fontSize: 12, color: GRAY }}>Page {page + 1} of {pageCount} · {totalRows} products</div>
          <button disabled={page >= pageCount - 1} onClick={() => setPage(page + 1)} style={{ ...bGray, opacity: page >= pageCount - 1 ? 0.4 : 1 }}>Next →</button>
        </div>
      )}
    </>
  );
}

// ── One product, collapsed to a summary until tapped ──────────────────────────
function ProductRow({ row, counted, open, onToggle, inputs, setInputs, busyCell, onConfirm, onAdjust, onFlag, onRecount, recounting, canAdjust, onOpenPhoto, offFor }) {/*@lifted useHubCountRowEngine (HubSneakerCount.engine.jsx)*/
  const {
    settled, doneCount, staleCount,
  } = useHubCountRowEngine({ row, counted, open, onToggle, inputs, setInputs, busyCell, onConfirm, onAdjust, onFlag, onRecount, recounting, canAdjust, onOpenPhoto, offFor });/*@back*/

  return (
    <div style={{ background: CARD, border: settled ? "1px solid rgba(74,222,128,.3)" : BORDER, borderRadius: 11, opacity: settled && !open ? 0.55 : 1 }}>
      <button onClick={onToggle}
        style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", textAlign: "left", background: "transparent", border: "none", padding: "9px 10px", cursor: "pointer" }}>
        <Thumb product={row} onOpen={onOpenPhoto} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {settled && <span style={{ color: GREEN, marginRight: 5 }}>✓</span>}{row.name}
          </div>
          <div style={{ fontSize: 10.5, color: GRAY }}>
            {row.code ? `${row.code} · ` : ""}{row.sizes.length} size{row.sizes.length === 1 ? "" : "s"}
            {row.seeded && <span style={{ color: AMBER }}> · added from zero</span>}
            {doneCount > 0 && !settled && <span style={{ color: BLUE_L }}> · {doneCount} done</span>}
            {staleCount > 0 && <span style={{ color: AMBER }}> · {staleCount} changed since counting — recount</span>}
          </div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          {/* displayTotal: below-zero cells count as 0 here — no negatives on screen. */}
          <div style={{ fontSize: 15, fontWeight: 700, color: "#fff" }}>{row.displayTotal}</div>
          <div style={{ fontSize: 9.5, color: GRAY }}>on hand</div>
        </div>
      </button>

      {open && (
        <div style={{ borderTop: BORDER, padding: "8px 10px 10px", display: "flex", flexDirection: "column", gap: 6 }}>
          {row.sizes.map((size) => (
            <SizeRow key={size.sizeKey} row={row} size={size}
              record={counted[cellKey(row.id, size.sizeKey)]}
              recounting={recounting.has(cellKey(row.id, size.sizeKey))}
              canAdjust={canAdjust}
              off={offFor ? offFor(row, size) : { total: 0, parts: [] }}
              value={inputs[cellKey(row.id, size.sizeKey)] ?? ""}
              onChange={(v) => setInputs((i) => ({ ...i, [cellKey(row.id, size.sizeKey)]: v }))}
              busy={busyCell === cellKey(row.id, size.sizeKey)}
              onConfirm={() => onConfirm(row, size)}
              onAdjust={(actual) => onAdjust(row, size, actual)}
              onFlag={(actual) => onFlag(row, size, actual)}
              onRecount={() => onRecount(row, size)} />
          ))}
        </div>
      )}
    </div>
  );
}

// ── One size cell: expected, an actual-qty input, and the one action button ───
// The button is a Confirm until the typed number differs from expected, at which
// point it becomes an Adjust. One control, so a counter can never confirm a
// number they have just contradicted.
// One size cell. Reads left to right as a sentence: WHICH size → what the
// SYSTEM expects → what the SHELF says → one action. The size sits in a labeled
// box so it can never be mistaken for a quantity (owner feedback), and the
// expected number is boxed with its own caption for the same reason.
function SizeRow({ size, record, recounting, canAdjust, off = { total: 0, parts: [] }, value, onChange, busy, onConfirm, onAdjust, onFlag, onRecount }) {/*@lifted useHubCountSizeEngine (HubSneakerCount.engine.jsx)*/
  const {
    typed, parsed, stale, done, negative, expDisp, isMismatch, pendingFlag, recDelta, doneColor,
  } = useHubCountSizeEngine({ size, record, recounting, canAdjust, off, value, onChange, busy, onConfirm, onAdjust, onFlag, onRecount });/*@back*/

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 3, padding: "7px 8px", borderRadius: 10,
                  background: done ? "transparent" : "rgba(255,255,255,.025)", opacity: done ? 0.55 : 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
      <SizeBox label={size.label} />
      <div style={{ width: 64, textAlign: "center", flexShrink: 0, background: "rgba(255,255,255,.04)",
                    border: BORDER, borderRadius: 9, padding: "4px 6px" }}>
        <div style={{ fontSize: 14.5, fontWeight: 700, color: "#fff" }}>{expDisp}</div>
        <div style={{ fontSize: 8.5, color: GRAY, textTransform: "uppercase", letterSpacing: ".06em" }}>on shelf</div>
      </div>

      {done ? (
        <>
          <div style={{ flex: 1, fontSize: 11.5, color: doneColor }}>
            {record.settled === false ? "⚠ re-check shelf —" : pendingFlag ? "✎ counted" : "✓ counted"} {record.actual}
            {Number(record.offShelf) > 0 && ` (+${record.offShelf} off-shelf)`}
            {recDelta !== 0 && ` (${recDelta > 0 ? "+" : ""}${recDelta})`}
            {pendingFlag && <div style={{ fontSize: 10, color: AMBER }}>waiting for an admin to apply</div>}
            {record.settled === false && <div style={{ fontSize: 10, color: RED }}>cell now reads {record.live}</div>}
          </div>
          <button onClick={onRecount} disabled={busy}
            style={{ ...bGhost, padding: "6px 10px", fontSize: "0.7rem", flexShrink: 0, opacity: busy ? 0.5 : 1 }}>
            {busy ? "…" : "Recount"}
          </button>
        </>
      ) : (
        <>
          <input value={value} onChange={(e) => onChange(e.target.value)} inputMode="numeric"
            placeholder={stale ? "recount this shelf" : "on shelf"} autoFocus={recounting}
            style={{ ...input, flex: 1, minWidth: 0, padding: "8px 10px", fontSize: "0.85rem" }} />
          {/* One button, three faces: Confirm (matches) / Adjust (admin writes
              stock) / Record (staff — saves the difference for an admin). */}
          <button disabled={busy || (typed !== "" && parsed == null) || (negative && parsed == null)}
            title={negative && parsed == null ? "Type what is on the shelf (0 counts) — this cell needs a real count" : ""}
            onClick={() => (isMismatch ? (canAdjust ? onAdjust(parsed) : onFlag(parsed)) : onConfirm())}
            style={{ ...(isMismatch ? bBlue : bGreen), padding: "8px 13px", flexShrink: 0,
                     opacity: busy || (negative && parsed == null) ? 0.45 : 1 }}>
            {busy ? "…" : isMismatch ? (canAdjust ? "Adjust" : "Record") : "Confirm"}
          </button>
        </>
      )}
      </div>
      {/* What changed since this cell was counted, and when — the reopened row
          says WHY it is asking again. */}
      {stale && !done && (
        <div style={{ fontSize: 10.5, color: AMBER, lineHeight: 1.5, paddingLeft: 2 }}>
          Counted {record.actual} on {String(record.at || "").slice(0, 10)}, then{" "}
          <strong>+{Number(record.staleDelta) || 0} landed from a released shipment</strong>
          {record.staleAt ? ` on ${String(record.staleAt).slice(0, 10)}` : ""} — count this shelf again.
        </div>
      )}
      {/* The breakdown, in plain warehouse language — only when something IS
          off the shelf, so an ordinary cell renders exactly as before. */}
      {!done && off.total > 0 && (
        <div style={{ fontSize: 10.5, color: BLUE_L, lineHeight: 1.45, paddingLeft: 2 }}>
          {Math.max(0, Number(size.expected))} booked{off.parts.map((p, i) => (
            <span key={i}> · {p.qty} {p.label}</span>
          ))} · expect {expDisp} here
          {off.parts.some((p) => !p.verified) && (
            <span style={{ color: AMBER }}> · the display's shop is not on record — count only this shelf</span>
          )}
        </div>
      )}
    </div>
  );
}
/*@lifted core1: relTime (HubSneakerCount.engine.jsx)*/

function HistoryList({ rows, canAdjust, onApply, busyKey }) {/*@lifted useHubCountHistoryEngine (HubSneakerCount.engine.jsx)*/
  const engine_ = useHubCountHistoryEngine({ rows, canAdjust, onApply, busyKey });
  if (engine_?.engineReady !== true) return engine_;   // the piece drew something itself and stopped, as it did here
  const {
    pending, unsettled,
  } = engine_;/*@back*/
  return (
    <Card>
      <div style={{ fontSize: 11, color: GRAY, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 8 }}>
        {rows.length} recorded
        {pending > 0 && <span style={{ color: AMBER }}> · {pending} awaiting apply</span>}
      </div>
      {unsettled > 0 && (
        <div style={{ fontSize: 11.5, color: RED, marginBottom: 8, lineHeight: 1.45 }}>
          ⚠ {unsettled} cell{unsettled === 1 ? "" : "s"} did not settle at the counted number — walk back and re-count.
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        {rows.map((r) => {
          // No negative stock numbers on screen (owner direction) — a below-zero
          // system value displays as 0; the true value still drives the write.
          const expDisp = Math.max(0, Number(r.expected));
          const wasNegative = Number(r.expected) < 0;
          // r.delta is the BOOKED delta (shelf + offShelf − booked) — an
          // off-shelf confirm is delta 0 and must not render as a change.
          const changed = r.delta !== 0;
          return (
            <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 9, padding: "7px 0", borderBottom: "1px solid rgba(255,255,255,.04)" }}>
              <span style={{ fontSize: 13, flexShrink: 0, width: 18, textAlign: "center",
                             color: r.unsettled ? RED : r.pending ? AMBER : GREEN }}>
                {r.unsettled ? "⚠" : r.pending ? "✎" : "✓"}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
                <div style={{ fontSize: 10, color: GRAY }}>
                  Size {r.sizeLabel} · {changed ? `${expDisp} → ${r.actual + r.offShelf}` : `counted ${r.actual}`}
                  {r.offShelf > 0 && <span style={{ color: BLUE_L }}> · {r.offShelfNote || `${r.offShelf} off-shelf`} stays booked</span>}
                  {wasNegative && " · was under 0"}
                  {r.pending && <span style={{ color: AMBER }}> · stock not yet corrected</span>}
                  {r.unsettled && <span style={{ color: RED }}> · cell reads {r.live}</span>}
                  {r.at && ` · ${relTime(r.at)}`}
                </div>
              </div>
              {changed && (
                <div style={{ fontSize: 13, fontWeight: 700, color: r.delta > 0 ? GREEN : RED, flexShrink: 0 }}>
                  {r.delta > 0 ? "+" : ""}{r.delta}
                </div>
              )}
              {r.pending && canAdjust && (
                <button onClick={() => onApply(r)} disabled={busyKey === r.key}
                  style={{ ...bBlue, padding: "7px 12px", fontSize: "0.72rem", flexShrink: 0, opacity: busyKey === r.key ? 0.5 : 1 }}>
                  {busyKey === r.key ? "…" : "Apply"}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
