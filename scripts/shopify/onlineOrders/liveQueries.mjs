// ── The tick's open orders, downloaded ONCE and then kept live (Junid, 3 Dec 2026) ──
//
// THE COST THIS REMOVES. Every tick is a fresh process with an empty SDK cache.
// The keep pass asked the server for each open-status list (about 1.1 MB), and
// then asked again for every order on those lists: an exact read before and
// after each step that might have changed it, the listen every transaction
// opens, its lines, its status, its attention. On 2 Dec 2026 the profiler
// measured, for this machine's Admin SDK:
//
//     623 MB   289,000 exact reads of /online_orders/<id>
//     172 MB    34,500 transaction listens on /online_orders/<id>
//      40 MB   order sub-paths (lines, shipping, status, attention)
//
// — the same ~170 open orders, three to four times a tick, about 400 ticks a
// day. Each of those reads is also a 190 ms round trip, which is why a tick
// had grown to 145–170 s and was being stopped at the runner's 3-minute limit.
//
// THE FIX. An indexed query that is LISTENED to, instead of fetched, keeps its
// result in the SDK for as long as the listener is attached, and the SDK then
// answers get() on any order in that result — and on any path under it — from
// that copy, with no round trip (measured 3 Dec: 0.3 ms against 179 ms). A
// transaction on such an order starts from the copy instead of from null. The
// download is the SAME query the tick already made; it is simply not thrown
// away after the first use. Nothing in poll.mjs's logic changes: it still
// calls ctx.get() and db.ref().transaction() exactly as before.
//
// The copy is live, not a snapshot: a POS packing an order, a hub rejecting a
// line, this tick's own writes — each reaches the copy as a server event, in
// order with the acknowledgements of this process's own writes. An order that
// leaves the list (packed, cancelled) leaves the copy, and reads of it go to
// the server again, as do reads of any order that was never on a list.
//
// WHAT IS GUARDED
//   • No index, no listener. A listener on an un-indexed query does not fail:
//     the server sends the WHOLE node and the SDK filters it here. So before a
//     child is listened on, one probe that matches nothing (0 bytes) proves the
//     index exists; if it does not, the caller gets the same "index not
//     defined" error the plain query always threw.
//   • A connection lost mid-tick. The SDK would go on answering from the copy
//     without error. The listeners are detached the moment `.info/connected`
//     goes false, so every later read is the exact server read it used to be.
//   • A listener that does not answer in READY_MS falls back to the plain
//     query for that list.
//   • A database handle with no listeners (the dry run's recordingDb, the
//     older test fakes) is used exactly as before.
//   • ONLINE_ORDERS_LIVE=0 switches all of this off.

export const READY_MS = 20_000;
const PROBE_VALUE = "\u0000index-probe"; // no order has this status; the query matches nothing

const plain = async (db, path, child, value) => (await db.ref(path).orderByChild(child).equalTo(value).get()).val() || {};

export function openLiveQueries(db, path, { log = () => {}, enabled = process.env.ONLINE_ORDERS_LIVE !== "0", readyMs = READY_MS } = {}) {
  const live = new Map();    // "child\u0000value" → { query, cb, ready, snap }
  const indexed = new Map(); // child → Promise (rejects with the server's index error)
  let on = enabled;
  let connRef = null, connCb = null, wasConnected = false;
  const stats = { attached: 0, served: 0, plain: 0, suspended: null };

  const detachAll = () => {
    for (const e of live.values()) { try { e.query.off("value", e.cb); } catch { /* app gone */ } }
    live.clear();
  };
  const suspend = (why) => {
    if (!on) return;
    on = false;
    stats.suspended = why;
    detachAll();
    log(`  ⚠ live order lists off for the rest of this tick (${why}) — every read is an exact read again`);
  };
  const watchConnection = () => {
    if (connRef) return;
    try {
      connRef = db.ref(".info/connected");
      if (typeof connRef.on !== "function") { connRef = null; return; }
      connCb = connRef.on("value", (s) => {
        const now = s.val() === true;
        if (wasConnected && !now) suspend("the database connection dropped");
        if (now) wasConnected = true;
      });
    } catch { connRef = null; }
  };
  // One probe per child per tick. Resolves when the index is there; rejects
  // with the server's own error when it is not.
  const indexFor = (child) => {
    if (!indexed.has(child)) {
      indexed.set(child, (async () => {
        const q = db.ref(path).orderByChild(child).equalTo(PROBE_VALUE);
        if (typeof q.limitToFirst !== "function") throw new Error("no-probe");
        await q.limitToFirst(1).get();
      })());
      indexed.get(child).catch(() => {});
    }
    return indexed.get(child);
  };

  /** The orders whose `child` equals `value`: { id: order }. Same answer as the plain indexed query. */
  async function read(child, value) {
    const query = on ? db.ref(path).orderByChild(child).equalTo(value) : null;
    if (!query || typeof query.on !== "function") { stats.plain++; return plain(db, path, child, value); }
    try { await indexFor(child); }
    catch (e) {
      if (e?.message === "no-probe") { stats.plain++; return plain(db, path, child, value); }
      throw e; // "Index not defined…" — the caller reports it, as it always did
    }
    if (!on) { stats.plain++; return plain(db, path, child, value); }
    const key = `${child}\u0000${String(value)}`;
    let e = live.get(key);
    if (!e) {
      watchConnection();
      e = { query, cb: null, snap: null, ready: null };
      live.set(key, e);
      e.ready = new Promise((resolve, reject) => {
        try {
          e.cb = query.on("value", (s) => { e.snap = s; resolve(); }, (err) => {
            if (live.get(key) === e) live.delete(key);
            reject(err);
          });
        } catch (err) { if (live.get(key) === e) live.delete(key); reject(err); }
      });
      e.ready.catch(() => {});
      stats.attached++;
    }
    let timer;
    try {
      await Promise.race([e.ready, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("not ready")), readyMs); timer.unref?.(); })]);
    } catch (err) {
      if (live.get(key) === e) { live.delete(key); try { query.off("value", e.cb); } catch { /* gone */ } }
      log(`  ⚠ live list ${child}=${String(value)} unavailable (${String(err?.message || err).slice(0, 80)}) — read by query instead`);
      stats.plain++;
      return plain(db, path, child, value);
    } finally { clearTimeout(timer); }
    // Suspended while this call waited: the copy is gone; ask the server.
    if (!on || live.get(key) !== e) { stats.plain++; return plain(db, path, child, value); }
    stats.served++;
    return e.snap.val() || {};
  }

  /** Attach several lists up front (the pull step reads open orders too). Never throws. */
  async function prime(child, values) {
    for (const v of values) {
      try { await read(child, v); }
      catch { return; } // a missing index is reported by the phase that needs the list
    }
  }

  function close() {
    on = false;
    detachAll();
    if (connRef && connCb) { try { connRef.off("value", connCb); } catch { /* gone */ } }
    connRef = null;
  }

  return { read, prime, close, suspend, stats: () => ({ ...stats, live: live.size }) };
}
