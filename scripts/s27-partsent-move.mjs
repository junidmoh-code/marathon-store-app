#!/usr/bin/env node
// S27-HUBMOVE (Junid typed 18:05, 5 Dec): the 16 part-sent Central -> Marathon PE first-batch rows.
//  1) the unsent remainder becomes a Hub 2 <- Central request (same product, size, units), or is ADDED to an open
//     Hub 2 request for the same product+size if one exists. Where Hub 2 already holds a free unit, no Central leg is
//     needed (a new row would be retired at once as already_in_stock) and none is made.
//  2) the old row is CLOSED (status "closed" — not "cancelled", so no reader counts it as a rejection: refusal-writeoff
//     isRefusal, shelf-rejects, the engine cooldown and History's classifyRequest all key on cancelled+no cancelReason),
//     reason "moved to Hub 2 path, Junid 5 Dec". Not deleted. The tranche already sent is untouched (its own movement
//     and shipment line).
//  3) the old row's Marathon PE engine lock (refill_engine/open/marathon-pe/{pid}/{sk}) is released only if it still
//     names the old row, so the scan re-plans Marathon PE's need from Hub 2 (route marathon-pe: hub2).
// Reads by key / productId index only. Rollback file before any write.
//   --plan out.json --ids ids.json | --execute plan.json --rollback rb.json | --undo rb.json --execute
import { readFileSync, writeFileSync, existsSync } from "fs";
import { adminRequire } from "./adminRequire.mjs";
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
export const REASON = "moved to Hub 2 path, Junid 5 Dec";
const ACTOR = "system:s27-hubmove";
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();
const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const skOf = (s) => String(s).replace(/[.#$/[\]]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

async function plan(out) {
  const ids = JSON.parse(readFileSync(opt("--ids"), "utf8"));
  const lines = [];
  for (const id of ids) {
    const r = await val(`refill_requests/${id}`);
    if (!r) { lines.push({ id, skip: "missing" }); continue; }
    const sk = skOf(r.size);
    const remainder = num(r.qty);
    const ok = r.status === "open" && r.requestingLocation === "marathon-pe" && (r.createdFrom?.source || r.source) === "central" && num(r.sentQty) > 0 && remainder > 0 && !r.picking;
    const sib = (await db.ref("refill_requests").orderByChild("productId").equalTo(r.productId).once("value")).val() || {};
    const hub2Open = Object.entries(sib).filter(([k, x]) => x && x.status === "open" && x.requestingLocation === "hub2" && String(x.size) === String(r.size) && (x.createdFrom?.source || x.source) === "central");
    const [lockPe, lockHub2, cellHub2] = await Promise.all([val(`refill_engine/open/marathon-pe/${r.productId}/${sk}`), val(`refill_engine/open/hub2/${r.productId}/${sk}`), val(`stock/hub2/${r.productId}/${sk}`)]);
    const hub2Free = num(cellHub2?.qty);
    const name = await val(`products/${r.productId}/name`);
    let hub2Action;
    if (hub2Open.length) hub2Action = { kind: "add", refillId: hub2Open[0][0], qtyBefore: num(hub2Open[0][1].qty), add: remainder };
    else if (hub2Free >= remainder) hub2Action = { kind: "none_hub2_holds", hub2Qty: num(cellHub2?.qty) };
    else hub2Action = { kind: "create", qty: remainder };
    lines.push({ id, ok, name, productId: r.productId, size: r.size, sizeKey: sk, remainder, sentQty: num(r.sentQty), rowBefore: r, lockPe, lockPeOurs: !!lockPe && lockPe.refillId === id, hub2Action, hub2OpenCount: hub2Open.length });
  }
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), reason: REASON, lines }, null, 1));
  const L = lines.filter((l) => l.ok);
  console.log(JSON.stringify({ rows: lines.length, ok: L.length, notOk: lines.filter((l) => !l.ok).map((l) => [l.id, l.skip || "state"]), create: L.filter((l) => l.hub2Action.kind === "create").length, add: L.filter((l) => l.hub2Action.kind === "add").length, hub2Holds: L.filter((l) => l.hub2Action.kind === "none_hub2_holds").map((l) => l.name), unitsToHub2: L.filter((l) => l.hub2Action.kind !== "none_hub2_holds").reduce((n, l) => n + l.remainder, 0), peLocksOurs: L.filter((l) => l.lockPeOurs).length }));
}

async function execute(planFile, rbFile) {
  const P = JSON.parse(readFileSync(planFile, "utf8"));
  if (existsSync(rbFile)) throw new Error("rollback exists: " + rbFile);
  const rb = { at: new Date().toISOString(), reason: REASON, undo: "node scripts/s27-partsent-move.mjs --undo <this file> --execute", before: [], results: [] };
  // ROLLBACK FIRST: full before-state of every path this run can touch.
  for (const l of P.lines.filter((x) => x.ok)) {
    const [row, lockPe, hub2Row] = await Promise.all([val(`refill_requests/${l.id}`), val(`refill_engine/open/marathon-pe/${l.productId}/${l.sizeKey}`), l.hub2Action.kind === "add" ? val(`refill_requests/${l.hub2Action.refillId}`) : null]);
    rb.before.push({ id: l.id, row, lockPePath: `refill_engine/open/marathon-pe/${l.productId}/${l.sizeKey}`, lockPe, hub2RowId: l.hub2Action.kind === "add" ? l.hub2Action.refillId : null, hub2Row });
  }
  writeFileSync(rbFile, JSON.stringify(rb, null, 1));
  for (const l of P.lines.filter((x) => x.ok)) {
    const now = new Date().toISOString(), res = { id: l.id, name: l.name, size: l.size, remainder: l.remainder };
    try {
      // 1) Hub 2 leg first, so the remainder is never without a request.
      if (l.hub2Action.kind === "create") {
        const key = `s27ps_${l.id.replace(/^-/, "")}`; // deterministic: a rerun finds it instead of duplicating
        const ref = db.ref(`refill_requests/${key}`);
        const t = await ref.transaction((cur) => cur ? undefined : {
          createdAt: now, status: "open", requestingLocation: "hub2", productId: l.productId, size: l.size, qty: l.remainder,
          requestSource: "s27_partsent_move",
          createdFrom: { source: "central", via: "s27_partsent_move", movedFrom: l.id, forStore: "marathon-pe", by: ACTOR, reason: REASON },
        });
        res.hub2 = { kind: t.committed ? "created" : "existed", refillId: key };
      } else if (l.hub2Action.kind === "add") {
        const ref = db.ref(`refill_requests/${l.hub2Action.refillId}`);
        const t = await ref.transaction((cur) => {
          if (!cur || cur.status !== "open" || cur.picking) return undefined;
          if (cur.s27AddedFrom && cur.s27AddedFrom[l.id.replace(/^-/, "")]) return undefined; // already added (rerun)
          return { ...cur, qty: num(cur.qty) + l.remainder, s27AddedFrom: { ...(cur.s27AddedFrom || {}), [l.id.replace(/^-/, "")]: { qty: l.remainder, at: now, reason: REASON } } };
        });
        res.hub2 = { kind: t.committed ? "added" : "not_added", refillId: l.hub2Action.refillId, qtyAfter: t.snapshot.val()?.qty };
        if (!t.committed) { res.stopped = "hub2_add_refused"; rb.results.push(res); writeFileSync(rbFile, JSON.stringify(rb, null, 1)); continue; }
      } else res.hub2 = { kind: "none_hub2_holds" };
      // 2) close the old row (only if still open, unpicked, same remainder).
      const t2 = await db.ref(`refill_requests/${l.id}`).transaction((cur) => {
        if (!cur || cur.status !== "open" || cur.picking || num(cur.qty) !== l.remainder) return undefined;
        return { ...cur, status: "closed", cancelReason: REASON, closeReason: REASON, resolvedAt: now, resolvedBy: ACTOR, movedTo: res.hub2.refillId || "hub2_holds" };
      });
      res.closed = t2.committed;
      // 3) release the Marathon PE lock only if it still names this row.
      if (t2.committed) {
        const t3 = await db.ref(`refill_engine/open/marathon-pe/${l.productId}/${l.sizeKey}`).transaction((cur) => (cur && cur.refillId === l.id ? null : undefined));
        res.peLockReleased = t3.committed;
      }
    } catch (e) { res.error = String(e?.message || e).slice(0, 300); }
    rb.results.push(res);
    writeFileSync(rbFile, JSON.stringify(rb, null, 1));
  }
  console.log(JSON.stringify({ done: rb.results.length, closed: rb.results.filter((r) => r.closed).length, hub2: rb.results.map((r) => r.hub2?.kind), locks: rb.results.filter((r) => r.peLockReleased).length, errors: rb.results.filter((r) => r.error || r.stopped) }));
}

async function undo(rbFile) {
  const rb = JSON.parse(readFileSync(rbFile, "utf8"));
  for (const b of rb.before) {
    const r = rb.results.find((x) => x.id === b.id) || {};
    const up = {};
    if (r.closed) up[`refill_requests/${b.id}`] = b.row;
    if (r.peLockReleased) up[b.lockPePath] = b.lockPe;
    if (r.hub2?.kind === "created") up[`refill_requests/${r.hub2.refillId}/status`] = "cancelled", up[`refill_requests/${r.hub2.refillId}/cancelReason`] = "s27_partsent_move_undone";
    if (r.hub2?.kind === "added" && b.hub2Row) up[`refill_requests/${b.hub2RowId}`] = b.hub2Row;
    await db.ref().update(up);
    console.log(b.id, Object.keys(up).length, "paths restored");
  }
}

if (opt("--plan")) await plan(opt("--plan"));
else if (opt("--undo") && argv.includes("--execute")) await undo(opt("--undo"));
else if (opt("--execute") && opt("--rollback")) await execute(opt("--execute"), opt("--rollback"));
else console.log("usage: --plan out --ids ids.json | --execute plan --rollback rb | --undo rb --execute");
process.exit(0);
