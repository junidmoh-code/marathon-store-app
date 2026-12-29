// ─── DISPLAY CHECKS — TODAY FEED DATA HOOKS (PR 5, read-only) ─────────────────
// A store the rules do not let this account listen to is read through the server
// instead (useRemoteFeed, below). Otherwise: two live RTDB subscriptions per
// store, both auth-gated and both quiet on the pre-rules permission-denied state
// (the displayChecks* paths still have no database.rules.json entry while the
// module is dark — a denied read is expected, not a crash). Mirrors the layby
// module's useKeyedNode pattern (src/components/layby/useLayby.js).
//
//   • active index   /displayChecks_active/{store}     held + open + tombstones
//   • today day node /displayChecks/{store}/{saDate}   completed archive
//
// This hook returns the RAW arrays + a `ready` flag; the pure reducer
// (feedModel.deriveFeed) turns them into the three sections. NOTHING here writes
// — confirmation (the write path) is PR 7.

import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../../firebase";
import { subscribeLivePath } from "../../utils/sharedLiveRead";
import { saDateString } from "../../utils/serverTime";
import { fetchRemoteFeed, heldFeed, feedLists, REMOTE_REFRESH_MS } from "./remoteFeed";

// Local mirror of App.jsx's useAuthReady — RTDB rejects reads before sign-in and
// will not auto-retry on a permission error, so every listener gates on this.
function useAuthReady() {
  const [ready, setReady] = useState(() => !!auth.currentUser);
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => setReady(!!user));
    return () => unsub();
  }, []);
  return ready;
}

// Subscribe to a keyed node → array of values carrying their node key. `enabled`
// lets the caller stand the listener down (e.g. no store selected). Returns
// { items, ready, error } — `ready` flips true once the first snapshot OR a read
// error has resolved, so the UI can tell "loading" from settled. `error` holds
// the failure code when the read was DENIED/failed, so the caller can surface
// "unavailable" instead of silently rendering an empty feed as "all clear"
// (CodeRabbit: a masked permission/rules failure reads as completed work — the
// exact silent-wrong a compliance feed must not do).
function useKeyedNode(path, enabled) {
  const authReady = useAuthReady();
  // State is KEYED BY PATH: it records which path it belongs to. A store switch
  // (super-admin toggle) or the SA-midnight day-node rollover changes `path`;
  // the reset runs in a passive effect AFTER render, so without keying we'd
  // render the PREVIOUS store's checks (or yesterday's completions) for one
  // commit — a cross-store data bleed in a compliance feed (CodeRabbit). The
  // synchronous guard below suppresses that stale frame.
  const [state, setState] = useState({ path: null, items: [], ready: false, error: null });
  useEffect(() => {
    setState({ path, items: [], ready: false, error: null });
    if (!authReady || !enabled || !path) return;
    // Shared and kept across a screen switch (utils/sharedLiveRead.js): the
    // active index is 1.5 MB at the busiest store, and going to another tab
    // and back used to download it again.
    const unsub = subscribeLivePath(
      path,
      (snap) => {
        const data = snap.val();
        const arr = data && typeof data === "object"
          ? Object.entries(data).filter(([, v]) => v && typeof v === "object").map(([key, v]) => ({ key, ...v }))
          : [];
        setState({ path, items: arr, ready: true, error: null });
      },
      (err) => {
        // A denied/failed read is NOT an empty feed — surface it. (Permission-
        // denied is expected while the displayChecks* paths are pre-rules, but
        // an empty feed and an unreadable feed must look different to staff.)
        console.warn(`Display Checks read error on /${path}:`, err?.code || err);
        setState({ path, items: [], ready: true, error: err?.code || "read-error" });
      }
    );
    return () => unsub();
  }, [authReady, enabled, path]);
  // Synchronous stale-suppression: if the state we hold belongs to a DIFFERENT
  // path than the one requested this render, we're in the gap between render and
  // the reset effect — report loading, never the old path's items/error.
  if (state.path !== path) return { items: [], ready: false, error: null };
  return { items: state.items, ready: state.ready, error: state.error };
}

// The current SA calendar day, RE-EVALUATED on a timer so it rolls over at SA
// midnight even if the tab is left open with no RTDB traffic overnight (a wall
// display, a forgotten tab). Without this the day-node key is frozen at first
// render and the Confirmed section would keep showing YESTERDAY's completions
// past 00:00 SAST until the next event forced a re-render — a day-boundary
// misattribution in the one module whose whole point is day-boundary
// correctness (Kimi review, PR 5). `override` pins it for tests/preview. State
// only updates when the string actually changes, so the listener resubscribes
// exactly once, at the rollover.
function useSaDate(override) {
  const [day, setDay] = useState(() => override || saDateString());
  useEffect(() => {
    if (override) { setDay(override); return; }
    setDay(saDateString());
    const id = setInterval(() => {
      const d = saDateString();
      setDay((prev) => (prev === d ? prev : d));
    }, 60 * 1000);
    return () => clearInterval(id);
  }, [override]);
  return day;
}

// The feed through the server (remoteFeed.js), for a store this account may not
// listen to. Refreshed on open / store switch / day rollover, once a minute
// while the page is in front, when it comes back to the front, and by
// `refresh()` after a confirm. One failed refresh keeps what is on screen (shop
// wifi blinks); MAX_MISSES in a row, or a failure with nothing on screen yet, is
// an ERROR, never an empty day.
const MAX_MISSES = 3;
function useRemoteFeed(store, day, enabled) {
  const authReady = useAuthReady();
  const uid = (authReady && auth.currentUser && auth.currentUser.uid) || null;
  const want = enabled && store && uid ? `${uid}|${store}|${day}` : null;
  const [state, setState] = useState({ want: null, lists: null, error: null });
  const loadRef = useRef(null);
  useEffect(() => {
    if (!want) { loadRef.current = null; return undefined; }
    let live = true, running = null, again = null, misses = 0;
    const show = (copy) => setState({ want, lists: feedLists(copy), error: null });
    const have = heldFeed(uid, store);
    if (have && have.saDate === day) show(have);
    const run = async () => {
      try {
        const copy = await fetchRemoteFeed(uid, store);
        misses = 0;
        if (live && copy) show(copy);
      } catch (err) {
        console.warn(`Display Checks feed read failed for ${store}:`, err?.code || err);
        misses += 1;
        const giveUp = misses >= MAX_MISSES;
        if (live) setState((s) => (s.want === want && s.lists && !giveUp ? s : { want, lists: null, error: err?.code || "read-error" }));
      }
    };
    // One call at a time. A refresh asked for DURING a call runs after it, so a
    // confirm is never answered by a read that started before it.
    const load = () => {
      if (!running) { running = run().finally(() => { running = null; }); return running; }
      if (!again) again = running.then(() => { again = null; return live ? load() : undefined; });
      return again;
    };
    loadRef.current = load;
    load();
    const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
    const t = setInterval(() => { if (!hidden() && !running) load(); }, REMOTE_REFRESH_MS);
    const onVis = () => { if (!hidden() && !running) load(); };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
    return () => {
      live = false; clearInterval(t);
      if (loadRef.current === load) loadRef.current = null;
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVis);
    };
  }, [want, uid, store, day]);
  const refresh = useCallback(() => (loadRef.current ? loadRef.current() : Promise.resolve()), []);
  const mine = state.want === want && want !== null;
  return {
    activeItems: mine && state.lists ? state.lists.activeItems : [],
    completedItems: mine && state.lists ? state.lists.completedItems : [],
    ready: mine && !!(state.lists || state.error),
    error: mine ? state.error : null,
    refresh,
  };
}

// The Today feed's two raw sources for one store. `saDate` defaults to the
// server's SA calendar day (the same key the trigger writes) but is injectable
// for tests/preview. When `store` is falsy everything stands down.
//
// `direct` = the rules let this account listen to this store (an owner, or its
// own destShop): the live listener. Otherwise, or if that listener is refused
// after all, the feed comes through the server. `refresh` is null on the
// live listener — it needs none.
export function useTodayFeedSources(store, saDate, { direct = true } = {}) {
  const day = useSaDate(saDate);
  const listen = !!store && direct;
  const active = useKeyedNode(listen ? `displayChecks_active/${store}` : null, listen);
  const completed = useKeyedNode(listen ? `displayChecks/${store}/${day}` : null, listen);
  const liveError = active.error || completed.error || null;
  const viaServer = !!store && (!direct || !!liveError);
  const remote = useRemoteFeed(store, day, viaServer);
  if (viaServer) return { ...remote, saDate: day };
  return {
    activeItems: active.items,
    completedItems: completed.items,
    ready: active.ready && completed.ready,
    error: null,
    saDate: day,
    refresh: null,
  };
}
