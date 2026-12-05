#!/usr/bin/env node
// S27-HUBMOVE (Junid typed 18:05, 5 Dec): the 16 part-sent Central -> Marathon PE first-batch rows.
//  ORDER (architect review: a lock-less Hub 2 row is not inbound to the engine, so the scan's pass-through would raise
//  a duplicate): --execute closes + releases locks; the scan runs; --fill-gaps then creates an explicit Hub 2 <- Central
//  row ONLY where no open Hub 2 <- Central row exists for that product+size, so no remainder is left without one.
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
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const req = adminRequire(import.meta.url);
export const REASON = "moved to Hub 2 path, Junid 5 Dec";
const ACTOR = "system:s27-hubmove";
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();
const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const { encodeSizeKey } = req(join(dirname(fileURLToPath(import.meta.url)), "..", "functions", "lib", "refill-engine.cjs"));
const skOf = (s) => encodeSizeKey(s);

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
  const rb = { at: new Date().toISOString(), reason: REASON, undo: "node scripts/s27-partsent-move.mjs --undo <this file> --execute", before: [], results: [], gaps: [] };
  // ROLLBACK FIRST: full before-state of every path this run can touch.
  for (const l of P.lines.filter((x) => x.ok)) {
    const [row, lockPe] = await Promise.all([val(`refill_requests/${l.id}`), val(`refill_engine/open/marathon-pe/${l.productId}/${l.sizeKey}`)]);
    rb.before.push({ id: l.id, productId: l.productId, size: l.size, sizeKey: l.sizeKey, remainder: l.remainder, row, lockPePath: `refill_engine/open/marathon-pe/${l.productId}/${l.sizeKey}`, lockPe });
  }
  writeFileSync(rbFile, JSON.stringify(rb, null, 1));
  for (const l of P.lines.filter((x) => x.ok)) {
    const now = new Date().toISOString(), res = { id: l.id, name: l.name, size: l.size, remainder: l.remainder };
    try {
      const t2 = await db.ref(`refill_requests/${l.id}`).transaction((cur) => {
        if (cur === null) return null; // first call runs on the empty local cache; the server value re-runs it
        if (cur.status !== "open" || cur.picking || num(cur.qty) !== l.remainder) return undefined;
        return { ...cur, status: "closed", cancelReason: REASON, closeReason: REASON, resolvedAt: now, resolvedBy: ACTOR, movedTo: "hub2_path" };
      });
      const after = t2.snapshot.val();
      res.closed = t2.committed || (after && after.status === "closed" && after.resolvedBy === ACTOR);
      if (!res.closed) res.notClosed = after ? { status: after.status, picking: !!after.picking, qty: after.qty } : "missing";
      if (res.closed) {
        const t3 = await db.ref(`refill_engine/open/marathon-pe/${l.productId}/${l.sizeKey}`).transaction((cur) => (cur == null || cur.refillId === l.id ? null : undefined));
        res.peLockReleased = t3.committed;
      }
    } catch (e) { res.error = String(e?.message || e).slice(0, 300); }
    rb.results.push(res);
    writeFileSync(rbFile, JSON.stringify(rb, null, 1));
  }
  console.log(JSON.stringify({ done: rb.results.length, closed: rb.results.filter((r) => r.closed).length, locks: rb.results.filter((r) => r.peLockReleased).length, problems: rb.results.filter((r) => !r.closed || r.error) }));
}

// After the scan: for each closed line, an open Hub 2 <- Central row for the product+size must exist (engine's or any).
// Where Hub 2 already holds a free unit, none is needed. Otherwise create the explicit row (deterministic key).
async function fillGaps(rbFile) {
  const rb = JSON.parse(readFileSync(rbFile, "utf8"));
  rb.gaps = rb.gaps || [];
  for (const b of rb.before) {
    const r = rb.results.find((x) => x.id === b.id);
    if (!r || !r.closed) continue;
    const sib = (await db.ref("refill_requests").orderByChild("productId").equalTo(b.productId).once("value")).val() || {};
    const hub2 = Object.entries(sib).filter(([k, x]) => x && x.status === "open" && x.requestingLocation === "hub2" && String(x.size) === String(b.size) && (x.createdFrom?.source || x.source) === "central");
    const pe = Object.entries(sib).filter(([k, x]) => x && x.status === "open" && x.requestingLocation === "marathon-pe" && String(x.size) === String(b.size));
    const cellHub2 = num((await val(`stock/hub2/${b.productId}/${b.sizeKey}`))?.qty);
    const g = { id: b.id, productId: b.productId, size: b.size, hub2Open: hub2.map(([k, x]) => ({ id: k, qty: x.qty, engine: !!x.createdFrom?.engine, passThrough: x.createdFrom?.passThrough || null })), peOpen: pe.map(([k, x]) => ({ id: k, qty: x.qty, source: x.createdFrom?.source || x.source || null })), hub2Qty: cellHub2 };
    if (!hub2.length && cellHub2 < b.remainder) {
      const key = `s27ps_${b.id.replace(/^-/, "")}`, now = new Date().toISOString();
      const t = await db.ref(`refill_requests/${key}`).transaction((cur) => cur ? undefined : {
        createdAt: now, status: "open", requestingLocation: "hub2", productId: b.productId, size: b.size, qty: b.remainder,
        requestSource: "s27_partsent_move", createdFrom: { source: "central", via: "s27_partsent_move", movedFrom: b.id, forStore: "marathon-pe", by: ACTOR, reason: REASON },
      });
      g.created = { refillId: key, committed: t.committed };
    } else g.created = null;
    rb.gaps = rb.gaps.filter((x) => x.id !== b.id).concat(g);
    writeFileSync(rbFile, JSON.stringify(rb, null, 1));
  }
  console.log(JSON.stringify(rb.gaps.map((g) => [g.size, g.productId, "hub2:" + g.hub2Open.map((h) => h.id + "x" + h.qty).join(","), "pe:" + g.peOpen.map((h) => h.id + "<-" + h.source).join(","), "hub2qty " + g.hub2Qty, g.created ? "CREATED " + g.created.refillId : ""])));
}

async function undo(rbFile) {
  const rb = JSON.parse(readFileSync(rbFile, "utf8"));
  for (const b of rb.before) {
    const r = rb.results.find((x) => x.id === b.id) || {};
    if (r.closed) await db.ref(`refill_requests/${b.id}`).transaction((cur) => (cur === null ? null : cur.status === "closed" && cur.resolvedBy === ACTOR ? b.row : undefined));
    if (r.peLockReleased && b.lockPe) await db.ref(b.lockPePath).transaction((cur) => (cur == null ? b.lockPe : undefined));
    const g = (rb.gaps || []).find((x) => x.id === b.id);
    if (g && g.created && g.created.committed) await db.ref(`refill_requests/${g.created.refillId}`).transaction((cur) => (cur === null ? null : cur.status === "open" ? { ...cur, status: "cancelled", cancelReason: "s27_partsent_move_undone", resolvedAt: new Date().toISOString() } : undefined));
    console.log(b.id, "undone");
  }
}

if (opt("--plan")) await plan(opt("--plan"));
else if (opt("--fill-gaps")) await fillGaps(opt("--fill-gaps"));
else if (opt("--undo") && argv.includes("--execute")) await undo(opt("--undo"));
else if (opt("--execute") && opt("--rollback")) await execute(opt("--execute"), opt("--rollback"));
else console.log("usage: --plan out --ids ids.json | --execute plan --rollback rb | --undo rb --execute");
process.exit(0);
