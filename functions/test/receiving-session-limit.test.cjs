// A forgotten receiving session can never pause the engine open-ended (Junid, 19 Dec 2026).
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const rs = require("../lib/receiving-session.cjs");
const skipWatch = require("../lib/skip-watch.cjs");

const H = 3600e3;
const SA = (iso) => Date.parse(iso) - 2 * H; // SA wall clock "2026-12-19T09:00" → UTC ms
const iso = (ms) => new Date(ms).toISOString();
const read = async (db, p) => (await db.ref(p).once("value")).val();
const mv = (ts, extra = {}) => ({ type: "received", to: "central", productId: "p1", size: "7", qty: 1, ts: iso(ts), ...extra });

test("deadline: 2 hours after the last activity, but never past 19:00 SA", () => {
  const t9 = SA("2026-12-19T09:00:00Z");
  assert.equal(rs.sessionDeadlineMs(t9), t9 + 2 * H);
  const t18 = SA("2026-12-19T18:00:00Z");
  assert.equal(rs.sessionDeadlineMs(t18), SA("2026-12-19T19:00:00Z"), "closing time wins over +2h");
  const t2130 = SA("2026-12-19T21:30:00Z"); // activity after closing: already due
  assert.equal(rs.sessionDeadlineMs(t2130), t2130);
});

test("judge: live inside the window, expired after idle or after 19:00", () => {
  const open = { active: true, openedAt: "2026-12-19T07:00:00.000Z" };
  const last = SA("2026-12-19T10:00:00Z");
  assert.equal(rs.judgeSession(open, last, last + 1.9 * H).expired, false);
  const idle = rs.judgeSession(open, last, last + 2 * H);
  assert.equal(idle.expired, true); assert.match(idle.reason, /2 hours/);
  const late = SA("2026-12-19T18:30:00Z");
  const day = rs.judgeSession(open, late, SA("2026-12-19T19:00:00Z"));
  assert.equal(day.expired, true); assert.match(day.reason, /19:00/);
  assert.equal(rs.judgeSession({ active: false }, last, last).open, false);
  assert.equal(rs.judgeSession({ active: true, openedAt: "garbage" }, null, last).expired, true, "unreadable open time never pauses forever");
});

test("FORGOTTEN SESSION (the 17 Dec case): closes itself, same fields as the button + audit stamp, scan runs on", async () => {
  const now = SA("2026-12-19T07:00:00Z");
  const db = makeFakeDb({ receiving_session: { active: true, openedAt: "2026-12-17T13:17:18.822Z" }, stock_movements: { a: mv(now - 40 * H) } });
  const r = await rs.resolveReceivingSession(db, now);
  assert.deepEqual({ paused: r.paused, closed: r.closed }, { paused: false, closed: true });
  const s = await read(db, "receiving_session");
  assert.equal(s.active, false);
  assert.equal(s.openedAt, "2026-12-17T13:17:18.822Z");
  assert.equal(s.closedAt, iso(now));
  assert.equal(s.closedBy, "refillHealthScan");
  assert.match(s.closedReason, /auto-closed/);
  // the next call (the next scan) sees a closed session and does not pause
  assert.deepEqual(await rs.resolveReceivingSession(db, now + H), { paused: false, closed: false });
});

test("a LIVE session (receiving 30 min ago) still pauses the engine, and reports when it closes itself", async () => {
  const now = SA("2026-12-19T10:00:00Z");
  const db = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 5 * H) }, stock_movements: { a: mv(now - 0.5 * H), b: mv(now - 6 * H) } });
  const r = await rs.resolveReceivingSession(db, now);
  assert.equal(r.paused, true); assert.equal(r.closed, false);
  assert.equal(r.deadlineMs, now - 0.5 * H + 2 * H);
  assert.equal((await read(db, "receiving_session")).active, true, "a live session is untouched");
});

test("intake-role moves count as receiving activity too", async () => {
  const now = SA("2026-12-19T10:00:00Z");
  const db = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 8 * H) }, stock_movements: { a: { type: "transfer_out", actorRole: "intake", ts: iso(now - 0.2 * H) } } });
  assert.equal((await rs.resolveReceivingSession(db, now)).paused, true);
});

test("a session opened 2h+ ago with no movement at all closes; one opened 10 minutes ago does not", async () => {
  const now = SA("2026-12-19T10:00:00Z");
  const a = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 2.5 * H) } });
  assert.equal((await rs.resolveReceivingSession(a, now)).closed, true);
  const b = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 0.2 * H) } });
  assert.equal((await rs.resolveReceivingSession(b, now)).paused, true);
});

test("a session still open at the 19:00 scan closes, so the next day's 07:00 scan runs", async () => {
  const now = SA("2026-12-19T19:00:30Z");
  const db = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 4 * H) }, stock_movements: { a: mv(now - 0.3 * H) } });
  const r = await rs.resolveReceivingSession(db, now);
  assert.equal(r.closed, true);
  assert.match((await read(db, "receiving_session")).closedReason, /19:00/);
});

test("no session / closed session: nothing to do, nothing written", async () => {
  const db = makeFakeDb({});
  assert.deepEqual(await rs.resolveReceivingSession(db, Date.now()), { paused: false, closed: false });
  assert.equal(await read(db, "receiving_session"), null);
});

test("race: a session re-opened during the check is not closed on stale information", async () => {
  const now = SA("2026-12-19T07:00:00Z");
  const old = { active: true, openedAt: "2026-12-17T13:17:18.822Z" };
  const db = makeFakeDb({ receiving_session: old }, { beforeRead: async (p, st) => { if (p === "receiving_session" && st.armed) { st.armed = false; st.root.receiving_session = { active: true, openedAt: iso(now - 60e3) }; } } });
  // arm after the first read
  let reads = 0; const realRef = db.ref.bind(db);
  db.ref = (p) => { const r = realRef(p); if (p === "receiving_session") { const o = r.once.bind(r); r.once = async (...a) => { const v = await o(...a); if (++reads === 1) { /* re-open now */ await realRef("receiving_session").set({ active: true, openedAt: iso(now - 60e3) }); } return v; }; } return r; };
  const out = await rs.resolveReceivingSession(db, now);
  assert.equal(out.closed, false);
  assert.equal((await read(db, "receiving_session")).openedAt, iso(now - 60e3));
});

test("skip watch: two skipped runs in a row raise ONE alert per streak; a first skip does not", async () => {
  const db = makeFakeDb({ refill_engine: { runs: { "2026-12-19T05-00": { skipped: "paused — x" } } } });
  const spy = []; const orig = console.error; console.error = (m) => spy.push(m);
  try {
    assert.equal(await skipWatch.noteSkip(db, "2026-12-19T05-00", "r"), false, "first skip: no prior run");
    await db.ref("refill_engine/runs/2026-12-19T06-00").set({ skipped: "paused — x" });
    assert.equal(await skipWatch.noteSkip(db, "2026-12-19T06-00", "receiving session open"), true);
    await db.ref("refill_engine/runs/2026-12-19T07-00").set({ skipped: "paused — x" });
    assert.equal(await skipWatch.noteSkip(db, "2026-12-19T07-00", "receiving session open"), false, "third in a row: same streak, no second alert");
  } finally { console.error = orig; }
  for (const h of ["08", "09", "10"]) { await db.ref(`refill_engine/runs/2026-12-19T${h}-00`).set({ skipped: "x" }); assert.equal(await skipWatch.noteSkip(db, `2026-12-19T${h}-00`, "r"), false, `skip ${h} in the same streak`); }
  const a = await read(db, "refill_engine/skipAlert");
  assert.equal(a.runId, "2026-12-19T06-00"); assert.equal(a.lastRunId, "2026-12-19T10-00");
  assert.ok(spy.some((m) => /REFILL_SCAN_SKIPPED_TWICE/.test(m)));
});

test("skip watch: a real run in between breaks the streak", async () => {
  const db = makeFakeDb({ refill_engine: { runs: { "2026-12-19T05-00": { skipped: "x" }, "2026-12-19T06-00": { counts: {}, finishedAt: "t" } } } });
  await db.ref("refill_engine/runs/2026-12-19T07-00").set({ skipped: "x" });
  assert.equal(await skipWatch.noteSkip(db, "2026-12-19T07-00", "x"), false);
});

test("a failed activity read keeps a session in use paused (never closes it on a guess)", async () => {
  const now = SA("2026-12-19T10:00:00Z");
  const db = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 5 * H) } });
  const real = db.ref.bind(db);
  db.ref = (p) => p === "stock_movements" ? { orderByChild: () => ({ startAt: () => ({ once: async () => { throw new Error("boom"); } }) }) } : real(p);
  const warn = console.warn; console.warn = () => {};
  try {
    const r = await rs.resolveReceivingSession(db, now);
    assert.equal(r.paused, true); assert.equal(r.closed, false);
    // ...but not forever: past 12 h it closes
    const old = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 13 * H) } });
    const o = old.ref.bind(old); old.ref = (p) => p === "stock_movements" ? { orderByChild: () => ({ startAt: () => ({ once: async () => { throw new Error("boom"); } }) }) } : o(p);
    assert.equal((await rs.resolveReceivingSession(old, now)).closed, true);
  } finally { console.warn = warn; }
});

test("only receiving INTO central counts (a delivery received at a hub does not keep Central's session open)", async () => {
  const now = SA("2026-12-19T10:00:00Z");
  const db = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 5 * H) }, stock_movements: { a: mv(now - 0.2 * H, { to: "hub2" }) } });
  assert.equal((await rs.resolveReceivingSession(db, now)).closed, true);
});

test("the 19:00 scan starting a few seconds early still closes the session", async () => {
  const now = SA("2026-12-19T18:59:30Z");
  const db = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 4 * H) }, stock_movements: { a: mv(now - 0.3 * H) } });
  assert.equal((await rs.resolveReceivingSession(db, now)).closed, true);
});

test("a re-open between the check and the card stamp keeps its own clock (no stale stamp)", async () => {
  const now = SA("2026-12-19T10:00:00Z");
  const db = makeFakeDb({ receiving_session: { active: true, openedAt: iso(now - 1 * H) } });
  const real = db.ref.bind(db); let n = 0;
  db.ref = (p) => { const r = real(p); if (p === "receiving_session") { const t = r.transaction.bind(r); r.transaction = async (fn) => { if (!n++) await real("receiving_session").set({ active: true, openedAt: iso(now) }); return t(fn); }; } return r; };
  await rs.resolveReceivingSession(db, now);
  const s = await read(db, "receiving_session");
  assert.equal(s.openedAt, iso(now)); assert.equal(s.autoCloseAt, undefined, "the old clock was not written onto the new session");
});
