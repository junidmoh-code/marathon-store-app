// ─── THE NEW APP (S145-REDESIGN) ─────────────────────────────────────────────
// One frame, five areas, a stack of screens in each. The sign-in, the data and
// every permission are today's own: AuthGate and useAppEngine() are the same code
// the old app runs. `role` is kept in step with the open screen, because the
// engine decides from it which orders to download, exactly as today.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./next.css";
import AppErrorBoundary from "../AppErrorBoundary";
import AuthGate from "../components/AuthGate";
import UpdateBanner from "../update/UpdateBanner";
import { ResumeUpdatingMarker } from "../offline/ResumeUpdatingMarker.jsx";
import { MirrorDot } from "../offline/MirrorDot.jsx";
import PhotoQueuePill from "../createProduct/PhotoQueuePill.jsx";
import IntakeRefillSheet from "../components/stock/IntakeRefillSheet.jsx";
import PushBanner from "../push/PushBanner";
import ClockWarningBanner from "../components/ClockWarningBanner";
import { useAppEngine } from "../engine/root";
import { ROLES, STATUS } from "../engine/core";
import { orderIsAtHub } from "../utils/sectionRouting";
import { accessFor } from "./access";
import { HubHost, HomeHost, ShopHost, useHub, useRootHost, useShop } from "./engine";
import { Icon, Toasts } from "./kit";
import { NavProvider, Stack, useNavState } from "./nav";
import { useOverlayCount } from "./overlays";
import { areaOf, oldAppPath } from "./registry";
import { NotBuilt } from "./screens/notbuilt";
import { SCREEN_COMPONENTS } from "./screens";

const PLACE = "nx.place";
const HUB_KEYS = /^orders\.(hub|queue|detail)$/;
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

// Shop TVs stay as they are: the customer screens belong to today's app.
function ToTv() {
  useEffect(() => { window.location.replace(oldAppPath() + window.location.search + window.location.hash); }, []);
  return null;
}

/** Where to open: the job this device was last in (a push alert sets the same value), else the person's own first screen. */
function startPlace(access) {
  const has = (a) => access.areas.some((x) => x.key === a);
  const role = read("marathon_role");
  const queue = { tab: "orders", keys: read("warehouseHub") ? ["orders.hub", "orders.queue"] : [] };
  if (role === ROLES.WAREHOUSE && access.canOpen("orders.queue")) return queue;
  if (role === ROLES.ASSISTANT && access.canOpen("shop.browse")) return { tab: "shop", keys: [] };
  const last = read(PLACE);
  if (last && has(last)) return { tab: last, keys: [] };
  if (access.canOpen("shop.browse") && !access.canOpen("orders.queue")) return { tab: "shop", keys: [] };
  if (access.canOpen("orders.queue") && !access.canOpen("shop.browse")) return queue;
  return { tab: has("orders") ? "orders" : access.areas[0].key, keys: [] };
}

function Shell() {
  const app = useAppEngine();
  const access = accessFor(app);
  const areaKeys = access.areas.map((a) => a.key).join(",");
  const areas = useMemo(() => access.areas, [areaKeys]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [start] = useState(() => startPlace(access));
  const nav = useNavState(areas, start);
  const [hub, setHub] = useState(() => read("warehouseHub"));
  // The same saved value the old hub picker writes.
  const pickHub = useCallback((h) => { try { localStorage.setItem("warehouseHub", h); } catch { /* not remembered */ } setHub(h); }, []);

  const stack = nav.stacks[nav.tab] || [];
  const top = stack[stack.length - 1]?.key || "";
  const inHub = nav.tab === "orders" && !!hub && stack.some((s) => HUB_KEYS.test(s.key));
  const inShop = nav.tab === "shop" && access.canOpen("shop.browse");
  const role = inHub ? ROLES.WAREHOUSE : inShop ? ROLES.ASSISTANT : null;
  const { setRole } = app;
  useLayoutEffect(() => { setRole(role); }, [role, setRole]);
  useEffect(() => { try { localStorage.setItem(PLACE, nav.tab); } catch { /* not remembered */ } }, [nav.tab]);
  useEffect(() => { if (!areas.some((a) => a.key === nav.tab)) nav.setTab(areas[0].key, {}); }, [areas, nav]);

  // A cart belongs to the open order screen. It is kept while someone looks at
  // another tab; with an empty cart the order data is let go, as leaving does today.
  const [cartHeld, setCartHeld] = useState(false);
  const goHome = useCallback(() => nav.popToRoot(), [nav]);
  const incomingHere = useMemo(() => {
    if (!app.orders || !app.orderNetwork) return 0;
    return app.orders.filter((o) => o.status === STATUS.INCOMING && o.customerName !== "Shop Refill").length;
  }, [app.orders, app.orderNetwork]);

  useRootHost(useMemo(() => ({ ...app, access, areas, hub, pickHub, goHome, orderIsAtHub }), [app, access, areas, hub, pickHub, goHome]));
  const manage = areas.length > 0 && ["you.insights", "you.customers", "you.broadcast", "you.social", "you.cards", "you.team", "you.network"].some(access.canOpen);
  const label = (a) => (a.key === "you" && manage ? "Manage" : a.label);

  return (
    <NavProvider nav={nav}>
      {(inShop || cartHeld) && access.canOpen("shop.browse") && <ShopHost products={app.products} orders={app.sharedOrders} onExit={goHome} />}
      {inHub && <HubHost key={hub} products={app.products} onExit={goHome} />}
      {/^(orders|stock|products|you)\.home$/.test(top) && <HomeHost app={app} />}
      <CartWatch onHeld={setCartHeld} />
      <main className="nx-stage">
        {areas.map((a) => (
          <div key={a.key} className="nx-tabpane" data-on={nav.tab === a.key ? "" : undefined} inert={nav.tab === a.key ? undefined : ""}>
            <Stack tab={a.key} screens={SCREEN_COMPONENTS} missing={NotBuilt} />
          </div>
        ))}
      </main>
      <Tabs areas={areas} label={label} nav={nav} incoming={incomingHere} />
      <PushBanner banner={app.foregroundPush.banner} onOpen={app.foregroundPush.open} onDismiss={app.foregroundPush.dismiss} />
      <ClockWarningBanner />
    </NavProvider>
  );
}

function CartWatch({ onHeld }) {
  const n = useShop()?.cart?.length || 0;
  useEffect(() => { onHeld(n > 0); }, [n, onHeld]);
  return null;
}

function Tabs({ areas, label, nav, incoming }) {
  const hub = useHub();
  const badge = (a) => (a.key === "orders" ? (hub?.incomingCount ?? incoming) : 0);
  const item = (a, cls) => (
    <button type="button" key={a.key} className={cls} data-tab={a.key} aria-current={nav.tab === a.key ? "page" : undefined} onClick={() => nav.setTab(a.key)}>
      <span className="nx-tab__ic"><Icon name={a.icon} size={26} fill={nav.tab === a.key} />{cls === "nx-tab" && badge(a) > 0 && <span className="nx-badge">{badge(a)}</span>}</span>
      <span className="nx-clip">{label(a)}</span>
      {cls !== "nx-tab" && badge(a) > 0 && <span className="nx-badge">{badge(a)}</span>}
    </button>
  );
  return (
    <>
      <nav className="nx-tabbar" aria-label="Areas">{areas.map((a) => item(a, "nx-tab"))}</nav>
      <nav className="nx-side" aria-label="Areas"><div className="nx-t-t2" style={{ padding: "4px 12px 16px" }}>Marathon</div>{areas.map((a) => item(a, "nx-side__i"))}</nav>
    </>
  );
}

/** The frame. While the phone's keyboard is up the frame is the part of the glass above it. */
function Frame({ children }) {
  const el = useRef(null);
  useLayoutEffect(() => { document.documentElement.classList.add("nx"); }, []);
  useEffect(() => {
    const vv = window.visualViewport; if (!vv) return undefined;
    const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|radio|file|button)$/.test(a.type); };
    const fit = () => {
      const n = el.current; if (!n) return;
      const up = window.innerHeight - vv.height > 120 && typing();
      n.toggleAttribute("data-kb", up);
      n.style.top = up ? `${vv.offsetTop}px` : ""; n.style.bottom = up ? "auto" : ""; n.style.height = up ? `${vv.height}px` : "";
      n.style.setProperty("--m-bot", up ? "0px" : "");
      if (up) document.activeElement.scrollIntoView({ block: "nearest" });
    };
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);
  return (
    <div className="nx-app" ref={el}>
      {["nx-float", "nx-sheets", "nx-covers", "nx-menus", "nx-alerts", "nx-toasts"].map((id) => <div key={id} id={id} className="nx-layer" />)}
      {children}
      <Toasts />
    </div>
  );
}

function OfflineDot() {
  const open = useOverlayCount();
  return <div style={{ position: "fixed", right: 6, top: "calc(env(safe-area-inset-top, 0px) + 2px)", zIndex: 900, display: open ? "none" : "flex", alignItems: "center", gap: 6 }}><ResumeUpdatingMarker /><MirrorDot /></div>;
}

export default function App() {
  return (
    <>
      <UpdateBanner />
      <OfflineDot />
      <AuthGate renderTv={() => <ToTv />}>
        <AppErrorBoundary>
          <Frame><Shell /></Frame>
          <PhotoQueuePill />
          <IntakeRefillSheet />
        </AppErrorBoundary>
      </AuthGate>
    </>
  );
}

export { areaOf };
