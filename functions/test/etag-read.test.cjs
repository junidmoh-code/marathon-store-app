// lib/etag-read.cjs — a node is downloaded again only when the database says it changed (cost, 3 Dec 2026).
// The reader must never answer from age, never return a value the server did not vouch for on THIS call,
// fall back to the plain Admin read on any doubt — and NEVER put the probe's name on a request that has a body.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createEtagReader, fromRest, restPathOf, restBaseOf, PROBE_AGENT, READ_AGENT } = require("../lib/etag-read.cjs");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");

const BASE = "https://example-rtdb.europe-west1.firebasedatabase.app";
const hash = (s) => `"${[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)}"`;
const isProbe = (r) => /^marathon-etag-probe\/1 \([A-Za-z0-9_.-]+\)$/.test(r.agent);
const isRead = (r) => /^marathon-etag-read\/1 \([A-Za-z0-9_.-]+\)$/.test(r.agent);

/** A REST server over a plain object, as the real one answers: `?print=silent` → 204 + ETag and no body;
 *  otherwise 200 + ETag + the node. Every request is logged with whether its response carried a body. */
function fakeRest(data, log = []) {
  const at = (path) => path.split("/").map(decodeURIComponent).reduce((n, k) => (n == null ? null : n[k] ?? null), data);
  const fetchImpl = async (url, { headers }) => {
    const [p, q] = url.slice(BASE.length + 1).split("?");
    const path = p.replace(/\.json$/, "");
    const text = JSON.stringify(at(path));
    const etag = hash(text);
    const row = { path, silent: q === "print=silent", auth: headers.Authorization, asked: headers["X-Firebase-ETag"], agent: headers["User-Agent"], conditional: headers["If-None-Match"] || null };
    log.push(row);
    if (row.silent) { row.status = 204; row.body = 0; return { status: 204, headers: { get: (h) => (h.toLowerCase() === "etag" ? etag : null) }, text: async () => "" }; }
    row.status = 200; row.body = text.length;
    return { status: 200, headers: { get: (h) => (h.toLowerCase() === "etag" ? etag : null) }, text: async () => text };
  };
  return { fetchImpl, log };
}
/** THE RULE the cost watcher depends on: the probe's name is only ever on a bodiless request. */
const assertMarkerNeverOnABody = (log) => {
  for (const r of log) {
    assert.ok(isProbe(r) || isRead(r), "every request names itself");
    if (isProbe(r)) { assert.equal(r.body, 0, "a request named as a probe never has a body"); assert.equal(r.silent, true); assert.equal(r.status, 204); }
    if (r.body > 0) assert.ok(isRead(r), "a response with a body is always under the read name");
    assert.equal(r.conditional, null, "no If-None-Match: a changed node would answer it with a body");
    assert.equal(r.asked, "true");
  }
};
const cred = (calls = { n: 0 }) => ({ getAccessToken: async () => { calls.n += 1; return { access_token: `tok${calls.n}`, expires_in: 3600 }; } });
const dbOf = (credential = cred(), sdk = {}) => ({ app: { options: { databaseURL: BASE, credential } }, ref: (p) => ({ once: async () => ({ val: () => (sdk.read ? sdk.read(p) : "SDK") }) }) });
const reader = (opts) => createEtagReader({ restBase: (db) => db?.app?.options?.databaseURL || null, ...opts });
const shape = (log) => log.map((r) => `${isProbe(r) ? "probe" : "read"}:${r.status}`);

test("the two names are different, and both name the function", () => {
  assert.match(PROBE_AGENT, /^marathon-etag-probe\/1 \([A-Za-z0-9_.-]+\)$/);
  assert.match(READ_AGENT, /^marathon-etag-read\/1 \([A-Za-z0-9_.-]+\)$/);
  assert.ok(!READ_AGENT.includes("marathon-etag-probe"));
});

test("first read: one full read, no probe; unchanged: one bodiless probe; changed: exactly one probe + one read", async () => {
  const data = { camp: { picks: { p1: { state: "approved", at: 5 } } } };
  const { fetchImpl, log } = fakeRest(data);
  const r = reader({ fetchImpl });
  const db = dbOf();
  const a = await r.read(db, "camp/picks");
  assert.deepEqual(a, { p1: { state: "approved", at: 5 } });
  assert.deepEqual(shape(log), ["read:200"], "nothing kept: no probe is spent");
  const b = await r.read(db, "camp/picks");
  assert.deepEqual(shape(log), ["read:200", "probe:204"], "unchanged: the probe alone");
  assert.deepEqual(b, a);
  assert.notEqual(b, a, "a fresh object every call — a caller may change what it gets");
  b.p1.state = "MUTATED";
  assert.equal((await r.read(db, "camp/picks")).p1.state, "approved", "a caller's change never reaches the held copy");

  log.length = 0;
  data.camp.picks.p2 = { state: "rejected" };
  const c = await r.read(db, "camp/picks");
  assert.deepEqual(shape(log), ["probe:204", "read:200"], "a changed node: exactly one probe with no body, then one read");
  assert.equal(log[0].body, 0);
  assert.ok(log[1].body > 0);
  assert.deepEqual(Object.keys(c), ["p1", "p2"]);
  log.length = 0;
  assert.equal((await r.read(db, "camp/picks")).p2.state, "rejected");
  assert.deepEqual(shape(log), ["probe:204"], "the copy kept from that read is the one the next probe confirms");
  assertMarkerNeverOnABody(log);
  assert.deepEqual({ notModified: r.stats.notModified, downloaded: r.stats.downloaded, fallback: r.stats.fallback }, { notModified: 3, downloaded: 2, fallback: 0 });
});

test("the marker never appears on a request whose response had a body — across reads, changes, nulls and many paths", async () => {
  const data = { a: { v: 1 }, b: [1, 2], c: null, d: { deep: { x: "y" } } };
  const { fetchImpl, log } = fakeRest(data);
  const r = reader({ fetchImpl });
  const db = dbOf();
  for (let round = 0; round < 6; round++) {
    for (const p of ["a", "b", "c", "d/deep", "missing/node"]) await r.read(db, p);
    if (round === 1) data.a.v = 2;
    if (round === 2) data.c = { now: "here" };
    if (round === 3) { delete data.d.deep; data.b.push(3); }
  }
  assertMarkerNeverOnABody(log);
  assert.ok(log.some(isProbe) && log.some(isRead));
  assert.equal(log.filter((x) => x.body > 0 && isProbe(x)).length, 0);
});

test("the ETag kept is the one that came WITH the kept body, never the probe's", async () => {
  // The node changes twice: once before the probe (so the probe sees tag B), and again before the read (body C).
  // Keeping the probe's tag B with body C would let a later probe that sees B again confirm the wrong value.
  const values = { A: '{"v":"A"}', B: '{"v":"B"}', C: '{"v":"C"}' };
  let cur = "A";
  const log = [];
  const fetchImpl = async (url, { headers }) => {
    const silent = url.endsWith("?print=silent");
    if (silent) { log.push(["probe", cur]); return { status: 204, headers: { get: () => `"${cur}"` }, text: async () => "" }; }
    if (cur === "B") cur = "C"; // changed again between the probe and the read
    log.push(["read", cur, headers["User-Agent"]]);
    return { status: 200, headers: { get: () => `"${cur}"` }, text: async () => values[cur] };
  };
  const r = reader({ fetchImpl });
  const db = dbOf();
  assert.deepEqual(await r.read(db, "n"), { v: "A" });
  cur = "B";
  assert.deepEqual(await r.read(db, "n"), { v: "C" }, "the body that was read is the value");
  assert.equal(r._held.get("n").etag, '"C"', "kept with ITS ETag");
  cur = "B"; // the node goes back to B
  assert.deepEqual(await r.read(db, "n"), { v: "C" }, "(B → the read moves it to C again in this fake)");
  cur = "A";
  assert.deepEqual(await r.read(db, "n"), { v: "A" }, "a probe that sees another tag always reads again");
});

test("a probe that answers WITH A BODY switches the reader off for the rest of the instance: plain reads only", async () => {
  const data = { n: { v: 1 }, m: { w: 1 } };
  const rest = fakeRest(data);
  let broken = false;
  const calls = [];
  const fetchImpl = async (url, o) => {
    calls.push(url);
    if (broken && url.endsWith("?print=silent")) return { status: 200, headers: { get: () => '"x"' }, text: async () => '{"v":1}' };
    return rest.fetchImpl(url, o);
  };
  const r = reader({ fetchImpl });
  const db = dbOf(cred(), { read: (p) => `sdk:${p}` });
  await r.read(db, "n");
  broken = true;
  assert.equal(await r.read(db, "n"), "sdk:n", "the body under the probe's name is not used");
  assert.equal(r.stats.probeOff, true);
  const n = calls.length;
  assert.equal(await r.read(db, "n"), "sdk:n");
  assert.equal(await r.read(db, "m"), "sdk:m", "every path, held or not");
  assert.equal(calls.length, n, "no REST request at all after that");
  assert.equal(r._held.has("n"), false);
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

test("null (a missing node) is a value like any other: held, probed, and seen when it appears", async () => {
  const data = { a: {} };
  const { fetchImpl, log } = fakeRest(data);
  const r = reader({ fetchImpl });
  const db = dbOf();
  assert.equal(await r.read(db, "a/missing"), null);
  assert.equal(await r.read(db, "a/missing"), null);
  assert.deepEqual(shape(log), ["read:200", "probe:204"]);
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
    ["304", async () => ({ status: 304, headers: { get: () => null }, text: async () => "" })],
    ["throw", async () => { throw new Error("socket hang up"); }],
    ["bad json", async () => ({ status: 200, headers: { get: () => '"e"' }, text: async () => "<html>" })],
  ]) {
    const r = reader({ fetchImpl });
    assert.equal(await r.read(db, "a/b"), "sdk:a/b", name);
    assert.equal(r.stats.fallback, 1, name);
    assert.equal(r._held.size, 0, `${name}: nothing is held from a failed read`);
  }
  // The same failures on the PROBE of a held copy: the plain read, and the copy is forgotten.
  for (const [name, probeAnswer] of [
    ["probe 500", { status: 500, headers: { get: () => null }, text: async () => "" }],
    ["probe 304", { status: 304, headers: { get: () => null }, text: async () => "" }],
    ["probe 204 with no ETag", { status: 204, headers: { get: () => null }, text: async () => "" }],
  ]) {
    const rest = fakeRest({ a: { b: 1 } });
    let bad = false;
    const r = reader({ fetchImpl: async (u, o) => (bad && u.endsWith("?print=silent") ? probeAnswer : rest.fetchImpl(u, o)) });
    assert.equal(await r.read(db, "a/b"), 1);
    bad = true;
    assert.equal(await r.read(db, "a/b"), "sdk:a/b", name);
    assert.equal(r._held.size, 0, name);
  }
  const r = reader({ fetchImpl: async () => { throw new Error("must not be called"); } });
  for (const p of ["a?orderBy=x", "", "a/../b", "a/.settings", "a/$key", "a//b"]) assert.equal(await r.read(db, p, async () => "old"), "old", `"${p}" is not a plain path`);
});

test("a failure AFTER a good read forgets the copy; the next good read downloads in full under the read name", async () => {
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
  const last = rest.log[rest.log.length - 1];
  assert.equal(last.status, 200);
  assert.ok(isRead(last));
  assertMarkerNeverOnABody(rest.log);
});

test("a full read with no ETag is used once and never held", async () => {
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
  assert.deepEqual(shape(log.slice(-1)), ["read:200"], "not held → read in full, with no probe");
  assertMarkerNeverOnABody(log);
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
  const sdk = []; sdk[2] = "16:15"; sdk[3] = "17:15";
  const v = fromRest('{"slots":{"2026-11-20":[null,null,"16:15","17:15"]},"n":null,"deep":[[null,{"a":[null,1]}]]}');
  assert.deepStrictEqual(v.slots["2026-11-20"], sdk);
  assert.deepEqual(Object.keys(v.slots["2026-11-20"]), ["2", "3"]);
  assert.equal(0 in v.slots["2026-11-20"], false);
  assert.equal(v.n, null, "a null that is not inside an array is left alone");
  assert.deepEqual(Object.keys(v.deep[0]), ["1"]);
  assert.deepEqual(Object.keys(v.deep[0][1].a), ["1"]);
  assert.equal(fromRest("null"), null);
  // Through the reader, on the download AND on the probed copy.
  const fetchImpl = async (url) => (url.endsWith("?print=silent")
    ? { status: 204, headers: { get: () => '"e1"' }, text: async () => "" }
    : { status: 200, headers: { get: () => '"e1"' }, text: async () => '[null,null,"16:15","17:15"]' });
  const r = reader({ fetchImpl });
  assert.deepStrictEqual(await r.read(dbOf(), "c"), sdk);
  assert.deepStrictEqual(await r.read(dbOf(), "c"), sdk);
  assert.equal(r.stats.notModified, 1);
});
