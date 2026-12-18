// ─── A LIVE "NEWEST ORDERS" WINDOW FOR THE HUB QUEUE (S118, 18 Dec 2026) ─────
//
// The hub queue is served from the saved copy plus a gap reader that only runs
// while the copy is 90 s behind. On a half-open iOS socket both stall and the
// queue sat an hour behind the TV. The TV holds a live key-range listener; this
// gives the queue the same, over a quantised range so the query does not change
// with every order. Rows are laid OVER the copy; a key missing from a snapshot
// is never a delete. Shared 001-999 sequence only (prefixed stores' own
// sequences are not covered here).
import { useEffect, useRef, useState } from "react";
import { ref, onValue, query, orderByKey, startAt, endAt } from "firebase/database";
import { database } from "../firebase";
import { ORDER_COUNTER_PATH } from "../utils/orderNumbering";
import { listenerRetryDelay } from "../utils/listenerRetry";
import { bounceSocket } from "./resumeReconnect";

const pad3 = (n) => String(n).padStart(3, "0");
export const WINDOW_BLOCK = 25;
export const WATCHDOG_MS = 20 * 1000;
const EMPTY = new Map();

/** Pure: the key range [start, end] for a counter value (>= ~25 keys back, moves every 25). */
export function windowForCounter(counter) {
  const c = Math.max(1, Math.min(999, Math.floor(Number(counter)) || 1));
  const blockStart = Math.max(1, Math.floor((c - 1) / WINDOW_BLOCK) * WINDOW_BLOCK - 24);
  // +54: the counter tops out at blockStart+49 before the window moves; 5 keys of slack.
  return [pad3(blockStart), pad3(Math.min(999, blockStart + 54))];
}

/** Pure: a snapshot value as a Map of present rows only (never a delete). */
export function rowsFromSnapshot(val) {
  const m = new Map();
  if (val && typeof val === "object") {
    for (const [k, v] of Object.entries(val)) if (v && typeof v === "object") m.set(k, v);
  }
  return m;
}

/**
 * Pure watchdog step: bounce when the listener has said nothing for WATCHDOG_MS
 * since it was (re)opened, the line claims to be up and the page is visible.
 */
export function watchdogShouldBounce({ openedAt, lastSnapAt, nowMs, connected, visible }) {
  if (openedAt == null || !connected || !visible) return false;
  if (lastSnapAt != null && lastSnapAt >= openedAt) return false;
  return nowMs - openedAt >= WATCHDOG_MS;
}

/** Live rows (Map key → order) of the newest-orders window while `enabled`. */
export function useNewestOrdersWindow(enabled) {
  const [rows, setRows] = useState(EMPTY);
  const [counter, setCounter] = useState(null);
  const [tick, setTick] = useState(0);
  const tries = useRef(0);
  const win = counter == null ? null : windowForCounter(counter).join("|");

  // Switched off: drop the rows, so a later re-enable never lays old ones over the copy.
  useEffect(() => { if (!enabled) setRows(EMPTY); }, [enabled]);

  // The counter node: tiny, live, retried on error.
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null; let unsub = null; let n = 0; let stopped = false;
    const open = () => {
      unsub = onValue(ref(database, ORDER_COUNTER_PATH),
        (snap) => { n = 0; const c = snap.val()?.counter; if (c != null) setCounter(Number(c)); },
        () => { unsub = null; if (!stopped) { timer = setTimeout(open, listenerRetryDelay(n)); n += 1; } });
    };
    open();
    return () => { stopped = true; if (timer) clearTimeout(timer); if (unsub) unsub(); };
  }, [enabled]);

  // The key-range window itself, with its retry and watchdog.
  useEffect(() => {
    if (!enabled || !win) return undefined;
    const [start, end] = win.split("|");
    let unsub = null; let timer = null; let stopped = false;
    let openedAt = Date.now(); let lastSnapAt = null;
    const dog = setInterval(() => {
      const connected = typeof navigator === "undefined" || navigator.onLine !== false;
      const visible = typeof document === "undefined" || document.visibilityState !== "hidden";
      if (watchdogShouldBounce({ openedAt, lastSnapAt, nowMs: Date.now(), connected, visible })) {
        if (bounceSocket()) openedAt = Date.now();   // give the reopened line a fresh 20 s
      }
    }, 5000);
    unsub = onValue(query(ref(database, "orders"), orderByKey(), startAt(start), endAt(end)),
      (snap) => { tries.current = 0; lastSnapAt = Date.now(); setRows(rowsFromSnapshot(snap.val())); },
      (err) => {
        // A shop-pinned account is refused: the hub queue is for hub staff, give up quietly.
        unsub = null;
        if (stopped || err?.code === "PERMISSION_DENIED" || /permission/i.test(err?.message || "")) { setRows(EMPTY); return; }
        timer = setTimeout(() => setTick((t) => t + 1), listenerRetryDelay(tries.current));
        tries.current += 1;      // last rows stay on screen meanwhile
      });
    return () => { stopped = true; clearInterval(dog); if (timer) clearTimeout(timer); if (unsub) unsub(); };
  }, [enabled, win, tick]);

  return enabled ? rows : EMPTY;
}
