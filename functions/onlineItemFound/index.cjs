// ─── "Item found" on a website-order line — the server half (Junid, 17 Dec 2026, S90-PACKFIX) ─────────────
// The packer has the item in hand but the line says unavailable / not found. The packing list's "Item found" button calls this.
// The pure rules and the story are in functions/lib/online-item-found.cjs.
//
//   onlineItemFound  callable  { orderKey, lineIndex, by?: { name } }
//       → { ok: true, state: "found" | "already", loc, stock: "restored" | "none" | "settled" | "pending", serverNow }
//       or a failed-precondition whose message is the plain reason the packer reads ("This line is already settled — …").
//
// ONE ATOMIC CLAIM: the line, its basket tick, the cancelled not-yet-started searches and the claim record land in a single
// transaction on the order that re-checks everything (cannotFind). A second tap, a second tablet, a tap while the Pack is
// claiming: the transaction aborts or finds the claim and says so. THE STOCK PUT-BACK is a step recorded on the claim and
// idempotent by its movement ids — at most once however many callers run it. THE SEARCH elsewhere is cancelled by the Mac mini
// (scripts/shopify/onlineOrders/itemFoundCleanup.mjs) from the claim's record.
//
// Same door as the other packing callables (canPackWebOrders): exactly the logins that may write website orders — Yusuf's till
// login (Marathon PE Till 2), Junid, anyone with the online_orders permission. No-one is added, no-one removed.
//
// DEPLOY (scoped): firebase deploy --only functions:onlineItemFound

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const { canPackWebOrders } = require("../lib/web-order-packer.cjs");
const { restoreFound } = require("../lib/web-writedown.cjs");
const { applyMovementAdmin } = require("../lib/admin-movement.cjs");
const logic = require("../lib/online-item-found.cjs");

const val = async (db, path) => (await db.ref(path).get()).val();

/** A transaction that survives the cold-null trap (a function has no cache): the node is read first and judged. */
async function txn(db, path, decide) {
  const pre = await val(db, path);
  let seen = pre;
  const res = await db.ref(path).transaction((raw) => { seen = raw === null ? pre : raw; return decide(seen); });
  return { committed: !!res.committed, value: res.committed ? res.snapshot.val() : (seen ?? null) };
}

const byOf = (auth, by) => ({ uid: auth.uid, name: typeof by?.name === "string" && by.name.trim() ? by.name.trim().slice(0, 60) : null });

/** The facts the stock plan needs, from exact paths only. */
async function readPlan(db, orderKey, lineIndex, order, line) {
  const pid = line.pid;
  const sizeKey = String(line.sizeKey ?? "_");
  const locs = new Set([line.source?.locationId, line.unavailable?.fromSource?.locationId, logic.PACKING_LOC].filter(Boolean));
  const attempts = Array.isArray(line.escalation?.attempts) ? line.escalation.attempts : Object.values(line.escalation?.attempts || {});
  for (const a of attempts) if (a?.location) locs.add(a.location);
  const safe = (x) => !!x && !/[.#$[\]/]/.test(String(x));
  const writeDowns = {};
  if (safe(pid) && safe(sizeKey)) {
    for (const loc of [...locs].filter(safe)) {
      const row = await val(db, `online_writedowns/${pid}/${sizeKey}/${loc}`);
      if (row) writeDowns[loc] = row;
    }
  }
  const committed = Object.values(order.unavailableRequests || {}).filter((r) => r && Number(r.lineIndex) === lineIndex && r.state === "committed")
    .sort((a, b) => (Number(b.committedAt) || 0) - (Number(a.committedAt) || 0))[0] || null;
  const ledger = new Set();
  for (const m of committed?.steps?.stock?.movements || []) if (m?.id && (await val(db, `stock_movements/${m.id}`))) ledger.add(m.id);
  return logic.stockPlan({ orderKey, lineIndex, line, writeDowns, committed, ledgerHas: (id) => ledger.has(id) });
}

/** The put-back, once, from the directive the claim recorded. → "restored" | "settled". Idempotent: a second run finds the movement made / the row closed. */
async function runStock(db, { orderKey, line, directive, uid, nowIso }) {
  const sizeKey = String(line.sizeKey ?? "_");
  if (directive.kind === "writedown") {
    const r = await restoreFound(db, { pid: line.pid, sizeKey, loc: directive.loc, why: "item_found", by: `item_found:${uid}` }, { nowIso });
    if (!r.ok) throw new Error(`put-back refused: ${r.reason}`);
    return r.restored ? "restored" : "settled";
  }
  const label = `#${(await val(db, `online_orders/${orderKey}/orderNumber`)) ?? orderKey}`;
  const res = await applyMovementAdmin(db, {
    type: "adjustment", productId: line.pid, size: line.size == null || line.size === "" ? "_" : String(line.size), sizeKey, qty: 1, to: directive.loc,
    movementId: directive.movementId, actor: `item_found:${uid}`, actorRole: "admin", reason: `item found: online pick ${label} was in the packer's hands (undoes ${directive.undoes})`,
    link: { orderId: String(orderKey) },
  }, { nowIso });
  if (!res.ok) throw new Error(`put-back refused: ${res.reason}`);
  return "restored";
}

async function handle(db, request, { now = Date.now(), canPack = canPackWebOrders } = {}) {
  const uid = request.auth && request.auth.uid;
  if (!uid || request.auth.token?.firebase?.sign_in_provider === "anonymous") throw new HttpsError("unauthenticated", "Sign in first.");
  const orderKey = String(request.data?.orderKey ?? "");
  const lineIndex = Number(request.data?.lineIndex);
  if (!logic.isSafeKey(orderKey)) throw new HttpsError("invalid-argument", "Which order?");
  if (!Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex > 500) throw new HttpsError("invalid-argument", "Which line?");
  let allowed;
  try { allowed = await canPack(db, uid, request.auth.token); } catch { throw new HttpsError("unavailable", "Could not check access. Try again."); }
  if (!allowed) throw new HttpsError("permission-denied", "Website orders are packed on Marathon PE Till 2.");
  const by = byOf(request.auth, request.data?.by);
  const orderPath = `online_orders/${orderKey}`;
  const nowIso = new Date(now).toISOString();

  const order0 = await val(db, orderPath);
  const line0 = order0 ? logic.lineAt(order0, lineIndex) : null;
  const early = logic.cannotFind(order0, orderKey, lineIndex, line0);
  if (early && !early.already) throw new HttpsError("failed-precondition", early.why);
  const rid = line0 ? logic.foundId(orderKey, lineIndex, line0) : null;

  let state = "already";
  let plan;
  if (!early) {
    plan = await readPlan(db, orderKey, lineIndex, order0, line0);
    let refused = null;
    const res = await txn(db, orderPath, (cur) => {
      refused = null;
      const line = cur ? logic.lineAt(cur, lineIndex) : null;
      const why = logic.cannotFind(cur, orderKey, lineIndex, line);
      if (why?.already) return undefined; // another tap / tablet claimed it first
      if (why) { refused = why.why; return undefined; }
      // The line is still the one the packer looked at (a swap or a re-route in between changes product, size or route).
      if (line.pid !== line0.pid || String(line.sizeKey ?? "") !== String(line0.sizeKey ?? "") || (Number(line.routeGen) || 0) !== (Number(line0.routeGen) || 0)) { refused = "This line just changed — look at it again."; return undefined; }
      return logic.foundOrder(cur, lineIndex, { rid, now, by, plan });
    });
    if (refused) throw new HttpsError("failed-precondition", refused);
    const mine = res.committed && logic.lineAt(res.value, lineIndex)?.itemFound?.rid === rid && logic.lineAt(res.value, lineIndex)?.itemFound?.by?.uid === uid && logic.lineAt(res.value, lineIndex)?.itemFound?.at === now;
    state = mine ? "found" : "already";
  }

  // THE STOCK STEP — a retry or the second caller resumes it; the directive and its movement ids make it at most once.
  const fresh = await val(db, orderPath);
  const line = fresh ? logic.lineAt(fresh, lineIndex) : null;
  const rec = line?.itemFound?.stock || { state: "none" };
  let stock = rec.state === "pending" ? null : rec.state;
  if (stock == null) {
    stock = await runStock(db, { orderKey, line, directive: rec, uid, nowIso });
    await db.ref(`${orderPath}/lines/${lineIndex}/itemFound/stock`).update({ state: stock, doneAt: now });
  }
  return { ok: true, state, loc: line?.itemFound?.loc ?? null, stock, serverNow: now };
}

exports.handle = handle;
exports.txn = txn;
exports.onlineItemFound = onCall({ region: "europe-west1", memory: "256MiB", timeoutSeconds: 60 }, async (request) => {
  try { return await handle(admin.database(), request); } catch (err) {
    if (err instanceof HttpsError) throw err;
    console.error("onlineItemFound failed:", err);
    throw new HttpsError("internal", "Could not save — try again.");
  }
});
