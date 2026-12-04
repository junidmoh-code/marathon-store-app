// ─── SHARED /insights_log SUBSCRIPTION — the lifecycle, without React ────────
// Extracted from the provider so the three properties that actually matter can
// be unit-tested against a MOCKED SDK rather than inferred from a running app:
//
//   1. ONE open subscription no matter how many consumers retain it.
//   2. LAZY — nothing opens until the first retain().
//   3. RELEASED — closed `releaseDelayMs` after the last release(), and the
//      cached 18.73 MB dropped with it, so a tablet that has navigated away does
//      not hold it on the heap. The delay is what keeps ordinary navigation free.
//
// `open(onData)` is injected: the provider passes the real firebase onValue, the
// tests pass a counter. Timers are injected for the same reason.

import { createRefCountedStore } from "../data/refCountedStore";

export const EMPTY = Object.freeze([]);

// The lifecycle itself now lives in src/data/refCountedStore.js, shared with
// every other session store; this is that store with the log's one rule — an
// empty answer is the one frozen EMPTY, so consumers keep reference equality.
export function createInsightsLogStore({
  open,
  releaseDelayMs = 5 * 60 * 1000,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  return createRefCountedStore({
    open,
    initial: EMPTY,
    normalize: (data) => (data && data.length ? data : EMPTY),
    releaseDelayMs,
    setTimeoutFn,
    clearTimeoutFn,
  });
}
