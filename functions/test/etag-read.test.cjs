// lib/etag-read.cjs — a node is downloaded again only when the database says it changed (cost, 3 Dec 2026).
// The reader must never answer from age, never return a value the server did not vouch for on THIS call,
// and must fall back to the plain Admin read on any doubt.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createEtagReader, fromRest, restPathOf, restBaseOf } = require("../lib/etag-read.cjs");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");

const BASE = "https://example-rtdb.europe-west1.firebasedatabase.app";
const hash = (s) => `"${[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)}"`;

/** A REST server over a plain object: 200 + ETag, or 304 when If-None-Match is the current hash. */
function fakeRest(data, log = []) {
  const at = (path) => path.split("/").map(decodeURIComponent).reduce((n, k) => (n == null ? null : n[k] ?? null), data);
  const fetchImpl = async (url, { headers }) => {
    const path = url.slice(BASE.length + 1).replace(/\.json$/, "");
    const text = JSON.stringify(at(path));
    const etag = hash(text);
    const row = { path, conditional: headers["If-None-Match"] || null, auth: headers.Authorization, asked: headers["X-Firebase-ETag"], agent: headers["User-Agent"] };
    log.push(row);
    if (headers["If-None-Match"] === etag) { row.status = 304; return { status: 304, headers: { get: () => etag }, text: async () => "" }; }
    row.status = 200; row.bytes = text.length;
    return { status: 200, headers: { get: (h) => (h.toLowerCase() === "etag" ? etag : null) }, text: async () => text };
  };
  return { fetchImpl, log };
}
const cred = (calls = { n: 0 }) => ({ getAccessToken: async () => { calls.n += 1; return { access_token: `tok${calls.n}`, expires_in: 3600 }; } });
const dbOf = (credential = cred(), sdk = {}) => ({ app: { options: { databaseURL: BASE, credential } }, ref: (p) => ({ once: async () => ({ val: () => (sdk.read ? sdk.read(p) : "SDK") }) }) });
const reader = (opts) => createEtagReader({ restBase: (db) => db?.app?.options?.databaseURL || null, ...opts });

test("first read downloads; an unchanged node is a 304 and the same value; a changed node downloads again", async () => {
  const data = { camp: { picks: { p1: { state: "approved", at: 5 } }, web: { p1: { on: true } } } };
  const { fetchImpl, log } = fakeRest(data);
  const r = reader({ fetchImpl });
  const db = dbOf();
  const a = await r.read(db, "camp/picks");
  assert.deepEqual(a, { p1: { state: "approved", at: 5 } });
  assert.equal(log[0].status, 200);
  assert.equal(log[0].asked, "true", "the ETag is asked for on every read");
  assert.ok(log.every((r) => /^marathon-etag-probe\/1 \([A-Za-z0-9_.-]+\)$/.test(r.agent)), "every request, the download and the 304 alike, carries the marker the cost watcher reads");
  const b = await r.read(db, "camp/picks");
  assert.equal(log[1].status, 304, "unchanged: nothing is sent");
  assert.deepEqual(b, a);
  assert.notEqual(b, a, "a fresh object every call — a caller may change what it gets");
  b.p1.state = "MUTATED";
  assert.equal((await r.read(db, "camp/picks")).p1.state, "approved", "a caller's change never reaches the held copy");
  data.camp.picks.p2 = { state: "rejected" };
  const c = await r.read(db, "camp/picks");
  assert.equal(log[3].status, 200, "changed: downloaded again");
  assert.deepEqual(Object.keys(c), ["p1", "p2"]);
  assert.equal((await r.read(db, "camp/picks")).p2.state, "rejected");
  assert.equal(log[4].status, 304);
  assert.deepEqual({ ...r.stats, lastFallback: null }, { notModified: 3, downloaded: 2, fallback: 0, lastFallback: null });
});

test("the server is asked on EVERY call — nothing is ever served from age", async () => {
  const data = { n: { v: 1 } };
  const { fetchImpl, log } = fakeRest(data);
  let t = 0;
  const r = reader({ fetchImpl, now: () => t });
  const db = dbOf();
  for (let i = 0; i < 5; i++) { t += 1; await r.read(db, "n"); }
  assert.equal(log.length, 5);
  data.n.v = 2;
  assert.deepEqual(await r.read(db, "n"), { v: 2 }, "a change one millisecond old is seen");
});

test("null (a missing node) is a value like any other: held, revalidated, and seen when it appears", async () => {
  const data = { a: {} };
  const { fetchImpl, log } = fakeRest(data);
  const r = reader({ fetchImpl });
  const db = dbOf();
  assert.equal(await r.read(db, "a/missing"), null);
  assert.equal(await r.read(db, "a/missing"), null);
  assert.equal(log[1].status, 304);
  data.a.missing = { here: true };
  assert.deepEqual(await r.read(db, "a/missing"), { here: true });
});

test("any doubt is the plain Admin read: a fake db, a query-shaped path, an error status, a thrown fetch, bad JSON", async () => {
  const fake = makeFakeDb({ x: { y: 3 } });
  const r0 = createEtagReader({ fetchImpl: async () => { throw new Error("must not be called"); } });
  assert.equal(await r0.read(fake, "x/y"), 3, "a database with no REST base (tests, the emulator) is read the old way");
  assert.equal(r0.stats.fallback, 1);

  const db = dbOf(cred(), { read: (p) => `sdk:${p}` });
  for (const [name, fetchImpl] of [
    ["500", async () => ({ status: 500, headers: { get: () => null }, text: async () => "boom" })],
    ["400", async () => ({ status: 400, headers: { get: () => null }, text: async () => "{}" })],
    ["throw", async () => { throw new Error("socket hang up"); }],
    ["bad json", async () => ({ status: 200, headers: { get: () => '"e"' }, text: async () => "<html>" })],
    ["304 with nothing held", async () => ({ status: 304, headers: { get: () => null }, text: async () => "" })],
  ]) {
    const r = reader({ fetchImpl });
    assert.equal(await r.read(db, "a/b"), "sdk:a/b", name);
    assert.equal(r.stats.fallback, 1, name);
    assert.equal(r._held.size, 0, `${name}: nothing is held from a failed read`);
  }
  const r = reader({ fetchImpl: async () => { throw new Error("must not be called"); } });
  for (const p of ["a?orderBy=x", "", "a/../b", "a/.settings", "a/$key", "a//b"]) assert.equal(await r.read(db, p, async () => "old"), "old", `"${p}" is not a plain path`);
});

test("a failure AFTER a good read forgets the copy; the next good read downloads in full", async () => {
  const data = { n: { v: 1 } };
  const rest = fakeRest(data);
  let broken = false;
  const r = reader({ fetchImpl: async (...a) => { if (broken) throw new Error("down"); return rest.fetchImpl(...a); } });
  const db = dbOf(cred(), { read: () => "sdk" });
  await r.read(db, "n");
  broken = true;
  assert.equal(await r.read(db, "n"), "sdk");
  broken = false;
  await r.read(db, "n");
  assert.equal(rest.log[rest.log.length - 1].status, 200);
  assert.equal(rest.log[rest.log.length - 1].conditional, null);
});

test("a response with no ETag is used once and never held", async () => {
  let n = 0;
  const r = reader({ fetchImpl: async () => { n += 1; return { status: 200, headers: { get: () => null }, text: async () => JSON.stringify({ n }) }; } });
  const db = dbOf();
  assert.deepEqual(await r.read(db, "p"), { n: 1 });
  assert.deepEqual(await r.read(db, "p"), { n: 2 });
  assert.equal(r._held.size, 0);
});

test("the token is minted once and reused; a 401 drops it so the next call mints a new one", async () => {
  const calls = { n: 0 };
  const data = { n: 1 };
  const rest = fakeRest(data);
  let refuse = false;
  const r = reader({ fetchImpl: async (u, o) => (refuse ? { status: 401, headers: { get: () => null }, text: async () => "" } : rest.fetchImpl(u, o)) });
  const db = dbOf(cred(calls), { read: () => "sdk" });
  await r.read(db, "n"); await r.read(db, "n");
  assert.equal(calls.n, 1);
  refuse = true; assert.equal(await r.read(db, "n"), "sdk");
  refuse = false; await r.read(db, "n");
  assert.equal(calls.n, 2);
  assert.equal(rest.log[rest.log.length - 1].auth, "Bearer tok2");
});

test("memory is bounded: the least recently used copies go first, and an over-sized node is never held", async () => {
  const data = { a: "x".repeat(40), b: "y".repeat(40), c: "z".repeat(40), big: "B".repeat(500) };
  const { fetchImpl, log } = fakeRest(data);
  const r = reader({ fetchImpl, maxChars: 100 });
  const db = dbOf();
  await r.read(db, "a"); await r.read(db, "b");
  await r.read(db, "a");            // a is now the most recently used
  await r.read(db, "c");            // over the cap: b goes
  assert.deepEqual([...r._held.keys()].sort(), ["a", "c"]);
  assert.ok(r._heldChars() <= 100);
  await r.read(db, "big");
  assert.ok(!r._held.has("big"));
  await r.read(db, "big");
  assert.equal(log[log.length - 1].status, 200, "not held → downloaded, never a wrong 304");
});

test("restPathOf / restBaseOf", () => {
  assert.equal(restPathOf("/a/b c/"), "a/b%20c");
  assert.equal(restPathOf("bf_campaign_2026/brain/sent"), "bf_campaign_2026/brain/sent");
  assert.equal(restPathOf("a?b"), null);
  const saved = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
  delete process.env.FIREBASE_DATABASE_EMULATOR_HOST;
  try {
    assert.equal(restBaseOf({ app: { options: { databaseURL: `${BASE}/` } } }), BASE);
    assert.equal(restBaseOf({ app: { options: { databaseURL: "http://localhost:9000?ns=x" } } }), null);
    assert.equal(restBaseOf({}), null);
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9";
    assert.equal(restBaseOf({ app: { options: { databaseURL: BASE } } }), null, "the emulator is read the old way");
  } finally { if (saved === undefined) delete process.env.FIREBASE_DATABASE_EMULATOR_HOST; else process.env.FIREBASE_DATABASE_EMULATOR_HOST = saved; }
});

test("a list with missing indices is the SDK's list: holes, not nulls (found against the live database)", async () => {
  // brain/control/slots/{day} = { 2: "16:15", 3: "17:15" }: the SDK's val() is [ <2 empty>, "16:15", "17:15" ].
  const sdk = []; sdk[2] = "16:15"; sdk[3] = "17:15";
  const v = fromRest('{"slots":{"2026-11-20":[null,null,"16:15","17:15"]},"n":null,"deep":[[null,{"a":[null,1]}]]}');
  assert.deepStrictEqual(v.slots["2026-11-20"], sdk);
  assert.deepEqual(Object.keys(v.slots["2026-11-20"]), ["2", "3"]);
  assert.equal(0 in v.slots["2026-11-20"], false);
  assert.equal(v.n, null, "a null that is not inside an array is left alone");
  assert.deepEqual(Object.keys(v.deep[0]), ["1"]);
  assert.deepEqual(Object.keys(v.deep[0][1].a), ["1"]);
  assert.equal(fromRest("null"), null);
  // Through the reader, on the download AND on the 304.
  const data = { c: { 2: "16:15", 3: "17:15" } };
  const fetchImpl = async (url, { headers }) => (headers["If-None-Match"] === '"e1"'
    ? { status: 304, headers: { get: () => '"e1"' }, text: async () => "" }
    : { status: 200, headers: { get: () => '"e1"' }, text: async () => '[null,null,"16:15","17:15"]' });
  const r = reader({ fetchImpl });
  assert.deepStrictEqual(await r.read(dbOf(), "c"), sdk);
  assert.deepStrictEqual(await r.read(dbOf(), "c"), sdk);
  assert.equal(r.stats.notModified, 1);
  void data;
});
