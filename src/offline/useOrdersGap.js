// The live side of ordersGap.js: one gap reader per scope, shared by every
// screen that asks for it, and running ONLY while the mirror is behind
// (gapShouldRun) — in steady state it reads nothing at all.
import { useCallback, useSyncExternalStore } from "react";
import { ref, query, orderByKey, startAfter, onChildAdded, get } from "firebase/database";
import { database } from "../firebase";
import { createOrdersGap, MAX_GAP_MS, READ_TIMEOUT_MS, ACTIVE_IF_FEED_OLDER_MS } from "./ordersGap";
import { mirrorFeedOkAt, subscribeFreshness, isMirrorSuspended } from "./resumeFreshness";
import { getMirrorDbHandle } from "./mirrorDbHandle";
import { FEED_CURSOR_META, CHANGES_ROOT } from "./changeFeed";
import { subscribeMirror } from "./mirrorSignal";
import { scopedRowConstraints } from "./rtdbAdapter";
import { pushKeyForMs } from "../insights/insightsLogRange";

const EMPTY = new Map();
const readers = new Map();   // scopeKey → { gap, users, listeners, offMirror }

const withTimeout = (p, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error("timeout")), ms);
  p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

function readOrderFor(scope) {
  if (!scope) {
    return (key) => withTimeout(get(ref(database, `orders/${key}`)), READ_TIMEOUT_MS).then((s) => s.val());
  }
  // A shop-bound account may only read its own shop's orders, by query — the
  // same one-row query the mirror's own scoped feed uses (rtdbAdapter).
  return (key) => withTimeout(get(query(ref(database, "orders"), ...scopedRowConstraints("destShop", scope, key))), READ_TIMEOUT_MS)
    .then((s) => { const v = s.val(); return v && Object.prototype.hasOwnProperty.call(v, key) ? v[key] : null; });
}

const CHECK_EVERY_MS = 5 * 1000;

/** Pure: should the reader be running? (`at` = the mirror's last good feed read.) */
export function gapShouldRun({ at, nowMs, running, busy, suspended = false }) {
  // Idle-suspended: the line is shut on purpose and nobody is looking; the
  // first touch resumes the mirror, and this starts again then if it is behind.
  if (suspended) return false;
  const behind = at == null || nowMs - at > ACTIVE_IF_FEED_OLDER_MS;
  if (behind) return true;
  // Caught up: keep going only until what it holds has been taken over by the copy.
  return running && busy;
}

function makeGap(scope, notify) {
  return createOrdersGap({
    subscribeChanges: (after, onRecord) => onChildAdded(
      query(ref(database, CHANGES_ROOT), orderByKey(), startAfter(after)),
      (snap) => onRecord(snap.key, snap.val()),
      (err) => console.warn("orders gap: change stream refused:", err?.message || err),
    ),
    readOrder: readOrderFor(scope),
    getCursor: async () => (await (await getMirrorDbHandle()).getMeta(FEED_CURSOR_META)) ?? null,
    floorKey: (nowMs) => pushKeyForMs(nowMs - MAX_GAP_MS),
    onChange: notify,
  });
}

function acquire(scope) {
  const scopeKey = scope || "";
  let r = readers.get(scopeKey);
  if (!r) {
    const listeners = new Set();
    const notify = () => { for (const fn of [...listeners]) fn(); };
    r = { gap: null, users: 0, listeners };
    const check = () => {
      const run = gapShouldRun({ at: mirrorFeedOkAt(), nowMs: Date.now(), running: !!r.gap, busy: !!r.gap?.busy(), suspended: isMirrorSuspended() });
      if (run && !r.gap) {
        r.gap = makeGap(scope, notify);
        r.gap.start().catch((err) => console.warn("orders gap: could not start:", err?.message || err));
      } else if (!run && r.gap) {
        r.gap.stop();
        r.gap = null;
        notify();
      }
    };
    const offMirror = subscribeMirror(() => { if (r.gap) r.gap.cursorMoved().then(check, () => {}); });
    const offFresh = subscribeFreshness(check);
    const timer = setInterval(check, CHECK_EVERY_MS);
    r.dispose = () => { offMirror(); offFresh(); clearInterval(timer); if (r.gap) r.gap.stop(); r.gap = null; };
    readers.set(scopeKey, r);
    check();
  }
  r.users += 1;
  return () => {
    r.users -= 1;
    if (r.users > 0) return;
    r.dispose();
    readers.delete(scopeKey);
  };
}

/**
 * Live rows for orders the mirror has not caught up with yet (Map key → order
 * or null for deleted). `enabled` only while the screen is served from the
 * mirror; on a live read there is no gap to fill.
 */
export function useOrdersGap(enabled, scope = null) {
  const scopeKey = scope || "";
  // The reader is acquired by the subscription itself, so it exists before
  // the first snapshot is asked for and goes with the last unsubscribe.
  const subscribe = useCallback((fn) => {
    if (!enabled) return () => {};
    const release = acquire(scope);
    const r = readers.get(scopeKey);
    r.listeners.add(fn);
    return () => { r.listeners.delete(fn); release(); };
  }, [enabled, scope, scopeKey]);
  return useSyncExternalStore(subscribe, () => (enabled ? readers.get(scopeKey)?.gap?.rows() ?? EMPTY : EMPTY));
}
