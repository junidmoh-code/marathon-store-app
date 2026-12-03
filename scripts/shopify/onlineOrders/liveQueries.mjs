// ── The keep pass's open-order lists, kept for the one transaction that needs them ──
//    (Junid, 3 Dec 2026)
//
// THE COST THIS REMOVES. Every tick is a fresh process with an empty SDK cache.
// The keep pass downloads each open-status list, and then runs one guarded
// transaction per open order (maintainOrder's commit). A transaction on a cold
// cache first LISTENS to its path, which downloads the whole order — the order
// the list query delivered a moment earlier. On nearly every order on nearly
// every tick that transaction then has nothing to say. Profiled on 2 Dec 2026:
// about 34,500 such listens, 172 MB, a day.
//
// THE FIX, AND ITS LIMIT. The lists are LISTENED to, on a database handle of
// their own (`listenDb`, a second Admin app), and that handle is used for
// exactly two things:
//
//   1. the first read of each list in the tick — the listener's first answer
//      IS the server's answer to that indexed query, the same data the plain
//      query returned;
//   2. maintainOrder's commit transaction on an order that is on a held list —
//      it starts from the held copy instead of downloading the order again.
//      A transaction that WRITES is checked by the server against a hash of
//      the copy it started from; on a mismatch the SDK runs the update again
//      with the server's value. So a write is server-arbitrated, as before.
//
// NOTHING ELSE reads the held copy. Every get() in the tick, every other
// transaction, every write goes through the tick's ordinary handle, which has
// no listener, so each of them is the server round trip it always was. A read
// that gates a set/update/remove, a call to Shopify or a courier, or an email
// is therefore never answered from this copy.
//
// The one thing that IS decided from the copy alone: a transaction whose
// update function declines (returns undefined) on the copy ends there, with no
// server check. poll.mjs treats that as "nothing to say, as far as this
// process knows" and re-reads the order from the server before it acts on that
// order in any other way (maintainOrder, "A LOCAL DECLINE").
//
// WHAT IS GUARDED
//   • No index, no listener. A listener on an un-indexed query does not fail:
//     the server sends the WHOLE node and the SDK filters it here. One probe
//     that matches nothing proves the index first; without it the caller gets
//     the same "index not defined" error the plain query always threw.
//   • A second read of the same list in a tick is a plain server query, never
//     the held copy.
//   • A connection lost mid-tick: the copies are let go at once.
//   • A listener that is cancelled or does not answer in READY_MS: that list
//     is a plain query for the rest of the tick (it is not tried again).
//   • No `listenDb` (a dry run, a test) or ONLINE_ORDERS_LIVE=0: plain queries
//     and ordinary transactions, exactly as before.

export const READY_MS = 20_000;
const PROBE_VALUE = "\u0000index-probe"; // no order carries this value; the query matches nothing

const plainQuery = async (db, path, child, value) => (await db.ref(path).orderByChild(child).equalTo(value).get()).val() || {};
const sizeOf = (v) => { try { return Buffer.byteLength(JSON.stringify(v ?? null)); } catch { return 0; } };

/**
 * listenDb  the handle the lists are listened on (and the only handle `transaction` uses)
 * plainDb   the tick's ordinary handle: index probes, fallbacks and repeat reads
 */
export function openLiveQueries(listenDb, path, { plainDb = listenDb, log = () => {}, enabled = process.env.ONLINE_ORDERS_LIVE !== "0", readyMs = READY_MS } = {}) {
  const live = new Map();    // "child\u0000value" → { query, cb, ready, snap }
  const failed = new Set();  // keys whose listener died: plain for the rest of the tick
  const indexed = new Map(); // child → Promise (rejects with the server's index error)
  let on = enabled && !!listenDb && listenDb !== plainDb;
  let connRef = null, connCb = null, wasConnected = false;
  const stats = { lists: 0, listBytes: 0, plainLists: 0, liveTxn: 0, localDeclines: 0, suspended: null };

  const drop = (key) => {
    const e = live.get(key);
    if (!e) return;
    live.delete(key);
    try { e.query.off("value", e.cb); } catch { /* app gone */ }
  };
  const detachAll = () => { for (const key of [...live.keys()]) drop(key); };
  const suspend = (why) => {
    if (!on) return;
    on = false;
    stats.suspended = why;
    detachAll();
    log(`  ⚠ held order lists let go for the rest of this tick (${why})`);
  };
  const watchConnection = () => {
    if (connRef) return;
    try {
      connRef = listenDb.ref(".info/connected");
      if (typeof connRef.on !== "function") { connRef = null; return; }
      connCb = connRef.on("value", (s) => {
        const now = s.val() === true;
        if (wasConnected && !now) suspend("the database connection dropped");
        if (now) wasConnected = true;
      });
    } catch { connRef = null; }
  };
  // One probe per child per tick, on the ordinary handle. Resolves when the
  // index is there; rejects with the server's own error when it is not.
  const indexFor = (child) => {
    if (!indexed.has(child)) {
      indexed.set(child, (async () => {
        const q = plainDb.ref(path).orderByChild(child).equalTo(PROBE_VALUE);
        if (typeof q.limitToFirst !== "function") throw new Error("no-probe");
        await q.limitToFirst(1).get();
      })());
      indexed.get(child).catch(() => {});
    }
    return indexed.get(child);
  };
  const plain = (child, value) => { stats.plainLists++; return plainQuery(plainDb, path, child, value); };

  /** The orders whose `child` equals `value`: { id: order } — the server's answer to that indexed query. */
  async function read(child, value) {
    const key = `${child}\u0000${String(value)}`;
    // Off, a list whose listener died, or a list already read this tick: the plain server query.
    if (!on || failed.has(key) || live.has(key)) return plain(child, value);
    const query = listenDb.ref(path).orderByChild(child).equalTo(value);
    if (typeof query.on !== "function") return plain(child, value);
    try { await indexFor(child); }
    catch (e) {
      if (e?.message === "no-probe") return plain(child, value);
      throw e; // "Index not defined…" — the caller reports it, as it always did
    }
    if (!on || failed.has(key) || live.has(key)) return plain(child, value);
    watchConnection();
    const e = { query, cb: null, snap: null, ready: null };
    live.set(key, e);
    const dead = (why) => {
      failed.add(key);
      if (live.get(key) === e) drop(key);
      log(`  ⚠ held list ${child}=${String(value)} unavailable (${String(why?.message || why).slice(0, 80)}) — plain query for the rest of this tick`);
    };
    let timer;
    try {
      await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error("not ready")), readyMs);
        timer.unref?.();
        // The cancel callback can fire long after the first answer (rules changed, access revoked): the copy
        // is then no longer kept current, so it is let go and never trusted again this tick.
        e.cb = query.on("value", (s) => { e.snap = s; resolve(); }, (err) => { dead(err); reject(err); });
      });
    } catch (err) {
      if (!failed.has(key)) dead(err);
      return plain(child, value);
    } finally { clearTimeout(timer); }
    if (!on || live.get(key) !== e) return plain(child, value); // suspended while it waited
    const val = e.snap.val() || {};
    stats.lists++;
    stats.listBytes += sizeOf(val);
    return val;
  }

  /** Is this order on a list that is held right now? */
  function holds(id) {
    if (!on) return false;
    for (const e of live.values()) if (e.snap?.child?.(String(id))?.exists?.()) return true;
    return false;
  }

  /**
   * maintainOrder's commit, started from the held copy. → the SDK's { committed, snapshot } with `local: true`
   * when the update function declined on the copy (NO server check happened), or null when the order is not on
   * a held list (the caller then runs its ordinary transaction).
   */
  async function transaction(id, update) {
    if (!holds(id)) return null;
    let declinedOnFirstRun = null;
    const res = await listenDb.ref(`${path}/${id}`).transaction((cur) => {
      const next = update(cur);
      if (declinedOnFirstRun === null) declinedOnFirstRun = next === undefined;
      return next;
    });
    stats.liveTxn++;
    const local = !res.committed && declinedOnFirstRun === true;
    if (local) stats.localDeclines++;
    return { committed: res.committed, snapshot: res.snapshot, local };
  }

  function close() {
    on = false;
    detachAll();
    if (connRef && connCb) { try { connRef.off("value", connCb); } catch { /* gone */ } }
    connRef = null;
  }

  return { read, holds, transaction, close, suspend, stats: () => ({ ...stats, live: live.size, failed: failed.size }) };
}
