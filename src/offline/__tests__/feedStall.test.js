// S147, 23 DEC 2026: phones that never caught up. The feed's page waited on the
// shared socket behind the phone's own live reads, timed out, and the socket
// was closed and reopened every minute, starting those reads again.
import { describe, test, expect, vi, beforeEach } from "vitest";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() };
vi.mock("../../firebase", () => ({ database: {}, auth: {}, storage: {} }));
vi.mock("../../update/updateChecker", () => ({ setForcedUpdateMode: () => {}, setUpdateBusy: () => {} }));

import { freshMirrorDb } from "./helpers";
import { createFakeRtdb, pushKeyForMs } from "./fakeAdapter";
import { startOfflineMirror, SOCKET_DEAD_AFTER_MS } from "../bootstrap";
import { createSyncEngine, FEED_SMALL_PAGE, FEED_TINY_PAGE } from "../sync";
import { CHANGES_ROOT, CHANGE_PAGE_SIZE, FEED_CURSOR_META } from "../changeFeed";
import { createScopedAdapter } from "../legScope";
import { FeedRestError } from "../feedRest";
import { readWholeLeg } from "../localReads";
import { setMirrorSwitchValue, _resetMirrorSwitchForTests } from "../killSwitch";
import { _resetServingForTests } from "../serving";
import { writeBehindFlag } from "../servingDecision";
import { registerUpdateRetry, autoRetryUpdate, isFeedBesideSocket, setFeedBesideSocket, SOCKET_REOPEN_EVERY_MS, _resetResumeFreshnessForTests } from "../resumeFreshness";
import { _resetBounceForTests } from "../resumeReconnect";

const T0 = 1_796_000_000_000;
const timeout = (what) => Object.assign(new Error(`/${what} did not answer within 8000 ms`), { name: "OfflineTimeoutError" });
const pageTimeout = () => timeout(`${CHANGES_ROOT} (key page)`);

beforeEach(() => { store.clear(); _resetMirrorSwitchForTests(); _resetServingForTests(); _resetResumeFreshnessForTests(); _resetBounceForTests(); setMirrorSwitchValue(true); });

const customers = (n, name) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`c${i}`, { id: `c${i}`, name }]));

async function phone({ changes = 1500, rest = true, socketDead = true } = {}) {
  const w = createFakeRtdb({
    orders: { "001": { id: "001", status: "incoming" } }, products: { p1: { id: "p1", price: 1 } }, customers: customers(300, "old"),
    refill_requests: { r1: { status: "open" } }, users: { "uid-test": { name: "Test" } }, locations: { hub1: { id: "hub1" } },
    stock: { hub1: { p1: { 9: { qty: 3 } } } },
  });
  const db = await freshMirrorDb();
  const clock = { t: T0 };
  const timers = [];
  const real = { page: w.adapter.readKeyPage, row: w.adapter.readPath };
  const asked = { socketPages: 0, probes: 0, restPages: [], restRows: [], socketRows: 0 };
  const line = { socketDead: false, waitingSince: null, restPage: null, restRow: null };
  const adapter = {
    ...w.adapter,
    readKeyPage: async (path, o) => {
      if (path === CHANGES_ROOT) { if (o.limit === 1) asked.probes += 1; else asked.socketPages += 1; if (line.socketDead) throw pageTimeout(); }
      if (line.failAfter === path && o.after) throw timeout(path);
      if (line.stale?.[path]) return o.after ? null : line.stale[path];
      return real.page(path, o);
    },
    readPath: async (path, o) => { asked.socketRows += 1; return real.row(path, o); },
    socketWaitingSince: () => line.waitingSince,
    feedRest: rest ? {
      readKeyPage: async (path, o) => { asked.restPages.push(o); line.restPage?.(o); return real.page(path, o); },
      readPath: async (path) => { asked.restRows.push(path); line.restRow?.(path); return real.row(path); },
    } : null,
  };
  const open = () => startOfflineMirror({
    storage: null, buildVersion: "test", now: () => clock.t,
    setTimeoutFn: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeoutFn: (id) => { if (timers[id - 1]) timers[id - 1].off = true; },
    openDb: async () => db, makeAdapter: () => adapter,
  });
  let rt = await open();
  await rt.consentAndDownload();
  await rt.downloadInBackground();
  // While it slept: every record moves one customer to its next value; some are
  // written several times, some deleted, some new.
  for (let s = 1; s <= changes; s += 1) {
    const id = `c${(s * 7) % 400}`;
    w.write(`customers/${id}`, s % 11 === 0 ? null : { id, name: `v${s}` });
    w.write(`${CHANGES_ROOT}/${pushKeyForMs(T0 + 1000 + s, String(s).padStart(12, "0"))}`, { n: "customers", k: id });
  }
  clock.t = T0 + 4 * 3600_000;
  for (const k of ["socketPages", "socketRows"]) asked[k] = 0;
  asked.restPages.length = 0; asked.restRows.length = 0;
  line.socketDead = socketDead;
  const bounced = vi.fn();
  registerUpdateRetry(({ manual }) => { if (manual) bounced(); });
  const next = async () => {
    const i = timers.findLastIndex((x) => !x.off);
    const { fn, ms } = timers[i];
    timers.forEach((x) => { x.off = true; });
    clock.t += ms + 8000;
    await fn();
    return ms;
  };
  const cursor = () => db.getMeta(FEED_CURSOR_META);
  const same = async () => {
    const truth = Object.fromEntries(Object.entries(w.tree?.customers ?? (await real.row("customers"))).filter(([, v]) => v));
    expect(await readWholeLeg(db, "customers")).toEqual(truth);
  };
  return { w, db, clock, asked, line, bounced, next, cursor, same, get rt() { return rt; }, reopen: async () => { rt.stop(); rt = await open(); rt.start(); } };
}
const lastKeyOf = (n) => pushKeyForMs(T0 + 1000 + n, String(n).padStart(12, "0"));

describe("the socket does not answer the feed", () => {
  test("the page is asked for again at once, smaller, beside the socket, and the phone reaches the end", async () => {
    const p = await phone();
    await p.rt.tickOnce();
    expect(p.asked.socketPages).toBe(1);                         // given up on once, not retried for ever
    expect(p.asked.restPages[0].limit).toBe(FEED_SMALL_PAGE);
    expect(await p.cursor()).toBe(lastKeyOf(4 * FEED_SMALL_PAGE)); // the very first pass moved
    expect(p.bounced).not.toHaveBeenCalled();                    // and the live reads were left alone
    for (let i = 0; i < 10 && (await p.cursor()) !== lastKeyOf(1500); i += 1) expect(await p.next()).toBe(0);
    expect(await p.cursor()).toBe(lastKeyOf(1500));
    await p.same();
    expect(p.asked.socketPages).toBe(1);
    p.rt.stop();
  }, 60_000);

  test("with timeouts on both ways it still moves forward, never skips a record, and never goes back", async () => {
    const p = await phone();
    let n = 0;
    // Two page reads in three time out; so does every 40th row.
    p.line.restPage = () => { n += 1; if (n % 3 !== 0) throw pageTimeout(); };
    let r = 0;
    p.line.restRow = (path) => { r += 1; if (r % 40 === 0) throw timeout(path); };
    await p.rt.tickOnce();
    let prev = await p.cursor();
    for (let i = 0; i < 300 && (await p.cursor()) !== lastKeyOf(1500); i += 1) {
      expect(await p.next()).toBeLessThanOrEqual(60_000);
      const c = await p.cursor();
      expect((c ?? "") >= (prev ?? "")).toBe(true);
      prev = c;
    }
    expect(await p.cursor()).toBe(lastKeyOf(1500));
    expect(Math.min(...p.asked.restPages.map((o) => o.limit))).toBe(FEED_TINY_PAGE);
    p.line.restPage = null; p.line.restRow = null;
    await p.same();
    p.rt.stop();
  }, 60_000);

  test("closed half-way and opened again, it goes on from where it was, off the socket from the first page", async () => {
    const p = await phone();
    await p.rt.tickOnce();
    const half = await p.cursor();
    expect(half).toBe(lastKeyOf(400));
    writeBehindFlag(true);                                       // what a phone behind for 2 minutes remembers
    p.asked.socketPages = 0; p.asked.restPages.length = 0;
    await p.reopen();
    await p.next();
    expect(p.asked.restPages[0].after).toBe(half);
    expect(p.asked.socketPages).toBe(0);                         // no 8 s lost first
    for (let i = 0; i < 10 && (await p.cursor()) !== lastKeyOf(1500); i += 1) await p.next();
    await p.same();
    p.rt.stop();
  }, 60_000);

  test("a dead line reopens the socket once, not on every timeout", async () => {
    const p = await phone({ changes: 10 });
    p.line.restPage = () => { throw new FeedRestError("/mirror_changes (key page)", "TypeError"); };
    await p.rt.tickOnce();
    expect(p.bounced).toHaveBeenCalledTimes(1);
    const from = p.clock.t;
    while (p.clock.t - from < SOCKET_REOPEN_EVERY_MS - 70_000) await p.next();
    expect(p.bounced).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i += 1) await p.next();
    expect(p.bounced).toHaveBeenCalledTimes(2);
    p.rt.stop();
  }, 60_000);

  test("HTTPS gets through while the socket answers nothing: the socket is reopened for the screens on it, ever more rarely", async () => {
    const p = await phone({ changes: 10 });
    p.line.waitingSince = p.clock.t;
    await p.rt.tickOnce();
    expect(p.bounced).not.toHaveBeenCalled();
    p.clock.t += SOCKET_DEAD_AFTER_MS;
    await p.next();
    expect(p.bounced).toHaveBeenCalledTimes(1);
    const from = p.clock.t;
    while (p.clock.t - from < 60 * 60_000) await p.next();
    expect(p.bounced.mock.calls.length).toBeLessThanOrEqual(5);   // 5, 10, 20, 40 min; not 60 times
    p.rt.stop();
  }, 60_000);

  test("a shop tablet whose own orders time out on a dead socket gets the socket reopened", async () => {
    const p = await phone({ changes: 10 });
    p.line.waitingSince = p.clock.t;
    p.line.restRow = (path) => { throw timeout(path); };          // the row, never the page
    await p.rt.tickOnce();
    p.clock.t += SOCKET_DEAD_AFTER_MS;
    await p.next();
    expect(p.bounced).toHaveBeenCalledTimes(1);
    p.rt.stop();
  }, 60_000);

  test("level but still beside the socket: nothing else is asked of the socket, and the feed is read every minute", async () => {
    const p = await phone({ changes: 10 });
    await p.rt.tickOnce();
    const walks = p.w.calls.readChildPage.length;
    for (let i = 0; i < 4; i += 1) expect(await p.next()).toBe(60_000);
    expect(p.w.calls.readChildPage.length).toBe(walks);
    expect(p.rt.engine.legFailures()).toEqual([]);
    p.rt.stop();
  }, 60_000);

  test("the socket answers again: the feed and everything else go back to it in the same pass", async () => {
    const p = await phone({ changes: 10 });
    await p.rt.tickOnce();
    p.line.socketDead = false;
    const walks = p.w.calls.readChildPage.length;
    await p.next();
    expect(p.w.calls.readChildPage.length).toBeGreaterThan(walks);
    p.asked.restPages.length = 0;
    await p.next();
    expect(p.asked.restPages).toEqual([]);
    p.rt.stop();
  }, 60_000);

  test("a phone where HTTPS is blocked is no worse off: it goes on trying the socket", async () => {
    const p = await phone({ changes: 1500 });
    p.line.restPage = () => { throw pageTimeout(); };
    await p.rt.tickOnce();
    p.line.socketDead = false;
    for (let i = 0; i < 20 && (await p.cursor()) !== lastKeyOf(1500); i += 1) await p.next();
    expect(await p.cursor()).toBe(lastKeyOf(1500));
    await p.same();
    p.rt.stop();
  }, 60_000);
});

describe("a healthy phone", () => {
  test("never leaves the socket, and reads exactly the same pages and rows as without any of this", async () => {
    const run = async (rest) => {
      const p = await phone({ rest, socketDead: false });
      await p.rt.tickOnce();
      for (let i = 0; i < 3; i += 1) await p.next();
      await p.same();
      const pages = p.w.calls.readKeyPage.filter((c) => c.path === CHANGES_ROOT).map((c) => [c.after, c.limit]);
      p.rt.stop();
      expect(p.asked.restPages).toEqual([]);
      expect(p.asked.restRows).toEqual([]);
      expect(p.asked.probes).toBe(0);
      expect(p.bounced).not.toHaveBeenCalled();
      return { pages, rows: p.asked.socketRows };
    };
    const withIt = await run(true);
    expect(withIt.pages.every(([, limit]) => limit === CHANGE_PAGE_SIZE)).toBe(true);
    expect(withIt).toEqual(await run(false));
  }, 60_000);
});

describe("the feed ahead of the socket", () => {
  test("a leg is not downloaded again until the socket has caught up: its older answer would overwrite the newer row", async () => {
    const p = await phone({ changes: 10 });
    p.w.write("products/p1", { id: "p1", price: 2 });
    p.w.write(`${CHANGES_ROOT}/${lastKeyOf(11)}`, { n: "products", k: "p1" });
    await p.db.setMetaMany({}, { deleteKeys: ["setup.products"] });      // a repair is due
    p.line.stale = { products: { p1: { id: "p1", price: 1 } } };         // what the SDK holds in memory
    await p.rt.tickOnce();
    expect(isFeedBesideSocket()).toBe(true);
    expect((await p.db.get("products", "p1")).price).toBe(2);
    await expect(p.rt.engine.runSetup()).rejects.toMatchObject({ name: "MirrorOfflineError" });   // the other way in
    expect((await p.db.get("products", "p1")).price).toBe(2);
    p.line.socketDead = false; p.line.stale = null;                      // it answers: it has delivered the change
    await p.next();
    expect(isFeedBesideSocket()).toBe(false);
    expect(await p.db.getMeta("setup.products")).toBeTruthy();
    expect((await p.db.get("products", "p1")).price).toBe(2);
    p.rt.stop();
  }, 60_000);

  test("a download finished later does not put back a row the feed has changed since its first page", async () => {
    const p = await phone({ changes: 1, socketDead: false });
    const all = customers(1200, "old");
    for (const [k, v] of Object.entries(all)) p.w.write(`customers/${k}`, v);
    await p.db.setMetaMany({}, { deleteKeys: ["setup.customers"] });
    p.line.failAfter = "customers";                                      // page two does not come
    await p.rt.tickOnce();
    expect(await p.db.getMeta("setup.customers")).toBeFalsy();
    p.w.write("customers/c0", { id: "c0", name: "NEW" });
    p.w.write("customers/c1", null);
    ["c0", "c1"].forEach((k, i) => p.w.write(`${CHANGES_ROOT}/${lastKeyOf(11 + i)}`, { n: "customers", k }));
    await p.next();
    expect(await p.cursor()).toBe(lastKeyOf(12));
    p.line.failAfter = null;
    for (let i = 0; i < 20 && !(await p.db.getMeta("setup.customers")); i += 1) await p.next();
    expect(await p.db.getMeta("setup.customers")).toBeTruthy();
    expect((await p.db.get("customers", "c0")).name).toBe("NEW");
    expect(await p.db.get("customers", "c1")).toBeUndefined();
    p.rt.stop();
  }, 60_000);

  test("a reopening that is due is not lost to the once-a-minute retry", () => {
    const bounced = vi.fn();
    registerUpdateRetry(({ manual }) => { if (manual) bounced(); });
    setFeedBesideSocket(true);
    autoRetryUpdate(T0);                                                 // takes the minute, may not reopen
    expect(bounced).not.toHaveBeenCalled();
    expect(autoRetryUpdate(T0 + 1000, { reopen: true })).toBe(true);
    expect(bounced).toHaveBeenCalledTimes(1);
    expect(autoRetryUpdate(T0 + 2000, { reopen: true })).toBe(false);    // still never twice in five minutes
  });

  test("the app-wide retry does not reopen the socket under it", async () => {
    const p = await phone({ changes: 10 });
    await p.rt.tickOnce();
    for (let i = 1; i <= 10; i += 1) autoRetryUpdate(p.clock.t + i * 60_000);
    expect(p.bounced).not.toHaveBeenCalled();
    p.rt.stop();
  }, 60_000);

  test("with no second way in, the app-wide retry reopens it at once and then ever more rarely", () => {
    const bounced = vi.fn();
    registerUpdateRetry(({ manual }) => { if (manual) bounced(); });
    for (let i = 0; i <= 60; i += 1) autoRetryUpdate(T0 + i * 60_000);
    expect(bounced.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(bounced.mock.calls.length).toBeLessThanOrEqual(5);
  });
});

describe("which way a row may be read", () => {
  const engineFor = async ({ scope = null, restRow, socketRow }) => {
    const db = await freshMirrorDb();
    const w = createFakeRtdb({ orders: { "001": { id: "001", destShop: "pine" } }, [CHANGES_ROOT]: { [lastKeyOf(5)]: { n: "orders", k: "001" } } });
    await db.setMeta(FEED_CURSOR_META, lastKeyOf(1));
    if (scope) await db.setMeta("legScope.orders", { field: "destShop", value: scope });
    const scoped = vi.fn(async () => ({ id: "001", destShop: "pine" }));
    const restRead = vi.fn(restRow);
    const adapter = createScopedAdapter({
      ...w.adapter, readScopedRow: scoped, readPath: vi.fn(socketRow ?? w.adapter.readPath),
      feedRest: { readKeyPage: w.adapter.readKeyPage, readPath: restRead },
    }, () => scope);
    const engine = createSyncEngine({ db, adapter, now: () => T0 + 60_000, startOffSocket: () => true, scopeValueFor: () => scope, mayRepair: () => false });
    const report = await engine.runPass({ signal: true });
    return { report, scoped, restRead, db, engine };
  };
  test("HTTPS that always fails does not keep the feed from a socket that works again", async () => {
    const p = await phone({ changes: 10 });
    p.line.restPage = () => { throw new FeedRestError("/mirror_changes (key page)", "TypeError"); };
    await p.rt.tickOnce();
    for (let i = 0; i < 6; i += 1) await p.next();                       // passes a minute and more apart by now
    p.line.socketDead = false;
    for (let i = 0; i < 2; i += 1) await p.next();
    expect(await p.cursor()).toBe(lastKeyOf(10));
    await p.same();
    p.rt.stop();
  }, 60_000);

  test("one row that never comes over HTTPS does not keep the feed from a working socket", async () => {
    const p = await phone({ changes: 10 });
    p.line.restRow = () => { throw timeout("customers/c7"); };
    await p.rt.tickOnce();
    p.line.socketDead = false;
    await p.next();
    expect(await p.cursor()).toBe(lastKeyOf(10));
    await p.same();
    p.rt.stop();
  }, 60_000);

  test("a shop's own part is asked for on the socket, patiently, never over HTTPS", async () => {
    const { scoped, restRead } = await engineFor({ scope: "pine", restRow: async () => { throw new Error("must not be asked"); } });
    expect(restRead).not.toHaveBeenCalled();
    expect(scoped).toHaveBeenCalledWith("orders", "destShop", "pine", "001", { big: true });
  });
  test("a refusal over HTTPS (an expired token) gives up the page, not the row: the socket reads all of it next", async () => {
    const { report, db, engine, restRead } = await engineFor({ restRow: async () => { throw new FeedRestError("/orders/001", 401, { refused: true }); } });
    expect(report.errors[0]).toMatchObject({ where: "feed", reason: "FeedRestError" });
    expect(await db.getMeta(FEED_CURSOR_META)).toBe(lastKeyOf(1));
    const asked = restRead.mock.calls.length;
    expect((await engine.runPass({ signal: true })).feed).toMatchObject({ applied: 1, caughtUp: true });
    expect(restRead.mock.calls.length).toBe(asked);
    expect(await db.getMeta(FEED_CURSOR_META)).toBe(lastKeyOf(5));
    expect((await db.getMeta("setup.orders"))?.notPermitted).toBeUndefined();
  });
});
