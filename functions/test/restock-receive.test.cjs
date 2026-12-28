// Receives at Central (Junid, 5 Dec 2026): every receive lists its product in the
// New Arrivals queue — the Black Friday card's New Arrivals tab — newest receive first,
// with what came in; a product received again goes back to the top. It ONLY lists.
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const restock = require("../newArrivals/restock.cjs");
const { _internals: rcv } = require("../newArrivals/receive.js");
const { _internals: bf } = require("../blackFriday/blackFriday.js");
const naLib = require("../blackFriday/na.cjs");
const { _internals: na } = require("../newArrivals/newArrivals.js");

const DAY = 86_400_000;
const NOW = 1_796_460_000_000; // 5 Dec 2026
const pidAt = (daysAgo, n = 0) => `p${NOW - Math.round(daysAgo * DAY) + n}`;
const iso = (ms) => new Date(ms).toISOString();
const photo = (p) => `https://firebasestorage.googleapis.com/v0/b/b/o/products%2F${p}%2Fphoto.jpg?alt=media`;
const read = async (db, p) => (await db.ref(p).once("value")).val();
const mv = (pid, at, size, qty, extra = {}) => ({ type: "received", to: "central", productId: pid, size, qty, ts: iso(at), actor: "u1", ...extra });

const OLD = pidAt(90), SKIP = pidAt(80), APPR = pidAt(70), NEWP = pidAt(1), NOITEM = pidAt(60), BFOLD = pidAt(100);
function world() {
  const tree = {
    locations: { central: { name: "Central" } }, products: {}, stock: { central: {} }, new_arrivals: { items: {}, by_status: {} },
    bf_campaign_2026: { meta: { builtAt: 1, main: 0, under: 0 }, items: { main: {} }, idx: {} },
  };
  const add = (pid, { status = "new", units = 3, item = null } = {}) => {
    tree.products[pid] = { name: `Item ${pid.slice(-4)}`, categoryKey: "sneakers", category: "Footwear", stockPrice: 650, sizes: ["7", "8"], photoUrl: photo(pid) };
    if (units > 0) tree.stock.central[pid] = { 7: { qty: units }, 8: { qty: 2 } };
    if (item !== false) {
      tree.new_arrivals.items[pid] = { pid, status, enqueuedAt: 1, statusAt: 1, ...(item || {}) };
      (tree.new_arrivals.by_status[status] ||= {})[pid] = 1;
    }
  };
  add(OLD, { status: "done", item: { approvedAt: NOW - 50 * DAY, generatedUrl: "https://x/old.jpg", destinations: { groups: { at: NOW - 49 * DAY } }, chain: { publish: { at: 1 } } } });
  add(SKIP, { status: "skipped", item: { skippedAt: NOW - 30 * DAY, skippedFrom: "new" } });
  add(APPR, { status: "approved", item: { approvedAt: NOW - 2 * DAY, generatedUrl: "https://x/a.jpg" } });
  add(NEWP);
  add(NOITEM, { item: false });
  add(BFOLD, { status: "done", item: { approvedAt: NOW - 60 * DAY, generatedUrl: "https://x/bf.jpg", destinations: { groups: { at: NOW - 59 * DAY } } } });
  return makeFakeDb(tree);
}

test("one receive = the movements of one product seconds apart; a later one after an hour is a NEW receive", () => {
  const r1 = restock.receiveOf(mv(OLD, NOW - 3 * DAY, "7", 2));
  let rec = restock.mergeReceive(null, "m1", r1);
  assert.equal(rec.restock, true, "received long after its upload: a restock");
  rec = restock.mergeReceive(rec, "m2", restock.receiveOf(mv(OLD, NOW - 3 * DAY + 5000, "8", 3)));
  assert.deepEqual([rec.units, restock.sizesText(rec), rec.rev], [5, "7: 2, 8: 3", 2]);
  assert.equal(restock.mergeReceive(rec, "m2", restock.receiveOf(mv(OLD, NOW - 3 * DAY + 5000, "8", 3))), undefined, "the same movement twice counts once");
  assert.equal(restock.mergeReceive(rec, "m0", restock.receiveOf(mv(OLD, NOW - 10 * DAY, "8", 1))), undefined, "an older receive changes nothing");
  const again = restock.mergeReceive(rec, "m3", restock.receiveOf(mv(OLD, NOW - DAY, "7", 4)));
  assert.deepEqual([again.units, again.firstAt, restock.sizesText(again)], [4, NOW - DAY, "7: 4"]);
  assert.notEqual(again.key, rec.key);
  assert.equal(restock.receiveOf({ ...mv(OLD, NOW, "7", 1), to: "hub2" }), null, "only receives INTO Central");
  assert.equal(restock.receiveOf({ ...mv(OLD, NOW, "7", 1), type: "transfer_out" }), null);
  assert.equal(restock.mergeReceive(null, "x", restock.receiveOf(mv(NEWP, NOW, "7", 1))).restock, false, "the upload's own receive is not a restock");
  assert.equal(restock.sizesText({ sizes: { _: { size: "_", qty: 4 } } }), "One size: 4");
  assert.deepEqual([restock.windowDaysOf(null), restock.windowDaysOf("14"), restock.windowDaysOf(0), restock.windowDaysOf(999)], [40, 14, 40, 120]);
});

test("a receive is recorded by time (the window is read by key) and the earlier receive's key goes", async () => {
  const db = world();
  await rcv.handleMovement(db, "m1", mv(OLD, NOW - 5 * DAY, "7", 2), NOW);
  const k1 = (await read(db, `settings/restockLast/${OLD}`)).key;
  assert.ok(await read(db, `settings/restocks/${k1}`));
  await rcv.handleMovement(db, "m2", mv(OLD, NOW - DAY, "8", 6), NOW);
  const last = await read(db, `settings/restockLast/${OLD}`);
  assert.notEqual(last.key, k1);
  assert.equal(await read(db, `settings/restocks/${k1}`), null, "one index entry per product");
  assert.deepEqual((await read(db, `settings/restocks/${last.key}`)).sizes, { 8: { size: "8", qty: 6 } });
  const recent = await restock.recentReceives(db, NOW, { fresh: true });
  assert.deepEqual([...recent.keys()], [OLD]);
});

test("the queue: posted → back to New (ready, its photo kept, the earlier lap kept); skipped before → New; approved not posted → left; no item → made", async () => {
  const db = world();
  for (const [i, pid] of [OLD, SKIP, APPR, NOITEM].entries()) await rcv.handleMovement(db, `m${i}`, mv(pid, NOW - DAY + i, "7", 2), NOW);
  const old = await read(db, `new_arrivals/items/${OLD}`);
  assert.deepEqual([old.status, old.generatedUrl, old.destinations, old.chain, old.approvedAt], ["ready", "https://x/old.jpg", undefined, undefined, undefined]);
  assert.equal(old.lastLap.destinations.groups.at, NOW - 49 * DAY);
  assert.equal(old.restockAt, NOW - DAY);
  assert.equal(await read(db, `new_arrivals/by_status/ready/${OLD}`), 1);
  assert.equal(await read(db, `new_arrivals/by_status/done/${OLD}`), null);
  assert.equal(await read(db, `new_arrivals/items/${SKIP}/status`), "new");
  assert.equal(await read(db, `new_arrivals/items/${SKIP}/skippedAt`), null);
  assert.equal(await read(db, `new_arrivals/items/${APPR}/status`), "approved", "already on its way to the groups");
  const made = await read(db, `new_arrivals/items/${NOITEM}`);
  assert.deepEqual([made.status, made.fromReceive], ["new", true]);
  assert.ok(await read(db, `new_arrivals/by_status/new/${NOITEM}`) !== null);
  // Nothing but the queue and the receive record is written: no request, no stock, no policy.
  for (const p of ["refill_requests", "stock_targets", "refill_engine", "stock_movements"]) assert.equal(await read(db, p), null, p);
});

test("a skip AFTER the receive stands; the window setting decides what is listed (14 days: a 20-day-old receive lists nothing)", async () => {
  const db = world();
  await db.ref(`new_arrivals/items/${SKIP}/skippedAt`).set(NOW - 1000);
  await rcv.handleMovement(db, "m1", mv(SKIP, NOW - DAY, "7", 2), NOW);
  assert.equal(await read(db, `new_arrivals/items/${SKIP}/status`), "skipped");
  const db2 = world();
  await db2.ref("settings/restockWindowDays").set(14);
  const out = await rcv.handleMovement(db2, "m1", mv(OLD, NOW - 20 * DAY, "7", 2), NOW);
  assert.equal(out.queued.action, "none");
  assert.equal(await read(db2, `new_arrivals/items/${OLD}/status`), "done");
  assert.deepEqual([...(await restock.recentReceives(db2, NOW, { fresh: true })).keys()], []);
});

test("Black Friday New Arrivals tab: a product received again is at the TOP with when, the sizes this time and Central's total", async () => {
  const db = world();
  await rcv.handleMovement(db, "m1", mv(OLD, NOW - 2 * 3600_000, "7", 2), NOW);
  await rcv.handleMovement(db, "m2", mv(OLD, NOW - 2 * 3600_000 + 4000, "8", 1), NOW);
  const v = await bf.list(db, "main", NOW);
  assert.equal(v.newArrivals[0].pid, OLD, "newest receive first, above a product uploaded yesterday");
  assert.ok(v.newArrivals.some((r) => r.pid === NEWP));
  assert.deepEqual(v.newArrivals[0].receive, { at: NOW - 2 * 3600_000, lastAt: NOW - 2 * 3600_000 + 4000, seenAt: NOW - 2 * 3600_000 + 4000, sizes: "7: 2, 8: 1", units: 3, restock: true, central: 5 });
  assert.equal(v.newArrivals[0].shown, "https://x/old.jpg", "its own photo, ready to approve again");
});

test("approve again after a receive: one approval through New Arrivals' own move; the Black Friday pick gets a NEW approval (so it posts again)", async () => {
  const db = world();
  // An older Black Friday decision made on the card itself (not mirrored), before the receive.
  await db.ref(`bf_campaign_2026/picks/${BFOLD}`).set({ state: "approved", at: NOW - 10 * DAY, shown: "https://x/bf.jpg", price: 650, kind: "sneakers" });
  await db.ref(`bf_campaign_2026/posted/${BFOLD}`).set({ approvedAt: NOW - 10 * DAY, at: NOW - 9 * DAY });
  await rcv.handleMovement(db, "m1", mv(BFOLD, NOW - 3600_000, "7", 2), NOW);
  let v = await bf.list(db, "main", NOW);
  assert.equal(v.newArrivals[0].pid, BFOLD, "received since the decision: back on the tab");
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: "current" }, "junid", NOW);
  assert.equal(r.ok, true, r.refusal);
  assert.equal(await read(db, `new_arrivals/items/${BFOLD}/status`), "approved");
  await naLib.mirror(db, BFOLD, NOW);
  const pick = await read(db, `bf_campaign_2026/picks/${BFOLD}`);
  assert.deepEqual([pick.state, pick.src, pick.at], ["approved", "na", NOW]);
  v = await bf.list(db, "main", NOW);
  assert.ok(!v.newArrivals.some((x) => x.pid === BFOLD));
  // Without a receive since, the old Black Friday decision is never overwritten.
  const db2 = world();
  await db2.ref(`bf_campaign_2026/picks/${BFOLD}`).set({ state: "approved", at: NOW - 10 * DAY, shown: "https://x/bf.jpg" });
  const v2 = await bf.list(db2, "main", NOW);
  assert.ok(!v2.newArrivals.some((x) => x.pid === BFOLD));
});

test("the New Arrivals card's New tab lists the received product too, newest receive first, with what came in", async () => {
  const db = world();
  await rcv.handleMovement(db, "m1", mv(OLD, NOW - 3600_000, "7", 2), NOW);
  const v = await na.listLive(db, "new", { group: "sneakers", nowMs: NOW });
  assert.equal(v.items[0].pid, OLD);
  assert.equal(v.items[0].receive.sizes, "7: 2");
  assert.equal(v.items[0].receive.central, 5);
  assert.equal(v.receiveWindowDays, 40);
});

test("prune: index entries past the longest window go, and only their own last-receive record", async () => {
  const db = world();
  await rcv.handleMovement(db, "m1", mv(OLD, NOW - 200 * DAY, "7", 2), NOW);
  await rcv.handleMovement(db, "m2", mv(SKIP, NOW - DAY, "7", 2), NOW);
  assert.equal(await restock.prune(db, NOW), 1);
  assert.equal(await read(db, `settings/restockLast/${OLD}`), null);
  assert.ok(await read(db, `settings/restockLast/${SKIP}`));
});

test("posted is read where posts are recorded: a 'done' item, or an approved one the Black Friday poster posted, goes back to New after a receive", async () => {
  const db = world();
  await db.ref(`new_arrivals/items/${OLD}/destinations`).set(null);           // as live: the groups leg is never written on the item
  await db.ref(`new_arrivals/items/${APPR}/approvedAt`).set(NOW - 20 * DAY);
  await db.ref(`bf_campaign_2026/posted/${APPR}`).set({ at: NOW - 19 * DAY, approvedAt: NOW - 20 * DAY });
  await rcv.handleMovement(db, "m1", mv(OLD, NOW - DAY, "7", 2), NOW);
  await rcv.handleMovement(db, "m2", mv(APPR, NOW - DAY, "7", 2), NOW);
  assert.equal(await read(db, `new_arrivals/items/${OLD}/status`), "ready");
  assert.equal(await read(db, `new_arrivals/items/${APPR}/status`), "ready");
  assert.equal(await read(db, `new_arrivals/items/${APPR}/lastLap/status`), "approved");
  // An item approved AFTER the receive is left alone.
  const db2 = world();
  await db2.ref(`new_arrivals/items/${OLD}/approvedAt`).set(NOW - 1000);
  await rcv.handleMovement(db2, "m1", mv(OLD, NOW - DAY, "7", 2), NOW);
  assert.equal(await read(db2, `new_arrivals/items/${OLD}/status`), "done");
});

test("architect review: a queue step that died is repaired by a replay; 'received again' also counts a day after the previous receive; the Hide clock is the server's", async () => {
  const db = world();
  // The record committed but the queue step never ran (a crash): the replay of the same movement queues it.
  await restock.recordReceive(db, "m1", mv(OLD, NOW - DAY, "7", 2));
  assert.equal(await read(db, `new_arrivals/items/${OLD}/status`), "done");
  await rcv.handleMovement(db, "m1", mv(OLD, NOW - DAY, "7", 2), NOW);
  assert.equal(await read(db, `new_arrivals/items/${OLD}/status`), "ready");
  // A lost index entry is put back by the next delivery of the same movement.
  const key = (await read(db, `settings/restockLast/${OLD}`)).key;
  await db.ref(`settings/restocks/${key}`).remove();
  await rcv.handleMovement(db, "m1", mv(OLD, NOW - DAY, "7", 2), NOW);
  const idx = await read(db, `settings/restocks/${key}`);
  assert.ok(idx);
  assert.equal(idx.mv, undefined, "the index copy carries no movement ids");
  // A new product received on day 0, then again three days later: received again.
  const p = restock.mergeReceive(null, "a", restock.receiveOf(mv(NEWP, NOW - 4 * DAY + 1000, "7", 1)));
  const fakeUp = { ...p, pid: NEWP };
  const again = restock.mergeReceive(fakeUp, "b", { ...restock.receiveOf(mv(NEWP, NOW, "7", 1)) });
  assert.equal(again.restock, true);
  assert.equal(again.prevAt, fakeUp.at);
  // seenAt: the trigger's (server) clock, kept as the group's latest.
  const s1 = restock.mergeReceive(null, "x", restock.receiveOf(mv(OLD, NOW - DAY, "7", 1), NOW - DAY + 60_000));
  assert.equal(s1.seenAt, NOW - DAY + 60_000);
  assert.equal(restock.receiveView(s1).seenAt, NOW - DAY + 60_000);
});

// ── GUARD (S32-RESTOCKFIX, 5 Dec 2026) ──────────────────────────────────────
// On 5 Dec the card's PRECOMPUTED list (cardIndex.js, rebuilt every 10 minutes by bfCardIndexTick and on each
// change by the bfCardIndex* triggers) kept running code from before #1100, because only bfCampaignList was
// redeployed: the card went from 438 New Arrivals to 53 and lost every "Received again" row. These tests fail if
// the restock rows or the 40-day window go missing from the stored list, or if the deploy line stops naming
// every function that builds it.
const fs = require("node:fs");
const path = require("node:path");
const ci = require("../blackFriday/cardIndex.js");

test("GUARD: the card's stored list (what bfCardIndex* build) carries the restock rows and the 40-day window", async () => {
  const db = world();
  await rcv.handleMovement(db, "m1", mv(OLD, NOW - 2 * 3600_000, "7", 2), NOW);
  await ci._internals.build(db, NOW);
  const head = JSON.parse(await read(db, "bf_campaign_2026/cardIndex/main/head"));
  assert.ok(head.v >= 4, "format 4+: rows carry the receive");
  assert.equal(head.restockWindowDays, restock.DEFAULT_WINDOW_DAYS);
  assert.equal(restock.DEFAULT_WINDOW_DAYS, 40, "Junid's window is 40 days unless settings/restockWindowDays says otherwise");
  const top = head.first.newArrivals[0];
  assert.equal(top.pid, OLD, "received again: at the top");
  assert.equal(top.receive && top.receive.restock, true, "marked Received again");
  assert.ok(head.counts.newArrivals >= 2, "the received-again product AND the fresh upload");
  // A list stored by NEWER code is never rebuilt by older code as 'old'; an older one is.
  assert.equal(ci._internals.isOlder(ci._internals.FORMAT), false);
  assert.equal(ci._internals.isOlder(ci._internals.FORMAT + 1), false);
  assert.equal(ci._internals.isOlder(3), true);
});

test("GUARD: every function that builds the card's list is named on the deploy line beside bfCampaignList", () => {
  const src = fs.readFileSync(path.join(__dirname, "../blackFriday/cardIndex.js"), "utf8");
  const builders = [...src.matchAll(/^const (bfCardIndex\w+) = /gm)].map((m) => m[1]);
  assert.ok(builders.length >= 12, `found ${builders.length} bfCardIndex* functions`);
  const index = fs.readFileSync(path.join(__dirname, "../index.js"), "utf8");
  for (const b of builders) assert.match(index, new RegExp(`exports\\.${b} = ci\\.${b};`), `${b} is exported`);
  const line = index.split("\n").find((l) => l.includes("firebase deploy --only functions:bfCampaignList,functions:bfCardIndex"));
  assert.ok(line, "one deploy line names bfCampaignList with the bfCardIndex* functions");
  for (const b of builders) assert.ok(line.includes(`functions:${b},`) || line.trim().endsWith(`functions:${b}`), `${b} on the deploy line`);
});

test("GUARD: the card shows the receive line and the restock window", () => {
  const card = fs.readFileSync(path.join(__dirname, "../../src/components/blackFriday/BlackFridayScreen.jsx"), "utf8");
  assert.match(card, /receiveText\(r\.receive\)/, "Black Friday row: 'Received again … Central now N'");
  // The line over the list went on 26 Dec 2026 (Junid): the empty list is where the window is named now.
  assert.match(card, /received at Central in the past \$\{d\.restockWindowDays\} days/, "an empty New Arrivals names the restock window");
  const view = fs.readFileSync(path.join(__dirname, "../../src/components/newArrivals/newArrivalsView.js"), "utf8");
  assert.match(view, /Received again/);
  assert.match(view, /Central now/);
});

test("S40: a waiting product listed by its upload's receive (20-40 days old) approves with the New Arrivals photo the card showed", async () => {
  const db = world();
  const MID = pidAt(30);
  const gen = "g1796000000001", url = "https://x/na-gen.jpg";
  await db.ref(`products/${MID}`).set({ name: "Replay t shirt black w638#", categoryKey: "sneakers", category: "Footwear", stockPrice: 650, sizes: ["7"], photoUrl: photo(MID) });
  await db.ref(`stock/central/${MID}`).set({ 7: { qty: 3 } });
  await db.ref(`new_arrivals/items/${MID}`).set({ pid: MID, status: "ready", enqueuedAt: 1, statusAt: 1, currentGen: gen, generatedUrl: url, generations: { [gen]: { url, at: 1 } } });
  await db.ref(`new_arrivals/by_status/ready/${MID}`).set(1);
  // An unapproved pick with no state (as on the live card), and only the upload's own receive, 30 days ago.
  await db.ref(`bf_campaign_2026/picks/${MID}`).set({ name: "Replay t shirt black w638#", rev: 2 });
  await rcv.handleMovement(db, "mU", mv(MID, Number(MID.slice(1)) + 10_000, "7", 3), NOW);
  const v = await bf.list(db, "main", NOW);
  const row = v.newArrivals.find((r) => r.pid === MID);
  assert.ok(row, "listed on the New Arrivals tab by its receive");
  assert.deepEqual([row.sig, row.shown], [gen, url]);
  const r = await bf.tap(db, { action: "approve", pid: MID, sig: row.sig }, "junid", NOW);
  assert.equal(r.ok, true, r.refusal);
  const item = await read(db, `new_arrivals/items/${MID}`);
  assert.deepEqual([item.status, item.generatedUrl], ["approved", url], "the photo he saw");
  assert.equal(await read(db, `products/${MID}/photoUrl`), photo(MID), "the original app photo is never touched");
  await naLib.mirror(db, MID, NOW);
  const pick = await read(db, `bf_campaign_2026/picks/${MID}`);
  assert.deepEqual([pick.state, pick.src, pick.shown], ["approved", "na", url]);
});

test("S40: a New Arrivals photo id on a waiting item goes New Arrivals' way even with no receive on record; a Black Friday decision made before stays Black Friday's", async () => {
  const db = world();
  const MID = pidAt(30, 7);
  const gen = "g1796000000002", url = "https://x/na-gen2.jpg";
  await db.ref(`products/${MID}`).set({ name: "JR jean", categoryKey: "sneakers", category: "Footwear", stockPrice: 650, sizes: ["7"], photoUrl: photo(MID) });
  await db.ref(`new_arrivals/items/${MID}`).set({ pid: MID, status: "ready", enqueuedAt: 1, statusAt: 1, currentGen: gen, generatedUrl: url, generations: { [gen]: { url, at: 1 } } });
  assert.equal(await bf.naStatus(db, MID, NOW), null, "no sig, no receive, out of the 20-day key window");
  assert.equal(await bf.naStatus(db, MID, NOW, gen), "ready", "its own New Arrivals photo");
  assert.equal(await bf.naStatus(db, MID, NOW, "g1796000000999"), null, "a photo it does not have");
  assert.equal(await bf.naStatus(db, MID, NOW, "current"), null);
  await db.ref(`bf_campaign_2026/picks/${MID}`).set({ state: "rejected", at: NOW - DAY, name: "JR jean" });
  assert.equal(await bf.naStatus(db, MID, NOW, gen), null, "an earlier Black Friday decision is never taken over");
});

test("S40 (CodeRabbit): Reject on a product listed by its upload's receive is a mirrored rejected pick, and Undo puts it back", async () => {
  const db = world();
  const MID = pidAt(30, 9);
  const gen = "g1796000000003", url = "https://x/na-gen3.jpg";
  await db.ref(`products/${MID}`).set({ name: "Diesel tee", categoryKey: "sneakers", category: "Footwear", stockPrice: 650, sizes: ["7"], photoUrl: photo(MID) });
  await db.ref(`stock/central/${MID}`).set({ 7: { qty: 3 } });
  await db.ref(`new_arrivals/items/${MID}`).set({ pid: MID, status: "ready", enqueuedAt: 1, statusAt: 1, currentGen: gen, generatedUrl: url, generations: { [gen]: { url, at: 1 } } });
  await db.ref(`new_arrivals/by_status/ready/${MID}`).set(1);
  await rcv.handleMovement(db, "mU", mv(MID, Number(MID.slice(1)) + 10_000, "7", 3), NOW);
  const r = await bf.tap(db, { action: "reject", pid: MID }, "junid", NOW);
  assert.equal(r.ok, true, r.refusal);
  assert.equal(r.rejected, true, "the card greys it as rejected");
  assert.equal(await read(db, `new_arrivals/items/${MID}/status`), "skipped");
  const pick = await read(db, `bf_campaign_2026/picks/${MID}`);
  assert.deepEqual([pick.state, pick.src], ["rejected", "na"]);
  const u = await bf.restore(db, r.undo, "junid", NOW + 1000);
  assert.ok(u && u.ok !== false, JSON.stringify(u));
  assert.equal(await read(db, `new_arrivals/items/${MID}/status`), "ready", "Undo: waiting again");
});

// ── THE APPROVE LOOP (S44-APPROVELOOP, 9 Dec 2026; Junid 7 Dec 22:32) ─────────
// Karl Lagerfeld white and gold, Diesel Big D Green Orange, Diesel Big D Slide Navy White and 10 more: approved with
// a Black Friday photo, posted, then received again on 5 Dec — back on the New Arrivals tab, where Approve was
// "already approved": nothing written, the row never left, nothing was posted. Tapped about 7 times each.
const G1 = "g1795000000000";
async function looped(db, pid, { posted = true } = {}) {
  await db.ref(`bf_campaign_2026/photos/${pid}`).set({ use: "generated", genId: G1, gens: { [G1]: { url: "https://x/bfgen.jpg" } }, rev: 1 });
  await db.ref(`bf_campaign_2026/picks/${pid}`).set({ state: "approved", sig: G1, shown: "https://x/bfgen.jpg", at: NOW - 10 * DAY, by: "junid", section: "main", source: "normal", price: 650, kind: "sneakers", name: "Looped", sizes: "7, 8", rev: 1 });
  if (posted) {
    await db.ref(`bf_campaign_2026/posted/${pid}`).set({ approvedAt: NOW - 10 * DAY, at: NOW - 9 * DAY, album: "old-album" });
    await db.ref(`bf_campaign_2026/brain/sent/${pid}`).set({ n: 1, last: NOW - 9 * DAY, album: "old-album" });
  }
  await rcv.handleMovement(db, `m-${pid}`, mv(pid, NOW - 3600_000, "7", 2), NOW);
}

test("S44: approved before, received again, approved again with the SAME photo → a new approval, off the list, ONE post queued", async () => {
  const db = world();
  await looped(db, BFOLD);
  let v = await bf.list(db, "main", NOW);
  const row = v.newArrivals.find((r) => r.pid === BFOLD);
  assert.ok(row, "received since its approval: on the New Arrivals tab again");
  assert.equal(row.sig, G1, "with the Black Friday photo he approved");
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: row.sig }, "junid", NOW);
  assert.deepEqual([r.ok, r.noop], [true, false], "the tap is a new approval, not 'already approved'");
  const pick = await read(db, `bf_campaign_2026/picks/${BFOLD}`);
  assert.deepEqual([pick.state, pick.sig, pick.shown, pick.at], ["approved", G1, "https://x/bfgen.jpg", NOW], "the same photo, approved now");
  assert.ok(await read(db, `bf_campaign_2026/approvals/${BFOLD}/${NOW}`), "kept in the permanent record");
  const rp = await read(db, `bf_campaign_2026/repost/${BFOLD}`);
  assert.deepEqual([rp.at, rp.auto, rp.approvedAt, rp.receivedAt], [NOW, "received", NOW, NOW - 3600_000], "one post queued through the Repost record the brain reads");
  assert.deepEqual([r.row.tab, r.row.repostQueued], ["approved", true], "the card moves it to Approved, waiting to post");
  v = await bf.list(db, "main", NOW + 1000);
  assert.ok(!v.newArrivals.some((x) => x.pid === BFOLD), "it has left the New Arrivals tab");
  assert.ok(v.approved.some((x) => x.pid === BFOLD && x.repostQueued));
  // A second tap (an old screen) changes nothing and queues nothing more.
  const again = await bf.tap(db, { action: "approve", pid: BFOLD, sig: G1 }, "junid", NOW + 5000);
  assert.equal(again.noop, true);
  assert.equal((await read(db, `bf_campaign_2026/repost/${BFOLD}`)).at, NOW, "still one post");
  // The brain posts it: Posted, and it stays there — posted once for this receive.
  await db.ref(`bf_campaign_2026/brain/sent/${BFOLD}`).set({ n: 2, last: NOW + 60_000, album: "new-album" });
  v = await bf.list(db, "main", NOW + 120_000);
  assert.ok(v.posted.some((x) => x.pid === BFOLD && x.postedN === 2) && !v.newArrivals.some((x) => x.pid === BFOLD));
  assert.equal(await bf.repostForReceive(db, BFOLD, await read(db, `bf_campaign_2026/picks/${BFOLD}`), "junid", NOW + 130_000), false, "posted since the receive: nothing more is queued");
});

test("S44: Undo of that approval puts the old approval back and takes its queued post back; multi-select Approve settles it too", async () => {
  const db = world();
  await looped(db, BFOLD);
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: G1 }, "junid", NOW);
  assert.ok(r.undo && r.undo[BFOLD]);
  const u = await bf.restore(db, r.undo, "junid", NOW + 1000);
  assert.deepEqual(u.done, [BFOLD]);
  assert.equal((await read(db, `bf_campaign_2026/picks/${BFOLD}`)).at, NOW - 10 * DAY, "the approval it had before");
  assert.equal(await read(db, `bf_campaign_2026/repost/${BFOLD}`), null, "nothing left queued");
  assert.ok((await bf.list(db, "main", NOW + 2000)).newArrivals.some((x) => x.pid === BFOLD), "back on the tab, as before the tap");
  // A Repost Junid pressed himself is never taken back by an Undo.
  await db.ref(`bf_campaign_2026/repost/${BFOLD}`).set({ at: NOW + 3000, by: "junid" });
  await bf.unqueueRepost(db, BFOLD, NOW);
  assert.equal((await read(db, `bf_campaign_2026/repost/${BFOLD}`)).at, NOW + 3000);
  await db.ref(`bf_campaign_2026/repost/${BFOLD}`).remove();
  const m = await bf.many(db, "approve", { [BFOLD]: G1 }, "junid", NOW + 4000);
  assert.deepEqual([m.done, m.refused], [[BFOLD], []]);
  assert.equal((await read(db, `bf_campaign_2026/picks/${BFOLD}`)).at, NOW + 4000);
  assert.equal((await read(db, `bf_campaign_2026/repost/${BFOLD}`)).auto, "received");
});

test("S44: New Arrivals' own approve of a posted, received-again product also queues its one post; a never-posted one queues nothing", async () => {
  const db = world();
  // Posted before, then received again; approved with the app photo (New Arrivals' own move).
  await db.ref(`bf_campaign_2026/picks/${BFOLD}`).set({ state: "approved", sig: "current", at: NOW - 10 * DAY, shown: "https://x/bf.jpg", price: 650, kind: "sneakers" });
  await db.ref(`bf_campaign_2026/brain/sent/${BFOLD}`).set({ n: 1, last: NOW - 9 * DAY });
  await rcv.handleMovement(db, "m1", mv(BFOLD, NOW - 3600_000, "7", 2), NOW);
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: "current" }, "junid", NOW);
  assert.equal(r.ok, true, r.refusal);
  assert.equal((await read(db, `bf_campaign_2026/picks/${BFOLD}`)).src, "na");
  assert.equal((await read(db, `bf_campaign_2026/repost/${BFOLD}`)).auto, "received");
  assert.deepEqual([r.row.tab, r.row.repostQueued], ["approved", true]);
  // Never posted: its approval posts by itself — no Repost record.
  const db2 = world();
  await looped(db2, OLD, { posted: false });
  const r2 = await bf.tap(db2, { action: "approve", pid: OLD, sig: G1 }, "junid", NOW);
  assert.deepEqual([r2.ok, r2.noop], [true, false]);
  assert.equal(await read(db2, `bf_campaign_2026/repost/${OLD}`), null);
  assert.equal(r2.row.tab, "approved");
});

test("S44: with no receive since, approving the same photo again is still 'already approved' — and the pure rule", async () => {
  const db = world();
  await db.ref(`bf_campaign_2026/photos/${BFOLD}`).set({ use: "generated", genId: G1, gens: { [G1]: { url: "https://x/bfgen.jpg" } }, rev: 1 });
  await db.ref(`bf_campaign_2026/items/main/${BFOLD}`).set({ name: "Looped", price: 650, qty: 20, sizes: "7, 8", photo: photo(BFOLD), kind: "sneakers" });
  await db.ref(`bf_campaign_2026/picks/${BFOLD}`).set({ state: "approved", sig: G1, shown: "https://x/bfgen.jpg", at: NOW - 10 * DAY, price: 650, kind: "sneakers", rev: 1 });
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: G1 }, "junid", NOW);
  assert.equal(r.noop, true);
  assert.equal((await read(db, `bf_campaign_2026/picks/${BFOLD}`)).at, NOW - 10 * DAY);
  assert.equal(await bf.receivedAgainAt(db, BFOLD, NOW), 0);
  const bfCore = require("../blackFriday/core.cjs");
  const ph = { use: "generated", genId: G1, gens: { [G1]: { url: "u" } } };
  const cur = { state: "approved", sig: G1, shown: "u", at: 100 };
  const run = (receivedAt) => { const out = {}; const next = bfCore.approveMutator({ item: { price: 5, photo: "p" }, section: "main", photo: ph, uid: "j", nowMs: 500, receivedAt }, out)(cur); return [out.noop === true, next && next.at]; };
  assert.deepEqual(run(0), [true, undefined]);
  assert.deepEqual(run(50), [true, undefined], "a receive BEFORE the approval is already settled by it");
  assert.deepEqual(run(200), [false, 500], "a receive after it: this tap is the new approval");
});

test("S44 (architect): a receive stamped by a FAST device clock still settles with one approval (never later than the server saw it)", async () => {
  const db = world();
  await looped(db, BFOLD);
  // The tablet ran 2 hours fast: the receive is dated in the future, the server saw it an hour ago.
  const key = (await read(db, `settings/restockLast/${BFOLD}`)).key;
  for (const p of [`settings/restockLast/${BFOLD}`, `settings/restocks/${key}`]) await db.ref(p).update({ firstAt: NOW + 2 * 3600_000, at: NOW + 2 * 3600_000, seenAt: NOW - 3600_000 });
  assert.equal(restock.settledFrom({ firstAt: NOW + 5, seenAt: NOW - 5 }), NOW - 5);
  assert.equal(restock.settledFrom({ firstAt: NOW - 9 }), NOW - 9, "no server time on record: the receive's own");
  assert.equal(await bf.receivedAgainAt(db, BFOLD, NOW), NOW - 3600_000);
  await restock.recentReceives(db, NOW, { fresh: true });
  assert.ok((await bf.list(db, "main", NOW)).newArrivals.some((x) => x.pid === BFOLD), "listed: received since its approval");
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: G1 }, "junid", NOW);
  assert.deepEqual([r.ok, r.noop], [true, false]);
  assert.equal((await read(db, `bf_campaign_2026/repost/${BFOLD}`)).receivedAt, NOW - 3600_000, "its post is queued");
  assert.ok(!(await bf.list(db, "main", NOW + 1000)).newArrivals.some((x) => x.pid === BFOLD), "and it leaves the list");
  assert.equal((await bf.tap(db, { action: "approve", pid: BFOLD, sig: G1 }, "junid", NOW + 2000)).noop, true, "not a new approval on every tap");
});

test("S44 (architect): 'Use this photo' + approve after a receive queues the post too; an 'already approved' tap never queues anything", async () => {
  const db = world();
  await looped(db, BFOLD);
  const G2 = "g1795000009999";
  await db.ref(`bf_campaign_2026/photos/${BFOLD}/gens/${G2}`).set({ url: "https://x/bfgen2.jpg" });
  const r = await bf.tap(db, { action: "use", pid: BFOLD, use: "generated", genId: G2, approve: true }, "junid", NOW);
  assert.equal(r.ok, true, r.refusal);
  assert.deepEqual([(await read(db, `bf_campaign_2026/picks/${BFOLD}`)).sig, (await read(db, `bf_campaign_2026/repost/${BFOLD}`)).auto], [G2, "received"]);
  // Approved after a receive with nothing queued (the 61 from before this fix): a stray Approve tap stays a tap that does nothing.
  await db.ref(`bf_campaign_2026/repost/${BFOLD}`).remove();
  const again = await bf.tap(db, { action: "approve", pid: BFOLD, sig: G2 }, "junid", NOW + 5000);
  assert.equal(again.noop, true, "already approved");
  assert.equal(await read(db, `bf_campaign_2026/repost/${BFOLD}`), null, "nothing is posted by a tap that changes nothing");
  const m = await bf.many(db, "approve", { [BFOLD]: G2 }, "junid", NOW + 6000);
  assert.deepEqual(m.done, []);
  assert.equal(await read(db, `bf_campaign_2026/repost/${BFOLD}`), null);
  // A write that fails is tried again, and never fails the approval.
  let calls = 0;
  const flaky = { ref: (p) => { const r = db.ref(p); if (p === `bf_campaign_2026/repost/${BFOLD}`) { const tx = r.transaction.bind(r); r.transaction = (...a) => { calls += 1; if (calls === 1) throw new Error("network"); return tx(...a); }; } return r; } };
  assert.equal(await bf.queueReceivedPost(flaky, BFOLD, await read(db, `bf_campaign_2026/picks/${BFOLD}`), "junid", NOW + 7000), true);
  assert.equal(calls, 2);
});

test("S44 (architect): the fast device clock on New Arrivals' own route — the approval still replaces the older Black Friday one and leaves the list", async () => {
  const db = world();
  await db.ref(`bf_campaign_2026/picks/${BFOLD}`).set({ state: "approved", sig: "current", at: NOW - 10 * DAY, shown: "https://x/bf.jpg", price: 650, kind: "sneakers" });
  await db.ref(`bf_campaign_2026/brain/sent/${BFOLD}`).set({ n: 1, last: NOW - 9 * DAY });
  // A real skewed movement: the tablet says two hours from now, the server recorded it an hour ago.
  await rcv.handleMovement(db, "m1", mv(BFOLD, NOW + 2 * 3600_000, "7", 2), NOW, { seenMs: NOW - 3600_000 });
  assert.equal(await read(db, `new_arrivals/items/${BFOLD}/restockAt`), NOW + 2 * 3600_000, "the receive keeps its own time");
  assert.ok((await bf.list(db, "main", NOW)).newArrivals.some((x) => x.pid === BFOLD));
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: "current" }, "junid", NOW);
  assert.equal(r.ok, true, r.refusal);
  const pick = await read(db, `bf_campaign_2026/picks/${BFOLD}`);
  assert.deepEqual([pick.src, pick.at], ["na", NOW], "the new approval is the pick");
  assert.equal((await read(db, `bf_campaign_2026/repost/${BFOLD}`)).receivedAt, NOW - 3600_000);
  await restock.recentReceives(db, NOW + 1000, { fresh: true });
  assert.ok(!(await bf.list(db, "main", NOW + 1000)).newArrivals.some((x) => x.pid === BFOLD), "off the list");
});

test("S44 (architect): a Repost Junid pressed is never overwritten; Undo leaves a post already sent on record; an approve on the New Arrivals card queues the same one post", async () => {
  const db = world();
  await looped(db, BFOLD);
  // He pressed Repost himself after the receive: the approval adds nothing to it.
  await db.ref(`bf_campaign_2026/repost/${BFOLD}`).set({ at: NOW - 60_000, by: "junid" });
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: G1 }, "junid", NOW);
  assert.deepEqual(await read(db, `bf_campaign_2026/repost/${BFOLD}`), { at: NOW - 60_000, by: "junid" });
  // Queued by an approval, then posted by the brain: a late Undo of the approval does not take the record away.
  await db.ref(`bf_campaign_2026/repost/${BFOLD}`).set({ at: NOW, by: "junid", auto: "received", approvedAt: NOW, receivedAt: NOW - 3600_000 });
  await db.ref(`bf_campaign_2026/brain/sent/${BFOLD}`).set({ n: 2, last: NOW + 60_000 });
  await bf.restore(db, r.undo, "junid", NOW + 120_000);
  assert.equal((await read(db, `bf_campaign_2026/repost/${BFOLD}`)).auto, "received", "the record of that post stays");
  // The New Arrivals card's own Approve (bfNaMirror's work) of a posted product received again.
  const db2 = world();
  await db2.ref(`bf_campaign_2026/picks/${OLD}`).set({ state: "approved", src: "na", sig: "na", shown: "https://x/old.jpg", at: NOW - 50 * DAY, price: 650, kind: "sneakers" });
  await db2.ref(`bf_campaign_2026/brain/sent/${OLD}`).set({ n: 1, last: NOW - 49 * DAY });
  await rcv.handleMovement(db2, "m1", mv(OLD, NOW - 3600_000, "7", 2), NOW);
  await bf.mirrorAndQueue(db2, OLD, NOW); // the receive moved it back to waiting: the pick follows, nothing is queued
  assert.equal(await read(db2, `bf_campaign_2026/repost/${OLD}`), null);
  const a = await na.approve(db2, { pids: [OLD] }, "junid", NOW);
  assert.deepEqual(a.approved, [OLD]);
  await bf.mirrorAndQueue(db2, OLD, NOW + 500);
  assert.equal((await read(db2, `bf_campaign_2026/repost/${OLD}`)).auto, "received");
  // A later chain move of that same approval (approved → chaining) queues nothing more.
  await db2.ref(`bf_campaign_2026/repost/${OLD}`).remove();
  await bf.mirrorAndQueue(db2, OLD, NOW + 900);
  assert.equal(await read(db2, `bf_campaign_2026/repost/${OLD}`), null);
});

test("S44 (CodeRabbit): a failed receive lookup is a failure, not 'no receive'; Undo that cannot take the post back undoes nothing and can be tapped again; the mirror remembers it wrote; the first server sighting never moves", async () => {
  const db = world();
  await looped(db, BFOLD);
  // 1. The lookup fails BEFORE the approval: the tap fails, nothing is written.
  const failing = (match) => ({ ref: (p) => { if (match(p)) throw new Error("network"); return db.ref(p); } });
  await assert.rejects(() => bf.tap(failing((p) => p.startsWith(`settings/restockLast/${BFOLD}`)), { action: "approve", pid: BFOLD, sig: G1 }, "junid", NOW), /network/);
  assert.equal((await read(db, `bf_campaign_2026/picks/${BFOLD}`)).at, NOW - 10 * DAY, "no approval without knowing about the receive");
  //    After an approval (New Arrivals' route): tried three times, then on record in decisions.
  const pickNew = { state: "approved", at: NOW, src: "na" };
  assert.equal(await bf.queueReceivedPost(failing((p) => p.startsWith(`settings/restockLast/${BFOLD}`)), BFOLD, pickNew, "junid", NOW), false);
  assert.ok(Object.values(await read(db, "bf_campaign_2026/decisions") || {}).some((d) => d.action === "repostReceivedFailed" && d.pid === BFOLD));
  // 2. Undo: the queued post cannot be taken back → nothing is undone; the same Undo then works.
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: G1 }, "junid", NOW);
  let broken = true;
  const flaky = { ref: (p) => { const ref = db.ref(p); if (broken && p === `bf_campaign_2026/repost/${BFOLD}`) ref.transaction = () => { throw new Error("network"); }; return ref; } };
  const u1 = await bf.restore(flaky, r.undo, "junid", NOW + 1000);
  assert.deepEqual([u1.done, u1.refused.map((x) => x.pid)], [[], [BFOLD]]);
  assert.equal((await read(db, `bf_campaign_2026/picks/${BFOLD}`)).at, NOW, "the approval still stands, with its post");
  broken = false;
  const u2 = await bf.restore(flaky, r.undo, "junid", NOW + 2000);
  assert.deepEqual(u2.done, [BFOLD]);
  assert.equal(await read(db, `bf_campaign_2026/repost/${BFOLD}`), null);
  assert.equal((await read(db, `bf_campaign_2026/picks/${BFOLD}`)).at, NOW - 10 * DAY);
  // 3. The mirror: the item moves on (approved → chaining) between its passes — it still reports that it wrote.
  const db2 = world();
  await db2.ref(`bf_campaign_2026/picks/${OLD}`).set({ state: "approved", src: "na", sig: "na", shown: "https://x/old.jpg", at: NOW - 50 * DAY, price: 650, kind: "sneakers" });
  await db2.ref(`bf_campaign_2026/brain/sent/${OLD}`).set({ n: 1, last: NOW - 49 * DAY });
  await rcv.handleMovement(db2, "m1", mv(OLD, NOW - 3600_000, "7", 2), NOW);
  await bf.mirrorAndQueue(db2, OLD, NOW);
  await na.approve(db2, { pids: [OLD] }, "junid", NOW);
  let moved = false;
  const moving = { ref: (p) => { const ref = db2.ref(p); if (p === `bf_campaign_2026/picks/${OLD}`) { const tx = ref.transaction.bind(ref); ref.transaction = async (...a) => { const out = await tx(...a); if (!moved) { moved = true; await db2.ref(`new_arrivals/items/${OLD}/status`).set("chaining"); } return out; }; } return ref; } };
  const m = await bf.mirrorAndQueue(moving, OLD, NOW + 500);
  assert.equal(m.changed, true, "a second pass that finds the pick written does not erase 'I wrote it'");
  assert.equal((await read(db2, `bf_campaign_2026/repost/${OLD}`)).auto, "received");
  // 4. The first server sighting of a receive stays put as more sizes are scanned.
  let rec = restock.mergeReceive(null, "a", restock.receiveOf(mv(OLD, NOW + 2 * 3600_000, "7", 1), NOW - 60_000));
  rec = restock.mergeReceive(rec, "b", restock.receiveOf(mv(OLD, NOW + 2 * 3600_000 + 60_000, "8", 1), NOW + 60_000));
  assert.deepEqual([rec.firstSeenAt, rec.seenAt, restock.settledFrom(rec)], [NOW - 60_000, NOW + 60_000, NOW - 60_000]);
  assert.equal(restock.settledFrom({ firstAt: NOW + 5, seenAt: NOW - 5 }), NOW - 5, "an older record (no firstSeenAt) uses seenAt");
});

test("S44 (architect 4): an Undo that takes the post back and is then refused puts the post back — approval and post exactly as they were", async () => {
  const db = world();
  // New Arrivals' route: approved after a receive (its post queued), then the chain moved it on — un-approve refuses.
  await db.ref(`bf_campaign_2026/picks/${BFOLD}`).set({ state: "approved", sig: "current", at: NOW - 10 * DAY, shown: "https://x/bf.jpg", price: 650, kind: "sneakers" });
  await db.ref(`bf_campaign_2026/brain/sent/${BFOLD}`).set({ n: 1, last: NOW - 9 * DAY });
  await rcv.handleMovement(db, "m1", mv(BFOLD, NOW - 3600_000, "7", 2), NOW);
  const r = await bf.tap(db, { action: "approve", pid: BFOLD, sig: "current" }, "junid", NOW);
  const queued = await read(db, `bf_campaign_2026/repost/${BFOLD}`);
  assert.equal(queued.auto, "received");
  const refusing = { ref: (p) => { if (p === `new_arrivals/items/${BFOLD}`) throw new Error("moved on — cannot be taken back"); return db.ref(p); } };
  const u = await bf.restore(refusing, r.undo, "junid", NOW + 1000);
  assert.deepEqual([u.done, u.refused.map((x) => x.pid)], [[], [BFOLD]]);
  assert.deepEqual(await read(db, `bf_campaign_2026/repost/${BFOLD}`), queued, "the post waits again");
  assert.equal((await read(db, `bf_campaign_2026/picks/${BFOLD}`)).at, NOW, "the approval stands");
  // Black Friday's route: the pick changes between the check and the write — refused, and the post is back.
  const db2 = world();
  await looped(db2, BFOLD);
  const r2 = await bf.tap(db2, { action: "approve", pid: BFOLD, sig: G1 }, "junid", NOW);
  const q2 = await read(db2, `bf_campaign_2026/repost/${BFOLD}`);
  let raced = false;
  const racing = { ref: (p) => { const ref = db2.ref(p); if (p === `bf_campaign_2026/picks/${BFOLD}`) { const tx = ref.transaction.bind(ref); ref.transaction = async (...a) => { if (!raced) { raced = true; await db2.ref(`${p}/at`).set(NOW + 1); } return tx(...a); }; } return ref; } };
  const u2 = await bf.restore(racing, r2.undo, "junid", NOW + 1000);
  assert.deepEqual([u2.done, u2.refused.map((x) => x.pid)], [[], [BFOLD]]);
  assert.deepEqual(await read(db2, `bf_campaign_2026/repost/${BFOLD}`), q2);
  // A Repost he pressed meanwhile is never replaced by the one put back.
  await db2.ref(`bf_campaign_2026/repost/${BFOLD}`).set({ at: NOW + 5, by: "junid" });
  await bf.requeueRepost(db2, BFOLD, q2);
  assert.deepEqual(await read(db2, `bf_campaign_2026/repost/${BFOLD}`), { at: NOW + 5, by: "junid" });
});
