// ── THE line swap: one website-order line becomes another product ────────────
// The ONE implementation every swap goes through (docs/ONLINE-ORDERS.md § Swap):
//   • Jimmy (marathon-dm-agent) — through scripts/swap-online-order-line.mjs
//   • the POS "Replace" button — the POS writes a swap request on the order and
//     the Mac mini's poller applies it here (scripts/shopify/onlineOrders/swapRequests.mjs)
//   • the customer agent's "pick N" builds its line with swappedLine() below,
//     so the record a customer's pick leaves is the record a manual swap leaves.
//
//   1. the line becomes the new product, routed by the app's own route against
//      FREE stock (live units minus other web orders' holds and this order's
//      other lines): footwear → the hubs (pick), then the shops' strips (display; 1 Dec 2026); anything else → Marathon PE,
//      Trophy (display), then Hub 2 (pick). The poller's next pass creates the
//      new hub order (a fresh three-letter code: routeGen + 1) or Display Checks
//      strip entry, exactly as for a fresh line, and the parcel estimate.
//   2. the old line's list state goes: hub order(s) still incoming are removed;
//      a display entry still open is closed (tombstone, "cancelled"); an open
//      escalation request is withdrawn (escalate.mjs withdrawRequest) and its
//      registry row dropped.
//   3. RETURN TO SHELF: an item already handed over (a hub order the hub sent,
//      a strip entry answered "Handed over", a line confirmed in hand) is with
//      the packer. Nothing was ever deducted for it, so no stock moves: it goes
//      back where it came from. /online_orders/{id}/returns/{i}_{gen} says so on
//      the card; the hub order is stamped `returnToShelf` (its queue card says
//      so); a Trophy item gets a "Put back" row on Trophy's Website orders strip.
//   4. holds: recomputed from the swapped order (holdRowsFor) for the old and
//      the new product, so the counts are right the moment the swap lands;
//      Shopify's inventory sync is nudged for both products.
//
// Nothing here moves stock and nothing here edits the Shopify order (no
// write_orders scope): the Pack deducts the replacement from its routed
// location and fulfils the original Shopify line item; the reconciler then
// pushes both variants from app stock (poll.mjs marks the original dirty after
// the fulfilment). Money is never moved here: the caller decides (the agent's
// money() path).
//
// Refused: a packed / cancelled / closed order (the agent's follow-up path owns
// a packed one), a line moved / resolved / cancelled, a size the product does
// not have, no free unit anywhere on the route, a dearer item without a price
// decision, a line that changed since the person looked at it (`expect`). Money
// being issued this very minute only delays it (moneyBusy: retried). An unsettled
// credit/refund task NEVER refuses a swap (Junid, 15 Nov 2026): it is voided.
//
// MONEY: A LEDGER PER LINE (Junid, 5 Nov 2026, COMMIT 6: "a line may be replaced
// any number of times"). Every swap recomputes from scratch against what the
// customer paid for the line (paidCents: originalUnitPriceCents × qty), minus any
// money already given back for it (resolution.money done): what is left
// minus the new item's price is store credit owed (positive) or a difference to
// collect (negative, a price decision needed: the caller's payment-confirmed path
// or Junid's command). The previous swap's credit or extra is SUPERSEDED, never
// stacked; the ledger is on the line: { paidCents, settledCents, nowCents,
// creditCents, extraCents, swaps, at }.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { routeLine, availableAt, ROUTED_LOCATIONS, STRIP_SHOPS } from "../shopify/onlineOrders/routing.mjs";
import { readHoldsCell } from "../shopify/onlineOrders/holdsCell.mjs";
import { placeName, linesOf, holdRowsFor, displayKey } from "../shopify/onlineOrders/orderModel.mjs";
import { withdrawRequest, ESCALATIONS_PATH } from "../shopify/onlineOrders/escalate.mjs";
import { websitePriceFor, upliftPathFor } from "../../functions/lib/web-price-rule.mjs";
import { paidCents, rands, lineLedger, swapResolution } from "../online/agent/core.mjs";
import { ONLINE_ORDERS_PATH, ONLINE_RESERVATIONS_PATH, PACKING_STORE, LINE_STATUS, ONLINE_RETURN_KIND, ORDER_STATUS, deriveOrderStatus } from "../../src/utils/onlineOrders.js";
import { closedByCredit, creditBackCheck } from "./credit-back.mjs";
import { stockSizeKey } from "../../src/utils/sizeKey.js";
import { productIsFootwear } from "../../src/utils/footwearLine.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIRTY_PATH = "shopify_inventory_dirty";
const clean = (v) => JSON.parse(JSON.stringify(v ?? null));

/** firebase-admin's database from the functions package and the reconciler key (callers may pass their own `db`). */
export function openDb({ keyFile = path.join(process.env.HOME || "", ".config", "marathon", "shopify-reconciler-sa.json"), databaseURL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" } = {}) {
  const require = createRequire(path.join(HERE, "..", "..", "functions", "package.json"));
  const admin = require("firebase-admin");
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(require(keyFile)), databaseURL });
  return { db: admin.database(), admin };
}

// The ledger is core.mjs's (one formula for every swap path; COMMIT 6). Re-exported for the callers that import it here.
export { lineLedger };

/** "Customer agreed to pay the difference" / "we absorb it" — the only ways a dearer item is allowed. */
export const PRICE_DECISIONS = Object.freeze(["customer_pays", "we_absorb"]);
/**
 * A line in one of these states cannot be swapped. The one exception (S179, Junid 29 Dec 2026: #3933, #3658): a line closed
 * by STORE CREDIT is opened again by the swap itself, but only when credit-back.mjs has just proven that the customer no
 * longer holds that credit and is not getting the money another way. Credit still there, partly spent or unclear: refused
 * in plain words, nothing written. The swap never takes a credit back. Who, when and on what proof stays on the order
 * (`reopenedLines`) and the line (`resolution.takenBack`), and an order closed because that was its last line is open again.
 */
const NOT_SWAPPABLE = new Set([LINE_STATUS.MOVED, LINE_STATUS.RESOLVED, LINE_STATUS.CANCELLED]);
const CLOSED_ORDER = new Set(["packed", "cancelled", "fulfilled_elsewhere", "closed", "release_requested"]);

const lineLabel = (l) => `${l?.title || "?"}${l?.size && l.size !== "_" ? ` ${l.size}` : ""}`;
const whoName = (by) => (typeof by === "string" ? by : by?.name || null);
const saDate = (ms) => new Date(ms + 2 * 3600e3).toISOString().slice(0, 10);

/** What the line WAS, kept on the swapped line (the card strikes it through: "Replaced by …, who, when"). */
export function swapFromRecord(line, { at, by = null, via, hubOrders = [], requestId = null }) {
  return clean({
    pid: line.pid, size: line.size ?? null, sizeKey: line.sizeKey ?? null, title: line.title,
    photoUrl: line.photoUrl ?? null, unitPriceCents: line.unitPriceCents,
    locationId: line.source?.locationId ?? null, status: line.source?.status ?? null,
    ...(hubOrders.length ? { hubOrders } : {}),
    // What the clean-up (afterSwap) needs to run again after a crash: the old
    // strip entry and the old escalation (its open request is withdrawn).
    ...(!hubOrders.length && line.source?.entryKey ? { entryKey: line.source.entryKey } : {}),
    ...(line.escalation ? { escalation: line.escalation } : {}),
    qty: Number(line.qty) || 1,
    at, by, via,
    ...(requestId ? { requestId } : {}),
  });
}

/**
 * PURE: the swapped line. `item` = { pid, size, sizeKey, title, photoUrl, category,
 * isFootwear?, barcode?, priceCents, locationId, status }. The escalation goes (a
 * fresh line), routeGen moves on (a fresh hub code / strip key), what was paid
 * stays (originalUnitPriceCents), and `resolution` is the caller's (the agent
 * closes its conversation in it).
 */
export function swappedLine(cur, item, { swappedFrom, outcome, resolution, at = null }) {
  // The old item's customer-wait mark goes with it: the new line is settled by this swap (5 Nov 2026, #1866).
  const { escalation: _e, escalationOverride: _o, awaitingCustomer: _w, ...rest } = cur;
  // The line's money, from scratch, the same for every caller (COMMIT 6): what was paid, given back, now, owed.
  // A payment this swap records (resolution.moneyIn) is in the saved ledger too (CodeRabbit on #848): the line's balance and
  // its payment record agree.
  const lg = lineLedger(resolution?.moneyIn ? { ...cur, resolution: { ...(cur.resolution || {}), moneyIn: resolution.moneyIn } } : cur, { priceCents: item.priceCents });
  // extraCents is what the customer has not paid for what ships (never a credit of ours now too big: owedToUsCents).
  const ledger = { paidCents: lg.paidCents, settledCents: lg.settledCents, nowCents: lg.nowCents, creditCents: lg.creditCents, extraCents: lg.unpaidCents, ...(lg.owedToUsCents > 0 ? { owedToUsCents: lg.owedToUsCents } : {}), swaps: (Number(cur.ledger?.swaps) || (cur.swappedFrom ? 1 : 0)) + 1, at: at ?? outcome?.at ?? null,
    // A dearer item: who settles the difference is on the ledger too (review of #846): the customer pays it (to collect),
    // or we absorb it.
    ...(lg.unpaidCents > 0 && outcome?.priceDecision ? { priceDecision: outcome.priceDecision, toCollectCents: outcome.priceDecision === "customer_pays" ? lg.unpaidCents : 0 } : {}) };
  return clean({
    ...rest,
    pid: item.pid, size: item.size, sizeKey: item.sizeKey || stockSizeKey(item.size), title: item.title,
    photoUrl: item.photoUrl ?? null, category: item.category ?? cur.category ?? null,
    ...(item.isFootwear != null ? { isFootwear: item.isFootwear } : {}),
    ...(item.barcode !== undefined ? { barcode: item.barcode ?? null } : {}),
    unitPriceCents: item.priceCents,
    originalUnitPriceCents: Number.isInteger(cur.originalUnitPriceCents) ? cur.originalUnitPriceCents : cur.unitPriceCents,
    // The product Shopify still lists (and fulfils) on this line, whatever
    // number of swaps later: pushed again after the fulfilment (poll.mjs).
    originalPid: cur.originalPid || cur.pid,
    swappedFrom, routeGen: (Number(cur.routeGen) || 0) + 1,
    escalationGen: (Number(cur.escalationGen) || 0) + 1,
    source: { locationId: item.locationId, status: item.status },
    resolution: resolution ?? { ...(cur.resolution || {}), outcome },
    ledger,
  });
}

// Free units per routed location for pid/sizeKey: live cells minus every other
// order's holds (availableAt) minus what THIS order's other lines hold there.
async function defaultAvailable({ get, orderKey, order, i, pid, sizeKey, displayFeedOn }) {
  const stockQty = {};
  for (const loc of ROUTED_LOCATIONS) stockQty[loc] = Number(await get(`stock/${loc}/${pid}/${sizeKey}/qty`)) || 0;
  // Website AND store customer-order holds (S76): a swap never lands on a reserved unit.
  const holdsCell = await readHoldsCell(get, pid, sizeKey);
  const free = availableAt({ stockQty, holdsCell, orderId: String(orderKey) });
  linesOf(order).forEach((l, k) => {
    if (k === i || l?.pid !== pid || String(l.sizeKey) !== sizeKey) return;
    const loc = l.source?.locationId;
    if (loc && free[loc] != null) free[loc] = Math.max(0, free[loc] - (Number(l.qty) || 0));
  });
  // A shop whose Display Checks are off can neither see nor close an entry.
  if (displayFeedOn) for (const shop of STRIP_SHOPS) if ((await displayFeedOn(shop)) === false) free[shop] = 0;
  return { stockQty, free };
}

/**
 * swapOnlineOrderLine({ orderKey, lineIndex, newPid, size, dry, allowHigher, priceDecision,
 *   by, via, expect, db, admin, increment, now, log, displayFeedOn })
 * → { ok, summary, plan, notes, refused?, creditCents, extraCents, returns }.
 * `summary` is the one line Jimmy relays ("#1776 updated: …" / "#1776 NOT changed: …").
 */
export async function swapOnlineOrderLine({
  orderKey, lineIndex, newPid, size, dry = false, allowHigher = false, priceDecision = null, paidInCents = null, paidInRef = null, refuseIfFound = false,
  by = null, via = "cli", requestId = null, expect = null, db = null, admin = null, increment = null, now = Date.now(), log = () => {}, displayFeedOn = null,
  creditCheck = creditBackCheck,
}) {
  // A payment amount, when given, is a positive whole number of cents (CodeRabbit on #848); null/0 means none.
  if (paidInCents != null && paidInCents !== 0 && !(Number.isInteger(paidInCents) && paidInCents > 0)) throw new Error(`paidInCents must be a positive whole number of cents (got ${paidInCents})`);
  const paidIn = paidInCents > 0 ? paidInCents : 0;
  // A paid-in amount always names its payment, compared trimmed and case-blind (Sonnet review of #851): with no reference, or
  // "PF-1" vs "pf-1 ", the once-per-order check could count one payment twice.
  const refKey = (r) => (r == null ? "" : String(r).trim().toLowerCase());
  if (paidIn > 0 && !refKey(paidInRef)) throw new Error("a paid-in amount needs its payment reference (paidInRef)");
  if (!db) ({ db, admin } = openDb());
  const get = async (p) => (await db.ref(p).get()).val();
  const inc = increment || (admin?.database?.ServerValue?.increment ? (n) => admin.database.ServerValue.increment(n) : null);
  const i = Number(lineIndex);
  const sizeKey = stockSizeKey(size == null || size === "" ? "_" : size);
  let ref = orderKey;
  const refuse = (why, extra = {}) => ({ ok: false, refused: why, summary: `#${ref} NOT changed: ${why}`, ...extra });

  if (!Number.isInteger(i) || i < 0) return refuse(`no line ${lineIndex}`);
  const order = await get(`${ONLINE_ORDERS_PATH}/${orderKey}`);
  if (!order) return refuse("no such order");
  ref = order.orderNumber || String(order.shopifyName || "").replace(/\D/g, "") || orderKey;
  const line = linesOf(order)[i];
  if (!line) return refuse(`no line ${i}`);
  // A re-sent item (a second parcel, docs/ONLINE-ORDERS.md) was sold by an earlier pack: a swap would ship a different
  // item with no sale (architect review 3).
  if (line.reship) return refuse(`line ${i} is a re-sent item already sold on ${line.reship.receiptNumber || line.reship.saleId || "the first parcel's sale"}; it is never swapped`);
  if (order.status === "packed") return refuse("the order is packed: a swap now ships as a follow-up (the store customer agent's path)");
  // Closed by store credit: judged below, live, once everything else about the swap is known to be possible.
  const reopening = closedByCredit(line);
  // An order closed only because every line on it was settled opens again with this line; any other closed order never does.
  const mayOpen = (o) => reopening && o.status === ORDER_STATUS.CLOSED && !o.cancelledAt && deriveOrderStatus({ ...o, status: ORDER_STATUS.NEW }, { enabled: true }) === ORDER_STATUS.CLOSED;
  if (CLOSED_ORDER.has(order.status) && !mayOpen(order)) return refuse(`the order is ${order.status}`);
  if (NOT_SWAPPABLE.has(line.source?.status) && !reopening) return refuse(`line ${i} is ${line.source.status}`);
  // ITEM FOUND (17 Dec 2026): the packer has the original in hand. Jamie (the CLI, --refuse-if-found) never swaps such a line; the POS Replace (a person) may.
  if (refuseIfFound && line.itemFound) return refuse(`line ${i}: the packer found the item (Item found) — the original ships; no swap`);
  if (expect && (expect.pid !== line.pid || String(expect.sizeKey ?? "") !== String(line.sizeKey ?? ""))) return refuse("the line changed since it was looked at (someone swapped or rerouted it)");
  const product = await get(`products/${newPid}`);
  if (!product) return refuse(`no product ${newPid}`);
  const sizes = (Array.isArray(product.sizes) ? product.sizes : Object.values(product.sizes || {})).map((s) => stockSizeKey(s));
  if (sizes.length && !sizes.includes(sizeKey)) return refuse(`${product.name} has no size ${sizeKey} (sizes: ${sizes.join(", ")})`);
  if (line.pid === newPid && String(line.sizeKey ?? "_") === sizeKey) return refuse("the line already is that product and size");
  if (priceDecision != null && !PRICE_DECISIONS.includes(priceDecision)) return refuse(`unknown price decision ${priceDecision}`);

  // ANY number of swaps (the ledger above): the money is recomputed from what was paid, never stacked.
  // THE WEBSITE PRICE (Junid, 17 Dec 2026): the customer paid the website price, so the replacement is priced at what a website
  // customer would pay for it today (functions/lib/web-price-rule.mjs — the rule that publishes), never its store price. A price
  // that cannot be read stops the swap: it is never worked out at the store price instead.
  // The order's OWN store decides which uplift node prices it (Concrete has its own), not the process that applies the swap.
  let web;
  try { web = await websitePriceFor(get, newPid, { uplift: upliftPathFor(order.sourceStore), product }); } catch (e) { return refuse(`the website price of ${product.name} could not be read (${String(e?.message || e)}): try again in a minute`); }
  if (!web) return refuse(`${product.name} has no retail price`);
  // A same-product swap (another size of what they ordered) stays free: priced at what they paid, whatever the website price is today.
  const sameProduct = line.pid === newPid || (line.originalPid && line.originalPid === newPid);
  const priceCents = sameProduct && paidCents(line) > 0 ? Math.round(paidCents(line) / Math.max(1, Number(line.qty) || 1)) : web.cents;
  const ledger = lineLedger(line, { priceCents, now });
  // MONEY NEVER BLOCKS PACKING (Junid, 15 Nov 2026). A payment being made this very minute only DELAYS the swap (the POS
  // request stays pending and is tried again next tick). An unsettled credit/refund task (manual for Junid, a lost answer,
  // a payer that died) is VOIDED by this swap and the money recomputed (paid − what ships now); Junid is told it is
  // cancelled. The only money condition that stops a swap is the customer not having paid for what would ship.
  if (ledger.busy) return refuse("try again in a minute", { moneyBusy: true });
  // Everything paid for the line went back to the customer's own payment (a refund in full): nothing is left to swap against.
  if (ledger.paidCents > 0 && paidCents(line) > 0 && ledger.refundedCents >= paidCents(line)) return refuse(`line ${i} was refunded in full (${rands(ledger.refundedCents)}): nothing is left to swap against`);
  // A credit we already gave that is now too big never makes the customer owe: it is owed back to us (emailed to Junid).
  const judged = ledger.unpaidCents > 0 ? { ok: false, extraCents: ledger.unpaidCents } : { ok: true, creditCents: ledger.creditCents };
  const paid = ledger.paidCents - ledger.refundedCents;
  if (!judged.ok && !priceDecision && !allowHigher) {
    return refuse(`${product.name} costs ${rands(judged.extraCents)} more than the ${rands(paid)} paid — the customer must agree to pay it, or we absorb it`, { extraCents: judged.extraCents });
  }

  const { stockQty, free } = await defaultAvailable({ get, orderKey, order, i, pid: newPid, sizeKey, displayFeedOn });
  const isFootwear = productIsFootwear(product);
  const qty = Math.max(1, Number(line.qty) || 1);
  const pieces = routeLine({ qty, isFootwear, available: free });
  const piece = pieces[0];
  if (!piece || !piece.locationId || pieces.length > 1) {
    return refuse(`no free unit of ${product.name}${sizeKey === "_" ? "" : ` size ${sizeKey}`} on the route (free: ${ROUTED_LOCATIONS.map((l) => `${placeName(l)} ${free[l] ?? 0}`).join(", ")})`);
  }

  const oldKeys = Array.isArray(line.source?.orderKeys) ? line.source.orderKeys : [];
  const oldEntry = !oldKeys.length && line.source?.entryKey ? line.source.entryKey : null;
  const esc = line.escalation;
  const plan = {
    order: `#${ref}`, line: i, from: lineLabel(line), to: `${product.name}${sizeKey !== "_" ? ` ${sizeKey}` : ""}`,
    oldSource: line.source || null, oldEscalation: esc ? { phase: esc.phase, request: esc.request || null } : null,
    stock: Object.fromEntries(ROUTED_LOCATIONS.map((l) => [l, { onHand: stockQty[l], free: free[l] ?? 0 }])),
    route: { locationId: piece.locationId, status: piece.status, place: placeName(piece.locationId) },
    price: { paidCents: ledger.paidCents, settledCents: ledger.settledCents, newCents: priceCents * qty, creditCents: judged.ok ? judged.creditCents : 0, extraCents: judged.ok ? 0 : judged.extraCents, owedToUsCents: ledger.owedToUsCents, decision: judged.ok ? null : (priceDecision || "allow_higher") },
    voids: ledger.voids && ledger.voids.amountCents > 0 ? ledger.voids : null,
    willRemoveHubOrders: oldKeys, willTombstoneEntry: oldEntry,
    willWithdrawRequest: esc?.phase === "await" && esc.request ? esc.request : null,
  };
  // A payment recorded with a swap is the difference this swap needs, never more (Sonnet review of #848, 1): a typo or a
  // stale amount is refused, nothing written.
  if (paidIn > 0 && !(plan.price.extraCents > 0)) return refuse(`a ${rands(paidIn)} payment was given, but this swap has no difference to pay; nothing written`, { plan });
  if (paidIn > plan.price.extraCents) return refuse(`the ${rands(paidIn)} payment given is more than the ${rands(plan.price.extraCents)} difference; check the amount, nothing written`, { plan });
  // THE CREDIT, live, last before the write (a dry run too): a refusal says what is wrong, and nothing is written.
  let creditProof = null;
  if (reopening) {
    const check = await creditCheck({ order, orderKey: String(orderKey), i, line }, { db, now });
    if (!check?.ok) return refuse(`line ${i + 1} was closed with store credit, and ${check?.why || "the credit could not be checked"}`, { plan, creditNotBack: true });
    creditProof = check.proof;
    plan.reopens = { orderWas: order.status, credit: creditProof };
  }
  const reopenedSay = reopening ? `. The line was closed by store credit ${creditProof.ref}, which was ${creditProof.how === "taken_back" ? "taken back" : "never loaded"}: opened again${order.courierHold ? ". The order still has a courier hold on it" : ""}` : "";
  const superseded = plan.voids ? ` The earlier ${rands(plan.voids.amountCents)} ${plan.voids.kind || "money"} task (${plan.voids.state}) is cancelled: do not issue it.` : "";
  const summary = `#${ref} updated: ${plan.from} → ${plan.to}, ${piece.status === "display" ? "display pick" : "pick"} raised at ${placeName(piece.locationId)}${superseded}${reopenedSay}`;
  if (dry) return { ok: true, dry: true, summary: `DRY RUN — ${summary}`, plan, creditCents: plan.price.creditCents, extraCents: plan.price.extraCents };
  // ── 1. The line — ONE transaction on the order, so it is atomic with what a
  // pack does: a pack claimed (or landed) since the read refuses the swap, and
  // the old item's basket tick / pair codes / who-ticked go in the same write
  // (the replacement must be confirmed in hand afresh).
  const swappedFrom = swapFromRecord(line, { at: now, by, via, hubOrders: oldKeys, requestId });
  const item = {
    pid: newPid, size: size == null || size === "" ? "_" : String(size), sizeKey, title: product.name,
    photoUrl: product.photoUrl || product.photo || null, category: product.category ?? null, isFootwear,
    barcode: product.barcodes?.[sizeKey] ?? (sizes.length <= 1 ? product.barcode ?? null : null),
    priceCents, locationId: piece.locationId, status: piece.status,
  };
  const outcome = clean({ kind: "swap", pid: newPid, size: item.size, creditCents: plan.price.creditCents, extraCents: plan.price.extraCents || null, priceDecision: plan.price.decision, at: now, by: whoName(by), via, ...(requestId ? { requestId } : {}) });
  const expectKey = `${line.pid}|${line.sizeKey ?? ""}|${line.source?.status ?? ""}|${Number(line.routeGen) || 0}`;
  let why = null;
  let busy = false;
  const res = await db.ref(`${ONLINE_ORDERS_PATH}/${orderKey}`).transaction((ord) => {
    if (ord == null) return null; // the cold pass; the server value decides
    if (ord.status === "packed" || (CLOSED_ORDER.has(ord.status) && !mayOpen(ord))) { why = `the order is ${ord.status}`; return undefined; }
    if (ord.packClaim || ord.pack) { why = "the order is being packed"; return undefined; }
    const cur = linesOf(ord)[i];
    if (refuseIfFound && cur?.itemFound) { why = "the packer found the item (Item found) — the original ships; no swap"; return undefined; } // found between the read and this write
    if (!cur || `${cur.pid}|${cur.sizeKey ?? ""}|${cur.source?.status ?? ""}|${Number(cur.routeGen) || 0}` !== expectKey) { why = "the line changed meanwhile"; return undefined; }
    // Reopening: exactly the settlement that was judged, never one written since.
    if (reopening && (JSON.stringify(cur.resolution) !== JSON.stringify(line.resolution) || JSON.stringify(cur.escalationOverride ?? null) !== JSON.stringify(line.escalationOverride ?? null))) { why = "the line's store credit record changed meanwhile"; return undefined; }
    // An open customer-agent conversation is closed: the line is settled by this swap.
    const conv = cur.resolution?.conversation;
    // A money slot that never moved money (pending / failed) is superseded by this swap's ledger; a settled one stays.
    const m = cur.resolution?.money;
    // A payment in flight, or money that moved since the read: only a retry (busy), never a refusal the packer sees.
    if (m && typeof m === "object" && m.state === "claimed" && !(ledger.voids && JSON.stringify(m) === JSON.stringify(line.resolution?.money ?? null))) { why = "try again in a minute"; busy = true; return undefined; }
    if (JSON.stringify(m ?? null) !== JSON.stringify(line.resolution?.money ?? null)) { why = "try again in a minute"; busy = true; return undefined; }
    // A completed money action moves to moneySettled; one that never moved money is kept as supersededMoney (doNotIssue).
    void conv;
    const resolution0 = swapResolution(cur.resolution, { now, outcome, closeConversation: via, owedToUsCents: plan.price.owedToUsCents });
    if (creditProof?.how === "taken_back") resolution0.takenBack = { ...cur.resolution.outcome, takenBackAt: creditProof.debitAt };
    // A difference the customer PAID for this dearer item counts as paid for the line (review of #847, spec; CodeRabbit on
    // #848): only a confirmed payment the caller passes (paidInCents, e.g. the PayFast difference) is "done". Junid's
    // "customer pays" decision is owed, not paid: recorded as to_collect (never counted) until a payment confirms it.
    // A payment reference counts once on the whole order (Sonnet review of #848, 2): a rerun with the same --paid-ref, on this
    // line or another, is refused, nothing written.
    if (paidIn && paidInRef) {
      const seenOn = Object.entries(Array.isArray(ord.lines) ? Object.fromEntries(ord.lines.map((l, k) => [k, l])) : ord.lines || {}).find(([, l]) => Object.values(l?.resolution?.moneyIn || {}).some((x) => x && refKey(x.ref) !== "" && refKey(x.ref) === refKey(paidInRef)));
      if (seenOn) { why = `payment ${paidInRef} is already counted on line ${Number(seenOn[0]) + 1}`; return undefined; }
    }
    const owedIn = !paidIn && plan.price.decision === "customer_pays" && plan.price.extraCents > 0 ? plan.price.extraCents : 0;
    const inEntry = paidIn ? clean({ amountCents: paidIn, state: "done", via: "payment", ref: String(paidInRef).trim(), at: now }) : owedIn ? clean({ amountCents: owedIn, state: "to_collect", via: "customer_pays", at: now }) : null;
    // Its own key, never the timestamp alone (CodeRabbit on #848): two swaps in one millisecond keep both entries.
    const inKey = (have) => { let k = `m${now}${requestId ? `-${String(requestId).replace(/[^\w-]/g, "")}` : ""}`; for (let n = 1; have && have[k]; n++) k = `m${now}-${n}`; return k; };
    const resolution = inEntry ? { ...resolution0, moneyIn: { ...(cur.resolution?.moneyIn || {}), [inKey(cur.resolution?.moneyIn)]: inEntry } } : resolution0;
    const next = { ...ord, lines: Array.isArray(ord.lines) ? [...ord.lines] : { ...ord.lines } };
    next.lines[i] = swappedLine(cur, item, { swappedFrom, outcome, resolution, at: now });
    // On the ORDER, not the line: a later re-route rebuilds the line, and who opened it on what proof must outlive that.
    if (reopening) next.reopenedLines = { ...(ord.reopenedLines || {}), [`${i}_${next.lines[i].routeGen}`]: { lineIndex: i, at: now, by, via, requestId, orderWas: ord.status, from: plan.from, to: plan.to, outcome: cur.resolution.outcome, override: cur.escalationOverride ?? null, proof: creditProof } };
    const drop = (node, key) => { if (node && typeof node === "object" && key in node) { const c = Array.isArray(node) ? [...node] : { ...node }; if (Array.isArray(c)) c[key] = null; else delete c[key]; return c; } return node; };
    next.basket = drop(ord.basket, i);
    next.basketBy = drop(ord.basketBy, i);
    for (const k of oldKeys) next.codesIn = drop(next.codesIn ?? ord.codesIn, k);
    if (reopening && ord.status === ORDER_STATUS.CLOSED) next.status = deriveOrderStatus({ ...next, status: ORDER_STATUS.NEW }, { enabled: true });
    next.updatedAt = now;
    return clean(next);
  });
  if (!res.committed || !res.snapshot.val()) return refuse(`${why || "the order changed meanwhile"}; nothing written`, { plan, ...(busy ? { moneyBusy: true } : {}) });
  const after = res.snapshot.val();
  const gen = Number(linesOf(after)[i]?.routeGen) || 0;
  const done = await afterSwap({ db, orderKey, i, order: after, swappedFrom, to: plan.to, newPid, newSizeKey: sizeKey, by, via, now, inc, route: piece });
  log(summary);
  for (const n of done.notes) log(`  ${n}`);
  return { ok: true, summary, plan, notes: done.notes, creditCents: plan.price.creditCents, extraCents: plan.price.extraCents, owedToUsCents: plan.price.owedToUsCents, voided: plan.voids, returns: done.returns, swappedFrom, gen };
}

/**
 * Steps 2–4 of a swap that has landed: the old line's list state, return to
 * shelf, the holds, Shopify's nudge. IDEMPOTENT — rebuilt from `swappedFrom`
 * alone, so a crash after the line was written is finished by running it
 * again (swapRequests.mjs resumes with it). → { notes, returns }
 */
export async function afterSwap({ db, orderKey, i, order, swappedFrom, to, newPid, newSizeKey, by, via, now, inc, route }) {
  const notes = [];
  const ref = order.orderNumber || orderKey;
  const gen = Number(linesOf(order)[i]?.routeGen) || 0;
  const oldKeys = Array.isArray(swappedFrom.hubOrders) ? swappedFrom.hubOrders : [];
  const from = lineLabel(swappedFrom);
  const back = { hubOrders: [], at: null };
  for (const k of oldKeys) {
    const r = await db.ref(`orders/${k}`).transaction((cur) => {
      if (cur == null) return null;
      if (cur.channel !== "online" || String(cur.onlineOrderId) !== String(orderKey) || Number(cur.onlineLineIndex) !== i) return undefined;
      // Not sent yet: gone from the hub's queue (the established cancel, as a
      // Shopify cancellation does) — the line's log and swappedFrom say why.
      if (cur.status === "incoming" || cur.status === "coming_tomorrow") return null;
      if (cur.status === "ready" || cur.status === "collected") {
        if (cur.returnToShelf) return undefined;
        return { ...cur, returnToShelf: clean({ at: now, by: whoName(by), orderNumber: order.orderNumber ?? null, swappedTo: to, note: `Website order #${ref} swapped this for ${to} — put it back on the shelf` }), updatedAt: new Date(now).toISOString() };
      }
      return undefined;
    });
    const left = r.snapshot?.val();
    if (left && left.returnToShelf && (left.status === "ready" || left.status === "collected")) {
      back.hubOrders.push(k);
      back.at = left.hub || swappedFrom.locationId || null;
      notes.push(`hub order ${k} was already sent by ${placeName(left.hub)}: marked RETURN TO SHELF`);
    } else if (!left) notes.push(`hub order ${k} cancelled (removed from ${placeName(swappedFrom.locationId)}'s queue)`);
    else notes.push(`hub order ${k} left as it is (${left.status}: the hub already answered it)`);
  }
  let handedEntry = false;
  const oldEntry = swappedFrom.entryKey || null;
  if (oldEntry && oldEntry.startsWith("displayChecks_active/")) {
    const r = await db.ref(oldEntry).transaction((cur) => {
      if (cur == null) return null;
      if (cur.status !== "open") return undefined;
      return { ...cur, status: "completed", result: "cancelled", completedAt: now, completedSaDate: saDate(now), completedBy: { name: "Website order line swapped" } };
    });
    const left = r.snapshot?.val();
    handedEntry = !!left && left.status === "completed" && left.result === LINE_STATUS.HANDED;
    notes.push(handedEntry ? "display entry was already handed over" : "display entry closed");
  }
  const esc = swappedFrom.escalation;
  if (esc?.phase === "await" && esc.request) {
    // The OLD line's quantity: the line already holds the new item. No WhatsApp leg here — an unclear
    // request is left alone and said in the swap notes.
    const rel = await withdrawRequest({ db, now }, String(orderKey), i, esc, { piece: Number(swappedFrom.qty) || null });
    const said = { cancel: "withdrawn", reduce: `reduced ${rel.before} → ${rel.after}`, gone: "already gone", busy: "left alone (already being worked on)", unclear: "left alone — this order's part could not be told; check it by hand" };
    notes.push(`escalation request ${esc.request.key} ${said[rel.action] || rel.action}`);
  }
  if (esc) await db.ref(`${ESCALATIONS_PATH}/${orderKey}_${i}`).set(null);

  const handed = swappedFrom.status === LINE_STATUS.HANDED || handedEntry || back.hubOrders.length > 0;
  const returns = [];
  if (handed) {
    const loc = back.at || swappedFrom.locationId || null;
    const rid = `${i}_${gen}`;
    const returnRec = clean({
      lineIndex: i, pid: swappedFrom.pid, size: swappedFrom.size ?? null, sizeKey: swappedFrom.sizeKey ?? null, title: swappedFrom.title, photoUrl: swappedFrom.photoUrl ?? null,
      qty: Number(swappedFrom.qty) || 1, locationId: loc, hubOrders: back.hubOrders.length ? back.hubOrders : null,
      swappedTo: to, at: now, by: whoName(by), via, state: "open",
    });
    // Trophy, Concrete and Pine see it on their own Website orders strip (the
    // packer is at Marathon PE, the packing store, so PE needs no entry).
    if (["trophy", "concrete", "marathon-pine"].includes(loc) && !back.hubOrders.length) {
      const key = `${displayKey(orderKey, i, gen)}__return`;
      returnRec.entryKey = `displayChecks_active/${loc}/${key}`;
      await db.ref(returnRec.entryKey).transaction((cur) => (cur == null ? clean({
        kind: ONLINE_RETURN_KIND, checkId: db.ref(`displayChecks_active/${loc}`).push().key,
        productId: swappedFrom.pid, productName: swappedFrom.title, size: swappedFrom.size == null || swappedFrom.size === "" ? "_" : String(swappedFrom.size), sizeKey: swappedFrom.sizeKey,
        dedupeKey: key, photoUrl: swappedFrom.photoUrl, qty: returnRec.qty, saleCount: returnRec.qty,
        status: "open", createdAt: now, activatedAt: now, activatedSaDate: saDate(now),
        orderId: String(orderKey), lineIndex: i, returnId: rid, ref: `#${ref}`, orderNumber: order.orderNumber ?? null,
        instruction: "Put back on the floor — the website customer swapped it",
      }) : undefined));
    }
    await db.ref(`${ONLINE_ORDERS_PATH}/${orderKey}/returns/${rid}`).transaction((cur) => (cur == null ? returnRec : undefined));
    returns.push(returnRec);
    notes.push(`RETURN TO SHELF: ${from} goes back to ${placeName(loc)} (nothing was deducted for it)`);
  }

  // One log entry per swap (a deterministic key: a re-run writes the same one).
  await db.ref(`${ONLINE_ORDERS_PATH}/${orderKey}/lines/${i}/resolution/log/swap_r${gen}`).set(clean({ at: now, action: "swapped", note: `${from} → ${to}${route ? ` at ${placeName(route.locationId)}` : ""}${handed ? " (old item: return to shelf)" : ""}`, by: whoName(by), via }));
  const fresh = (await db.ref(`${ONLINE_ORDERS_PATH}/${orderKey}`).get()).val() || order;
  const want = holdRowsFor(fresh);
  for (const key of new Set([swappedFrom.pid && swappedFrom.sizeKey ? `${swappedFrom.pid}/${swappedFrom.sizeKey}` : null, `${newPid}/${newSizeKey}`].filter(Boolean))) {
    await db.ref(`${ONLINE_RESERVATIONS_PATH}/${key}/${orderKey}`).set(want[key] ? { ...want[key], at: now } : null);
  }
  if (inc) for (const pid of new Set([swappedFrom.pid, newPid].filter(Boolean))) await db.ref(`${DIRTY_PATH}/${pid}`).set(inc(1));
  return { notes, returns };
}
