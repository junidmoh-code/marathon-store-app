// The generate queue: one tap = one run, in the cloud; a finished photo lands on the review list.
const test = require("node:test");
const assert = require("node:assert/strict");
const q = require("../blackFriday/genQueue.js")._internals;
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");

const fakeDb = (init = {}) => {
  const db = makeFakeDb(init);
  return { ref: (p) => db.ref(p), get: async (p) => (await db.ref(p).once("value")).val() };
};
const P = "p1700000000000";
const P2 = "p1700000000001";
const Q = "bf_campaign_2026/genQueue";
const photo = (db, pid) => db.get(`bf_campaign_2026/photos/${pid}`);

test("add: one job per product, marked on the row; a second tap adds nothing", async () => {
  const db = fakeDb();
  assert.deepEqual((await q.add(db, [{ pid: P, section: "main" }], "u", 1000)).queued, [P]);
  const job = await db.get(`${Q}/${P}`);
  assert.equal(job.state, "queued"); assert.equal(job.style, "marathon"); assert.equal(job.na, false);
  assert.deepEqual((await photo(db, P)).queued, { at: 1000 });
  assert.deepEqual((await q.add(db, [{ pid: P }], "u", 2000)).already, [P]);
});

test("add refuses while generation is paused", async () => {
  const db = fakeDb({ new_arrivals: { pause: { generation: { paused: true } } } });
  await assert.rejects(q.add(db, [{ pid: P }], "u", 1), /Paused/);
  assert.equal(await db.get(`${Q}/${P}`), null);
});

test("run: claimed once even when delivered twice; the result is on the review list and the queue is empty", async () => {
  const db = fakeDb();
  await q.add(db, [{ pid: P, section: "main" }], "u", 1000);
  let calls = 0;
  const deps = { now: () => 5000, runBf: async () => { calls++; return { genId: "g5000" }; } };
  await Promise.all([q.runJob(db, P, deps), q.runJob(db, P, deps)]);
  assert.equal(calls, 1);
  assert.equal((await db.get(`bf_campaign_2026/genDone/${P}`)).startId, "g5000");
  assert.equal(await db.get(`${Q}/${P}`), null);
  assert.equal((await photo(db, P))?.queued, undefined);
});

test("run: a New Arrival goes to its studio; a failure is written on the row and never retried", async () => {
  const db = fakeDb();
  await q.add(db, [{ pid: P, na: true }], "u", 1000);
  let calls = 0;
  await q.runJob(db, P, { now: () => 5000, runNa: async () => { calls++; throw new Error("No photo — the photo service is busy."); } });
  assert.equal(calls, 1);
  const p = await photo(db, P);
  assert.equal(p.failed.reason, "the photo service is busy."); assert.equal(p.failed.queue, true); assert.equal(p.queued, undefined);
  assert.equal(await db.get(`${Q}/${P}`), null);
});

test("one job per run; the next one waiting is woken, not run here", async () => {
  const db = fakeDb();
  await q.add(db, [{ pid: P }, { pid: P2 }], "u", 1000);
  const done = [];
  await q.runOne(db, P, { now: () => 5000, runBf: async (_j, pid) => { done.push(pid); return { genId: "g1" }; } });
  assert.deepEqual(done, [P]);
  assert.equal((await db.get(`${Q}/${P2}`)).poke, 5000);
});

test("a finished job is never brought back: take and poke on a missing job write nothing", async () => {
  const db = fakeDb();
  assert.equal(await q.take(db, P, 1), null);
  await q.poke(db, P, 1);
  assert.equal(await db.get(`${Q}/${P}`), null);
});

test("sweep: wakes a job left waiting; closes one that died, without running it again", async () => {
  const db = fakeDb({ bf_campaign_2026: { genQueue: { [P]: { state: "queued", at: 0 }, [P2]: { state: "running", at: 0, startedAt: 0 } } } });
  assert.deepEqual(await q.sweep(db, 3600000), { poked: 1, dead: 1 });
  assert.equal(await db.get(`${Q}/${P}/poke`), 3600000);
  assert.equal(await db.get(`${Q}/${P2}`), null);
  assert.match((await photo(db, P2)).failed.reason, /stopped/);
});

test("status: newest first; an entry he has decided since is removed", async () => {
  const db = fakeDb({ bf_campaign_2026: { genDone: { [P]: { at: 100, startId: "g1" }, [P2]: { at: 200, startId: "g2" } } } });
  const rowNow = async (_db, pid) => ({ pick: pid === P ? { at: 150 } : null, row: { pid } });
  assert.deepEqual(await q.status(db, 1000, { rowNow }), { queued: [], review: [{ pid: P2, at: 200, startId: "g2", row: { pid: P2 } }] });
  assert.equal(await db.get(`bf_campaign_2026/genDone/${P}`), null);
});

test("the mode he picked reaches the generator unchanged, and the cost comes back with the photo", async () => {
  const db = fakeDb();
  const pipeline = { v: 1, mode: "trial", stages: [{ stage: "ironing", enabled: true }, { stage: "gemini", enabled: true, style: "marathon" }, { stage: "ghost", enabled: false }] };
  await q.add(db, [{ pid: P, section: "main", pipeline }, { pid: P2, na: true, pipeline }], "u", 1000);
  const got = [];
  const run = async (job) => { got.push(job.pipeline); return { genId: "g1", costZar: 4.5, costEstimated: true }; };
  await q.runJob(db, P, { now: () => 5000, runBf: run });
  await q.runJob(db, P2, { now: () => 5001, runNa: run });
  assert.deepEqual(got, [pipeline, pipeline]);
  const st = await q.status(db, 6000, { rowNow: async (_d, pid) => ({ pick: null, row: { pid } }) });
  assert.deepEqual(st.review.map((e) => [e.costZar, e.costEstimated]), [[4.5, true], [4.5, true]]);
});
