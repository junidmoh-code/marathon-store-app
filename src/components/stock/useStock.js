// ─── STOCK READ HOOKS ─────────────────────────────────────────────────────────
// Live onValue subscriptions for the stock paths, mirroring the useProducts/
// useOrders pattern in App.jsx. Each effect gates on auth readiness because RTDB
// rules require auth != null — a listener registered before sign-in is rejected
// and does NOT auto-retry on permission errors.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ref, onValue, query, orderByKey, orderByChild, equalTo, startAt, limitToLast } from "firebase/database";
import { onAuthStateChanged } from "firebase/auth";
import { database, auth } from "../../firebase";
import { useMirroredPath } from "../../offline/useMirroredPath";
import { subscribeLivePath, subscribeLiveQuery, peekLive } from "../../utils/sharedLiveRead";
import { REFILL_REQUESTS_PATH, refillLiveKeys, mergeRefillAnswers } from "./refillRequestsLive";
import { serverNowMs } from "../../utils/serverTime";
import { decodeSizeKey } from "../../utils/sizeKey";
import { STOCK_HOLD_ROOT } from "../../config/stockHold";
import { DISPLAY_SLOTS_ROOT } from "./displaySlots";
import { DISPLAY_ROWS_ROOT } from "./displayRowCore";
import { HIDDEN_ROOT } from "./hiddenProductsCore";
import { currentNetwork, onNetworkChange } from "../../utils/networkStore";
import { engineConfigView } from "./policyTemplate";

function useAuthReady() {
  const [ready, setReady] = useState(() => !!auth.currentUser);
  useEffect(() => onAuthStateChanged(auth, (u) => setReady(!!u)), []);
  return ready;
}

// ─── THE OFFLINE MIRROR ENTERS HERE ──────────────────────────────────────────
//
// usePath and usePathState are the chokepoint for /stock, /stock_movements,
// /refill_requests, /transfers, /locations and the /settings display nodes —
// most of the megabytes this app reads. When this device is serving those from
// its local copy, the live subscription below is NEVER OPENED: skipping it is
// the whole saving, and opening it "just for a moment" while the local read
// resolves would pay the full node every time.
//
// That decision has to be made synchronously, on the first render, which is
// what the serving hint in src/offline/serving.js is for. The mirror hook
// returns one of three verdicts and this reads them literally:
//
//   "mirror"    serve the local value; open nothing.
//   "pending"   the local copy is expected to answer and has not yet. Open
//               nothing, and report `settled: false` — which is exactly what a
//               live read reports before its first snapshot, so a caller that
//               gates on `settled` behaves identically.
//   "fallback"  the mirror cannot answer. Subscribe, exactly as before.
//
// With the flag off, `verdict` is always "fallback" and every line below runs
// as it did before this change.

// Generic single-path live read. Returns the raw snapshot value (object or null).
function usePath(path, enabled = true) {
  return usePathState(path, enabled).value;
}

// usePath, but reporting the THREE states RTDB's null conflates. `snap.val()` is
// null for an empty or missing node, the initial state is null, and a DENIED read
// leaves it null too (the error path only warns) — so a bare null cannot tell
// "not answered yet" from "answered with nothing" from "could not read".
//
// That ambiguity is only harmless while a null is treated the same way in all
// three cases. It stops being harmless the moment a screen GATES on the read:
// gating on `value != null` turns an empty node or a permission error into a
// permanent "still loading", with no error surfaced and no way out.
//
//   settled — the listener has answered at least once (or failed). Use THIS to
//             gate, never `value != null`.
//   error   — the read failed. Callers must degrade rather than block: an
//             unreadable node means "this input is unknown", not "stop".
// How long a cancelled narrow query waits before it is asked again.
export const NARROW_RETRY_MS = [2000, 10_000, 30_000, 60_000];
const narrowNames = (n) => Object.keys(n).filter((k) => k !== "merge" && k !== "onlyNarrow");
const UNSETTLED = Object.freeze({ value: null, settled: false, error: false });

export function usePathState(path, enabled = true, narrowLive = null) {
  const authReady = useAuthReady();
  const mirrored = useMirroredPath(path, enabled && authReady);
  const live = mirrored.verdict === "fallback";
  const narrowLiveKey = narrowLive ? Object.values(narrowLive).map((x) => x.key || "").join("|") : "";
  // Tagged with the path it answers for, so a render for a new path is never
  // handed the old path's snapshot before the effect below has reset it.
  // COMING BACK IS NOT A LOAD (S161 round three): when the shared listener is still open, its value is in the FIRST
  // render. Before, a returning screen drew itself empty and then again with the same value.
  const drawn = useRef(null);
  const [state, setState] = useState(() => {
    if (authReady && enabled && live && path && narrowLive) {
      const names = narrowNames(narrowLive), snaps = {}, got = {};
      for (const n of names) { snaps[n] = peekLive(narrowLive[n].key); if (!snaps[n]) return { path, answer: UNSETTLED }; }
      for (const n of names) got[n] = snaps[n].val() || {};
      drawn.current = { snaps, got };
      return { path, answer: { value: narrowLive.merge(got), settled: true, error: false } };
    }
    const snap = authReady && enabled && live && path ? peekLive(path) : null;
    drawn.current = snap;
    return { path, answer: snap ? { value: snap.val(), settled: true, error: false } : UNSETTLED };
  });
  useEffect(() => {
    // `live` is a DEPENDENCY, not an early return: a device that falls back
    // after the local copy turns out to be unusable must then open the read it
    // skipped, and a device whose setup finishes mid-session must close the
    // one it opened.
    if (!authReady || !enabled || !path || !live) {
      setState({ path, answer: UNSETTLED });
      return;
    }
    // ONE listener per path for the whole app, kept across a screen switch
    // (utils/sharedLiveRead.js): leaving a screen and opening the next one
    // that reads this node no longer downloads the node again.
    let narrowFirst = narrowLive ? drawn.current : null;
    const first = narrowLive ? null : drawn.current;
    drawn.current = null;
    // Gone, or changed, between that first render and now (a sign-out, say): not to be shown as an answer.
    if ((first && peekLive(path) !== first)
      || (narrowFirst && narrowNames(narrowLive).some((n) => peekLive(narrowLive[n].key) !== narrowFirst.snaps[n]))) {
      narrowFirst = null;
      setState({ path, answer: UNSETTLED });
    }
    // The very snapshot already on screen: kept, not drawn again.
    const already = (name, snap, got) => { if (!narrowFirst || narrowFirst.snaps[name] !== snap) return false; got[name] = narrowFirst.got[name]; delete narrowFirst.snaps[name]; return true; };
    const openWhole = () => subscribeLivePath(
      path,
      (snap) => { if (snap !== first) setState({ path, answer: { value: snap.val(), settled: true, error: false } }); },
      (err) => {
        console.warn(`Stock read error on /${path}:`, err);
        setState({ path, answer: { value: null, settled: true, error: true } });
      },
    );
    // A caller that can say what it shows (S125: the Refill queue) is handed
    // the narrow queries instead of the whole node. If any of them fails, the
    // whole-node subscription below takes over — exactly the read this
    // replaced, so a dropped index can never blank the screen.
    let unsub;
    if (narrowLive) {
      const subs = [];
      const got = {};
      let fellBack = false;
      // NEVER THE WHOLE NODE (Missing Products / Missing Footwear, S147): a
      // cancelled query is asked again, small, for as long as the screen is
      // open. What was last known stays on screen meanwhile; if the second ask
      // is cancelled too, the read is reported as failed (with those rows, never
      // as an empty queue), and it still comes back by itself.
      if (narrowLive.onlyNarrow) {
        const names = Object.keys(narrowLive).filter((n) => n !== "merge" && n !== "onlyNarrow");
        const stops = {};
        const timers = {};
        const failed = {};
        let closed = false;
        const open = (name) => {
          const { key, make } = narrowLive[name];
          let dead = false;
          const stop = subscribeLiveQuery(key, make, (snap) => {
            if (closed || dead) return;
            failed[name] = 0;
            if (already(name, snap, got)) return;
            got[name] = snap.val() || {};
            if (names.every((n) => n in got && !failed[n])) {
              setState({ path, answer: { value: narrowLive.merge(got), settled: true, error: false } });
            }
          }, (err) => {
            if (closed || dead) return;
            dead = true;
            failed[name] = (failed[name] || 0) + 1;
            console.warn(`Narrow read failed on /${path}; asking for it again:`, err);
            if (failed[name] > 1) {
              const known = names.every((n) => n in got) ? narrowLive.merge(got) : null;
              setState({ path, answer: { value: known, settled: true, error: true } });
            }
            timers[name] = setTimeout(() => { stops[name]?.(); open(name); }, NARROW_RETRY_MS[Math.min(failed[name], NARROW_RETRY_MS.length) - 1]);
          });
          stops[name] = stop;
        };
        for (const name of names) open(name);
        return () => {
          closed = true;
          for (const name of names) { clearTimeout(timers[name]); stops[name]?.(); }
        };
      }
      const fallBack = (err) => {
        if (fellBack) return;
        fellBack = true;
        console.warn(`Narrow read failed on /${path}; reading the whole node:`, err);
        subs.forEach((u) => u());
        unsub = openWhole();
      };
      const names = Object.keys(narrowLive).filter((n) => n !== "merge");
      for (const name of names) {
        if (fellBack) break;   // a synchronous error already switched to the whole node: open nothing more
        const { key, make } = narrowLive[name];
        subs.push(subscribeLiveQuery(key, make, (snap) => {
          if (fellBack || already(name, snap, got)) return;
          got[name] = snap.val() || {};
          if (names.every((n) => n in got)) {
            setState({ path, answer: { value: narrowLive.merge(got), settled: true, error: false } });
          }
        }, fallBack));
      }
      return () => { subs.forEach((u) => u()); if (fellBack) unsub(); };   // both idempotent
    }
    unsub = openWhole();
    return () => unsub();
    // narrowLive is rebuilt every render; its keys name it completely.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, enabled, path, live, narrowLiveKey]);
  // "pending" reports settled:false — the same thing a live read reports
  // before its first snapshot — so every caller that gates on `settled`
  // behaves identically whichever source it is on.
  const liveAnswer = state.path === path ? state.answer : UNSETTLED;
  const answer = live ? liveAnswer : mirrored;

  // ── A SOURCE SWITCH IS NOT AN EMPTY NODE ──────────────────────────────────
  //
  // The mirror going unusable, the kill switch going off, a device's setup
  // finishing mid-session: each moves this path from one source to the other,
  // and the new source has not answered yet. Handing that unanswered state to
  // the screen blanked every refill, fulfil and transfer list for the length
  // of the switch (21 Sep 2026). What was last KNOWN about this same path is
  // kept on screen until the new source answers — the same thing a live
  // onValue does between two snapshots. A different path, a disabled read or
  // a signed-out device holds nothing.
  //
  // The hold is WRITTEN only once a render has committed (the layout effect),
  // never during render: a render React starts and then discards must not
  // leave behind an answer the screen never showed. (Sonnet architect review.)
  const heldRef = useRef(null);
  const active = authReady && enabled && !!path;
  useLayoutEffect(() => {
    if (!active) heldRef.current = null;
    else if (answer.settled) heldRef.current = { path, answer };
  });
  if (!active || answer.settled) return answer;
  if (heldRef.current && heldRef.current.path === path) return heldRef.current.answer;
  return answer;
}

// /locations -> { id: {label,kind,sellable,active} } (object map, as stored).
export function useLocations() {
  return usePath("locations") || {};
}

// Decode the size-level keys of a { productId: { sizeKey: cell } } map back to raw
// sizes, so callers index by the real size ("5.5"), not the stored encoded key
// ("5_5"). The write side (applyMovement) encodes; this is the matching decode so
// every display consumer keeps working unchanged.
function decodeByProduct(byProduct) {
  const out = {};
  for (const pid of Object.keys(byProduct || {})) {
    const bySize = byProduct[pid] || {};
    const dec = {};
    for (const k of Object.keys(bySize)) dec[decodeSizeKey(k)] = bySize[k];
    out[pid] = dec;
  }
  return out;
}

// /stock -> nested { loc: { productId: { size: cell } } } with size keys DECODED to
// raw sizes. Optionally scope to a single location to keep the payload small.
export function useStockCells(locationId) {
  const path = locationId ? `stock/${locationId}` : "stock";
  const val = usePath(path);
  return useMemo(() => {
    if (!val) return {};
    if (locationId) return decodeByProduct(val);                 // { pid: { size: cell } }
    const out = {};                                             // { loc: { pid: { size: cell } } }
    for (const loc of Object.keys(val)) out[loc] = decodeByProduct(val[loc]);
    return out;
  }, [val, locationId]);
}

// useStockCells with the settled/error states a GATING caller needs. The shop
// ordering grid greys out sneaker sizes Hub 1 has none of — and MUST NOT grey
// anything while the subtree is still loading (an unsettled {} would X every
// size of every product for the first paint), so the gate keys on `settled`.
export function useStockCellsState(locationId) {
  const st = usePathState(locationId ? `stock/${locationId}` : null);
  const cells = useMemo(() => {
    if (!st.value || !locationId) return {};
    return decodeByProduct(st.value);
  }, [st.value, locationId]);
  return { cells, settled: st.settled, error: st.error };
}

// /settings/displaySlots → { store: { productId: slot } } — the live display
// register (one slot per product per store; displaySlots.js is the writer).
// Measured 2026-08-26: the whole node is ~60 KB, against the ~474 KB
// stock/hub1 subtree the same screen already streams — the display-pair
// marker cannot be derived from the stock cells (they carry no display fact,
// and writing one in would mean a second bookkeeping path over a
// rules-validated node), so this one extra listener is the cost, stated and
// accepted. `enabled=false` skips the subscription entirely (Pine devices).
export function useDisplaySlots(enabled = true) {
  return usePath(DISPLAY_SLOTS_ROOT, enabled);
}

// The same node WITH its readiness. A consumer that only marks a tile can
// treat "not loaded yet" as "no displays" — the marker simply appears a moment
// later. A consumer that RECOMMENDS a size cannot: an empty display map before
// the subscription answers is indistinguishable from a real absence, and the
// display-only exclusion then fails OPEN exactly when its evidence is missing
// (independent review, 2026-09-06). Those callers need the flag.
export function useDisplaySlotsState(enabled = true) {
  return usePathState(DISPLAY_SLOTS_ROOT, enabled);
}

// /settings/displayRows → { store: { productId: { rowId: row } } } — the
// DISPLAY ROW LEDGER (displayRowCore.js / displayRowStore.js are the writers).
//
// This is the node the two display cleanup tabs judge, and it is deliberately
// read WHOLE, exactly as /settings/displaySlots is. Same shape, same scale
// class: one record per display that has ever stood on a wall, three stores,
// ~500 live rows plus their closed history. It is not a /stock-sized node and
// it never becomes one — a closed row is small and a wall holds what a wall
// holds.
//
// `enabled=false` skips the subscription entirely, so nothing streams until an
// admin actually opens one of the two tabs.
export function useDisplayRows(enabled = true) {
  return usePath(DISPLAY_ROWS_ROOT, enabled);
}

// The same node WITH its readiness. The duplicate tab needs it: "no rows yet"
// and "the subscription has not answered" look identical in an empty object,
// and a screen that offers a CLOSE button must never offer one on the strength
// of data it has not actually received.
export function useDisplayRowsState(enabled = true) {
  return usePathState(DISPLAY_ROWS_ROOT, enabled);
}

// /settings/hubSneakerCount/register/{hub} → { "pid__sizeKey": row } — the
// display REGISTER: every registered display's size (qty, style code), but no
// store and never decremented (write-only-upward history; hubCleanupStore.js
// is the writer).
//
// THE ASSISTANT SIZE GRID MUST NEVER READ THIS. It did until 2026-09-07, as a
// second source beside the display slots, and that is exactly what made one
// display draw two markers: the key carries the size, so a display that
// changes size leaves its old row behind forever and nothing can clear it
// (docs/display-marker-findings.md). The marker's one source is
// /settings/displaySlots — useDisplaySlotsState above.
//
// The two callers left are the ones the register is actually FOR: the Display
// Registration card's own list, and offShelf.js's hub-count evidence. There is
// deliberately no "…State" variant any more — the readiness flag existed only
// for the marker lane that no longer reads this node.
export function useDisplayRegister(hub, enabled = true) {
  return usePath(hub ? `settings/hubSneakerCount/register/${hub}` : null, enabled);
}

// /stock_movements -> array sorted newest-first. Optionally filter by productId.
export function useMovements(productId) {
  const val = usePath("stock_movements");
  const arr = val
    ? Object.entries(val).map(([id, m]) => ({ id, ...m }))
    : [];
  const filtered = productId ? arr.filter(m => m.productId === productId) : arr;
  return filtered.sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")));
}

// /config/transit → { enabled, updatedAt, updatedBy } — the transit-lane kill
// switch (admin toggle on the In Transit screen). ABSENT node = ON: the flag
// exists to pause the feature during rollout (printer/training/display-card
// work), so only an explicit enabled:false switches sends back to instant.
// Receiving already-dispatched transfers is NEVER gated by this flag.
export function useTransitConfig() {
  return usePath("config/transit");
}

export function useTransfers(status) {
  const val = usePath("transfers");
  const arr = val ? Object.entries(val).map(([id, t]) => ({ id, ...t })) : [];
  return status ? arr.filter(t => t.status === status) : arr;
}

// The narrow queries a device the mirror is NOT serving opens instead of the
// whole node (see refillRequestsLive.js). Built from the server clock once per
// SA day so the listener keys are stable between renders.
//
// OFF under the test runner, as the listener hold is (utils/sharedLiveRead.js
// holdsInMode): the chokepoint tests use this hook as their sample whole-node
// read. The narrow read has its own tests, which switch it on.
export const narrowRefillInMode = (mode) => mode !== "test";
let narrowRefill = narrowRefillInMode(import.meta.env && import.meta.env.MODE);
export function _setNarrowRefillForTests(on) { narrowRefill = !!on; }
function refillNarrowLive({ onlyNarrow = false } = {}) {
  if (!narrowRefill) return null;
  const k = refillLiveKeys(serverNowMs());
  const q = (fn) => () => query(ref(database, REFILL_REQUESTS_PATH), orderByChild("resolvedAt"), fn);
  return {
    open: { key: k.open, make: q(equalTo(null)) },
    recent: { key: k.recent, make: q(startAt(k.from)) },
    merge: (got) => mergeRefillAnswers(got.open, got.recent),
    ...(onlyNarrow ? { onlyNarrow: true } : {}),
  };
}

// The same narrow read, as the {value, settled, error} state a screen gates on
// (Missing Products). Open + recent only, never the whole node when the mirror
// is not serving the leg (S125, 20 Dec 2026).
export function useRefillRequestsState() {
  return usePathState("refill_requests", true, refillNarrowLive({ onlyNarrow: true }));
}

// `onlyNarrow`: never fall back to the whole node (Missing Footwear). Every
// other screen keeps the fallback it had.
export function useRefillRequests(status, { onlyNarrow = false } = {}) {
  const val = usePathState("refill_requests", true, refillNarrowLive({ onlyNarrow })).value;
  const arr = val ? Object.entries(val).map(([id, r]) => ({ id, ...r })) : [];
  return status ? arr.filter(r => r.status === status) : arr;
}

export function useStockAlerts() {
  const val = usePath("stock_alerts");
  return val ? Object.entries(val).map(([id, a]) => ({ id, ...a })) : [];
}

// ── Refill-engine reads (Health tab) ─────────────────────────────────────────
// All four nodes are written by the refillHealthScan Cloud Function only; the
// app reads them for the exception dashboard. Shapes: see functions/refill-scan.cjs.

// /stock_exceptions/latest → { computedAt, runId, belowTarget:{count,items}, ... }
export function useStockExceptions() {
  return usePath("stock_exceptions/latest");
}

// /stock_exceptions/strandedTransit → { computedAt, released, refusals:[…],
// pending:[…], failures:[…] } — written hourly by strandedTransitSweep
// (functions/lib/transit-sweep.cjs). A small node: only the lines the sweep
// could not land on its own, each with the one reason a human must decide.
export function useStrandedTransit() {
  // With readiness: "the sweep has not run" and "not loaded yet" must not
  // both render as a green zero (CodeRabbit, PR #602).
  return usePathState("stock_exceptions/strandedTransit");
}

// /stock_confidence → { computedAt, byLocation: { loc: { pid: {score,factors} } } }
export function useStockConfidence() {
  return usePath("stock_confidence");
}

// /refill_engine/shadow → { dest: { pid: { sizeKey: {qty,source,priority,...} } } }
export function useEngineShadow() {
  return usePath("refill_engine/shadow");
}

// /refill_engine/open → { dest: { pid: { sizeKey: {refillId,orderId,qty,...} } } }
// The engine's LIVE open-intent locks — what it has already created and is
// waiting on (R### orders in the warehouse queue / Source requests).
export function useEngineOpen() {
  return usePath("refill_engine/open");
}

// /refill_engine/runs → last runs, newest first (keys are time-sortable).
export function useEngineRuns(limit = 8) {
  const val = usePath("refill_engine/runs");
  const arr = val ? Object.entries(val).map(([id, r]) => ({ id, ...r })) : [];
  return arr.sort((a, b) => b.id.localeCompare(a.id)).slice(0, limit);
}

// The network registry the app already holds (utils/networkStore — fed by the
// one /network subscription in useNetwork). No listener of its own: this only
// re-renders when that store changes. The seed until /network answers.
function useCurrentNetwork() {
  return useSyncExternalStore(onNetworkChange, currentNetwork, currentNetwork);
}

// /config/refillEngine → { enabled, mode, routes, ... } AS THE ENGINE RESOLVES
// IT: with the policy template applied for the locations the engine plans
// (policyTemplate.engineConfigView) — a live location with no numbers of its
// own reads its template's, exactly as the scan does. This is the single point
// every stock screen loads the config through, so the target mirrors
// (seatingCore, armingCore, solvePlan, excess, No Target…) resolve from the
// same numbers the engine does without knowing templates exist. (Only
// seatingCore's resolver is pinned against the engine with a template in play
// — policyTemplate.parity.test.js.) With no live follower (Section 2
// only; the seed registry) it is the stored node itself, the same object.
//
// READ-ONLY VIEW — never write what this returns to /config/refillEngine (see
// policyTemplate.js). The stored node is `raw` on useEngineConfigState().
export function useEngineConfig() {
  const raw = usePath("config/refillEngine");
  const network = useCurrentNetwork();
  return useMemo(() => engineConfigView(raw, network), [raw, network]);
}


// The same node, reporting the three states a bare null conflates. A screen that
// RESOLVES TARGETS from this config must gate on `settled`: every arming answer
// is a function of the category policy, so rendering before the first snapshot
// arrives produces a confident "armed nowhere" — which on the Arming tab is a
// clean, wrong verdict on the exact defect it exists to surface. See
// usePathState's own note on why `value != null` is not the gate.
// `value` is the templated view (as useEngineConfig); `raw` is the stored node.
export function useEngineConfigState() {
  const state = usePathState("config/refillEngine");
  const network = useCurrentNetwork();
  return useMemo(() => ({ ...state, value: engineConfigView(state.value, network), raw: state.value }), [state, network]);
}

// /settings/stockHold/config → { enabled, delegates, ... } — the central→hub
// held-credit switch (absent/false = OFF = today's instant behaviour). Paths
// derive from STOCK_HOLD_ROOT so these subscriptions can never drift from the
// writers in stockHoldStore.js (CodeRabbit, PR #347).
export function useStockHoldConfig() {
  return usePath(`${STOCK_HOLD_ROOT}/config`);
}

// /settings/stockHold/held → { dest: { lineId: line } } — credits parked in
// transit awaiting the owner's release. Readers that reason about "stock on
// its way" (MoveExcess netting, Missing Sneakers) treat these as inbound.
export function useStockHeld() {
  return usePath(`${STOCK_HOLD_ROOT}/held`);
}

// /stock_targets/{loc} → { pid: { sizeKey: {target,minQty,...} } } (encoded keys).
export function useStockTargets(locationId) {
  return usePath(locationId ? `stock_targets/${locationId}` : "stock_targets");
}

// The same read, with the loaded/failed states a GATING caller needs. Missing
// Products gates Solve on it (an explicit row is the only target a one-size
// product can hold), and gating on the bare value would have greyed every
// clothing Solve — sized ones included — behind a permanent "still loading"
// whenever /stock_targets was empty or unreadable.
export function useStockTargetsState(locationId) {
  return usePathState(locationId ? `stock_targets/${locationId}` : "stock_targets");
}

// /stock_targets_decisions → { loc: { pid: {decision,decidedAt} } } — postpone
// decisions from the Decision Queue (keep / snooze / until_change); the engine
// skips products while a decision is active.
export function useTargetDecisions() {
  return usePath("stock_targets_decisions");
}

// /refill_engine/retryState → { dest: { pid: { sizeKey: {retryCount,lastRejectedAt,nextRetryAt,lastRejectionReason,source} } } }
// Rejected refill requests the engine will retry automatically every 24h.
export function useRetryState() {
  return usePath("refill_engine/retryState");
}

// /refill_engine/refusalWriteoffs — what the scan erased after a location
// refused a size on two different days (functions/lib/refusal-writeoff.cjs).
// Super-admin only: callers pass enabled=false for everyone else, so the read
// is never even opened. Bounded: the newest 200 by key (keys are ordered by
// the run's last refusal), never the whole node.
export const REFUSAL_WRITEOFFS_PATH = "refill_engine/refusalWriteoffs";
export function useRefusalWriteoffs(enabled) {
  const authReady = useAuthReady();
  const [state, setState] = useState({ value: null, settled: false, error: false });
  useEffect(() => {
    if (!enabled || !authReady) return undefined;
    const q = query(ref(database, REFUSAL_WRITEOFFS_PATH), orderByKey(), limitToLast(200));
    return onValue(q,
      (snap) => setState({ value: snap.val() || {}, settled: true, error: false }),
      () => setState({ value: null, settled: true, error: true }));
  }, [enabled, authReady]);
  return state;
}

// /refill_engine/refusalWriteoffDigestStatus — ONE small node: how the last
// daily digest email went (functions/lib/writeoff-digest.cjs confirmDelivery).
// Super-admin only, like the write-offs themselves.
export const REFUSAL_DIGEST_STATUS_PATH = "refill_engine/refusalWriteoffDigestStatus";
export function useRefusalWriteoffDigestStatus(enabled) {
  const authReady = useAuthReady();
  const [state, setState] = useState({ value: null, settled: false, error: false });
  useEffect(() => {
    if (!enabled || !authReady) return undefined;
    return onValue(ref(database, REFUSAL_DIGEST_STATUS_PATH),
      (snap) => setState({ value: snap.val(), settled: true, error: false }),
      () => setState({ value: null, settled: true, error: true }));
  }, [enabled, authReady]);
  return state;
}

// /settings/missingProductsHidden → { pid: {at,by,reason?} } — the Missing
// Products VIEW filter (who hid what, when; hiddenProductsCore.js). Its own
// small node, so this subscription costs the node's size (~90 B/entry), never
// a whole-tree read. Null (unloaded, empty, or unreadable) fails OPEN — the
// partition treats it as "nothing hidden", because a discretion filter that
// cannot load must never hide real work. Path derives from HIDDEN_ROOT so the
// read can never drift from the writers.
export function useHiddenMissingProducts() {
  return usePath(HIDDEN_ROOT);
}

