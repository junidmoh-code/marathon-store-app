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
// STYLING: Marathon Glass — pitch-black ground, frosted panels, electric blue.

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
import TodayView from "./TodayView";
import AvailabilityView from "./AvailabilityView";
import AnalyticsView from "./AnalyticsView";
import SettingsView from "./SettingsView";
import { useTodayFeedSources } from "./useDisplayChecks";
import { dcSession, bindDcSession } from "./session";
/*@engine*/
import {
  useTick, useDisplayChecksEngine,
} from "./index.engine.jsx";
/*@engine end*/
/*@lifted core1: TABS, enabledStores, useTick (index.engine.jsx)*/

function OnDutyStrip({ name }) {
  const now = useTick();
  const clock = now.toLocaleTimeString("en-GB", { hour12: false });
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, ...META, color: "rgba(233,238,255,.6)" }}>
      <style>{`@keyframes dcPulse{0%,100%{opacity:1}50%{opacity:.35}}`}</style>
      <span style={{ width: 7, height: 7, borderRadius: "50%", background: BLUE, boxShadow: `0 0 8px ${BLUE}`, display: "inline-block", animation: "dcPulse 2.6s ease-in-out infinite" }} />
      <span style={{ fontVariantNumeric: "tabular-nums" }}>ON DUTY · {(name || "—").toUpperCase()} · {clock}</span>
    </div>
  );
}

function OnDutyLine() {
  const now = useTick();
  return (
    <span style={{ display: "block", ...META, fontSize: 9.5, color: "rgba(233,238,255,.45)", marginTop: 1, fontVariantNumeric: "tabular-nums" }}>
      ON DUTY · {now.toLocaleTimeString("en-GB", { hour12: false })}
    </span>
  );
}
/*@lifted core2: useIsWide (index.engine.jsx)*/

export default function DisplayChecks({ onExit, products }) {/*@lifted useDisplayChecksEngine (index.engine.jsx)*/
  const {
    isSuper, PICKER_STORES, store, storeLabel, canManage, visibleTabs, displayName, wide, tab, feed, switchTab, activeLabel,
  } = useDisplayChecksEngine({ onExit, products });/*@back*/

  // Store-toggle buttons, shared by both chromes.
  const storeToggle = PICKER_STORES.length > 1
    ? PICKER_STORES.map((s) => {
        const on = s.id === store;
        return (
          <button key={s.id} type="button" onClick={() => requestSwitch(s.id)} data-testid={`dc-store-${s.id}`}
                  style={{ ...META, letterSpacing: "0.08em", cursor: "pointer", padding: "6px 12px", borderRadius: 999,
                           background: on ? "rgba(74,127,255,.18)" : GLASS_BG, border: on ? `1px solid ${BLUE}` : GLASS_BORDER,
                           color: on ? BLUE_SOFT : "rgba(233,238,255,.5)" }}>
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
    <div style={{ minHeight: "100vh", background: "#000", color: INK, fontFamily: FONT, position: "relative", overflowX: "clip", display: "flex" }}>
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "radial-gradient(1100px 520px at 82% -14%, rgba(74,127,255,.12), transparent 58%)" }} />

      {/* SIDEBAR — desktop chrome. display:none when narrow keeps the content
          column's tree position stable, so a rotation never remounts the tabs. */}
      <aside style={{ display: wide ? "flex" : "none", zIndex: 1, width: 246, flexShrink: 0, boxSizing: "border-box",
                      position: "sticky", top: "env(safe-area-inset-top, 0px)", alignSelf: "flex-start", height: "100vh", flexDirection: "column", padding: "22px 14px 16px",
                      background: "rgba(255,255,255,.02)", borderRight: GLASS_BORDER, overflowY: "auto" }}>
        <button type="button" onClick={onExit} style={{ ...META, background: "none", border: "none", cursor: "pointer", color: "rgba(233,238,255,.45)", padding: "2px 10px", textAlign: "left", alignSelf: "flex-start" }}>‹ BACK</button>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.01em", padding: "12px 10px 14px" }}>Display Checks</div>
        {storeToggle && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "0 6px 14px" }}>{storeToggle}</div>}
        <nav style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          {visibleTabs.map((t) => {
            const on = t.key === tab;
            return (
              <button key={t.key} type="button" onClick={() => switchTab(t.key)}
                      style={{ display: "flex", alignItems: "center", width: "100%", textAlign: "left", boxSizing: "border-box",
                               fontFamily: FONT, fontSize: 14, fontWeight: 650, cursor: "pointer",
                               background: on ? "rgba(74,127,255,.12)" : "transparent", border: "1px solid " + (on ? BLUE : "transparent"),
                               color: on ? BLUE_SOFT : "rgba(233,238,255,.55)", borderRadius: 10, padding: "10px 13px" }}>
                {t.label}
              </button>
            );
          })}
        </nav>
        <div style={{ flex: 1, minHeight: 14 }} />
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 12px", background: "rgba(255,255,255,.04)", border: GLASS_BORDER, borderRadius: 13 }}>
          <span style={{ width: 32, height: 32, flexShrink: 0, borderRadius: "50%", background: "rgba(74,127,255,.2)", border: `1px solid ${BLUE}`, color: BLUE_SOFT, fontSize: 13, fontWeight: 800, display: "grid", placeItems: "center" }}>{(displayName[0] || "?").toUpperCase()}</span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 12.5, fontWeight: 750, color: INK, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</span>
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
                <button type="button" onClick={onExit} style={{ ...META, background: "none", border: "none", cursor: "pointer", color: "rgba(233,238,255,.45)", padding: "6px 12px 6px 0", margin: "-6px 0", textAlign: "left" }}>‹ BACK</button>
                <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-0.01em" }}>Display Checks</div>
                <OnDutyStrip name={displayName} />
              </div>
              <div style={{ ...META, textAlign: "right", paddingTop: 22 }}><div>{storeLabel.toUpperCase()}</div></div>
            </div>
            {storeToggle && <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>{storeToggle}</div>}
            <div style={{ display: "flex", gap: 4, marginBottom: 18, borderBottom: "1px solid rgba(255,255,255,.06)", overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
              {visibleTabs.map((t) => {
                const on = t.key === tab;
                return (
                  <button key={t.key} type="button" onClick={() => switchTab(t.key)}
                          style={{ fontFamily: FONT, fontSize: 14, fontWeight: 650, cursor: "pointer", background: "none", border: "none", padding: "10px 14px", flexShrink: 0, whiteSpace: "nowrap", color: on ? INK : "rgba(233,238,255,.4)", borderBottom: on ? `2px solid ${BLUE}` : "2px solid transparent", marginBottom: -1 }}>
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* DESKTOP content header — active tab + store. Hidden when narrow. */}
          <div style={{ display: wide ? "flex" : "none", alignItems: "baseline", justifyContent: "space-between", gap: 12, marginBottom: 22 }}>
            <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: "-0.01em" }}>{activeLabel}</div>
            <div style={{ ...META, color: "rgba(233,238,255,.5)" }}>{storeLabel.toUpperCase()}</div>
          </div>

          {bodies}
        </div>
      </div>
    </div>
  );
}
