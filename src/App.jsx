// THE STYLE SHEETS OF THE FIRST LOAD, before any other import: a sheet that only a screen's own file imports would come with
// that screen, and the others would lose it. The order decides which rule wins (src/styles/firstLoadStyles.test.js).
import "./styles/r3-tabs.css";
import "./styles/r3-photos.css";
import "./styles/r3-sheets.css";
import "./styles/tabs/b2.css";
import "./styles/tabs/wall.css";
import "./styles/tabs/look.css";
import "./styles/tabs/manage.css";
import "./styles/photo-viewer.css";
import "./styles/available-at.css";
import { useOpenAtTop } from "./components/sky/openAtTop.js";
import { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from "react";
import { ref, onValue, query, orderByKey, startAt, endAt } from "firebase/database";
import { useActiveStore } from "./utils/activeStore";
import { signInWithPopup, signOut } from "firebase/auth";
import { database, auth, googleProvider } from "./firebase";
import { REACTIVATED_EVENT } from "./utils/deactivation";
import { photoReplacementQueue } from "./utils/photoReplacement";
import { replaceProductPhotoInApp, keepProductPhotoInApp, staffName } from "./utils/photoReplacementBrowser";
import { setServerTimeOffsetMs } from "./utils/serverTime";
import { useMirroredPath } from "./offline/useMirroredPath";
import { MirrorDot } from "./offline/MirrorDot.jsx";
import { ResumeUpdatingMarker } from "./offline/ResumeUpdatingMarker.jsx";
import PhotoQueuePill from "./createProduct/PhotoQueuePill.jsx";
import IntakeRefillSheet from "./components/stock/IntakeRefillSheet.jsx";
import { lazyScreen, setPreloadScreens } from "./utils/lazyScreen.jsx";
import ScreenFrame from "./components/sky/ScreenFrame.jsx";
import { hashScreenOf, preloadListFor, dailyOf } from "./components/sky/openingScreen.js";
import { InsightsLogProvider } from "./insights/InsightsLogProvider";
import UpdateBanner from "./update/UpdateBanner";
import ClockWarningBanner from "./components/ClockWarningBanner";
import AuthGate from "./components/AuthGate";
import { usePermissions } from "./components/PermissionsContext";
import { useBrandCheckCount } from "./components/concrete/BrandCheckTab";
import { canVerifyBrand, useConcreteLiveSet } from "./components/concrete/concreteStore";
import { BRAND_CHECK_TAB, CONCRETE_PRODUCTS_CARD } from "./config/temporaryCards";
import { isSuperAdmin as isSuperAdminEmail } from "./config/superAdmins";
import { hasSlipScope } from "./components/cardrecon/slipScope";
import { usePrefetchSlipTerminals } from "./components/cardrecon/slipTerminals";
import { blackFridayApi } from "./components/blackFriday/blackFridayApi";
import { bfCandidatesApi } from "./components/bfCandidates/bfCandidatesApi";
import { enginePolicyVisibleForViewer } from "./config/enginePolicy";
import AppErrorBoundary from "./AppErrorBoundary";
import { displayChecksVisibleForViewer, primeDisplayCheckSwitches } from "./config/displayChecks";
import HubCleanupCard from "./components/stock/HubCleanupCard";
import { hubSneakerCountVisibleForViewer } from "./config/hubSneakerCount";
import StockHoldCard from "./components/stock/StockHoldCard";
import DisplayRegistrationCard from "./components/stock/DisplayRegistrationCard";
import { stockAuditVisibleForViewer } from "./config/stockAudit";
import { useShopifyAwaitingCount } from "./components/shopify/shopifyAwaitingCount.js";
import { isCardHidden, isRoleHidden } from "./components/hiddenCards";
import { STOCK_HOLD_ENABLED, canReleaseStockHold } from "./config/stockHold";
import { loadHoldConfig } from "./components/stock/stockHoldStore";
import { isPineDesignerRow } from "./components/stock/pineDesignerCore";
import { isHub3PullRow } from "./components/stock/firstBatchCore";
import NotificationSettingsRow from "./push/NotificationSettingsRow";
import PushBanner from "./push/PushBanner";
import { usePushRegistration } from "./push/usePush";
import { usePushMute } from "./push/useMute";
import { useForegroundPush } from "./push/useForegroundPush";
import { isMissingProductsHash } from "./utils/missingProductsRoute";
import { hasStockAccess } from "./components/stock/stockAccess";
import SkyHome from "./components/sky/SkyHome.jsx";
import { parentOf, requestHomePanel, takeHomePanel, isAdminDesignScreen } from "./components/sky/skyNav.js";
import { SkyShellHeader } from "./components/sky/Sky.jsx";
import { useNetwork } from "./utils/useNetwork";
import { TV_ORDER_KEY_START, TV_ORDER_KEY_END } from "./utils/tvOrdersRange";
import { subscribeRangesWithRetry } from "./utils/listenerRetry";
import { tvOrderKeyRanges, keyInOrderRanges, tvSectionFromSearch, isSharedSequenceOrderKey } from "./utils/orderNumbering";
import { siblingOrderShop, mergeSharedOrders, withSharedRange, boardShowsOrder, tvSectionForShop } from "./utils/sharedOrders";
import { useRefillRequests } from "./components/stock/useStock";
import { SALE_RAISED_REQUESTS } from "./config/saleRaisedRequests";
import { useTaxonomy } from "./components/admin/useTaxonomy";
import { STOCK_LOCATOR_NAME } from "./components/stockLocator/locatorName.js";
import { ProductPhoto, STATUS, FONT, BG, CARD, BLUE, BORDER, RADIUS, GLOW, useAuthReady, resolveProductById, useProducts, useOrders, getSADateString, useRestockLogRaw, tsMs, useReturnsLog, RoleIcons } from "./screens/base.jsx";

const photoReplacementActions = { replace: replaceProductPhotoInApp, keep: keepProductPhotoInApp, nameOf: staffName };

const ROLES = { ADMIN: "admin", ASSISTANT: "assistant", WAREHOUSE: "warehouse", CUSTOMER: "customer", DISPLAY: "display", INSIGHTS: "insights", SOURCE: "source", RETURNS: "returns", CUSTOMERS_DB: "customers_db", BROADCAST_GROUPS: "broadcast_groups", USER_MANAGEMENT: "user_management", STOCK: "stock", HEALTH: "health", ATTENTION: "attention", MARKETING: "marketing", BARCODES: "barcodes", LABEL_PRINT: "label_print", AI_STUDIO: "ai_studio", DISPLAY_CHECKS: "display_checks", HUB_SNEAKER_COUNT: "hub_sneaker_count", STOCK_HOLD: "stock_hold", DISPLAY_REGISTRATION: "display_registration", SHOPIFY_PUBLISH: "shopify_publish", ENGINE_POLICY: "engine_policy", MISSING_PRODUCTS: "missing_products", TOTAL_STOCK: "total_stock", STOCK_LOCATOR: "stock_locator", SOCIAL: "social", CARD_RECON: "card_recon", CARD_SLIP: "card_slip", TV_AD: "tv_ad", STOCK_AUDIT: "stock_audit", PRICE_LABELS: "price_labels" };

// Each role tile maps to a permission string. Tiles are hidden when the
// signed-in user lacks the permission. Super-admin (isSuperAdmin — Junid or Jafer)
// bypasses every check via hasPermission's email shortcut.
// TV Display and Customer are auxiliary admin-only tiles — no dedicated perm
// in the spec, so they ride on product_admin (admin and super_admin only).
const ROLE_TO_PERMISSION = {
  [ROLES.ASSISTANT]:        "store_assistant",
  [ROLES.WAREHOUSE]:        "warehouse",
  [ROLES.SOURCE]:           "source",
  [ROLES.RETURNS]:          "place_orders",
  [ROLES.INSIGHTS]:         "insights",
  [ROLES.DISPLAY]:          "product_admin",
  [ROLES.CUSTOMER]:         "product_admin",
  [ROLES.CUSTOMERS_DB]:     "customer_data",
  [ROLES.ADMIN]:            "product_admin",
  [ROLES.BROADCAST_GROUPS]: "broadcast",
  [ROLES.USER_MANAGEMENT]:  "user_management",
  // Card Recon — the FNB batch-slip capture. Its own dedicated permission
  // (manager grant, per-user only, never in a role preset), NOT stockRole:
  // the screen writes nothing itself — the cardBatchCapture callable re-checks
  // the same permFlags scalar server-side.
  [ROLES.CARD_RECON]:       "card_recon",
  // NOTE: ROLES.STOCK is intentionally NOT permission-mapped here — opening the Stock
  // section is gated by /users/{uid}/stockRole (warehouse|admin), computed as
  // canAccessStock, NOT by an app permission, so the seed counters (stockRole
  // warehouse) keep access. ROLES.BARCODES is open to everyone (reprint is read-only).
};

// ─── TV ORDERS (BANDWIDTH-SCOPED) ────────────────────────────────────────────
// The always-on TV kiosk's variant of useOrders: an orderByKey range that
// keeps customer orders (numeric daily keys "001"…"999") and excludes the
// clothing-refill carts (keys "R###-…") SERVER-SIDE. The TV never showed
// refill rows anyway (TvWithAutoCollect drops customerName === "Shop Refill"),
// but the full-node listen still downloaded them — measured 2026-08-13:
// 2,150 KB per sync, of which only 465 KB were customer orders, re-paid on
// every kiosk boot/auto-update reload. See src/utils/tvOrdersRange.js for
// the range's correctness argument. Key queries need no .indexOn, and the
// live /orders rule allows any query for users with no destShop pin (the
// anonymous TV session). Same sorted-array shape as useOrders; the legacy
// {items:[…]} migration is long done (every live key is per-id), so the
// migration branch is deliberately absent here.
function useTvOrders() {
  const authReady = useAuthReady();
  const [orders, setOrders] = useState([]);

  const shapeTvOrders = useCallback((data) => (
    data
      ? Object.values(data).filter((o) => o?.status !== "cancelled").filter(Boolean)
          .sort((a, b) => tsMs(b?.createdAt) - tsMs(a?.createdAt))
      : []
  ), []);

  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // THE TV IS THE WORST CASE THIS WORK EXISTS FOR. It is always on, it
  // auto-reloads, and every reload re-pays the key range — 465 KB of customer
  // orders out of the 2,150 KB the unscoped listen used to cost (measured
  // 2026-08-13). On a mirrored device the range is applied to the LOCAL copy
  // of /orders instead, by the same key comparison the server query uses, so
  // the rows are identical and the reload costs nothing.
  const mirrored = useMirroredPath("orders", authReady);
  const live = mirrored.verdict === "fallback";

  useEffect(() => {
    if (live || !mirrored.settled) return;
    const data = mirrored.value;
    if (!data) { setOrders(Object.assign([], { answered: true })); return; }   // an empty answer is still an answer
    // The SAME bound as the server query. TV_ORDER_KEY_END's \uf8ff is
    // invisible in an editor and must never be "tidied" — see
    // src/utils/tvOrdersRange.js for why the range is what it is.
    const inRange = {};
    for (const [key, value] of Object.entries(data)) {
      // Numeric keys only: website orders (code keys) are on no TV board since
      // 30 Nov 2026 (utils/tvBoardOrders.js), so the kiosk no longer reads them.
      if (key >= TV_ORDER_KEY_START && key <= TV_ORDER_KEY_END) inRange[key] = value;
    }
    setOrders(Object.assign(shapeTvOrders(Object.keys(inRange).length ? inRange : null), { answered: true }));
  }, [live, mirrored.settled, mirrored.value, shapeTvOrders]);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    // The numeric range only — a key range, no index. The two website-order
    // code ranges it used to read too are gone: website orders are on no TV
    // board since 30 Nov 2026 (utils/tvBoardOrders.js), so not downloading
    // them is the first half of that rule; tvBoardOrders is the second.
    const ranges = [[TV_ORDER_KEY_START, TV_ORDER_KEY_END]];
    // Each range has its own listener and its own retry (utils/listenerRetry.js):
    // a refused range never tears down or re-downloads one that is answering,
    // and its last rows stay on screen while it is retried.
    return subscribeRangesWithRetry({
      ranges,
      open: ([a, b], i, onSnap, onErr) => onValue(
        query(ref(database, "orders"), orderByKey(), startAt(a), endAt(b)),
        (snap) => onSnap(snap.val() || {}),
        onErr,
      ),
      // A range answering while another is refused is a working board with
      // real rows (partial), not a refused one (Sonnet review, #1027).
      // Answered once no range is still loading; a refused one beside answering
      // ones is "partial" (CodeRabbit, #1027).
      onRows: (parts, failing, loading) => setOrders(Object.assign(shapeTvOrders(Object.assign({}, ...parts.filter(Boolean))),
        { answered: loading === 0, partial: failing > 0 })),
      onError: (err) => {
        console.warn("Firebase read error on /orders (TV key range):", err);
        setOrders((prev) => (prev.answered
          ? Object.assign(prev.slice(), { answered: true, partial: true })
          : Object.assign(prev.slice(), { error: true, errorCode: err?.code || "error" })));
      },
    });
  }, [authReady, live, shapeTvOrders]);
  return orders;
}

// ─── A SECTION'S OWN TV BOARD ────────────────────────────────────────────────
// useTvOrders above is the board every kiosk runs today, and Section 2's: the
// shared 001–999 keys, untouched. A store with its own number sequence keys
// its orders with a prefix ("P001", "C001"), which that range never reaches —
// so Section 2's board shows exactly what it always has, and a Section 1 board
// (kiosk URL ?section=1#tv) reads one key range per prefixed store in its
// section instead. Same two sources, same bound on both, same row shape;
// refill carts ("R…") are outside every range. Ranges: utils/orderNumbering.js.
function useSectionTvOrders(section) {
  const authReady = useAuthReady();
  const [orders, setOrders] = useState([]);
  // The LIVE registry (a kiosk mounts nothing else that reads it): a prefix
  // the owner changes, or a store added later, reaches this board.
  const { registry: tvNetwork } = useNetwork();
  const ranges = useMemo(() => withSharedRange(tvOrderKeyRanges(tvNetwork, section), section), [tvNetwork, section]);
  const shape = useCallback((data) => (
    Object.values(data || {}).filter((o) => o?.status !== "cancelled").filter(Boolean).filter((o) => boardShowsOrder(tvNetwork, section, o)).sort((a, b) => tsMs(b?.createdAt) - tsMs(a?.createdAt))
  ), [tvNetwork, section]);
  const mirrored = useMirroredPath("orders", authReady);
  const live = mirrored.verdict === "fallback";

  useEffect(() => {
    if (live || !mirrored.settled) return;
    const inRange = {};
    for (const [key, value] of Object.entries(mirrored.value || {})) {
      if (keyInOrderRanges(key, ranges)) inRange[key] = value;
    }
    setOrders(Object.assign(shape(inRange), { answered: true }));
  }, [live, mirrored.settled, mirrored.value, shape, ranges]);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    // One listener per range, merged by key before shaping.
    // One listener per range, each with its own retry (utils/listenerRetry.js).
    return subscribeRangesWithRetry({
      ranges,
      open: (r, i, onSnap, onErr) => onValue(
        query(ref(database, "orders"), orderByKey(), startAt(r.start), endAt(r.end)),
        (snap) => onSnap(snap.val()),
        onErr,
      ),
      // Answered once no range is still loading; a refused one beside answering
      // ones is "partial" (CodeRabbit, #1027).
      onRows: (parts, failing, loading) => setOrders(Object.assign(shape(Object.assign({}, ...parts.map((p) => p || {}))),
        { answered: loading === 0, partial: failing > 0 })),
      onError: (err) => {
        console.warn("Firebase read error on /orders (section TV key range):", err);
        setOrders((prev) => (prev.answered
          ? Object.assign(prev.slice(), { answered: true, partial: true })
          : Object.assign(prev.slice(), { error: true, errorCode: err?.code || "error" })));
      },
    });
  }, [authReady, live, shape, ranges]);
  return orders;
}

// ─── SERVER TIME BINDING ──────────────────────────────────────────────────────
// The ONE place /.info/serverTimeOffset is read. Everything that writes a
// timestamp goes through src/utils/serverTime.js, which this feeds — see the
// rationale there. Bound at module load (the firebase handle is live from
// import) so the offset is settled before the first order of the day; until it
// lands the offset is 0, i.e. the old device-clock behaviour, never a blocked
// sale. `database` is imported above, so this cannot run before init.
onValue(ref(database, ".info/serverTimeOffset"), (snap) => setServerTimeOffsetMs(snap.val()));

// ─── CUSTOMERS VIEW ───────────────────────────────────────────────────────────
const CUSTOMERS_SESSION_KEY = "customersAuth";

// The Shipment Release card's delegate check: /settings/stockHold/config read
// once per session per account (RoleSelector remounts on every Home visit).
let stockHoldConfigOnce = null;

function RoleSelector({ onSelect, orders, returnsLog, products, hasPermission, canAccessStock, isSuperAdmin, push, mute }) {
  // "Up" from an Admin card lands on the Admin panel (skyNav.js).
  const [homePanel] = useState(() => takeHomePanel());
  const { user: homeUser, permRecord: homePerm, signOut: homeSignOut, deviceIdentity: homeDevice } = usePermissions();
  // Engine Policy's tile gate reads the FIREBASE AUTH email and the permFlags
  // MIRROR — not hasPermission, not the permissions array, not stockRole. The
  // flag is the same scalar the server callable checks, so the two can never
  // disagree about a grant. See src/config/enginePolicy.js.
  const enginePolicyViewer = { email: homeUser?.email, permFlags: homePerm?.permFlags };
  // Who-am-I, home only (owner directive 2026-08-08): the global "Signed in:"
  // pill is gone, so the bare name in the hero of BOTH home branches is the one
  // identity signal in the app. Hoisted above the isDesktop split — it used to
  // live inside the desktop branch, so the mobile HomeSignOutRow's `name` was
  // silently resolving to the global window.name (empty string).
  const name = homePerm?.displayName || homePerm?.username || homeUser?.email?.split("@")[0] || "there";
  const today = getSADateString();
  const incoming = orders ? orders.filter(o => o.status === STATUS.INCOMING).length : 0;
  // Source badge = today's restock requests (sale-driven, 2026-07-30: counts
  // restock_log, which the POS writes on a real sale). On-holds are no longer
  // added here — a hold is an ordinary refill request in the hub queue now
  // (owner spec 2026-08-08), not a separate class of Source work.
  const restockToday = useRestockLogRaw(today);
  // Card Slip: start its ~2 KB registry read now, so the screen is ready at the tap.
  usePrefetchSlipTerminals(hasSlipScope(homePerm), homeUser?.uid);
  // "To restock" counted today's POS sale rows — every sale read as a restock
  // request. With sale-raised requests OFF (config/saleRaisedRequests.js) only
  // the scan raises requests, so the badge counts the open requests themselves
  // (mirrored node — no extra download).
  const openRefillRequests = useRefillRequests("open");
  const sourceBadge = SALE_RAISED_REQUESTS
    ? (restockToday || []).length
    // A Hub 3 → Hub 1 / Hub 2 sneaker ask is Hub 3's work, not Source's (5 Dec 2026).
    // An old-designer row to Hub 3 is the hub's work, on its Concrete tab (5 Dec 2026).
    : (openRefillRequests || []).filter((r) => r && !r.shadow && !isHub3PullRow(r) && !isPineDesignerRow(r)).length;
  // assistant badge = today's placed orders. A wall-walk display request
  // (displayRequestCore.js) is a warehouse task, not a placed order.
  const assistantBadge = orders ? orders.filter(o =>
    o.createdAt && o.createdAt.slice(0,10) === today && o.wallWalk !== true
  ).length : 0;

  // The per-store display-check switches (/displayChecks_settings/{store}/enabled)
  // are read once here, so a store switched on by the owner (Concrete) shows its
  // tile without anyone opening the module first. Re-renders when they land.
  const [, setDcPrimed] = useState(0);
  useEffect(() => {
    let alive = true;
    primeDisplayCheckSwitches().then(() => { if (alive) setDcPrimed((n) => n + 1); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Display Checks card — behind the master flag + the module's own access gate
  // (super-admin, or a store-scoped display_checks grant). Dark by default. The
  // badge slot is intentionally omitted (wired to nothing yet — a later PR feeds
  // it the store's outstanding count).
  const dcVisible = displayChecksVisibleForViewer(
    { email: homeUser?.email, permissions: homePerm?.permissions, destShop: homePerm?.destShop }
  );

  // Junid 5 Nov: on the PHONE the admin hub shows neither the Hub Count &
  // Displays card nor the Shipment Release card ("remove the card from
  // there, don't delete the code"). Both are still built below and still
  // shown on iPad/desktop; the phone simply doesn't mount them.
  // TEMPORARY — Hub Sneaker Count card. Its own card rather than a role tile
  // because it carries live state (hub picker + N-of-M progress) that a tile
  // cannot show. Admin-only, matching the rule that gates its writes; goes dark
  // with the whole feature when HUB_SNEAKER_COUNT_ENABLED is flipped off.
  const hubCountVisible = hubSneakerCountVisibleForViewer({
    email: homeUser?.email,
    stockRole: isSuperAdmin ? "admin" : (homePerm?.stockRole || null),
  });
  // ONE card for the merged Display Register + Hub Sneaker Count feature
  // (owner spec 2026-08-06): displays are hub stock now, and registering,
  // counting and leftovers live behind a single entry point.
  const hubCountCard = hubCountVisible
    ? <HubCleanupCard onOpen={() => onSelect(ROLES.HUB_SNEAKER_COUNT)} />
    : null;
  // TEMPORARY — the Shipment Release card (count-integrity hold lane), beside
  // the count card. The card gates ITSELF (owner email or a named delegate in
  // /settings/stockHold/config) and renders null for everyone else, so no
  // per-viewer wiring is needed here beyond the identity.
  // The Shipment Release HOME CARD (Junid, 12 Nov: restored as an ordinary
  // Admin hub card). Same gate the old live card applied to itself —
  // canReleaseStockHold: the owner on the email, or a uid named in
  // /settings/stockHold/config/delegates. The owner needs no read; anyone
  // else costs one small one-shot read of that config node.
  const [stockHoldAllowed, setStockHoldAllowed] = useState(() => canReleaseStockHold({ email: homeUser?.email, uid: homeUser?.uid }, null));
  useEffect(() => {
    const viewer = { email: homeUser?.email, uid: homeUser?.uid };
    if (canReleaseStockHold(viewer, null)) { setStockHoldAllowed(true); return undefined; }
    if (!STOCK_HOLD_ENABLED || !viewer.uid) { setStockHoldAllowed(false); return undefined; }
    let alive = true;
    // Once per session per account (not on every Home visit).
    if (!stockHoldConfigOnce || stockHoldConfigOnce.uid !== viewer.uid) stockHoldConfigOnce = { uid: viewer.uid, p: loadHoldConfig().catch(() => null) };
    stockHoldConfigOnce.p.then((cfg) => { if (alive) setStockHoldAllowed(canReleaseStockHold(viewer, cfg)); });
    return () => { alive = false; };
  }, [homeUser?.email, homeUser?.uid]);
  const stockHoldCard = STOCK_HOLD_ENABLED
    ? <StockHoldCard viewer={{ email: homeUser?.email, uid: homeUser?.uid }}
                     onOpen={() => onSelect(ROLES.STOCK_HOLD)} />
    : null;
  // Display Registration (2026-08-26): the daily display-wall lane — register
  // what went on display when new stock arrives, fix a wrong size after a
  // recheck. Stock-capable staff only; records facts, never movements.
  const displayRegCard = (canAccessStock || isSuperAdmin)
    ? <DisplayRegistrationCard onOpen={() => onSelect(ROLES.DISPLAY_REGISTRATION)} />
    : null;
  // Shopify Publishing — the online-store push pipeline (clean names,
  // condition grades, nominations). An ordinary row in the Administration
  // group now (owner spec 2026-08-14 — the oversized home card is gone),
  // opening the full-page review tab. Gated super-admin or stockRole admin,
  // mirroring the console write rule on /shopify_publish; the route below
  // re-checks the same gate. The badge is how many products have never been
  // reviewed — a session-cached shallow key read, no node bodies.
  // `shopify_publish` (User Management → Online & Content) is a way in ON ITS
  // OWN. stockRole "admin" stays accepted so nobody loses the card today, but it
  // is no longer the ONLY way to have it: that was the over-grant — a stock
  // WRITE level that also opens the refill-engine kill switch, /stock_targets,
  // /locations, /reports and every /config branch. The console rule on
  // /shopify_publish accepts the same three identities, so the tile, the route
  // and the database agree.
  const shopifyVisible = isSuperAdmin || homePerm?.stockRole === "admin" || hasPermission("shopify_publish");
  const shopifyBadge = useShopifyAwaitingCount(products, shopifyVisible);

  // Social — the content engine's one screen (queue, style library, generator).
  // Same identities as Shopify Publishing, and for the same reason: it reads
  // and writes /social_posts and /social_style_refs, whose console rules name
  // Junid or a stockRole admin. The route below re-checks the same gate.
  const socialVisible = isSuperAdmin || homePerm?.stockRole === "admin";
  // Brand Check's waiting count on the Admin tile — Junid or a stockRole admin.
  // Hidden with the tab (src/config/temporaryCards.js BRAND_CHECK_TAB).
  const brandCheckBadge = useBrandCheckCount(products, BRAND_CHECK_TAB && canVerifyBrand(homeUser, homePerm));

  // TV Ad — writes /settings/tvAd, which the TV screen overlay reads live.
  // Same identity as Social/Shopify: super-admin or stockRole admin, matching
  // the console write rule on /settings/tvAd.
  const tvAdVisible = isSuperAdmin || homePerm?.stockRole === "admin";
  // Photo Replacement's to-do count, from the catalogue already held (no read).
  const photoQueueCount = useMemo(() => photoReplacementQueue(products).length, [products]);

  // Shared, permission-gated role data — rendered as a desktop tile grid or the
  // mobile RoleCard list.
  const stockLocatorVisible = canAccessStock && !isCardHidden("stock", homePerm, isSuperAdmin);
  const groups = [
    { label: "Operations", cards: [
      hasPermission(ROLE_TO_PERMISSION[ROLES.ASSISTANT]) && { key:"assistant", icon:RoleIcons.assistant, name:"Store Assistant", desc:"Place customer orders", badge:assistantBadge, onClick:()=>onSelect(ROLES.ASSISTANT) },
      hasPermission(ROLE_TO_PERMISSION[ROLES.WAREHOUSE]) && { key:"warehouse", icon:RoleIcons.warehouse, name:"Warehouse", desc:"Manage order queue", badge:incoming, onClick:()=>onSelect(ROLES.WAREHOUSE) },
      hasPermission(ROLE_TO_PERMISSION[ROLES.SOURCE])    && { key:"source", icon:RoleIcons.source, name:"Source", desc:"Restock requests", badge:sourceBadge, onClick:()=>onSelect(ROLES.SOURCE) },
      stockLocatorVisible && { key:"stock_locator", icon:RoleIcons.stock_locator, name: STOCK_LOCATOR_NAME, desc:"Find any product in every location", onClick:()=>onSelect(ROLES.STOCK_LOCATOR) },
      // ── RETURNS TILE REMOVED (2026-07-29, owner) ─────────────────────────
      // Nothing goes back to a hub any more, so there is nothing to log:
      // sneakers were never transferred off their hub, and clothing that reaches
      // the shop stays there as shop stock. A tile called "Log returned items"
      // that can only tell you there is nothing to do is a daily dead end.
      //
      // The MODULE IS NOT DELETED — ReturnsView, submitReturn, the date-scoped
      // disp_ reversal, logReturn and the returns_log feed are all intact, and
      // the route below still resolves. Only the way in from the home screen is
      // gone. Restoring it is this one line.
      { key:"barcodes", icon:RoleIcons.barcodes, name:"Barcodes", desc:"Print product barcodes", onClick:()=>onSelect(ROLES.BARCODES) },
      { key:"price_labels", icon:RoleIcons.price_labels, name:"Price Labels", desc:"Print name & price labels", onClick:()=>onSelect(ROLES.PRICE_LABELS) },
      // PRINT LABELS CARD REMOVED (Junid, 9 Dec 2026, S46): Display Registration
      // and Label Print were merged. The whole Print Labels screen (batch queue,
      // quantities, any product, printer choice) now opens from inside Display
      // Registration — its "Labels" button — so this card was a duplicate.
      // Photo Replacement (Junid, 29 Nov 2026) — re-photograph every new product
      // with a good camera; the photo changes everywhere and a full-resolution
      // master is kept. UNGATED, like Stock Audit: every signed-in staff member
      // sees it (the live rules let any staff account write /products children
      // and products/** in Storage). In the MIDDLE of the grid on purpose.
      { key:"photo_replacement", icon:RoleIcons.photo_replacement, name:"Photo Replacement", desc:"Re-photograph new products", badge: photoQueueCount || undefined, onClick:()=>(window.location.hash = "#photo-replacement") },
      // Stock Audit — the two daily shelf-walk lists. UNGATED, beside the other
      // two tiles everyone already has: it is a list of shelves to look at, and
      // the people who walk them are not the people with stock permissions.
      // (Owner, 2026-09-09.) It writes only /settings/stockAudit, which the
      // live rules already open to every signed-in account.
      { key:"stock_audit", icon:RoleIcons.stock_audit, name:"Stock Audit", desc:"Out of stock checks & audit", onClick:()=>onSelect(ROLES.STOCK_AUDIT) },
      dcVisible && { key:"display_checks", icon:RoleIcons.display_checks, name:"Display Checks", desc:"Clothing display checks", onClick:()=>onSelect(ROLES.DISPLAY_CHECKS) },
    ].filter(Boolean) },
    { label: "Insights & Display", cards: [
      hasPermission(ROLE_TO_PERMISSION[ROLES.INSIGHTS]) && { key:"insights", icon:RoleIcons.insights, name:"Internal Insights", desc:"Business analytics", onClick:()=>onSelect(ROLES.INSIGHTS) },
      hasPermission(ROLE_TO_PERMISSION[ROLES.DISPLAY])  && { key:"display", icon:RoleIcons.display, name:"TV Display", desc:"Customer queue screen", onClick:()=>onSelect(ROLES.DISPLAY) },
      hasPermission(ROLE_TO_PERMISSION[ROLES.CUSTOMER]) && { key:"customer", icon:RoleIcons.customer, name:"Track Order", desc:"Live order status & timeline", onClick:()=>onSelect(ROLES.CUSTOMER) },
      // Junid 5 Nov: Display Registration as a tile (its live card is off the
      // hub) — same gate and same screen as the card.
      // Junid 12 Nov: Hub Count and Shipment Release back as ordinary hub
      // cards (their live cards stay off). Same gates as the old live cards:
      // Hub Count = hubSneakerCountVisibleForViewer (owner email, or stockRole
      // admin|warehouse); Shipment Release = canReleaseStockHold (owner email,
      // or a named delegate uid). The routes re-check both.
      (canAccessStock || isSuperAdmin) && { key:"display_registration", icon:RoleIcons.display_registration, name:"Display Registration", desc:"Register display units", onClick:()=>onSelect(ROLES.DISPLAY_REGISTRATION) },
      hubCountVisible && { key:"hub_sneaker_count", icon:RoleIcons.hub_count, name:"Hub Count & Duplicates", desc:"Count hub sneakers · displays · leftovers", onClick:()=>onSelect(ROLES.HUB_SNEAKER_COUNT) },
      stockHoldAllowed && { key:"stock_hold", icon:RoleIcons.stock_hold, name:"Shipment Release", desc:"Central→hub boxes land when you confirm them", onClick:()=>onSelect(ROLES.STOCK_HOLD) },
    ].filter(Boolean) },
    { label: "Administration", cards: [
      hasPermission(ROLE_TO_PERMISSION[ROLES.CUSTOMERS_DB])     && { key:"customers", icon:RoleIcons.customers_db, name:"Customers", desc:"Customer database", onClick:()=>onSelect(ROLES.CUSTOMERS_DB) },
      hasPermission(ROLE_TO_PERMISSION[ROLES.ADMIN])            && { key:"admin", icon:RoleIcons.admin, name:"Admin", desc:"Manage products", badge: brandCheckBadge || undefined, onClick:()=>onSelect(ROLES.ADMIN) },
      canAccessStock                                           && { key:"stock", icon:RoleIcons.stock, name:"Stock", desc:"Inventory & transfers", onClick:()=>onSelect(ROLES.STOCK) },
      // Inventory Health — the AI refill engine's control centre, promoted to its
      // own primary card (owner decision 2026-07-12). Same access as Stock.
      canAccessStock                                           && { key:"health", icon:RoleIcons.health, name:"Inventory Health", desc:"Refill engine & exceptions", onClick:()=>onSelect(ROLES.HEALTH) },
      // Missing Products — its own destination since 22 Nov 2026 (it was a tab
      // inside Inventory Health). Same access as Inventory Health.
      canAccessStock                                           && { key:"missing_products", icon:RoleIcons.missing_products, name:"Missing Products", desc:"At Central, not in the shops — solve or request", onClick:()=>onSelect(ROLES.MISSING_PRODUCTS) },
      // Attention — the BUYING read of the same stock: what to reorder, what's
      // piled up, what isn't selling. Deliberately separate from Inventory
      // Health, which is the refill engine's operational control centre.
      canAccessStock                                           && { key:"attention", icon:RoleIcons.attention, name:"Attention", desc:"Low stock, overstock & non-movers", onClick:()=>onSelect(ROLES.ATTENTION) },
      // Total Stock — the pre-order research read: one number per product, every
      // size, everywhere except Pine and Hub 3. Its own card rather than a Stock
      // tab because it answers a BUYING question, not a warehouse one (owner
      // decision 2026-08-22). Same access as Stock; read-only end to end.
      canAccessStock                                           && { key:"total_stock", icon:RoleIcons.total_stock, name:"Total Stock", desc:"One total per product", onClick:()=>onSelect(ROLES.TOTAL_STOCK) },
      // Marketing — the products picked out of Attention, in two fixed lists
      // (Marketing / Display). Picking happens on the Attention grid; this card
      // is where you review what was picked.
      canAccessStock                                           && { key:"marketing", icon:RoleIcons.marketing, name:"Marketing", desc:"Picked for advertising & display", onClick:()=>onSelect(ROLES.MARKETING) },
      // Shopify Publishing — the online-store review queue. Badge = products
      // whose names have never been reviewed (null while loading → no badge).
      // New Arrivals — every upload, its generated photo, and Junid's one
      // Approve. Junid or the Shopify Publishing grant (Approve ends in a
      // Shopify publish); the callables re-check the same grant server-side.
      // The old New Arrivals card (uploads, generated photo, approve) has no way in any more: Junid, 25 Dec 2026, "remove
      // the New Arrivals tab and name the Black Friday tab New Arrivals". Its code and data are left alone. Keys, hashes,
      // data paths and callables of the renamed card stay "black_friday" / "bf_*": only the words people read changed.
      // Black Friday 2026 — Junid approves each stock-price group; the Mac mini posts
      // the approved ones to the 14 WhatsApp groups. Super-admin only (the
      // bfCampaign* callables re-check it server-side).
      // CONCRETE PRODUCTS — TEMPORARY (Junid, 20 Nov 2026): mark which clothing
      // is Concrete-only. Junid or a stockRole admin (canVerifyBrand — the
      // mark IS the brand check). One flag removes tile and route:
      // src/config/temporaryCards.js CONCRETE_PRODUCTS_CARD.
      CONCRETE_PRODUCTS_CARD && canVerifyBrand(homeUser, homePerm) && { key:"concrete_products", icon:RoleIcons.concrete_products, name:"Concrete Products", desc:"Temporary · mark clothing Concrete-only", onClick:()=>(window.location.hash = "#concrete-products") },
      isSuperAdmin                                             && { key:"black_friday", icon:RoleIcons.black_friday, name:"New Arrivals", desc:"Price groups · approve · WhatsApp", onClick:()=>(window.location.hash = "#black-friday") },
      // BF Candidates (Junid, 23 Nov 2026): stock that isn't moving → ONE in-store sale price until Mon 30 Nov.
      isSuperAdmin                                             && { key:"bf_candidates", icon:RoleIcons.bf_candidates, name:"New Arrivals Candidates", desc:"Slow stock · one sale price · stores + WhatsApp", onClick:()=>(window.location.hash = "#bf-candidates") },
      shopifyVisible                                           && { key:"shopify_publish", icon:RoleIcons.shopify_publish, name:"Shopify Publishing", desc:"Clean names · condition · publish", badge:shopifyBadge, onClick:()=>onSelect(ROLES.SHOPIFY_PUBLISH) },
      // Social — generated posts waiting for approval, the style reference
      // library, and the generator. Nothing goes out without approval, so
      // there is deliberately no badge that could read as "something is
      // happening without you".
      socialVisible                                            && { key:"social", icon:RoleIcons.social, name:"Social", desc:"Posts · style library · generate", onClick:()=>onSelect(ROLES.SOCIAL) },
      // The Display Register tile is GONE (owner spec 2026-08-06): displays are
      // hub stock now, and the register merged into the Hub Count & Displays
      // card above (HubCleanupCard). We no longer track what is on display.
      hasPermission(ROLE_TO_PERMISSION[ROLES.BROADCAST_GROUPS]) && { key:"broadcast", icon:RoleIcons.broadcast_groups, name:"Group Broadcast", desc:"Send to WhatsApp groups", onClick:()=>onSelect(ROLES.BROADCAST_GROUPS) },
      hasPermission(ROLE_TO_PERMISSION[ROLES.USER_MANAGEMENT]) && { key:"user_mgmt", icon:RoleIcons.user_management, name:"User Management", desc:"Manage staff accounts", onClick:()=>(window.location.hash = "#admin/users") },
      // Order alerts — WHO is told when a shop places an order, and for which
      // hub. Super-admin ONLY, on the email, exactly like the route below it:
      // this is a decision about other people's phones, and Junid's /users
      // record carries no permissions array, so a permission-keyed gate would
      // lock out the one person the card exists for. GATE 1 of 3; the RTDB rule
      // on /push_assignments is the one that actually enforces it.
      isSuperAdmin && { key:"push_alerts", icon:RoleIcons.push_alerts, name:"Order Alerts", desc:"Who is alerted, and for which hub", onClick:()=>(window.location.hash = "#admin/notifications") },
      // Cost Watch — what Firebase costs, by device and by cause, measured
      // continuously by marathon-cost-watch on the Mac mini. Super-admin ONLY,
      // on the email, for the same reason as the tile above: the breakdown
      // names individual staff devices, and Junid's /users record carries no
      // permissions array, so a permission-keyed gate would lock out the one
      // person the card is for. GATE 1 of 2; the route gate below is the twin.
      isSuperAdmin && { key:"cost_watch", icon:RoleIcons.cost_watch, name:"Cost Watch", desc:"What Firebase costs, and who is spending it", onClick:()=>(window.location.hash = "#admin/cost") },
      // Mirror Fleet — every device's own report of its offline copy, and the
      // one switch that drops the whole fleet back to live reads. Super-admin
      // ONLY, on the email, for the same reason as the two tiles above: the
      // list names individual staff devices. GATE 1 of 3; the route gate and
      // the card's own check are the others, and the RTDB rules on
      // /mirror_devices and /mirror_switch are what actually enforce it.
      isSuperAdmin && { key:"mirror_fleet", icon:RoleIcons.mirror_fleet, name:"Mirror Fleet", desc:"Every device's offline copy, and the kill switch", onClick:()=>(window.location.hash = "#admin/mirror") },
      // Network — sections, the per-location live switches, Concrete's back
      // stock and the credit scope. Super-admin ONLY. GATE 1 of 3; the route
      // gate and the card's own check are the others, and the RTDB rule on
      // /network is what actually refuses the write.
      // Online orders — the staff-feed switch for website orders, the order
      // prefix, and every order that needs a person. Super-admin ONLY. GATE 1
      // of 3; the route gate and the card's own check are the others, and the
      // RTDB rules on /config/onlineOrders and /online_orders refuse the writes.
      isSuperAdmin && { key:"online_orders", icon:RoleIcons.online_orders, name:"Online Orders", desc:"Website orders · staff switch · needs attention", onClick:()=>(window.location.hash = "#admin/online-orders") },
      // Shipping — the numbers a Courier Guy parcel is computed from, a "test an
      // order" panel with live quotes, and the (disabled) live-booking switch.
      // Super-admin ONLY. GATE 1 of 3; the route gate and the card's own check
      // are the others, and the RTDB rule on /config/shipping refuses the write.
      isSuperAdmin && { key:"shipping", icon:RoleIcons.shipping, name:"Shipping", desc:"Courier Guy parcel sizes, boxes, drop-box rule · test an order", onClick:()=>(window.location.hash = "#admin/shipping") },
      isSuperAdmin && { key:"network", icon:RoleIcons.network, name:"Network", desc:"Sections · Solve and Auto-refill per location · Concrete's back stock · credit scope", onClick:()=>(window.location.hash = "#admin/network") },
      // Device codes — the 4-digit code every phone on MC's login needs
      // (src/device/enrolment.js). Junid, or an enrolled device whose person may
      // make codes (MC). GATE 1 of 3; the route below and the deviceEnrolmentAdmin
      // callable (which re-checks the person on every call) are the others.
      (isSuperAdmin || homeDevice?.canManageCodes === true) && { key:"device_codes", icon:RoleIcons.device_codes, name:"Device Codes", desc:"A code for each staff phone · who is on which device", onClick:()=>(window.location.hash = "#admin/devices") },
      // Card Recon — capture the card machine's batch slip, see the variance
      // against the POS tender ledger. Dedicated per-user permission; the
      // figure is OCR'd from the slip, never typed.
      hasPermission(ROLE_TO_PERMISSION[ROLES.CARD_RECON]) && { key:"card_recon", icon:RoleIcons.card_recon, name:"Card Recon", desc:"Batch slip capture · variance", onClick:()=>onSelect(ROLES.CARD_RECON) },
      // Card Slip — ONE till's daily slip (photo + the card total it prints),
      // for an account Junid has given that till (/users/{uid}/cardSlipTills).
      // Not a permission in the catalogue: the scope is a list of tills, and
      // the cardBatchCapture callable refuses every till outside it. GATE 1 of
      // 2; the route gate below is the twin.
      hasSlipScope(homePerm) && { key:"card_slip", icon:RoleIcons.card_slip, name:"Card Slip", desc:"Send today's card slip for your till", onClick:()=>onSelect(ROLES.CARD_SLIP) },
      tvAdVisible && { key:"tv_ad", icon:RoleIcons.tv_ad, name:"TV Ad", desc:"Overlay creative · schedule", onClick:()=>onSelect(ROLES.TV_AD) },
      // AI Studio — super-admin sees every tool; `photo_generation` sees the
      // Photo Studio and NOTHING else (the view filters its own tool list, and
      // the description below changes to match so the card never promises a tab
      // that will not be there). Name Cleanup, Reorder and Style Kit stay
      // super-admin, so this grant buys exactly one capability.
      (isSuperAdmin || hasPermission("photo_generation")) && { key:"ai_studio", icon:RoleIcons.ai_studio, name:"AI Studio", desc: isSuperAdmin ? "Photos · Names · Reorder · Voice" : "Regenerate product photos", onClick:()=>onSelect(ROLES.AI_STUDIO) },
      // ── ENGINE POLICY — GATE 1 OF 3 ──────────────────────────────────────
      // The tile does not render for anyone else. It calls the SAME function
      // the route gate calls (src/config/enginePolicy.js) so the two can never
      // disagree about who is allowed — but it is a real, independent check:
      // deleting it leaves the route gate working, and deleting the route gate
      // leaves this one working. Both are mutation-proven.
      //
      // `enginePolicyViewer` carries the Firebase Auth email and the permFlags
      // mirror, and the predicate admits the owner on the EMAIL ALONE: Junid's
      // /users record has no permissions array at all, so a gate that only
      // asked about a permission would lock out the one person it exists for.
      // The `engine_policy` grant (owner request 2026-08-27) sits beside that
      // clause, never in place of it.
      enginePolicyVisibleForViewer(enginePolicyViewer) && { key:"engine_policy", icon:RoleIcons.engine_policy, name:"Engine Policy", desc:"What each shop keeps, and when to reorder", onClick:()=>onSelect(ROLES.ENGINE_POLICY) },
    ].filter(Boolean) },
  ]
    // ── HIDDEN CARDS — GATE 1 OF 2: THE TILE ─────────────────────────────────
    // Applied to every group at once, AFTER they are assembled, so a card added
    // later is covered without anyone having to remember. See
    // src/components/hiddenCards.js for why this is a subtractive per-user list
    // rather than another permission.
    //
    // This is presentation. The route gate below is the twin, and the database
    // rules are what actually stop a write — hiding a tile is tidying, never
    // protection.
    .map((g) => ({ ...g, cards: g.cards.filter((c) => !isCardHidden(c.key, homePerm, isSuperAdmin)) }));
  const anyCards = groups.some(g => g.cards.length > 0);

  // ── SKY HOME (design/home.png) ───────────────────────────────────────────
  // Four big tiles — Store Assistant, Warehouse, Display Check, Admin — each
  // with the count the old home already showed (today's placed orders, the
  // incoming queue). Every other card, gated exactly as above, moves into the
  // Admin hub; the live stock cards (hub count, shipment release, display
  // register) sit at the top of it. The old desktop stat row's three numbers
  // are the two tile pills and the Source card's badge in the hub.
  const PRIMARY = { assistant: true, warehouse: true, display_checks: true };
  const allCards = groups.flatMap((g) => g.cards);
  const primaryTile = (key) => allCards.find((c) => c.key === key) || null;
  const homeTiles = [
    // No count pills on the Home tiles (Junid, 12 Nov: "remove the numbers").
    primaryTile("assistant") && { ...primaryTile("assistant"), badge: undefined },
    primaryTile("warehouse") && { ...primaryTile("warehouse"), badge: undefined },
    primaryTile("display_checks") && { ...primaryTile("display_checks"), name: "Display Check", badge: undefined },
    { key: "admin", name: "Admin" },
    // New Arrivals (was Black Friday) on Home too, one tap as in the old app (Junid, 25 Dec 2026: "the most important
    // one"). Same card, same gate: only who has the card has the tile. It stays in Admin as well.
    primaryTile("black_friday") && { ...primaryTile("black_friday"), badge: undefined, wide: true },
  ].filter(Boolean);
  // New Arrivals (was Black Friday) and its candidates lead the Admin grid (Junid, 25 Dec 2026: "the most important one").
  const LEAD = ["black_friday", "bf_candidates"];
  const hubGroups = [{ label: "New Arrivals", cards: LEAD.map((k) => allCards.find((c) => c.key === k)).filter(Boolean) },
    ...groups.map((g) => ({ ...g, cards: g.cards.filter((c) => !PRIMARY[c.key] && !LEAD.includes(c.key)) }))];
  // The pill under the logo names the device/store the way the till accounts
  // are named (2POS): the account's username, else the email's local part.
  const homeTag = String(homePerm?.username || homeUser?.email?.split("@")[0] || name || "").replace(/^./, (c) => c.toUpperCase());
  return (
    <SkyHome
      initialPanel={homePanel}
      tiles={homeTiles}
      groups={hubGroups}
      // No live cards (Junid, 5 and 12 Nov): Hub Count, Shipment Release and
      // Display Registration are ordinary cards in the Admin hub.
      liveCards={[]}
      tag={homeTag}
      emptyMessage="No tools assigned to your account yet. Ask an admin to update your permissions."
      account={{
        name,
        initial: (name[0] || "?").toUpperCase(),
        alerts: <NotificationSettingsRow push={push} mute={mute} />,
        signOut: <HomeSignOutRow name={name} onSignOut={homeSignOut} />,
        // The setting screens among the hub's cards, already gated above: a
        // second way in, from Settings. The hub keeps them too.
        cards: SETTING_CARDS.map((k) => allCards.find((c) => c.key === k)).filter(Boolean),
      }} />
  );
}

const SETTING_CARDS = ["user_mgmt", "push_alerts", "device_codes", "network", "engine_policy", "online_orders", "shipping", "mirror_fleet", "cost_watch"];

// The pill under the wordmark on every other screen: the screen's own name.
const SKY_SCREEN_TAGS = {
  insights: "Insights", source: "Source", returns: "Returns", customers_db: "Customers", admin: "Admin",
  ai_studio: "AI Studio", display_checks: "Display Check", stock: "Stock", hub_sneaker_count: "Hub count",
  stock_hold: "Shipment release", display_registration: "Displays", stock_audit: "Stock audit", health: "Health",
  total_stock: "Total stock", attention: "Attention", marketing: "Marketing", shopify_publish: "Shopify",
  social: "Social", tv_ad: "TV ad", engine_policy: "Engine policy", card_recon: "Card recon", card_slip: "Card slip",
  barcodes: "Barcodes", label_print: "Labels", warehouse: "Warehouse", customer: "Track order", broadcast_groups: "Broadcast",
  missing_products: "Missing products", price_labels: "Price labels", stock_locator: "Stock locator",
};
const SKY_HASH_TAGS = { "#admin/users": "Users", "#admin/notifications": "Order alerts", "#admin/cost": "Cost watch",
  "#admin/mirror": "Mirror fleet", "#admin/network": "Network", "#admin/online-orders": "Online orders",
  "#admin/shipping": "Shipping", "#admin/devices": "Device codes", "#new-arrivals": "New Arrivals", "#black-friday": "New Arrivals", "#bf-candidates": "New Arrivals", "#bf-sale-list": "Sale list", "#house-styles": "House styles",
  "#photo-replacement": "Photo replacement", "#concrete-products": "Concrete products", "#admin": "Admin" };
function skyScreenTag(role, hash) {
  if (role && SKY_SCREEN_TAGS[role]) return SKY_SCREEN_TAGS[role];
  const h = String(hash || "").replace(/\/$/, "");
  const k = Object.keys(SKY_HASH_TAGS).find((p) => h === p || h.startsWith(p + "/"));
  return k ? SKY_HASH_TAGS[k] : "Marathon";
}

// THE one logout in the app (owner directive 2026-08-08): every top-right
// sign-out control was removed — the global floating pill included — and this
// row at the BOTTOM of the home page is what replaced them all. 48px tall
// (thumb-safe), destructive-red on tap-through only, shows who it signs out.
function HomeSignOutRow({ name, onSignOut }) {
  // Same cleanup the old top-right pill did: dropping the #admin hash after
  // sign-out lands super-admin on the Login screen, not the Google popup gate.
  const signOut = async () => {
    await onSignOut();
    if (window.location.hash === "#admin") window.location.hash = "";
  };
  return (
    <button type="button" className="id-set__row id-set__row--out" onClick={signOut}>
      <span className="id-set__ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg></span>
      <span className="id-set__tx"><span className="id-set__nm">Sign out{name ? ` — ${name}` : ""}</span></span>
    </button>
  );
}

// ── SCREENS FETCHED WHEN FIRST OPENED (utils/lazyScreen.jsx) ─────────────────
// Whole screens that most phones never open in a day. Each is its own file
// now, fetched on first use and pre-fetched in the background after start —
// so the Home screen no longer waits on them, and neither does a deploy.
const CardReconScreen = lazyScreen(() => import("./components/cardrecon/CardReconScreen"), "CardReconScreen");
const BlackFridayScreen = lazyScreen(() => import("./components/blackFriday/BlackFridayScreen"), "BlackFridayScreen");
const HouseStylesPage = lazyScreen(() => import("./components/houseStyles/HouseStylesPage"), "HouseStylesPage");
const BfCandidatesScreen = lazyScreen(() => import("./components/bfCandidates/BfCandidatesScreen"), "BfCandidatesScreen");
// [S127-DUPLICATES] the route wrapper: Duplicates list + the unchanged HubCleanup.
const DuplicatesHome = lazyScreen(() => import("./components/stock/DuplicatesHome"), "DuplicatesHome");
const SocialView = lazyScreen(() => import("./components/social/SocialView"), "SocialView");
const MarketingView = lazyScreen(() => import("./components/stock/MarketingView"), "MarketingView");
const BarcodeCatalog = lazyScreen(() => import("./components/stock/BarcodeCatalog"), "BarcodeCatalog");
const PriceLabels = lazyScreen(() => import("./components/stock/PriceLabels"), "PriceLabels");
// S161 round three: every other screen that already had a file of its own.
const PhotoReplacementScreen = lazyScreen(() => import("./components/photoReplacement/PhotoReplacementScreen"), "PhotoReplacementScreen");
const ConcreteProductsCard = lazyScreen(() => import("./components/concrete/ConcreteProductsCard"), "ConcreteProductsCard");
const UserManagement = lazyScreen(() => import("./components/UserManagement"), "UserManagement");
const EnginePolicyCard = lazyScreen(() => import("./components/stock/EnginePolicyCard"), "EnginePolicyCard");
const CardSlipScreen = lazyScreen(() => import("./components/cardrecon/CardSlipScreen"), "CardSlipScreen");
const BfSaleStoreList = lazyScreen(() => import("./components/bfCandidates/BfSaleStoreList"), "BfSaleStoreList");
const DisplayChecks = lazyScreen(() => import("./pages/DisplayChecks"), "DisplayChecks");
const StockView = lazyScreen(() => import("./components/stock/StockView"), "StockView");
const StockAuditView = lazyScreen(() => import("./components/stock/StockAuditView"), "StockAuditView");
const DisplayRegistrationView = lazyScreen(() => import("./components/stock/DisplayRegistrationView"), "DisplayRegistrationView");
const ShopifyPublishTabs = lazyScreen(() => import("./components/shopify/ShopifyPublishTabs"), "ShopifyPublishTabs");
const TvAdSettingsCard = lazyScreen(() => import("./components/TvAdSettingsCard"), "TvAdSettingsCard");
const StockHoldRelease = lazyScreen(() => import("./components/stock/StockHoldRelease"), "StockHoldRelease");
const PushAssignmentsCard = lazyScreen(() => import("./push/PushAssignmentsCard"), "PushAssignmentsCard");
const CostWatchCard = lazyScreen(() => import("./components/admin/CostWatchCard"), "CostWatchCard");
const MirrorFleetCard = lazyScreen(() => import("./components/admin/MirrorFleetCard"), "MirrorFleetCard");
const NetworkSettingsCard = lazyScreen(() => import("./components/admin/NetworkSettingsCard"), "NetworkSettingsCard");
const OnlineOrdersSettingsCard = lazyScreen(() => import("./components/admin/OnlineOrdersSettingsCard"), "OnlineOrdersSettingsCard");
const ShippingCard = lazyScreen(() => import("./components/admin/ShippingCard"), "ShippingCard");
const DeviceCodesCard = lazyScreen(() => import("./device/DeviceCodesCard"), "DeviceCodesCard");
const HealthView = lazyScreen(() => import("./components/stock/HealthView"), "HealthView");
const MissingProductsScreen = lazyScreen(() => import("./components/stock/MissingProductsScreen"), "MissingProductsScreen");
const NetworkTotals = lazyScreen(() => import("./components/stock/NetworkTotals"), "NetworkTotals");
const StockLocator = lazyScreen(() => import("./components/stockLocator/StockLocator"), "StockLocator");
const AttentionView = lazyScreen(() => import("./components/stock/AttentionView"), "AttentionView");
// The screens that were written in this file (scripts/split/split-app.mjs).
const AssistantView = lazyScreen(() => import("./screens/AssistantView.jsx"), "AssistantView");
const WarehouseView = lazyScreen(() => import("./screens/WarehouseView.jsx"), "WarehouseView");
const AdminView = lazyScreen(() => import("./screens/AdminView.jsx"), "AdminView");
const AiStudioView = lazyScreen(() => import("./screens/AiStudioView.jsx"), "AiStudioView");
const InsightsView = lazyScreen(() => import("./screens/InsightsView.jsx"), "InsightsView");
const SourceView = lazyScreen(() => import("./screens/SourceView.jsx"), "SourceView");
const CustomerView = lazyScreen(() => import("./screens/CustomerView.jsx"), "CustomerView");
const CustomersView = lazyScreen(() => import("./screens/CustomersView.jsx"), "CustomersView");
const BroadcastGroupsView = lazyScreen(() => import("./screens/BroadcastGroupsView.jsx"), "BroadcastGroupsView");
const ReturnsView = lazyScreen(() => import("./screens/ReturnsView.jsx"), "ReturnsView");
const TvWithAutoCollect = lazyScreen(() => import("./screens/TvWithAutoCollect.jsx"), "TvWithAutoCollect", { fallback: <div style={{ minHeight: "100vh", background: "#000" }} /> });

// Insights auth persists for the session via sessionStorage.
// Cleared when the user taps Exit so the next visit re-asks for the password.
const INSIGHTS_SESSION_KEY = "insightsAuth";

// ─── PRIVACY POLICY PAGE ─────────────────────────────────────────────────────
function PrivacyPage() {
  const section = (num, title, children) => (
    <div style={{ marginBottom: "2rem" }}>
      <h2 style={{ fontSize: "1.1rem", fontWeight: "700", color: "#111", marginBottom: "0.5rem" }}>
        {num}. {title}
      </h2>
      <p style={{ color: "#444", lineHeight: "1.75", margin: 0 }}>{children}</p>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: "#fff", fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif", color: "#111" }}>
      <style>{`/* SF Pro Display — system font, no import needed */`}</style>

      {/* Header */}
      <div style={{ borderBottom: "1px solid #e5e7eb", padding: "1.25rem 1.5rem", display: "flex", alignItems: "center", gap: "0.75rem" }}>
        <span style={{ fontFamily: "'Bebas Neue', system-ui", fontSize: "1.4rem", letterSpacing: "0.05em", color: "#111" }}>MARATHON CLUB</span>
      </div>

      {/* Content */}
      <div style={{ maxWidth: "680px", margin: "0 auto", padding: "2.5rem 1.5rem" }}>
        <h1 style={{ fontFamily: "'Bebas Neue'", fontSize: "2.2rem", letterSpacing: "0.04em", color: "#111", marginBottom: "0.4rem" }}>
          Privacy Policy
        </h1>
        <p style={{ color: "#9ca3af", fontSize: "0.88rem", marginBottom: "2.5rem" }}>Last updated: May 2026</p>

        {section(1, "Introduction",
          `Marathon Club ("we", "our", "us") is committed to protecting your privacy. This policy explains how we collect and use your information.`)}
        {section(2, "Information We Collect",
          "We collect your name and phone number when you place an order at our store. This information is provided by our store staff on your behalf.")}
        {section(3, "How We Use Your Information",
          "We use your phone number to send you WhatsApp notifications about your order status, including when your order is placed, ready for collection, out of stock, or available the next day.")}
        {section(4, "Data Storage",
          "Your order information is stored securely in Google Firebase. We retain order data for operational and business analytics purposes.")}
        {section(5, "WhatsApp Messages",
          "By placing an order at Marathon Club, you consent to receiving WhatsApp notifications about your order. Messages are sent via the Meta WhatsApp Business API.")}
        {section(6, "Your Rights",
          <>You may contact us at any time to request removal of your data by contacting us at{" "}
            <a href="mailto:distreda@gmail.com" style={{ color: "#FF3D00", textDecoration: "none" }}>distreda@gmail.com</a>.
          </>)}
        {section(7, "Contact",
          <>For any privacy-related questions, contact us at{" "}
            <a href="mailto:distreda@gmail.com" style={{ color: "#FF3D00", textDecoration: "none" }}>distreda@gmail.com</a>
            {" "}or visit us at Marathon Club, Durban, South Africa.
          </>)}
      </div>

      {/* Footer */}
      <div style={{ borderTop: "1px solid #e5e7eb", padding: "1.25rem 1.5rem", textAlign: "center" }}>
        <span style={{ color: "#9ca3af", fontSize: "0.8rem" }}>© {new Date().getFullYear()} Marathon Club. All rights reserved.</span>
      </div>
    </div>
  );
}

// ─── PWA: update banner + install prompts ────────────────────────────────────
// Listens for the custom events main.jsx dispatches on SW updates and the
// Android beforeinstallprompt capture. iOS prompt is detection-based.
// ── REACTIVATION NOTICE — "receiving stock woke this product up" ─────────────
// applyMovement auto-reactivates a deactivated product on any stock arrival
// and fires REACTIVATED_EVENT (src/utils/deactivation.js). This one global
// banner is how EVERY receive surface — restock, transfers in, returns,
// positive adjustments, count reviews — says so plainly on screen without each
// caller opting in. Auto-dismisses; tapping dismisses sooner.
function ReactivationNotice() {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    let timer = null;
    const on = (e) => {
      const pid = e?.detail?.productId;
      const p = pid ? resolveProductById(pid) : null;
      setNotice({ name: p?.name || "A deactivated product" });
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), 8000);
    };
    window.addEventListener(REACTIVATED_EVENT, on);
    return () => { window.removeEventListener(REACTIVATED_EVENT, on); clearTimeout(timer); };
  }, []);
  if (!notice) return null;
  return (
    <div onClick={() => setNotice(null)} role="status"
         style={{ position:"fixed", bottom:"calc(18px + env(safe-area-inset-bottom, 0px))", left:"50%", transform:"translateX(-50%)", zIndex:10000,
                  maxWidth:"min(92vw, 480px)", background:"#173B2A", border:"1px solid rgba(74,222,128,.55)",
                  color:"#C9F3D8", borderRadius:14, padding:"12px 16px", fontSize:13.5, fontWeight:600,
                  boxShadow:"0 4px 18px rgba(0,0,0,.45)", cursor:"pointer" }}>
      ▶ {notice.name} was deactivated — receiving stock reactivated it automatically. Refills and ordering resume.
    </div>
  );
}

function PWAUpdateBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onUpdate = () => setShow(true);
    window.addEventListener("pwa-update-available", onUpdate);
    return () => window.removeEventListener("pwa-update-available", onUpdate);
  }, []);
  if (!show) return null;
  const reload = () => {
    const w = window.__pwaWaiting;
    if (w) w.postMessage("skipWaiting"); // controllerchange in main.jsx triggers reload
    else window.location.reload();
  };
  return (
    <div onClick={reload} role="button"
         style={{ position:"fixed", top:"env(safe-area-inset-top, 0px)", left:0, right:0, zIndex:10000, background:"#4A7FFF", color:"#fff",
                  fontFamily:"-apple-system,BlinkMacSystemFont,'SF Pro Display',sans-serif", fontSize:13, fontWeight:600,
                  padding:"10px 14px", display:"flex", alignItems:"center", justifyContent:"center", gap:8,
                  cursor:"pointer", boxShadow:"0 2px 12px rgba(0,0,0,.4)" }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/>
      </svg>
      <span style={{ flex:1, textAlign:"center" }}>Update available — tap to refresh.</span>
      <span onClick={(e) => { e.stopPropagation(); setShow(false); }}
            style={{ padding:"0 6px", fontSize:18, lineHeight:1, opacity:0.85 }}>×</span>
    </div>
  );
}

function AndroidInstallChip() {
  const DISMISS_KEY = "pwa.installPrompt.dismissed";
  const [available, setAvailable] = useState(!!window.__pwaInstallPrompt);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === "1");
  useEffect(() => {
    const on = () => setAvailable(true);
    window.addEventListener("pwa-install-available", on);
    return () => window.removeEventListener("pwa-install-available", on);
  }, []);
  if (!available || dismissed) return null;
  const install = async () => {
    const e = window.__pwaInstallPrompt;
    if (!e) return;
    e.prompt();
    await e.userChoice.catch(() => {});
    window.__pwaInstallPrompt = null;
    setAvailable(false);
  };
  const dismiss = () => { localStorage.setItem(DISMISS_KEY, "1"); setDismissed(true); };
  return (
    <div style={{ position:"fixed", top:10, right:10, zIndex:9999, display:"flex", alignItems:"center", gap:6,
                  background:"rgba(60,110,255,.15)", border:"1px solid rgba(60,110,255,.5)", borderRadius:999,
                  padding:"6px 10px", }}>
      <button onClick={install}
              style={{ background:"none", border:"none", color:"#4A7FFF", fontSize:12, fontWeight:700, cursor:"pointer", padding:0, display:"flex", alignItems:"center", gap:5 }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        Install Marathon
      </button>
      <span onClick={dismiss} style={{ color:"rgba(255,255,255,.5)", fontSize:14, cursor:"pointer", lineHeight:1, padding:"0 2px" }}>×</span>
    </div>
  );
}

function IOSInstallTooltip() {
  const DISMISS_KEY = "pwa.iosTooltip.dismissed";
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (localStorage.getItem(DISMISS_KEY) === "1") return;
    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
    const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(ua);
    const isStandalone = window.navigator.standalone === true ||
      window.matchMedia("(display-mode: standalone)").matches;
    if (isIOS && isSafari && !isStandalone) setShow(true);
  }, []);
  if (!show) return null;
  const dismiss = () => { localStorage.setItem(DISMISS_KEY, "1"); setShow(false); };
  return (
    <div data-install-hint="" style={{ position:"fixed", left:10, right:10, bottom:"calc(14px + env(safe-area-inset-bottom, 0px))", zIndex:9999,
                  background:"rgba(4,5,10,.95)", border:"1px solid rgba(60,110,255,.5)", borderRadius:14,
                  padding:"12px 14px", display:"flex", alignItems:"center", gap:10,
                  boxShadow:"0 4px 24px rgba(0,0,0,.6)",
                  fontFamily:"-apple-system,BlinkMacSystemFont,'SF Pro Display',sans-serif" }}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0 }}>
        <path d="M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>
      </svg>
      <div style={{ flex:1, color:"#fff", fontSize:12, lineHeight:1.4 }}>
        Tap the share icon, then <strong style={{ color:"#4A7FFF" }}>Add to Home Screen</strong> to install Marathon.
      </div>
      <span onClick={dismiss} style={{ color:"rgba(255,255,255,.5)", fontSize:18, cursor:"pointer", lineHeight:1, padding:"0 4px" }}>×</span>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin Google Sign-In (Phase 1.5)
// ─────────────────────────────────────────────────────────────────────────────
// Triggered by visiting the site with #admin in the URL, e.g.
//   https://marathon-club.web.app/#admin
// Sign-in opens a Google popup. Only a super-admin email (Junid or Jafer) is allowed; any other Google
// account is signed out immediately and an error is shown.
//
// While admin is signed in:
//   • All views render normally (the home hero shows the bare name; the one
//     sign-out is the red row at the bottom of the home page).
//   • request.auth.token.email is a super admin → broadcast Cloud Functions
//     and broadcast-media writes are allowed.
//
// Sign-out drops back to anonymous (not fully out) so the database keeps
// working for the next visitor on the device.


// The TEMPORARY Concrete Products card's mount: the live taxonomy (labels for
// the subcategory filter) and the Concrete live set (unmarking one live there
// also switches its Concrete listing off). temporaryCards.js removes it.
function ConcreteProductsCardRoute({ products }) {
  const { registry } = useTaxonomy();
  const live = useConcreteLiveSet(true);
  return <ConcreteProductsCard products={products} ProductPhoto={ProductPhoto} registry={registry} liveOnConcrete={live} onExit={() => (window.location.hash = "")} />;
}

function AdminSignInScreen({ onCancel }) {
  const [busy,  setBusy]  = useState(false);
  const [error, setError] = useState(null);

  async function handleSignIn() {
    setBusy(true); setError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (!isSuperAdminEmail(result.user.email)) {
        const wrong = result.user.email;
        await signOut(auth); // existing onAuthStateChanged effect re-signs anonymously
        setError(`Wrong account: ${wrong}. Sign in with an admin Google account.`);
        return;
      }
      window.location.hash = ""; // success → parent unmounts this screen
    } catch (err) {
      if (err.code === "auth/popup-closed-by-user") return;
      if (err.code === "auth/operation-not-allowed") {
        setError("Google Sign-In is not enabled in Firebase Console.");
        return;
      }
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight:"100vh", background:BG, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:FONT, padding:"1rem" }}>
      <div style={{ width:"100%", maxWidth:380, background:CARD, border:BORDER, borderRadius:RADIUS, padding:"2rem 1.5rem", boxShadow:GLOW }}>
        <h1 style={{ margin:0, fontSize:"1.5rem", color:"#fff", fontWeight:600 }}>Admin Sign In</h1>
        <p style={{ marginTop:"0.5rem", marginBottom:"1.5rem", color:"#888", fontSize:"0.875rem", lineHeight:1.5 }}>
          Use an admin Google account.
        </p>
        <button
          onClick={handleSignIn}
          disabled={busy}
          style={{ width:"100%", padding:"0.875rem", background:BLUE, color:"#fff", border:"none", borderRadius:"10px", fontSize:"1rem", fontWeight:600, cursor:busy ? "default" : "pointer", opacity:busy ? 0.6 : 1 }}>
          {busy ? "Signing in…" : "Sign in with Google"}
        </button>
        {error && (
          <div style={{ marginTop:"1rem", color:"#F87171", fontSize:"0.875rem", lineHeight:1.4 }}>{error}</div>
        )}
        <div style={{ marginTop:"1.5rem", textAlign:"center" }}>
          <span onClick={onCancel} style={{ color:"#666", fontSize:"0.85rem", cursor:"pointer" }}>Cancel</span>
        </div>
      </div>
    </div>
  );
}

// The "Signed in: {name}" pill is GONE (owner directive 2026-08-08). It floated
// top-right over every phone route and some desktop ones; the who-am-I signal
// now lives in exactly one place — the bare name in the home hero (both
// branches of RoleSelector) — and the one sign-out stays HomeSignOutRow at the
// bottom of home.

// ─── APP INNER ────────────────────────────────────────────────────────────────
// The post-AuthGate shell. Auth state + permissions arrive via the
// PermissionsContext provided by <AuthGate>; we no longer manage anon sign-in
// here (AuthGate handles the #tv anon path; everything else requires real
// login). Junid's #admin Google popup path still works for super-admin —
// the wantAdmin/AdminSignInScreen render happens when an unauthenticated
// session navigates to #admin, *before* AuthGate has provided context
// (which means this branch only ever fires when isSuperAdmin === false from
// AuthGate's perspective, e.g. signed out from the Google session).
function AppInner() {
  const { user: authUser, permRecord, isSuperAdmin, hasPermission, signOut: doSignOut, deviceIdentity, permSaved = false, permReadError = false } = usePermissions();
  // ── WEB PUSH ───────────────────────────────────────────────────────────────
  // Hoisted to the app root rather than to the home screen, because a staff
  // member with a persisted role opens straight into their workspace and may go
  // weeks without rendering home. The token has to be refreshed on every app
  // LOAD (it rotates silently — see src/push/registerPush.js), so it is driven
  // from the one component every session mounts.
  //
  // WHO receives is set by Junid on the Notifications card in Admin
  // (#admin/notifications) and read by the fan-out from /push_hub_audience.
  // This registers the ADDRESS, and grants nothing.
  const push = usePushRegistration({ user: authUser });
  // The one thing a staff member controls: a MUTE, not an opt-in. Hoisted
  // alongside `push` for the same reason — the home screen may go weeks without
  // rendering, and both are passed down to the settings row that lives there.
  // A mute can only ever REMOVE somebody from a send (src/push/pushMute.js).
  const mute = usePushMute({ uid: push.uid });
  // The in-app half: banner + chime instead of an OS notification while the app
  // is open. No listener at all when push is off.
  // Gated on `ready` (this uid's registration actually returned ON), not merely
  // on the preference: registration can be in flight or have failed, and some
  // of those paths leave an older token alive, which would chime at someone
  // whose push is not really working.
  const foregroundPush = useForegroundPush({ enabled: !!push.ready && !!push.uid });
  // Gates the shared /insights_log subscription (mounted at the bottom of this
  // component): the read is rules-gated on a non-anonymous user.
  const insightsAuthReady = useAuthReady();
  // Display Checks route access — master flag + module gate (super-admin, or a
  // store-scoped display_checks grant). Used both to guard a stale persisted role
  // and to mount the view. Dark by default (master flag off).
  const displayChecksRouteOpen = displayChecksVisibleForViewer(
    { email: authUser?.email, permissions: permRecord?.permissions, destShop: permRecord?.destShop }
  );
  // Stock access is gated by stockRole, NOT an app permission, so warehouse seed
  // counters keep it. canMint = may create NEW barcodes (writes /barcodes — any
  // stockRole); everyone else can still reprint EXISTING codes (read-only).
  const stockRole = isSuperAdmin ? "admin" : (permRecord?.stockRole || null);
  // UI access = a stock PERMISSION (granted in User Management) OR a stock-capable
  // stockRole (so seed counters with stockRole=warehouse keep access without a
  // permission). Actual WRITES are still gated by stockRole in the RTDB rules.
  // Shared derivation (src/components/stock/stockAccess.js) so this and the
  // Display Register gate cannot drift apart — two hand-written copies of the
  // same formula was the drift risk both reviewers flagged on PR #306.
  const canAccessStock = hasStockAccess({ permRecord, hasPermission, isSuperAdmin });
  // TEMPORARY — hub sneaker count route access. Admin-only, because an Adjust is
  // an `adjustment` movement and the LIVE rules permit those for stockRole
  // 'admin' only; a warehouse counter would be refused by RTDB on every
  // correction, so the door is closed here rather than at the write.
  const hubCountRouteOpen = hubSneakerCountVisibleForViewer({ email: authUser?.email, stockRole });
  // Shipment Release: the flag opens the door; the view itself re-checks the
  // owner/delegate gate against the live config (it needs the config loaded
  // anyway) and shows a plain refusal to anyone else.
  const stockHoldRouteOpen = STOCK_HOLD_ENABLED && !!authUser;
  // Display Registration: any stock-capable staff — the display-wall lane is
  // a fact recorder (register rows + slots, never movements).
  const displayRegRouteOpen = !!authUser && canAccessStock;
  const stockAuditRouteOpen = stockAuditVisibleForViewer({ signedIn: !!authUser });
  // Shopify Publishing route — same identities the /shopify_publish console
  // write rule accepts (Junid via super-admin, or a stockRole admin).
  const shopifyRouteOpen = isSuperAdmin || permRecord?.stockRole === "admin" || hasPermission("shopify_publish");
  // Social route — the same identities the /social_posts console rule accepts.
  const socialRouteOpen = isSuperAdmin || permRecord?.stockRole === "admin";
  // TV Ad route — same identities the /settings/tvAd console write rule accepts.
  const tvAdRouteOpen = isSuperAdmin || permRecord?.stockRole === "admin";
  // AI Studio route — super-admin, or a `photo_generation` holder (who gets the
  // Photo Studio tool only; AiStudioView decides that, not this gate).
  const aiStudioRouteOpen = isSuperAdmin || hasPermission("photo_generation");
  const canMint = isSuperAdmin || !!permRecord?.stockRole || hasPermission("barcode");

  // hash tracks the URL fragment for the #admin sign-in trigger and any
  // future client-side routing.
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHashChange = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
  const wantAdmin = hash === "#admin";
  // /#admin/users (list) and /#admin/users/<uid> (detail) are the User
  // Management routes. This constant only recognises the HASH — it grants
  // nothing. Authorization happens at the mount below.
  const wantUserMgmt = hash === "#admin/users" || hash === "#admin/users/" || hash.startsWith("#admin/users/");
  // /#admin/notifications — ORDER ALERTS, the card where recipients are
  // assigned hub by hub. Like wantUserMgmt this recognises the HASH only and
  // grants nothing; authorization happens at the mount below, and the real
  // enforcement is the RTDB rule on /push_assignments.
  const wantPushAssign = hash === "#admin/notifications" || hash === "#admin/notifications/";
  // /#admin/cost — COST WATCH. Recognises the HASH only and grants nothing;
  // authorization happens at the mount below, and the RTDB rule on
  // /cost_watch is what actually refuses the read.
  const wantCostWatch = hash === "#admin/cost" || hash === "#admin/cost/";
  // /#admin/mirror — MIRROR FLEET. Recognises the HASH only and grants
  // nothing; authorization happens at the mount below, and the RTDB rules on
  // /mirror_devices and /mirror_switch are what actually refuse.
  const wantMirrorFleet = hash === "#admin/mirror" || hash === "#admin/mirror/";
  // /#new-arrivals — the old New Arrivals link (the daily 09:30 email): it leads to the renamed card just below.
  // Recognises the hash only; the mount below gates, and the callables are
  // what actually refuse.
  const wantNewArrivals = hash === "#new-arrivals" || hash === "#new-arrivals/";
  // /#black-friday — the Black Friday 2026 card. Recognises the hash only; the
  // mount below gates (super admin), and the callables are what actually refuse.
  // Shown as "New Arrivals" (Junid, 25 Dec 2026). The old #new-arrivals link (the 09:30 email) opens this same card.
  const wantBlackFriday = hash === "#black-friday" || hash === "#black-friday/" || (wantNewArrivals && (isSuperAdmin || !authUser));
  // /#house-styles[/concrete] — House Styles (Junid, 30 Nov 2026): Marathon and Concrete reference photos per
  // category group, and the Concrete plates. Super admin; the houseStyles / concretePlates callables refuse anyone else.
  const wantHouseStyles = hash === "#house-styles" || hash.startsWith("#house-styles/");
  // /#bf-candidates — the BF Candidates card (super admin; the bfSale* callables are what refuse).
  // /#bf-sale-list[/<location>] — the staff re-tag list of what is on sale (any signed-in staff).
  const wantBfCandidates = hash === "#bf-candidates" || hash === "#bf-candidates/";
  const wantBfSaleList = hash === "#bf-sale-list" || hash.startsWith("#bf-sale-list/");
  // /#photo-replacement — the Photo Replacement card (any signed-in staff).
  const wantPhotoReplacement = hash === "#photo-replacement" || hash === "#photo-replacement/";
  // /#concrete-products — the TEMPORARY Concrete Products card (temporaryCards.js).
  const wantConcreteProducts = CONCRETE_PRODUCTS_CARD && (hash === "#concrete-products" || hash === "#concrete-products/");
  // /#admin/network — NETWORK. Recognises the HASH only and grants nothing;
  // authorization happens at the mount below, and the RTDB rule on /network
  // is what actually refuses the write.
  const wantNetwork = hash === "#admin/network" || hash === "#admin/network/";
  // /#admin/online-orders — ONLINE ORDERS. Recognises the HASH only and grants
  // nothing; the mount below gates, and the RTDB rules refuse.
  const wantOnlineOrders = hash === "#admin/online-orders" || hash === "#admin/online-orders/";
  // /#admin/shipping — SHIPPING. Recognises the HASH only and grants nothing;
  // authorization happens at the mount below, and the RTDB rule on
  // /config/shipping is what actually refuses the write.
  const wantShipping = hash === "#admin/shipping" || hash === "#admin/shipping/";
  // /#admin/devices — DEVICE CODES. Recognises the HASH only and grants
  // nothing; the deviceEnrolmentAdmin callable is what actually refuses.
  const wantDeviceCodes = hash === "#admin/devices" || hash === "#admin/devices/";
  // Legacy isAdmin alias — true for super-admin only. Some downstream views
  // (e.g. BroadcastGroupsView role check) still read this; the right gate is
  // hasPermission("broadcast"), but we keep isAdmin for back-compat.
  const isAdmin = isSuperAdmin;

  // handleAdminSignOut was removed with the pill's Sign Out tap — the hash
  // cleanup it did now lives in HomeSignOutRow, the app's one logout.

  const [role, setRole] = useState(() => localStorage.getItem("marathon_role") || null);
  // Every screen, and Back, opens at the top (openAtTop.js).
  useOpenAtTop(`${role || "home"}|${hash}`);
  // The old New Arrivals link, opened by someone who has not got the card: a clean Home, no leftover address.
  useEffect(() => {
    if (wantNewArrivals && authUser && !isSuperAdmin) { window.history.replaceState(null, "", window.location.pathname + window.location.search); setHash(""); }
  }, [wantNewArrivals, authUser, isSuperAdmin]);
  // THE ADMIN DESIGN SYSTEM (src/styles/sky-admin.css) is on while an admin
  // screen is open: Admin (every section + product edit), Shopify publishing,
  // Social, AI Studio, TV Ad and the #admin/… cards. Look only.
  const skyAdmin = isAdminDesignScreen(role, hash);
  useEffect(() => {
    const el = document.documentElement;
    if (skyAdmin) el.dataset.skyAdmin = "on"; else delete el.dataset.skyAdmin;
    return () => { delete el.dataset.skyAdmin; };
  }, [skyAdmin]);
  useEffect(() => {
    if (role) localStorage.setItem("marathon_role", role);
    else localStorage.removeItem("marathon_role");
  }, [role]);

  // Safety: if the persisted role isn't available to this user's permission
  // set (signed out, switched account, permissions revoked), drop them back
  // to RoleSelector. Prevents a blank screen and avoids exposing a view the
  // user shouldn't see.
  useEffect(() => {
    if (!role) return;
    // Stock is stockRole-gated (not permission-mapped) — drop non-stock users back home.
    // ── HIDDEN CARDS — GATE 2 OF 2: THE ROUTE ────────────────────────────
    // Evaluated INDEPENDENTLY of the tile. Without this the hide would be
    // theatre: `role` is persisted in localStorage, so a user who had opened
    // Attention once would keep landing straight back on it every time they
    // opened the app, tile or no tile.
    if (isRoleHidden(role, permRecord, isSuperAdmin)) { setRole(null); return; }
    if ((role === ROLES.STOCK || role === ROLES.HEALTH || role === ROLES.MISSING_PRODUCTS || role === ROLES.ATTENTION || role === ROLES.MARKETING || role === ROLES.TOTAL_STOCK || role === ROLES.STOCK_LOCATOR) && !canAccessStock) { setRole(null); return; }
    if (role === ROLES.STOCK_LOCATOR && isCardHidden("stock", permRecord, isSuperAdmin)) { setRole(null); return; }
    // AI Studio is isSuperAdmin-gated (not permission-mapped) — drop anyone
    // else (e.g. a stale persisted role) back to the selector instead of
    // leaving them on the null view.
    if (role === ROLES.AI_STUDIO && !aiStudioRouteOpen) { setRole(null); return; }
    // Display Checks is gated on the master flag + module access (not a plain
    // permission map) — drop a stale/persisted role that no longer qualifies.
    if (role === ROLES.DISPLAY_CHECKS && !displayChecksRouteOpen) { setRole(null); return; }
    // A role persisted before the Display Register merged into the hub cleanup
    // card (2026-08-06) must not strand the user on a dead view.
    if (role === "display_register") { setRole(null); return; }
    // Same for the temporary count: a persisted role must not survive the master
    // flag being switched off after the stock-take.
    if (role === ROLES.HUB_SNEAKER_COUNT && !hubCountRouteOpen) { setRole(null); return; }
    // The temporary Shipment Release surface obeys the same rule.
    if (role === ROLES.STOCK_HOLD && !stockHoldRouteOpen) { setRole(null); return; }
    if (role === ROLES.DISPLAY_REGISTRATION && !displayRegRouteOpen) { setRole(null); return; }
    // The separate Print Labels screen is gone (S46): it lives inside Display Registration.
    if (role === ROLES.LABEL_PRINT) { setRole(null); return; }
    if (role === ROLES.STOCK_AUDIT && !stockAuditRouteOpen) { setRole(null); return; }
    // Shopify Publishing mirrors the console write rule on /shopify_publish
    // (super-admin or stockRole admin) — a stale persisted role drops home.
    if (role === ROLES.SHOPIFY_PUBLISH && !shopifyRouteOpen) { setRole(null); return; }
    // Social obeys the same rule — a role persisted before a permission change
    // must not strand the user on a view they can no longer read.
    if (role === ROLES.SOCIAL && !socialRouteOpen) { setRole(null); return; }
    if (role === ROLES.TV_AD && !tvAdRouteOpen) { setRole(null); return; }
    // A slip scope taken away drops a persisted Card Slip role home.
    if (role === ROLES.CARD_SLIP && !hasSlipScope(permRecord)) { setRole(null); return; }
    const required = ROLE_TO_PERMISSION[role];
    if (required && !hasPermission(required)) setRole(null);
  }, [role, hasPermission, canAccessStock, isSuperAdmin, displayChecksRouteOpen, hubCountRouteOpen, stockHoldRouteOpen, displayRegRouteOpen, stockAuditRouteOpen, shopifyRouteOpen, socialRouteOpen, tvAdRouteOpen, aiStudioRouteOpen, permRecord]);
  // A LINK TO MISSING PRODUCTS — the new address, or the old one under
  // Inventory Health — opens the Missing Products screen (missingProductsRoute.js).
  // Only once this account is KNOWN to have stock access: acting earlier would
  // set the role, have the gate below reset it, and lose the link. The fragment
  // is REPLACED, not pushed, so the browser's Back does not land on the link
  // again and reopen the screen. DECLARED AFTER the stored-role guard above on
  // purpose: both run in one commit, and the later setRole wins — a stored role
  // the guard resets must not take the link with it (CodeRabbit, PR #961).
  useEffect(() => {
    if (!isMissingProductsHash(hash) || !canAccessStock) return;
    setRole(ROLES.MISSING_PRODUCTS);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setHash("");
  }, [hash, canAccessStock]);

  // The network registry (/network): one small node, read here once so every
  // writer outside React (applyMovement, order placement) asks the same
  // registry the screens show. Section 2 runs on the built-in seed until it
  // answers, exactly as before.
  const { registry: orderNetwork } = useNetwork();
  const products = useProducts();
  // Orders use the per-id map; mutations bypass setOrders entirely and write
  // straight to /orders/{id} via writeOrder() / updateOrder().
  // Store-access (audit #6-adjacent): a store-ASSIGNED staff user (permRecord.destShop
  // set — e.g. "trophy") reads ONLY their shop's orders, enforced by the /orders
  // rule (an unscoped read from them is rejected). Warehouse/admin/super-admin have
  // no destShop → full read. This is the single feed for every authenticated view.
  //
  // ALL-STORE ACCESS (Junid, 20 Nov 2026): the feed follows the ACTIVE shop
  // (src/utils/activeStore.js), which is the home destShop unless this person
  // confirmed a switch. An account with no home keeps its full, unscoped read.
  const activeStoreState = useActiveStore();
  const activeShopForMe = activeStoreState.uid === authUser?.uid ? activeStoreState.activeShop : null;
  const myShop = isSuperAdmin || !permRecord?.destShop ? null : (activeShopForMe || permRecord.destShop);
  // Off while the hub Orders card is open: it reads its own hub's orders only
  // (useHubOrders), so the whole node is not downloaded behind it (26 Nov 2026).
  // ── NO UNSCOPED ORDERS READ ON A RECORD THAT CANNOT VOUCH FOR IT (28 Nov 2026) ──
  // "No destShop" means "read every order" — only the LIVE record may say so.
  // A saved copy without a pin (the pin may be newer than the copy) or a
  // refused /users read holds the feed: a whole-node /orders listen refused
  // for a pinned account cancels its own destShop query too (the blank TV).
  const ordersHeld = !isSuperAdmin && (permReadError || (permSaved && !permRecord?.destShop));
  const orders = useOrders(myShop, role !== ROLES.WAREHOUSE && !ordersHeld);
  // Pine and Concrete share their orders: the sibling's feed joins the three
  // screens that show a customer's order (utils/sharedOrders.js). Everything
  // else keeps the shop's own feed. Marathon PE / Trophy have no sibling, read
  // nothing extra, and get `orders` itself back.
  const siblingShop = siblingOrderShop(orderNetwork, myShop);
  const siblingOrders = useOrders(siblingShop, !!siblingShop);
  const sharedOrders = useMemo(() => mergeSharedOrders(orders, siblingShop ? siblingOrders : null), [orders, siblingOrders, siblingShop]);
  const returnsLog = useReturnsLog();

  // ── ORDER AUDIT — runs on every render; logs only when numbers mismatch ────
  // Run window.__orderAudit() in the console for the full report.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const today = getSADateString();
    // "display_request" = a wall-walk display refill task (displayRequestCore.js):
    // a known state with no customer half, not a corrupt status.
    const KNOWN = new Set(["ready","collected","out_of_stock","tomorrow","on_hold","incoming","coming_tomorrow","display_request"]);

    const onTodayCreated  = orders.filter(o => o.createdAt && o.createdAt.slice(0,10) === today);
    const onTodayTouched  = orders.filter(o => {
      const ts = o.createdAt || o.updatedAt || o.readyAt || o.collectedAt;
      return ts && ts.slice(0,10) === today;
    });

    window.__orderAudit = () => {
      console.log("══════════════════════════════════════════════════════════════════");
      console.log("ORDER AUDIT — today =", today);
      console.log("══════════════════════════════════════════════════════════════════");

      console.log("Total orders in Firebase:", orders.length);
      console.log("Created today (createdAt):", onTodayCreated.length);
      console.log("Touched today (any timestamp):", onTodayTouched.length);

      // Status distribution across ALL orders + today only
      const byStatusAll = {};
      const byStatusToday = {};
      orders.forEach(o => {
        const s = o.status === undefined ? "(undefined)" : (o.status || "(empty)");
        byStatusAll[s] = (byStatusAll[s] || 0) + 1;
      });
      onTodayCreated.forEach(o => {
        const s = o.status === undefined ? "(undefined)" : (o.status || "(empty)");
        byStatusToday[s] = (byStatusToday[s] || 0) + 1;
      });
      console.log("Status distribution (all orders):", byStatusAll);
      console.log("Status distribution (today only):", byStatusToday);

      // Order number gaps — sneaker orders only (clothing "Shop Refill" ids are
      // R{n}-{i} on their own counter; digit-stripping them fakes gaps/dupes).
      const todayNums = onTodayCreated
        .filter(o => o.customerName !== "Shop Refill")
        .filter(o => isSharedSequenceOrderKey(o.id))   // shared sequence only — see the Insights audit
        .map(o => parseInt(String(o.id).replace(/[^0-9]/g, ""), 10))
        .filter(n => !isNaN(n));
      const minNum = todayNums.length ? Math.min(...todayNums) : null;
      const maxNum = todayNums.length ? Math.max(...todayNums) : null;
      const present = new Set(todayNums);
      const gaps = [];
      if (minNum !== null && maxNum !== null) {
        for (let i = minNum; i <= maxNum; i++) {
          if (!present.has(i)) gaps.push(i);
        }
      }
      console.log("Order number range today:", minNum, "→", maxNum, "(span:", maxNum - minNum + 1, ")");
      console.log("MISSING order numbers in range:", gaps.length, gaps);
      // Duplicates
      const dupCount = {};
      todayNums.forEach(n => dupCount[n] = (dupCount[n] || 0) + 1);
      const dups = Object.entries(dupCount).filter(([, c]) => c > 1);
      console.log("DUPLICATE order numbers today:", dups.length, dups);

      // Orders with no/empty/unknown status
      const ordersNoStatus = onTodayCreated.filter(o => !o.status || String(o.status).trim() === "");
      const ordersUnknownStatus = onTodayCreated.filter(o => o.status && !KNOWN.has(o.status));
      console.log("Orders today with NO status:", ordersNoStatus.length, ordersNoStatus.map(o => ({id:o.id, createdAt:o.createdAt, status:o.status})));
      console.log("Orders today with UNKNOWN/legacy status:", ordersUnknownStatus.length, ordersUnknownStatus.map(o => ({id:o.id, status:o.status, createdAt:o.createdAt})));

      // Soft-delete flags
      const softDeleted = onTodayCreated.filter(o => o.deleted === true || o.removed === true || o.archived === true);
      console.log("Orders flagged deleted/removed/archived:", softDeleted.length, softDeleted.map(o => ({id:o.id, deleted:o.deleted, removed:o.removed, archived:o.archived})));

      // Multi-timestamp anomalies
      const multiStamp = onTodayCreated.filter(o => {
        const stamps = [o.readyAt, o.outOfStockAt, o.comingTomorrowAt].filter(Boolean);
        return stamps.length > 1;
      });
      console.log("Orders with MULTIPLE status timestamps (changed mind):", multiStamp.length, multiStamp.map(o => ({id:o.id, status:o.status, readyAt:o.readyAt, outOfStockAt:o.outOfStockAt, comingTomorrowAt:o.comingTomorrowAt})));

      // Reconciliation math
      const ready     = onTodayCreated.filter(o => o.status === STATUS.READY).length;
      const collected = onTodayCreated.filter(o => o.status === STATUS.COLLECTED).length;
      const oos       = onTodayCreated.filter(o => o.status === STATUS.OUT_OF_STOCK).length;
      const tomorrow  = onTodayCreated.filter(o => o.status === STATUS.COMING_TOMORROW).length;
      const incoming  = onTodayCreated.filter(o => o.status === STATUS.INCOMING).length;
      const sum       = ready + collected + oos + tomorrow + incoming;
      const returnsToday = returnsLog.filter(r => (r.timestamp||"").slice(0,10) === today).length;
      console.log("══════════════════════════════════════════════════════════════════");
      console.log("RECONCILIATION (today, by status):");
      console.log("  READY            :", ready);
      console.log("  COLLECTED        :", collected);
      console.log("  OUT_OF_STOCK     :", oos);
      console.log("  COMING_TOMORROW  :", tomorrow);
      console.log("  INCOMING         :", incoming);
      console.log("  ─────────────────────");
      console.log("  Sum              :", sum);
      console.log("  Total today      :", onTodayCreated.length);
      console.log("  Diff (unaccounted):", onTodayCreated.length - sum);
      console.log("  Returns today    :", returnsToday);
      console.log("  Net Sales        : (ready+collected) − returns =", (ready + collected) - returnsToday);
      console.log("══════════════════════════════════════════════════════════════════");

      // Show every unaccounted-for order
      const accounted = new Set([STATUS.READY, STATUS.COLLECTED, STATUS.OUT_OF_STOCK, STATUS.COMING_TOMORROW, STATUS.INCOMING, "display_request"]);
      const unaccounted = onTodayCreated.filter(o => !accounted.has(o.status));
      if (unaccounted.length) {
        console.log("UNACCOUNTED-FOR ORDERS:", unaccounted.length);
        console.table(unaccounted.map(o => ({
          id: o.id,
          status: o.status === undefined ? "(undefined)" : (o.status || "(empty)"),
          createdAt: o.createdAt,
          updatedAt: o.updatedAt,
          readyAt: o.readyAt,
          collectedAt: o.collectedAt,
          outOfStockAt: o.outOfStockAt,
          comingTomorrowAt: o.comingTomorrowAt,
          deleted: o.deleted,
          customerName: o.customerName,
          productName: o.productName,
        })));
      }
      console.log("Tip: full data available as window.__orderAudit.data");
      window.__orderAudit.data = { today, orders, onTodayCreated, byStatusAll, byStatusToday, gaps, dups, ordersNoStatus, ordersUnknownStatus, softDeleted, multiStamp, unaccounted, returnsToday };
    };

    // Auto-run silent reconciliation on every render — only logs if numbers don't add up
    if (onTodayCreated.length > 0) {
      const ready     = onTodayCreated.filter(o => o.status === STATUS.READY).length;
      const collected = onTodayCreated.filter(o => o.status === STATUS.COLLECTED).length;
      const oos       = onTodayCreated.filter(o => o.status === STATUS.OUT_OF_STOCK).length;
      const tomorrow  = onTodayCreated.filter(o => o.status === STATUS.COMING_TOMORROW).length;
      const incoming  = onTodayCreated.filter(o => o.status === STATUS.INCOMING).length;
      const sum = ready + collected + oos + tomorrow + incoming;
      if (sum !== onTodayCreated.length) {
        console.warn("🚨 ORDER COUNT MISMATCH — run window.__orderAudit() for details", {
          total: onTodayCreated.length,
          sum,
          diff: onTodayCreated.length - sum,
        });
      }
    }
  }, [orders, returnsLog]);
  // ── END ORDER AUDIT ────────────────────────────────────────────────────────

  // ── Global edge-swipe-back gesture ──────────────────────────────────────────
  // Swipe right starting within 30px of the left edge → go back to role selector.
  // Attached at document level so it covers every view without modifying each one.
  const edgeSwipeStartX = useRef(null);
  useEffect(() => {
    if (!role) return; // only active when a view is showing

    const onTouchStart = (e) => {
      const x = e.touches[0].clientX;
      edgeSwipeStartX.current = x <= 30 ? x : null;
    };

    const onTouchEnd = (e) => {
      if (edgeSwipeStartX.current === null) return;
      const dx = e.changedTouches[0].clientX - edgeSwipeStartX.current;
      edgeSwipeStartX.current = null;
      if (dx > 80) {
        // Clear Insights/Customers auth so the password is required next time
        if (role === ROLES.INSIGHTS)     sessionStorage.removeItem(INSIGHTS_SESSION_KEY);
        if (role === ROLES.CUSTOMERS_DB) sessionStorage.removeItem(CUSTOMERS_SESSION_KEY);
        setRole(null);
      }
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true });
    document.addEventListener("touchend",   onTouchEnd,   { passive: true });
    return () => {
      document.removeEventListener("touchstart", onTouchStart);
      document.removeEventListener("touchend",   onTouchEnd);
    };
  }, [role]);
  // ────────────────────────────────────────────────────────────────────────────

  // ── A TAP SHOWS THE FRAME AT ONCE (S161 round three, Junid 26 Dec: "opening tabs … slow") ──────────────────────────
  // The new screen used to be built inside the tap: on a phone nothing moved until all of it was drawn. Now the tap's
  // own render is the header and a light frame; the screen is built right behind it in a render that never holds up a
  // touch. The key names the SCREEN, so an item opened inside one (#product/…) never takes its screen away. Home and
  // the TV board open as before, and so does the first screen after a reload.
  const screenKey = hashScreenOf(hash, { signIn: wantAdmin && !isSuperAdmin }) || role || "home";
  const drawnKey = useDeferredValue(screenKey);
  const opening = drawnKey !== screenKey && screenKey !== "home" && screenKey !== ROLES.DISPLAY;
  // Which screen is on view, for the look's own style sheets (styles/tabs/manage.css).
  useEffect(() => { const el = document.documentElement; el.dataset.screen = screenKey; return () => { delete el.dataset.screen; }; }, [screenKey]);
  // Which screens the background may fetch (utils/lazyScreen.jsx): the ones this person can open, likeliest first.
  useEffect(() => {
    if (!authUser || role === ROLES.DISPLAY) { setPreloadScreens(null); return; }
    const mine = preloadListFor({
      isSuperAdmin, hasPermission, canAccessStock, stockAdmin: permRecord?.stockRole === "admin", displayChecks: displayChecksRouteOpen,
      hubCount: hubCountRouteOpen, enginePolicy: enginePolicyVisibleForViewer({ email: authUser?.email, permFlags: permRecord?.permFlags }),
      cardSlip: hasSlipScope(permRecord), brandCheck: canVerifyBrand(authUser, permRecord), stockHold: stockHoldRouteOpen,
      deviceCodes: deviceIdentity?.canManageCodes === true, hidden: (key) => isCardHidden(key, permRecord, isSuperAdmin),
    });
    setPreloadScreens(permSaved ? null : mine, dailyOf(mine));   // files only: every screen still checks its own gate
  }, [authUser, permSaved, permRecord, isSuperAdmin, hasPermission, canAccessStock, displayChecksRouteOpen, hubCountRouteOpen, stockHoldRouteOpen, deviceIdentity, role]);

  // ── ALL CONDITIONAL RETURNS AFTER ALL HOOKS ─────────────────────────────────
  // (Privacy page handled by the outer App wrapper before AuthGate mounts.)

  // Helper: enforce permission on each role-keyed view. If user lacks the
  // permission (e.g. via direct hash navigation that bypassed the tile list),
  // render nothing so the role-reset effect above can drop them to the
  // selector. The UI alone is bypassable; server-side Rules (Phase 2) are
  // the real enforcement.
  const guard = (roleKey, node) => hasPermission(ROLE_TO_PERMISSION[roleKey]) ? node : null;

  let view = null;
  if (opening) {
    view = <ScreenFrame name={screenKey} head={role === ROLES.ASSISTANT && screenKey === role} />;
  } else if (wantDeviceCodes) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    // Junid, or MC's enrolled code-making device. Anyone else signed in as a
    // real account gets the admin sign-in (which only Junid can pass).
    view = (isSuperAdmin || deviceIdentity?.canManageCodes === true)
      ? <DeviceCodesCard isOwner={isSuperAdmin} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantConcreteProducts) {
    view = canVerifyBrand(authUser, permRecord)
      ? <ConcreteProductsCardRoute products={products} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantBfCandidates) {
    view = isSuperAdmin
      ? <BfCandidatesScreen api={bfCandidatesApi} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantPhotoReplacement) {
    view = authUser
      ? <PhotoReplacementScreen products={products} uid={authUser.uid} actions={photoReplacementActions} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantBfSaleList) {
    view = authUser
      ? <BfSaleStoreList api={bfCandidatesApi} store={decodeURIComponent(hash.split("/")[1] || "") || null} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantHouseStyles) {
    view = isSuperAdmin
      ? <HouseStylesPage onExit={() => (window.location.hash = "#black-friday")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantBlackFriday) {
    view = isSuperAdmin
      ? <BlackFridayScreen api={blackFridayApi} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantOnlineOrders) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    view = isSuperAdmin
      ? <OnlineOrdersSettingsCard authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantNetwork) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    view = isSuperAdmin
      ? <NetworkSettingsCard authUser={authUser} products={products} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantShipping) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    view = isSuperAdmin
      ? <ShippingCard authUser={authUser} products={products} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantMirrorFleet) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    // A non-super-admin never gets the card mounted, so none of its reads
    // happen and the kill switch is never rendered. Layer 1 is the tile,
    // layer 3 the component's own identical check.
    view = isSuperAdmin
      ? <MirrorFleetCard authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantCostWatch) {
    // ── THE ROUTE GATE (layer 1 of 2) ──────────────────────────────────────
    // A non-super-admin never gets the card mounted, so none of its reads
    // happen. Layer 2 is the component's own identical check, evaluated
    // independently; deleting either still leaves a working client gate. The
    // enforcement that matters is the RTDB rule on /cost_watch.
    view = isSuperAdmin
      ? <CostWatchCard authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantPushAssign) {
    // ── THE ROUTE GATE (layer 2 of 3) ──────────────────────────────────────
    // A non-super-admin never gets the card mounted at all, so none of its
    // reads happen. Layer 1 is the tile; layer 3 — the only one that is
    // ENFORCEMENT rather than UI — is the RTDB rule that refuses the write
    // (PUSH-ASSIGNMENT-RULES-DEPLOY.md). The component re-checks this same
    // condition independently, so deleting either client layer still leaves a
    // working client gate.
    view = isSuperAdmin
      ? <PushAssignmentsCard authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantUserMgmt) {
    // ── THE ROUTE GATE (layer 1 of 2) ──────────────────────────────────────
    // A REAL check: a non-super-admin never gets UserManagement mounted at all,
    // so none of its state, effects or subscriptions are created. They get the
    // admin sign-in screen instead — the same thing #admin shows, and the useful
    // response, since the usual way to reach this route unauthorized is to open
    // a deep link before signing in.
    //
    // Layer 2 is the component's own gate, which re-checks the identical
    // condition independently (src/components/UserManagement.jsx). Neither layer
    // relies on the other; deleting either one leaves a working gate. That was
    // NOT true before: both comments claimed the other side was gating, and only
    // the component actually was.
    //
    // Hash-routed sub-paths (/#admin/users/<uid>) are parsed inside the
    // component; this only decides whether it renders.
    view = isSuperAdmin
      ? <UserManagement authUser={authUser} onExit={() => (window.location.hash = "")} />
      : <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (wantAdmin && !isSuperAdmin) {
    view = <AdminSignInScreen onCancel={() => (window.location.hash = "")} />;
  } else if (!role) {
    view = <RoleSelector onSelect={setRole} orders={orders} returnsLog={returnsLog} products={products} hasPermission={hasPermission} canAccessStock={canAccessStock} isSuperAdmin={isSuperAdmin} push={push} mute={mute} />;
  } else if (role === ROLES.INSIGHTS)     view = guard(ROLES.INSIGHTS,     <InsightsView   onExit={() => setRole(null)} ordersHeld={ordersHeld} />);
  else if (role === ROLES.SOURCE)         view = guard(ROLES.SOURCE,       <SourceView     orders={orders} returnsLog={returnsLog} products={products} onExit={() => setRole(null)} />);
  else if (role === ROLES.RETURNS)        view = guard(ROLES.RETURNS,      <ReturnsView    orders={orders} products={products} onExit={() => setRole(null)} />);
  else if (role === ROLES.CUSTOMERS_DB)   view = guard(ROLES.CUSTOMERS_DB, <CustomersView  onExit={() => setRole(null)} />);
  else if (role === ROLES.DISPLAY) {
    // TV mode is chrome-free, but a hidden top-right DOUBLE-tap exits back to
    // the view picker (TvDisplayMockup renders the invisible zone from onExit).
    view = guard(ROLES.DISPLAY, <TvWithAutoCollect orders={sharedOrders} section={tvSectionForShop(orderNetwork, myShop)} onExit={() => setRole(null)} />);
  }
  else if (role === ROLES.ADMIN)     view = guard(ROLES.ADMIN,            <AdminView     products={products} orders={orders} onExit={() => setRole(null)} />);
  // AI Studio is route-guarded on the REAL isSuperAdmin flag (verified email),
  // not a grantable permission string — a non-super-admin who lands here via a
  // persisted role or manual state gets null and drops back to the selector.
  else if (role === ROLES.AI_STUDIO) view = aiStudioRouteOpen ? <AiStudioView products={products} onExit={() => setRole(null)} /> : null;
  // Display Checks — route-guarded on the module gate (master flag + super-admin
  // or store-scoped grant); a viewer who no longer qualifies gets null and the
  // reset effect drops them home. Shell only — reads no data.
  else if (role === ROLES.DISPLAY_CHECKS) view = displayChecksRouteOpen ? <DisplayChecks onExit={() => setRole(null)} products={products} /> : null;
  else if (role === ROLES.STOCK)     view = canAccessStock ? <StockView products={products} orders={orders} ordersScope={myShop} onExit={() => setRole(null)} /> : null;
  // TEMPORARY — hub sneaker stock-take. `products` is passed (not re-read): App
  // already holds the catalogue, and the count view freezes it on entry.
  // viewer.stockRole is the STORED role, deliberately NOT the super-admin-widened
  // `stockRole` above: the RTDB rules read /users/{uid}/stockRole and know nothing
  // about the client super-admin list, so the write gate must be told the truth or it would
  // promise corrections it cannot deliver.
  else if (role === ROLES.HUB_SNEAKER_COUNT) view = hubCountRouteOpen
    ? <DuplicatesHome products={products} actorRole={stockRole}
        viewer={{ email: authUser?.email, stockRole: permRecord?.stockRole || null }}
        onBack={() => { requestHomePanel("admin"); setRole(null); }} onUser={() => { requestHomePanel("account"); setRole(null); }}
        onExit={() => setRole(null)} />
    : null;
  // TEMPORARY — Shipment Release (count-integrity hold lane). The view
  // re-checks owner/delegate against the live config; actorRole is the widened
  // stockRole because the release writes are transfer_in movements, which the
  // live rules allow for any stockRole holder.
  else if (role === ROLES.STOCK_HOLD) view = stockHoldRouteOpen
    ? <StockHoldRelease viewer={{ email: authUser?.email, uid: authUser?.uid }}
        actorRole={stockRole} onExit={() => setRole(null)} />
    : null;
  else if (role === ROLES.DISPLAY_REGISTRATION) view = displayRegRouteOpen
    // `orders`/`ordersScope` are for the Unregistered Displays tab that now
    // lives inside this card: the wall walk raises display requests, and its
    // one-open-request guard is only as wide as the order feed it can see, so
    // it needs the scope to refuse a wall it cannot read. Same two props the
    // Stock console passed it before the move.
    ? <DisplayRegistrationView products={products} orders={orders} ordersScope={myShop} myShop={myShop} onExit={() => setRole(null)} />
    : null;
  else if (role === ROLES.STOCK_AUDIT) view = stockAuditRouteOpen
    // `products` is the list App already streams for every screen — the row
    // photos come off it, so a picture costs the audit snapshot nothing.
    ? <StockAuditView products={products} myShop={myShop} onExit={() => setRole(null)} />
    : null;
  else if (role === ROLES.HEALTH)    view = canAccessStock ? <HealthView products={products} onExit={() => setRole(null)} onOpenMissingProducts={() => setRole(ROLES.MISSING_PRODUCTS)} /> : null;
  // Missing Products — its own route (22 Nov 2026). Same gate as Inventory Health.
  else if (role === ROLES.MISSING_PRODUCTS) view = canAccessStock ? <MissingProductsScreen products={products} onExit={() => setRole(null)}
    onOpenEnginePolicy={enginePolicyVisibleForViewer({ email: authUser?.email, permFlags: permRecord?.permFlags }) ? () => setRole(ROLES.ENGINE_POLICY) : null} /> : null;
  else if (role === ROLES.TOTAL_STOCK) view = canAccessStock ? <NetworkTotals products={products} onExit={() => setRole(null)} /> : null;
  else if (role === ROLES.STOCK_LOCATOR) view = canAccessStock ? <StockLocator products={products} onExit={() => setRole(null)} /> : null;
  else if (role === ROLES.ATTENTION) view = canAccessStock ? <AttentionView products={products} onExit={() => setRole(null)} /> : null;
  else if (role === ROLES.MARKETING) view = canAccessStock ? <MarketingView products={products} onExit={() => setRole(null)} /> : null;
  // The Display Register route is GONE (2026-08-06): displays are hub stock and
  // the register merged into HubCleanup behind ROLES.HUB_SNEAKER_COUNT above.
  // Shopify Publishing — the full-page review tab. Reads /shopify_publish in
  // partial slices only; writes only /shopify_publish (store-enforced).
  else if (role === ROLES.SHOPIFY_PUBLISH) view = shopifyRouteOpen
    ? <ShopifyPublishTabs products={products} onExit={() => setRole(null)} />
    : null;
  // Social — the content engine. Reads /social_posts in bounded per-status
  // queries and /social_style_refs one page at a time; writes only those two
  // nodes. It cannot post: the Mac mini publisher does that, and re-checks
  // approval itself at the moment of sending.
  else if (role === ROLES.SOCIAL) view = socialRouteOpen
    ? <SocialView products={products} onExit={() => setRole(null)} />
    : null;
  // TV Ad — writes /settings/tvAd only; the TV screen overlay reads it live.
  else if (role === ROLES.TV_AD) view = tvAdRouteOpen
    ? <TvAdSettingsCard onExit={() => setRole(null)} />
    : null;
  // ── ENGINE POLICY — GATE 2 OF 3: THE ROUTE ────────────────────────────────
  // Evaluated INDEPENDENTLY of the tile. A persisted role in localStorage, a
  // pasted hash, or hand-edited component state all arrive here, and none of
  // them reach the screen: the check is on the live Firebase Auth email and the
  // live /users record, neither of which a stored value can forge.
  //
  // The viewer object is built HERE, inline, from this component's own values —
  // it is deliberately not the tile's `enginePolicyViewer`. Two gates sharing
  // one object would be one gate with two call sites.
  //
  // `stockRole` rides along on the viewer PASSED TO THE CARD but is deliberately
  // NOT part of the gate: it decides only whether the Seating tab's three
  // direct-to-RTDB buttons can write, which is the question the live rules ask
  // (see enginePolicySeatingWritable). It opens nothing on its own.
  //
  // A refused viewer gets AdminSignInScreen, not a refusal — the same treatment
  // #admin/users has had since PR #302, and the useful response, because the
  // ordinary way to land here unauthorized is a deep link opened before signing
  // in with the owner's Google account. Deliberately NOT `null`: null would let
  // the role-reset effect bounce them home with no explanation of what to do.
  //
  // ROLES.ENGINE_POLICY is also deliberately absent from that reset effect, so
  // the sign-in screen stays up long enough to be used instead of being reset
  // out from under the viewer on the next render.
  //
  // Gate 3 (the server) and gate 2b (the component's own check, which holds no
  // hooks so a refused viewer opens nothing) are both real and independent.
  // Deleting any one of the three must fail tests.
  else if (role === ROLES.ENGINE_POLICY) view = enginePolicyVisibleForViewer({ email: authUser?.email, permFlags: permRecord?.permFlags })
    ? <EnginePolicyCard viewer={{ email: authUser?.email, permFlags: permRecord?.permFlags, stockRole: permRecord?.stockRole }} products={products} onExit={() => setRole(null)} />
    : <AdminSignInScreen onCancel={() => setRole(null)} />;
  else if (role === ROLES.CARD_RECON) view = guard(ROLES.CARD_RECON, <CardReconScreen onExit={() => setRole(null)} />);
  // GATE 2 of 2 for Card Slip: the per-till scope on the person's own record.
  else if (role === ROLES.CARD_SLIP) view = hasSlipScope(permRecord) ? <CardSlipScreen onExit={() => setRole(null)} /> : null;
  else if (role === ROLES.BARCODES)  view = <BarcodeCatalog products={products} canMint={canMint} myShop={myShop} onExit={() => setRole(null)} />;
  else if (role === ROLES.PRICE_LABELS) view = <PriceLabels onExit={() => setRole(null)} />;
  // ROLES.LABEL_PRINT has no route of its own any more (S46): Print Labels opens
  // inside Display Registration. A device that saved it as its last screen is
  // sent home (the effect above).
  else if (role === ROLES.ASSISTANT) view = guard(ROLES.ASSISTANT,        <AssistantView products={products} orders={sharedOrders} onExit={() => setRole(null)} />);
  else if (role === ROLES.WAREHOUSE) view = guard(ROLES.WAREHOUSE,        <WarehouseView products={products} onExit={() => setRole(null)} />);
  else if (role === ROLES.CUSTOMER)  view = guard(ROLES.CUSTOMER,         <CustomerView  orders={sharedOrders} shop={myShop} onExit={() => setRole(null)} />);
  else if (role === ROLES.BROADCAST_GROUPS) view = guard(ROLES.BROADCAST_GROUPS, <BroadcastGroupsView authUser={authUser} onExit={() => setRole(null)} />);

  // "This device's clock is wrong" — gated on ROLE, not on tree position. Being a
  // child of AuthGate is NOT enough to mean staff-only: ROLES.DISPLAY renders the
  // SAME TvWithAutoCollect the #tv shell does, right here inside AppInner, so a
  // tree-placed banner would paint across the customer queue board — DISPLAY is
  // customer-facing and carries no staff chrome. Sibling of the boundary, so a
  // crash in `view` still leaves it up.
  const showClockWarning = role !== ROLES.DISPLAY;

  return (
    <>
      <PWAUpdateBanner />
      <ReactivationNotice />
      {/* Sibling of the boundary, like the clock warning: a crash in `view`
          still leaves the alert on screen. */}
      <PushBanner banner={foregroundPush.banner} onOpen={foregroundPush.open} onDismiss={foregroundPush.dismiss} />
      {showClockWarning && <ClockWarningBanner />}
      {!role && <AndroidInstallChip />}
      {!role && <IOSInstallTooltip />}
      {/* One shared /insights_log subscription for the whole-node readers
          (Insights, Customers, Admin). LAZY — a session that never opens one of
          those screens downloads nothing — and released ~5 min after the last
          consumer unmounts so the 18.73 MB is not held on a tablet that has
          moved on. See src/insights/InsightsLogProvider.jsx. */}
      <InsightsLogProvider authReady={insightsAuthReady}>
        <AppErrorBoundary key={role || "home"}>
          {/* THE SKY HEADER ON EVERY SCREEN (design/DNA.md): grid = home, the
              wordmark, and a pill naming the screen. Home and the order view
              draw their own (they have reference images); the customer TV
              board has its own world and none. */}
          {view && view.type !== RoleSelector && role !== ROLES.ASSISTANT && role !== ROLES.DISPLAY && (
            <SkyShellHeader tag={skyScreenTag(role, hash)} sticky={role !== ROLES.BARCODES}
                            backLabel={parentOf({ role, hash }).label}
                            onBack={() => {
                              // Up ONE level in the route hierarchy (skyNav.js), not
                              // browser history: an item → its list; a card → Admin.
                              const up = parentOf({ role, hash: window.location.hash });
                              if (up.level === "card") { window.location.hash = up.hash; return; }
                              requestHomePanel(up.panel);
                              setRole(null); if (window.location.hash) window.location.hash = "";
                            }}
                            onUser={() => { requestHomePanel("account"); setRole(null); if (window.location.hash) window.location.hash = ""; }}
                            onHome={() => { requestHomePanel(null); setRole(null); if (window.location.hash) window.location.hash = ""; }} />
          )}
          {view}
        </AppErrorBoundary>
      </InsightsLogProvider>
    </>
  );
}

// ─── TV ONLY SHELL ────────────────────────────────────────────────────────────
// Mounted by AuthGate when hash === "#tv". Pulls orders via the anonymous
// auth that AuthGate kicks off; renders the bare TV display with no admin
// chrome, no role selector, no login screen.
function TvOnlyShell() {
  const orders = useTvOrders(); // key-range scoped — see useTvOrders
  // Hidden top-right double-tap leaves the #tv kiosk URL → back to the normal app.
  return <TvWithAutoCollect orders={orders} section={2} onExit={() => { window.location.hash = ""; }} />;
}

// The same shell for a Section 1 kiosk (?section=1#tv): its own stores' orders.
function SectionTvShell({ section }) {
  const orders = useSectionTvOrders(section);
  return <TvWithAutoCollect orders={orders} section={section} onExit={() => { window.location.hash = ""; }} />;
}

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
// Default export wraps AppInner in AuthGate. The renderTv callback returns
// the TV-only shell so it never mounts on non-TV routes. Privacy page is
// the only path that bypasses both AuthGate and the rest of the shell.
export default function App() {
  if (typeof window !== "undefined" && window.location.pathname === "/privacy") {
    return <PrivacyPage />;
  }
  return (
    <>
      {/* Deploy pickup for long-lived warehouse/TV tabs — banner + idle
          auto-reload (src/update/updateChecker.js). Outside AuthGate so the
          TV shell (which never navigates or re-auths) updates itself too. */}
      <UpdateBanner />
      {/* The offline mirror's status dot. Renders nothing at all unless this
          device is running the mirror, so it costs nothing everywhere else.
          Fixed rather than in a header because this app has several shells
          (warehouse, assistant, TV) and the one question it answers — "is what
          I am looking at current?" — is the same in all of them. */}
      <div style={{ position: "fixed", right: 10, top: 8, zIndex: 900, display: "flex", alignItems: "center", gap: 6 }}>
        {/* "Updating…" while a saved or mirrored copy catches up after the
            app comes back (src/offline/resumeFreshness.js). */}
        <ResumeUpdatingMarker />
        <MirrorDot />
      </div>
      <AuthGate renderTv={() => (tvSectionFromSearch(window.location.search) === 1 ? <SectionTvShell section={1} /> : <TvOnlyShell />)}>
        <AppErrorBoundary>
          <AppInner />
          {/* "N photos uploading" — the Add Product photo queue (S25-FASTSAVE). */}
          <PhotoQueuePill />
          {/* S66: the refill pop-up for a sneaker this device just saved. */}
          <IntakeRefillSheet />
        </AppErrorBoundary>
      </AuthGate>
    </>
  );
}
