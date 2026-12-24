// JUNID'S WAREHOUSE, 16–17 DEC 2026 (S89): the newest order on the phone was
// 100-something with the shop past 300, and refreshing changed nothing.
// A phone that slept with a long backlog, on a line that drops rows, with this
// device's own writes still echoing, must end on the true latest order — and
// must not be called current one change before that.
import { describe, test, expect, vi, beforeEach } from "vitest";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() };
vi.mock("../../firebase", () => ({ database: {}, auth: {}, storage: {} }));
vi.mock("../../update/updateChecker", () => ({ setForcedUpdateMode: () => {}, setUpdateBusy: () => {} }));

import { freshMirrorDb } from "./helpers";
import { createFakeRtdb, pushKeyForMs } from "./fakeAdapter";
import { startOfflineMirror } from "../bootstrap";
import { FEED_PAGES_PER_PASS } from "../sync";
import { CHANGES_ROOT, CHANGE_PAGE_SIZE } from "../changeFeed";
import { readWholeLeg } from "../localReads";
import { setMirrorSwitchValue, _resetMirrorSwitchForTests } from "../killSwitch";
import { setServingLegs, _resetServingForTests } from "../serving";
import { mirrorFeedOkAt, currentEmptyListState, registerUpdateRetry, _resetResumeFreshnessForTests } from "../resumeFreshness";
import { notePendingUpdate, pendingCount } from "../pendingWrites";
import { gapShouldRun } from "../useOrdersGap";

const T0 = 1_796_000_000_000;
const num = (n) => String(n).padStart(3, "0");
const order = (n, status = "incoming") => ({ id: num(n), status, hub: "hub1" });

beforeEach(() => { store.clear(); _resetMirrorSwitchForTests(); _resetServingForTests(); _resetResumeFreshnessForTests(); setMirrorSwitchValue(true); });

async function phoneAtOrder100({ others = 2600 } = {}) {
  const orders = {};
  for (let n = 1; n <= 100; n += 1) orders[num(n)] = order(n);
  const w = createFakeRtdb({
    orders, products: { p1: { id: "p1", price: 1 } }, customers: { c0: { name: "x" } }, refill_requests: { r1: { status: "open" } },
    users: { "uid-test": { name: "Test" } }, locations: { hub1: { id: "hub1" } }, stock: { hub1: { p1: { 9: { qty: 3 } } } },
  });
  const db = await freshMirrorDb();
  const timers = [];
  let t = T0;
  const rt = await startOfflineMirror({
    storage: null, buildVersion: "test", now: () => t,
    setTimeoutFn: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeoutFn: (id) => { if (timers[id - 1]) timers[id - 1].off = true; },
    openDb: async () => db, makeAdapter: () => w.adapter,
  });

  await rt.consentAndDownload();
  await rt.downloadInBackground();
  // The morning while the phone slept: other devices' changes, then orders 101–320.
  let s = 0;
  const change = (n, k) => { s += 1; w.write(`${CHANGES_ROOT}/${pushKeyForMs(T0 + 1000 + s, String(s).padStart(12, "0"))}`, { n, k }); };
  for (let i = 0; i < others; i += 1) { w.write(`customers/c${i}`, { id: `c${i}`, name: "x" }); change("customers", `c${i}`); }
  for (let n = 101; n <= 320; n += 1) { w.write(`orders/${num(n)}`, order(n)); change("orders", num(n)); }
  t = T0 + 4 * 3600_000;
  const newest = async () => Math.max(...Object.keys(await readWholeLeg(db, "orders")).map(Number));
  // Runs what the phone has scheduled next; returns how long it would have waited.
  const next = async () => {
    const i = timers.findLastIndex((x) => !x.off);
    const { fn, ms } = timers[i];
    timers.forEach((x) => { x.off = true; });
    t += ms;
    await fn();
    return ms;
  };
  return { w, db, rt, timers, newest, next, tick: () => t };
}

describe("a phone that slept at order 100 with the shop at 320", () => {
  test("is not called current after the first 2,000 changes; reads on at once and ends on the true latest order", async () => {
    expect(2600 + 220).toBeGreaterThan(FEED_PAGES_PER_PASS * CHANGE_PAGE_SIZE);
    const p = await phoneAtOrder100();
    const before = mirrorFeedOkAt();
    await p.rt.tickOnce();
    expect(await p.newest()).toBe(100);                  // the first 2,000 hold no new order…
    expect(mirrorFeedOkAt()).toBe(before);               // …and the copy does not claim to be current
    expect(gapShouldRun({ at: mirrorFeedOkAt(), nowMs: p.tick(), running: true, busy: false })).toBe(true); // newest orders still read directly
    expect(currentEmptyListState(() => true, p.tick())).toBe("loading"); // an empty list says it is loading
    expect(await p.next()).toBe(0);                      // no minute's wait
    expect(await p.newest()).toBe(320);
    expect(mirrorFeedOkAt()).toBe(p.tick());
    expect(currentEmptyListState(() => true, p.tick())).toBe(null);
    p.rt.stop();
  }, 60_000);

  test("with parts failing and this phone's own writes waiting, it still gets there, and the writes are kept", async () => {
    const p = await phoneAtOrder100();
    // Moved to Ready on this phone; its echo is held until the server's copy of it comes round.
    notePendingUpdate({ "orders/050/status": "ready" });
    const echoes = pendingCount();
    expect(echoes).toBeGreaterThan(0);
    const bounced = vi.fn();
    registerUpdateRetry(bounced);
    const timeout = (what) => Object.assign(new Error(`/${what} did not answer within 8000 ms`), { name: "OfflineTimeoutError" });
    const realRow = p.w.adapter.readPath, realPage = p.w.adapter.readKeyPage;
    // The line is dead at first, then answers but loses rows, then is good.
    let dead = 1, lost = 3;
    p.w.adapter.readKeyPage = (path, o) => (path === CHANGES_ROOT && dead-- > 0 ? Promise.reject(timeout(`${path} (key page)`)) : realPage(path, o));
    p.w.adapter.readPath = (path, o) => (String(path).startsWith("customers/c7") && lost-- > 0 ? Promise.reject(timeout(path)) : realRow(path, o));
    const walks = p.w.calls.readChildPage.length;
    await p.rt.tickOnce();
    expect(bounced).toHaveBeenCalledTimes(1);            // the dead line is reopened by itself
    expect(currentEmptyListState(() => true, p.tick())).toBe("loading"); // trying again already: never "no orders"
    expect(p.w.calls.readChildPage.length).toBe(walks);  // and nothing else waited on the dead line first
    const waits = [];
    for (let i = 0; i < 40 && (await p.newest()) < 320; i += 1) waits.push(await p.next());
    expect(await p.newest()).toBe(320);
    expect(Math.max(...waits)).toBeLessThanOrEqual(60_000); // never the old five minutes
    expect(pendingCount()).toBe(echoes);                 // nothing of this phone's own was dropped
    p.rt.stop();
  }, 60_000);

  test("put to sleep in the middle of a read (Safari drops its storage transaction): tried again in seconds, not five minutes", async () => {
    const p = await phoneAtOrder100({ others: 10 });
    const real = p.db.putPage; let lost = 1;
    p.db.putPage = (...a) => (lost-- > 0 ? Promise.reject(Object.assign(new Error("Attempt to put a record into database without an in-progress transaction"), { name: "UnknownError" })) : real(...a));
    await p.rt.tickOnce();
    expect(await p.newest()).toBe(100);
    expect(await p.next()).toBeLessThanOrEqual(15_000);
    expect(await p.newest()).toBe(320);
    p.rt.stop();
  }, 60_000);
});
