// ─── THE NEW APP (S145-REDESIGN) ─────────────────────────────────────────────
// One frame, five areas, a stack of screens in each. The sign-in, the data and
// every permission are today's own: AuthGate and useAppEngine() are the same code
// the old app runs. `role` is kept in step with the open screen, because the
// engine decides from it which orders to download, exactly as today.
import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./next.css";
import AuthGate from "../components/AuthGate";
import { usePermissions } from "../components/PermissionsContext";
import { ResumeUpdatingMarker } from "../offline/ResumeUpdatingMarker.jsx";
import { REACTIVATED_EVENT } from "../utils/deactivation";
import PhotoQueuePill from "../createProduct/PhotoQueuePill.jsx";
import { IntakeSheet as IntakeRefillSheet } from "./screens/P09-intake-sheet.jsx";
import { InsightsLogProvider } from "../insights/InsightsLogProvider";
import { useAppEngine } from "../engine/root";
import { ROLES, STATUS, resolveProductById } from "../engine/core";
import { accessFor, useHoldAccess } from "./access";
import { Boundary, FrameBoundary } from "./boundary";
import { watchDoubleTap } from "./doubletap";
import { screenForHash, screenForRole, stockTabOf, tabFor } from "./links";
import { CopyWatch, HubHost, HomeHost, ShopHost, useHub, useRootHost } from "./engine";
import { jobOf, saveShopJob, savedShopJob, useOrderStart } from "./orderstart";
import { Icon, Toasts, showToast } from "./kit";
import { NavProvider, Stack, useNavState } from "./nav";
import { LeaveAlert } from "./parts/leaveguard";
import { JobPill } from "./parts/progress";
import { mayPair } from "./till";
import { writeSwitch } from "./writes";
import { SCREENS, areaOf, oldAppPath, setExitGuard, tabKey } from "./registry";
import { CART_FIRST, mayLeave } from "./screens/lead-exits";
import { BtHandoffStatus, ClockWarningBanner, PushBanner, StoreNotes, UpdateBanner } from "./screens/lead-frame-banners";
import { PrivacyPage } from "./screens/lead-frame-notes";
import { measureOver, useOver } from "./screens/lead-frame-over";
import { NotBuilt } from "./screens/notbuilt";
import { OwnerSignIn, SignIn } from "./screens/signin";
import { SCREEN_COMPONENTS, SCREEN_HOSTS } from "./screens";
import { returnsOpen, withReturns } from "./screens/P06-returns-gate";

// These two act without a new tap or with buttons nobody has tested in here: a product draft left unsent on this device
// goes out as soon as the first one starts, and the intake pop-up writes a plan. Off on live data until each has passed;
// what is waiting stays on the device, and today's app sends it as always.
const PASSED = {};
const mayWrite = writeSwitch(PASSED);
// Every way out to today's app, whichever screen has it: not while a cart or an order on its way would be lost.
setExitGuard(() => { if (mayLeave()) return true; showToast({ icon: "bag", text: CART_FIRST }); return false; });
const PLACE = "nx.place";
const isHub = (key) => SCREENS[key]?.card === "warehouse";   // the screens the hub's engine runs
const drawn = (key) => !!SCREEN_COMPONENTS[key];   // is there a screen for it yet?
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

// Shop TVs stay as they are: the customer screens belong to today's app.
function ToTv() {
  useEffect(() => { window.location.replace(oldAppPath() + window.location.search + window.location.hash); }, []);
  return null;
}

/** Take the address away without leaving the page, so Back does not open the link again. */
const dropHash = () => window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);

/** Where to open: the job this device was last in (a push alert sets the same value), else the person's own first screen.
 *  returns: may this device open Returns (P06-returns-gate.js), which has no card and opens only from its saved role. */
function startPlace(access, returns = false) {
  const has = (a) => access.areas.some((x) => x.key === a);
  const over = (key, params) => { const a = access.areas.find((x) => x.key === areaOf(key)); return { tab: a.key, keys: a.root === key ? [] : [key], params }; };
  const hash = window.location.hash, linked = screenForHash(hash, access.canOpen);
  if (linked) { dropHash(); return over(linked, { hash }); }
  const role = read("marathon_role");
  // An alert for one of the hub's other lists opens that list (not built yet: the page that leads to it).
  const list = Object.keys(SCREENS).find((k) => SCREENS[k].role === "warehouse" && SCREENS[k].tab && SCREENS[k].tab === read("tabState:warehouse"));
  const queue = { tab: "orders", keys: read("warehouseHub") ? ["orders.hub", list || "orders.queue"] : [] };
  if (role === ROLES.WAREHOUSE && access.canOpen("orders.queue")) return queue;
  if (role === ROLES.ASSISTANT && access.canOpen("shop.browse")) { const job = savedShopJob(); return { tab: "shop", keys: job && access.canOpen(job) ? [job] : [] }; }
  // Any other job this device was last in, or that an alert saved.
  const saved = screenForRole(role, tabFor(role, read(tabKey(role)), access.canOpen("stock.count.session")));
  if (saved && withReturns(access.canOpen, returns && has("orders"))(saved)) return over(saved);
  const last = read(PLACE);
  if (last && has(last)) return { tab: last, keys: [] };
  if (access.canOpen("shop.browse") && !access.canOpen("orders.queue")) return { tab: "shop", keys: [] };
  if (access.canOpen("orders.queue") && !access.canOpen("shop.browse")) return queue;
  return { tab: has("orders") ? "orders" : access.areas[0].key, keys: [] };
}

function Shell() {
  const engine = useAppEngine();
  // Shipment Release needs an answer first (useHoldAccess): a device last left there opens it when the answer is yes.
  const [atHold] = useState(() => read("marathon_role") === "stock_hold" && !window.location.hash);
  const [stockSeen, setStockSeen] = useState(atHold);
  const stockHoldAllowed = useHoldAccess(engine, stockSeen);
  const app = { ...engine, stockHoldAllowed };
  const access = accessFor(app);
  const areaKeys = access.areas.map((a) => a.root).join(",");
  const areas = useMemo(() => access.areas, [areaKeys]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [savedRole] = useState(() => read("marathon_role")), returns = returnsOpen(savedRole, app);   // as the app opened: the role is ours from then on
  const [start] = useState(() => startPlace(access, returns));
  const nav = useNavState(areas, start);
  useEffect(() => { if (nav.tab === "stock") setStockSeen(true); }, [nav.tab]);
  const holdDue = useRef(atHold);
  useEffect(() => { if (holdDue.current && stockHoldAllowed) { holdDue.current = false; nav.open("stock.shipment"); } }, [stockHoldAllowed, nav]);
  const [hub, setHub] = useState(() => read("warehouseHub"));
  // The same saved value the old hub picker writes.
  const pickHub = useCallback((h) => { try { localStorage.setItem("warehouseHub", h); } catch { /* not remembered */ } setHub(h); }, []);

  // A permission taken away closes its screens at once.
  const cardKeys = [...access.cards].sort().join(",");
  useLayoutEffect(() => { nav.prune(withReturns(access.canOpen, returns)); }, [cardKeys, areas, returns]);   // eslint-disable-line react-hooks/exhaustive-deps
  // An address tapped while the app is open (an alert, an email).
  const may = useRef(access.canOpen); may.current = access.canOpen;
  useEffect(() => { const on = () => { const h = window.location.hash, key = screenForHash(h, may.current); if (!key) return; dropHash(); nav.open(key, { hash: h }); }; window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, [nav]);

  const loseHub = useCallback(() => { setHub(null); nav.popToRoot("orders"); }, [nav]);

  const stack = nav.stacks[nav.tab] || [];
  const top = stack[stack.length - 1]?.key || "";
  const inHub = nav.tab === "orders" && !!hub && stack.some((s) => isHub(s.key));
  const inShop = nav.tab === "shop" && access.canOpen("shop.browse");
  // What must stay while another tab is in front: { shop, hub, <a package's host> }.
  const [held, setHeld] = useState({});
  const hold = useCallback((id, on) => setHeld((h) => (!!h[id] === !!on ? h : { ...h, [id]: !!on })), []);
  const orderOn = useOrderStart(inShop, top, !!held.shop);
  useEffect(() => { if (inShop) saveShopJob(top); }, [inShop, top]);
  useEffect(() => { const t = stockTabOf(top); if (t) try { localStorage.setItem(tabKey("stock"), t); } catch { /* not remembered */ } }, [top]);
  const holdShop = useCallback((on) => hold("shop", on), [hold]), holdHub = useCallback((on) => hold("hub", on), [hold]);
  const hubOn = !!hub && (inHub || held.hub);
  const role = inHub ? ROLES.WAREHOUSE : inShop ? ROLES.ASSISTANT : hubOn ? ROLES.WAREHOUSE : null;
  const { setRole } = app;
  // The engine can also change the role itself (a Missing Products link): that opens the screen, then the role is ours again.
  const ours = useRef(app.role);
  useLayoutEffect(() => {
    const theirs = app.role !== ours.current && app.role !== role ? screenForRole(app.role) : null;
    ours.current = role; if (app.role !== role) setRole(role);
    if (theirs && access.canOpen(theirs)) nav.open(theirs);
  }, [app.role, role, setRole]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(PLACE, nav.tab); } catch { /* not remembered */ } }, [nav.tab]);
  useEffect(() => { if (!areas.some((a) => a.key === nav.tab)) nav.setTab(areas[0].key, {}); }, [areas, nav]);

  const goHome = useCallback(() => nav.popToRoot(), [nav]);
  const incomingHere = useMemo(() => {
    if (!app.orders || !app.orderNetwork) return 0;
    return app.orders.filter((o) => o.status === STATUS.INCOMING && o.customerName !== "Shop Refill").length;
  }, [app.orders, app.orderNetwork]);

  const manage = areas.length > 0 && ["you.insights", "you.customers", "you.broadcast", "you.social", "you.cards", "you.team", "you.network"].some(access.canOpen);
  useRootHost(useMemo(() => ({ ...app, access, areas, hub, pickHub, manage, drawn }), [app, access, areas, hub, pickHub, manage]));
  const label = (a) => (a.key === "you" && manage ? "Manage" : a.label);

  return (
    <InsightsLogProvider authReady={app.insightsAuthReady}>
    <NavProvider nav={nav}>
      <CopyWatch />
      {orderOn && access.canOpen("shop.browse") && <ShopHost products={app.products} orders={app.sharedOrders} onExit={goHome} onHeld={holdShop} />}
      {hubOn && access.canOpen("orders.queue") && <HubHost key={hub} products={app.products} onExit={goHome} onLost={loseHub} onHeld={holdHub} />}
      {/^(orders|stock|products|you)\.home$/.test(top) && <HomeHost app={app} />}
      {SCREEN_HOSTS.filter((h) => held[h.id] || stack.some((s) => h.for.test(s.key))).map((h) => <HostSlot key={h.id} h={h} app={app} onExit={goHome} hold={hold} />)}
      <main className="nx-stage">
        {areas.map((a) => (
          <div key={a.key} className="nx-tabpane" data-on={nav.tab === a.key ? "" : undefined} inert={nav.tab === a.key ? undefined : ""}>
            <Stack tab={a.key} screens={SCREEN_COMPONENTS} missing={NotBuilt} />
          </div>
        ))}
      </main>
      <Tabs areas={areas} label={label} nav={nav} incoming={access.canOpen("orders.queue") ? incomingHere : 0} />
      <JobPill />
      <PushBanner banner={app.foregroundPush.banner} onOpen={app.foregroundPush.open} onDismiss={app.foregroundPush.dismiss} />
      <ClockWarningBanner />
      {!mayPair() && orderOn && inShop && !jobOf(top) && <BtHandoffStatus />}
    </NavProvider>
    </InsightsLogProvider>
  );
}

/** The two notices that can appear over any screen today: a new version, and a product that came back to life. */
function Notices() {
  useEffect(() => {
    const update = () => showToast({ icon: "restock", text: "Update available", action: { text: "Refresh", onClick: () => { const w = window.__pwaWaiting; if (w) w.postMessage("skipWaiting"); else window.location.reload(); } } }, 0);
    const alive = (e) => { const p = e?.detail?.productId ? resolveProductById(e.detail.productId) : null; showToast({ text: `${p?.name || "A deactivated product"} was deactivated. Receiving stock made it active again. Refills and ordering resume.` }, 8000); };
    window.addEventListener("pwa-update-available", update); window.addEventListener(REACTIVATED_EVENT, alive);
    return () => { window.removeEventListener("pwa-update-available", update); window.removeEventListener(REACTIVATED_EVENT, alive); };
  }, []);
  return null;
}
function HostSlot({ h, app, onExit, hold }) {
  const onHeld = useCallback((on) => hold(h.id, on), [hold, h.id]);
  useEffect(() => () => hold(h.id, false), [hold, h.id]);
  return <Boundary quiet name={h.id}><Suspense fallback={null}><h.Host app={app} onExit={onExit} onHeld={onHeld} /></Suspense></Boundary>;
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
  const el = useRef(null), was = useRef(null), rest = useRef(0);
  useLayoutEffect(() => { document.documentElement.classList.add("nx"); }, []);
  useEffect(watchDoubleTap, []);
  const fit = useCallback(() => {
    const vv = window.visualViewport;
    const typing = () => { const a = document.activeElement; return !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|radio|file|button)$/.test(a.type); };
    const n = el.current; if (!n) return;
    const up = !!vv && window.innerHeight - vv.height > 120 && typing(), seen = up ? vv.offsetTop : 0;
    const over = measureOver(seen, up), top = Math.max(seen, over);   // below what lies above the app (lead-frame-over.js)
    // Everything has just moved: a tap already on its way was meant for what stood there before.
    if (!up) { if (was.current !== null && was.current !== over) { n.toggleAttribute("data-moving", true); clearTimeout(rest.current); rest.current = setTimeout(() => n.toggleAttribute("data-moving", false), 400); } was.current = over; }
    n.toggleAttribute("data-kb", up); n.toggleAttribute("data-over", over > 0);
    n.style.top = up || over ? `${top}px` : ""; n.style.bottom = up ? "auto" : ""; n.style.height = up ? `${seen + vv.height - top}px` : "";
    n.style.setProperty("--m-bot", up ? "0px" : "");
    if (up) document.activeElement.scrollIntoView({ block: "nearest" });
  }, []);
  useOver(fit);
  useEffect(() => {
    const vv = window.visualViewport; if (!vv) return undefined;
    vv.addEventListener("resize", fit); vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, [fit]);
  return (
    <div className="nx-app" ref={el}>
      {["nx-float", "nx-sheets", "nx-covers", "nx-menus", "nx-alerts", "nx-toasts"].map((id) => <div key={id} id={id} className="nx-layer" />)}
      {children}
      <Toasts />
      <LeaveAlert />
    </div>
  );
}

/** #admin asks for the owner's Google account, unless the owner is already signed in: the same rule as today. */
function Gate({ children }) {
  const { isSuperAdmin } = usePermissions();
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => { const on = () => setHash(window.location.hash); window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  return hash === "#admin" && !isSuperAdmin ? <OwnerSignIn onCancel={() => { window.location.hash = ""; }} /> : children;
}

export default function App() {
  if (window.location.pathname === "/privacy") return <PrivacyPage />;
  return (
    <>
      <UpdateBanner />
      <ResumeUpdatingMarker />
      <AuthGate renderTv={() => <ToTv />} LoginScreen={SignIn}>
        <FrameBoundary name="The app">
          <Gate><Frame><Shell /><Notices /><StoreNotes /></Frame></Gate>
          {mayWrite("productOutbox") && <PhotoQueuePill />}
          {/* It covers everything and has no Close: this key goes on only when every key inside it has passed. */}
          {mayWrite("intakePopup") && <IntakeRefillSheet />}
        </FrameBoundary>
      </AuthGate>
    </>
  );
}
