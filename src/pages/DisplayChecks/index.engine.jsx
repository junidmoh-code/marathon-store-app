// ─── ENGINE of index.jsx ───
// Moved out of index.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useDisplayChecksEngine: which shop, which tab, who may manage, and the one feed listener
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePermissions } from "../../components/PermissionsContext";
import { SHOP_LABELS, shopLabelOf } from "../../utils/stores";
import { useActiveStore } from "../../utils/activeStore";
import { displayChecksEnabledStores, displayChecksAllStores, canManageDisplayChecks, isDisplayChecksSuperAdmin, primeDisplayCheckSwitches, currentDisplayCheckSwitches, onDisplayCheckSwitchesChange } from "../../config/displayChecks";
import { useTodayFeedSources } from "./useDisplayChecks";
import { dcSession, bindDcSession } from "./session";

/*@lift core1*/

const TABS = [
  { key: "today", label: "Today", manager: false },
  // The shop's daily shelf check (Junid, 24 Nov 2026 evening): its own tab, shown once Junid has switched the shop on
  // (/config/onlineOrders/shelfChecks/shops/<shop>/on). Junid and Jafer see it either way, with a note when off.
  // Shelf check tab REMOVED (Junid, 26 Nov 2026 11:15: the shelf-check routine is off everywhere).
  { key: "availability", label: "Availability", manager: false },
  { key: "analytics", label: "Analytics", manager: true },
  { key: "settings", label: "Settings", manager: true },
];

// The enabled stores: each store's own switch (/displayChecks_settings/{store}/
// enabled) when Junid has set one, else its LIVE flag (config/displayChecks.js).
const enabledStores = (switches) => displayChecksEnabledStores(undefined, switches).map((id) => ({ id, label: shopLabelOf(id) }));

// A second-resolution wall clock for the on-duty strip (§9.4). Presentational.
function useTick() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}/*@end core1*/
/*@lift core2*/

// Reacts to resize/rotate via matchMedia. Only the CHROME keys off this now — the
// content column is outside the wide/narrow branch, so a breakpoint cross swaps
// the sidebar for the mobile bar without remounting any tab body.
function useIsWide(px = 1024) {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(`(min-width:${px}px)`).matches);
  useEffect(() => {
    const mq = window.matchMedia(`(min-width:${px}px)`);
    const on = (e) => setWide(e.matches);
    mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
    return () => (mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on));
  }, [px]);
  return wide;
}/*@end core2*/

export {
  TABS, enabledStores, useTick, useIsWide,
};

export function useDisplayChecksEngine({ onExit, products }) {/*@lift useDisplayChecksEngine*/
  const { user, permRecord } = usePermissions();

  const gateUser = useMemo(() => ({
    email: user?.email,
    permissions: permRecord?.permissions,
    destShop: permRecord?.destShop,
  }), [user?.email, permRecord?.permissions, permRecord?.destShop]);

  const isSuper = isDisplayChecksSuperAdmin(gateUser);
  // The per-store switches, read once on mount (two small fields per store).
  const [switches, setSwitches] = useState(() => currentDisplayCheckSwitches());
  useEffect(() => {
    const off = onDisplayCheckSwitchesChange(setSwitches);
    primeDisplayCheckSwitches().catch(() => {});
    return off;
  }, []);
  const ENABLED_STORES = enabledStores(switches);
  // The picker lists EVERY store for EVERY user. "(off)" keeps its meaning: that
  // shop's sale-driven Display Checks are switched off (its Settings switch /
  // live flag) — it can still be opened (website strip, and the owner can switch
  // it on from Settings). It never meant "you may not go there".
  const enabledIds = new Set(ENABLED_STORES.map((s) => s.id));
  const PICKER_STORES = displayChecksAllStores().map((id) => ({ id, label: enabledIds.has(id) ? shopLabelOf(id) : `${shopLabelOf(id)} (off)` }));
  const active = useActiveStore();
  const activeMine = active.uid === user?.uid ? active.activeShop : null;
  // The active shop; an account with no home and no choice yet opens on the
  // first enabled shop (what the owner's picker always defaulted to).
  const store = activeMine || permRecord?.destShop || ENABLED_STORES[0]?.id || PICKER_STORES[0]?.id || null;
  const storeLabel = SHOP_LABELS[store] || store || "—";
  const canManage = canManageDisplayChecks(gateUser, store);
  // Whether this shop's Shelf check is switched on: the list's own answer (webShelfList), per shop.
  const [shelfOnBy, setShelfOnBy] = useState({});
  const shelfOn = shelfOnBy[store] === true;
  const visibleTabs = TABS.filter((t) => (!t.manager || canManage) && (!t.shelf || shelfOn || isSuper));
  const displayName = permRecord?.displayName || permRecord?.username || user?.email?.split("@")[0] || "Staff";
  const wide = useIsWide(1024);

  // Bind the session to the current user BEFORE the state below reads it. Guarded
  // + idempotent (no-op when the uid is unchanged), keyed on the singleton's own
  // marker — so a logout that UNMOUNTS the module still clears on the next user's
  // mount. This is the reset-derived-state-on-change render idiom: it mutates only
  // the plain singleton (no React state, no external system), so a re-run is safe.
  bindDcSession(user?.uid);

  // Active tab — seeded from and written back to the session singleton so it
  // survives every remount (tab switch is display-only, but rotation/leave-return
  // remount the module).
  const [tab, setTabState] = useState(() => dcSession.activeTab);
  const setTab = useCallback((next) => { dcSession.activeTab = next; setTabState(next); }, []);

  // Manager tab selected but no longer allowed (store toggle moved) → fall back.
  useEffect(() => {
    const t = TABS.find((x) => x.key === tab);
    if (t?.manager && !canManage) setTab("today");
    // The shelf check tab of a shop that is switched off (moved to another shop, or switched off since).
    if (t?.shelf && shelfOnBy[store] === false && !isSuper) setTab("today");
  }, [tab, canManage, setTab, shelfOnBy, store, isSuper]);

  // ── ONE lifted feed subscription for the whole module ──
  // Today AND Analytics read from this single listener (props), so a tab switch
  // never detaches, re-subscribes, or runs two listeners on the same store. It is
  // detached only when the module unmounts (leave) or on the SA-midnight rollover.
  const live = useTodayFeedSources(store);
  // Cache the last good snapshot → a remount paints known checks instantly instead
  // of flashing empty while the listener re-attaches (no-empty-flash on return).
  useEffect(() => {
    if (store && live.ready && !live.error) {
      dcSession.feedByStore[store] = { activeItems: live.activeItems, completedItems: live.completedItems, saDate: live.saDate };
    }
  }, [store, live.ready, live.error, live.activeItems, live.completedItems, live.saDate]);
  const cached = store ? dcSession.feedByStore[store] : null;
  // Only paint the cache when it's for TODAY — a snapshot taken before SA midnight
  // must not show yesterday's completions as today's (day-boundary correctness).
  const cacheFresh = cached && cached.saDate === live.saDate;
  const feed = live.ready
    ? { activeItems: live.activeItems, completedItems: live.completedItems, ready: true, error: live.error }
    : cacheFresh
      ? { activeItems: cached.activeItems, completedItems: cached.completedItems, ready: true, error: null }
      : { activeItems: [], completedItems: [], ready: false, error: null };

  // ── Per-tab scroll persistence (window scroll; the sidebar stays sticky). Saved
  //    on switch, restored before paint so there's no jump. Survives leave/return
  //    too — on remount this runs once the active tab is rehydrated. ──
  const switchTab = useCallback((next) => {
    dcSession.scroll[tab] = window.scrollY;
    setTab(next);
  }, [tab, setTab]);
  useLayoutEffect(() => {
    window.scrollTo(0, dcSession.scroll[tab] || 0);
  }, [tab]);
  // Save the active tab's scroll on UNMOUNT too, so leaving the module (not just an
  // in-app tab switch) preserves position for the return. Ref-free: read the latest
  // tab via a ref so the cleanup isn't stale.
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => () => { dcSession.scroll[tabRef.current] = window.scrollY; }, []);

  const activeLabel = visibleTabs.find((t) => t.key === tab)?.label || "Today";/*@end useDisplayChecksEngine*/
  return {
    user, permRecord, gateUser, isSuper, switches, setSwitches, ENABLED_STORES, enabledIds, PICKER_STORES, active, activeMine, store, storeLabel,
    canManage, shelfOnBy, setShelfOnBy, shelfOn, visibleTabs, displayName, wide, tab, setTabState, setTab, live, cached, cacheFresh, feed, switchTab,
    tabRef, activeLabel,
  };
}
