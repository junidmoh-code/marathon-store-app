// lib/etag-read.cjs — a node is downloaded again only when the database says it changed (cost, 3 Dec 2026).
// The reader must never answer from age, never return a value the server did not vouch for on THIS call,
// fall back to the plain Admin read on any doubt — and NEVER put the probe's name on a request that has a body.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createEtagReader, fromRest, restPathOf, restBaseOf, baseFromDb, PROBE_AGENT, READ_AGENT } = require("../lib/etag-read.cjs");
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
// A database as the Admin SDK gives it: ref() is the root and prints as the instance's URL. The app's own
// databaseURL is deliberately ANOTHER instance: the reader must never take its base from there.
const dbOf = (credential = cred(), sdk = {}, base = BASE) => ({
  app: { options: { databaseURL: "https://the-apps-default-rtdb.firebaseio.com", credential } },
  ref: (p) => (p === undefined ? { toString: () => `${base}/` } : { once: async () => ({ val: () => (sdk.read ? sdk.read(p) : "SDK") }) }),
});
// baseFromDb, not restBaseOf: `npm test` sets the emulator variable, under which restBaseOf is always null.
const reader = (opts) => createEtagReader({ restBase: baseFromDb, log: () => {}, ...opts });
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
  let t = 0;
  const r = reader({ now: () => t, fetchImpl: async (...a) => { if (broken) throw new Error("down"); return rest.fetchImpl(...a); } });
  const db = dbOf(cred(), { read: () => "sdk" });
  await r.read(db, "n");
  broken = true;
  assert.equal(await r.read(db, "n"), "sdk");
  broken = false;
  t += 6 * 60 * 1000; // past the cool-down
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

test("the token is minted once and reused; ONE 401 is a stale token: dropped, minted again, the request sent once more", async () => {
  const calls = { n: 0 };
  const rest = fakeRest({ n: 1 });
  let refuse = 0, t = 0;
  const r = reader({ now: () => t, fetchImpl: async (u, o) => (refuse-- > 0 ? { status: 401, headers: { get: () => null }, text: async () => "" } : rest.fetchImpl(u, o)) });
  const db = dbOf(cred(calls), { read: () => "sdk" });
  await r.read(db, "n"); await r.read(db, "n");
  assert.equal(calls.n, 1);
  refuse = 1;
  assert.equal(await r.read(db, "n"), 1, "the retry answered: no plain read, no cool-down");
  assert.equal(calls.n, 2);
  assert.equal(rest.log[rest.log.length - 1].auth, "Bearer tok2");
  assert.equal(r.stats.fallback, 0);
  assert.equal(r.stats.coolDowns, 0);
  refuse = 2;
  assert.equal(await r.read(db, "n"), "sdk", "refused twice: the plain read");
  assert.equal(calls.n, 3, "one retry, not more");
  assert.equal(r.stats.coolDowns, 1);
  assert.equal(await r.read(db, "n"), "sdk", "cool-down");
  assert.equal(calls.n, 3);
  t += 6 * 60 * 1000;
  assert.equal(await r.read(db, "n"), 1);
  assert.equal(calls.n, 4);
  assertMarkerNeverOnABody(rest.log);
});

test("one mint for 11 parallel callers; a mint that never settles → all answered by the SDK within about the token timeout", async () => {
  const paths = Array.from({ length: 11 }, (_, i) => `p${i}`);
  const rest = fakeRest(Object.fromEntries(paths.map((p, i) => [p, i])));
  const calls = { n: 0 };
  const slowCred = { getAccessToken: async () => { calls.n += 1; await new Promise((res) => setTimeout(res, 10)); return { access_token: "tok", expires_in: 3600 }; } };
  const r = reader({ fetchImpl: rest.fetchImpl });
  assert.deepEqual(await Promise.all(paths.map((p) => r.read(dbOf(slowCred), p))), paths.map((_, i) => i));
  assert.equal(calls.n, 1, "eleven callers, one mint");

  const stuck = { n: 0 };
  const neverCred = { getAccessToken: () => { stuck.n += 1; return new Promise(() => {}); } };
  let sent = 0, t = 0;
  const r2 = reader({ fetchImpl: async (u, o) => { sent += 1; return rest.fetchImpl(u, o); }, tokenTimeoutMs: 60, now: () => t });
  const db2 = dbOf(neverCred, { read: (p) => `sdk:${p}` });
  const t0 = Date.now();
  assert.deepEqual(await Promise.all(paths.map((p) => r2.read(db2, p))), paths.map((p) => `sdk:${p}`));
  assert.ok(Date.now() - t0 < 180, "about one token timeout, not eleven");
  assert.equal(stuck.n, 1);
  assert.equal(sent, 0, "no request without a token");
  assert.equal(r2.stats.coolDowns, 1);
  assert.equal(await r2.read(db2, "p0"), "sdk:p0", "cool-down: not even a mint");
  assert.equal(stuck.n, 1);
  t += 6 * 60 * 1000;
  r2.read(db2, "p0").catch(() => {});
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(stuck.n, 2, "after the cool-down a NEW mint is started; the hung one is not joined");
});

test("a mint that rejects late — after everyone stopped waiting — is never an unhandled rejection", async () => {
  let unhandled = 0;
  const on = () => { unhandled += 1; };
  process.on("unhandledRejection", on);
  try {
    const lateCred = { getAccessToken: () => new Promise((_, reject) => setTimeout(() => reject(new Error("late")), 40)) };
    const r = reader({ fetchImpl: async () => { throw new Error("must not be called"); }, tokenTimeoutMs: 10 });
    assert.equal(await r.read(dbOf(lateCred, { read: () => "sdk" }), "n"), "sdk");
    await new Promise((res) => setTimeout(res, 80));
    assert.equal(unhandled, 0);
  } finally { process.off("unhandledRejection", on); }
});

test("whether the reader may still send is checked AFTER the token arrives: nothing is sent once a probe has answered with a body", async () => {
  // A's probe (token still valid) is in flight; the token then expires, so B waits for a mint; A's probe comes back
  // WITH A BODY; the mint arrives → B must send nothing.
  let t = 0, releaseProbe, releaseMint;
  const sent = [];
  const fetchImpl = async (url, o) => {
    sent.push(o.headers["User-Agent"]);
    if (url.endsWith("?print=silent")) { await new Promise((res) => { releaseProbe = res; }); return { status: 200, headers: { get: () => '"e"' }, body: { cancel: async () => {} }, text: async () => "{}" }; }
    return { status: 200, headers: { get: () => '"e"' }, text: async () => '{"v":1}' };
  };
  let mints = 0;
  const c = { getAccessToken: async () => { mints += 1; if (mints > 1) await new Promise((res) => { releaseMint = res; }); return { access_token: `tok${mints}`, expires_in: 600 }; } };
  const r = reader({ fetchImpl, now: () => t });
  const db = dbOf(c, { read: (p) => `sdk:${p}` });
  await r.read(db, "a");
  sent.length = 0;
  const pa = r.read(db, "a");                         // the probe, held open
  await new Promise((res) => setTimeout(res, 2));
  t += 9 * 60 * 1000;                                 // inside the token's last five minutes: a new one is needed
  const pb = r.read(db, "b");                         // nothing kept: would be a full read; waits for the mint
  await new Promise((res) => setTimeout(res, 2));
  assert.equal(mints, 2);
  releaseProbe();
  assert.equal(await pa, "sdk:a");
  releaseMint();
  assert.equal(await pb, "sdk:b");
  assert.deepEqual(sent, [PROBE_AGENT], "B sent nothing after the probe answered with a body");
});

test("…and once a cool-down has started while the token was awaited", async () => {
  // X's full read (token still valid) is in flight and will fail; the token then expires, so Y waits for a mint;
  // X fails → the cool-down starts; the mint arrives → Y must send nothing.
  let t = 0, releaseMint, releaseRead;
  const sent = [];
  const fetchImpl = async (url) => {
    sent.push(url);
    if (url.includes("/x.json")) { await new Promise((res) => { releaseRead = res; }); return { status: 500, headers: { get: () => null }, text: async () => "" }; }
    return { status: 200, headers: { get: () => '"e"' }, text: async () => "1" };
  };
  let mints = 0;
  const c = { getAccessToken: async () => { mints += 1; if (mints === 2) await new Promise((res) => { releaseMint = res; }); return { access_token: `tok${mints}`, expires_in: 600 }; } };
  const r = reader({ fetchImpl, now: () => t });
  const db = dbOf(c, { read: (p) => `sdk:${p}` });
  await r.read(db, "a");
  sent.length = 0;
  const px = r.read(db, "x");
  await new Promise((res) => setTimeout(res, 2));
  t += 9 * 60 * 1000;
  const py = r.read(db, "y");
  await new Promise((res) => setTimeout(res, 2));
  assert.equal(mints, 2);
  releaseRead();
  assert.equal(await px, "sdk:x");
  assert.equal(r.stats.coolDowns, 1);
  releaseMint();
  assert.equal(await py, "sdk:y");
  assert.equal(sent.length, 1, "Y sent nothing");
});

test("a qualifying probe that gets its 204 AFTER a cool-down started does not qualify the instance; its waiters read the plain way", async () => {
  const rest = fakeRest({ a: 1, b: 2, c: 3 });
  let t = 0, releaseProbe, failReads = false, hold = true;
  let inFlight = 0, peakUnproven = 0, proven = false;
  const fetchImpl = async (url, o) => {
    if (url.endsWith("?print=silent")) {
      inFlight += 1; if (!proven) peakUnproven = Math.max(peakUnproven, inFlight);
      if (hold) await new Promise((res) => { releaseProbe = res; }); else await new Promise((res) => setTimeout(res, 3));
      inFlight -= 1;
      const res_ = await rest.fetchImpl(url, o);
      if (!hold) proven = true;
      return res_;
    }
    if (failReads) return { status: 500, headers: { get: () => null }, text: async () => "" };
    return rest.fetchImpl(url, o);
  };
  const r = reader({ fetchImpl, now: () => t, probeTimeoutMs: 2000 });
  const db = dbOf(cred(), { read: (p) => `sdk:${p}` });
  await r.read(db, "a"); await r.read(db, "b");
  const pa = r.read(db, "a");                         // the qualifying probe, held open
  await new Promise((res) => setTimeout(res, 2));
  const pb = r.read(db, "b");                         // waits for it
  failReads = true;
  assert.equal(await r.read(db, "zzz"), "sdk:zzz");   // a full read fails meanwhile: the cool-down starts
  assert.equal(r.stats.coolDowns, 1);
  releaseProbe();
  assert.equal(await pa, 1, "its own 204 is still a good answer for its own call");
  assert.equal(await pb, "sdk:b", "the waiter re-checks the cool-down after the wait");
  assert.equal(await r.read(db, "b"), "sdk:b", "still cooling");
  // After the cool-down the instance must qualify again, alone — it was NOT left qualified by that 204.
  failReads = false; hold = false; t += 6 * 60 * 1000; peakUnproven = 0;
  assert.deepEqual(await Promise.all(["a", "b"].map((p) => r.read(db, p))), [1, 2]);
  assert.equal(peakUnproven, 1);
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
    const rooted = (url, appUrl) => ({ app: { options: { databaseURL: appUrl } }, ref: () => ({ toString: () => url }) });
    assert.equal(restBaseOf(rooted(`${BASE}/`)), BASE);
    assert.equal(restBaseOf(rooted(`${BASE}/`, "https://another-rtdb.firebaseio.com")), BASE, "the database's own URL, never the app's");
    assert.equal(restBaseOf(rooted("http://localhost:9000/?ns=x")), null);
    assert.equal(restBaseOf(rooted("https://host/with/path")), null);
    assert.equal(restBaseOf({ app: { options: { databaseURL: BASE } } }), null, "no ref(): cannot be derived, so the plain read");
    assert.equal(restBaseOf({ app: { options: { databaseURL: BASE } }, ref: () => ({}) }), null, "a fake's ref prints as no URL");
    assert.equal(restBaseOf({}), null);
    process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9";
    assert.equal(restBaseOf(rooted(`${BASE}/`)), null, "the emulator is read the old way");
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

test("every request goes to the database object's own instance, not the app's default", async () => {
  const OTHER = "https://second-instance-rtdb.europe-west1.firebasedatabase.app";
  const urls = [];
  const fetchImpl = async (url) => { urls.push(url); return url.endsWith("?print=silent") ? { status: 204, headers: { get: () => '"e"' }, text: async () => "" } : { status: 200, headers: { get: () => '"e"' }, text: async () => "1" }; };
  const r = reader({ fetchImpl });
  const db = dbOf(cred(), {}, OTHER);
  await r.read(db, "a/b"); await r.read(db, "a/b");
  assert.deepEqual(urls, [`${OTHER}/a/b.json`, `${OTHER}/a/b.json?print=silent`]);
});

test("the FIRST probe of an instance runs alone: 11 parallel reads against a server that answers probes with a body → one probe-named request", async () => {
  const paths = Array.from({ length: 11 }, (_, i) => `n/p${i}`);
  const sent = [];
  let cancelled = 0, texted = 0;
  const fetchImpl = async (url, { headers }) => {
    const probe = url.endsWith("?print=silent");
    sent.push({ probe, agent: headers["User-Agent"] });
    await new Promise((res) => setTimeout(res, 5)); // in flight long enough for the others to pile up
    if (probe) return { status: 200, headers: { get: () => '"e"' }, body: { cancel: async () => { cancelled += 1; } }, text: async () => { texted += 1; return "{}"; } };
    return { status: 200, headers: { get: () => '"e"' }, text: async () => '{"v":1}' };
  };
  const r = reader({ fetchImpl });
  const db = dbOf(cred(), { read: (p) => `sdk:${p}` });
  for (const p of paths) await r.read(db, p);       // a fresh instance keeps its first copies (full reads, no probe)
  assert.equal(sent.filter((x) => x.probe).length, 0);
  const out = await Promise.all(paths.map((p) => r.read(db, p)));
  assert.equal(sent.filter((x) => x.agent === PROBE_AGENT).length, 1, "exactly one request ever carried the probe's name");
  assert.deepEqual(out, paths.map((p) => `sdk:${p}`), "every caller got the plain read");
  assert.equal(cancelled, 1, "the unwanted body is cancelled…");
  assert.equal(texted, 0, "…never downloaded");
  assert.equal(r.stats.probeOff, true);
  await Promise.all(paths.map((p) => r.read(db, p)));
  assert.equal(sent.filter((x) => x.agent === PROBE_AGENT).length, 1, "and none after");
});

test("the qualifying probe runs alone; once it has answered 204 the waiters and every later probe run in parallel", async () => {
  const data = { a: 1, b: 2, c: 3, d: 4 };
  const rest = fakeRest(data);
  let inFlight = 0, peakBefore = 0, peakAfter = 0, proven = false;
  const fetchImpl = async (url, o) => {
    if (!url.endsWith("?print=silent")) return rest.fetchImpl(url, o);
    inFlight += 1; if (proven) peakAfter = Math.max(peakAfter, inFlight); else peakBefore = Math.max(peakBefore, inFlight);
    await new Promise((res) => setTimeout(res, 5));
    inFlight -= 1; proven = true;
    return rest.fetchImpl(url, o);
  };
  const r = reader({ fetchImpl });
  const db = dbOf();
  for (const p of ["a", "b", "c", "d"]) await r.read(db, p);
  assert.deepEqual(await Promise.all(["a", "b", "c", "d"].map((p) => r.read(db, p))), [1, 2, 3, 4]);
  assert.equal(peakBefore, 1, "not proven yet: one probe in flight");
  assert.equal(peakAfter, 3, "its 204 is everyone's: the three waiters go together");
  assert.equal(r.stats.fallback, 0);
  assertMarkerNeverOnABody(rest.log);
});

test("the first probe TIMES OUT with 11 parallel readers: one probe-named request, all 11 answered by the SDK within about one probe timeout", async () => {
  const paths = Array.from({ length: 11 }, (_, i) => `n/p${i}`);
  const rest = fakeRest(Object.fromEntries([["n", Object.fromEntries(paths.map((p, i) => [p.split("/")[1], i]))]]));
  let hang = false, t = 0;
  const sent = [];
  const fetchImpl = (url, o) => {
    sent.push(o.headers["User-Agent"]);
    return hang ? new Promise((_, reject) => { o.signal.addEventListener("abort", () => reject(new Error("timed out"))); }) : rest.fetchImpl(url, o);
  };
  const PROBE_MS = 60;
  const r = reader({ fetchImpl, probeTimeoutMs: PROBE_MS, timeoutMs: 5000, now: () => t });
  const db = dbOf(cred(), { read: (p) => `sdk:${p}` });
  for (const p of paths) await r.read(db, p);
  sent.length = 0; hang = true;
  const t0 = Date.now();
  const out = await Promise.all(paths.map((p) => r.read(db, p)));
  const took = Date.now() - t0;
  assert.deepEqual(out, paths.map((p) => `sdk:${p}`), "all 11 answered by the SDK");
  assert.deepEqual(sent, [PROBE_AGENT], "exactly one probe-named request, and no other request");
  assert.ok(took < PROBE_MS * 3, `within about one probe timeout, not eleven (${took} ms)`);
  assert.equal(r.stats.coolDowns, 1);

  // COOL-DOWN HONOURED: for five minutes no request at all, kept copy or not, even with the database answering again.
  hang = false;
  t += 4 * 60 * 1000 + 59 * 1000;
  assert.deepEqual(await Promise.all([...paths, "n/other"].map((p) => r.read(db, p))), [...paths, "n/other"].map((p) => `sdk:${p}`));
  assert.equal(sent.length, 1, "nothing sent during the cool-down");

  // …AND QUALIFICATION RETRIED AFTER IT: one probe, alone; it answers 204, and the rest follow in parallel.
  t += 2000;
  await r.read(db, "n/p0");                      // the timed-out caller's copy was forgotten: a full read keeps it again
  assert.deepEqual(sent.slice(1), [READ_AGENT]);
  sent.length = 0;
  let inFlight = 0, peakUnproven = 0, proven = false;
  const slow = async (url, o) => {
    const probe = url.endsWith("?print=silent");
    if (probe) { inFlight += 1; if (!proven) peakUnproven = Math.max(peakUnproven, inFlight); await new Promise((res) => setTimeout(res, 5)); inFlight -= 1; proven = true; }
    return fetchImpl(url, o);
  };
  const r2db = db;
  r._setFetchForTest(slow);
  const again = await Promise.all(paths.map((p) => r.read(r2db, p)));
  assert.deepEqual(again, paths.map((_, i) => i), "REST values again");
  assert.equal(peakUnproven, 1, "the new qualifying probe ran alone");
  assert.equal(sent.filter((a) => a === PROBE_AGENT).length, 11);
  assertMarkerNeverOnABody(rest.log);
});

test("a first probe that FAILS (not a timeout) is everyone's answer too: one probe, the waiters read the plain way at once", async () => {
  const rest = fakeRest({ a: 1, b: 2, c: 3 });
  let probes = 0, t = 0;
  const fetchImpl = async (url, o) => {
    if (!url.endsWith("?print=silent")) return rest.fetchImpl(url, o);
    probes += 1;
    await new Promise((res) => setTimeout(res, 5));
    return { status: 503, headers: { get: () => null }, text: async () => "" };
  };
  const r = reader({ fetchImpl, now: () => t });
  const db = dbOf(cred(), { read: (p) => `sdk:${p}` });
  for (const p of ["a", "b", "c"]) await r.read(db, p);
  assert.deepEqual(await Promise.all(["a", "b", "c"].map((p) => r.read(db, p))), ["sdk:a", "sdk:b", "sdk:c"]);
  assert.equal(probes, 1);
  assert.deepEqual(await r.read(db, "b"), "sdk:b", "cool-down");
  assert.equal(probes, 1);
});

test("a probe that fails AFTER qualification starts the cool-down as well", async () => {
  const rest = fakeRest({ a: 1, b: 2 });
  let bad = false, t = 0, probes = 0;
  const fetchImpl = async (url, o) => {
    if (url.endsWith("?print=silent")) { probes += 1; if (bad) throw new Error("ECONNRESET"); }
    return rest.fetchImpl(url, o);
  };
  const r = reader({ fetchImpl, now: () => t });
  const db = dbOf(cred(), { read: (p) => `sdk:${p}` });
  await r.read(db, "a"); await r.read(db, "b");
  assert.equal(await r.read(db, "a"), 1);          // qualified
  bad = true;
  assert.equal(await r.read(db, "a"), "sdk:a");
  const n = probes;
  bad = false;
  assert.equal(await r.read(db, "b"), "sdk:b", "cool-down: b is not probed although the database answers again");
  assert.equal(probes, n);
  t += 5 * 60 * 1000;
  assert.equal(await r.read(db, "b"), 2, "after it: probed again");
  assert.equal(probes, n + 1);
});

test("waiting for the qualifying probe is itself bounded, and a waiter never probes with a copy that was evicted meanwhile", async () => {
  // Bounded: the qualifying probe never settles (a fetch that ignores its signal); the waiter still answers.
  const rest = fakeRest({ a: 1, b: 2 });
  let stuck = false;
  const sent = [];
  const fetchImpl = (url, o) => { sent.push([url.endsWith("?print=silent") ? "probe" : "read", url]); return stuck && url.endsWith("?print=silent") ? new Promise(() => {}) : rest.fetchImpl(url, o); };
  const r = reader({ fetchImpl, probeTimeoutMs: 40 });
  const db = dbOf(cred(), { read: (p) => `sdk:${p}` });
  await r.read(db, "a"); await r.read(db, "b");
  stuck = true;
  void r.read(db, "a");                                   // the qualifying probe: never answers
  const t0 = Date.now();
  assert.equal(await r.read(db, "b"), "sdk:b");
  assert.ok(Date.now() - t0 < 200, "the waiter gave up after the probe timeout");
  assert.equal(sent.filter(([k]) => k === "probe").length, 1);

  // Evicted meanwhile: the waiter's copy is gone when the qualifying probe answers 204 → a full read, no probe for it.
  const rest2 = fakeRest({ a: "x".repeat(30), b: "y".repeat(30), c: "z".repeat(70) });
  const log2 = [];
  let release;
  const fetch2 = async (url, o) => {
    log2.push(`${url.endsWith("?print=silent") ? "probe" : "read"}:${url.split("/").pop().split(".")[0]}`);
    if (url.endsWith("a.json?print=silent")) await new Promise((res) => { release = res; });
    return rest2.fetchImpl(url, o);
  };
  const r2 = reader({ fetchImpl: fetch2, maxChars: 100 });
  await r2.read(db, "a"); await r2.read(db, "b");
  log2.length = 0;
  const pa = r2.read(db, "a");                            // qualifying, held open
  await new Promise((res) => setTimeout(res, 2));
  const pb = r2.read(db, "b");                            // waits with its copy of b
  const pc = r2.read(db, "c");                            // nothing kept: a full read now, which evicts b (and a)
  assert.equal(await pc, "z".repeat(70));
  assert.equal(r2._held.has("b"), false);
  release();
  assert.equal(await pb, "y".repeat(30));
  assert.equal(await pa, "x".repeat(30));
  assert.ok(!log2.includes("probe:b"), "b was not probed with the copy it no longer holds");
  assert.ok(log2.includes("read:b"));
});

test("concurrent callers on one reader: same path and different paths, each gets its own correct value", async () => {
  const data = { x: { v: 1 }, y: { v: 2 } };
  const rest = fakeRest(data);
  const fetchImpl = async (u, o) => { await new Promise((res) => setTimeout(res, 1 + (u.length % 3))); return rest.fetchImpl(u, o); };
  const r = reader({ fetchImpl });
  const db = dbOf();
  const cold = await Promise.all([r.read(db, "x"), r.read(db, "x"), r.read(db, "y"), r.read(db, "x"), r.read(db, "y")]);
  assert.deepEqual(cold, [{ v: 1 }, { v: 1 }, { v: 2 }, { v: 1 }, { v: 2 }]);
  assert.notEqual(cold[0], cold[1], "never the same object twice");
  const warm = await Promise.all(Array.from({ length: 12 }, (_, i) => r.read(db, i % 2 ? "x" : "y")));
  assert.deepEqual(warm, Array.from({ length: 12 }, (_, i) => ({ v: i % 2 ? 1 : 2 })));
  data.x.v = 9;
  const after = await Promise.all(Array.from({ length: 6 }, () => r.read(db, "x")));
  assert.deepEqual(after, Array.from({ length: 6 }, () => ({ v: 9 })), "a change is seen by every concurrent caller");
  assertMarkerNeverOnABody(rest.log);
  assert.equal(r.stats.fallback, 0);
});

test("a request that does not answer in time is abandoned for the plain read, and nothing is kept from it", async () => {
  const rest = fakeRest({ n: { v: 1 } });
  let hang = false;
  const fetchImpl = (url, o) => (hang
    ? new Promise((_, reject) => { o.signal.addEventListener("abort", () => reject(o.signal.reason || new Error("timed out"))); })
    : rest.fetchImpl(url, o));
  let t = 0;
  const r = reader({ fetchImpl, timeoutMs: 20, probeTimeoutMs: 20, now: () => t });
  const db = dbOf(cred(), { read: () => "sdk" });
  assert.deepEqual(await r.read(db, "n"), { v: 1 });
  hang = true;
  assert.equal(await r.read(db, "n"), "sdk", "the probe timed out");
  assert.equal(r._held.size, 0);
  t += 6 * 60 * 1000;
  assert.equal(await r.read(db, "n"), "sdk", "the full read timed out");
  hang = false;
  t += 6 * 60 * 1000;
  assert.deepEqual(await r.read(db, "n"), { v: 1 });
  assert.equal(r.stats.fallback, 2);
});

test("a body that is not used is cancelled: a probe with a status other than 204, a read with a status other than 200", async () => {
  let cancelled = 0;
  const bad = (status) => ({ status, headers: { get: () => null }, body: { cancel: async () => { cancelled += 1; } }, text: async () => { throw new Error("must not be read"); } });
  const rest = fakeRest({ n: 1 });
  let mode = "ok";
  let t = 0;
  const r = reader({ now: () => t, fetchImpl: async (u, o) => (mode === "probe503" && u.endsWith("?print=silent") ? bad(503) : mode === "read500" ? bad(500) : rest.fetchImpl(u, o)) });
  const db = dbOf(cred(), { read: () => "sdk" });
  await r.read(db, "n");
  mode = "probe503"; assert.equal(await r.read(db, "n"), "sdk");
  t += 6 * 60 * 1000; // past the cool-down
  mode = "read500"; assert.equal(await r.read(db, "n"), "sdk");
  assert.equal(cancelled, 2);
});

test("the function's log says once that the reader is active, and once why a read was plain", async () => {
  const lines = [];
  const rest = fakeRest({ n: 1 });
  const r = reader({ fetchImpl: rest.fetchImpl, log: (l) => lines.push(l) });
  const db = dbOf();
  for (let i = 0; i < 4; i++) await r.read(db, "n");
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^etag-read \([A-Za-z0-9_.-]+\): active/);
  const quiet = [];
  const r2 = createEtagReader({ fetchImpl: async () => { throw new Error("must not be called"); }, log: (l) => quiet.push(l) });
  const fake = makeFakeDb({ x: 1 });
  for (let i = 0; i < 3; i++) await r2.read(fake, "x");
  assert.equal(quiet.length, 1, "once per instance, not once per read");
  assert.match(quiet[0], /a plain read — no REST base/);
  const noToken = [];
  const r3 = reader({ fetchImpl: rest.fetchImpl, log: (l) => noToken.push(l) });
  assert.equal(await r3.read(dbOf({ getAccessToken: async () => null }, { read: () => "sdk" }), "n"), "sdk");
  assert.ok(noToken.some((l) => /a plain read — no access token/.test(l)));
  assert.ok(noToken.some((l) => /plain reads for 300 s — no access token/.test(l)), "and that it stands down for the cool-down");
  assert.ok(!lines.concat(quiet, noToken).some((l) => /https?:\/\/|Bearer|tok\d/.test(l)), "no URL and no token in a log line");
  await assert.doesNotReject(reader({ fetchImpl: rest.fetchImpl, log: () => { throw new Error("log down"); } }).read(dbOf(), "n"), "a log line never fails a read");
});

test("fromRest over the shapes the database can hold", () => {
  const holes = (len, present) => { const a = []; a.length = len; for (const [i, v] of Object.entries(present)) a[i] = v; return a; };
  const table = [
    ["a dense list", '["a","b","c"]', ["a", "b", "c"]],
    ["a sparse list, more than half present (the database sends an array)", '[null,"b","c",null,"e"]', holes(5, { 1: "b", 2: "c", 4: "e" })],
    ["a sparse list, half or fewer present (the database sends an object)", '{"0":"a","5":"f"}', { 0: "a", 5: "f" }],
    ["an object with numeric keys", '{"10":"x","20":"y"}', { 10: "x", 20: "y" }],
    ["a list starting at 1", '[null,"one","two"]', holes(3, { 1: "one", 2: "two" })],
    ["nested lists and objects", '{"a":[{"b":[null,1]},null,{"c":{"d":[0,null,2]}}]}', { a: holes(3, { 0: { b: holes(2, { 1: 1 }) }, 2: { c: { d: holes(3, { 0: 0, 2: 2 }) } } }) }],
    ["a missing node", "null", null],
    ["an empty string", '""', ""],
    ["zero", "0", 0],
    ["false", "false", false],
    ["falsy values inside a list are values, not holes", '[0,false,"",null,1]', holes(5, { 0: 0, 1: false, 2: "", 4: 1 })],
    ["falsy leaves in an object", '{"z":0,"f":false,"e":""}', { z: 0, f: false, e: "" }],
  ];
  for (const [name, text, want] of table) {
    const got = fromRest(text);
    assert.deepStrictEqual(got, want, name);
    assert.equal(JSON.stringify(got), JSON.stringify(want), name);
  }
  const sparse = fromRest('[null,"b"]');
  assert.equal(0 in sparse, false);
  assert.deepEqual(Object.keys(sparse), ["1"]);
});
