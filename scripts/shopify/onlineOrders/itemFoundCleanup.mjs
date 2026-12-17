// ── "Item found": the Mac mini's half (Junid, 17 Dec 2026, S90-PACKFIX) ─────────────────────────────────────
// functions/onlineItemFound (the packing list's "Item found" button) flips the line to "handed" in ONE atomic claim and puts the
// stock back at most once. It records on the line what the line WAS (lines/{i}/itemFound: prevSource, prevEscalation, …).
// This module cancels, for THAT LINE ONLY, the search the unavailable / not-found mark started:
//   • the hub order(s) still incoming (removed from the hub's queue, as a swap or Resolve does) — one a hub already sent is LEFT
//     to the normal path (its movement is never undone) and listed in itemFound.cleanup.notes;
//   • the shop's strip entry still open (closed "cancelled"; one already answered stays as it is);
//   • the open escalation request (refill / Shop Refill card): only this order's piece comes off, through the same release the
//     swap and Order it now use (withdrawRequest); a request already being worked on is left alone and said;
//   • the escalation registry row, the order's attention flag once no line needs a person, and the stock hold for the product.
// Idempotent: every step is a transaction that finds its own work done; a crash leaves cleanup "pending" and the next tick
// finishes it. Nothing here moves stock or messages anyone.
import { createRequire } from "node:module";
import { ONLINE_ORDERS_PATH, ONLINE_RESERVATIONS_PATH, LINE_STATUS } from "../../../src/utils/onlineOrders.js";
import { linesOf, holdRowsFor, placeName } from "./orderModel.mjs";
import { ESCALATIONS_PATH, withdrawRequest } from "./escalate.mjs";
import { clearAttentionIfSettled } from "./orderNowRequests.mjs";

const { resumeStock } = createRequire(import.meta.url)("../../../functions/lib/online-item-found-stock.cjs");
const QUEUE_PATH = "online_item_found_queue";
const MAX_ATTEMPTS = 5;
const saDate = (ms) => new Date(ms + 2 * 3600e3).toISOString().slice(0, 10);
const clean = (o) => JSON.parse(JSON.stringify(o ?? null));

/** Lines of this order whose Item found cleanup is still to do. PURE. → [[index, line]] */
export function pendingFoundLines(order) {
  return linesOf(order).map((l, i) => [i, l]).filter(([, l]) => l?.itemFound && l.itemFound.cleanup?.state === "pending");
}

/** Cancel the search this order's found lines had started. → true when something was cleaned (the caller re-reads the order). */
export async function applyItemFoundCleanups(ctx, id, order) {
  const todo = pendingFoundLines(order);
  let any = false;
  for (const [i, line] of todo) {
    const f = line.itemFound;
    const base = `${ONLINE_ORDERS_PATH}/${id}/lines/${i}/itemFound/cleanup`;
    const notes = [];
    const sentOn = []; // a hub already sent its piece: it is not undone — a person is told to send it back
    try {
      const prev = f.prevSource || {};
      // 1. Hub orders still incoming: gone from the hub's queue. One already sent stays (the normal path takes it).
      for (const k of Array.isArray(prev.orderKeys) ? prev.orderKeys : []) {
        const r = await ctx.db.ref(`orders/${k}`).transaction((cur) => {
          if (cur == null) return null;
          if (cur.channel !== "online" || String(cur.onlineOrderId) !== String(id) || Number(cur.onlineLineIndex) !== i) return undefined;
          if (cur.status === "incoming" || cur.status === "coming_tomorrow") return null;
          return undefined;
        });
        const left = r.snapshot?.val();
        if (left) sentOn.push({ key: k, hub: left.hub });
        if (!left) notes.push(`hub order ${k} cancelled (removed from ${placeName(prev.locationId)}'s queue)`);
        if (left) notes.push(`hub order ${k} left as it is (${left.status}: ${placeName(left.hub) } already answered it) — its movement is not undone`);
      }
      // 2. The shop's strip entry still open.
      if (typeof prev.entryKey === "string" && prev.entryKey.startsWith("displayChecks_active/")) {
        const r = await ctx.db.ref(prev.entryKey).transaction((cur) => {
          if (cur == null) return null;
          if (cur.status !== "open") return undefined;
          return { ...cur, status: "completed", result: "cancelled", completedAt: ctx.now, completedSaDate: saDate(ctx.now), completedBy: { name: "Item found by the packer" } };
        });
        const left = r.snapshot?.val();
        if (left) notes.push(left.status === "completed" && left.result !== "cancelled" ? `strip entry was already answered (${left.result})` : "strip entry closed");
      }
      // 3. The open escalation request: only this order's piece comes off.
      const esc = f.prevEscalation;
      if (esc?.phase === "await" && esc.request) {
        const rel = await withdrawRequest(ctx, String(id), i, esc, { piece: Number(line.qty) || 1 });
        const said = { cancel: "withdrawn", reduce: `reduced ${rel.before} → ${rel.after}`, gone: "already gone", busy: "left alone (already being worked on)", unclear: "left alone — which part is this order's could not be told; Junid was told" };
        notes.push(`${esc.request.kind} request ${esc.request.key} ${said[rel.action] || rel.action}`);
      }
      if (esc) await ctx.db.ref(`${ESCALATIONS_PATH}/${id}_${i}`).set(null);
      if (sentOn.length) {
        // Merged, and opened for the attention mailer (attentionOpen), on an order of any status; never replaces another line's note.
        await ctx.db.ref(`${ONLINE_ORDERS_PATH}/${id}/itemFoundSent/${i}`).set(clean({ at: ctx.now, pieces: sentOn }));
        const reason = `Item found at Marathon PE, but ${sentOn.map((s) => `${s.key} was already sent from ${s.hub ?? "the hub"}`).join(", ")} — return it to the hub`;
        await ctx.db.ref(`${ONLINE_ORDERS_PATH}/${id}/attention`).transaction((cur) => (cur && cur.kind && cur.kind !== "item_found_extra" ? { ...cur, reason: `${cur.reason ? `${cur.reason}; ` : ""}${reason}` } : { kind: "item_found_extra", reason, at: ctx.now }));
        await ctx.db.ref(`${ONLINE_ORDERS_PATH}/${id}/attentionOpen`).set(true);
      }
      // 4. The order no longer needs a person for this line; the stock hold follows the line as it is now.
      await clearAttentionIfSettled(ctx, id);
      const fresh = (await ctx.get(`${ONLINE_ORDERS_PATH}/${id}`)) || order;
      const key = line.pid && line.sizeKey ? `${line.pid}/${line.sizeKey}` : null;
      if (key) { const want = holdRowsFor(fresh); await ctx.db.ref(`${ONLINE_RESERVATIONS_PATH}/${key}/${id}`).set(want[key] ? { ...want[key], at: ctx.now } : null); }
      await ctx.db.ref(`${ONLINE_ORDERS_PATH}/${id}/lines/${i}/resolution/log/item_found_${f.rid}`).set(clean({
        at: ctx.now, action: "item_found", note: `Item found by ${f.by?.name || f.by?.uid || "the packer"}: it was ${f.prevStatus || "unavailable"}, now with the packer${notes.length ? ` (${notes.join("; ")})` : ""}`, by: f.by?.name || null,
      }));
      await ctx.db.ref(base).set(clean({ state: "done", at: ctx.now, notes }));
      ctx.log?.(`  ✓ ${order.orderNumber ? `#${order.orderNumber}` : id} line ${i + 1}: Item found by ${f.by?.name || "the packer"} — search cancelled${notes.length ? `: ${notes.join("; ")}` : ""}`);
      ctx.summary && (ctx.summary.itemFound = (ctx.summary.itemFound || 0) + 1);
      any = true;
    } catch (e) {
      const attempts = (Number(f.cleanup?.attempts) || 0) + 1;
      ctx.log?.(`  ✗ ${id} line ${i + 1}: Item found cleanup failed (${String(e?.message || e)}); attempt ${attempts}`);
      await ctx.db.ref(base).update(attempts >= MAX_ATTEMPTS ? { state: "failed", attempts, error: String(e?.message || e).slice(0, 160) } : { attempts }).catch(() => {});
    }
  }
  return any;
}

/**
 * Every tick, for EVERY order whatever its status (the packer packs within minutes of the tap): finish what a claim left to do — the
 * stock put-back a callable that died after the claim never ran, and the cancelling of the search. The queue row the callable writes
 * BEFORE its claim is the index; a row whose claim never landed is dropped after 10 minutes. → number of lines worked on.
 */
export async function sweepItemFound(ctx) {
  let rows = {}; // the queue is tiny work, not data: a row is deleted as soon as its line is done
  try { rows = (await ctx.db.ref(QUEUE_PATH).get()).val() || {}; } catch (e) { ctx.log?.(`  ✗ item-found queue unreadable (${String(e?.message || e)})`); return 0; }
  let n = 0;
  for (const [key, row] of Object.entries(rows).slice(0, 50)) {
    const { orderKey, lineIndex } = row || {};
    if (!orderKey || !Number.isInteger(lineIndex)) { await ctx.db.ref(`${QUEUE_PATH}/${key}`).set(null); continue; }
    try {
      const line = (await ctx.db.ref(`${ONLINE_ORDERS_PATH}/${orderKey}/lines/${lineIndex}`).get()).val();
      if (!line?.itemFound) { if (ctx.now - (Number(row.at) || 0) > 10 * 60e3) await ctx.db.ref(`${QUEUE_PATH}/${key}`).set(null); continue; }
      if (line.itemFound.stock?.state === "pending") {
        const out = await resumeStock(ctx.db, { orderKey, lineIndex, by: "item_found:sweep", now: ctx.now });
        ctx.log?.(`  ✓ ${orderKey} line ${lineIndex + 1}: Item found put-back finished (${out})`); n++;
      }
      if (line.itemFound.cleanup?.state === "pending") {
        const order = (await ctx.get(`${ONLINE_ORDERS_PATH}/${orderKey}`)) || null;
        if (order && await applyItemFoundCleanups(ctx, orderKey, order)) n++;
      }
      const after = (await ctx.db.ref(`${ONLINE_ORDERS_PATH}/${orderKey}/lines/${lineIndex}/itemFound`).get()).val();
      if (after && after.stock?.state !== "pending" && after.cleanup?.state !== "pending") await ctx.db.ref(`${QUEUE_PATH}/${key}`).set(null);
    } catch (e) { ctx.log?.(`  ✗ item-found sweep ${key}: ${String(e?.message || e)}`); }
  }
  return n;
}

export const _test = { LINE_STATUS };
