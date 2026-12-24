// What the Black Friday card's list READS when it is rebuilt (cost, Junid 3 Dec 2026). The rows must be exactly
// what they were; what changes is that a rebuild no longer re-reads what cannot have changed:
//   · an under-13 row is read once per 05:00 build (meta.builtAt), not once per rebuild;
//   · an album's groups are read once per send (posted/{pid}.at), not once per rebuild.
const test = require("node:test");
const assert = require("node:assert/strict");
const { _internals: bf } = require("../blackFriday/blackFriday.js");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");

/** The fake database, with every once("value") path recorded. */
function counted(seed) {
  const db = makeFakeDb(seed);
  const reads = [];
  const wrap = (ref, path) => new Proxy(ref, {
    get(t, k) {
      if (k === "once") return async (...a) => { reads.push(path); return t.once(...a); };
      const v = t[k];
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  return { db: new Proxy(db, { get: (t, k) => (k === "ref" ? (p) => wrap(t.ref(p), String(p || "")) : typeof t[k] === "function" ? t[k].bind(t) : t[k]) }), reads, raw: db };
}
const row = (name, qty) => ({ name, price: 300, qty, sizes: "M-XL", photo: `https://x/${name}.jpg`, kind: "clothing" });
const approved = (name) => ({ state: "approved", sig: "current", at: 5, section: "under", name, price: 300, kind: "clothing" });
const seed = () => ({ bf_campaign_2026: {
  meta: { builtAt: 1000, main: 2 },
  items: { main: { m1: row("Main 1", 20), m2: row("Main 2", 30) }, under: { u1: row("Under 1", 4), u2: row("Under 2", 6) } },
  picks: { u1: approved("Under 1"), u2: approved("Under 2"), gone: approved("Gone") },
} });
const underReads = (reads) => reads.filter((p) => p.startsWith("bf_campaign_2026/items/under/"));
const fresh = () => {}; // the kept copies are per database object: a new fake starts with none

test("under-13 rows: read once per build, the same rows on every rebuild, read again after the next build", async () => {
  fresh();
  const { db, reads, raw } = counted(seed());
  const v1 = await bf.list(db, "main", 1);
  const first = underReads(reads).length;
  assert.ok(first >= 3, "u1, u2 and the approval with no row are each looked up");
  assert.deepEqual(v1.approved.map((r) => r.pid).sort(), ["gone", "u1", "u2"]);
  reads.length = 0;
  const v2 = await bf.list(db, "main", 1);
  assert.equal(underReads(reads).length, 0, "a rebuild under the same build reads no under row again");
  assert.deepEqual(v2, v1, "…and the list is exactly the list");
  // A caller changing a row it was given never changes the next list.
  v2.approved.forEach((r) => { r.name = "MUTATED"; });
  assert.deepEqual(await bf.list(db, "main", 1), v1);

  // The 05:00 build: items/under and meta.builtAt in ONE update (bin/bf-build.mjs).
  await raw.ref("bf_campaign_2026").update({ "items/under": { u1: row("Under 1 renamed", 9), gone: row("Back", 2) }, meta: { builtAt: 2000, main: 2 } });
  reads.length = 0;
  const v3 = await bf.list(db, "main", 1);
  assert.equal(underReads(reads).length, first, "a new build: every row is read again");
  const byPid = Object.fromEntries(v3.approved.map((r) => [r.pid, r]));
  assert.equal(byPid.u1.name, "Under 1 renamed");
  assert.equal(byPid.gone.name, "Back");
  assert.equal(byPid.u2.qty, 0, "a row the build removed is made from the pick again, not remembered");
});

test("under-13 rows: a campaign with no builtAt is read every time, as before", async () => {
  fresh();
  const s = seed(); delete s.bf_campaign_2026.meta.builtAt;
  const { db, reads } = counted(s);
  await bf.list(db, "main", 1);
  const n = underReads(reads).length;
  reads.length = 0;
  await bf.list(db, "main", 1);
  assert.equal(underReads(reads).length, n);
});

test("album groups: read once per send; a resumed album (a newer posted.at) is read again; a failed read is never kept", async () => {
  fresh();
  const { db, reads, raw } = counted({});
  const G = "bf_campaign_2026/brain/albums/A1/groups";
  await raw.ref(G).set([{ name: "Club 1", ok: true }, { name: "Club 2", ok: false }]);
  const posted = { p1: { album: "A1", at: 100 }, p2: { album: "A1", at: 90 } };
  const view = () => ({ posted: [{ pid: "p1" }, { pid: "p2" }] });
  const a = view(); await bf.withPostedGroups(db, a, posted);
  assert.deepEqual(a.posted[0].postedGroups, ["Club 1"]);
  assert.equal(reads.filter((p) => p === G).length, 1);
  const b = view(); await bf.withPostedGroups(db, b, posted);
  assert.equal(reads.filter((p) => p === G).length, 1, "the same send: not read again");
  assert.deepEqual(b, a);
  b.posted[0].postedGroups.push("MUTATED");
  const b2 = view(); await bf.withPostedGroups(db, b2, posted);
  assert.deepEqual(b2, a, "a caller's change never reaches the kept groups");

  // The album resumes and reaches the second group: the brain writes the record and posted.at together.
  await raw.ref(G).set([{ name: "Club 1", ok: true }, { name: "Club 2", ok: true }]);
  const c = view(); await bf.withPostedGroups(db, c, { ...posted, p1: { album: "A1", at: 200 } });
  assert.equal(reads.filter((p) => p === G).length, 2);
  assert.deepEqual(c.posted[1].postedGroups, ["Club 1", "Club 2"]);

  // No usable stamp (an old record with no at): read every time.
  fresh(); reads.length = 0;
  for (let i = 0; i < 2; i++) await bf.withPostedGroups(db, view(), { p1: { album: "A1" }, p2: { album: "A1" } });
  assert.equal(reads.filter((p) => p === G).length, 2);

  // A read that fails gives no groups this time and is asked again next time.
  fresh(); reads.length = 0;
  let fail = true;
  const flaky = new Proxy(db, { get: (t, k) => (k === "ref" ? (p) => (fail && p === G ? { once: async () => { throw new Error("down"); } } : t.ref(p)) : t[k]) });
  const d = view(); await bf.withPostedGroups(flaky, d, posted);
  assert.deepEqual(d.posted[0].postedGroups, []);
  fail = false;
  const e = view(); await bf.withPostedGroups(flaky, e, posted);
  assert.deepEqual(e.posted[0].postedGroups, ["Club 1", "Club 2"]);
});

test("items/{section} and idx: read once per 05:00 build, the same list on every rebuild, read again after the next build", async () => {
  fresh();
  const s = seed(); s.bf_campaign_2026.idx = { m1: "m", m2: "m", u1: "u", u2: "u" };
  const { db, reads, raw } = counted(s);
  const whole = (r) => r.filter((p) => p === "bf_campaign_2026/items/main" || p === "bf_campaign_2026/idx" || p === "bf_campaign_2026/items/under");
  const v1 = await bf.list(db, "main", 1);
  assert.deepEqual(whole(reads).sort(), ["bf_campaign_2026/idx", "bf_campaign_2026/items/main"]);
  assert.equal(reads.filter((p) => p === "bf_campaign_2026/meta").length, 1, "meta is read once a rebuild, first");
  reads.length = 0;
  const v2 = await bf.list(db, "main", 1);
  assert.deepEqual(whole(reads), [], "same build: neither is read again");
  assert.deepEqual(v2, v1);
  v2.review.forEach((r) => { r.name = "MUTATED"; });
  assert.deepEqual(await bf.list(db, "main", 1), v1, "a caller's change never reaches the kept copy");
  // Everything else is still read on every rebuild: an approval made now shows on the very next list.
  await raw.ref("bf_campaign_2026/picks/m1").set({ state: "approved", sig: "current", at: 9, section: "main", name: "Main 1", price: 300, kind: "clothing" });
  const v3 = await bf.list(db, "main", 1);
  assert.ok(v3.approved.some((r) => r.pid === "m1"));
  // The under view keeps its own copy under the same build.
  reads.length = 0;
  const u1 = await bf.list(db, "under", 1);
  assert.deepEqual(whole(reads), ["bf_campaign_2026/items/under"]);
  reads.length = 0;
  assert.deepEqual(await bf.list(db, "under", 1), u1);
  assert.deepEqual(whole(reads), []);
  // The next build (one atomic update, as bin/bf-build.mjs writes it).
  await raw.ref("bf_campaign_2026").update({ "items/main": { m2: row("Main 2", 30), m3: row("Main 3", 40) }, idx: { m2: "m", m3: "m" }, meta: { builtAt: 2000, main: 2 } });
  reads.length = 0;
  const v4 = await bf.list(db, "main", 1);
  assert.deepEqual(whole(reads).sort(), ["bf_campaign_2026/idx", "bf_campaign_2026/items/main"]);
  assert.ok(v4.review.some((r) => r.pid === "m3"));
  assert.ok(![...v4.review, ...v4.approved].some((r) => r.pid === "m1" && r.qty === 20), "a row the build removed is not remembered");
});

test("a node kept per build comes back as the SDK gave it on later calls too: a list with missing indices keeps its holes", async () => {
  const db = makeFakeDb({ bf_campaign_2026: { idx: { list: { 1: "b", 2: "c" } } } });
  // The fake, like the SDK, would hand a mostly-present numeric-key node back as a list with a hole at 0.
  const sdk = []; sdk[1] = "b"; sdk[2] = "c";
  const hooked = new Proxy(db, { get: (t, k) => (k === "ref" ? (p) => (p === "bf_campaign_2026/idx" ? { once: async () => ({ val: () => ({ list: sdk.slice() }) }) } : t.ref(p)) : t[k]) });
  const read = bf.builtReader(hooked, { builtAt: 7 });
  const first = await read("idx");
  const later = await read("idx");
  assert.deepStrictEqual(later, first);
  assert.equal(0 in later.list, false, "a hole, not a null");
  assert.deepEqual(Object.keys(later.list), ["1", "2"]);
});

test("an album's groups follow the newest send to it from ANY section: an under-13 Posted row never keeps the older names", async () => {
  const db = makeFakeDb({});
  const G = "bf_campaign_2026/brain/albums/A1/groups";
  await db.ref(G).set([{ name: "Club 1", ok: true }]);
  // The under view shows u1 only; m1 (main section) was posted in the same album.
  const underView = () => ({ posted: [{ pid: "u1" }] });
  const a = underView();
  await bf.withPostedGroups(db, a, { u1: { album: "A1", at: 100 }, m1: { album: "A1", at: 100 } });
  assert.deepEqual(a.posted[0].postedGroups, ["Club 1"]);
  // The album resumes for the main product and reaches a second group: the brain writes the album record and
  // m1's posted.at together. u1's own record does not change.
  await db.ref(G).set([{ name: "Club 1", ok: true }, { name: "Club 2", ok: true }]);
  const b = underView();
  await bf.withPostedGroups(db, b, { u1: { album: "A1", at: 100 }, m1: { album: "A1", at: 200 } });
  assert.deepEqual(b.posted[0].postedGroups, ["Club 1", "Club 2"], "read again, as the old code did on every rebuild");
});
