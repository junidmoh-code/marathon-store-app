// A line closed by store credit is opened again only when the credit is proven gone and no money goes back another way (S179).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRequire } from "node:module";
import { judgeCreditBack, creditBackCheck, pushTime, tillDebitsSince } from "./credit-back.mjs";
import { moneyRecordsOver, refundOnRecord, readMoneyRecords } from "./order-money.mjs";
import { swapOnlineOrderLine } from "./swap-line.mjs";
import { fakeDb, increment } from "../shopify/onlineOrders/fakeDb.testutil.mjs";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
let fetchGuard;
beforeEach(() => { fetchGuard = vi.spyOn(globalThis, "fetch").mockImplementation(() => { throw new Error("NETWORK IS FORBIDDEN IN TESTS"); }); });
afterEach(() => fetchGuard.mockRestore());

const T = (s) => Date.parse(s);
const NOW = T("2026-12-29T18:00:00Z");
const KEY = "9001";
const REF = "MC-C3658-1114";
const CREDIT = "gid://shopify/StoreCreditAccountCreditTransaction/1";
const ACC = "gid://shopify/StoreCreditAccount/5";
const CUST = "gid://shopify/Customer/7";

const line = (over = {}) => ({ pid: "SNK", size: "8", sizeKey: "8", qty: 1, title: "Air Runner", unitPriceCents: 84000, routeGen: 0, source: { status: "resolved" },
  resolution: { outcome: { kind: "store_credit", ref: REF, amountCents: 84000, at: T("2026-12-25T10:00:00Z"), by: "jamie" } }, ...over });
const orderOf = (over = {}) => ({ orderNumber: 3658, shopifyName: "#3658", sourceStore: "marathon", status: "closed", lines: [line()], ...over });
const credit = (over = {}) => ({ __typename: "StoreCreditAccountCreditTransaction", id: CREDIT, createdAt: "2026-12-25T10:00:00Z", event: "ADJUSTMENT", amount: { amount: "840.0" }, remainingAmount: { amount: "0.0" }, ...over });
const debit = (over = {}) => ({ __typename: "StoreCreditAccountDebitTransaction", id: "gid://shopify/StoreCreditAccountDebitTransaction/2", createdAt: "2026-12-29T13:43:00Z", event: "ADJUSTMENT", amount: { amount: "-840.0" }, ...over });
const shop = (nodes = [debit(), credit()], over = {}) => ({ id: `gid://shopify/Order/${KEY}`, cancelledAt: null, displayFulfillmentStatus: "UNFULFILLED", totalRefundedSet: { shopMoney: { amount: "0.0" } },
  customer: { id: CUST, storeCreditAccounts: { nodes: [{ id: ACC, balance: { amount: "0.0", currencyCode: "ZAR" }, transactions: { pageInfo: { hasNextPage: false }, nodes } }] } }, ...over });
const row = (over = {}) => ({ id: 1114, kind: "credit", amount_cents: 84000, reference: REF, shopify_id: CREDIT, status: "voided", note: "S176, Junid 29 Dec 18:00: R840 credit taken back, line reopened, size 8 ships. Do not reissue, do not tell the customer.", line_key: `line_choice:${KEY}:0`, released_at: null, at: T("2026-12-25T10:00:00Z"), done_at: T("2026-12-25T10:00:00Z"), order_gid: `gid://shopify/Order/${KEY}`, ...over });
const recs = (over = {}) => ({ readable: true, orderNumber: "3658", money: [row()], cases: [], batches: [], pin: null, settledInStore: false, ...over });
const till = (ids = [], busy = []) => ({ ids: new Set(ids), busy: new Set(busy) });
const judge = (o = {}) => judgeCreditBack({ order: o.order || orderOf(), orderKey: KEY, i: 0, line: o.line || line(), shopify: "shopify" in o ? o.shopify : shop(), records: o.records || recs(), till: o.till || till(), now: NOW });

describe("the judgement", () => {
  it("#3658: taken back on Shopify and in our ledger: yes, with the proof", () => {
    expect(judge()).toMatchObject({ ok: true, proof: { ref: REF, how: "taken_back", creditId: CREDIT, debitId: debit().id, amountCents: 84000, ledgerStatus: "voided", checkedAt: NOW } });
    expect(judge({ records: recs({ money: [row({ status: "reversed" })] }) }).ok).toBe(true);
  });
  it("#3933: the credit is still there: no, in plain words, whatever our ledger says", () => {
    for (const status of ["done", "voided", "reversed"]) {
      const r = judge({ shopify: shop([credit({ remainingAmount: { amount: "840.0" } })]), records: recs({ money: [row({ status })] }) });
      expect(r).toMatchObject({ ok: false });
      expect(r.why).toMatch(/R840 store credit \(MC-C3658-1114\) is still on the customer's account/);
    }
  });
  const no = [
    ["partly spent", { shopify: shop([debit({ event: "ORDER_PAYMENT", amount: { amount: "-300.0" } }), credit({ remainingAmount: { amount: "540.0" } })]) }, /partly used: R540/],
    ["remaining amount unreadable", { shopify: shop([debit(), credit({ remainingAmount: null })]) }, /partly used/],
    ["spent on another order, ledger done", { shopify: shop([debit({ event: "ORDER_PAYMENT" }), credit()]), records: recs({ money: [row({ status: "done" })] }) }, /used up, and our records do not say it was taken back/],
    ["spent on another order, ledger voided", { shopify: shop([debit({ event: "ORDER_PAYMENT" }), credit()]) }, /has spent store credit/],
    ["spent at a till (also a manual debit)", { till: till([debit().id]) }, /at a till/],
    ["a till payment not answered yet", { till: till([], [CUST]) }, /used at a till/],
    ["an empty account alone, ledger done", { records: recs({ money: [row({ status: "done" })] }) }, /do not say it was taken back/],
    ["the debit is for another amount", { shopify: shop([debit({ amount: { amount: "-500.0" } }), credit()]) }, /no single take-back of R840/],
    ["the debit came before the credit", { shopify: shop([credit(), debit({ createdAt: "2026-12-20T00:00:00Z" })]) }, /no single take-back/],
    ["given again after it was taken back", { shopify: shop([credit({ id: "x9", createdAt: "2026-12-29T15:00:00Z" }), debit(), credit()]) }, /given again/],
    ["a debit reverted", { shopify: shop([{ __typename: "StoreCreditAccountDebitRevertTransaction", createdAt: "2026-12-29T15:00:00Z", event: "ORDER_CANCELLATION", amount: { amount: "840" } }, debit(), credit()]) }, /does not know/],
    ["too many entries to see", { shopify: (() => { const s = shop(); s.customer.storeCreditAccounts.nodes[0].transactions.pageInfo.hasNextPage = true; return s; })() }, /too many/],
    ["refunded on Shopify", { shopify: shop(undefined, { totalRefundedSet: { shopMoney: { amount: "10.0" } } }) }, /Shopify shows a refund/],
    ["refund total unreadable", { shopify: shop(undefined, { totalRefundedSet: null }) }, /Shopify shows a refund/],
    ["cancelled on Shopify", { shopify: shop(undefined, { cancelledAt: "2026-12-28T00:00:00Z" }) }, /cancelled/],
    ["already sent", { shopify: shop(undefined, { displayFulfillmentStatus: "FULFILLED" }) }, /already sent/],
    ["no Shopify order", { shopify: null }, /could not be read on Shopify/],
    ["another order answered", { shopify: shop(undefined, { id: "gid://shopify/Order/5" }) }, /could not be read on Shopify/],
    ["no customer", { shopify: shop(undefined, { customer: null }) }, /could not be read/],
    ["records unreadable", { records: { readable: false, why: "locked" } }, /could not be read \(locked\)/],
    ["credit not in our records", { records: recs({ money: [] }) }, /not in our money records/],
    ["another amount in our records", { records: recs({ money: [row({ amount_cents: 50000 })] }) }, /R500 in our money records but R840/],
    ["another order's credit", { records: recs({ money: [row({ order_gid: "gid://shopify/Order/5" })] }) }, /belongs to another order/],
    ["never loaded on Shopify but marked voided", { shopify: shop([]) }, /does not show it was ever loaded/],
    ["#3599: refunded in cash, said only in the note", { records: recs({ money: [row({ note: "VOIDED 18 Dec by Junid (S120): customer refunded in cash in store; Shopify credit debited to R0. Do not show as spendable, do not tell the customer." })] }) }, /by its note: "VOIDED 18 Dec.*cash/],
    ["voided for a refund batch", { records: recs({ money: [row({ note: "VOIDED 29 Dec by Junid's instruction (S170): money goes back to the customer in refund batch 3; Shopify credit debited." })] }) }, /by its note/],
    ["the parcel was also sent", { records: recs({ money: [row({ status: "reversed", note: "taken back 4 Dec 2026: credit given and the parcel was also sent" })] }) }, /by its note/],
    ["a duplicate of a till credit", { records: recs({ money: [row({ status: "reversed", note: "duplicate of Junid's R549 till credit" })] }) }, /by its note/],
    ["no reason on record", { records: recs({ money: [row({ note: null })] }) }, /do not say why/],
    ["a payment still being made", { records: recs({ money: [row({ status: "executing" })] }) }, /do not say it was taken back/],
    ["on a refund list", { records: recs({ batches: [{ day: "2026-12-18", state: "open" }] }) }, /refund list/],
    ["marked on the Refunds tab", { records: recs({ pin: "In refund batch 3 to Junid 29 Dec (R1,609, PayFast)." }) }, /Refunds tab: "In refund batch 3/],
    ["settled in the shop", { records: recs({ settledInStore: true }) }, /settled with the customer in the shop/],
    ["a refund recorded", { records: recs({ money: [row(), row({ id: 2, kind: "refund", reference: "R", status: "needs_payfast" })] }) }, /a refund of R840 is on record/],
    ["a refund case", { records: recs({ cases: [{ id: "R-3658-L0", line_index: 0, state: "DUE", choice: "refund" }] }) }, /refund case is on record/],
    ["a second credit for the same line", { records: recs({ money: [row(), row({ id: 3, reference: "MC-C3658-3", status: "done" })] }) }, /another store credit/],
    ["money recorded on the line", { line: line({ resolution: { ...line().resolution, money: { state: "done" } } }) }, /another refund or credit/],
    ["a decision still being applied", { line: line({ escalationOverride: { action: "store_credit" } }) }, /still being applied/],
    ["two credits joined on the line", { line: line({ resolution: { outcome: { ...line().resolution.outcome, ref: "a,b" } } }) }, /no single clear reference/],
    ["another shop's website", { order: orderOf({ sourceStore: "concrete" }) }, /another shop's website/],
    ["not a store credit line", { line: line({ resolution: { outcome: { kind: "refund" } } }) }, /not closed by store credit/],
  ];
  it.each(no)("no: %s", (_n, o, why) => { const r = judge(o); expect(r.ok).toBe(false); expect(r.why).toMatch(why); });

  it("never loaded: our ledger says it failed and Shopify has no such credit", () => {
    const failed = recs({ money: [row({ status: "failed", shopify_id: null })] });
    expect(judge({ records: failed, shopify: shop([]) })).toMatchObject({ ok: true, proof: { how: "never_loaded" } });
    expect(judge({ records: failed, shopify: shop(undefined, { customer: { id: CUST, storeCreditAccounts: { nodes: [] } } }) }).ok).toBe(true);
    // It landed after all, unknown to us.
    expect(judge({ records: failed, shopify: shop([credit()]) }).why).toMatch(/Shopify shows R840 given/);
  });
  it("another line's refund case, a declined one, the case about this very credit and a cleared mark do not stand in the way", () => {
    expect(judge({ records: recs({ cases: [{ id: "a", line_index: 1, state: "DUE", choice: "refund" }, { id: "b", line_index: 0, state: "DECLINED", choice: "refund" }, { id: "c", line_index: 0, state: "DONE", choice: "credit", reference: REF }] }) }).ok).toBe(true);
    expect(judge({ records: recs({ pin: "Not refunded. It ships" }) }).ok).toBe(true);
    // The delivery fee's own credit, and another line's, are not this line's.
    expect(judge({ records: recs({ money: [row(), row({ id: 3, reference: "D", status: "done", line_key: "delivery-fee" }), row({ id: 4, reference: "E", status: "done", line_key: `line_choice:${KEY}:1` })] }) }).ok).toBe(true);
  });
});

describe("reading", () => {
  it("anything that throws is a no", async () => {
    const f = fakeDb({});
    const db = { ref: (p) => ({ ...f.db.ref(p), orderByKey: () => ({ startAt: () => ({ get: async () => ({ val: () => null }) }) }) }) };
    const args = { order: orderOf(), orderKey: KEY, i: 0, line: line() };
    expect(await creditBackCheck(args, { db, graphql: async () => { throw new Error("429"); }, records: async () => recs(), now: NOW })).toMatchObject({ ok: false, why: expect.stringMatching(/could not be checked \(429\)/) });
    expect(await creditBackCheck(args, { db: f.db, graphql: async () => ({ order: shop() }), records: async () => recs(), now: NOW })).toMatchObject({ ok: false }); // the tills' debits unreadable
    expect(await creditBackCheck(args, { db, graphql: async () => ({ order: shop() }), records: async () => recs(), now: NOW })).toMatchObject({ ok: true });
  });
  it("a push id's time prefix sorts with real push ids", () => {
    expect(pushTime(0)).toBe("--------");
    expect(pushTime(1)).toBe("-------0");
    expect(pushTime(NOW) > pushTime(NOW - 1)).toBe(true);
    expect(pushTime(NOW)).toHaveLength(8);
  });
  it("till debits: ids, and customers whose payment has no answer", async () => {
    const db = { ref: () => ({ orderByKey: () => ({ startAt: () => ({ get: async () => ({ val: () => ({ a: { state: "done", transactionId: "t1", ownerId: "c1" }, b: { state: "debiting", ownerId: "c2" }, c: { state: "failed", ownerId: "c3" } }) }) }) }) }) };
    const r = await tillDebitsSince(db, NOW);
    expect([...r.ids]).toEqual(["t1"]);
    expect([...r.busy]).toEqual(["c2"]);
  });
  it("Jamie's records: this order's rows only; a voided list and an unreadable database", async () => {
    const d = new DatabaseSync(":memory:");
    expect(() => moneyRecordsOver(d, 3658)).toThrow();
    d.exec(`CREATE TABLE kv (k TEXT, v TEXT); CREATE TABLE jamie_refund_batches (day TEXT, state TEXT, rows TEXT);
      CREATE TABLE jimmy_money_log (id INTEGER, order_number TEXT, order_gid TEXT, kind TEXT, amount_cents INTEGER, reference TEXT, shopify_id TEXT, status TEXT, note TEXT, line_key TEXT, released_at INTEGER, at INTEGER, done_at INTEGER);
      CREATE TABLE jamie_refund_cases (id TEXT, order_number TEXT, line_index INTEGER, state TEXT, choice TEXT, reference TEXT, money_log_id INTEGER, reason TEXT);
      INSERT INTO jamie_refund_batches VALUES ('a','void','[{"order":"3658"}]'),('b','open','[{"order":"#3658"}]'),('c','open','[{"order":"3387"}]');
      INSERT INTO kv VALUES ('refund_pinned','{"3658":"In batch"}');
      INSERT INTO jimmy_money_log (id, order_number, kind) VALUES (1,'3658','credit'),(2,'36580','refund');`);
    const r = moneyRecordsOver(d, "#3658");
    expect(r).toMatchObject({ batches: [{ day: "b" }], pin: "In batch", settledInStore: false });
    expect(r.money.map((x) => x.id)).toEqual([1]);
    expect(await readMoneyRecords(3658, { file: "/nonexistent/x.db" })).toMatchObject({ readable: false });
    expect(refundOnRecord({ readable: false }, 0)).toMatch(/could not be read/);
  });
  it("a wish to have the money back counts a declined refund too", () => {
    const r = recs({ cases: [{ id: "x", line_index: null, state: "DECLINED", choice: "refund" }] });
    expect(refundOnRecord(r, 0)).toBeNull();
    expect(refundOnRecord(r, 0, { wish: true })).toMatch(/refund case/);
  });
});

describe("the swap on a line closed by store credit", () => {
  const world = (over = {}) => ({
    products: { SNK: { name: "Air Runner", categoryKey: "sneakers", category: "Footwear", sizes: ["8", "9"], retailPrice: 500 } },
    stock: { hub1: { SNK: { 9: { qty: 1 } } } },
    online_orders: { [KEY]: orderOf(over) },
  });
  const proof = { ref: REF, how: "taken_back", amountCents: 84000, debitAt: NOW - 5000 };
  const run = (f, over = {}) => swapOnlineOrderLine({ db: f.db, increment, orderKey: KEY, lineIndex: 0, newPid: "SNK", size: "9", now: NOW, by: { uid: "u1", name: "Yasmin" }, via: "pos", requestId: "r1", creditCheck: async () => ({ ok: true, proof }), ...over });

  it("opens the line and its closed order, same price, one pick, and keeps who, when and the proof", async () => {
    const f = fakeDb(world());
    const r = await run(f);
    expect(r).toMatchObject({ ok: true, creditCents: 0, extraCents: 0 });
    expect(r.summary).toMatch(/closed by store credit MC-C3658-1114, which was taken back: opened again/);
    const o = f.read(`online_orders/${KEY}`);
    expect(o.status).toBe("new");
    expect(o.lines[0]).toMatchObject({ size: "9", routeGen: 1, unitPriceCents: 84000, source: { locationId: "hub1", status: "pick" }, resolution: { outcome: { kind: "swap" }, takenBack: { ref: REF, takenBackAt: NOW - 5000 } } });
    expect(o.lines[0].resolution.money).toBeUndefined();
    expect(o.reopenedLines["0_1"]).toMatchObject({ lineIndex: 0, at: NOW, by: { name: "Yasmin" }, via: "pos", requestId: "r1", orderWas: "closed", outcome: { kind: "store_credit" }, proof });
    expect(f.read(`online_reservations/SNK/9/${KEY}`)).toMatchObject({ qty: 1 });
    expect(f.read("stock/hub1/SNK/9/qty")).toBe(1);
    // Asked again: the line is an ordinary line now and the check is not consulted.
    const again = await run(f, { creditCheck: async () => { throw new Error("not asked"); } });
    expect(again.refused).toMatch(/already is that product and size/);
  });
  it("never loaded: opened, and the line does not say a credit was taken back", async () => {
    const f = fakeDb(world());
    expect((await run(f, { creditCheck: async () => ({ ok: true, proof: { ref: REF, how: "never_loaded" } }) })).summary).toMatch(/never loaded: opened again/);
    expect(f.read(`online_orders/${KEY}/lines/0/resolution/takenBack`)).toBeNull();
    expect(f.read(`online_orders/${KEY}/reopenedLines/0_1/proof/how`)).toBe("never_loaded");
  });
  it("the credit is not back: refused in plain words, nothing written, a dry run too", async () => {
    for (const dry of [false, true]) {
      const f = fakeDb(world());
      const r = await run(f, { dry, creditCheck: async () => ({ ok: false, why: "the R840 store credit is still on the customer's account" }) });
      expect(r).toMatchObject({ ok: false, creditNotBack: true });
      expect(r.summary).toMatch(/#3658 NOT changed: line 1 was closed with store credit, and the R840 store credit is still/);
      expect(f.writes).toEqual([]);
    }
  });
  it("a passed dry run writes nothing", async () => {
    const f = fakeDb(world());
    expect(await run(f, { dry: true })).toMatchObject({ ok: true, plan: { reopens: { orderWas: "closed" } } });
    expect(f.writes).toEqual([]);
  });
  it("an order still open with another line keeps its status, and its hold", async () => {
    const f = fakeDb(world({ status: "ready", courierHold: { on: true }, lines: [line(), { pid: "X", size: "_", sizeKey: "_", qty: 1, title: "Cap", source: { status: "handed", locationId: "hub1" } }] }));
    const r = await run(f);
    expect(r.summary).toMatch(/courier hold/);
    expect(f.read(`online_orders/${KEY}`)).toMatchObject({ status: "ready", courierHold: { on: true } });
  });
  it("packed, cancelled, sent elsewhere or closed for another reason: never", async () => {
    for (const over of [{ status: "packed" }, { status: "cancelled" }, { status: "fulfilled_elsewhere" }, { status: "release_requested" }, { cancelledAt: 1 }, { lines: [line(), { pid: "X", source: { status: "handed" } }] }]) {
      const f = fakeDb(world(over));
      expect((await run(f)).ok).toBe(false);
      expect(f.writes).toEqual([]);
    }
  });
  it("lines closed another way stay refused, and the check is not asked", async () => {
    for (const l of [line({ resolution: { outcome: { kind: "refund" } } }), line({ source: { status: "cancelled" } }), line({ resolution: null })]) {
      const f = fakeDb(world({ status: "ready", lines: [l] }));
      expect((await run(f, { creditCheck: async () => { throw new Error("asked"); } })).ok).toBe(false);
    }
  });
  it("the record changes between the check and the write: refused, nothing written", async () => {
    const f = fakeDb(world());
    const r = await run(f, { creditCheck: async () => { await f.db.ref(`online_orders/${KEY}/lines/0/resolution/outcome/ref`).set("MC-C3658-2000"); return { ok: true, proof }; } });
    expect(r.refused).toMatch(/store credit record changed meanwhile/);
    expect(f.read(`online_orders/${KEY}/status`)).toBe("closed");
  });
});
