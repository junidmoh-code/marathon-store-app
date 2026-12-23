// ─── BF CANDIDATES — Junid's card (23 Nov 2026) ──────────────────────────────
// Old stock that isn't selling (Junid, 15:44: "new stock is not dead stock"; 24 Nov:
// judged on the stock ON HAND, not the product's whole life): the stock on hand
// arrived on or before the cut-off ("In store since": May, June, July (default) or
// August), a shop or hub has had it on a shelf for 30 days, and under 10% of it has
// sold since. Tabs: Clothing, Sneakers (by quantity on hand, the most first; every row
// shows when its stock came in, its last delivery and the product's first arrival)
// and On sale (everything on sale).
// FAST: the last answer for each tab is kept (memory + this device) and shown at
// once while the fresh one is fetched; the other tabs are fetched ahead.
//   Put on sale   every row has a PRICE BOX: type the sale price, tap Put on sale
//                 (disabled until a price is typed). ONE price for every customer
//                 at every till until the sale's end, shown at the top with Extend.
//                 The stock and retail prices are never changed and come back by
//                 themselves at the end. A price at or above the stock price warns
//                 before saving. Select: one price for every ticked item.
//                 The tap also alerts the stores and queues the product for the
//                 WhatsApp groups (Black Friday sale).
//   Photos        Use current photo, Generate / Regenerate (the shared New Arrivals
//                 generator, full resolution), Replace photo: the Black Friday
//                 card's own options. The photo shown is the one that posts.
//   Not for sale  off this list for good; "Removed (n)" at the bottom undoes it.
// IN-STORE ONLY: the website keeps its normal price.
// THE LIST DOES NOT MOVE UNDER THE FINGER (Junid, 6 Dec 2026): a row acted on (Put on sale, Not for sale, Remove
// from sale) stays where it is, greyed, with a short label ("On sale ✓") — and Undo where that action has one (Not
// for sale) — until the tab is left or Refresh is tapped. A fresh read never reorders the rows on screen: new rows
// wait behind the "N new, tap to show" bar (shared/useStableList.js). Messages float over the list.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { photoToBase64 } from "../blackFriday/BlackFridayScreen";
import { useStageAsk } from "../shared/StageAsk";
import { startLookFor, concreteCapable, concretePlateNeed } from "../../utils/genLook";
import FindBox, { UploadBox, isShoeRow, hasBoxTools, boxKindOf, useAutoBoxes } from "../shared/FindBox";
import { useStableList } from "../shared/useStableList";
import { StableRow, NewRowsBar } from "../shared/StableRow";
import { FONT, BG, GLASS, GLASS_SOLID, GREEN, GRAY, AMBER, RED, BLUE_L, bGreen, bGray, bBlue, bRed, tabOn, tabOff, input } from "../stock/ui";
/*@engine*/
import {
  price, TAB_LABEL, CUTOFFS, MAX_PICK, useBfCandidatesEngine, useBfCandidateRowEngine, useBfExtendEngine,
} from "./BfCandidatesScreen.engine.jsx";
export {
  photoError, GEN_LIMIT_MS, GEN_POLL_MS, forgetKept, alertLine, locsLine, readPrice,
} from "./BfCandidatesScreen.engine.jsx";
/*@engine end*/
/*@lifted core1: price, TAB_LABEL, CUTOFFS, MAX_PICK, photoError and 16 more (BfCandidatesScreen.engine.jsx)*/

function Row({ r, names, thumb, waiting, selecting, ticked, onTick, onSale, onExtend, onEnd, onRemove, busy, making, failed, onGenerate, onReplace, onUseCurrent, boxApi = null, boxOffer = null }) {/*@lifted useBfCandidateRowEngine (BfCandidatesScreen.engine.jsx)*/
  const {
    chosen, locs, text, setText, typed, put,
  } = useBfCandidateRowEngine({ r, names, thumb, waiting, selecting, ticked, onTick, onSale, onExtend, onEnd, onRemove, busy, making, failed, onGenerate, onReplace, onUseCurrent, boxApi, boxOffer });/*@back*/
  return (
    <div data-pid={r.pid} style={{ ...GLASS, borderRadius: 16, padding: 12, display: "flex", gap: 12, alignItems: "flex-start", opacity: busy ? 0.55 : 1 }}>
      {selecting && (
        <input type="checkbox" aria-label={`Select ${r.name}`} checked={ticked} onChange={() => onTick(r.pid)} style={{ width: 22, height: 22, marginTop: 4, flex: "0 0 auto" }} />
      )}
      <div style={{ width: 76, height: 76, borderRadius: 12, overflow: "hidden", background: "rgba(255,255,255,.05)", flex: "0 0 auto" }}>
        {r.photo ? <img src={thumb(r.photo)} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <div style={{ color: GRAY, fontSize: "0.7rem", padding: 8 }}>No photo: it won't post</div>}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, color: "#fff", fontSize: "0.92rem", overflowWrap: "anywhere" }}>{r.name}</div>
        <div style={{ color: "#dfe7ff", fontSize: "0.82rem", marginTop: 3 }}>
          {r.qty === null ? "Not on the candidates list any more" : <><b>{r.qty}</b> on hand</>}{r.arrivedOn ? (r.lastReceivedOn
            ? <> · in since {r.arrivedOn} · sold {r.sold} of {r.received}</>
            : <> · arrived {r.arrivedOn} · received {r.received} · sold {r.sold}</>) : null}
        </div>
        {r.lastReceivedOn && (
          <div style={{ color: GRAY, fontSize: "0.78rem", marginTop: 2 }}>
            Last received {r.lastReceivedOn}{r.firstArrivedOn && r.firstArrivedOn !== r.arrivedOn ? <> · first arrived {r.firstArrivedOn}</> : null}
          </div>
        )}
        {r.freshQty > 0 && (
          <div data-mixed style={{ color: AMBER, fontSize: "0.78rem", marginTop: 2 }}>
            Judged on the {r.oldQty} older unit{r.oldQty === 1 ? "" : "s"}; {r.freshQty} more arrived {r.freshFromOn || "since"}.
          </div>
        )}
        <div style={{ color: GRAY, fontSize: "0.8rem", marginTop: 2 }}>
          Stock {r.stockPrice ? price(r.stockPrice) : "not set"} · Retail {r.retailPrice ? price(r.retailPrice) : "not set"}
        </div>
        {locs && <div style={{ color: GRAY, fontSize: "0.76rem", marginTop: 2, overflowWrap: "anywhere" }}>{locs}</div>}
        {r.sale && (
          <div style={{ marginTop: 6, color: AMBER, fontWeight: 700, fontSize: "0.84rem" }}>
            🔥 {price(r.sale.price)} · On sale until {r.sale.until}
            <span style={{ color: r.posted ? GREEN : GRAY, fontWeight: 600 }}> · {r.posted ? "Posted to the groups" : !r.photo ? "No photo: not posting" : waiting || "Queued to post"}</span>
          </div>
        )}
        {!selecting && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 9, alignItems: "center" }}>
            <input aria-label={`Sale price for ${r.name}`} inputMode="decimal" value={text} disabled={busy} placeholder={r.sale ? "New price" : "Sale price"}
              onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") put(); }}
              style={{ ...input, width: 104, padding: "8px 10px", fontSize: "0.95rem" }} />
            <button type="button" style={{ ...(r.sale ? bBlue : bGreen), opacity: typed.price ? 1 : 0.45 }} disabled={busy || !typed.price} onClick={put}>{r.sale ? "Edit price" : "Put on sale"}</button>
            {r.sale && <button type="button" style={bGray} disabled={busy} onClick={() => onExtend([r.pid])}>Extend</button>}
            {r.sale && <button type="button" style={bRed} disabled={busy} onClick={() => onEnd([r.pid])}>Remove from sale</button>}
            <button type="button" style={bGray} disabled={busy} onClick={() => onRemove([r.pid])}>Not for sale</button>
          </div>
        )}
        {!selecting && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8, alignItems: "center", minHeight: 32 }}>
            {making ? <span role="status" style={{ color: BLUE_L, fontSize: "0.78rem" }}>{making}</span> : failed ? (
              <>
                <span role="alert" style={{ color: RED, fontSize: "0.78rem", fontWeight: 600, overflowWrap: "anywhere" }}>Failed: {failed.reason}</span>
                <button type="button" style={{ ...bBlue, padding: "6px 10px", fontSize: "0.76rem" }} onClick={() => onGenerate(r)}>Retry</button>
                <button type="button" style={{ ...bGray, padding: "6px 10px", fontSize: "0.76rem" }} onClick={() => onReplace(r)}>Replace photo</button>
              </>
            ) : (
              <>
                {chosen && r.ownPhoto && <button type="button" style={{ ...bGray, padding: "6px 10px", fontSize: "0.76rem" }} onClick={() => onUseCurrent(r)}>Use current photo</button>}
                <button type="button" style={{ ...bBlue, padding: "6px 10px", fontSize: "0.76rem" }} onClick={() => onGenerate(r)}>{chosen ? "Regenerate" : "Generate"}</button>
                {/* FIND BOX (Junid, 5 Dec 2026): the brand's box found online; the one he taps replaces the plain/brown box. */}
                {/* Every product that is not clothing (Junid, 7 Dec 2026); Generate with this box: shoes only, as before. */}
                {boxApi && hasBoxTools(r) && <FindBox r={r} kind={boxKindOf(r)} api={boxApi} offer={isShoeRow(r) ? boxOffer : null} onGenerate={isShoeRow(r) ? (row, boxKey) => onGenerate(row, null, boxKey) : null} style={{ ...bGray, padding: "6px 10px", fontSize: "0.76rem" }} />}
                {boxApi && hasBoxTools(r) && <UploadBox pid={r.pid} kind={boxKindOf(r)} api={boxApi} style={{ ...bGray, padding: "6px 10px", fontSize: "0.76rem" }} />}
                <button type="button" style={{ ...bGray, padding: "6px 10px", fontSize: "0.76rem" }} onClick={() => onReplace(r)}>Replace photo</button>
                {chosen && <span style={{ color: GRAY, fontSize: "0.72rem" }}>{r.posted ? "Already posted; this photo goes with the next post" : "Posting with the photo shown"}</span>}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Sheet({ title, children, onClose }) {
  return (
    <div role="dialog" aria-label={title} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.72)", zIndex: 50, display: "flex", alignItems: "flex-end", justifyContent: "center" }} onClick={onClose}>
      <div style={{ ...GLASS_SOLID, borderRadius: "20px 20px 0 0", padding: 18, width: "100%", maxWidth: 560, maxHeight: "86vh", overflowY: "auto", paddingBottom: "calc(18px + env(safe-area-inset-bottom))" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ fontWeight: 800, color: "#fff", fontSize: "1.02rem", marginBottom: 10 }}>{title}</div>
        {children}
      </div>
    </div>
  );
}

export default function BfCandidatesScreen({ api, onExit }) {/*@lifted useBfCandidatesEngine (BfCandidatesScreen.engine.jsx)*/
  const {
    lookSheet, tab, setTab, cutoff, setCutoff, newEnd, setNewEnd, bulkText, setBulkText, view, rows, loading, error, toast, selecting, setSelecting,
    ticks, setTicks, busyPids, dialog, setDialog, working, making, failed, fileRef, boxOffers, stale, list, listRef, load, more, names, refreshing,
    refreshNow, saveSale, doExtend, doEnd, doRemove, openRemoved, restoring, undoRemove, generate, replace, uploadPicked, useCurrent, tick, picked,
    counts, bulk, cutoffLabel, endsLine,
  } = useBfCandidatesEngine({ api, onExit });/*@back*/

  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT, paddingBottom: selecting ? 150 : 60 }}>
      <div data-sticky-header="" style={{ position: "sticky", top: "env(safe-area-inset-top, 0px)", zIndex: 20, background: "rgba(0,0,0,.92)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)", padding: "10px 14px", borderBottom: "1px solid rgba(255,255,255,.08)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <button type="button" style={{ ...bGray, padding: "8px 12px" }} onClick={onExit}>Back</button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: "1.05rem" }}>BF Candidates</div>
            <div style={{ color: GRAY, fontSize: "0.74rem" }}>Old stock that isn't selling · in-store sale only</div>
          </div>
          <button type="button" style={{ ...bGray, opacity: refreshing ? 0.5 : 1 }} disabled={refreshing} onClick={refreshNow}>Refresh</button>
          <button type="button" style={selecting ? bBlue : bGray} onClick={() => { setSelecting((s) => !s); setTicks(new Set()); }}>{selecting ? "Cancel" : "Select"}</button>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
          <span style={{ color: AMBER, fontWeight: 800, fontSize: "0.86rem" }}>🔥 {endsLine}</span>
          <button type="button" style={{ ...bBlue, padding: "6px 12px", fontSize: "0.8rem", opacity: counts.onSale > 0 ? 1 : 0.45 }} disabled={!(counts.onSale > 0)} onClick={() => setDialog({ type: "extend", pids: null, n: counts.onSale })}>Extend</button>
          <span style={{ color: GRAY, fontSize: "0.76rem" }}>{counts.onSale > 0 ? `${counts.onSale} on sale` : "nothing on sale yet"}</span>
          <a href="#bf-sale-list" style={{ color: BLUE_L, fontSize: "0.78rem", fontWeight: 700, marginLeft: "auto" }}>Store re-tag lists</a>
        </div>
        {view && view.posting && view.posting.banner && (
          <div role="status" style={{ color: "#dfe7ff", fontSize: "0.8rem", marginTop: 8 }}>{view.posting.banner}</div>
        )}
        {view && view.endPassed && (
          <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, color: "#dfe7ff", fontSize: "0.8rem", flexWrap: "wrap" }}>
            That date has passed. New sales end at 23:59 on
            <input aria-label="End date for new sales" type="date" value={newEnd} min={view.today || undefined} onChange={(e) => setNewEnd(e.target.value)} style={{ ...input, padding: "6px 8px", fontSize: "0.8rem" }} />
          </label>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
          {Object.keys(TAB_LABEL).map((t) => (
            <button key={t} type="button" style={tab === t ? tabOn : tabOff} onClick={() => { setTab(t); setTicks(new Set()); }}>{TAB_LABEL[t]} ({(t === "onsale" ? counts.onSale : counts[t]) ?? 0})</button>
          ))}
          {tab !== "onsale" && (
            <label style={{ marginLeft: "auto", color: GRAY, fontSize: "0.78rem", display: "flex", alignItems: "center", gap: 6 }}>
              In store since
              <select aria-label="In store since" value={cutoff} onChange={(e) => setCutoff(e.target.value)} style={{ ...input, padding: "6px 8px", fontSize: "0.8rem" }}>
                {((view && view.cutoffs) || CUTOFFS).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>

      <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, maxWidth: 760, margin: "0 auto" }}>
        {error && <div role="alert" style={rows.length ? { position: "fixed", left: 14, right: 14, top: "calc(env(safe-area-inset-top, 0px) + 12px)", zIndex: 60, ...GLASS_SOLID, borderRadius: 14, padding: "10px 14px", color: RED, fontSize: "0.86rem" } : { color: RED, fontSize: "0.86rem" }}>{error} <button type="button" style={{ ...bGray, padding: "4px 10px" }} onClick={() => load()}>Try again</button></div>}
        {loading && !list.rows.length && <div style={{ color: GRAY }}>Loading…</div>}
        {stale && loading && rows.length > 0 && <div role="status" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: selecting ? 270 : 160, zIndex: 55, ...GLASS_SOLID, borderRadius: 999, padding: "6px 14px", color: GRAY, fontSize: "0.74rem", whiteSpace: "nowrap", pointerEvents: "none" }}>Showing the last list; checking for changes…</div>}
        {!loading && !error && !list.rows.length && (
          <div style={{ color: GRAY, fontSize: "0.9rem" }}>
            {tab === "onsale" ? "Nothing is on sale. Type a price on a row and tap Put on sale."
              : view && view.meta ? `Nothing in ${TAB_LABEL[tab]} has stock on hand that arrived by the end of ${cutoffLabel}, has been on a shop or hub shelf for 30 days and has sold under 10% of it.${view.meta.ledgerFirst ? ` The stock records start on ${new Date(view.meta.ledgerFirst).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric" })}.` : ""}`
                : "The list has not been built yet. It is built every night; the first one is on its way."}
          </div>
        )}
        {list.rows.map(({ item: r, ...lr }) => (
          <StableRow key={r.pid} row={lr} goneText="Off this list" undo={lr.done === "Not for sale ✓" ? { onClick: () => undoRemove(r.pid, listRef.current), busy: restoring.has(r.pid) } : null}>
          <Row r={r} names={names} thumb={api.thumb} waiting={view && view.posting && view.posting.waiting} selecting={selecting} ticked={ticks.has(r.pid)} onTick={tick} busy={busyPids.has(r.pid) || !!working} making={making[r.pid]} failed={failed[r.pid]} onGenerate={generate} onReplace={replace} onUseCurrent={useCurrent} boxApi={api.boxFind ? api : null} boxOffer={boxOffers[r.pid] || null}
            onSale={(rs, p, after) => saveSale(rs.map((x) => x.pid), p, null, after)} onExtend={(pids) => setDialog({ type: "extend", pids, n: pids.length })} onEnd={doEnd} onRemove={doRemove} />
          </StableRow>
        ))}
        {view && view.more && <button type="button" style={bGray} onClick={more}>Show more ({(view.total || 0) - rows.length} more)</button>}
        {view && view.meta && view.meta.builtAt && <div style={{ color: GRAY, fontSize: "0.72rem", textAlign: "center", marginTop: 6 }}>List built {new Date(view.meta.builtAt).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</div>}
        <button type="button" onClick={openRemoved} style={{ background: "none", border: "none", color: GRAY, textDecoration: "underline", fontSize: "0.8rem", cursor: "pointer", fontFamily: FONT, padding: 10 }}>Removed ({counts.removed || 0})</button>
      </div>

      <input ref={fileRef} aria-label="Replace photo file" type="file" accept="image/*" style={{ display: "none" }} onChange={(e) => uploadPicked(e.target.files && e.target.files[0])} />
      {selecting && (
        <div style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 30, background: "rgba(8,11,20,.97)", borderTop: "1px solid rgba(255,255,255,.12)", padding: "10px 14px calc(10px + env(safe-area-inset-bottom))" }}>
          <div style={{ color: GRAY, fontSize: "0.78rem", marginBottom: 8 }}>
            {picked.length} selected
            <button type="button" style={{ background: "none", border: "none", color: BLUE_L, fontWeight: 700, marginLeft: 10, cursor: "pointer", fontFamily: FONT }} onClick={() => setTicks(new Set(rows.slice(0, MAX_PICK).map((r) => r.pid)))}>Select all {Math.min(rows.length, MAX_PICK)}</button>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input aria-label="Sale price for every ticked item" inputMode="decimal" value={bulkText} placeholder="One price for all" onChange={(e) => setBulkText(e.target.value)} style={{ ...input, width: 140, padding: "8px 10px", fontSize: "0.95rem" }} />
            <button type="button" style={{ ...bGreen, opacity: picked.length && bulk.price ? 1 : 0.45 }} disabled={!picked.length || !bulk.price || !!working} onClick={() => saveSale(picked.map((r) => r.pid), bulk.price, null, () => setBulkText(""))}>Put {picked.length || ""} on sale</button>
            <button type="button" style={bGray} disabled={!picked.some((r) => r.sale)} onClick={() => setDialog({ type: "extend", pids: picked.filter((r) => r.sale).map((r) => r.pid), n: picked.filter((r) => r.sale).length })}>Extend</button>
            <button type="button" style={bGray} disabled={!picked.length} onClick={() => doRemove(picked.map((r) => r.pid))}>Not for sale</button>
          </div>
        </div>
      )}

      {dialog && dialog.type === "confirm" && (
        <Sheet title="This price is not lower than the stock price" onClose={() => setDialog(null)}>
          <div style={{ color: "#dfe7ff", fontSize: "0.88rem", lineHeight: 1.45 }}>
            At {price(dialog.price)}, resellers would pay the same or MORE than they do now for:
            <ul style={{ margin: "8px 0", paddingLeft: 18 }}>
              {dialog.need.slice(0, 12).map((n) => <li key={n.pid}>{n.name} ({n.stockPrice ? `stock price ${price(n.stockPrice)}` : `no stock price set; retail ${price(n.retailPrice)}`})</li>)}
              {dialog.need.length > 12 && <li>and {dialog.need.length - 12} more</li>}
            </ul>
            {dialog.pids.length > dialog.need.length && <div>Saving puts all {dialog.pids.length} selected products on sale at this price, these included.</div>}
            Nothing has been saved yet.
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button type="button" style={bGray} onClick={() => setDialog(null)}>Go back</button>
            <button type="button" style={bRed} disabled={!!working} onClick={() => saveSale(dialog.pids, dialog.price, dialog.need.map((n) => n.pid), dialog.after)}>{working || `Save at ${price(dialog.price)} anyway`}</button>
          </div>
        </Sheet>
      )}
      {dialog && dialog.type === "extend" && <ExtendSheet n={dialog.n} view={view} working={working} onClose={() => setDialog(null)} onSave={(d) => doExtend(dialog.pids, d)} />}
      {dialog && dialog.type === "removed" && (
        <Sheet title="Removed: Not for sale" onClose={() => setDialog(null)}>
          {!dialog.list ? <div style={{ color: GRAY }}>Loading…</div> : !dialog.list.length ? <div style={{ color: GRAY }}>Nothing removed.</div> : dialog.list.map((x) => (
            <div key={x.pid} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,.07)" }}>
              <div style={{ flex: 1, minWidth: 0, fontSize: "0.86rem", overflowWrap: "anywhere" }}>{x.name}</div>
              <button type="button" style={{ ...bBlue, padding: "6px 12px" }} onClick={() => undoRemove(x.pid)}>Undo</button>
            </div>
          ))}
          <button type="button" style={{ ...bGray, marginTop: 14 }} onClick={() => setDialog(null)}>Close</button>
        </Sheet>
      )}
      {/* Floats at the bottom, above the toast and the Select bar: over the list, never pushing it, never over the header. */}
      <NewRowsBar count={list.newCount} onShow={list.showNew} style={{ bottom: selecting ? 220 : 110 }} />
      {toast && <div role="status" style={{ position: "fixed", left: 14, right: 14, bottom: selecting ? 130 : 20, zIndex: 60, ...GLASS_SOLID, borderRadius: 14, padding: "12px 14px", fontSize: "0.86rem", color: "#fff" }}>{toast}</div>}
      {lookSheet}
    </div>
  );
}

function ExtendSheet({ n, view, working, onClose, onSave }) {/*@lifted useBfExtendEngine (BfCandidatesScreen.engine.jsx)*/
  const {
    endDay, setEndDay,
  } = useBfExtendEngine({ n, view, working, onClose, onSave });/*@back*/
  return (
    <Sheet title={`Extend ${n === 1 ? "this sale" : `all ${n} sales`}`} onClose={onClose}>
      <label style={{ display: "block", color: "#dfe7ff", fontSize: "0.8rem", fontWeight: 700 }}>New end date (23:59 that day)
        <input aria-label="New end date" type="date" value={endDay} min={(view && view.today) || undefined} onChange={(e) => setEndDay(e.target.value)} style={{ ...input, display: "block", width: "100%", boxSizing: "border-box", marginTop: 6 }} />
      </label>
      <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
        <button type="button" style={bGray} onClick={onClose}>Cancel</button>
        <button type="button" style={bGreen} disabled={!endDay || !!working} onClick={() => onSave(endDay)}>{working || "Extend"}</button>
      </div>
    </Sheet>
  );
}
