// ─── DISPLAY REGISTRATION — ONE SCREEN, ONE QUESTION ────────────────────────
//
// (Owner, 2026-09-08.) This screen was four tabs in a row — Hub 1, Hub 2,
// Duplicate Displays, Unregistered Displays — and the owner's instruction was
// to remove all of it and leave the wall walk, because the wall walk already
// does what the hub tabs did and there are no duplicates to clean.
//
// WHAT THAT REMOVED, AND WHY EACH ONE WENT
//
//   HUB 1 / HUB 2 — a picker for which warehouse shelf to look at. That was
//     never a question about the WALL. A display is a shoe standing in Marathon
//     PE or Trophy; which shelf it came off is bookkeeping the screen can work
//     out for itself. Both gated hubs are now walked at once, and the hub a row
//     is booked at is the hub that actually holds the size the operator picked
//     (unregisteredAcrossHubs / hubForSize).
//
//   DUPLICATE DISPLAYS — a whole tab for a state that does not exist: measured
//     live on 2026-09-08, ZERO walls hold more than one open row. Its one real
//     job, closing the extras, is here instead: a shoe whose record shows more
//     than one size lists them and closes them one at a time. So nothing is
//     lost, and a tab that is empty every day it is opened is a tab that teaches
//     people not to open tabs.
//
//   THE LABEL SCANNER — removed on the owner's instruction. The search box is
//     the whole finder now.
//
//   THE BRAND FILTER — removed. Chips that narrow a list you are already
//     searching are furniture.
//
// WHAT IS LEFT: pick a wall, type a name, act. Two stores, one input, and the
// two answers the walk actually needs — it is on the wall, or it is not.
//
// ── ONE THING NOTHING DOES ANY MORE, AND IT IS A REAL GAP ───────────────────
// The old Hub 1 / Hub 2 tabs also edited the hub REGISTER
// (/settings/hubSneakerCount/register): register a pair, FIX A WRONG SIZE, and
// remove a row. That is a different record from the display ledger and is not
// what this screen is about.
//
// Registering and removing survive — DisplayRecordsTab in the Stock console
// calls recordDisplayFact and removeDisplayFact. FIXING A SIZE DOES NOT.
// `editDisplaySize` now has no caller anywhere in the app, and an earlier
// version of this comment claimed Display Records covered it. It does not: that
// tab has no size-correction surface at all. Correcting a wrong register size
// is currently a remove-then-record, or nothing.
//
// Left as a stated gap rather than quietly reinstated, because restoring it is
// a product decision about a record this screen deliberately no longer owns.
// (Senior-architect review, which caught the overstatement.)
//
// ── THE ABSOLUTE RULE IS UNTOUCHED ──────────────────────────────────────────
// Nothing here picks, guesses or pre-selects a size. Every size on the record
// comes from a human tapping it, and the picker opens with nothing chosen.
// Pinned by displaySizeNeverPreselected.test.js.

import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  unregisteredAcrossHubs, hubForSize, filterCandidates, zeroStockSearchCandidates, registeredDisplays, rowSizeText, openRowIndex,
} from "./displayRowCore";
import { registerDisplayRow, closeDisplayRow } from "./displayRowStore";
import { raiseDivisionDisplayRequest } from "./displayRequestStore";
import { wallRequestsFor, pickDisplaySourceHub, withIndexedRequests, openRequestsToClose } from "./displayRequestCore";
import { useOpenDisplayKeysFor } from "./displayOpenIndexStore";
import { requestClashKeys, divisionRequestKey } from "./displayRowCore";
import { displayDivisions, divisionHubs, mergeMissing, mergeRegistered, mergeRequests, registerShopFor, sameShopDuplicates } from "./displayDivisions";
import { readyPromisedByCell } from "./availabilityCore";
import { serverNowMs } from "../../utils/serverTime";
import { useDisplayRowsState, useStockCellsState } from "./useStock";
import { usePermissions } from "../PermissionsContext";
import { gatedSneakerHubs } from "./availabilityCore";
import { productIsDisplayShoe, buildDisplayAssistant, displayAssistantIds } from "./displayShoe";
import { productIsFootwear } from "../../utils/footwearLine";
import { codeMatchesQuery, numberRank } from "../../utils/productSearch";
import { displayStores, displayHubsForStore } from "./hubCleanupCore";
import { useMySections } from "../../utils/useMySections";
import { sectionOf } from "../../utils/networkRegistry";
import { isDeactivated } from "../../utils/deactivation";
import { labelFor } from "./locations";
import { formatSize } from "../../utils/sizeLabel";
import { stockSizeKey } from "../../utils/sizeKey";
import { SizePicker, HistoryToggle } from "./displayRowUi";
import { FONT } from "./ui";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryThumbUrl } from "../../utils/primaryPhoto";
import { startLabelPrint } from "./productLabel";
import { enqueueDisplayWrite, setOutboxSender, subscribeOutbox, onOutboxReject, onOutboxSent, myOutboxEntries, setOutboxUidSource, currentOutboxUid, kickOutbox } from "./displayOutbox";
import { auth } from "../../firebase";
/*@engine*/
import {
  PAGE, useDisplayWallEngine,
} from "./DisplayRegistrationView.engine.jsx";
/*@engine end*/
/*@lifted core1: PAGE (DisplayRegistrationView.engine.jsx)*/

// "11:42", in the shops' own clock whatever the device's timezone says.
const hhmm = (v) => {
  const t = typeof v === "number" ? v : Date.parse(v || "");
  return Number.isFinite(t)
    ? new Date(t).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Johannesburg" })
    : "";
};

// "19 Dec 13:48": the DATE a request line was raised/sent, as well as the time (Junid's standing rule, 18 Oct).
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dmhm = (v) => {
  const t = typeof v === "number" ? v : Date.parse(v || "");
  if (!Number.isFinite(t)) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "numeric", timeZone: "Africa/Johannesburg" })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]} ${hhmm(t)}`;
};

/** The one line a request prints, from requested → sent → on the wall. */
export function requestLine(r) {
  const hub = r.order?.displayRefillHub || r.hub || null;
  const from = hub ? ` · ${labelFor(hub)}` : "";
  if (r.state === "sent") {
    // S94: a division send registers itself at the picked size, so there is nothing left to confirm.
    const after = r.order?.displayDivision != null ? "registered on the wall at this size (use Different size or Not on the wall any more to correct it)" : "on the wall";
    const sz = r.size ? `size ${formatSize(String(r.size))}` : "registered";
    return `Sent · ${sz} · ${dmhm(r.at)}${from} — ${after}`;
  }
  if (r.state === "depleted") return `Stock depleted${from} · ${dmhm(r.at)} — nothing was sent`;
  const at = dmhm(r.order?.raisedAt || r.order?.createdAt || r.at);
  // A request from before 2026-09-24 was an `incoming` order with no refill
  // schedule: it is in the order queue, NOT on the Display Refill card yet.
  if (r.order && r.order.status === "incoming" && !r.order.displayRefillScheduledAt && r.order.createdAt) {
    return `Display requested${at ? ` · ${at}` : ""}${from} — waiting in the order queue`;
  }
  const due = r.dueAtMs && r.dueAtMs > serverNowMs() ? ` — on its Display Refill card from ${dmhm(r.dueAtMs)}` : " — on its Display Refill card";
  return `Display requested${at ? ` · ${at}` : ""}${from}${due}`;
}

// ── PALETTE ─────────────────────────────────────────────────────────────────
// No amber anywhere (owner: "no orange colour should be used"). One ink, one
// accent, three weights of grey — the restraint IS the design.
const INK = "#F5F6F8";
const DIM = "rgba(245,246,248,.52)";
const FAINT = "rgba(245,246,248,.34)";
const LINE = "1px solid rgba(255,255,255,.09)";
const ACCENT = "#4A7FFF";
const GOOD = "#4ADE80";
const BAD = "#F87171";
const SURFACE = "rgba(255,255,255,.035)";

const sheet = {
  page: { minHeight: "100vh", background: "#000", color: INK, fontFamily: FONT,
          padding: "22px 18px 72px", maxWidth: 640, margin: "0 auto",
          WebkitFontSmoothing: "antialiased", letterSpacing: "-0.01em" },
  h1: { fontSize: 26, fontWeight: 700, letterSpacing: "-0.03em", margin: 0 },
  sub: { fontSize: 13, color: DIM, marginTop: 4, lineHeight: 1.45 },
  // One slim full-width bar (store picker, Requested, duplicates) — shorter
  // than a product card (Junid, 8 Dec 2026).
  bar: { width: "100%", boxSizing: "border-box", display: "flex", alignItems: "center",
         justifyContent: "space-between", gap: 8, marginTop: 10, padding: "9px 14px",
         borderRadius: 11, border: LINE, background: SURFACE, color: INK, cursor: "pointer",
         fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, letterSpacing: "-0.01em", textAlign: "left" },
  menu: { marginTop: 4, border: LINE, borderRadius: 11, background: "#111214", overflow: "hidden" },
  menuItem: (on) => ({ display: "block", width: "100%", textAlign: "left", border: "none", cursor: "pointer",
                       fontFamily: "inherit", fontSize: 14, padding: "10px 14px",
                       background: on ? "rgba(255,255,255,.08)" : "transparent", color: on ? INK : DIM }),
  search: { width: "100%", boxSizing: "border-box", marginTop: 10,
            padding: "14px 16px", borderRadius: 14, border: LINE,
            background: SURFACE, color: INK, fontSize: 16, fontFamily: "inherit",
            outline: "none", letterSpacing: "-0.01em" },
  card: { border: LINE, borderRadius: 14, padding: 12, marginTop: 8,
          background: SURFACE, display: "flex", gap: 13, alignItems: "flex-start" },
  name: { fontSize: 15, fontWeight: 600, letterSpacing: "-0.015em", lineHeight: 1.3 },
  meta: { fontSize: 12.5, color: FAINT, marginTop: 3 },
  row: { display: "flex", gap: 8, marginTop: 11, flexWrap: "wrap" },
  btn: (tone) => ({
    border: "none", cursor: "pointer", fontFamily: "inherit", fontWeight: 600,
    padding: "9px 15px", borderRadius: 11, fontSize: 13.5, letterSpacing: "-0.01em",
    background: tone === "primary" ? ACCENT : "rgba(255,255,255,.07)",
    color: tone === "primary" ? "#fff" : INK,
  }),
  note: (tone) => ({ marginTop: 16, padding: "12px 14px", borderRadius: 12, fontSize: 13.5, lineHeight: 1.5,
                     background: tone === "err" ? "rgba(248,113,113,.10)" : "rgba(74,222,128,.10)",
                     color: tone === "err" ? BAD : GOOD }),
  empty: { textAlign: "center", color: FAINT, padding: "56px 12px", fontSize: 13.5, lineHeight: 1.6 },
  thumb: { width: 46, height: 58, objectFit: "cover", borderRadius: 9, flexShrink: 0,
           background: "rgba(255,255,255,.05)" },
  pill: { display: "inline-block", padding: "3px 9px", borderRadius: 999, fontSize: 11.5,
          fontWeight: 600, background: "rgba(255,255,255,.07)", color: DIM, marginRight: 6 },
};

// PRINT LABELS LIVES HERE NOW (Junid, 9 Dec 2026, S46). The home screen's
// separate Print Labels card was removed; everything it did — the batch print
// queue with a quantity per product, any product (clothing too, not only the
// sneakers on the wall), the printer choice and status — opens from the
// "Labels" button in the header as the same screen, unchanged. The one-tap
// "Print label" on a wall row stays as it was.
const LabelPrintView = lazy(() => import("../LabelPrintView"));

// A photo is a MODULE-LEVEL component. It used to be declared inside the screen, so every render of the screen made a new
// component type and React unmounted and re-mounted every photo: blank, reload, again (S129 follow-up, 20 Dec 2026).
// memo + the product's own fields: it re-renders only when its photo actually changes.
const Thumb = React.memo(function Thumb({ p }) {
  return p?.photoUrl
    ? <PrimaryPhoto product={p} alt="" style={sheet.thumb} loading="lazy" decoding="async" />
    : <div style={{ ...sheet.thumb, display: "grid", placeItems: "center", fontSize: 20 }}>👟</div>;
}, (a, b) => a.p === b.p || (a.p?.id === b.p?.id && a.p?.photoUrl === b.p?.photoUrl && primaryThumbUrl(a.p, a.p?.id) === primaryThumbUrl(b.p, b.p?.id)));

export default function DisplayRegistrationView({ products = [], orders = [], ordersScope = null, myShop = null, onExit }) {
  const [labelsOpen, setLabelsOpen] = useState(false);
  if (labelsOpen) {
    return (
      <Suspense fallback={null}>
        <LabelPrintView products={products} myShop={myShop} onExit={() => setLabelsOpen(false)} />
      </Suspense>
    );
  }
  return <DisplayRegistrationWall products={products} orders={orders} ordersScope={ordersScope} onExit={onExit} onOpenLabels={() => setLabelsOpen(true)} />;
}

function DisplayRegistrationWall({ products = [], orders = [], ordersScope = null, onExit, onOpenLabels }) {/*@lifted useDisplayWallEngine (DisplayRegistrationView.engine.jsx)*/
  const {
    isAdmin, DIVISIONS, STORES, setStore, division, store, requestable, qInput, setQInput, q, setPage, acting, setActing, busy, note, setNote, storeMenu,
    setStoreMenu, reqOpen, setReqOpen, dupOpen, setDupOpen, closedIds, pendingN, toast, productsById, ready, candidates, found, duplicates, onRecord,
    shown, noneAnywhere, requestList, sizesOf, canRequest, pendingKeys, onWall, confirmAndPrint, printPicker, notOnWall, closeRow,
  } = useDisplayWallEngine({ products, orders, ordersScope, onExit, onOpenLabels });/*@back*/

  // One card for a shoe already on the record — the main list and the
  // duplicates bar share it, so the buttons work the same in both.
  const recordCard = (g) => (
        <div key={`r-${g.productId}`} style={sheet.card}>
          <Thumb p={g.product} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={sheet.name}>{g.productName}</div>
            <div style={sheet.meta}>
              {g.rows.map((r) => <span key={r.rowId} style={sheet.pill}>Size {formatSize(rowSizeText(r))}</span>)}
              {g.rows.length > 1 && new Set(g.rows.map((r) => r.store)).size > 1
                ? `registered at ${[...new Set(g.rows.map((r) => labelFor(r.store)))].join(" and ")} — close the one that is not there`
                : g.rows.length > 1
                ? "more than one record — close the ones that are not there"
                : g.rows[0].openedVia === "send"
                  ? `on the record · sent${g.rows[0].bookedHub ? ` from ${labelFor(g.rows[0].bookedHub)}` : ""} at ${hhmm(g.rows[0].openedAt)}`
                  : "on the record"}
            </div>
            {acting === `fix-${g.productId}` ? (
              <SizePicker sizes={sizesOf(g.product)} busy={busy === g.productId}
                          title="Which size is actually on the wall?"
                          note={`The record says ${g.rows.map((r) => formatSize(rowSizeText(r))).join(", ")}. Picking replaces it. No stock moves.`}
                          confirmLabel="Register"
                          altLabel={g.product ? "Confirm + print label" : null}
                          onAltPick={(sz) => confirmAndPrint({ productId: g.productId, productName: g.productName, product: g.product, sizes: [] }, sz, g.rows[0])}
                          onPick={(sz) => onWall({ productId: g.productId, productName: g.productName, product: g.product, sizes: [] }, sz, g.rows[0])}
                          onCancel={() => setActing(null)} />
            ) : acting === `print-${g.productId}` && g.product ? (
              printPicker(g.product, g.productId)
            ) : (
              <div style={sheet.row}>
                <button style={sheet.btn()} disabled={!!busy || pendingKeys.has(`${store}::${g.productId}`)} onClick={() => setActing(`fix-${g.productId}`)}>Different size</button>
                {g.rows.map((r) => (
                  <button key={r.rowId} style={sheet.btn()} disabled={!!busy || pendingKeys.has(`${store}::${g.productId}`)}
                          onClick={() => closeRow(r, "returned")}>
                    {g.rows.length > 1 ? `Not there — size ${formatSize(rowSizeText(r))}${new Set(g.rows.map((x) => x.store)).size > 1 ? ` (${labelFor(r.store)})` : ""}` : "Not on the wall any more"}
                  </button>
                ))}
                <button style={sheet.btn()} disabled={!!busy || !g.product}
                        onClick={() => setActing(`print-${g.productId}`)}>Print label</button>
                <HistoryToggle row={g.rows[0]} />
              </div>
            )}
          </div>
        </div>
  );

  return (
    <div style={sheet.page}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div>
          <h1 style={sheet.h1}>Display Registration</h1>
          <div style={sheet.sub}>What is standing on the wall, and what is not.</div>
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          <button onClick={onOpenLabels} style={{ ...sheet.btn(), padding: "8px 14px" }}>Labels</button>
          <button onClick={onExit} style={{ ...sheet.btn(), padding: "8px 14px", color: DIM }}>Exit</button>
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        <button type="button" style={sheet.bar} aria-expanded={storeMenu}
                onClick={() => STORES.length > 1 && setStoreMenu((o) => !o)}>
          <span>{division.label}{pendingN > 0 && (
            <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 500, color: DIM }}>
              <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 7, background: ACCENT, marginRight: 5 }} />
              {pendingN} pending
            </span>
          )}</span>
          {STORES.length > 1 && <span style={{ color: DIM }}>{storeMenu ? "▴" : "▾"}</span>}
        </button>
        {storeMenu && (
          <div style={sheet.menu} role="listbox">
            {DIVISIONS.map((d) => (
              <button key={d.key} type="button" role="option" aria-selected={store === d.key} style={sheet.menuItem(store === d.key)}
                      onClick={() => { setStore(d.key); setStoreMenu(false); setActing(null); setNote(null); setPage(0); }}>
                {d.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <input value={qInput} onChange={(e) => setQInput(e.target.value)}
             placeholder="Search a shoe or barcode…" style={sheet.search} />

      {note && <div style={sheet.note(note.tone)}>{note.text}</div>}

      {!ready && <div style={sheet.empty}>Loading…</div>}

      {/* ── REQUESTED — in flight to this wall, and sent in the last day ───── */}
      {ready && requestList.length > 0 && (
        <button type="button" style={sheet.bar} aria-expanded={reqOpen || !!q.trim()} onClick={() => setReqOpen((o) => !o)}>
          <span>{`Requested for ${division.label} · ${requestList.length}`}</span>
          <span style={{ color: DIM }}>{reqOpen || q.trim() ? "▾" : "▸"}</span>
        </button>
      )}
      {ready && (reqOpen || !!q.trim()) && requestList.map((r) => {
        const p = productsById.get(r.productId);
        return (
          <div key={`q-${r.productId}`} style={sheet.card}>
            <Thumb p={p} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={sheet.name}>{p?.name || r.order?.productName || r.productId}</div>
              <div style={{ ...sheet.meta, color: r.state === "sent" ? GOOD : r.state === "depleted" ? BAD : DIM }}>
                {requestLine(r)}{r.order?.id ? ` · #${r.order.id}` : ""}
              </div>
              {r.openIds?.length > 1 && (
                <div style={{ ...sheet.meta, color: BAD }}>
                  {`${r.openIds.length} open requests for this wall (${r.openIds.map((id) => `#${id}`).join(", ")}) — send one; mark the others Stock Depleted.`}
                </div>
              )}
              {/* S129: a shoe with a request in flight can still be on the wall. Same size pick and same write as the
                  missing list; registering also closes this shoe's open request(s). */}
              {isAdmin && r.state === "requested" && (acting === `req-${r.productId}` ? (
                <SizePicker sizes={sizesOf(p)} busy={busy === r.productId}
                            title="Which size is on the wall?"
                            note="Nothing is chosen for you — pick the size you are looking at. No stock moves. This also closes its open display request."
                            confirmLabel="Register"
                            onPick={(sz) => onWall({ productId: r.productId, productName: p?.name || r.order?.productName || "", product: p, sizes: candidates.find((c) => c.productId === r.productId)?.sizes
                              || (r.order?.displayRefillHub ? sizesOf(p).map((x) => ({ sizeKey: stockSizeKey(x), hub: r.order.displayRefillHub })) : []) }, sz)}
                            onCancel={() => setActing(null)} />
              ) : (
                <div style={sheet.row}>
                  <button style={sheet.btn("primary")} disabled={!!busy || pendingKeys.has(`${store}::${r.productId}`)} onClick={() => setActing(`req-${r.productId}`)}>On the wall</button>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {/* ── ALREADY ON THE RECORD ─────────────────────────────────────────── */}
      {ready && onRecord.map(recordCard)}

      {/* ── NOT ON THE RECORD — the walk ──────────────────────────────────── */}
      {ready && shown.map((c) => (
        <div key={c.productId} style={sheet.card}>
          <Thumb p={c.product} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={sheet.name}>{c.productName}</div>
            <div style={sheet.meta}>
              {c.zeroStock
                ? "none in the warehouse · no display record here"
                : noneAnywhere(c)
                ? "none in any warehouse — nothing to send"
                : `${c.hubUnits} in the warehouse · no display record here`}
            </div>
            {acting === c.productId ? (
              <SizePicker sizes={sizesOf(c.product)} busy={busy === c.productId}
                          title="Which size is on the wall?"
                          note="Nothing is chosen for you — pick the size you are looking at. No stock moves."
                          confirmLabel="Register"
                          altLabel={c.product ? "Confirm + print label" : null}
                          onAltPick={(sz) => confirmAndPrint(c, sz)}
                          onPick={(sz) => onWall(c, sz)}
                          onCancel={() => setActing(null)} />
            ) : acting === `print-${c.productId}` && c.product ? (
              printPicker(c.product, c.productId)
            ) : (
              <div style={sheet.row}>
                <button style={sheet.btn("primary")} disabled={!!busy} onClick={() => setActing(c.productId)}>On the wall</button>
                {/* A designer-shoes line can be registered but not requested: raising display requests stays on the refill engine's own shoe test (20 Dec 2026). */}
                <button style={sheet.btn()} disabled={!!busy || !canRequest || noneAnywhere(c) || !!c.zeroStock || (!!c.product && !productIsFootwear(c.product))}
                        title={canRequest ? "" : requestable
                          ? `Switch to ${division.label} on that device to request for this wall.`
                          : `Display requests are not switched on for ${division.label}.`}
                        onClick={() => notOnWall(c)}>Not on the wall</button>
                <button style={sheet.btn()} disabled={!!busy || !c.product}
                        onClick={() => setActing(`print-${c.productId}`)}>Print label</button>
              </div>
            )}
          </div>
        </div>
      ))}

      {ready && found.length > shown.length && (
        <button style={{ ...sheet.btn(), width: "100%", marginTop: 12 }} onClick={() => setPage((p) => p + 1)}>
          Show {Math.min(PAGE, found.length - shown.length)} more
        </button>
      )}

      {ready && !shown.length && !onRecord.length && !(q.trim() && requestList.length) && (
        <div style={sheet.empty}>
          {q
            ? "Nothing matches that here."
            : `Every shoe in the warehouse already has a display record for ${division.label}. Search to correct one.`}
          {!q && (
            <div style={{ marginTop: 10, color: "rgba(245,246,248,.24)" }}>
              This list can only see shoes the warehouse still holds. Search for a shoe whose warehouse stock has run out.
            </div>
          )}
        </div>
      )}

      {/* ── MORE THAN ONE RECORD — a muted, collapsed bar at the bottom ───── */}
      {ready && duplicates.length > 0 && (
        <button type="button" style={{ ...sheet.bar, marginTop: 22, color: DIM }} aria-expanded={dupOpen}
                onClick={() => setDupOpen((o) => !o)}>
          <span>{`${duplicates.length === 1 ? "1 shoe" : `${duplicates.length} shoes`} with duplicate records`}</span>
          <span>{dupOpen ? "▾" : "▸"}</span>
        </button>
      )}
      {ready && dupOpen && duplicates.length > 0 && (
        <div style={{ ...sheet.meta, marginTop: 8 }}>Keep the true size, close the rest.</div>
      )}
      {ready && dupOpen && duplicates
        .map((g) => ({ ...g, rows: g.rows.filter((r) => !closedIds.has(r.rowId)) }))
        .filter((g) => g.rows.length > 0).map(recordCard)}

      {toast && (
        <div role="status" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)",
                                    bottom: "calc(18px + env(safe-area-inset-bottom, 0px))", zIndex: 50,
                                    padding: "9px 14px", borderRadius: 11, fontSize: 13, maxWidth: "88vw",
                                    background: toast.tone === "err" ? "#2a1414" : "#10241a",
                                    color: toast.tone === "err" ? BAD : GOOD, border: LINE }}>
          {toast.text}
        </div>
      )}

      {!isAdmin && <div style={{ ...sheet.empty, paddingTop: 24 }}>Registering is admin-only.</div>}
    </div>
  );
}
