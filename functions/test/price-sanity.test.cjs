// PRICE LOOKS WRONG (Junid, 3 Dec 2026): the rule, and every way an approval is made refuses it until the price is fixed.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const { _internals: na } = require("../newArrivals/newArrivals.js");
const { _internals: bf } = require("../blackFriday/blackFriday.js");
const rule = import("../lib/price-sanity.mjs");

const PID = "p1795532426780";
const NOW = 1_796_000_000_000;
const WRONG = { name: "Boss tee", categoryKey: "t-shirts", stockPrice: 650, retailPrice: 750, photoUrl: "https://x/p.jpg" };
const RIGHT = { ...WRONG, stockPrice: 300, retailPrice: 350 };

test("the rule: T-shirts over R500 retail, or stock above retail; a missing price is not 'wrong'", async () => {
  const { priceLooksWrong: w } = await rule;
  assert.match(w(WRONG), /^price looks wrong: retail price R750 is above the R500/);
  assert.equal(w(RIGHT), null);
  assert.equal(w({ ...WRONG, stockPrice: 300, retailPrice: 500 }), null, "exactly at the ceiling is fine");
  assert.match(w({ categoryKey: "bags", stockPrice: 500, retailPrice: 400 }), /stock price R500 is above retail price R400/);
  assert.equal(w({ categoryKey: "sneakers", stockPrice: 650, retailPrice: 750 }), null, "no ceiling for sneakers");
  assert.equal(w({ categoryKey: "t-shirts", stockPrice: 300 }), null);
  assert.match(w({ categoryKey: "t-shirts", stockPrice: "650", retailPrice: "750" }), /wrong/, "text from a form field counts");
});

test("the ceilings come from /settings/priceCeilings: changed, added, or switched off without a deploy", async () => {
  const { priceLooksWrong: w } = await rule;
  assert.equal(w(WRONG, { "t-shirts": 800 }), null);
  assert.equal(w(WRONG, { "t-shirts": 0 }), null);
  assert.match(w({ categoryKey: "caps", stockPrice: 100, retailPrice: 900 }, { caps: 400 }), /R400/);
  assert.match(w(WRONG, { caps: 400 }), /R500/, "a category the node does not name keeps its seed");
});

test("on special, the normal price is judged: a special below the stock price is fine, a wrong normal price is not", async () => {
  const { readPriceLooksWrong } = await rule;
  const ask = (wasPrice, stockPrice) => { const db = makeFakeDb({ products: { [PID]: { ...RIGHT, stockPrice, retailPrice: 280 } }, specials: { [PID]: { wasPrice } } }); return readPriceLooksWrong(async (p) => (await db.ref(p).once("value")).val(), PID); };
  assert.equal(await ask(350, 300), null);
  assert.match(await ask(750, 250), /R750/);
});

test("a product record handed in is the one judged, never a newer read", async () => {
  const { readPriceLooksWrong } = await rule;
  const db = makeFakeDb({ products: { [PID]: RIGHT } });
  assert.match(await readPriceLooksWrong(async (p) => (await db.ref(p).once("value")).val(), PID, WRONG), /R750/);
});

const naDb = (product) => makeFakeDb({
  products: { [PID]: product },
  new_arrivals: { items: { [PID]: { pid: PID, status: "ready", enqueuedAt: NOW, statusAt: NOW, generatedUrl: "https://x/g.jpg" } }, by_status: { ready: { [PID]: NOW } } },
});
test("New Arrivals: approve and 'use current photo' refuse it, and work once the price is fixed", async () => {
  for (const fn of [(db) => na.approve(db, { pids: [PID] }, "junid", NOW), (db) => na.useCurrent(db, { pid: PID }, "junid", NOW)]) {
    const db = naDb(WRONG);
    const no = await fn(db);
    assert.deepEqual(no.approved, []);
    assert.match(no.skipped[0].why, /price looks wrong/);
    await db.ref(`products/${PID}`).update({ stockPrice: 300, retailPrice: 350 });
    assert.deepEqual((await fn(db)).approved, [PID]);
  }
});

const bfDb = (product) => makeFakeDb({
  products: { a: product },
  bf_campaign_2026: { meta: { builtAt: 1 }, items: { main: { a: { name: "Tee", price: 300, qty: 45, sizes: "M", photo: "https://x/a.jpg", kind: "clothing" } } } },
});
const state = async (db) => ((await db.ref("bf_campaign_2026/picks/a").once("value")).val() || {}).state;
test("Black Friday card: one tap, bulk, 'all 30+' and 'use this photo' refuse it, and work once the price is fixed", async () => {
  const ways = {
    tap: (db) => bf.tap(db, { action: "approve", pid: "a" }, "junid", 1000),
    use: (db) => bf.tap(db, { action: "use", pid: "a", use: "current", approve: true }, "junid", 1000),
    many: (db) => bf.many(db, "approve", { a: "current" }, "junid", 1000),
    big: (db) => bf.approveBig(db, { a: "current" }, "junid", 1000),
  };
  for (const [name, fn] of Object.entries(ways)) {
    const bad = bfDb(WRONG);
    await fn(bad);
    assert.notEqual(await state(bad), "approved", name);
    const good = bfDb(RIGHT);
    await fn(good);
    assert.equal(await state(good), "approved", name);
  }
});
test("Black Friday card: Undo cannot bring back an approval, and Repost is refused, while the price looks wrong", async () => {
  const db = bfDb(RIGHT);
  await bf.tap(db, { action: "approve", pid: "a" }, "junid", 1000);
  const r = await bf.tap(db, { action: "reject", pid: "a" }, "junid", 2000);
  await db.ref("products/a").update(WRONG);
  assert.match((await bf.restore(db, r.undo, "junid", 3000)).refused[0].refusal, /price looks wrong/);
  assert.notEqual(await state(db), "approved");
  await db.ref("products/a").update(RIGHT);
  await bf.restore(db, r.undo, "junid", 4000);
  assert.equal(await state(db), "approved");
  await db.ref("products/a").update(WRONG);
  assert.match((await bf.repost(db, ["a"], "junid", 5000)).refused[0].refusal, /price looks wrong/);
});
test("New Arrivals 'Post all': an approved product whose price looks wrong is left out of the plan", async () => {
  const db = makeFakeDb({
    products: { [PID]: { ...WRONG, sizes: ["M"] } }, locations: { central: { type: "warehouse" } }, stock: { central: { [PID]: { M: { qty: 2 } } } },
    new_arrivals: { items: { [PID]: { pid: PID, status: "approved", approvedAt: NOW, enqueuedAt: NOW, generatedUrl: "https://x/g.jpg" } }, by_status: { approved: { [PID]: NOW } } },
  });
  const plan = await na.buildPlan(db, NOW);
  assert.equal(plan.posts.length, 0);
  assert.match(plan.skipped[0].why, /price looks wrong/);
});
