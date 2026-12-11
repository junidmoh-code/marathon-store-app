// ─── THE REFILL QUEUE — one list, one design (owner spec 2026-08-08) ─────────
// Every ask a hub can act on renders here as an ORDINARY REQUEST LINE — one row
// per (product, size), identical layout, identical actions (Fulfil / Out of
// Stock), whatever raised it:
//
//   • /refill_requests rows — the engine, Missing Sneakers, MoveExcess, and
//     customer holds. A hold-raised request is indistinguishable from any
//     other: no badge, no order number, no customer name. The separate On Hold
//     surface is abolished, not relocated.
//   • sale-driven restock cells — today's POS sales against this hub
//     (restock_log) and the unanswered past-day stragglers, passed in as
//     `saleRows` by SourceView. These are "today's requests" in the owner's
//     language and obey the exact same presentation rules.
//
// RELEASE WINDOWS APPLY TO EVERYTHING. Requests are raised the moment demand
// appears, but they become pickable work only at the configured release times
// (/config/refillEngine/releaseWindows, default 06:00 & 14:00 SA) — sneakers
// and clothing, every hub, every origin. The gate stays a pure function of
// (createdAt, now, config) — see releaseWindows.js — and is applied here and
// nowhere else. The admin early-release override stamps one request out of
// band, unchanged.
//
// THE PAGE IS QUIET. One status line says what to pick or when the next batch
// lands; the waiting backlog and already-covered detail sit behind a tap on
// that line. Completed sale cells (with Undo) sit behind one line at the
// bottom. Nothing else competes for attention.
//
// THE LIST DOES NOT MOVE UNDER THE FINGER (Junid, 6 Dec 2026) — PRESENTATION
// ONLY. The order the lines are DRAWN in is frozen while the list is shown
// (shared/useStableList.js); `pick` and every sort that decides work are
// untouched. A line that leaves `pick` (sent, Out of Stock, or closed
// elsewhere) stays where it was, greyed and switched off, with a short label
// ("Sent ✓", "Out of stock ✓") — and, for a sale line, the Undo it already had
// in "Completed today". New lines that would land above wait behind a floating
// "N new, tap to show" bar. Leaving the Source tab (KeepAlivePanes says so)
// drops the greyed lines. Late-loading pieces (the result line, the supply
// panel's stepper and note, the status line) keep a fixed space.
//
// STOCK SEMANTICS ARE UNCHANGED per origin — only the presentation unified:
//   • request rows: counted Central stock → transfer_out central→dest, reason
//     `${dest}_auto_refill`; zero at Central → received into dest only, reason
//     `${dest}_refill_uncounted`; movementId `rrf_{requestId}` (idempotent);
//     stale-qty clamp against the live request before every send. Out of
//     Stock cancels WITHOUT a cancelReason — the engine's human-rejection
//     shape (cooldown + confirmed-out learning).
//   • sale rows: the Source Transfer & Fulfil precedent (#209) — pick a supply
//     warehouse, counted → transfer_out with allowNegative (reason
//     source_refill), never-counted → received (source_uncounted_send),
//     movementId `{seed}_{alreadySent}` with the twin-safe legacy-id dedupe.
//     Out of Stock writes the same response record it always has.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useStableList } from "../shared/useStableList";
import { StableRow, NewRowsBar } from "../shared/StableRow";
import { usePaneShown } from "../shared/KeepAlivePanes";
import { ref, update, get, runTransaction, serverTimestamp } from "firebase/database";
import { database, auth } from "../../firebase";
import { useRefillRequests, useStockCells, useEngineOpen, useEngineConfig, useStockHoldConfig } from "./useStock";
import { usePermissions } from "../PermissionsContext";
import { applyMovement } from "./applyMovement";
import { GRAY, GREEN, RED, AMBER, BLUE, FONT, bGreen } from "./ui";
import { serverNowIso, serverNowMs } from "../../utils/serverTime";
import { formatDuration, refillAgeTone } from "../../utils/duration";
import { partitionSatisfied, lockedRefillIds } from "./refillSatisfied";
import { parseReleaseTimes, partitionReleased, nextReleaseMs, saTimeLabel, releaseEarlyPatch } from "./releaseWindows";
import { queueStatusLine, sortQueueRows, groupRowsByProduct } from "./refillQueueCore";
import { warehouseLocations, wallAllowedLocations, labelFor, IN_TRANSIT } from "./locations";
import { stockCellPath, stockSizeKey } from "../../utils/sizeKey";
import { checkSourceMovementDuplicate } from "./sourceMovementDedupe";
import { sizeRank } from "./hubSizeRank";
// COUNT-INTEGRITY HOLD LANE (owner spec 2026-08-12): when the RTDB switch is
// on, a cross-building fulfil parks its destination credit at stock/in_transit
// and files a held line under its release-window SHIPMENT; the owner's release
// card lands the credit when the physical box arrives. Staff see NOTHING new —
// same buttons, same toasts, same request lifecycle.
import { holdActive, shipmentIdFor } from "./stockHoldCore";
import { recordHeldLine } from "./stockHoldStore";
import { canFulfilCard } from "../../utils/productIdentity";
import { SizeTag } from "../SizeTag";
import { CENTRAL_DECLINED_REASON, isFirstBatchShopLeg, sourceQueueLists, transferCoveredQty } from "./firstBatchCore";
import { notePendingUpdate } from "../../offline/pendingWrites";
import { refusalTxn, trancheMovementId, sendInFlight } from "./refusalGuard";
import { deviceStamp, stampAt, stampPatch, stampTxn } from "../../device/deviceStamp";
import { countReject, thisDevicePaused } from "../../device/rejectCount";
import { PAUSED_MESSAGE } from "../../device/deviceRejects";
import { claimPickTxn, releasePickTxn, newPickToken, pickInProgress } from "./pickMarker";
import { nameOf, isStore } from "./sectionRouting";
import { capSaleRowsToPolicy, policyKeepFor } from "./saleRowPolicyCap";
import { useExplicitTargetRows } from "./useExplicitTargetRows";
import { SALE_RAISED_REQUESTS } from "../../config/saleRaisedRequests";
import { setUpdateBusy } from "../../update/updateChecker";

const SOURCE_LOC = "central";

// ── SEND IN THE BACKGROUND (S25-FASTSAVE, Junid 5 Dec 2026: "every action must
// feel instant … never while staff wait") ───────────────────────────────────
// Send used to keep the panel open for the whole write — the live read, the
// claim, the stock movement, the request update: 3.6-7 s a line on 5 Dec. The
// SAME fulfil code runs now, unchanged (same claim, same movement ids, same
// writes, same order), but the panel closes on tap, the line says "Sending…"
// and stays locked until its own write ends, and the next line can be sent at
// once. Lines are independent requests, each with its own claim; the same line
// can never be sent twice from here (it is locked while sending).
// The count is module-level, not component state: leaving the screen while a
// send is on the wire must still hold off the automatic app reload
// (updateChecker) until the write has finished.
// The SET of lines on the wire is module-level too (Sonnet review, #1122):
// checked and filled synchronously on tap, so a double tap inside one render,
// or leaving and coming back mid-send, can never start the same line twice.
const linesSending = new Set();
// Whichever Refill Queue is mounted when a send ends hears about it — it may
// not be the one that started it (left and came back mid-send).
const sendListeners = new Set();
// The last finished send's message per line, for a queue that subscribes
// after the send ended (mounted mid-send, finished before its effect ran).
const finishedMsgs = new Map();
export const _finishedMsgsForTests = finishedMsgs;
const noteSend = (key, on, resultMsg = null) => {
  if (on) { linesSending.add(key); finishedMsgs.delete(key); }
  else { linesSending.delete(key); finishedMsgs.set(key, resultMsg); }
  setUpdateBusy("refill-send", linesSending.size > 0);
  if (!on) for (const fn of sendListeners) { try { fn(key, resultMsg); } catch { /* one queue's state must not stop another's */ } }
};
export const _linesSendingForTests = linesSending;
export const NOT_SENT = "Not sent: ";
export const FINISH_IT = "Tap Send again to finish: ";
export const SENDING_MSG = "Sending…";
// A finished background send's message for the line: a refusal or failure
// reads as such (red); a success keeps fulfil's own "✓" message. "Sent, but
// …" means the stock moved and the request bookkeeping did not: the line is
// still open and the next Send finishes it without moving stock twice.
export function sendResultMsg(res) {
  if (res && res.ok) return null;
  const why = (res && res.reason) || "Transfer failed — retry.";
  if (why.startsWith(NOT_SENT) || why.startsWith(FINISH_IT)) return why;
  return why.startsWith("Sent, but") ? `${FINISH_IT}${why}` : `${NOT_SENT}${why}`;
}
export const isProblemMsg = (msg) => typeof msg === "string" && (msg.includes("failed") || msg.startsWith(NOT_SENT) || msg.startsWith(FINISH_IT));
// Destinations this queue serves: the three hubs, and — first batch direct to
// shop (2026-09-17) — the two shops whose Solve raises a request from Central.
const HUB_LABEL = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3", trophy: "Trophy", "marathon-pe": "Marathon PE" };
// The SHOP destinations. A shop's ordinary refills come from Hub 2 (the
// engine's route), and those requests are Hub 2's work, not Central's: this
// queue — whose Fulfil moves stock OUT OF CENTRAL — must list, for a shop,
// ONLY the first-batch legs the Solve raised from Central
// (isFirstBatchShopLeg). Incident 2026-09-17: mounted with dest = a shop and
// filtered by requestingLocation alone, the Trophy/Marathon tabs listed the
// engine's entire hub2→shop backlog (225 rows, 142 products all stocked at
// Hub 2) as Central's picking list. Nothing was fulfilled from them; one tap
// would have moved a Central unit for a request Hub 2 was meant to send.
// EVERY STORE THE REGISTRY KNOWS, not a list of two: a shop missing from this
// set and mounted as `dest` would list its whole hub→shop backlog as
// Central's pick list (the 2026-09-17 incident shape). `has` is all the
// callers use.
const SHOP_DESTS = { has: (loc) => isStore(loc) };
// Sale-row ledger reasons — the Source Transfer & Fulfil contract (#209).
const SOURCE_REFILL_REASON = "source_refill";
const SOURCE_UNCOUNTED_REASON = "source_uncounted_send";

const TONE_COLOR = { normal: GRAY, amber: AMBER, red: RED };
const parseMs = (iso) => Date.parse(iso || "");
const fmtSaDateTime = (iso) => {
  const t = parseMs(iso);
  if (!Number.isFinite(t)) return "—";
  return new Date(t).toLocaleString("en-GB", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

// Live-ticking server-corrected "now", once a minute for the whole queue.
function useNowMinute() {
  const [now, setNow] = useState(() => serverNowMs());
  useEffect(() => {
    const id = setInterval(() => setNow(serverNowMs()), 60000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function AgePill({ elapsedMs, raisedIso }) {
  const tone = refillAgeTone(elapsedMs);
  const color = TONE_COLOR[tone];
  return (
    <span title={raisedIso ? `raised ${fmtSaDateTime(raisedIso)}` : undefined}
          style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, fontWeight: 700,
                   color, border: `1px solid ${color}55`, background: `${color}14`, borderRadius: 999, padding: "3px 9px",
                   fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>
      {tone === "red" && <span aria-hidden>●</span>}
      waiting {formatDuration(elapsedMs)}
    </span>
  );
}

function Photo({ url, photo }) {
  if (url) return <img src={url} alt="" style={{ width: 48, height: 48, borderRadius: 10, objectFit: "cover", flexShrink: 0 }} />;
  return (
    <span style={{ width: 48, height: 48, borderRadius: 10, background: "rgba(255,255,255,.06)", display: "inline-flex",
                   alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>{photo || ""}</span>
  );
}

// The one card surface — the app's navy card idiom (home page / hub cards).
const CARD = {
  background: "rgba(4,5,10,1)",
  border: "1px solid rgba(60,110,255,.45)",
  borderRadius: 14,
  padding: 14,
  boxShadow: "0 0 10px rgba(60,110,255,.12)",
  fontFamily: FONT,
};
const BTN = {
  flex: 1, minHeight: 44, padding: "10px 12px", borderRadius: 10, cursor: "pointer",
  fontWeight: 700, fontSize: 13, fontFamily: FONT,
  display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
};
const BTN_NEUTRAL = { ...BTN, border: "1px solid rgba(255,255,255,.12)", background: "rgba(255,255,255,.03)", color: "rgba(255,255,255,.75)" };

// ─── THE SHARED SUPPLY PANEL ─────────────────────────────────────────────────
// One inline panel for every row: supply chips with live counted quantity, a
// stepper when more than one unit is open, one confirm. `capFor(avail)` and
// `uncountedWhen(avail)` carry the per-origin stock semantics (documented in
// the header) without changing what the runner sees.
function SupplyPanel({ sources, productId, size, destLabel, wantQty = 1, capFor, uncountedWhen, locationsReg,
                       onConfirm, onCancel, onWithoutTransfer }) {
  const [avail, setAvail] = useState(null);   // { locId: qty | null } — null = never counted
  const [pick, setPick] = useState(sources.length === 1 ? sources[0].id : null);
  // Default to the FULL open quantity (clamped by the cap once counts load) —
  // the same default the old fulfil panel had; sending everything asked is the
  // common case and one fewer tap.
  const [qty, setQty] = useState(Math.max(1, wantQty));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  // Keyed by ids, not array identity — the caller rebuilds `sources` per
  // render, and refetching one cell per parent re-render would be waste.
  const sourcesKey = sources.map((l) => l.id).join(",");
  useEffect(() => {
    let dead = false;
    (async () => {
      const out = {};
      for (const l of sources) {
        try {
          const snap = await get(ref(database, stockCellPath(l.id, productId, size)));
          const cell = snap.val();
          out[l.id] = cell && typeof cell.qty === "number" ? cell.qty : null;
        } catch { out[l.id] = null; }
      }
      if (dead) return;
      setAvail(out);
      setPick((p) => {
        if (p) return p;
        const best = sources.slice().sort((a, b) => (out[b.id] ?? -1) - (out[a.id] ?? -1))[0];
        return best ? best.id : null;
      });
    })();
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, size, sourcesKey]);

  const pickedAvail = pick && avail ? avail[pick] : undefined;
  const cap = Math.max(1, capFor(pickedAvail));
  const q = Math.max(1, Math.min(Math.round(qty) || 1, cap));
  const willNotDeduct = pick != null && avail != null && uncountedWhen(pickedAvail);

  const confirm = async () => {
    if (!pick || busy) return;
    setBusy(true); setErr(null);
    // finally, not tail: a rejection from onConfirm must never wedge the panel
    // at "Transferring…" with the button dead (CodeRabbit, PR #337).
    try {
      const res = await onConfirm(pick, q, pickedAvail);
      if (res && !res.ok) setErr(res.reason || "Transfer failed — retry.");
    } catch (e) {
      setErr(String(e?.message || e) || "Transfer failed — retry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ marginTop: 10, borderTop: "1px solid rgba(60,110,255,.15)", paddingTop: 10 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: ".8px", color: "rgba(255,255,255,.45)", marginBottom: 7 }}>SUPPLY FROM</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
        {sources.map((l) => {
          const a = avail ? avail[l.id] : undefined;
          const active = pick === l.id;
          return (
            <button key={l.id} onClick={() => setPick(l.id)} disabled={busy}
                    style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 40, padding: "7px 10px", borderRadius: 10,
                             border: active ? "1px solid rgba(60,110,255,.7)" : "1px solid rgba(255,255,255,.1)",
                             background: active ? "rgba(60,110,255,.16)" : "rgba(255,255,255,.03)",
                             color: active ? "#6A9FFF" : "rgba(255,255,255,.65)", fontWeight: 700, fontSize: 11, cursor: "pointer", fontFamily: FONT }}>
              {l.label || labelFor(l.id, locationsReg)}
              <span style={{ fontSize: 10, fontWeight: 600, color: a == null ? "rgba(255,255,255,.35)" : (a > 0 ? GREEN : RED) }}>
                {avail == null ? "…" : (a == null ? "uncounted" : a)}
              </span>
            </button>
          );
        })}
      </div>
      {/* Fixed space from the first paint (Junid, 6 Dec 2026): the counts load after the panel opens, and the
          note / stepper appearing then would push Transfer & Fulfil down under the finger. */}
      <div aria-hidden={!willNotDeduct} style={{ fontSize: 10, color: "rgba(255,255,255,.4)", marginBottom: 8, minHeight: 14, visibility: willNotDeduct ? "visible" : "hidden" }}>
        {willNotDeduct ? <>Not counted at {labelFor(pick, locationsReg)} — units will be added to {destLabel} only.</> : null}
      </div>
      {(cap > 1 || wantQty > 1) && (
        <div aria-hidden={!(cap > 1)} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, visibility: cap > 1 ? "visible" : "hidden" }}>
          <span style={{ fontSize: 11, color: "rgba(255,255,255,.55)", fontWeight: 600 }}>Quantity</span>
          <button onClick={() => setQty(q - 1)} disabled={busy}
                  style={{ width: 34, height: 34, borderRadius: 8, border: "1px solid rgba(255,255,255,.14)", background: "rgba(255,255,255,.04)", color: "#fff", fontWeight: 800, cursor: "pointer" }}>−</button>
          <span style={{ minWidth: 24, textAlign: "center", fontWeight: 800, color: "#fff", fontSize: 15 }}>{q}</span>
          <button onClick={() => setQty(q + 1)} disabled={busy}
                  style={{ width: 34, height: 34, borderRadius: 8, border: "1px solid rgba(255,255,255,.14)", background: "rgba(255,255,255,.04)", color: "#fff", fontWeight: 800, cursor: "pointer" }}>+</button>
          <span style={{ fontSize: 10, color: "rgba(255,255,255,.35)" }}>of {cap} open</span>
        </div>
      )}
      {err && <div style={{ fontSize: 11, color: RED, marginBottom: 8 }}>{err}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={confirm} disabled={busy || !pick} style={{ ...bGreen, flex: 1, minHeight: 44, opacity: busy || !pick ? 0.6 : 1 }}>
          {busy ? "Transferring…" : "Transfer & Fulfil"}
        </button>
        <button onClick={onCancel} disabled={busy} style={{ ...BTN_NEUTRAL, flex: "0 0 auto" }}>Cancel</button>
      </div>
      {onWithoutTransfer && (
        <button onClick={onWithoutTransfer} disabled={busy}
                style={{ marginTop: 8, width: "100%", padding: 7, borderRadius: 8, border: "none", background: "transparent", color: "rgba(255,255,255,.35)", fontSize: 10, fontWeight: 600, cursor: "pointer", textDecoration: "underline" }}>
          Complete without stock transfer
        </button>
      )}
    </div>
  );
}

// ─── ONE CARD PER PRODUCT, EVERY SIZE INSIDE (owner correction 2026-08-08) ───
// The first cut rendered one box per (product, size) — five boxes for five
// sizes of one shoe. Corrected: all sizes of one product combine into ONE
// card, and each size keeps its own line with its own Fulfil / Out of Stock.
// A partial send DEDUCTS from the line — ask ×2, send 1 → ×1 stays on the
// list. The worked example still holds: Adi 2000 size 5 (sale) and size 7
// (hold) are two identical lines inside the same card, nothing marking either.
// The two actions may give up width (and truncate their label) rather than
// push each other off the card — side by side even at 200% text zoom on a
// narrow phone (CodeRabbit, PR #677).
const SHRINKABLE = { flex: "0 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
function SizeLine({ row, remaining, canAct, busy, msg, fulfilOpen, onToggleFulfil, onOutOfStock, panel }) {
  // Both origins carry accumulated progress now: a sale row's progress leaf,
  // a request row's sentQty tranches (CodeRabbit, PR #338).
  const sent = row.sent || 0;
  return (
    <div data-size={row.size} data-origin={row.origin} data-row={row.rowKey}
         style={{ borderTop: "1px solid rgba(255,255,255,.06)", marginTop: 10, paddingTop: 10,
                  opacity: busy ? 0.6 : 1, transition: "opacity 120ms ease" }}>
      {/* ONE ROW, ALWAYS: size + count on the left, Fulfil and Out of Stock
          side by side on the right. The row never wraps — the left side
          shrinks (and truncates) instead, so Out of Stock can never fall to a
          line of its own under Fulfil on a phone. */}
      <div data-line-actions style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "nowrap" }}>
        <span style={{ display: "inline-flex", alignItems: "baseline", gap: 7, minWidth: 0, flex: "1 1 auto", overflow: "hidden", whiteSpace: "nowrap" }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}><SizeTag size={row.size} /></span>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: BLUE, fontVariantNumeric: "tabular-nums" }}>×{remaining}</span>
          {sent > 0 && <span style={{ fontSize: 11, color: GRAY }}>· {sent} sent</span>}
          {row.policyCap && <span data-policy-cap style={{ fontSize: 11, color: GRAY }}>· keeps {row.policyCap.keep}</span>}
          {row.webRef && <span data-web-ref style={{ fontSize: 10, fontWeight: 800, letterSpacing: ".08em", color: "#4ACA7A", border: "1px solid rgba(74,202,122,.45)", borderRadius: 999, padding: "1px 7px" }}>WEBSITE · {row.webRef}</span>}
        </span>
        <button disabled={busy} onClick={onToggleFulfil}
                style={{ ...BTN, ...SHRINKABLE, padding: "10px 16px",
                         border: fulfilOpen ? "1px solid rgba(74,222,128,.5)" : "1px solid rgba(255,255,255,.12)",
                         background: fulfilOpen ? "rgba(74,222,128,.08)" : "rgba(255,255,255,.03)",
                         color: fulfilOpen ? GREEN : "rgba(255,255,255,.8)" }}>
          {canAct ? "Fulfil" : "Available"}
        </button>
        <button disabled={busy} onClick={onOutOfStock} style={{ ...BTN_NEUTRAL, ...SHRINKABLE, padding: "10px 14px", color: "rgba(255,255,255,.55)" }}>
          Out of Stock
        </button>
      </div>
      {fulfilOpen && canAct && panel}
      {/* The result line has its own space from the first paint: "Sending…" / "✓" appearing never pushes the cards below. */}
      <div data-line-msg style={{ color: isProblemMsg(msg) ? RED : (msg === SENDING_MSG ? GRAY : GREEN), fontSize: 12, fontWeight: 600, marginTop: 4, minHeight: 16, lineHeight: "16px" }}>{msg || null}</div>
    </div>
  );
}

/**
 * `saleRows` / `completedSale` and the sale callbacks come from SourceView
 * (sale-driven feed): `onSaleResponse(row, "available"|"out_of_stock")` writes
 * the response record, `onSaleProgress(row, newSent, complete, meta)` the
 * partial-fulfil leaf, `onSaleUndo(cell)` clears a response. The Health
 * dashboard mounts this with none of them and gets the request-only list.
 * `lineFilter` is the Hub 2 SNEAKERS / CLOTHING toggle — a filter over the one
 * list, never a second list.
 */
// Units of a request covered by in-transit manual transfers (S66).
const transferCovered = (r) => transferCoveredQty(r);

export default function RefillQueue({ products = [], dest = "hub2", lineFilter = null,
                                      saleRows = [], completedSale = [],
                                      onSaleResponse = null, onSaleProgress = null, onSaleUndo = null,
                                      fulfilCtx = null, listKey = null,
                                      // S66: an extra row predicate (IntakeShopLanes lists intake rows only). null → unchanged.
                                      requestFilter = null }) {
  const DEST_LOC = dest;
  const destLabel = HUB_LABEL[dest] || nameOf(dest);
  const { permRecord, isSuperAdmin } = usePermissions();
  const actorRole = isSuperAdmin ? "admin" : (permRecord?.stockRole || null);
  const canTransfer = ["store", "warehouse", "admin"].includes(actorRole);

  const allRequests = useRefillRequests();
  const destCells = useStockCells(DEST_LOC);
  const engineOpen = useEngineOpen();
  const lockedIds = useMemo(() => lockedRefillIds(engineOpen), [engineOpen]);
  const now = useNowMinute();
  const engineConfig = useEngineConfig();
  const rawReleaseWindows = engineConfig?.releaseWindows;
  const windows = useMemo(() => parseReleaseTimes(rawReleaseWindows), [rawReleaseWindows]);
  // The held-credit switch (stockHoldCore.holdActive: RTDB enabled + windows
  // live + the leg crosses buildings). Read live so flipping the kill switch
  // takes effect on the NEXT fulfil, no reload.
  const stockHoldConfig = useStockHoldConfig();

  const [openRow, setOpenRow] = useState(null);      // rowKey with the fulfil panel open
  const [busyRow, setBusyRow] = useState(null);
  // Lines whose send is running in the background (see SEND IN THE BACKGROUND).
  // Seeded from the module set: a remount mid-send shows the line still locked.
  const [sending, setSending] = useState(() => new Set(linesSending));
  // Lines whose background send ENDED WELL on this screen (display only): a sale line that then leaves says
  // "Sent ✓" rather than "Fulfilled ✓". Set only on success; cleared when that line's Undo is tapped.
  const acted = useRef(new Map());
  useEffect(() => {
    const onEnd = (key, resultMsg) => {
      if (!resultMsg) acted.current.set(key, "Sent ✓");
      setSending((s) => { if (!s.has(key)) return s; const n = new Set(s); n.delete(key); return n; });
      setMsg((m) => (resultMsg ? { ...m, [key]: resultMsg } : (m[key] === SENDING_MSG ? { ...m, [key]: "Sent ✓" } : m)));
    };
    sendListeners.add(onEnd);
    // A send that ended between this queue's first render and now: catch up.
    // (`sending` here is the first render's, seeded from linesSending.)
    for (const k of sending) if (!linesSending.has(k)) onEnd(k, finishedMsgs.get(k) ?? null);
    return () => { sendListeners.delete(onEnd); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- subscribe once; the catch-up reads the first render's seed
  const [msg, setMsg] = useState(() => Object.fromEntries([...linesSending].map((k) => [k, SENDING_MSG])));   // rowKey → result line (a line still sending says so after a remount)
  const [detailOpen, setDetailOpen] = useState(false);
  const [completedOpen, setCompletedOpen] = useState(false);
  const [releasingId, setReleasingId] = useState(null);
  const [releaseErr, setReleaseErr] = useState(null);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  // (Parked source-gate needs were briefly rendered here, 2026-08-25 afternoon,
  // and REMOVED the same evening by owner order: this queue's waiting detail
  // means "what the 06:00/14:00 release will hand you" and nothing else.
  // Needs the source cannot fill stay where they always lived — Health's
  // Awaiting Transfer / Waiting for Supplier cards.)

  // Request rows for this destination, one row per request (per size already).
  const requestRows = useMemo(() => {
    // A shop tab is Central's list of the shop's FIRST-BATCH legs only — never
    // the engine's hub2→shop rows (see SHOP_DESTS). The SAME predicate the
    // Source badges count (firstBatchCore.sourceQueueLists).
    let mine = allRequests.filter((r) => r.requestingLocation === DEST_LOC && sourceQueueLists(r, SHOP_DESTS));
    // S66 (Junid, 10 Dec 2026): a hand move out of Central that is still in
    // transit COVERS the request (functions/lib/manual-transfer-clear.cjs) —
    // it stays open for the engine, but what is covered is not Source's work.
    mine = mine.filter((r) => transferCovered(r) < (Number(r.qty) || 1));
    if (requestFilter) mine = mine.filter(requestFilter);
    if (lineFilter) mine = mine.filter((r) => lineFilter(byId.get(r.productId), r.size));
    return mine.map((r) => {
      const p = byId.get(r.productId);
      return {
        origin: "request", rowKey: `req:${r.id}`, id: r.id,
        productId: r.productId, productName: p?.name || r.productId,
        photoUrl: p?.photoUrl || null, photo: "",
        size: String(r.size), qty: Math.max((r.qty || 1) - transferCovered(r), 1), sent: Number(r.sentQty) || 0,
        createdAt: r.createdAt, createdMs: parseMs(r.createdAt),
        earlyRelease: r.earlyRelease, shadow: !!r.shadow, _r: r,
        // A website-order escalation (docs/ONLINE-ORDERS.md § Escalation):
        // the customer's parcel waits on this one, so the row says whose.
        webRef: typeof r.onlineRef === "string" ? r.onlineRef : null,
        // NO SHOP NAME (owner order 2026-10-03). A pass-through request is
        // raised at a hub FOR the shops it feeds (r.forDests — the engine
        // reconciles the leg against their need), but Central's packers read
        // "for Marathon PE" as "send this box to Marathon PE", and did: the
        // box skipped the hub the system had credited. Every line on a hub's
        // list goes to THAT HUB, so none names a shop. forDests stays on the
        // record for the engine; nothing here renders it.
      };
    });
  }, [allRequests, DEST_LOC, lineFilter, requestFilter, byId]);

  // SALE ROWS NEVER ASK PAST JUNID'S POLICY (saleRowPolicyCap.js — the 23 Oct
  // ×3 incident). A footwear cell's sale rows may together ask only for
  // keep − on hand − open requests; the rest is trimmed, and a row with no
  // room left moves to the "already covered" detail with its evidence.
  const salePids = useMemo(() => [...new Set(saleRows.map((r) => r.productId).filter(Boolean))].sort(), [saleRows]);
  const explicitRows = useExplicitTargetRows(DEST_LOC, salePids);
  const cappedSale = useMemo(() => {
    const ctx = { config: engineConfig || {}, productsById: byId, destCells, explicitRows };
    return capSaleRowsToPolicy(saleRows, {
      requests: requestRows.filter((r) => !r.shadow),
      destCells,
      // Explicit row not read yet → the group policy alone (explicitRows has
      // no entry, so resolveTarget falls through to it), never uncapped.
      keepFor: (pid, size) => policyKeepFor(ctx, DEST_LOC, pid, size),
      // Junid, 24 Oct: requests come only from the scan versus policy — a
      // policy cell's sale rows are never work here.
      scanOnly: true,
      // Junid, 24 Oct: sale-raised requests are OFF — no sale row is work,
      // policy or not (config/saleRaisedRequests.js).
      salesRaiseNothing: !SALE_RAISED_REQUESTS,
    });
  }, [saleRows, requestRows, engineConfig, byId, destCells, explicitRows, DEST_LOC]);

  // Gate EVERYTHING through the release windows — request rows and sale rows in
  // one partition, then the destination-shelf "already covered" split on the
  // released request rows only (a sale cell has no lock semantics).
  const { pick, waiting, covered, shadows } = useMemo(() => {
    const real = requestRows.filter((r) => !r.shadow);
    const shadows = requestRows.filter((r) => r.shadow);
    const gate = partitionReleased([...real, ...cappedSale.rows], now, windows);
    const releasedReq = gate.released.filter((r) => r.origin === "request");
    const releasedSale = gate.released.filter((r) => r.origin === "sale");
    const split = partitionSatisfied(releasedReq.map((r) => r._r), destCells, lockedIds);
    const okIds = new Set(split.actionable.map((r) => r.id));
    return {
      pick: sortQueueRows([...releasedReq.filter((r) => okIds.has(r.id)), ...releasedSale]),
      waiting: sortQueueRows(gate.waiting),
      covered: split.covered,
      shadows,
    };
  }, [requestRows, cappedSale, now, windows, destCells, lockedIds]);

  // ── REQUEST-ROW ACTIONS — movement shapes unchanged (see header) ───────────
  // PARTIAL FULFILMENT (owner correction 2026-08-08): sending fewer units than
  // asked no longer closes the request — the sent tranche is deducted (qty
  // becomes the remainder, sentQty accumulates) and the line stays on the list
  // with the rest. Each tranche gets its own idempotent movement id: the FIRST
  // keeps the historic bare `rrf_{id}` (byte-identical to every movement ever
  // written by this queue), later tranches suffix the units already sent —
  // the same `${seed}_${alreadySent}` idiom the Source panel has always used.
  // History accumulates them per link.refillId (mergeRows), so the fulfilled
  // row reports the true total.
  const fulfilRequest = async (row, qty, avail) => {
    // A phone Junid has quarantined sends nothing (src/device/deviceRejects.js).
    if (await thisDevicePaused()) return { ok: false, reason: PAUSED_MESSAGE };
    const r = row._r;
    let q = qty, liveQty = r.qty || 1, already = 0;
    // The live read is LOAD-BEARING for tranches and must not be skipped on
    // failure: proceeding with already=0 would rebuild tranche one's movement
    // id, applyMovement would swallow the send as a duplicate, and the request
    // could be marked fulfilled with units never moved (CodeRabbit, PR #338).
    try {
      const live = (await get(ref(database, `refill_requests/${r.id}`))).val();
      if (!live || live.status !== "open") return { ok: false, reason: "Request already resolved — it will leave the list on its own." };
      if (typeof live.qty === "number") liveQty = live.qty;
      already = Number(live.sentQty) || 0;
      if (q > liveQty) q = liveQty;
      if (q <= 0) return { ok: false, reason: "Nothing left to send on this request." };
    } catch { return { ok: false, reason: "Couldn't read the live request — check your connection and retry. Nothing was sent." }; }
    const counted = (Number(avail) || 0) > 0;
    const mvId = already === 0 ? `rrf_${r.id}` : `rrf_${r.id}_${already}`;
    // HOLD LANE: on, and this leg physically crosses buildings → the credit
    // parks at in_transit and the release card lands it when the box arrives.
    // The movement id is UNCHANGED, so a retry that races a config flip stays
    // idempotent; where the units actually went is read back off the recorded
    // movement (`to`), never re-guessed.
    const hold = holdActive({ config: stockHoldConfig, windows, from: SOURCE_LOC, to: DEST_LOC });
    const creditTo = hold ? IN_TRANSIT : DEST_LOC;
    let wentToTransit = hold;
    // Credit what ACTUALLY moved (the sourceMovementDedupe idiom): if this
    // tranche id already carries a recorded movement — a retry after a failed
    // bookkeeping write — do not re-send; credit the recorded quantity, which
    // may be smaller than the pick, so the remainder stays open instead of
    // being closed over units that never shipped.
    let appliedQty = q;
    let res;
    try {
      const prior = (await get(ref(database, `stock_movements/${mvId}`))).val();
      if (prior) {
        appliedQty = Math.min(Number(prior.qty) || 0, liveQty);
        if (appliedQty <= 0) return { ok: false, reason: "A previous send under this id couldn't be verified — retry." };
        res = { ok: true, idempotent: true };
        wentToTransit = prior.to === IN_TRANSIT;
      } else res = null;
    } catch { res = null; }
    // CLAIM BEFORE MOVING (2026-10-03, pickMarker.js). applyMovement and the
    // sentQty / fulfilled write below are two writes; the refill scan could
    // land between them and close, resize or withdraw a request whose units
    // had already left. The claim — a transaction on the request itself,
    // server-stamped — lands FIRST, and every server close, resize and
    // withdrawal refuses a request carrying a fresh one. Cleared in the same
    // write as sentQty / fulfilled. Only when a movement is about to be
    // written: an idempotent replay moves nothing.
    let claimed = false;
    const token = newPickToken();
    // Releasing OUR claim when nothing moved: only while it still carries this
    // attempt's token. Best effort — a stale claim stops blocking on its own
    // after PICK_MARKER_TTL_MS.
    const releaseClaim = async () => {
      if (!claimed) return;
      try { await runTransaction(ref(database, `refill_requests/${r.id}/picking`), (cur) => releasePickTxn(cur, token)); }
      catch { /* the TTL releases it */ }
    };
    {
      // Claimed on every path — an idempotent REPLAY too (a retry after the
      // movement landed but its bookkeeping failed): that retry writes sentQty
      // / fulfilled as well, and may take over its OWN tranche's claim, since
      // the movement under this id already exists (Fable review, PR #677).
      let claimedRow = null;
      try {
        const c = await runTransaction(ref(database, `refill_requests/${r.id}`),
          (cur) => claimPickTxn(cur, { nowMs: serverNowMs(), stamp: serverTimestamp(), by: auth.currentUser?.uid || null, token, replayOf: res ? mvId : null, movementId: mvId }));   // a claim, not a movement (the gate test counts movement shapes)
        claimedRow = c.committed ? c.snapshot.val() : null;
        claimed = !!(claimedRow && claimedRow.picking && claimedRow.picking.token === token);
      } catch { claimed = false; }
      if (!claimed) return { ok: false, reason: "This line is being picked on another device, or was just resolved — refresh. Nothing was sent." };
      // RE-VALIDATE AGAINST THE CLAIMED ROW (CodeRabbit, PR #677): a scan may
      // have resized it, or another tranche landed, between the read above
      // and the claim. The claimed snapshot is the truth from here on.
      if ((Number(claimedRow.sentQty) || 0) !== already) { await releaseClaim(); return { ok: false, reason: "This line changed while you were picking — refresh. Nothing was sent." }; }
      if (typeof claimedRow.qty === "number") liveQty = claimedRow.qty;
      if (!res) {
        if (q > liveQty) q = liveQty;
        if (q <= 0) { await releaseClaim(); return { ok: false, reason: "Nothing left to send on this request." }; }
        appliedQty = q;
      } else appliedQty = Math.min(appliedQty, liveQty);   // a replay credits what was recorded
    }
    try {
      if (!res) {
        res = await applyMovement(counted ? {
          type: "transfer_out", productId: r.productId, size: r.size, qty: q,
          from: SOURCE_LOC, to: creditTo, actorRole,
          ...(hold ? { transitTo: DEST_LOC } : {}),   // the real destination, for the section wall
          reason: `${DEST_LOC}_auto_refill`,
          movementId: mvId,
          link: { refillId: r.id, ...(hold ? { holdDest: DEST_LOC } : {}) },
        } : {
          type: "received", productId: r.productId, size: r.size, qty: q,
          to: creditTo, actorRole,
          reason: `${DEST_LOC}_refill_uncounted`,
          movementId: mvId,
          link: { refillId: r.id, ...(hold ? { holdDest: DEST_LOC } : {}) },
        });
        // A concurrent send can land between the pre-check and this call;
        // applyMovement then replays idempotently WITHOUT moving stock. Credit
        // the recorded movement, never our own pick (Sonnet review, PR #338).
        if (res.ok && res.idempotent) {
          const recorded = (await get(ref(database, `stock_movements/${mvId}`))).val();
          appliedQty = Math.min(Number(recorded?.qty) || 0, liveQty);
          if (appliedQty <= 0) return { ok: false, reason: "Another device just sent this tranche — refresh before sending more." };
          wentToTransit = recorded?.to === IN_TRANSIT;
        }
      }
    } catch (e) { res = { ok: false, reason: String(e?.message || e) }; }
    if (!res.ok) { await releaseClaim(); return { ok: false, reason: `Transfer failed: ${res.reason || "unknown"} — retry.` }; }
    // The shipment line — what the release card releases and what the engine
    // reads as INBOUND. Written create-once under the movement id BEFORE the
    // request bookkeeping: if it fails, the whole fulfil reports as retryable
    // and the retry replays the movement idempotently. Stock parked with no
    // line would otherwise be invisible to the release card.
    if (wentToTransit) {
      const ship = shipmentIdFor(serverNowMs(), windows);
      if (ship) {
        const filed = await recordHeldLine({
          dest: DEST_LOC, lineId: mvId,
          productId: r.productId, productName: byId.get(r.productId)?.name || r.productId,
          size: r.size, sizeKey: stockSizeKey(r.size), qty: appliedQty,
          refillId: r.id, shipmentId: ship.id, windowLabel: ship.label,
          uncounted: !counted,
        });
        if (!filed.ok) return { ok: false, reason: `Sent, but the shipment line could not be saved (${filed.message || "write failed"}) — retry (stock will not move twice).` };
      }
    }
    const remaining = liveQty - appliedQty;
    if (remaining > 0) {
      // Deduct the sent tranche; the request stays OPEN for the remainder.
      //
      // ENGINE INTERPLAY (Sonnet review, PR #338 — assessed, deliberate): an
      // engine-LOCKED request also carries qty on its /refill_engine/open lock,
      // which this write does not touch (that node is the engine's own; rules
      // are console-managed). The desync is transient and CONVERGENT: the
      // tranche has already landed in /stock at the destination, so the next
      // scan's resize recomputes need = target − destHave = exactly this
      // remainder and writes BOTH nodes to it; if the tranche fully satisfied
      // the target, needGone withdraws the remainder as "no_longer_needed" —
      // the engine's long-standing rule for stock that arrived by any route.
      // Lock-less requests (Missing Sneakers, former holds) have no twin to
      // desync. Watch item recorded in the engine backlog.
      try {
        const partial = {
          [`refill_requests/${r.id}/qty`]: remaining,
          [`refill_requests/${r.id}/sentQty`]: already + appliedQty,
          // The claim ends in the SAME write that records the tranche.
          [`refill_requests/${r.id}/picking`]: null,
          ...stampAt(`refill_requests/${r.id}`, "send-part"),
        };
        await update(ref(database), partial);
        // THE OFFLINE MIRROR — see applyMovement. The person who just pressed
        // Send must see the remaining quantity they created, not the one from
        // before they pressed it. After the write, so it echoes only what RTDB
        // accepted; a no-op with the flag off.
        notePendingUpdate(partial);
      } catch { return { ok: false, reason: "Sent, but updating the remaining quantity failed — retry (stock will not move twice)." }; }
      setMsg((m) => ({ ...m, [row.rowKey]: `${appliedQty} sent → ${destLabel} ✓ · ${remaining} still open` }));
      return { ok: true };
    }
    const fulfilled = {
        [`refill_requests/${r.id}/status`]: "fulfilled",
        [`refill_requests/${r.id}/fulfilledBy`]: { movementId: mvId, qty: appliedQty, ...(already ? { totalQty: already + appliedQty } : {}), ...(counted ? {} : { uncounted: true }) },
        [`refill_requests/${r.id}/resolvedAt`]: serverNowIso(),
        // A withdrawal landing between the re-read and this write must not
        // leave its stale reason on a row now marked fulfilled (Kimi, #332).
        [`refill_requests/${r.id}/cancelReason`]: null,
        [`refill_requests/${r.id}/picking`]: null,             // the claim ends with the fulfil
        ...(auth.currentUser?.uid ? { [`refill_requests/${r.id}/resolvedBy`]: auth.currentUser.uid } : {}),
        ...stampAt(`refill_requests/${r.id}`, "fulfil"),
    };
    try {
      await update(ref(database), fulfilled);
      notePendingUpdate(fulfilled);            // see the partial-send echo above
    } catch { return { ok: false, reason: "Sent, but marking it fulfilled failed — retry (stock will not move twice)." }; }
    setMsg((m) => ({ ...m, [row.rowKey]: `${appliedQty} unit${appliedQty === 1 ? "" : "s"} → ${destLabel} ✓` }));
    return { ok: true };
  };

  // Out of Stock on a request = the human rejection: cancelled with NO
  // cancelReason (the engine reads exactly that shape — cooldown + learning).
  // Written in a TRANSACTION that refuses to touch a request already sent
  // (refusalGuard.js): a stale list can no longer turn a fulfilled request
  // into a refusal. A blocked tap is logged on the request and otherwise
  // silent — the row leaves the list as fulfilled, as it would have anyway.
  const rejectRequest = async (row) => {
    if (busyRow || !canTransfer) return;
    setBusyRow(row.rowKey);
    if (await thisDevicePaused()) {
      setMsg((m) => ({ ...m, [row.rowKey]: PAUSED_MESSAGE }));
      setBusyRow(null);
      return;
    }
    // WHICH PHONE said no (2026-09-25), beside resolvedBy's account: the
    // refusal write-off copies both into its record. Same id the stamp and the
    // Mirror Fleet screen use.
    // …and WHEN, on the server's clock (serverNowMs). Passive: written with
    // every reject whether or not the device gates are on; it never blocks.
    const refusing = deviceStamp();
    const refusingDeviceId = refusing.deviceId || null;
    const fields = {
      ...(refusingDeviceId ? { resolvedDeviceId: refusingDeviceId, resolvedDeviceAtMs: refusing.atMs } : {}),
      status: "cancelled",
      resolvedAt: serverNowIso(),
      rejectedBy: actorRole || "unknown",
      // Clear any stale reason from an earlier lifecycle, mirroring the fulfil
      // path: the engine recognises a HUMAN rejection precisely as "cancelled
      // with NO cancelReason" — a leftover reason would silently skip the
      // cooldown and confirmed-out learning (CodeRabbit, PR #337).
      // EXCEPT a first-batch SHOP leg (2026-09-17): Central's "no" to the
      // shop's batch must not become a rejection at the SHOP's cell, so the
      // reason is stamped HERE, in the same write as the cancel — the trigger
      // stamps it too, but a scan landing between the two writes would have
      // read the bare cancel (Sonnet round 2, PR #607). Hub 2's own leg keeps
      // the human shape: that "no" is the Central-level answer.
      // A DIRECT first batch (a central-fed store — centralFed.js) is the
      // exception to the exception: Central IS that store's real source, so its
      // "no" takes the normal cooldown like any engine row.
      cancelReason: isFirstBatchShopLeg(row._r) && row._r?.createdFrom?.direct !== true ? CENTRAL_DECLINED_REASON : null,
      ...(auth.currentUser?.uid ? { resolvedBy: auth.currentUser.uid } : {}),
    };
    // MID-SEND: Fulfil records the tranche's movement before it marks the
    // request. One single-record read; a movement older than MID_SEND_MS is a
    // stuck send, not one in flight, and does not block (refusalGuard.js). If
    // the read can't be made (offline) the refusal proceeds as it always has
    // and the status guard still applies.
    const listSent = Number(row._r?.sentQty) || 0;
    let sendingAt = null;
    try {
      const mv = (await get(ref(database, `stock_movements/${trancheMovementId(row.id, listSent)}`))).val();
      if (sendInFlight(mv, serverNowMs())) sendingAt = listSent;
    } catch { sendingAt = null; }
    try {
      // applyLocally stays at the SDK default (true), like the update() this
      // replaced: the row leaves the list the instant it is tapped, whatever
      // the connection. The server still decides — a local guess that the
      // server's copy contradicts is rolled back and the body re-runs on truth.
      // The device stamp rides on the record the transaction commits — never
      // on a refusal that was blocked (refusalTxn returned undefined).
      const res = await runTransaction(ref(database, `refill_requests/${row.id}`),
        stampTxn((cur) => refusalTxn(cur, fields, { sendingAt, nowMs: serverNowMs() }), "reject"));
      const live = res?.snapshot?.val?.() ?? null;
      if (res?.committed && live) {
        countReject({ kind: "request", ref: row.id, hub: live.createdFrom?.source || live.source || null, productId: live.productId, size: live.size });
        // see the fulfil echo above — the same paths the old update wrote
        notePendingUpdate(Object.fromEntries(Object.entries(fields).map(([k, v]) => [`refill_requests/${row.id}/${k}`, v])));
      } else if (!res?.committed && live) {
        // BLOCKED: the request was sent, closed or mid-send before this tap
        // landed. Keep a trace on the request (who, when, what it said) and
        // change nothing else.
        const atMs = serverNowMs();
        // Claimed by a picker (pickMarker.js): say so — the line is being sent.
        const midPick = live.status === "open" && pickInProgress(live, atMs);
        console.warn(`Out of Stock on ${row.id} blocked — ${midPick ? "being picked" : sendingAt !== null ? "mid-send" : `already ${live.status || "sent"}`}`);
        if (midPick) setMsg((m) => ({ ...m, [row.rowKey]: "Being picked on another device — Out of Stock not applied." }));
        const { deviceId, personName } = deviceStamp();
        update(ref(database, `refill_requests/${row.id}/blockedRefusals/${atMs}`), {
          atMs, byUid: auth.currentUser?.uid || null, byRole: actorRole || null, deviceId, personName,
          sawStatus: live.status || null, ...(sendingAt !== null ? { midSend: true } : {}), ...(midPick ? { midPick: true } : {}),
        }).catch((e) => console.warn(`blocked-refusal log for ${row.id} failed`, e));
      }
    } catch { setMsg((m) => ({ ...m, [row.rowKey]: "failed — retry" })); }
    setBusyRow(null);
  };

  // ── SALE-ROW ACTIONS — the Source Transfer & Fulfil contract, unchanged ────
  // A sale row's answer (Available without transfer / Out of Stock) is the
  // parent's write — asked the same quarantine question first, and an Out of
  // Stock is counted against this phone like every other reject.
  const saleResponse = async (row, response) => {
    if (await thisDevicePaused()) { setMsg((m) => ({ ...m, [row.rowKey]: PAUSED_MESSAGE })); return; }
    if (response === "out_of_stock") countReject({ kind: "sale", ref: row.rowKey, hub: SOURCE_LOC, productId: row.productId, size: row.size });
    onSaleResponse?.(row, response);
  };

  const fulfilSale = async (row, pickLoc, qty, avail) => {
    if (await thisDevicePaused()) return { ok: false, reason: PAUSED_MESSAGE };
    const counted = typeof avail === "number";
    const mvId = `${row.movementIdSeed}_${row.sent}`;
    // HOLD LANE (same contract as fulfilRequest): a cross-building pick parks
    // the credit at in_transit under its release-window shipment. The pick
    // location decides — an uncounted send has no source leg and is treated as
    // Central's building (that is where the physical box leaves from).
    const hold = holdActive({ config: stockHoldConfig, windows, from: counted ? pickLoc : SOURCE_LOC, to: DEST_LOC });
    const creditTo = hold ? IN_TRANSIT : DEST_LOC;
    let wentToTransit = hold;
    let res, viaLegacy = false, appliedQty = qty;
    try {
      const dup = await checkSourceMovementDuplicate({
        getMovement: async (id) => (await get(ref(database, `stock_movements/${id}`))).val(),
        newId: mvId,
        legacyId: row.legacyMovementIdSeed ? `${row.legacyMovementIdSeed}_${row.sent}` : null,
        productId: row.resolvedId,
      });
      if (dup.duplicate) {
        viaLegacy = dup.viaLegacy;
        appliedQty = dup.appliedQty;
        res = { ok: true, idempotent: true };
        // Where the recorded movement actually put the units decides whether a
        // held line is owed — never the current config, which may have flipped.
        const recorded = (await get(ref(database, `stock_movements/${viaLegacy ? `${row.legacyMovementIdSeed}_${row.sent}` : mvId}`))).val();
        wentToTransit = recorded?.to === IN_TRANSIT;
      } else {
        res = await applyMovement(counted ? {
          type: "transfer_out", productId: row.resolvedId, size: row.size, qty,
          from: pickLoc, to: creditTo, actorRole,
          ...(hold ? { transitTo: DEST_LOC } : {}),   // the real destination, for the section wall
          allowNegative: true,
          reason: SOURCE_REFILL_REASON,
          movementId: mvId, link: { refillId: row.movementIdSeed, ...(hold ? { holdDest: DEST_LOC } : {}) },
        } : {
          type: "received", productId: row.resolvedId, size: row.size, qty,
          to: creditTo, actorRole,
          reason: SOURCE_UNCOUNTED_REASON,
          movementId: mvId, link: { refillId: row.movementIdSeed, ...(hold ? { holdDest: DEST_LOC } : {}) },
        });
      }
    } catch (e) { res = { ok: false, reason: String(e?.message || e) }; }
    if (!res.ok) return { ok: false, reason: `Transfer failed: ${res.reason || "unknown"}. Check your stock access and retry.` };
    if (wentToTransit) {
      const ship = shipmentIdFor(serverNowMs(), windows);
      if (ship) {
        const filed = await recordHeldLine({
          dest: DEST_LOC, lineId: mvId,
          productId: row.resolvedId, productName: row.productName || row.resolvedId,
          size: row.size, sizeKey: stockSizeKey(row.size), qty: appliedQty,
          refillId: row.movementIdSeed, shipmentId: ship.id, windowLabel: ship.label,
          uncounted: !counted,
        });
        if (!filed.ok) return { ok: false, reason: `Sent, but the shipment line could not be saved (${filed.message || "write failed"}) — retry (stock will not move twice).` };
      }
    }
    const newSent = row.sent + appliedQty;
    onSaleProgress?.(row, newSent, newSent >= row.qty, { lastFrom: pickLoc, counted, ...(viaLegacy ? { viaLegacyMovementId: true } : {}) });
    setMsg((m) => ({ ...m, [row.rowKey]: `${appliedQty} unit${appliedQty === 1 ? "" : "s"} → ${destLabel} ✓` }));
    return { ok: true };
  };

  // URGENT OVERRIDE — admin releases ONE request early; reason required,
  // recorded with the uid; the stamp releases the row for everyone.
  const releaseNow = async (row) => {
    if (releasingId || actorRole !== "admin") return;
    const reason = window.prompt("Release this request ahead of the window?\nReason (required — recorded with your account):");
    if (reason == null) return;
    const patch = releaseEarlyPatch({ nowIso: serverNowIso(), uid: auth.currentUser?.uid || null, reason });
    if (!patch) { setReleaseErr("A reason is required — nothing was released."); return; }
    setReleasingId(row.id); setReleaseErr(null);
    try { await update(ref(database, `refill_requests/${row.id}`), stampPatch(patch, "early-release")); }
    catch (e) { setReleaseErr(`Early release failed — ${String(e?.message || e)}`); }
    setReleasingId(null);
  };

  // ── THE ONE STATUS LINE — tap for the waiting/covered detail ───────────────
  const unitsOf = (rows) => rows.reduce((n, r) => n + (Number(r.qty) || 1), 0);
  const statusText = queueStatusLine({
    pickCount: pick.length,
    pickUnits: unitsOf(pick),
    waitingCount: waiting.length,
    waitingUnits: unitsOf(waiting),
    coveredCount: covered.length + cappedSale.covered.length,
    windowsDisabled: windows.disabled,
    nextLabel: windows.disabled ? "" : saTimeLabel(nextReleaseMs(now, windows)),
  });
  const hasDetail = waiting.length > 0 || covered.length > 0 || cappedSale.covered.length > 0;
  const statusLine = (
    <button type="button" onClick={() => hasDetail && setDetailOpen((v) => !v)}
            style={{ display: "block", width: "100%", textAlign: "left", border: "none", background: "transparent",
                     color: GRAY, fontSize: 12.5, fontFamily: FONT, padding: "4px 2px", margin: "0 0 10px",
                     cursor: hasDetail ? "pointer" : "default", lineHeight: 1.5,
                     // ONE line, always (Junid, 6 Dec 2026): a longer status must not wrap and push the list.
                     whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
      {statusText}{hasDetail ? (detailOpen ? " ▴" : " ▾") : ""}
      {releaseErr && <span style={{ color: RED, fontWeight: 600 }}> · {releaseErr}</span>}
    </button>
  );

  const detail = detailOpen && hasDetail && (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, margin: "0 0 12px" }}>
      {/* One card per PRODUCT, its sizes as lines (owner ask 2026-08-25) —
          the same shape the pick list renders, so "Air Jordan 4 · 4 ×1 · 5 ×2"
          is one card, not three. Release now stays PER LINE: early release is
          a per-request act and must never release a sibling size silently. */}
      {groupRowsByProduct(waiting).map((g) => (
        <div key={`wait-${g.key}`} style={{ ...CARD, padding: "9px 12px", opacity: 0.85 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Photo url={g.photoUrl} photo={g.photo} />
            <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.productName}</span>
            {Number.isFinite(g.oldestMs) && g.oldestMs !== Infinity && <AgePill elapsedMs={now - g.oldestMs} raisedIso={g.oldestIso} />}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 6 }}>
            {g.rows.map((row) => (
              <div key={row.rowKey} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ flex: 1, fontSize: 12, color: GRAY }}>size {String(row.size)} ×{row.qty || 1} · raised {fmtSaDateTime(row.createdAt)}{row.webRef && <span data-web-ref style={{ marginLeft: 6, fontSize: 10, fontWeight: 800, color: "#4ACA7A" }}>WEBSITE · {row.webRef}</span>}</span>
                {actorRole === "admin" && row.origin === "request" && (
                  <button onClick={() => releaseNow(row)} disabled={releasingId !== null}
                          style={{ border: "1px solid rgba(74,127,255,.5)", background: "rgba(74,127,255,.12)", color: "#cfe0ff",
                                   borderRadius: 9, minHeight: 34, padding: "5px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer",
                                   opacity: releasingId !== null ? 0.5 : 1, flexShrink: 0, fontFamily: FONT }}>
                    {releasingId === row.id ? "Releasing…" : "Release now"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
      {covered.map((r) => (
        <div key={`cov-${r.id}`} style={{ ...CARD, padding: "9px 12px", opacity: 0.85 }}>
          <span style={{ fontSize: 12, color: GRAY }}>
            <b style={{ color: GREEN }}>Already covered:</b>{" "}
            <b style={{ color: "rgba(255,255,255,.85)" }}>{byId.get(r.productId)?.name || r.productId}</b>{" "}
            size {String(r.size)} — asked ×{r.qty || 1}, {r.onHand} on the shelf at {destLabel}. The engine withdraws it on its next scan.
          </span>
        </div>
      ))}
      {cappedSale.covered.map((r) => (
        <div key={`cov-${r.rowKey}`} data-policy-covered={r.rowKey} style={{ ...CARD, padding: "9px 12px", opacity: 0.85 }}>
          <span style={{ fontSize: 12, color: GRAY }}>
            <b style={{ color: GREEN }}>Already covered:</b>{" "}
            <b style={{ color: "rgba(255,255,255,.85)" }}>{byId.get(r.productId)?.name || r.productName || r.productId}</b>{" "}
            size {String(r.size)} — {r.policyCap.keep == null
              ? `sold ×${r.policyCap.asked}; no policy at ${destLabel}, and only the scan raises requests. Nothing to send from here.`
              : <>{destLabel} keeps {r.policyCap.keep}, has {r.policyCap.onHand} on the shelf
                {r.policyCap.inbound > 0 ? ` and ${r.policyCap.inbound} on the way` : ""}.
                {r.policyCap.scan ? " The hourly scan asks for this size by policy — nothing to send from here." : " Nothing to send."}</>}
          </span>
        </div>
      ))}
    </div>
  );

  // ── CARDS — one per product, its sizes as lines inside ─────────────────────
  const cards = useMemo(() => {
    const byKey = new Map();
    for (const row of pick) {
      const k = row.productId || `name:${row.productName}`;
      if (!byKey.has(k)) byKey.set(k, { key: k, productName: row.productName, photoUrl: row.photoUrl, photo: row.photo, rows: [], oldestMs: Infinity, oldestIso: null });
      const c = byKey.get(k);
      c.rows.push(row);
      if (!c.photoUrl && row.photoUrl) c.photoUrl = row.photoUrl;
      const m = Number.isFinite(row.createdMs) ? row.createdMs : Infinity;
      if (m < c.oldestMs) { c.oldestMs = m; c.oldestIso = row.createdAt; }
    }
    const out = [...byKey.values()];
    for (const c of out) c.rows.sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
    // Longest-waiting product first — a card's age is its OLDEST ask.
    return out.sort((a, b) => a.oldestMs - b.oldestMs);
  }, [pick]);

  // ── THE ORDER AS DRAWN (Junid, 6 Dec 2026) — display only ──────────────────
  // Every line, in the order the cards above would draw it, frozen while this
  // list is on screen. Starts again when the Source tab is left (usePaneShown),
  // the destination changes, or the SNEAKERS / CLOTHING toggle flips (listKey).
  const paneShown = usePaneShown();
  const drawLines = useMemo(() => cards.flatMap((c) => c.rows.map((row) => ({ row, cardKey: c.key }))), [cards]);
  const stable = useStableList(drawLines, { getKey: (l) => l.row.rowKey, resetKey: `${DEST_LOC}|${listKey ?? ""}|${paneShown ? "shown" : "hidden"}` });
  // Consecutive lines of one product make one card (a card's lines stay together: the frozen order was
  // built card by card, and a merge puts a new line beside its product's others).
  const drawCards = useMemo(() => {
    const live = new Map(cards.map((c) => [c.key, c]));
    const out = [];
    for (const r of stable.rows) {
      const last = out[out.length - 1];
      if (last && last.key === r.item.cardKey) { last.lines.push(r); continue; }
      out.push({ key: r.item.cardKey, lines: [r] });
    }
    const seen = new Map();
    return out.map((b) => {
      const n = (seen.get(b.key) || 0) + 1;
      seen.set(b.key, n);
      const c = live.get(b.key);
      const first = b.lines[0].item.row;
      let oldestMs = Infinity, oldestIso = null;
      for (const l of b.lines) { const m = l.item.row.createdMs; if (Number.isFinite(m) && m < oldestMs) { oldestMs = m; oldestIso = l.item.row.createdAt; } }
      return {
        drawKey: n === 1 ? b.key : `${b.key}#${n}`, lines: b.lines,
        productName: c?.productName ?? first.productName, photoUrl: c?.photoUrl ?? first.photoUrl, photo: c?.photo ?? first.photo,
        oldestMs: c ? c.oldestMs : oldestMs, oldestIso: c ? c.oldestIso : oldestIso,
      };
    });
  }, [stable.rows, cards]);
  // A sale line that left the list: its "Completed today" record (the one with the Undo), if there is one.
  const completedFor = (row) => (row.origin === "sale"
    ? completedSale.find((c) => c.date === row.date && c.key === row.key && String(c.size) === String(row.size)) || null
    : null);
  // What a line that left the list says — read from the DATA, never from the tap (a blocked or failed tap, or an
  // Undo, must not leave a wrong label): a request by its own record, a sale line by its Completed-today record.
  const requestById = useMemo(() => new Map(allRequests.map((r) => [r.id, r])), [allRequests]);
  const goneLabel = (row) => {
    if (sending.has(row.rowKey)) return "Sending…";          // until the send has ended
    if (row.origin === "request") {
      const r = requestById.get(row.id);
      if (r?.status === "fulfilled") return "Sent ✓";
      if (r?.status === "cancelled" && r.rejectedBy) return "Out of stock ✓";
      return null;   // withdrawn, resized, closed elsewhere: StableRow's "No longer open"
    }
    const c = completedFor(row);
    if (c) return c.response === "available" ? (acted.current.get(row.rowKey) === "Sent ✓" ? "Sent ✓" : "Fulfilled ✓") : "Out of stock ✓";
    return null;
  };

  const renderSizeLine = (row) => {
    const isReq = row.origin === "request";
    const resolvedId = isReq ? row.productId : (fulfilCtx ? fulfilCtx.resolveId({ productId: row.productId, productName: row.productName }) : null);
    const canAct = isReq ? canTransfer : (!!fulfilCtx && canFulfilCard({ enabled: fulfilCtx.canTransfer, productId: resolvedId }));
    const saleRow = isReq ? null : { ...row, resolvedId };
    // For a request row qty IS the remainder (partial sends deduct it in the
    // DB); a sale row nets its progress leaf locally.
    const remaining = isReq ? (row.qty || 1) : Math.max(1, (row.qty || 1) - (row.sent || 0));
    const sources = isReq
      ? [{ id: SOURCE_LOC, label: "Central" }]
      // Only locations on this destination's side of the section wall (and
      // Central): a pick from the other section is refused by the writer, so
      // it is not offered.
      : wallAllowedLocations(warehouseLocations(fulfilCtx?.locationsReg), DEST_LOC).filter((l) => l.id !== DEST_LOC);
    const panel = (
      <SupplyPanel
        sources={sources}
        productId={resolvedId}
        size={row.size}
        destLabel={destLabel}
        wantQty={remaining}
        locationsReg={fulfilCtx?.locationsReg}
        // Per-origin stock semantics, folded behind the one button (see header).
        capFor={isReq
          ? (avail) => ((Number(avail) || 0) > 0 ? Math.min(remaining, Number(avail)) : remaining)
          : () => remaining}
        uncountedWhen={isReq ? (avail) => !((Number(avail) || 0) > 0) : (avail) => typeof avail !== "number"}
        onConfirm={async (pickLoc, q, avail) => {
          // Background send (see SEND IN THE BACKGROUND): the panel closes now,
          // the line is locked and says "Sending…" until its own write ends.
          const key = row.rowKey;
          if (linesSending.has(key)) return { ok: false, reason: "Already sending this line." };
          noteSend(key, true);                       // synchronous, before any await
          setSending((s) => new Set(s).add(key));
          setMsg((m) => ({ ...m, [key]: SENDING_MSG }));
          setOpenRow(null);
          (async () => {
            let res;
            try {
              res = isReq ? await fulfilRequest(row, q, avail) : await fulfilSale(saleRow, pickLoc, q, avail);
            } catch (e) {
              res = { ok: false, reason: `Transfer failed: ${String(e?.message || e)} — retry.` };
            } finally {
              // Unlocks the line on whichever queue is mounted and shows the
              // result there (on success fulfil already wrote its own "✓";
              // "Sending…" is replaced only if it did not).
              noteSend(key, false, sendResultMsg(res));
            }
          })();
          return { ok: true };
        }}
        onCancel={() => setOpenRow(null)}
        onWithoutTransfer={isReq ? null : () => { setOpenRow(null); saleResponse(row, "available"); }}
      />
    );
    return (
      <SizeLine key={row.rowKey}
        row={row} remaining={remaining}
        canAct={canAct}
        busy={busyRow === row.rowKey || sending.has(row.rowKey) || (isReq && !canTransfer)}
        msg={msg[row.rowKey]}
        fulfilOpen={openRow === row.rowKey && canAct}
        onToggleFulfil={() => {
          if (!canAct) { if (!isReq) saleResponse(row, "available"); return; }
          setOpenRow(openRow === row.rowKey ? null : row.rowKey);
        }}
        onOutOfStock={() => { isReq ? rejectRequest(row) : saleResponse(row, "out_of_stock"); }}
        panel={panel}
      />
    );
  };

  const cardEls = drawCards.map((card) => (
    <div key={card.drawKey} style={CARD}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Photo url={card.photoUrl} photo={card.photo} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, color: "#fff", fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{card.productName}</div>
          <div style={{ fontSize: 11.5, color: GRAY, marginTop: 2 }}>
            {card.lines.length} size{card.lines.length === 1 ? "" : "s"}
          </div>
        </div>
        {Number.isFinite(card.oldestMs) && card.oldestMs !== Infinity && (
          <AgePill elapsedMs={now - card.oldestMs} raisedIso={card.oldestIso} />
        )}
      </div>
      {card.lines.map(({ item, key, gone }) => {
        const row = item.row;
        const c = gone ? completedFor(row) : null;
        return (
          <StableRow key={key} row={{ key, gone, done: gone ? goneLabel(row) : null }} goneText="No longer open"
                     undo={c && onSaleUndo ? { onClick: () => { acted.current.delete(row.rowKey); onSaleUndo(c); } } : null}>
            {renderSizeLine(row)}
          </StableRow>
        );
      })}
    </div>
  ));

  // Shadow previews (engine shadow mode) — read-only, never actionable.
  const shadowEls = shadows.map((row) => (
    <div key={row.rowKey} style={{ ...CARD, opacity: 0.7 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Photo url={row.photoUrl} photo={row.photo} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, color: "#fff", fontSize: 14 }}>{row.productName}</div>
          <div style={{ fontSize: 11, color: AMBER, marginTop: 3 }}>size {row.size} ×{row.qty || 1} · shadow preview — the engine would raise this in Live Mode. Nothing to action.</div>
        </div>
      </div>
    </div>
  ));

  // Completed sale cells (today) behind one quiet line — the Undo path.
  const completedBlock = completedSale.length > 0 && (
    <div style={{ marginTop: 14 }}>
      <button type="button" onClick={() => setCompletedOpen((v) => !v)}
              style={{ border: "none", background: "transparent", color: GRAY, fontSize: 12, fontWeight: 600,
                       cursor: "pointer", padding: "8px 2px", fontFamily: FONT }}>
        Completed today · {completedSale.length} {completedOpen ? "▴" : "▾"}
      </button>
      {completedOpen && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
          {completedSale.map((c) => {
            const isAvail = c.response === "available";
            return (
              <div key={`done:${c.date}:${c.key}:${c.size}`} style={{ ...CARD, display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", opacity: 0.85 }}>
                <Photo url={c.photoUrl} photo={c.photo} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.productName}</span>
                  <span style={{ display: "block", fontSize: 11, color: isAvail ? GREEN : RED, fontWeight: 700 }}>
                    size {c.size}{c.qty > 1 ? ` ×${c.qty}` : ""} · {isAvail ? "Fulfilled" : "Out of Stock"}
                  </span>
                </span>
                <button onClick={() => onSaleUndo?.(c)}
                        style={{ ...BTN_NEUTRAL, flex: "0 0 auto", minHeight: 40, fontSize: 11 }}>Undo</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div style={{ paddingBottom: 30, fontFamily: FONT }}>
      <NewRowsBar count={stable.newCount} onShow={stable.showNew} />
      {statusLine}
      {detail}
      {!canTransfer && pick.length > 0 && (
        <div style={{ color: AMBER, fontSize: 11.5, margin: "0 2px 10px" }}>You need a stock role to transfer — viewing only.</div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {cardEls}
        {shadowEls}
      </div>
      {completedBlock}
    </div>
  );
}
