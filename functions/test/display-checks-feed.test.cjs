// getDisplayChecksFeed (29 Dec 2026). Run: node --test functions/test/display-checks-feed.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { runGetFeed, createFeedReader } = require("../displayChecks/readFeed.js");
const { __resetDisplaySettingsCacheForTests } = require("../displayChecks/settings.cjs");
const { SEED_REGISTRY } = require("../lib/network-registry.cjs");

const NOW = Date.parse("2026-12-29T06:00:00Z");
const rec = (checkId, status = "open", more = {}) => ({ checkId, status, productId: "p", productName: "Cap", createdAt: 1, appliedMovements: { x: true }, ...more });
function world() {
  return {
    users: { none: { displayName: "Kalid" }, wh: { role: "warehouse", permissions: ["warehouse"] }, pe: { destShop: "marathon-pe", permissions: [] }, tv: { username: "tv", role: "admin", permissions: ["display", "display_checks"] } },
    displayChecks_settings: { trophy: { enabled: true }, "marathon-pine": { enabled: false } },
    displayChecks_active: {
      "marathon-pe": { a: rec("A"), b: rec("B", "held"), c: rec("C", "completed") },
      trophy: { t: rec("T") },
      concrete: { w: rec("W", "open", { kind: "online_pick" }), d: rec("D") },
      "marathon-pine": { x: rec("X") },
    },
    displayChecks: { "marathon-pe": { "2026-12-29": { Z: rec("Z", "completed", { result: "confirmed" }) } } },
  };
}
const at = (root, p) => p.split("/").reduce((n, k) => (n == null ? undefined : n[k]), root) ?? null;
function setup(root = world()) {
  __resetDisplaySettingsCacheForTests();
  const paths = [];
  const db = { ref: (p) => ({ once: async () => { paths.push(p); if (root.__fail && p.includes(root.__fail)) throw new Error("down"); return { val: () => at(root, p) }; } }) };
  const readFeed = createFeedReader({ read: async (d, p) => (await d.ref(p).once()).val(), ttlMs: 1000 });
  const call = (uid, data, nowMs = NOW, email = `${uid}@marathon.internal`) => runGetFeed(db, { uid, email, emailVerified: false, data, nowMs, network: SEED_REGISTRY, readFeed });
  return { root, call, paths };
}

test("every kind of staff account reads Marathon PE and Trophy; tombstones and internals are not sent", async () => {
  const { call } = setup();
  for (const uid of ["none", "wh", "pe"]) {
    const pe = (await call(uid, { store: "marathon-pe" })).data;
    assert.deepEqual(Object.keys(pe.items), ["a", "b"]);
    assert.equal(pe.items.a.appliedMovements, undefined);
    assert.deepEqual(Object.keys(pe.completed), ["Z"]);
    assert.equal(pe.saDate, "2026-12-29");
    assert.deepEqual(Object.keys((await call(uid, { store: "trophy" })).data.items), ["t"]);
  }
});

test("the TV login, an account with no record and an unverified owner address get nothing", async () => {
  const { call } = setup();
  assert.equal((await call("tv", { store: "trophy" })).error[0], "permission-denied");
  assert.equal((await call("ghost", {})).error[0], "permission-denied");
  assert.equal((await call("ghost", { store: "trophy" }, NOW, "gunidmoh@gmail.com")).error[0], "permission-denied");
});

test("only a known store, and only that store's own nodes are read", async () => {
  const { call, paths } = setup();
  for (const store of ["", "hub2", "central", "../users", 7, "__proto__"]) assert.equal((await call("none", { store })).error[0], "invalid-argument", String(store));
  paths.length = 0;
  await call("none", { store: "trophy" });
  assert.ok(paths.every((p) => /^(users\/none|displayChecks_settings\/[\w-]+\/\w+|displayChecks_active\/trophy|displayChecks\/trophy\/2026-12-29)$/.test(p)), paths.join());
});

test("switches: what is stored for each store; no store → no feed", async () => {
  const { call } = setup();
  const { data } = await call("none", {});
  assert.deepEqual(data.switches["marathon-pine"], { enabled: false, scope: null });
  assert.deepEqual(data.switches["marathon-pe"], { enabled: null, scope: null });
  assert.equal(data.items, undefined);
});

test("a store switched off sends no checks; one with only its website strip on sends website lines only", async () => {
  const { call } = setup();
  assert.deepEqual((await call("none", { store: "marathon-pine" })).data.items, {});
  assert.deepEqual(Object.keys((await call("none", { store: "concrete" })).data.items), ["w"]);   // not live, switch unset
});

test("a phone with a recent version gets only the changes; an unknown version gets everything", async () => {
  const { root, call } = setup();
  const first = (await call("none", { store: "marathon-pe" })).data;
  const same = (await call("none", { store: "marathon-pe", rev: first.rev })).data;
  assert.deepEqual([same.full, same.items, same.removed], [false, {}, []]);
  const act = root.displayChecks_active["marathon-pe"];
  act.a = rec("A", "completed"); act.b = rec("B", "open"); act.n = rec("N");
  const next = (await call("none", { store: "marathon-pe", rev: first.rev }, NOW + 2000)).data;
  assert.equal(next.full, false);
  assert.deepEqual(Object.keys(next.items).sort(), ["b", "n"]);
  assert.deepEqual(next.removed, ["a"]);
  assert.equal((await call("none", { store: "marathon-pe", rev: "old" }, NOW + 2000)).data.full, true);
});

test("many phones at once read the active list once", async () => {
  const { call, paths } = setup();
  await Promise.all(Array.from({ length: 10 }, () => call("none", { store: "marathon-pe" })));
  assert.equal(paths.filter((p) => p === "displayChecks_active/marathon-pe").length, 1);
});

test("a failed read is an error, never an empty day or 'off'", async () => {
  const a = setup(); a.root.__fail = "displayChecks_active/trophy";
  assert.equal((await a.call("none", { store: "trophy" })).error[0], "unavailable");
  const b = setup(); b.root.__fail = "displayChecks_settings/trophy";
  assert.equal((await b.call("none", { store: "trophy" })).error[0], "unavailable");
  assert.equal((await b.call("none", {})).data.switches.trophy, undefined);
});

test("gz: a full list is packed, and unpacks to exactly the plain one; a partial answer stays plain", async () => {
  const { call } = setup();
  const plain = (await call("none", { store: "marathon-pe" })).data;
  const gz = (await call("none", { store: "marathon-pe", gz: true })).data;
  assert.equal(gz.items, undefined);
  assert.deepEqual(JSON.parse(require("node:zlib").gunzipSync(Buffer.from(gz.itemsGz, "base64"))), plain.items);
  assert.deepEqual((await call("none", { store: "marathon-pe", gz: true, rev: plain.rev })).data.items, {});
  assert.deepEqual((await call("none", { store: "marathon-pe" })).data.items, plain.items);   // packing never alters the shared version
});
