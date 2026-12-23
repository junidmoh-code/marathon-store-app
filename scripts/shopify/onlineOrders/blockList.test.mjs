// The blocked-customer check and what follows it. Every person and order here is made up; nothing leaves the test.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normPhone, normAddress, loadList, matchOrder, makeScreen, recordHit } from "./blockList.mjs";
import { processHit, refundPlan, saysRefunded, PAYFAST_TO, JUNID_TO, RETRY_SEND_MS, CHASE_MS } from "./blockedOrders.mjs";

const ADDRESS = { address1: "14 Test Street", address2: "Testville", city: "Cape Town", zip: "7441" };
const LIST = { activeFrom: "2026-12-21T16:13:00Z", customers: [{ id: "t1", emails: ["blocked@example.com"], phones: ["0820000001"], addresses: [ADDRESS] }] };
const order = (over = {}) => ({
  id: "gid://shopify/Order/1", name: "#9001", createdAt: "2026-12-24T08:00:00Z", email: "someone@example.com", phone: null,
  customer: { firstName: "Thandi", lastName: "Blocked", defaultPhoneNumber: { phoneNumber: "+27820000999" } },
  shippingAddress: { name: "Thandi Blocked", address1: "3 Other Road", address2: "Elsewhere", city: "Durban", zip: "4001", phone: "0820000999" },
  ...over,
});

let dir;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "blocklist-")); writeFileSync(join(dir, "blocked.json"), JSON.stringify(LIST)); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const match = (o) => matchOrder(o, loadList(dir));

describe("matching", () => {
  it("matches the exact email, whatever its case", () => {
    expect(match(order({ email: " Blocked@Example.com " })).by).toEqual(["email"]);
  });
  it("matches the phone in either +27 or 0 form, from any of the order's phone fields", () => {
    for (const p of ["+27820000001", "082 000 0001", "27820000001", "+27 (0)82 000-0001"]) {
      expect(match(order({ shippingAddress: { ...order().shippingAddress, phone: p } })).by).toEqual(["phone"]);
    }
    expect(normPhone("+15550000001")).toBeNull();
    expect(normPhone("082000000")).toBeNull();
  });
  it("matches the full exact delivery address", () => {
    expect(match(order({ shippingAddress: { ...ADDRESS, address1: "14  test street,", phone: null } })).by).toEqual(["delivery address"]);
  });
  it("never matches a neighbour, the street, the suburb or a part of the address", () => {
    for (const change of [{ address1: "16 Test Street" }, { address1: "14 Test Road" }, { address1: "Test Street" }, { address2: "" }, { zip: "7442" }, { city: "Bellville" }, { address1: "14A Test Street" }]) {
      expect(match(order({ shippingAddress: { ...ADDRESS, ...change } }))).toBeNull();
    }
    expect(normAddress({ address1: "Test Court", city: "Cape Town", zip: "7441" })).toBeNull(); // no number: not a full address
  });
  it("never matches on a name", () => {
    const list = { ...LIST, customers: [{ ...LIST.customers[0], names: ["Thandi Blocked"] }] };
    writeFileSync(join(dir, "blocked.json"), JSON.stringify(list));
    expect(match(order())).toBeNull();
  });
  it("leaves every order placed before the block alone", () => {
    expect(match(order({ email: "blocked@example.com", createdAt: "2026-12-08T06:00:00Z" }))).toBeNull();
  });
});

describe("the poller's check", () => {
  const hits = () => (existsSync(join(dir, "hits")) ? readdirSync(join(dir, "hits")) : []);
  it("stops a match and records it once", () => {
    const screen = makeScreen({ dir });
    const node = order({ email: "blocked@example.com" });
    expect(screen("1", node)).toBe(true);
    const first = readFileSync(join(dir, "hits", "1.json"), "utf8");
    expect(screen("1", node)).toBe(true);
    expect(readFileSync(join(dir, "hits", "1.json"), "utf8")).toBe(first);
    expect(hits()).toEqual(["1.json"]);
    expect(first).not.toContain("blocked@example.com");
  });
  it("lets a normal order through and writes nothing", () => {
    expect(makeScreen({ dir })("1", order())).toBe(false);
    expect(hits()).toEqual([]);
  });
  it.each([["missing", null], ["broken", "{ not json"], ["empty", JSON.stringify({ activeFrom: LIST.activeFrom, customers: [] })]])("fails open on a %s list, and notes it without quoting the list", (_, body) => {
    if (body === null) rmSync(join(dir, "blocked.json")); else writeFileSync(join(dir, "blocked.json"), body);
    expect(makeScreen({ dir })("1", order({ email: "blocked@example.com" }))).toBe(false);
    const noted = readFileSync(join(dir, "errors.log"), "utf8");
    expect(noted).toContain("#9001");
    expect(noted).not.toContain("not json");
  });
  it("never overwrites a record", () => {
    recordHit(dir, { orderId: "1", done: true });
    recordHit(dir, { orderId: "1" });
    expect(JSON.parse(readFileSync(join(dir, "hits", "1.json"), "utf8")).done).toBe(true);
  });
});

const T0 = Date.parse("2026-12-24T08:00:00Z");
function world({ gateway = "Payfast", fulfilment = "UNFULFILLED", transactions } = {}) {
  const w = { clock: T0, sent: [], inbox: [], cancels: 0, saved: null, failSend: null, order: {
    id: "gid://shopify/Order/1", name: "#9001", createdAt: "2026-12-24T08:00:00Z", cancelledAt: null, displayFulfillmentStatus: fulfilment, email: "blocked@example.com",
    transactions: transactions ?? [{ kind: "SALE", status: "SUCCESS", gateway, amountSet: { shopMoney: { amount: "1650.00" } }, receiptJson: JSON.stringify({ payment_id: "PFTEST1" }) }],
  } };
  w.deps = {
    graphql: async (q) => {
      if (q.includes("orderCancel")) { w.cancels++; w.order.cancelledAt = "2026-12-24T08:01:00Z"; return { orderCancel: { orderCancelUserErrors: [] } }; }
      return { order: structuredClone(w.order) };
    },
    send: async (m) => { if (w.failSend?.(m)) throw new Error("smtp"); w.sent.push(m); },
    wasSent: async (id) => w.sent.some((m) => m.messageId === id),
    replies: async () => w.inbox,
    save: async (r) => { w.saved = structuredClone(r); },
    now: () => w.clock,
  };
  w.rec = { orderId: "1", name: "#9001", store: "marathon", by: ["email"], foundAt: T0 };
  w.run = () => processHit(structuredClone(w.saved ?? w.rec), w.deps);
  w.to = (addr) => w.sent.filter((m) => m.to === addr);
  return w;
}

describe("what happens to a stopped order", () => {
  it("cancels, asks PayFast for the full amount and tells the customer and Junid, once however often it runs", async () => {
    const w = world();
    for (let i = 0; i < 4; i++) { await w.run(); w.clock += 60e3; }
    expect(w.cancels).toBe(1);
    expect(w.to(PAYFAST_TO)).toHaveLength(1);
    expect(w.to(PAYFAST_TO)[0].body).toContain("PFTEST1");
    expect(w.to(PAYFAST_TO)[0].body).toContain("R1650.00");
    expect(w.to("blocked@example.com")).toHaveLength(1);
    expect(w.to("blocked@example.com")[0].body).toContain("within 30 days");
    expect(w.to(JUNID_TO)).toHaveLength(1);
    expect(w.to(JUNID_TO)[0].body).toMatch(/#9001[\s\S]*email[\s\S]*R1650\.00/);
    expect(w.to(JUNID_TO)[0].body).not.toContain("blocked@example.com");
  });
  it("does not resend a refund request that went out before a crash", async () => {
    const w = world();
    w.deps.save = async (r) => { w.saved = structuredClone(r); if (r.mails.refund?.sentAt && !w.crashed) { w.crashed = true; delete w.saved.mails.refund.sentAt; throw new Error("power cut"); } };
    await w.run();
    w.clock += RETRY_SEND_MS + 1;
    await w.run();
    expect(w.to(PAYFAST_TO)).toHaveLength(1);
  });
  it("tries again after a send that failed, and only after waiting", async () => {
    const w = world();
    w.failSend = (m) => m.to === PAYFAST_TO;
    await w.run();
    w.failSend = null;
    await w.run();
    expect(w.to(PAYFAST_TO)).toHaveLength(0);
    w.clock += RETRY_SEND_MS + 1;
    await w.run();
    expect(w.to(PAYFAST_TO)).toHaveLength(1);
  });
  it("asks nothing automatically for money that was not one PayFast payment, and says so", async () => {
    const w = world({ gateway: "shopify_store_credit" });
    await w.run();
    expect(w.to(PAYFAST_TO)).toHaveLength(0);
    expect(w.to(JUNID_TO).map((m) => m.subject).join()).toContain("refund needs you");
  });
  it("leaves a fulfilled order alone and tells Junid after half an hour", async () => {
    const w = world({ fulfilment: "FULFILLED" });
    await w.run();
    w.clock += 31 * 60e3;
    await w.run();
    expect(w.cancels).toBe(0);
    expect(w.to(PAYFAST_TO)).toHaveLength(0);
    expect(w.to(JUNID_TO).map((m) => m.subject).join()).toContain("needs a look");
  });
  it("chases PayFast once after three silent days", async () => {
    const w = world();
    await w.run();
    w.clock += CHASE_MS + 16 * 60e3;
    await w.run();
    w.clock += 86400e3;
    await w.run();
    expect(w.to(PAYFAST_TO)).toHaveLength(2);
  });
  it("closes when PayFast says it is processed, and not on an unclear answer", async () => {
    const w = world();
    await w.run();
    w.clock += 16 * 60e3;
    w.inbox = [{ id: "a", text: "Kindly note we are unable to process this refund." }];
    await w.run();
    expect(w.saved.done).toBeUndefined();
    w.clock += 16 * 60e3;
    w.inbox.push({ id: "b", text: "Kindly be advised that the partial refund has been processed to this buyer successfully." });
    await w.run();
    expect(w.saved.done).toBe(true);
    expect(w.to(JUNID_TO)).toHaveLength(3);
  });
});

describe("refund sums", () => {
  it("counts only a plain statement that the money has gone back", () => {
    expect(saysRefunded("Kindly be advised that the partial refund has been processed to this buyer successfully. Please note that card refunds can take 10 days.")).toBe(true);
    for (const t of ["No refund has been processed.", "Your request has been processed and sent to the finance team for review.", "Once the refund has been processed we will let you know.", "Your refund request has been processed.", "The refund was not processed."]) expect(saysRefunded(t)).toBe(false);
  });
  it("never asks for money Shopify already shows as refunded", () => {
    const o = world().order;
    o.transactions.push({ kind: "REFUND", status: "SUCCESS", gateway: "Payfast", amountSet: { shopMoney: { amount: "1650.00" } } });
    expect(refundPlan(o).status).toBe("none");
  });
  it("reads a reply's quoted text as ours, not theirs", () => {
    expect(saysRefunded("We are looking into it.\n> Please refund once it has been processed")).toBe(false);
  });
});
