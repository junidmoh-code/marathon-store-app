// ─── hub3PullSend — Hub 3 answers a Hub 1 / Hub 2 sneaker request ────────────
// (Junid, 5 Dec 2026; lib/hub3-pull.cjs has the whole rule.)
//
// The Hub 3 tab in order management sends, per size, the full amount, fewer
// (a +/- stepper — never typed), or nothing (reject), then ONE Send. The phone
// shows the result at once and calls this in the background; the work is here:
//
//   • per line, a claim on the request (hub3Sending) so two phones, or the
//     scan's "Central has stock now" withdrawal, never race a send;
//   • units > 0 → ONE stock movement, transfer_out hub3 → the hub, id
//     h3p_{requestId} (idempotent: a retried call never moves stock twice),
//     through applyMovementAdmin — the stock deducts here, when Send is
//     confirmed, and never before;
//   • the request is closed: fulfilled (sentQty; hub3Short when fewer than
//     asked) or cancelled with cancelReason hub3_declined. Either way the
//     unsent part is simply cancelled: it carries a reason, so it never counts
//     toward Hub 3's 3-rejects write-off, and the scan does not ask Hub 3 for
//     that size again until Hub 3's count of it changes (hub3QtyAfter).
//
// Deploy scoped:  firebase deploy --only functions:hub3PullSend

"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const { applyMovementAdmin, cellPath, stockCellKey } = require("../lib/admin-movement.cjs");
const hub3Pull = require("../lib/hub3-pull.cjs");

const ROLES = new Set(["warehouse", "admin"]);
const CLAIM_MS = hub3Pull.CLAIM_MS;
const MAX_LINES = 40;
const val = async (db, path) => (await db.ref(path).once("value")).val();

async function sendHub3Pull({ db, uid, lines, nowIso }) {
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
  if (!hub3Pull.isHub3PullRow(pre)) return { requestId: id, ok: false, error: "not_hub3_pull" };
  if (pre.status !== "open") {
    await db.ref(`${hub3Pull.OPEN_PATH}/${id}`).set(null).catch(() => {});   // a stale mirror entry leaves the tab
    return { requestId: id, ok: pre.status === "fulfilled" || pre.status === "cancelled", already: pre.status };
  }
  const dest = pre.requestingLocation;
  if (!hub3Pull.DESTS.includes(dest)) return { requestId: id, ok: false, error: "bad_destination" };
  const nowMs = Date.parse(nowIso);
  // CLAIM — one sender at a time; a claim older than CLAIM_MS is abandoned.
  const claim = await db.ref(path).transaction((raw) => {
    const cur = raw === null ? pre : raw;
    if (!cur || cur.status !== "open") return undefined;
    const c = cur.hub3Sending;
    if (c && c.by !== uid && nowMs - Date.parse(c.at || 0) < CLAIM_MS) return undefined;
    return { ...cur, hub3Sending: { by: uid, at: nowIso } };
  });
  const claimed = claim.snapshot.val();
  if (!claim.committed || !claimed || claimed.status !== "open" || claimed.hub3Sending?.by !== uid) {
    return { requestId: id, ok: false, error: claimed && claimed.status !== "open" ? "already_answered" : "being_sent" };
  }
  const asked = Math.max(Math.floor(Number(claimed.qty) || 0), 1);
  let n = Math.min(want, asked);
  let movementId = null;
  const release = () => db.ref(`${path}/hub3Sending`).set(null).catch(() => {});
  // A RETRY AFTER A CRASH: the movement is the truth. If it already landed,
  // the line closes as sent with the ledger's quantity, whatever was tapped now
  // — never declined while its units are already at the hub.
  const ledger = await val(db, `stock_movements/h3p_${id}`);
  if (ledger) {
    n = Math.max(Math.floor(Number(ledger.qty) || 0), 1);
    movementId = `h3p_${id}`;
  } else if (n > 0) {
    // Units held for a website order at Hub 3 are not Hub 3's to send.
    const sk = stockCellKey(claimed.size);
    const [cellNow, res] = await Promise.all([
      val(db, cellPath(hub3Pull.HUB3, claimed.productId, claimed.size, undefined)),
      val(db, `online_reservations/${claimed.productId}/${sk}`),
    ]);
    const free = Math.max((cellNow && typeof cellNow.qty === "number" ? cellNow.qty : 0) - hub3Pull.reservedAt({ [claimed.productId]: { [sk]: res } }, claimed.productId, sk, hub3Pull.HUB3), 0);
    if (n > free) {
      await release();
      return { requestId: id, ok: false, error: free > 0 ? "count_low" : "insufficient_stock", available: free };
    }
  }
  if (n > 0 && !ledger) {
    movementId = `h3p_${id}`;
    const mv = await applyMovementAdmin(db, {
      type: "transfer_out", productId: claimed.productId, size: String(claimed.size ?? ""), qty: n,
      from: hub3Pull.HUB3, to: dest, movementId, actor: uid, actorRole: role,
      reason: `${dest}_hub3_pull`, link: { refillId: id },
    }, { nowIso });
    if (!mv.ok) {
      // Nothing moved: release the claim so the line can be answered again.
      await release();
      return { requestId: id, ok: false, error: mv.reason, available: mv.available ?? null };
    }
  }
  const cell = await val(db, cellPath(hub3Pull.HUB3, claimed.productId, claimed.size, undefined));
  const hub3QtyAfter = cell && typeof cell.qty === "number" ? cell.qty : 0;
  const res = await db.ref(path).transaction((raw) => {
    const cur = raw === null ? claimed : raw;
    if (cur && cur.status === "open" && cur.hub3Sending && cur.hub3Sending.by !== uid) return undefined;
    return hub3Pull.answerTxn(cur, { send: n, nowIso, uid, hub3QtyAfter, movementId });
  });
  const after = res.snapshot.val();
  if (after && after.status !== "open") await db.ref(`${hub3Pull.OPEN_PATH}/${id}`).set(null).catch(() => {});
  return { requestId: id, ok: !!after && after.status !== "open", sent: n, status: after?.status || null };
}

const hub3PullSend = onCall({ region: "europe-west1", timeoutSeconds: 60, memory: "256MiB" }, async (request) => {
  const uid = request.auth?.uid || null;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
  const out = await sendHub3Pull({ db: admin.database(), uid, lines: request.data?.lines, nowIso: new Date().toISOString() });
  if (out.error === "permission_denied") throw new HttpsError("permission-denied", "This account cannot send stock.");
  if (out.error) throw new HttpsError("invalid-argument", out.error);
  return out;
});

module.exports = { hub3PullSend, sendHub3Pull };
