// ─── S32: which products are still on a special price, and were they restocked? ──
// READ-ONLY. Usage: node scripts/specials/find-restocked-specials.mjs [--json out.json]
//
// How a special is recorded today (live, 8 Dec 2026):
//   • /specials/{pid} (the Specials card) — wasPrice + startedAt. EMPTY on live.
//   • bf_sales_2026 (BF Candidates) — additive bfSale, base price never touched;
//     every sale ended 30 Nov, the till stopped charging them by itself.
//   • The pre-BF specials were set as ordinary price edits — mostly single
//     edits on the product page (22 Nov: sneakers to R450) plus Bulk Price
//     Change "fixed price" batches. Their original price is the batch line's
//     from.retailPrice — the audited record written in the same atomic update
//     as the price change.
// A product counts as "still on special" when a single_edit/bulk_change in the
// BF window (SINCE..UNTIL) LOWERED its retail price and its live retailPrice
// still equals that batch's to.retailPrice.
// Proven (group A) = the audited from-price exists AND the cut looks like a
// special, not a correction: at least 10% off, and the product was not created
// within 3 days of the cut (a fresh product repriced = fixing a typo). Anything
// else restocked goes to group B for Junid.
// Restocked = a supplier receipt (see supplierReceipt.cjs) into Central or a hub
// AFTER the special was set.
import { db } from "./_db.mjs";
import { createRequire } from "module";
import { writeFileSync } from "fs";
const require = createRequire(import.meta.url);
const { isSupplierReceipt } = require("../../functions/specialRevert/supplierReceipt.cjs");
const { normalizeNetwork, locationOf } = require("../../functions/lib/network-registry.cjs");

const SINCE = process.env.SINCE || "2026-11-15T00:00:00Z";
const UNTIL = process.env.UNTIL || "2026-11-30T22:00:00Z"; // end of BF weekend, SAST
const out = process.argv.includes("--json") ? process.argv[process.argv.indexOf("--json") + 1] : null;

const registry = normalizeNetwork((await db.ref("network").get()).val());
const idx = (await db.ref("price_history_index").orderByKey().startAt("pb_" + Date.parse(SINCE)).get()).val() || {};
// every price batch since SINCE builds the chain (so a later edit is seen); only
// cuts inside the window can START a special
const batchIds = Object.keys(idx).filter((k) => ["single_edit", "bulk_change", "bulk_fill"].includes(idx[k].action) && !idx[k].restoredAt && !/\[PRICEFIX\]/.test(idx[k].label || "")).sort();
const untilMs = Date.parse(UNTIL);

// pid → chain of lowering lines, oldest first
const chains = {};
const recs = [];
for (let i = 0; i < batchIds.length; i += 40) recs.push(...await Promise.all(batchIds.slice(i, i + 40).map((id) => db.ref(`price_history/${id}`).get().then((s) => [id, s.val()]))));
for (const [id, rec] of recs) {
  for (const [pid, line] of Object.entries(rec?.lines || {})) {
    const from = line?.from?.retailPrice ?? null, to = line?.to?.retailPrice ?? null;
    if (!(typeof to === "number")) continue;
    (chains[pid] ||= []).push({ batchId: id, at: rec.at, atMs: rec.atMs, by: rec.byEmail || null, label: rec.label, name: line.name, from, to });
  }
}

const mvSnap = (await db.ref("stock_movements").orderByChild("ts").startAt(SINCE).get()).val() || {};
const receiptsByPid = {};
for (const [id, m] of Object.entries(mvSnap)) {
  if (!m || !isSupplierReceipt(m, (loc) => locationOf(registry, loc))) continue;
  (receiptsByPid[m.productId] ||= []).push({ id, ts: m.ts, to: m.to, size: m.size, qty: m.qty, reason: m.reason ?? null });
}

const rows = [];
for (const [pid, chain] of Object.entries(chains)) {
  const p = (await db.ref(`products/${pid}`).get()).val();
  if (!p) continue;
  const cur = typeof p.retailPrice === "number" ? p.retailPrice : null;
  // the latest batch that wrote the live price
  let i = chain.length - 1;
  while (i >= 0 && chain[i].to !== cur) i--;
  if (i < 0) continue; // repriced since — not on the special any more
  const last = chain[i];
  // walk back through stacked specials to the first full price
  let first = last;
  for (let j = i - 1; j >= 0; j--) if (chain[j].to === first.from) first = chain[j];
  const original = first.from;
  if (!(typeof original === "number" && original > cur)) continue; // not a reduction
  const setAtMs = first.atMs;
  if (setAtMs > untilMs) continue; // cut after the BF window — not one of these specials
  const receipts = (receiptsByPid[pid] || []).filter((r) => Date.parse(r.ts) > setAtMs).sort((a, b) => a.ts.localeCompare(b.ts));
  const createdMs = /^p\d{13}$/.test(pid) ? Number(pid.slice(1)) : null;
  const why = [];
  if ((original - cur) / original < 0.10) why.push("cut under 10% (could be a correction)");
  if (createdMs && setAtMs - createdMs < 3 * 86400_000) why.push("product created within 3 days of the cut (could be a typo fix)");
  const group = receipts.length === 0 ? "C" : (why.length ? "B" : "A");
  rows.push({ group, why, pid, name: p.name || last.name, current: cur, original, setAt: first.at, setBy: first.by,
              evidence: chain.slice(chain.indexOf(first), i + 1).map((c) => `${c.batchId} ${c.from}→${c.to}`).join(" ; "),
              receipts });
}
rows.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
for (const g of ["A", "B", "C"]) {
  const r = rows.filter((x) => x.group === g);
  console.log(`\n== GROUP ${g} (${r.length}) ==`);
  for (const x of r) console.log(`${x.pid} | ${x.name} | now R${x.current} | original R${x.original} | set ${x.setAt} by ${x.setBy} | ${x.evidence}${x.receipts.length ? ` | first receipt ${x.receipts[0].ts} ${x.receipts[0].qty}×${x.receipts[0].size} → ${x.receipts[0].to} (${x.receipts.length} receipts)` : ""}${x.why.length ? ` | ${x.why.join("; ")}` : ""}`);
}
console.log(`\nprice batches scanned: ${batchIds.length}; movements since ${SINCE}: ${Object.keys(mvSnap).length}`);
if (out) writeFileSync(out, JSON.stringify(rows, null, 2));
process.exit(0);
