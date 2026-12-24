// functions/webPriceFor + lib/web-price-rule.mjs (S90-PACKFIX, 17 Dec 2026)
const test = require("node:test");
const assert = require("node:assert/strict");
const { handle } = require("../webPriceFor/index.cjs");

const fakeDb = (tree, { failOn = null } = {}) => ({
  ref: (p) => ({ get: async () => {
    if (failOn && p.includes(failOn)) throw new Error("offline");
    const v = p.split("/").reduce((n, k) => (n == null ? n : n[k]), tree);
    return { val: () => (v === undefined ? null : v) };
  } }),
});
const req = (pid, auth = { uid: "u1", token: {} }) => ({ auth, data: { pid } });
const yes = async () => true;

test("stored uplift: R350 in store + R30 uplift = R380 website", async () => {
  const r = await handle(fakeDb({ products: { p1: { retailPrice: 350, stockPrice: 200 } }, shopify_web_uplift: { p1: 30 } }), req("p1"), { canPack: yes });
  assert.equal(r.cents, 38000); assert.equal(r.retailCents, 35000); assert.equal(r.source, "stored");
});
test("not listed (nothing stored): the publishing rule prices it", async () => {
  const rule = { base: 40, share: 0.1, feePct: 0.05, roundTo: 10, noStockPct: 0.1 };
  // stock R300: (300*1.1+40)/0.95 = 389.47 → 390
  const r = await handle(fakeDb({ products: { p2: { retailPrice: 350, stockPrice: 300 } }, shopify_web_uplift: { _rule: rule } }), req("p2"), { canPack: yes });
  assert.equal(r.cents, 39000); assert.equal(r.source, "rule");
});
test("no uplift and no rule: the store price (that IS what the website shows)", async () => {
  const r = await handle(fakeDb({ products: { p3: { retailPrice: 350 } } }), req("p3"), { canPack: yes });
  assert.equal(r.cents, 35000); assert.equal(r.source, "none");
});
test("a read that fails is an error, never the store price", async () => {
  await assert.rejects(handle(fakeDb({ products: { p1: { retailPrice: 350 } } }, { failOn: "shopify_web_uplift" }), req("p1"), { canPack: yes }), (e) => e.code === "unavailable");
});
test("no retail price: refused; anonymous and not-a-packer refused; bad pid refused", async () => {
  await assert.rejects(handle(fakeDb({ products: { p4: {} } }), req("p4"), { canPack: yes }), (e) => e.code === "failed-precondition");
  await assert.rejects(handle(fakeDb({}), req("p1", { uid: "u", token: { firebase: { sign_in_provider: "anonymous" } } }), { canPack: yes }), (e) => e.code === "unauthenticated");
  await assert.rejects(handle(fakeDb({}), req("p1"), { canPack: async () => false }), (e) => e.code === "permission-denied");
  await assert.rejects(handle(fakeDb({}), req("../x"), { canPack: yes }), (e) => e.code === "invalid-argument");
});

test("a Concrete order is priced from Concrete's own uplift node; orderKey must be a plain key", async () => {
  const db = fakeDb({ products: { p5: { retailPrice: 350 } }, shopify_web_uplift: { p5: 30 }, shopify_web_uplift_concrete: {}, online_orders: { o1: { sourceStore: "concrete" }, o2: {} } });
  assert.equal((await handle(db, { auth: { uid: "u1", token: {} }, data: { pid: "p5", orderKey: "o1" } }, { canPack: yes })).cents, 35000);
  assert.equal((await handle(db, { auth: { uid: "u1", token: {} }, data: { pid: "p5", orderKey: "o2" } }, { canPack: yes })).cents, 38000);
  await assert.rejects(handle(db, { auth: { uid: "u1", token: {} }, data: { pid: "p5", orderKey: "../x" } }, { canPack: yes }), (e) => e.code === "invalid-argument");
});
