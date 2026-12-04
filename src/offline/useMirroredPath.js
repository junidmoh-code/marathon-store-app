// ─── OFFLINE MIRROR — the drop-in for a live read ────────────────────────────
//
// `useMirroredPath(path, enabled)` answers with the same three-state shape
// useStock.js's `usePathState` already returns — { value, settled, error } —
// and the same `value` a live onValue would have handed over. A caller cannot
// tell which it got, which is the point: the constraint on this work is that
// every screen displays exactly what it displays today.
//
// ── IT FALLS BACK, ALWAYS ───────────────────────────────────────────────────
//
// The mirror answers only when all three of these hold: the flag is on, this
// device has finished its setup download, and the leg covering `path` is
// USABLE (health.js — a health record backed by rows actually in the store,
// never `count() > 0`). Otherwise the caller gets a live subscription, exactly
// as before. There is no state of this app in which a screen has no data
// source; the mirror is an alternative source, never a gate.
//
// ── WHY useSyncExternalStore ────────────────────────────────────────────────
//
// A screen reading from IndexedDB has no onValue to wake it. mirrorSignal.js
// bumps a version per leg when the change feed applies a page, and this
// subscribes to the versions of the legs it reads — only those, because a
// global counter would re-read /insights_log's 112,968 rows every time an
// order changed.

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { legFor } from "./localReads";
import { subscribeMirror, versionKey } from "./mirrorSignal";
import { isLegServing, subscribeServing, servingKeyFor } from "./serving";
import { servingName, validScopeValue } from "./legScope";
import { mirroredPathStore, mirrorVerdict, PENDING, FALLBACK, UNKNOWN_RETRY_MS } from "./mirroredPathStores";

// The verdicts, the "could not ask" retry and the read itself live in
// mirroredPathStores.js since 2 Dec 2026 — ONE shared, ref-counted store per
// path, so a screen that mounts finds the answer already there. Re-exported
// because callers and tests import them from here.
export { mirrorVerdict, UNKNOWN_RETRY_MS };

/** The yes/no form, for callers that only need to know "may I read it now". */
export async function mirrorCanAnswer(path) {
  return (await mirrorVerdict(path)) === "yes";
}

const noSubscribe = () => () => {};
const pendingSnapshot = () => PENDING;

// `scope` — the ONE child value this caller is about to filter the node by
// (useOrders(shop): the shop). A shop-bound tablet holds only its own shop's
// part of /orders, published as `orders@<shop>` (legScope.js); a caller that
// names that same shop may read it, and is handed exactly the rows its live
// query would have returned. A caller that names no scope, or another shop,
// is not — it gets FALLBACK and reads live, as it always did on that tablet.
export function useMirroredPath(path, enabled = true, { scope = null } = {}) {
  const legName = useMemo(() => (path ? legFor(path)?.leg?.name ?? null : null), [path]);
  const scopedName = legName && validScopeValue(scope) ? servingName(legName, scope) : null;
  const legs = useMemo(
    () => (legName ? [legName, ...(scopedName ? [scopedName] : [])] : []),
    [legName, scopedName],
  );

  // The SYNCHRONOUS hint — see serving.js. This is what makes the first render
  // able to decide without paying for a whole-node subscription it is about to
  // close again.
  const servingHint = useSyncExternalStore(
    subscribeServing,
    () => servingKeyFor(legs),
    () => servingKeyFor(legs),
  );
  void servingHint;
  const expectMirror = !!path && !!legName && enabled
    && (isLegServing(legName) || (!!scopedName && isLegServing(scopedName)));

  // ── THE ANSWER LIVES IN THE PATH'S SHARED STORE, NOT IN THIS HOOK ─────────
  //
  // The store is keyed by the path, so a render for a new path can never be
  // handed the previous path's rows; and it is only consulted while this
  // device is expected to serve the path locally, so a render whose decision
  // has changed (auth restored, the kill switch) is never handed an answer
  // made under the old one — it gets FALLBACK or PENDING by the line below,
  // on that very render.
  //
  // What the store adds is that the answer OUTLIVES this component. A screen
  // that mounts while another reader has the path open — or within the hold
  // after the last one left — reads the answer here, on its first render,
  // with no pending frame and no rebuild from IndexedDB.
  // One store per PATH, whichever name the copy is served under: a device
  // holds the whole node or one shop's part, never both (serving.oneNamePerLeg
  // enforces it), so there is exactly one answer a path's store can hold.
  const store = expectMirror ? mirroredPathStore(path) : null;
  const answer = useSyncExternalStore(
    store ? store.subscribe : noSubscribe,
    store ? store.getSnapshot : pendingSnapshot,
    store ? store.getSnapshot : pendingSnapshot,
  );
  useEffect(() => {
    if (!store) return undefined;
    store.retain();
    return () => store.release();
  }, [store]);

  return expectMirror ? answer : FALLBACK;
}

/**
 * "Is this leg serving, and has it moved?" — WITHOUT reading it.
 *
 * The two windowed readers (App.jsx's useInsightsLogRecentDays and
 * useClothingSoldMovements) called useMirroredPath on the WHOLE node just to
 * get a change token, which rebuilt all 112,968 /insights_log rows or all
 * 90,922 /stock_movements rows in memory — on mount and on every pass that
 * moved the leg — and then threw the value away and did a second, ranged read.
 * On a tablet that is a heap risk, not merely slow, and it is the exact cost
 * the ranged local read was added to avoid. (Fable-vs-spec review, PR #618.)
 *
 * This is what those two actually need: the synchronous serving hint and a
 * version that changes when the feed moves the leg. It reads nothing.
 */
export function useMirrorLeg(legName, enabled = true) {
  const legs = useMemo(() => (legName ? [legName] : []), [legName]);

  const version = useSyncExternalStore(
    subscribeMirror,
    () => versionKey(legs),
    () => versionKey(legs),
  );
  const servingHint = useSyncExternalStore(
    subscribeServing,
    () => servingKeyFor(legs),
    () => servingKeyFor(legs),
  );
  void servingHint;

  const serving = !!legName && enabled && isLegServing(legName);
  return { serving, version };
}
