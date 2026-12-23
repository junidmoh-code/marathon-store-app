// ─── RESTOCK: THE REFILL QUEUE'S LOGIC, WORD FOR WORD (P07-restock) ──────────
// Junid said yes on 23 Dec 2026, 22:53: the new screens may share the guarded
// refill logic, with the old files unchanged. What RefillQueue.jsx exports is
// imported. What is locked inside its component (the reads, the request and sale
// rows, the release windows, the picking claim, the transfer movement, the
// request answers, the background send) is COPIED here word for word: every piece
// between an opening copy mark (naming its file) and a closing one is found unchanged in that file by
// src/next/hosts/P07-restock-copies.test.js. Only the names around the pieces are
// new (the hook, the object it returns). Not one rule, target or condition is
// changed here: a change belongs in RefillQueue.jsx, with the owner's word, and
// then in this copy, which the test makes fail until it is done.
//
// RefillQueue.jsx lines copied: 93, 110, 113, 116, 118-123, 141, 155, 157-158,
// 161-166, 169-176, 221-276 (SupplyPanel's logic), 391, 393-903 (the component's
// logic to the status line), 971-1039 (the cards, the order as drawn, the label of
// a line that left), and from 1042-1107 the logic of one size line (renderSizeLine).
import { useEffect, useMemo, useRef, useState } from "react";
import { useStableList } from "../../components/shared/useStableList";
import { usePaneShown } from "../../components/shared/KeepAlivePanes";
import { ref, update, get, runTransaction, serverTimestamp } from "firebase/database";
import { database, auth } from "../../firebase";
import { useRefillRequests, useStockCells, useEngineOpen, useEngineConfig, useStockHoldConfig } from "../../components/stock/useStock";
import { usePermissions } from "../../components/PermissionsContext";
import { applyMovement } from "../../components/stock/applyMovement";
import { serverNowIso, serverNowMs } from "../../utils/serverTime";
import { partitionSatisfied, lockedRefillIds } from "../../components/stock/refillSatisfied";
import { parseReleaseTimes, releaseWindowsRawFor, partitionReleased, nextReleaseMs, saTimeLabel, releaseEarlyPatch } from "../../components/stock/releaseWindows";
import { queueStatusLine, sortQueueRows, groupRowsByProduct } from "../../components/stock/refillQueueCore";
import { warehouseLocations, wallAllowedLocations, labelFor, IN_TRANSIT } from "../../components/stock/locations";
import { stockCellPath, stockSizeKey } from "../../utils/sizeKey";
import { checkSourceMovementDuplicate } from "../../components/stock/sourceMovementDedupe";
import { sizeRank } from "../../components/stock/hubSizeRank";
import { holdActive, shipmentIdFor } from "../../components/stock/stockHoldCore";
import { recordHeldLine } from "../../components/stock/stockHoldStore";
import { canFulfilCard } from "../../utils/productIdentity";
import { CENTRAL_DECLINED_REASON, isFirstBatchShopLeg, sourceQueueLists, transferCoveredQty } from "../../components/stock/firstBatchCore";
import { notePendingUpdate } from "../../offline/pendingWrites";
import { refusalTxn, trancheMovementId, sendInFlight } from "../../components/stock/refusalGuard";
import { deviceStamp, stampAt, stampPatch, stampTxn } from "../../device/deviceStamp";
import { countReject, thisDevicePaused } from "../../device/rejectCount";
import { PAUSED_MESSAGE } from "../../device/deviceRejects";
import { claimPickTxn, releasePickTxn, newPickToken, pickInProgress } from "../../components/stock/pickMarker";
import { nameOf, isStore } from "../../components/stock/sectionRouting";
import { capSaleRowsToPolicy, policyKeepFor } from "../../components/stock/saleRowPolicyCap";
import { useExplicitTargetRows } from "../../components/stock/useExplicitTargetRows";
import { SALE_RAISED_REQUESTS } from "../../config/saleRaisedRequests";
import { setUpdateBusy } from "../../update/updateChecker";
// Exported by RefillQueue.jsx: imported, never copied.
import { SENDING_MSG, isProblemMsg, sendResultMsg } from "../../components/stock/RefillQueue";
export { SENDING_MSG, isProblemMsg };

/*<< components/stock/RefillQueue.jsx */
const SOURCE_LOC = "central";
/*>>*/
// The send bookkeeping is module-level, as in RefillQueue.jsx: a send keeps going when the screen is left.
/*<< components/stock/RefillQueue.jsx */
const linesSending = new Set();
/*>>*/
/*<< components/stock/RefillQueue.jsx */
const sendListeners = new Set();
/*>>*/
/*<< components/stock/RefillQueue.jsx */
const finishedMsgs = new Map();
/*>>*/
/*<< components/stock/RefillQueue.jsx */
const noteSend = (key, on, resultMsg = null) => {
  if (on) { linesSending.add(key); finishedMsgs.delete(key); }
  else { linesSending.delete(key); finishedMsgs.set(key, resultMsg); }
  setUpdateBusy("refill-send", linesSending.size > 0);
  if (!on) for (const fn of sendListeners) { try { fn(key, resultMsg); } catch { /* one queue's state must not stop another's */ } }
};
/*>>*/
/** Lines of this copy whose send is still on the wire (the host keeps itself alive while there are any). */
export const sendingNow = () => linesSending.size;
/*<< components/stock/RefillQueue.jsx */
const HUB_LABEL = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3", trophy: "Trophy", "marathon-pe": "Marathon PE" };
/*>>*/
/*<< components/stock/RefillQueue.jsx */
const SHOP_DESTS = { has: (loc) => isStore(loc) };
/*>>*/
/*<< components/stock/RefillQueue.jsx */
const SOURCE_REFILL_REASON = "source_refill";
const SOURCE_UNCOUNTED_REASON = "source_uncounted_send";
/*>>*/
/*<< components/stock/RefillQueue.jsx */
const parseMs = (iso) => Date.parse(iso || "");
const fmtSaDateTime = (iso) => {
  const t = parseMs(iso);
  if (!Number.isFinite(t)) return "—";
  return new Date(t).toLocaleString("en-GB", { timeZone: "Africa/Johannesburg", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
/*>>*/
export { fmtSaDateTime };

/*<< components/stock/RefillQueue.jsx */
function useNowMinute() {
  const [now, setNow] = useState(() => serverNowMs());
  useEffect(() => {
    const id = setInterval(() => setNow(serverNowMs()), 60000);
    return () => clearInterval(id);
  }, []);
  return now;
}
/*>>*/

// SupplyPanel's logic: the supply locations' counts, read once when the panel opens, the pick, the quantity.
export function useSupplyPanel({ /*<< components/stock/RefillQueue.jsx */sources, productId, size, destLabel, wantQty = 1, capFor, uncountedWhen, locationsReg,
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
  };/*>>*/
  return { avail, pick, setPick, qty, setQty, busy, err, pickedAvail, cap, q, willNotDeduct, confirm, sources, destLabel, wantQty, locationsReg, onCancel, onWithoutTransfer };
}

/*<< components/stock/RefillQueue.jsx */
const transferCovered = (r) => transferCoveredQty(r);
/*>>*/

export function useRefillQueueEngine({ /*<< components/stock/RefillQueue.jsx */products = [], dest = "hub2", lineFilter = null,
                                      saleRows = [], completedSale = [],
                                      onSaleResponse = null, onSaleProgress = null, onSaleUndo = null,
                                      fulfilCtx = null, listKey = null }) {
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
  const releaseAllUntil = engineConfig?.releaseAllUntil;
  const windows = useMemo(() => parseReleaseTimes(releaseWindowsRawFor(rawReleaseWindows, releaseAllUntil, now)), [rawReleaseWindows, releaseAllUntil, now]);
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
  }, [allRequests, DEST_LOC, lineFilter, byId]);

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
  const hasDetail = waiting.length > 0 || covered.length > 0 || cappedSale.covered.length > 0;/*>>*/

/*<< components/stock/RefillQueue.jsx */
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
/*>>*/

  // One size line: renderSizeLine's logic, without its drawing.
  const lineFor = (row) => {
/*<< components/stock/RefillQueue.jsx */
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
      : wallAllowedLocations(warehouseLocations(fulfilCtx?.locationsReg), DEST_LOC).filter((l) => l.id !== DEST_LOC);/*>>*/
    const capFor = /*<< components/stock/RefillQueue.jsx */isReq
          ? (avail) => ((Number(avail) || 0) > 0 ? Math.min(remaining, Number(avail)) : remaining)
          : () => remaining/*>>*/;
    const uncountedWhen = /*<< components/stock/RefillQueue.jsx */isReq ? (avail) => !((Number(avail) || 0) > 0) : (avail) => typeof avail !== "number"/*>>*/;
    const onConfirm = /*<< components/stock/RefillQueue.jsx */async (pickLoc, q, avail) => {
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
        }/*>>*/;
    const onCancel = /*<< components/stock/RefillQueue.jsx */() => setOpenRow(null)/*>>*/;
    const onWithoutTransfer = /*<< components/stock/RefillQueue.jsx */isReq ? null : () => { setOpenRow(null); saleResponse(row, "available"); }/*>>*/;
    const busy = /*<< components/stock/RefillQueue.jsx */busyRow === row.rowKey || sending.has(row.rowKey) || (isReq && !canTransfer)/*>>*/;
    const fulfilOpen = /*<< components/stock/RefillQueue.jsx */openRow === row.rowKey && canAct/*>>*/;
    const onToggleFulfil = /*<< components/stock/RefillQueue.jsx */() => {
          if (!canAct) { if (!isReq) saleResponse(row, "available"); return; }
          setOpenRow(openRow === row.rowKey ? null : row.rowKey);
        }/*>>*/;
    const onOutOfStock = /*<< components/stock/RefillQueue.jsx */() => { isReq ? rejectRequest(row) : saleResponse(row, "out_of_stock"); }/*>>*/;
    const sent = /*<< components/stock/RefillQueue.jsx */row.sent || 0/*>>*/;
    return {
      isReq, canAct, remaining, sent, busy, fulfilOpen, onToggleFulfil, onOutOfStock, msg: msg[row.rowKey],
      supply: { sources, productId: resolvedId, size: row.size, destLabel, wantQty: remaining, locationsReg: fulfilCtx?.locationsReg, capFor, uncountedWhen, onConfirm, onCancel, onWithoutTransfer },
    };
  };
  // A line that left the list: its Undo, if it has one (the Completed-today record of a sale line).
  const goneUndo = (row) => {
    const c = completedFor(row);
    return /*<< components/stock/RefillQueue.jsx */c && onSaleUndo ? { onClick: () => { acted.current.delete(row.rowKey); onSaleUndo(c); } } : null/*>>*/;
  };
  const toggleDetail = /*<< components/stock/RefillQueue.jsx */() => hasDetail && setDetailOpen((v) => !v)/*>>*/;
  const canRelease = (row) => /*<< components/stock/RefillQueue.jsx */actorRole === "admin" && row.origin === "request"/*>>*/;
  const viewingOnly = /*<< components/stock/RefillQueue.jsx */!canTransfer && pick.length > 0/*>>*/;
  const undoCompleted = (c) => /*<< components/stock/RefillQueue.jsx */onSaleUndo?.(c)/*>>*/;

  return {
    dest: DEST_LOC, destLabel, actorRole, canTransfer, byId, now, pick, waiting, covered, shadows, cappedSale,
    msg, sending, openRow, detailOpen, toggleDetail, completedOpen, setCompletedOpen, releasingId, releaseErr, releaseNow, canRelease,
    statusText, hasDetail, viewingOnly, cards, stable, drawCards, goneLabel, goneUndo, lineFor, completedSale, undoCompleted,
    groupedWaiting: groupRowsByProduct(waiting),
  };
}
