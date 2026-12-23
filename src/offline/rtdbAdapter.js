// ─── OFFLINE MIRROR — the RTDB transport ─────────────────────────────────────
//
// The ONLY place in the mirror that imports firebase/database. Everything else
// — the sync engine, the change feed, the setup run — takes an `adapter` and is
// therefore testable against a plain object with no SDK, no emulator and no
// network. That is the insightsLogStore.js precedent in this repo, and the
// sync.js precedent on the tills.
//
// EVERY READ HERE IS BOUNDED. The firebase SDKs do not fail fast offline: a
// `get()` is queued against a connection that may return, and the caller waits
// for ever. A sync pass that hangs stops the whole engine, because the next
// pass is only scheduled in this one's `.finally`. So every method goes through
// withTimeout and the answer is always a value or an honest failure — never
// silence. See bounded.js.

import {
  ref, get, set, query, orderByKey, orderByChild, startAt, endAt,
  limitToFirst, limitToLast, onValue, onChildAdded,
} from "firebase/database";
import { database } from "../firebase";
import { withTimeout, isTimeout, READ_TIMEOUT_MS, BIG_READ_TIMEOUT_MS } from "./bounded";
import { orderedChildren } from "./rtdbOrder";
import { createRestReader } from "./feedRest";

// ─── THE QUERY SHAPES, NAMED ────────────────────────────────────────────────
//
// WHY THIS EXISTS. Every sync test runs against a FAKE adapter, and a fake
// re-implements the query semantics it is standing in for. That is fine until
// the two disagree — and the disagreement that matters here is one character:
//
//   readChildPage uses startAt (INCLUSIVE) because /stock_movements `ts` is not
//   unique — one transfer writes several movements with an identical ISO
//   string — so startAfter would keep the movement that set the cursor and
//   silently lose every other one sharing its timestamp.
//
// A mutation audit found exactly that: flipping startAt to startAfter here left
// all 206 tests green, because the fake implements inclusivity independently.
// The test named "the ts cursor is INCLUSIVE" was proving the fake.
//
// So the builders are pure, exported, and pinned by
// __tests__/adapterQueryShapes.test.js against the constraint NAMES. The
// functions below are the only callers.
export function keyPageConstraints({ after = null, limit = 500 }) {
  const parts = [orderByKey()];
  // EXCLUSIVE IN EFFECT, INCLUSIVE ON THE WIRE. A change-log key or a push key
  // is unique and the one the cursor names is already consumed, so the page
  // the caller gets never contains it — but the QUERY is startAt, asking for
  // one extra child, and readKeyPage drops the cursor's own row itself.
  //
  // Because startAfter + limitToFirst(n) comes back SHORT on this database:
  // the server counts the cursor's row against the limit and the SDK then
  // drops it. Measured live 2026-09-21 on /insights_log, /mirror_changes and
  // /customers (5 asked, 4 returned) and on /stock (1 asked, ZERO returned).
  // Every leg that ends its walk on "a page came back short" therefore ended
  // it on page two — /displaySlots, /restockLog and /orders all drifted from
  // the census across the fleet — and /stock's page of one location came back
  // empty. src/push/pagedRead.js found the same thing a day earlier.
  if (after !== null && after !== undefined) {
    parts.push(startAt(after));
    parts.push(limitToFirst(limit + 1));
  } else {
    parts.push(limitToFirst(limit));
  }
  return parts;
}

// ── THE COMPOUND CURSOR, AND WHY THE SIMPLE ONE WAS EXPENSIVE ──────────────
//
// `startAt(ts)` alone is inclusive, which it must be — /stock_movements `ts` is
// not unique, and an exclusive bound loses every movement of a multi-size
// transfer but one. But inclusive-on-ts-alone means every pass re-reads EVERY
// row sharing the newest timestamp, for ever. After a bulk transfer of fifty
// movements written at one ISO string, that is fifty rows × ~350 bytes × 1,440
// passes a day — about 25 MB per device per day, against a budget of 267 KB.
// (Fable-vs-spec review, PR #618.)
//
// RTDB's two-argument `startAt(value, key)` is exactly the fix: it starts at
// that (value, key) pair in the node's own ordering, so a cursor carrying both
// resumes at the last row consumed and re-reads ONE row instead of a
// timestamp's worth. The duplicate is an upsert and costs nothing.
export function childPageConstraints(field, { from = null, fromKey = null, limit = 500 }) {
  const parts = [orderByChild(field)];
  if (from !== null && from !== undefined) {
    // INCLUSIVE, still — see above. The key narrows WHERE inside the
    // timestamp we resume, never whether the timestamp is included.
    parts.push(fromKey ? startAt(from, fromKey) : startAt(from));
  }
  parts.push(limitToFirst(limit));
  return parts;
}

// ── A NODE THIS ACCOUNT MAY ONLY READ THROUGH ONE CHILD VALUE ───────────────
//
// A shop-bound account (users/{uid}/destShop) may read /orders ONLY as
// `orderByChild("destShop")` bounded to its own shop — the rule compares
// query.orderByChild and query.equalTo, and nothing else. Until 3 Dec 2026 the
// mirror read that as "this account may not read /orders", left the leg
// unmirrored on every Marathon PE, Pine and Concrete tablet, and those tablets
// held the shop's whole order book as a LIVE query instead: 4.85 MB for
// marathon-pe, sent again in full every time a tablet woke with one order
// changed. One tablet did that 93 times on 2 Dec (335 MB); the fleet, ~870 MB.
//
// But the rule does not look at the KEY half of a bound or at a limit, so the
// same permitted query can be walked a page at a time and can name one row:
//
//   page  orderByChild(f) startAt(v, afterKey) endAt(v) limitToFirst(n + 1)
//   row   orderByChild(f) startAt(v, key)      endAt(v, key)
//
// Measured against the LIVE rules as two shop-bound accounts, 3 Dec 2026: both
// are answered; a page comes back in key order within the shop; a row that is
// another shop's, or does not exist, answers null rather than an error; and any
// other shop's value, an open-ended range, or a key page is still refused.
// Within one child value RTDB orders by key, so the page cursor is a key and
// the walk is the same forward key walk every other snapshot leg does.
//
// INCLUSIVE ON THE WIRE, exactly like keyPageConstraints and for its reason:
// the cursor's own row is asked for again and dropped by the caller.
export function scopedKeyPageConstraints(field, value, { after = null, limit = 500 } = {}) {
  const parts = [orderByChild(field)];
  if (after !== null && after !== undefined) {
    parts.push(startAt(value, String(after)));
    parts.push(endAt(value));
    parts.push(limitToFirst(limit + 1));
  } else {
    parts.push(startAt(value));
    parts.push(endAt(value));
    parts.push(limitToFirst(limit));
  }
  return parts;
}

// One row, by key, through the same permitted query. Both bounds carry the
// key, so the answer is that row if (and only if) it has this child value.
export function scopedRowConstraints(field, value, key) {
  return [orderByChild(field), startAt(value, String(key)), endAt(value, String(key))];
}

// ── THE CHANGE SIGNAL IS ONE RECORD WIDE, ALWAYS ────────────────────────────
//
// It used to be `orderByKey().startAfter(cursor)`, and that had two costs that
// the profiler found on 11 Nov 2026:
//
//   · A device with NO cursor (it had just been dropped by an expired-cursor
//     reset) subscribed with no bound at all — the whole 30-day change log,
//     9.7 MB, delivered on every re-subscribe. One handset did that six times
//     in three hours.
//   · A device with an OLD cursor (first open of the morning) was sent every
//     record since yesterday by the listener, and then read the very same
//     records again as pages: 306 listens, 20 MB across the fleet in three
//     hours, all of it a second copy.
//
// The listener is a SIGNAL — "something was written, run a pass" — and never a
// source: the pass reads the records properly from its own stored cursor. A
// signal needs only the NEWEST record, so that is all it asks for. It fires
// once on attach (the pass that follows is the catch-up) and once per record
// after that, ~85 bytes each, whatever the cursor is or is not.
export function changeSignalConstraints() {
  return [orderByKey(), limitToLast(1)];
}

// What a constraint is, for a test that must name it. The SDK's own
// `_QueryConstraint` carries `type`; reading it here keeps the assertion about
// the real object rather than about a string we chose.
export const constraintNames = (parts) => parts.map((p) => p.type ?? String(p));

// ── HOW MANY BYTES DID THIS DEVICE ACTUALLY READ? ───────────────────────────
//
// The mirror's whole claim is a number, and a number nobody measures is a
// number nobody believes. Every read that returns a value is weighed here, at
// the one place every read passes through, and the count is what the fleet
// screen reports as "bytes today".
//
// It is the JSON length of the value, which is what RTDB put on the wire
// (uncompressed — reference_rtdb_read_costs_measured: RTDB REST does NOT
// gzip). It is not free: stringifying a 500-row page costs a few milliseconds.
// It is measured rather than estimated because the estimate is the thing under
// test, and the pages are paged precisely so that none of them is large.
export function measureBytes(value) {
  if (value === null || value === undefined) return 4;   // RTDB answers "null"
  // A page is a Map (rtdbOrder.js), which JSON.stringify writes as "{}". It is
  // weighed as the object it was on the wire: the braces, and per child its
  // quoted key, a colon, its value and a comma between.
  if (value instanceof Map) {
    if (value.size === 0) return 4;
    let n = 2 + (value.size - 1);
    try {
      for (const [k, v] of value) n += JSON.stringify(k).length + 1 + JSON.stringify(v ?? null).length;
    } catch { return 0; }
    return n;
  }
  try { return JSON.stringify(value).length; } catch { return 0; }
}

// A whole node, or a child of one. Used by the setup download and by the
// per-row re-read the change feed does.
//
// `onBytes` is optional and defaults to nothing, so every existing caller and
// every test is unchanged by its presence.
export function createRtdbAdapter({
  db = database, onBytes = null,
  // For shallowKeys only: the signed-in user's ID token, and the fetch to use.
  getIdToken = null, fetchFn = typeof fetch === "function" ? fetch : null,
} = {}) {
  const weigh = (value) => {
    if (onBytes) { try { onBytes(measureBytes(value)); } catch { /* never breaks a read */ } }
    return value;
  };
  const rest = createRestReader({ db, getIdToken, fetchFn, onBytes });
  // Socket reads the feed makes (its page, a shop's own rows) that were given up on and have still not been
  // answered. A slow socket answers them in the end; a dead one never does,
  // which is the only way to tell the two apart from here (feedRest.js).
  const waiting = new Map();   // read -> when it was asked
  const tracked = (promise) => {
    waiting.set(promise, Date.now());
    const settled = () => { waiting.delete(promise); };
    promise.then(settled, settled);
    return promise;
  };
  return {
    // The change feed's second way in, off the shared socket (feedRest.js).
    // null on a device that cannot use it.
    feedRest: rest,
    // When the oldest of those still unanswered was asked for, or null.
    socketWaitingSince: () => (waiting.size ? Math.min(...waiting.values()) : null),

    // One path, whole. `big` raises the budget for the setup download's large
    // nodes — /insights_log is 35.8 MB and a shop line is a shop line.
    async readPath(path, { big = false } = {}) {
      const snap = await withTimeout(get(ref(db, path)), {
        ms: big ? BIG_READ_TIMEOUT_MS : READ_TIMEOUT_MS,
        label: `/${path}`, sleepAware: true,
      });
      return weigh(snap.exists() ? snap.val() : null);
    },

    // A page of children by key, exclusive of `after`. The change feed and the
    // /insights_log feed both use it; neither needs an index, because key
    // order is free.
    //
    // The page is a Map in query order (rtdbOrder.js), never snap.val(). The
    // cursor's own row, which the inclusive bound re-sends, is dropped here;
    // at most `limit` rows come back, so "shorter than the limit" still means
    // "this was the last page".
    async readKeyPage(path, { after = null, limit = 500, big = false } = {}) {
      const parts = keyPageConstraints({ after, limit });
      const snap = await withTimeout(tracked(get(query(ref(db, path), ...parts))), {
        ms: big ? BIG_READ_TIMEOUT_MS : READ_TIMEOUT_MS,
        label: `/${path} (key page)`, sleepAware: true,
      });
      const all = weigh(orderedChildren(snap));
      const page = new Map();
      for (const [k, v] of all) {
        if (after !== null && after !== undefined && k === String(after)) continue;
        if (page.size >= limit) break;
        page.set(k, v);
      }
      return page.size ? page : null;
    },

    // A page of children by an INDEXED child field, inclusive of `from`. The
    // /stock_movements feed uses it against the live `.indexOn: ["ts"]`. The
    // inclusivity argument, and the mutation that proved it was untested, are
    // in this file's header.
    async readChildPage(path, field, { from = null, fromKey = null, limit = 500, big = false } = {}) {
      const parts = childPageConstraints(field, { from, fromKey, limit });
      const snap = await withTimeout(get(query(ref(db, path), ...parts)), {
        ms: big ? BIG_READ_TIMEOUT_MS : READ_TIMEOUT_MS,
        label: `/${path} (${field} page)`, sleepAware: true,
      });
      // forEach, NOT val(). val() is in key order, and taking its last entry
      // as the cursor is the #624 fleet download loop — see rtdbOrder.js.
      const page = weigh(orderedChildren(snap));
      return page.size ? page : null;
    },

    // A page of the children whose `field` IS `value`, in key order, exclusive
    // of `after` — the scoped twin of readKeyPage (scopedKeyPageConstraints).
    // Same contract: a Map in query order, at most `limit` rows, null when
    // there are none, so "shorter than the limit" still means "the last page".
    async readScopedKeyPage(path, field, value, { after = null, limit = 500, big = false } = {}) {
      const parts = scopedKeyPageConstraints(field, value, { after, limit });
      const snap = await withTimeout(get(query(ref(db, path), ...parts)), {
        ms: big ? BIG_READ_TIMEOUT_MS : READ_TIMEOUT_MS,
        label: `/${path} (${field}=${value} page)`, sleepAware: true,
      });
      const all = weigh(orderedChildren(snap));
      const page = new Map();
      for (const [k, v] of all) {
        if (after !== null && after !== undefined && k === String(after)) continue;
        if (page.size >= limit) break;
        page.set(k, v);
      }
      return page.size ? page : null;
    },

    // One child of `path`, by key, IF its `field` is `value`; null otherwise —
    // a row that is somebody else's and a row that is gone are the same answer
    // to an account that may only see its own (scopedRowConstraints).
    // `big`: wait as long as for a setup page (the feed, on a socket known to be
    // busy: the answer is queued behind other downloads, not lost).
    async readScopedRow(path, field, value, key, { big = false } = {}) {
      const parts = scopedRowConstraints(field, value, key);
      const snap = await withTimeout(tracked(get(query(ref(db, path), ...parts))), {
        ms: big ? BIG_READ_TIMEOUT_MS : READ_TIMEOUT_MS, label: `/${path}/${key} (${field}=${value})`, sleepAware: true,
      });
      const all = orderedChildren(snap);
      const row = all.has(String(key)) ? all.get(String(key)) : null;
      return weigh(row === undefined ? null : row);
    },

    // The oldest key a node still holds. The change feed asks it to tell
    // "nothing has happened" from "everything that happened has been swept".
    async firstKey(path) {
      const snap = await withTimeout(
        get(query(ref(db, path), orderByKey(), limitToFirst(1))),
        { ms: READ_TIMEOUT_MS, label: `/${path} (first key)`, sleepAware: true },
      );
      const keys = [...weigh(orderedChildren(snap)).keys()];
      return keys.length ? keys[0] : null;
    },

    // The NEWEST key a node holds. The change feed asks it once, at the start
    // of a setup download, to know where its cursor begins.
    async lastKey(path) {
      let snap;
      try {
        snap = await withTimeout(
          get(query(ref(db, path), orderByKey(), limitToLast(1))),
          { ms: READ_TIMEOUT_MS, label: `/${path} (last key)`, sleepAware: true },
        );
      } catch (err) {
        // The same queue the feed's first page dies in (feedRest.js), met by a
        // phone that is only starting its download.
        if (!isTimeout(err) || !rest) throw err;
        try { return await rest.lastKey(path); } catch { throw err; }
      }
      const keys = [...weigh(orderedChildren(snap)).keys()];
      return keys.length ? keys[keys.length - 1] : null;
    },

    // A bounded key range, for the setup download's paged walk of a big
    // append-only node.
    async readKeyRange(path, { from = null, to = null, limit = 500 } = {}) {
      const parts = [orderByKey()];
      if (from !== null) parts.push(startAt(from));
      if (to !== null) parts.push(endAt(to));
      parts.push(limitToFirst(limit));
      const snap = await withTimeout(get(query(ref(db, path), ...parts)),
        { ms: BIG_READ_TIMEOUT_MS, label: `/${path} (range)`, sleepAware: true });
      const page = weigh(orderedChildren(snap));
      return page.size ? page : null;
    },

    // ── A LIVE SIGNAL, WITHOUT A LIVE NODE ──────────────────────────────
    //
    // Polling the change log on a cadence makes every screen as stale as the
    // cadence. At 60 seconds that is a minute between one device's write and
    // another device's screen — where today an onValue is instant — and
    // "screens display exactly what they display today" does not survive it.
    // (Fable-vs-spec review, PR #618.)
    //
    // So the cadence keeps its place as a floor, and this sits on top: an
    // onChildAdded over the change log FROM THE CURSOR. It streams only the
    // records themselves — about 60 bytes each — never a node, and it is what
    // turns "up to a minute" into "as fast as the trigger fires".
    //
    // It is a SIGNAL, not a source. The callback does not carry the record
    // into the mirror; it asks the engine to run a pass, which reads the page
    // properly and commits it with its cursor. One path applies changes, and
    // it is the tested one.
    // `after` is no longer part of the query — see changeSignalConstraints.
    // The parameter stays so callers and fakes keep one signature.
    // eslint-disable-next-line no-unused-vars
    subscribeNewChanges(path, after, onSignal) {
      return onChildAdded(
        query(ref(db, path), ...changeSignalConstraints()),
        (snap) => { weigh(snap.val()); onSignal(snap.key); },
        (err) => console.warn(`offline mirror: change signal on /${path} failed:`, err),
      );
    },

    // ── THE KEYS OF A NODE, WITHOUT ITS VALUES ──────────────────────────
    //
    // The SDK cannot ask for keys alone; the REST API can (`shallow=true`),
    // and it honours the same rules for the same signed-in user. This is what
    // lets a leg whose COUNT disagrees with the census be repaired by
    // comparing key sets and fetching the handful of rows that differ, where
    // it used to be downloaded whole (sync.js reconcileLegKeys): /products is
    // ~120 KB of keys against a 5.9 MB walk.
    //
    // Everything about it is allowed to fail — no token, no fetch, a refusal,
    // a timeout — and the caller falls back to the walk it would have done
    // anyway. It is never the only way a leg can be repaired.
    async shallowKeys(path) {
      if (!getIdToken || !fetchFn) throw new Error("offline mirror: no shallow read on this device");
      const base = String(db?.app?.options?.databaseURL ?? "").replace(/\/+$/, "");
      if (!base) throw new Error("offline mirror: no database URL for a shallow read");
      const token = await withTimeout(Promise.resolve(getIdToken()), {
        ms: READ_TIMEOUT_MS, label: "id token (shallow read)", sleepAware: true,
      });
      if (!token) throw new Error("offline mirror: no signed-in user for a shallow read");
      const where = String(path).split("/").filter(Boolean).map(encodeURIComponent).join("/");
      // ABORTED, not merely abandoned, when it times out or fails: a fetch
      // nobody is waiting for would go on downloading its body, and those are
      // bytes this device pays for and never counts.
      const aborter = typeof AbortController === "function" ? new AbortController() : null;
      let text;
      try {
        const res = await withTimeout(
          fetchFn(`${base}/${where}.json?shallow=true&auth=${encodeURIComponent(token)}`,
            aborter ? { signal: aborter.signal } : undefined),
          { ms: BIG_READ_TIMEOUT_MS, label: `/${path} (keys)`, sleepAware: true },
        );
        if (!res.ok) {
          const err = new Error(`offline mirror: the key read of /${path} was refused (${res.status})`);
          if (res.status === 401 || res.status === 403) err.code = "PERMISSION_DENIED";
          throw err;
        }
        text = await withTimeout(res.text(), {
          ms: BIG_READ_TIMEOUT_MS, label: `/${path} (keys body)`, sleepAware: true,
        });
      } catch (err) {
        try { aborter?.abort(); } catch { /* nothing left to stop */ }
        throw err;
      }
      if (onBytes) { try { onBytes(text.length); } catch { /* never breaks a read */ } }
      const body = JSON.parse(text);
      // A leaf (a number, a string, `true`) has no children; neither has null.
      if (!body || typeof body !== "object") return [];
      // A node whose keys are dense integers comes back as an ARRAY, with
      // `null` in every hole. A hole is not a child: named as a key, it would
      // be read as a row the device is "missing" on every repair.
      if (Array.isArray(body)) {
        const keys = [];
        for (let i = 0; i < body.length; i += 1) if (body[i] !== null && body[i] !== undefined) keys.push(String(i));
        return keys;
      }
      return Object.keys(body).filter((k) => body[k] !== null && body[k] !== undefined);
    },

    // THE ONE WRITE THIS ADAPTER DOES: the device's own health record. Bounded
    // like every read here, because a write that never settles in a `finally`-
    // scheduled loop stops the loop just as surely as a read does.
    async writePath(path, value) {
      await withTimeout(set(ref(db, path), value), {
        ms: READ_TIMEOUT_MS, label: `/${path} (write)`, sleepAware: true,
      });
      return true;
    },

    // `.info/connected` — the only honest answer to "is the database
    // answering". Never navigator.onLine, which says "some network exists".
    subscribeConnected(cb) {
      return onValue(ref(db, ".info/connected"), (snap) => cb(snap.val() === true));
    },
  };
}
