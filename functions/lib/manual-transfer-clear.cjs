// ─── S66: A MANUAL CENTRAL TRANSFER CLEARS THE MATCHING REQUEST (Junid, 10 Dec 2026)
//
// "If Central moves a product by hand, the matching open refill request for
// that product and destination is pulled from Source at once, size by size
// (sizes not moved stay requested)." This is the long-standing bug written up
// in docs/sections-audit.md ("Refill requests not clearing after a manual
// transfer"): Transfer.jsx stopped setting refillId on 16 Jul, so a hand move
// left the request in Source, where it could be picked a second time.
//
// The Transfer screen calls manualTransferClear after its lines have moved.
// Everything is judged from the LEDGER, never from what the screen says: each
// line's movement (stock_movements/{transferId}:{pid}:{sizeKey}) must exist, be
// a transfer_out FROM Central, and land at the destination (directly, or via
// in_transit with the transfer doc naming it). Its qty is what is credited.
//
// HOW A REQUEST IS CLEARED — as FULFILLED, never cancelled. The scan reads a
// cancelled request as a person's refusal (rejectStreak → refusal write-off),
// and a hand move is the opposite: the stock went. fulfilledBy carries
// { manualTransfer: true, transferId, movementId, qty }. Oldest request first;
// a request covered in part has its qty lowered by what moved and stays open.
// A request someone is already picking, or that has sent units, is left alone.
"use strict";

const CENTRAL = "central";
const IN_TRANSIT = "in_transit";
const ILLEGAL = /[.#$[\]/\s]/g;
const sizeKeyOf = (s) => (s == null || s === "" || s === "Free Size" ? "_" : String(s).replace(ILLEGAL, "_"));
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const KEY_OK = /^[-A-Za-z0-9_]{1,80}$/;

class ClearError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

/** Pure: which requests to close / lower for `moved` units. Oldest first. */
function planClear(requests, moved) {
  let left = Math.max(Math.floor(num(moved)), 0);
  const out = [];
  const rows = (requests || []).filter((r) => r && r.status === "open" && !r.shadow && !r.picking && !(num(r.sentQty) > 0) && !r.fulfilledBy)
    .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  for (const r of rows) {
    if (left <= 0) break;
    const need = Math.max(Math.floor(num(r.qty)), 0);
    if (need <= 0) continue;
    if (left >= need) { out.push({ id: r.id, op: "fulfil", qty: need }); left -= need; }
    else { out.push({ id: r.id, op: "lower", qty: left, to: need - left }); left = 0; }
  }
  return out;
}

async function clearForTransfer({ db, uid, data, nowIso }) {
  if (!uid) throw new ClearError("unauthenticated", "Sign in first.");
  const role = (await db.ref(`users/${uid}/stockRole`).once("value")).val();
  if (!role) throw new ClearError("permission-denied", "You need a stock role.");
  const transferId = String(data?.transferId || "");
  const dest = String(data?.to || "");
  const lines = Array.isArray(data?.lines) ? data.lines.slice(0, 200) : [];
  if (!KEY_OK.test(transferId) || !KEY_OK.test(dest) || dest === CENTRAL) throw new ClearError("invalid-argument", "Which transfer?");
  let transferTo = null;
  const out = { cleared: 0, lowered: 0, lines: [] };
  for (const ln of lines) {
    const pid = String(ln?.productId || "");
    if (!KEY_OK.test(pid)) continue;
    const key = sizeKeyOf(ln?.size);
    const mvId = `${transferId}:${pid}:${key}`;
    // eslint-disable-next-line no-await-in-loop
    const mv = (await db.ref(`stock_movements/${mvId}`).once("value")).val();
    if (!mv || mv.type !== "transfer_out" || mv.from !== CENTRAL || mv.productId !== pid) continue;
    if (mv.to !== dest) {
      if (mv.to !== IN_TRANSIT) continue;
      // eslint-disable-next-line no-await-in-loop
      if (transferTo === null) transferTo = (await db.ref(`transfers/${transferId}/to`).once("value")).val() || "";
      if (transferTo !== dest) continue;
    }
    const moved = num(mv.qty);
    if (moved <= 0) continue;
    // Indexed per-product read (refill_requests .indexOn productId).
    // eslint-disable-next-line no-await-in-loop
    const snap = await db.ref("refill_requests").orderByChild("productId").equalTo(pid).once("value");
    const reqs = Object.entries(snap.val() || {}).map(([id, r]) => ({ id, ...r }))
      .filter((r) => r.requestingLocation === dest && sizeKeyOf(r.size) === key);
    for (const step of planClear(reqs, moved)) {
      // eslint-disable-next-line no-await-in-loop
      const res = await db.ref(`refill_requests/${step.id}`).transaction((cur) => {
        if (cur == null) return null;
        if (cur.status !== "open" || cur.picking || num(cur.sentQty) > 0 || cur.fulfilledBy) return undefined;
        if (step.op === "fulfil") {
          return { ...cur, status: "fulfilled", resolvedAt: nowIso, resolvedBy: uid,
            fulfilledBy: { manualTransfer: true, transferId, movementId: mvId, qty: step.qty } };
        }
        return { ...cur, qty: step.to, loweredByManualTransfer: { transferId, movementId: mvId, qty: step.qty, from: num(cur.qty), at: nowIso } };
      });
      const after = res.snapshot.val();
      if (res.committed && after?.status === "fulfilled") out.cleared++;
      else if (res.committed && step.op === "lower") {
        out.lowered++;
        // An engine row's lock carries the qty the scan believes is coming:
        // keep it in step, only while the lock is still this request's.
        if (after?.createdFrom?.engine === true) {
          // eslint-disable-next-line no-await-in-loop
          await db.ref(`refill_engine/open/${dest}/${pid}/${key}`).transaction((lock) => {
            if (lock == null) return null;   // cold pass (guarded-txn.cjs) — the server then hands the real lock
            return lock.refillId === step.id ? { ...lock, qty: step.to } : undefined;
          });
        }
      }
    }
    out.lines.push({ pid, size: ln.size, moved });
  }
  return out;
}

module.exports = { planClear, clearForTransfer, ClearError, sizeKeyOf };
