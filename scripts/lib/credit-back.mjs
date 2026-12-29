// ── May a line closed by store credit be opened again? (S179, Junid 29 Dec 2026) ──
// "The app refuses a size change or swap on a line that was closed when store credit was given (#3933, #3658). Fix [it]
// so the next one does not need a person."
//
// THE DANGER IS PAYING TWICE: the goods AND the money. So the answer is yes only when it is PROVEN, read live at this
// moment, that the customer does not hold the credit and is not getting the money another way:
//
//   TAKEN BACK    our ledger says that credit was voided / reversed, AND Shopify shows the credit used up and a manual
//                 debit of exactly that amount after it. Both are needed: credit SPENT AT A TILL is a manual debit on
//                 Shopify too (marathon-pos-app shopifyStoreCredit.js), so an empty balance on its own proves nothing.
//                 And the credit's note must not say the customer got the money or the goods another way (#3599).
//   NEVER LOADED  our ledger says the credit failed, and Shopify shows no credit of that amount since.
//
// and no refund, refund list, cash settlement or refund case stands beside it (order-money.mjs: credits removed on 28 and
// 29 Dec were removed BECAUSE the money goes back through PayFast). Anything unclear or unreadable is a no, in plain words.
// READS ONLY. Nothing here takes back, gives or changes a credit.
import { LINE_STATUS } from "../../src/utils/onlineOrders.js";
import { readMoneyRecords, refundOnRecord, LIVE_MONEY } from "./order-money.mjs";

export const TAKEN_BACK = new Set(["voided", "reversed"]);
/**
 * Why a credit was taken back stands only in its note. Most were taken back BECAUSE the customer got the money, or the
 * goods, another way: "customer refunded in cash in store" (#3599), "money goes back in refund batch 2", "the parcel was
 * also sent", "duplicate of the till credit". Any such word is a no; a person who knows better corrects the note first.
 */
export const NOTE_SAYS_NO = /refund|cash|\beft\b|payfast|\bbank|\bmoney\b|\bpaid\b|payment|in store|\btill\b|\bsent\b|delivered|collected|replacement|duplicate|instead|\breturn|repaid|reimburs|voucher/i;
const TILL_DEBITS = "pos/shopifyCreditDebits";
const DAY = 86400e3;
const rands = (c) => `R${(Number(c) / 100).toFixed(2).replace(/\.00$/, "")}`;
const cents = (m) => Math.round(Math.abs(Number(m?.amount)) * 100);
const tail = (g) => String(g ?? "").split("/").pop();

/** Is this a line closed because store credit was given for it? PURE. */
export const closedByCredit = (line) => line?.source?.status === LINE_STATUS.RESOLVED && line?.resolution?.outcome?.kind === "store_credit";

export const CREDIT_Q = `query($id: ID!) { order(id: $id) { id cancelledAt displayFulfillmentStatus totalRefundedSet { shopMoney { amount } }
  customer { id storeCreditAccounts(first: 5) { nodes { id balance { amount currencyCode } transactions(first: 100, reverse: true) { pageInfo { hasNextPage }
    nodes { __typename createdAt event amount { amount } ... on StoreCreditAccountCreditTransaction { id remainingAmount { amount } } ... on StoreCreditAccountDebitTransaction { id } } } } } } } }`;

/**
 * The judgement. PURE. → { ok: true, proof } | { ok: false, why }
 *   shopify     CREDIT_Q's order       records  order-money.mjs readMoneyRecords
 *   till        tillDebitsSince's { ids: Shopify transactions the tills took, busy: customers with a till debit unanswered }
 */
export function judgeCreditBack({ order, orderKey, i, line, shopify, records, till, now }) {
  const no = (why) => ({ ok: false, why: `${why}. The line stays closed` });
  const outcome = line?.resolution?.outcome;
  if (!closedByCredit(line)) return no("the line was not closed by store credit");
  if (order?.sourceStore && order.sourceStore !== "marathon") return no("the order is from another shop's website, whose credit cannot be checked here");
  if (line.escalationOverride && !line.escalationOverride.appliedAt) return no("a decision on this line is still being applied");
  if (line.resolution.money) return no("another refund or credit is recorded on this line");
  const ref = String(outcome.ref || "");
  const amount = Math.round(Number(outcome.amountCents) || 0);
  if (!ref || ref.includes(",") || !(amount > 0)) return no("the store credit on this line has no single clear reference");
  if (!records?.readable) return no(`Jamie's money records could not be read (${records?.why || "no answer"})`);
  const rows = records.money.filter((r) => r.kind === "credit" && r.reference === ref);
  if (rows.length !== 1) return no(`store credit ${ref} is ${rows.length ? "more than once" : "not"} in our money records`);
  const row = rows[0];
  if (Number(row.amount_cents) !== amount) return no(`store credit ${ref} is ${rands(row.amount_cents)} in our money records but ${rands(amount)} on the line`);
  if (row.order_gid && tail(row.order_gid) !== String(orderKey)) return no(`store credit ${ref} belongs to another order`);

  // Shopify, now.
  if (!shopify?.id || tail(shopify.id) !== String(orderKey)) return no("the order could not be read on Shopify");
  if (shopify.cancelledAt) return no("the order is cancelled on Shopify");
  if (shopify.displayFulfillmentStatus === "FULFILLED") return no("the order is already sent, by Shopify's record");
  if (!shopify.totalRefundedSet?.shopMoney || !(cents(shopify.totalRefundedSet.shopMoney) === 0)) return no("Shopify shows a refund on this order");
  const accounts = shopify.customer?.storeCreditAccounts?.nodes;
  if (!Array.isArray(accounts)) return no("the customer's store credit could not be read on Shopify");
  if (accounts.some((a) => a.transactions?.pageInfo?.hasNextPage !== false)) return no("the customer has too many store credit entries to check by itself");
  const txs = accounts.flatMap((a) => a.transactions.nodes.map((t) => ({ ...t, at: Date.parse(t.createdAt), cents: cents(t.amount), balance: cents(a.balance), account: a.id })));
  if (till.busy.has(String(shopify.customer.id))) return no("the customer's store credit is being used at a till, or that payment is not settled yet");
  const isCredit = (t) => t.__typename === "StoreCreditAccountCreditTransaction";
  const isDebit = (t) => t.__typename === "StoreCreditAccountDebitTransaction";
  const loaded = row.shopify_id ? txs.find((t) => isCredit(t) && t.id === row.shopify_id) : null;
  const left = loaded ? cents(loaded.remainingAmount) : null;

  if (loaded && left === loaded.cents) return no(`the ${rands(amount)} store credit (${ref}) is still on the customer's account. It must be taken back first`);
  if (loaded && !(left === 0)) return no(`the ${rands(amount)} store credit (${ref}) is partly used: ${Number.isFinite(left) ? rands(left) : "part"} of it is left`);

  // Money going back another way, or a second credit for the same line.
  const other = refundOnRecord(records, i, { creditRow: row });
  if (other) return no(`${other}, so the customer could get the goods and the money`);
  const elsewhere = (r) => r.line_key === "delivery-fee" || (() => { const m = /^line_choice:([^:]*):(\d+)$/.exec(String(r.line_key || "")) || /^(R-\d+)-L(\d+)$/.exec(String(r.line_key || "")); return !!m && Number(m[2]) !== i; })();
  const second = records.money.find((r) => r.kind === "credit" && r.id !== row.id && !r.released_at && LIVE_MONEY.has(String(r.status)) && !elsewhere(r));
  if (second) return no(`another store credit of ${rands(second.amount_cents)} (${second.reference || `entry ${second.id}`}) may be for this line`);

  const base = { ref, amountCents: amount, ledgerId: Number(row.id), ledgerStatus: String(row.status), checkedAt: now };
  if (TAKEN_BACK.has(String(row.status))) {
    const note = String(row.note || "").replace(/\s+/g, " ").trim();
    if (!note) return no(`our records do not say why store credit ${ref} was taken back`);
    if (NOTE_SAYS_NO.test(note)) return no(`store credit ${ref} was taken back for another reason, by its note: "${note.slice(0, 160)}"`);
    if (!loaded) return no(`store credit ${ref} is marked taken back, but Shopify does not show it was ever loaded`);
    if (loaded.cents !== amount) return no(`store credit ${ref} is ${rands(loaded.cents)} on Shopify, not ${rands(amount)}`);
    const after = txs.filter((t) => t.account === loaded.account && t.id !== loaded.id && !(t.at < loaded.at));
    if (after.some((t) => !isCredit(t) && !isDebit(t))) return no("the customer's store credit has an entry this check does not know");
    const debits = after.filter(isDebit);
    if (debits.some((t) => t.event !== "ADJUSTMENT")) return no("the customer has spent store credit since it was given");
    if (debits.some((t) => till.ids.has(t.id))) return no("the customer has spent store credit at a till since it was given");
    const debit = debits.find((t) => t.cents === amount);
    if (!debit) return no(`Shopify shows no single take-back of ${rands(amount)} for store credit ${ref}`);
    if (after.some((t) => isCredit(t) && !(t.at < debit.at))) return no("store credit was given again after this one was taken back");
    if (debit.balance !== 0 && after.some((t) => isCredit(t) && t.cents === amount)) return no("the customer has another credit of the same amount, so it is not clear which one was taken back");
    return { ok: true, proof: { ...base, how: "taken_back", creditId: loaded.id, debitId: debit.id, debitAt: debit.at } };
  }
  if (String(row.status) === "failed" && !row.shopify_id) {
    const since = Math.min(Number(row.at) || 0, Number(outcome.at) || Infinity) - DAY;
    if (txs.some((t) => isCredit(t) && !(t.at < since) && t.cents === amount)) return no(`our records say store credit ${ref} failed, but Shopify shows ${rands(amount)} given around then`);
    return { ok: true, proof: { ...base, how: "never_loaded" } };
  }
  return no(loaded ? `the ${rands(amount)} store credit (${ref}) is used up, and our records do not say it was taken back. The customer may have spent it` : `store credit ${ref} is "${row.status}" in our records and not found on the customer's account`);
}

// A push id starts with its time (8 characters): sale ids are push ids and lead the tills' debit keys, so one key range
// reads only the days that matter, never the whole node.
const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
export function pushTime(ms) { let t = Math.max(0, Math.floor(ms)); let s = ""; for (let k = 0; k < 8; k++) { s = PUSH[t % 64] + s; t = Math.floor(t / 64); } return s; }
/** The tills' store credit debits since `sinceMs` (sales begun up to 7 days before). → { ids, busy } */
export async function tillDebitsSince(db, sinceMs) {
  const snap = await db.ref(TILL_DEBITS).orderByKey().startAt(pushTime(sinceMs - 7 * DAY)).get();
  const rows = Object.values(snap.val() || {}).filter((r) => r && typeof r === "object");
  return {
    ids: new Set(rows.map((r) => r.transactionId).filter(Boolean).map(String)),
    // Claimed at a till with no answer recorded: Shopify may already show the debit, and nothing here names it.
    busy: new Set(rows.filter((r) => !r.transactionId && r.state === "debiting").map((r) => String(r.ownerId))),
  };
}

/** The live check. deps: { db, graphql?, records?: (orderNumber) => records, now? }. Never throws: unreadable is a no. */
export async function creditBackCheck({ order, orderKey, i, line }, { db, graphql = null, records = readMoneyRecords, now = Date.now() }) {
  try {
    if (!graphql) { await import("../shopify/env.mjs"); ({ graphql } = await import("../shopify/client.mjs")); }
    const [answer, recs, till] = await Promise.all([
      graphql(CREDIT_Q, { id: `gid://shopify/Order/${orderKey}` }),
      records(order.orderNumber || String(order.shopifyName || "").replace(/\D/g, "")),
      tillDebitsSince(db, Number(line?.resolution?.outcome?.at) || now - 60 * DAY),
    ]);
    return judgeCreditBack({ order, orderKey, i, line, shopify: answer?.order, records: recs, till, now });
  } catch (e) {
    return { ok: false, why: `the store credit could not be checked (${String(e?.message || e).slice(0, 160)}). The line stays closed: try again in a few minutes` };
  }
}
