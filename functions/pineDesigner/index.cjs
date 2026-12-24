// ─── pineDesignerSend — Hub 1 / Hub 2 answer a Pine designer row ──────────────
// (Junid, 5 Dec 2026; lib/pine-designer.cjs has the whole rule.)
//
// The "Concrete" tab in Hub 1's / Hub 2's order management sends, per size,
// the full amount, fewer (a +/- stepper — never typed), or nothing (reject),
// then ONE Send. The phone shows the result at once and calls this in the
// background. Built exactly like hub3PullSend (functions/hub3Pull), the other
// way round:
//
//   • per line, a claim on the row (pineSending) so two phones, or the scan's
//     rollback withdrawal, never race a send;
//   • units > 0 → ONE stock movement, transfer_out hub → hub3, id pd_{rowId}
//     (idempotent: a retried call never moves stock twice), through
//     applyMovementAdmin — the stock deducts here, on Send, never before;
//   • the row is closed: fulfilled (sentQty; pineShort when fewer than asked)
//     or cancelled with cancelReason pine_declined. The unsent part is simply
//     cancelled: it carries a reason, so it never counts toward the hub's
//     3-rejects write-off, and it is not asked again until the hub's count of
//     that size changes (hubQtyAfter).
//
// Deploy scoped:  firebase deploy --only functions:pineDesignerSend

"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const { applyMovementAdmin, cellPath, stockCellKey } = require("../lib/admin-movement.cjs");
const { reservedAt } = require("../lib/hub3-pull.cjs");
const pd = require("../lib/pine-designer.cjs");

const crypto = require("crypto");
const ROLES = new Set(["warehouse", "admin"]);
const MAX_LINES = 40;
const val = async (db, path) => (await db.ref(path).once("value")).val();

async function sendPineDesigner({ db, uid, lines, nowIso }) {
  if (!uid) return { ok: false, error: "unauthenticated" };
  const role = await val(db, `users/${uid}/stockRole`);
  if (!ROLES.has(role)) return { ok: false, error: "permission_denied" };
  if (!Array.isArray(lines) || !lines.length || lines.length > MAX_LINES) return { ok: false, error: "bad_lines" };
  const results = [];
  for (const line of lines) {
    const id = typeof line?.requestId === "string" ? line.requestId : "";
    const want = Math.max(0, Math.floor(Number(line?.send) || 0));
    if (!id || /[.#$/\[\]\s]/.test(id)) { results.push({ requestId: id, ok: false, error: "bad_id" }); continue; }
    // eslint-disable-next-line no-await-in-loop
    results.push(await answerOne({ db, uid, role, id, want, nowIso }));
  }
  return { ok: results.every((r) => r.ok), results };
}

async function answerOne({ db, uid, role, id, want, nowIso }) {
  const path = `refill_requests/${id}`;
  const pre = await val(db, path);
  if (!pd.isPineDesignerRow(pre)) return { requestId: id, ok: false, error: "not_pine_designer" };
  if (pre.status !== "open") {
    await db.ref(`${pd.OPEN_PATH}/${id}`).set(null).catch(() => {});   // a stale mirror entry leaves the tab
    return { requestId: id, ok: pre.status === "fulfilled" || pre.status === "cancelled", already: pre.status };
  }
  const from = pre.source;
  if (!pd.SOURCES.includes(from) || pre.requestingLocation !== pd.HUB3) return { requestId: id, ok: false, error: "bad_route" };
  const nowMs = Date.parse(nowIso);
  // CLAIM — one sender at a time; a claim older than CLAIM_MS is abandoned.
  // The claim is a per-call token, not the uid: hub staff share a login, and
  // two phones on one login must not both act on a row (architect review).
  const token = crypto.randomBytes(9).toString("base64url");
  const claim = await db.ref(path).transaction((raw) => {
    const cur = raw === null ? pre : raw;
    if (!cur || cur.status !== "open") return undefined;
    const c = cur.pineSending;
    if (c && c.token !== token && nowMs - Date.parse(c.at || 0) < pd.CLAIM_MS) return undefined;
    return { ...cur, pineSending: { by: uid, at: nowIso, token } };
  });
  const claimed = claim.snapshot.val();
  if (!claim.committed || !claimed || claimed.status !== "open" || claimed.pineSending?.token !== token) {
    return { requestId: id, ok: false, error: claimed && claimed.status !== "open" ? "already_answered" : "being_sent" };
  }
  const asked = Math.max(Math.floor(Number(claimed.qty) || 0), 1);
  let n = Math.min(want, asked);
  let movementId = null;
  const release = () => db.ref(`${path}/pineSending`).set(null).catch(() => {});
  // A RETRY AFTER A CRASH: the movement is the truth.
  const ledger = await val(db, `stock_movements/pd_${id}`);
  if (ledger) {
    n = Math.max(Math.floor(Number(ledger.qty) || 0), 1);
    movementId = `pd_${id}`;
  } else if (n > 0) {
    // Units held for a website order at the hub are not the hub's to send.
    const sk = stockCellKey(claimed.size);
    const [cellNow, res] = await Promise.all([
      val(db, cellPath(from, claimed.productId, claimed.size, undefined)),
      val(db, `online_reservations/${claimed.productId}/${sk}`),
    ]);
    const free = Math.max((cellNow && typeof cellNow.qty === "number" ? cellNow.qty : 0) - reservedAt({ [claimed.productId]: { [sk]: res } }, claimed.productId, sk, from), 0);
    if (n > free) {
      await release();
      return { requestId: id, ok: false, error: free > 0 ? "count_low" : "insufficient_stock", available: free };
    }
  }
  if (n > 0 && !ledger) {
    movementId = `pd_${id}`;
    const mv = await applyMovementAdmin(db, {
      type: "transfer_out", productId: claimed.productId, size: String(claimed.size ?? ""), qty: n,
      from, to: pd.HUB3, movementId, actor: uid, actorRole: role,
      reason: `${from}_pine_designer`, link: { refillId: id },
    }, { nowIso });
    if (!mv.ok) {
      await release();
      return { requestId: id, ok: false, error: mv.reason, available: mv.available ?? null };
    }
  }
  const cell = await val(db, cellPath(from, claimed.productId, claimed.size, undefined));
  const hubQtyAfter = cell && typeof cell.qty === "number" ? cell.qty : 0;
  const res = await db.ref(path).transaction((raw) => {
    const cur = raw === null ? claimed : raw;
    // Only the call holding the claim closes the row — unless its own movement
    // already landed, in which case the ledger is the truth and it closes as sent.
    if (cur && cur.status === "open" && (!cur.pineSending || cur.pineSending.token !== token) && !movementId) return undefined;
    return pd.answerTxn(cur, { send: n, nowIso, uid, hubQtyAfter, movementId });
  });
  const after = res.snapshot.val();
  if (after && after.status !== "open") await db.ref(`${pd.OPEN_PATH}/${id}`).set(null).catch(() => {});
  return { requestId: id, ok: !!after && after.status !== "open", sent: n, status: after?.status || null };
}

const pineDesignerSend = onCall({ region: "europe-west1", timeoutSeconds: 60, memory: "256MiB" }, async (request) => {
  const uid = request.auth?.uid || null;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
  const out = await sendPineDesigner({ db: admin.database(), uid, lines: request.data?.lines, nowIso: new Date().toISOString() });
  if (out.error === "permission_denied") throw new HttpsError("permission-denied", "This account cannot send stock.");
  if (out.error) throw new HttpsError("invalid-argument", out.error);
  return out;
});

module.exports = { pineDesignerSend, sendPineDesigner };
