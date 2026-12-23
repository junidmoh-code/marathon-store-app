// ─── DISPLAY CHECKS — MODULE SHELL ────────────────────────────────────────────
// The four-tab frame (Today / Availability / Analytics / Settings). Desktop
// (≥1024px) gets an AI-Studio sidebar; phone keeps the single-column floor
// layout. Manager tabs (Analytics, Settings) are gated by canManageDisplayChecks
// (super-admin today). Store scope (Junid, 20 Nov 2026): EVERY user sees every
// shop's chip; the shop shown is the app-wide ACTIVE shop (src/utils/
// activeStore.js), so leaving your own shop goes through the full-screen
// confirmation and the banner. Before, only super-admin had chips and scoped
// staff were pinned to their own destShop.
//
// NAVIGATION-STABLE STATE (fix, 2026-07-21). Three things used to destroy state:
//   1. tab switch — the old ternary UNMOUNTED the inactive tab (Today's listener
//      with it), so returning re-subscribed from empty.
//   2. rotation — the layout used to be TWO separate return trees (desktop vs
//      mobile); crossing the 1024 breakpoint remounted the whole content subtree.
//   3. leave/return — the module itself unmounts on route change.
// Fixes, all here: (a) ONE lifted feed listener for the module, passed to Today
// AND Analytics as props — a tab switch never detaches or duplicates it; (b) ONE
// layout tree — the sidebar and mobile chrome toggle by `display`, the content
// column keeps a stable tree position so a rotation never remounts the tabs;
// (c) all visible tab bodies stay MOUNTED (display-toggled), and tab / search /
// scroll / a last-feed snapshot live in [[session]] (dcSession) which outlives
// the module's mount, so leave/return rehydrates exactly where the user was.
// Net listener churn is LOWER than before, never higher.
//
// STYLING: Signal Studio — glass cards over the backdrop, one orange accent.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePermissions } from "../../components/PermissionsContext";
import { SHOP_LABELS, shopLabelOf } from "../../utils/stores";
import { useActiveStore, requestSwitch } from "../../utils/activeStore";
import {
  displayChecksEnabledStores,
  displayChecksAllStores,
  canManageDisplayChecks,
  isDisplayChecksSuperAdmin,
  primeDisplayCheckSwitches,
  currentDisplayCheckSwitches,
  onDisplayCheckSwitchesChange,
  noteDisplayCheckSwitches,
} from "../../config/displayChecks";
import { FONT, BLUE, BLUE_SOFT, INK, GLASS_BG, GLASS_BORDER, META } from "./tokens";
import { T, R, TYPE, sg } from "../../theme/tokens";
import TodayView from "./TodayView";
import AvailabilityView from "./AvailabilityView";
import AnalyticsView from "./AnalyticsView";
import SettingsView from "./SettingsView";
import { useTodayFeedSources } from "./useDisplayChecks";
import { dcSession, bindDcSession } from "./session";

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
}

function OnDutyStrip({ name }) {
  const now = useTick();
  const clock = now.toLocaleTimeString("en-GB", { hour12: false });
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, ...META, color: T.label2 }}>
      <style>{`@keyframes dcPulse{0%,100%{opacity:1}50%{opacity:.35}}`}</style>
      <span style={{ width: 7, height: 7, borderRadius: "50%", background: BLUE, boxShadow: `0 0 8px ${BLUE}`, display: "inline-block", animation: "dcPulse 2.6s ease-in-out infinite" }} />
      <span style={{ fontVariantNumeric: "tabular-nums" }}>ON DUTY · {(name || "—").toUpperCase()} · {clock}</span>
    </div>
  );
}

function OnDutyLine() {
  const now = useTick();
  return (
    <span style={{ display: "block", ...META, fontSize: 11, letterSpacing: "0.04em", color: T.label3, marginTop: 1, fontVariantNumeric: "tabular-nums" }}>
      ON DUTY · {now.toLocaleTimeString("en-GB", { hour12: false })}
    </span>
  );
}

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
}

export default function DisplayChecks({ onExit, products }) {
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

  const activeLabel = visibleTabs.find((t) => t.key === tab)?.label || "Today";

  // Store-toggle buttons, shared by both chromes.
  const storeToggle = PICKER_STORES.length > 1
    ? PICKER_STORES.map((s) => {
        const on = s.id === store;
        return (
          <button key={s.id} type="button" onClick={() => requestSwitch(s.id)} data-testid={`dc-store-${s.id}`}
                  style={{ ...TYPE.footnote, fontFamily: FONT, fontWeight: 600, cursor: "pointer", padding: "0 11px", minHeight: 44, borderRadius: R.pill,
                           background: on ? T.accentSoft : T.card, border: `1px solid ${on ? T.accentLine : T.cardRim}`,
                           color: on ? T.accentText : T.label2 }}>
            {s.label}
          </button>
        );
      })
    : null;

  // ── Tab bodies — ALL visible tabs stay MOUNTED, only the active one shown.
  //    Mounted-but-hidden means a tab switch never unmounts a body or a listener.
  //    Today & Analytics consume the ONE lifted feed above (no own listener). ──
  const bodies = (
    <>
      <div style={{ display: tab === "today" ? "block" : "none" }}>
        <TodayView store={store} active={tab === "today"} activeItems={feed.activeItems} completedItems={feed.completedItems} ready={feed.ready} error={feed.error} products={products} />
      </div>
      {/* Mounted for every shop (it is what says whether the tab shows); polled only while in front. */}
      <div style={{ display: tab === "shelf" ? "block" : "none" }}>
        {/* Shelf check removed (Junid 26 Nov 2026). */}
      </div>
      <div style={{ display: tab === "availability" ? "block" : "none" }}>
        <AvailabilityView store={store} products={products} wide={wide} active={tab === "availability"} />
      </div>
      {canManage && (
        <div style={{ display: tab === "analytics" ? "block" : "none" }}>
          <AnalyticsView store={store} wide={wide} activeItems={feed.activeItems} completedItems={feed.completedItems} ready={feed.ready} />
        </div>
      )}
      {canManage && (
        <div style={{ display: tab === "settings" ? "block" : "none" }}>
          <SettingsView store={store} wide={wide} active={tab === "settings"} isSuper={isSuper} />
        </div>
      )}
    </>
  );

  return (
    <div style={{ minHeight: "100vh", background: "transparent", color: INK, fontFamily: FONT, position: "relative", overflowX: "clip", display: "flex" }}>
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "transparent" }} />

      {/* SIDEBAR — desktop chrome. display:none when narrow keeps the content
          column's tree position stable, so a rotation never remounts the tabs. */}
      <aside style={{ display: wide ? "flex" : "none", zIndex: 1, width: 246, flexShrink: 0, boxSizing: "border-box",
                      position: "sticky", top: "env(safe-area-inset-top, 0px)", alignSelf: "flex-start", height: "100vh", flexDirection: "column", padding: "22px 14px 16px",
                      background: T.card, borderRight: GLASS_BORDER, overflowY: "auto" }}>
        <button type="button" onClick={onExit} style={{ ...META, background: "none", border: "none", cursor: "pointer", color: T.label2, padding: "14px 10px", margin: "-12px 0", textAlign: "left", alignSelf: "flex-start" }}>‹ BACK</button>
        <div style={{ ...TYPE.title2, fontWeight: 800, padding: "12px 10px 14px" }}>Display Checks</div>
        {storeToggle && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "0 6px 14px" }}>{storeToggle}</div>}
        <nav style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {visibleTabs.map((t) => {
            const on = t.key === tab;
            return (
              <button key={t.key} type="button" onClick={() => switchTab(t.key)}
                      style={{ display: "flex", alignItems: "center", width: "100%", textAlign: "left", boxSizing: "border-box",
                               fontFamily: FONT, fontSize: 14, fontWeight: 600, cursor: "pointer", minHeight: 44,
                               background: on ? T.accentSoft : "transparent", border: "1px solid " + (on ? T.accentLine : "transparent"),
                               color: on ? T.accentText : T.label2, borderRadius: R.sm, padding: "10px 13px" }}>
                {t.label}
              </button>
            );
          })}
        </nav>
        <div style={{ flex: 1, minHeight: 14 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 12px", ...sg.well }}>
          <span style={{ width: 32, height: 32, flexShrink: 0, borderRadius: "50%", background: T.accentSoft, border: `1px solid ${T.accentLine}`, color: BLUE_SOFT, fontSize: 13, fontWeight: 800, display: "grid", placeItems: "center" }}>{(displayName[0] || "?").toUpperCase()}</span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 13, fontWeight: 700, color: INK, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</span>
            <OnDutyLine />
          </span>
        </div>
      </aside>

      {/* CONTENT COLUMN — always present; window scrolls, sidebar stays sticky. */}
      <div style={{ flex: 1, minWidth: 0, position: "relative" }}>
        <div style={{ maxWidth: wide ? 1080 : 640, margin: "0 auto", padding: wide ? "28px 34px 52px" : "20px 16px 40px" }}>
          {/* MOBILE chrome — header, store toggle, horizontal tabs. Hidden when wide. */}
          <div style={{ display: wide ? "none" : "block" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <button type="button" onClick={onExit} style={{ ...META, background: "none", border: "none", cursor: "pointer", color: T.label2, padding: "15px 12px 15px 0", margin: "-15px 0", textAlign: "left" }}>‹ BACK</button>
                <div style={{ ...TYPE.title1 }}>Display Checks</div>
                <OnDutyStrip name={displayName} />
              </div>
              <div style={{ ...META, color: T.label2, textAlign: "right", paddingTop: 22 }}><div>{storeLabel.toUpperCase()}</div></div>
            </div>
            {storeToggle && <div style={{ display: "flex", gap: 6, marginBottom: 12, flexWrap: "wrap" }}>{storeToggle}</div>}
            <div style={{ display: "flex", gap: 2, padding: 3, marginBottom: 16, ...sg.card, borderRadius: R.md, overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
              {visibleTabs.map((t) => {
                const on = t.key === tab;
                return (
                  <button key={t.key} type="button" onClick={() => switchTab(t.key)}
                          style={{ fontFamily: FONT, fontSize: 13, fontWeight: 700, cursor: "pointer", background: on ? T.accentSoft : "transparent", border: `1px solid ${on ? T.accentLine : "transparent"}`, borderRadius: R.sm, padding: "0 6px", minHeight: 44, flex: "1 0 auto", whiteSpace: "nowrap", color: on ? T.accentText : T.label2 }}>
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* DESKTOP content header — active tab + store. Hidden when narrow. */}
          <div style={{ display: wide ? "flex" : "none", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 22 }}>
            <div style={{ ...TYPE.largeTitle }}>{activeLabel}</div>
            <div style={{ ...META, color: T.label2 }}>{storeLabel.toUpperCase()}</div>
          </div>

          {bodies}
        </div>
      </div>
    </div>
  );
}
