// ─── ENGINE: shared helpers and data hooks ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { ref, set, update, push, query, orderByChild, equalTo } from "firebase/database";
import { onAuthStateChanged } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { database, auth, functions } from "../firebase";
import { filterMergedProducts, followMerge } from "../utils/mergedProducts";
import { markScreenReady } from "../offline/screenReady";
import { useMirroredPath } from "../offline/useMirroredPath";
import { useOrdersGap } from "../offline/useOrdersGap.js";
import { applyOrdersGap } from "../offline/ordersGap.js";
import { useNewestOrdersWindow } from "../offline/newestOrdersWindow.js";
import { notePendingUpdate } from "../offline/pendingWrites";
import { subscribeLivePath, subscribeLiveQuery, childQueryKey } from "../utils/sharedLiveRead";
import { buildCustomerIndex } from "../insights/customerIndex";
import { detectPlatform, narrowBreakpointFor } from "../device/platform";
import { orderActionName, stampPatch, stampRecord } from "../device/deviceStamp";
import { applyMovement } from "../components/stock/applyMovement";
import { listenerRetryDelay } from "../utils/listenerRetry";
import { currentNetwork } from "../utils/networkStore";
import { crHubIds, hubLabel as registryHubLabel, orderIsAtHub, hubOrderField, dispatchHoldMs } from "../utils/sectionRouting";
import { shopLabelOf } from "../utils/stores";
import { withoutUndefined } from "../utils/withoutUndefined";
import { QUEUE_INCOMING, QUEUE_READY } from "../components/layby/contract";
import { crMovementId } from "../components/stock/crQueueGrouping";

/*@lift core1*/

// ─── WHATSAPP — via Firebase Cloud Function (europe-west1) ───────────────────
// The Meta API cannot be called directly from the browser (CORS). All sends
// are proxied through the sendWhatsApp Cloud Function which enqueues to the
// outbox. sendWhatsApp is an authenticated onCall (httpsCallable attaches the
// signed-in user's ID token automatically), so only signed-in staff can send —
// the callable protocol replaced the old open HTTP endpoint. Fire-and-forget:
// order notifications must never block or fail the underlying action.
function sendWhatsAppTemplate(phone, templateName, params = []) {
  if (!phone) return;
  httpsCallable(functions, "sendWhatsApp")({
    templateName,
    recipientPhone: phone,
    templateParams: params,
  }).catch(err => console.warn("WhatsApp send failed:", err));
}/*@end core1*/
/*@lift core2*/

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
const STATUS = { INCOMING: QUEUE_INCOMING, READY: QUEUE_READY, OUT_OF_STOCK: "out_of_stock", COLLECTED: "collected", COMING_TOMORROW: "coming_tomorrow" };/*@end core2*/
/*@lift core3*/

// ─── DESIGN TOKENS ────────────────────────────────────────────────────────────
const FONT   = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
const BG     = "#000000";
const CARD   = "rgba(4,5,10,1)";
const BLUE   = "#4A7FFF";/*@end core3*/
/*@lift core4*/
const BORDER = "1px solid rgba(60,110,255,.12)";/*@end core4*/
/*@lift core5*/
const RADIUS = "14px";
const GLOW   = "0 0 12px rgba(60,110,255,.15)";/*@end core5*/
/*@lift core6*/

// ─── PRODUCTS HOOK + DIRECT FIREBASE WRITES ──────────────────────────────────
// Products are stored at /products/{id} — one node per product, never a full
// array replacement. This prevents any race condition where two devices writing
// concurrently could clobber each other's data.
//
// Persist a view's active-tab selection across page refreshes. Stored under
// `tabState:<sectionKey>` so the keyspace is consistent and greppable. Falls
// back to defaultTab if localStorage is unavailable (private-mode Safari).
function usePersistedTab(sectionKey, defaultTab) {
  const storageKey = `tabState:${sectionKey}`;
  const [tab, setTabRaw] = useState(() => {
    try { return localStorage.getItem(storageKey) || defaultTab; }
    catch { return defaultTab; }
  });
  const setTab = (next) => {
    try { localStorage.setItem(storageKey, next); } catch { /* ignored */ }
    setTabRaw(next);
  };
  return [tab, setTab];
}

// Tracks Firebase anonymous-auth readiness for any data hook that needs it.
// Database rules require auth !== null; if onValue is called before sign-in
// completes, the read is rejected and the listener stays dead (it does not
// auto-retry on permission errors). Every data hook below gates its effect
// on this so the listener registers (or re-registers) once auth is live.
// Initial state reads auth.currentUser synchronously — covers the case where
// IndexedDB still has a cached anonymous credential (the regular Safari path).
function useAuthReady() {
  const [ready, setReady] = useState(() => !!auth.currentUser);
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => setReady(!!user));
    return () => unsub();
  }, []);
  return ready;
}

// ── The UNFILTERED product index, for by-id lookups only ─────────────────────
// useProducts filters merged-away records out of the array every view renders
// from — but an ORDER stamped with a merged-away productId still has to find
// its product (the send-size guard, the dispatch-transfer footwear check, the
// returns classifier all break on `undefined`). This module-level index keeps
// EVERY record, and resolveProductById follows the mergedInto pointer to the
// survivor. Module-level (not React state) because the lookup sites live in
// components across this one file and the index changes exactly when
// useProducts' subscription fires.
let ALL_PRODUCTS_BY_ID = {};
function resolveProductById(id) {
  if (!id) return null;
  return followMerge(ALL_PRODUCTS_BY_ID, id);
}

// Legacy data: earlier versions stored products as { items: [...] } at /products.
// We migrate that on first read into per-id nodes so existing data isn't lost.
function useProducts() {
  const authReady = useAuthReady();
  const [products, setProducts] = useState([]);

  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // /products is 4.7 MB and this subscription is paid on every cold load. When
  // this device serves it from its local copy the subscription below is never
  // opened; `applyProductsSnapshot` is the SAME function either way, so what
  // the app ends up holding is identical to the byte.
  const mirrored = useMirroredPath("products", authReady);
  const live = mirrored.verdict === "fallback";

  const applyProductsSnapshot = useCallback((data, { allowMigration }) => {
      if (!data) { setProducts([]); return; }

      // Legacy shape: { items: [...] } written by old useFirebaseState code.
      // Only migrate if items is a non-empty array AND contains valid products.
      // CRITICAL: never write to Firebase unless validItems.length > 0 — an
      // empty patch of just { items: null } would wipe the entire products node.
      if (data.items && Array.isArray(data.items) && data.items.length > 0) {
        const validItems = data.items.filter(p => p && p.id && p.name);
        if (validItems.length > 0) {
          if (!allowMigration) {
            // Read-only path: present the items, write nothing.
            ALL_PRODUCTS_BY_ID = Object.fromEntries(validItems.map(p => [p.id, p]));
            setProducts(filterMergedProducts(validItems));
            return;
          }
          const patch = { items: null };
          for (const p of validItems) patch[p.id] = p;
          update(ref(database, "products"), patch)
            .catch(err => console.warn("Product migration failed:", err));
          ALL_PRODUCTS_BY_ID = Object.fromEntries(validItems.map(p => [p.id, p]));
          setProducts(filterMergedProducts(validItems));
        }
        // If validItems is empty, do NOT write anything — silently skip.
        return;
      }

      // Per-id shape: only include objects that look like real products.
      // filter(Boolean) alone is not enough — Firebase can deserialise a stored
      // array as a plain object {"0":{...},"1":{...}} which passes Boolean but
      // is not a product. Requiring id + name excludes all such artefacts.
      //
      // MERGED-AWAY products (a `mergedInto` pointer, written by the server-side
      // mergeProducts) are dropped HERE — the one chokepoint every list, search
      // and picker renders from — so the losing half of a merge disappears from
      // the operator's world without any surface needing its own filter. The
      // record itself stays in RTDB because old sales/movements reference it;
      // by-id lookups follow the pointer via utils/mergedProducts.followMerge.
      const all = Object.values(data).filter(v => v && typeof v === "object" && v.id && v.name);
      ALL_PRODUCTS_BY_ID = Object.fromEntries(all.map(p => [p.id, p]));
      setProducts(filterMergedProducts(all));
      if (all.length) markScreenReady();   // the saved-copy download waits for this (screenReady.js)
  }, []);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    // Shared and kept across a screen switch (utils/sharedLiveRead.js): the
    // owner dashboard, the warehouse view and the shop view each call this
    // hook, and moving between them used to download the catalogue again.
    const unsub = subscribeLivePath("products", (snap) => {
      // The legacy {items:[...]} migration WRITES, so it only ever runs on the
      // live path — a mirrored read must never write to the database it is a
      // copy of, and a device holding a stale mirror could otherwise re-post a
      // migration that has long since happened.
      applyProductsSnapshot(snap.val(), { allowMigration: true });
    }, (err) => {
      console.warn("Firebase read error on /products:", err);
    });
    return () => unsub();
  }, [authReady, live, applyProductsSnapshot]);

  useEffect(() => {
    if (live || !mirrored.settled) return;
    applyProductsSnapshot(mirrored.value, { allowMigration: false });
  }, [live, mirrored.settled, mirrored.value, applyProductsSnapshot]);

  return products;
}/*@end core6*/
/*@lift core7*/

// Phase 14A: products can belong to multiple hubs. New shape is `hubs: [...]`,
// values from { "hub1", "hub2", "hub3" }. Legacy products only have a single
// `hub` string; getProductHubs unifies both shapes so call sites stay agnostic
// (no data migration needed). Pine view (Hub 3) ships in Phase 14B.
// Trial: "hubC" (Hub C) is a warehouse destination for customer clothing
// orders. It is NOT a product-tagging hub — clothing customer orders route here
// regardless of the product's `hubs`, so hubC never appears in getProductHubs /
// the product editor. To retire the trial, drop hubC here and the few hubC
// branches in AssistantView.placeOrders + WarehouseView.
// Sections: the labels are read off the network registry (so the Concrete
// Stockroom has one, and a hub renamed on the Network card shows its new name)
// through the same `HUB_LABELS[hub]` lookup every call site already makes.
// An id the registry does not know answers undefined, as a missing key did.
const HUB_LABELS = new Proxy({}, {
  get: (_t, hub) => {
    if (typeof hub !== "string" || !hub) return undefined;
    const label = registryHubLabel(currentNetwork(), hub);
    return label && label !== hub ? label : undefined;
  },
});
// Shop labels, the same way: SHOP_LABELS[shop] → the registry's name for it
// ("Pine" stays "Pine" — see utils/stores.js), undefined for an unknown id.
const SHOP_LABELS = new Proxy({}, {
  get: (_t, shop) => {
    if (typeof shop !== "string" || !shop) return undefined;
    const label = shopLabelOf(shop, currentNetwork());
    return label && label !== shop ? label : undefined;
  },
});
// CR (Shop Refill) routing — THE single map from a store universe to the hub that
// fulfils its clothing refills: PE/Trophy (central) → hub2, Pine → hub3. The
// warehouse "CR Orders" tab exists on exactly these hubs (CR_HUBS), each
// fulfilling from its OWN stock. Adding a future store/hub is one line here
// (shopUniverse(shop) → universe → hub); everything downstream derives from it.
const CR_HUB_BY_UNIVERSE = { central: "hub2", pine: "hub3" };
// "No product is unavailable" — one shared empty set, so the Marathon PE /
// Trophy screen hands its cards the same object on every render.
const NO_UNAVAILABLE = new Set();
const NO_LAST_PAIR = new Set();/*@end core7*/
/*@lift core8*/
// Sections: CR_HUB_BY_UNIVERSE is now only Marathon PE's / Trophy's answer (the
// literal they have always had). Every other shop asks the network registry
// (utils/sectionRouting.js), and the hubs that carry the CR tab are read from
// it too: every hub that is not sneakers-only — Hub 2, Hub 3, the Concrete
// Stockroom.
const crHubsNow = () => crHubIds(currentNetwork());
function getProductHubs(product) {
  return product?.hubs || (product?.hub ? [product.hub] : []);
}/*@end core8*/
/*@lift core9*/

// NOTE: product-level depletion *blocking* (Phase 15 — `depletedAt`/`depletedBy`
// flagging a product blurred + un-orderable, the Depleted Products view, and
// "Bring Live") was RETIRED. A "stock depleted" refill resolution now only
// resolves the order task and feeds Insights (insights_log action
// "stock_depleted" + the Insights → Stock Depleted tab). Products are always
// live & orderable. Any legacy `depletedAt` left on a product is inert.

// ─── ORDERS HOOK + DIRECT FIREBASE WRITES ────────────────────────────────────
// A "cancelled" order (the on-hold orders closed by Junid on 26 Nov 2026) is
// kept in the database but never handed to a screen: every order feed below
// drops it, so it shows in no Incoming / Ready / Out of Stock / Complete /
// History list, on no TV and in no tracker.
// Orders are stored at /orders/{orderId} so each order is its own node — that
// way two devices mutating different orders (or the same one) never clobber
// each other. Each component does its own update() against the specific path
// instead of replacing the whole list.
//
// Legacy data: earlier versions stored orders as { items: [...] } at /orders.
// We migrate that on first read into per-id nodes so existing data isn't lost.
// scopeShop: when set (a store-assigned staff user's destShop, e.g. "trophy"), the
// read is a destShop-scoped query — the /orders rule REJECTS an unscoped full read
// from a store-assigned user, so this is genuine data-level isolation, not just UI.
// null/undefined (warehouse, admin, super-admin, anonymous TV) → full-node read.
// The returned array carries a `settled` FLAG (a property on the array, so
// every existing consumer — map, filter, length, spread — is untouched). Most
// screens do not care: a list that fills in a moment later is normal. The
// alternatives strip does, because before /orders answers the ready-promise
// map is EMPTY, which is indistinguishable from "nothing is promised" — and a
// recommendation made on that basis asserts availability nobody has checked
// (independent review, 2026-09-06).
function useOrders(scopeShop = null, enabled = true) {
  const authReady = useAuthReady() && enabled;
  const [orders, setOrders] = useState(() => Object.assign([], { settled: false, scope: scopeShop }));
  // A cancelled listener is dead in the SDK: re-subscribe on a backoff
  // (utils/listenerRetry.js — the TV board sat on 0 all of 28 Nov morning).
  const [retryTick, setRetryTick] = useState(0);
  const retryTries = useRef(0);
  const retryScope = useRef(null);   // a new scope starts its backoff from the first step

  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // /orders is 2.6 MB. The mirror holds the whole node, so a SCOPED caller
  // filters locally on the same `destShop` the server query uses — the same
  // rows, chosen the same way, without the node coming down the wire.
  // A SHOP-BOUND TABLET (3 Dec 2026) may not read the whole node, so it holds
  // only its own shop's orders (offline/legScope.js) — and this caller, asking
  // for that same shop, is the one reader that copy can answer. Naming the
  // scope here is what stops the tablet holding the shop's whole order book as
  // a live query, re-sent in full (4.85 MB for marathon-pe) on every wake.
  const mirroredOrders = useMirroredPath("orders", authReady, { scope: scopeShop });
  const liveOrders = mirroredOrders.verdict === "fallback";
  // Orders the mirror has not caught up with yet, read live and laid over the
  // copy (offline/ordersGap.js, S46): a new order is on screen in seconds
  // even while the copy is still catching up.
  const ordersGap = useOrdersGap(!liveOrders && mirroredOrders.settled && authReady, scopeShop);

  useEffect(() => {
    if (liveOrders || !mirroredOrders.settled) return;
    const data = applyOrdersGap(mirroredOrders.value, ordersGap);
    if (!data) { setOrders(Object.assign([], { settled: true, scope: scopeShop })); return; }
    const arr = Object.values(data).filter((o) => o?.status !== "cancelled")
      // Not just filter(Boolean). The legacy {items:[...]} shape would yield
      // ONE element that is an array, which sorts by an undefined createdAt
      // and renders as a broken order row. The live path detects and MIGRATES
      // that shape; a read-only path cannot, so it declines to render it —
      // same guard useProducts applies, for the same reason.
      .filter(o => o && typeof o === "object" && !Array.isArray(o))
      .filter(o => !scopeShop || o?.destShop === scopeShop)
      .sort((a, b) => tsMs(b?.createdAt) - tsMs(a?.createdAt));
    setOrders(Object.assign(arr, { settled: true, scope: scopeShop }));
  }, [liveOrders, mirroredOrders.settled, mirroredOrders.value, ordersGap, scopeShop]);

  useEffect(() => {
    if (!authReady || !liveOrders) return undefined;
    const ordersRef = ref(database, "orders");
    // Legacy /orders can briefly be an ARRAY under .items; a scoped query only
    // makes sense on the per-id map. The migration below rewrites it, after which
    // the scoped query applies. For the scoped read we query by destShop.
    const readRef = scopeShop
      ? query(ordersRef, orderByChild("destShop"), equalTo(scopeShop))
      : ordersRef;
    // Shared per query and kept across a screen switch
    // (utils/sharedLiveRead.js). The key names the query completely, so a
    // shop-scoped read never shares a listener with the whole node or with
    // another shop's.
    const readKey = scopeShop ? childQueryKey("orders", "destShop", scopeShop) : "orders";
    if (retryScope.current !== readKey) { retryScope.current = readKey; retryTries.current = 0; }
    let retryTimer = null;
    const unsub = subscribeLiveQuery(readKey, () => readRef, (snap) => {
      retryTries.current = 0;
      const data = snap.val();
      if (!data) {
        setOrders(Object.assign([], { settled: true, scope: scopeShop }));
        return;
      }
      // Legacy shape detected — migrate.
      if (Array.isArray(data.items)) {
        // Use update() not set() so we don't clobber any per-id orders that
        // may have just been written by another device. items: null clears
        // the legacy array; each order gets a node at /orders/{id}.
        const patch = { items: null };
        for (const o of data.items) {
          if (o && o.id) patch[o.id] = o;
        }
        update(ordersRef, patch).catch((err) => {
          console.warn("Order migration write failed:", err);
        });
        const arr = data.items.slice().sort((a, b) =>
          tsMs(b?.createdAt) - tsMs(a?.createdAt)
        );
        setOrders(Object.assign(arr, { settled: true, scope: scopeShop }));
        return;
      }
      // Normal shape: map of id → order. Convert to sorted array.
      const arr = Object.values(data).filter((o) => o?.status !== "cancelled")
        .filter(Boolean)
        .sort((a, b) => tsMs(b?.createdAt) - tsMs(a?.createdAt));
      setOrders(Object.assign(arr, { settled: true, scope: scopeShop }));
    }, (err) => {
      // A read ERROR leaves settled FALSE deliberately: the promise map is
      // empty for a reason that has nothing to do with the shelf.
      console.warn("Firebase read error on /orders:", err);
      // …but an error AFTER a first successful snapshot left `settled` true and
      // the last array in place, so a consumer went on treating stale evidence
      // as current (final gate review). The flag says so without disturbing
      // `settled`, which every other consumer reads: the display self-heal is
      // the one consumer that WRITES from this evidence, and it stops.
      // A refused read for a shop just switched to (all-store access) must not
      // leave the PREVIOUS shop's orders on screen under the new shop's name:
      // a different scope gets an empty, unsettled, errored list instead.
      setOrders((prev) => (prev.scope === scopeShop
        ? Object.assign(prev.slice(), { settled: prev.settled === true, error: true, scope: scopeShop })
        : Object.assign([], { settled: false, error: true, scope: scopeShop })));
      // Open it again on the backoff; the rows above stay on screen meanwhile.
      const delay = listenerRetryDelay(retryTries.current);
      retryTries.current += 1;
      retryTimer = setTimeout(() => setRetryTick((n) => n + 1), delay);
    });
    return () => { if (retryTimer) clearTimeout(retryTimer); unsub(); };
  }, [authReady, scopeShop, liveOrders, retryTick]);

  // ALL-STORE ACCESS (20 Nov 2026): the scope can change in place (a confirmed
  // switch of the active shop). Until the new scope's first answer, hand back
  // an EMPTY UNSETTLED list — never the previous shop's orders — so every
  // guard that waits for `settled` fails closed instead of reading the wrong
  // shop's evidence.
  const pendingForScope = useMemo(() => Object.assign([], { settled: false, scope: scopeShop }), [scopeShop]);
  if (orders.scope !== scopeShop) return pendingForScope;
  return orders;
}

// ─── ONE HUB'S ORDERS (Junid, 26 Nov 2026) ───────────────────────────────────
// The hub Orders card used to read the WHOLE /orders node (4.4 MB on 26 Nov).
// It now asks for the selected hub's orders only — orderByChild(hub field)
// .equalTo(hub), indexed in the live rules — and a device with the offline
// mirror filters its local copy the same way (orderIsAtHub), downloading nothing.
// Measured 26 Nov: Hub 1 805 KB, Hub 2 3,110 KB (its clothing refill lines),
// Hub 3 488 KB, against 4,402 KB for the whole node.
function useHubOrders(hub, network) {
  const authReady = useAuthReady() && !!hub;
  const [orders, setOrders] = useState(() => Object.assign([], { settled: false, scope: hub }));
  const mirrored = useMirroredPath("orders", authReady);
  const live = mirrored.verdict === "fallback";
  // Same gap reader as useOrders (offline/ordersGap.js, S46): the queue shows
  // an order the moment it is placed, not when the copy has caught up.
  const ordersGap = useOrdersGap(!live && mirrored.settled && authReady, null);
  // Live newest-orders window over the copy (offline/newestOrdersWindow.js, S118):
  // a new order shows the moment it is written, whatever the mirror or socket is doing.
  const windowRows = useNewestOrdersWindow(!live && mirrored.settled && authReady);
  const [hubRetryTick, setHubRetryTick] = useState(0);
  const hubRetryTries = useRef(0);
  const field = hub ? hubOrderField(network, hub) : null;
  const shape = useCallback((data) => Object.assign(
    Object.values(data || {}).filter((o) => o?.status !== "cancelled")
      .filter((o) => o && typeof o === "object" && !Array.isArray(o))
      .filter((o) => orderIsAtHub(network, o, hub))
      .sort((a, b) => tsMs(b?.createdAt) - tsMs(a?.createdAt)),
    { settled: true, scope: hub },
  ), [network, hub]);

  useEffect(() => {
    if (live || !mirrored.settled || !hub) return;
    // Window first, gap last: the window never carries a delete, so a removal the
    // gap has read must win over a window row the retry is still holding.
    setOrders(shape(applyOrdersGap(applyOrdersGap(mirrored.value, windowRows), ordersGap)));
  }, [live, mirrored.settled, mirrored.value, ordersGap, windowRows, hub, shape]);

  useEffect(() => {
    if (!authReady || !live || !field) return undefined;
    const readRef = query(ref(database, "orders"), orderByChild(field), equalTo(hub));
    let retryTimer = null;
    const unsub = subscribeLiveQuery(childQueryKey("orders", field, hub), () => readRef,
      (snap) => { hubRetryTries.current = 0; setOrders(shape(snap.val())); },
      (err) => {
        console.warn(`Firebase read error on /orders (${field}=${hub}):`, err);
        setOrders((prev) => (prev.scope === hub ? Object.assign(prev.slice(), { settled: prev.settled === true, error: true, scope: hub }) : Object.assign([], { settled: false, error: true, scope: hub })));
        // A cancelled listener is never re-opened by the SDK: open it again on
        // the backoff, the rows above stay on screen meanwhile.
        const delay = listenerRetryDelay(hubRetryTries.current);
        hubRetryTries.current += 1;
        retryTimer = setTimeout(() => setHubRetryTick((n) => n + 1), delay);
      });
    return () => { if (retryTimer) clearTimeout(retryTimer); unsub(); };
  }, [authReady, live, field, hub, shape, hubRetryTick]);

  const pending = useMemo(() => Object.assign([], { settled: false, scope: hub }), [hub]);
  return orders.scope === hub ? orders : pending;
}/*@end core9*/
/*@lift core10*/

// Write a brand-new order. Used by AssistantView.
function writeOrder(order) {
  // Firebase set() THROWS synchronously on any undefined value (an argument-
  // validation error, e.g. a photoless perfume left productPhoto undefined —
  // #perfume-order). Upstream then reports it as a generic "connection issue",
  // masking the real cause. Catch it here first and throw a precise, logged
  // error naming the offending field(s), so a future missing-field on any
  // product category is instantly findable instead of looking like bad wifi.
  const undefinedFields = Object.keys(order).filter((k) => order[k] === undefined);
  if (undefinedFields.length) {
    const err = new Error(
      `Order ${order.id} not written — missing field(s): ${undefinedFields.join(", ")}. ` +
      `Likely a product record without these fields.`
    );
    // Log only the id + offending fields — never the whole order (it carries
    // customer PII: name, phone, identity).
    console.error("writeOrder rejected:", err.message, { orderId: order.id ?? null, undefinedFields });
    throw err;
  }
  // Who placed it, on which device (src/device/deviceStamp.js).
  order = stampRecord(order, "placed");
  return set(ref(database, `orders/${order.id}`), order).then((ok) => {
    // THE OFFLINE MIRROR. A person who has just placed an order must see it,
    // not the shelf as it was a moment ago. Echoed AFTER the write resolves,
    // so it only ever echoes what RTDB accepted. No-op with the flag off —
    // src/offline/pendingWrites.js.
    notePendingUpdate({ [`orders/${order.id}`]: order });
    return ok;
  }).catch((err) => {
    // Propagate (don't swallow) so placeOrders / placeRefillRequests surface the
    // real reason AND don't false-clear the cart. Both callers await this inside
    // a try/catch and writeOrder has no other callers. Previously an async
    // rejection here (permission-denied, offline, server error) resolved as
    // success — a failed write reported as placed, i.e. silent order loss.
    console.error("Firebase writeOrder failed:", err);
    throw err;
  });
}

// Patch a single order. Used by WarehouseView and DisplayView.
// Writes only the changed fields directly to /orders/{id} — no array
// replacement, no race with concurrent writes to other orders.
// Every action carries the device stamp — who, on which device, when — under
// orders/{id}/stamps, one key per action (src/device/deviceStamp.js).
function updateOrder(id, patch) {
  // Undefined values dropped first: update() throws on them synchronously,
  // which escaped as a red banner (Junid 26 Nov 2026). A real failure is
  // logged, never thrown at the person who tapped.
  try {
    return update(ref(database, `orders/${id}`), withoutUndefined(stampPatch(patch, orderActionName(patch)))).catch((err) => {
      console.warn(`Firebase updateOrder(${id}) failed:`, err);
    });
  } catch (err) {
    console.warn(`Firebase updateOrder(${id}) refused:`, err?.message || err);
    return Promise.resolve();
  }
}

// ─── INSIGHTS LOG ────────────────────────────────────────────────────────────
// Permanently appended — never deleted. Each entry is pushed to /insights_log
// with a Firebase-generated chronological key.
function logInsight(entry) {
  // A website order has no customerPhone: an undefined field made push() throw
  // synchronously ("push failed: value argument contains undefined in property
  // 'insights_log.customerPhone'") and the throw reached staff as a red banner
  // and stopped the Send mid-way (Junid 26 Nov 2026). Undefined is dropped; any
  // failure is logged quietly.
  try {
    push(ref(database, "insights_log"), withoutUndefined(entry))
      .catch(err => console.warn("logInsight failed:", err));
  } catch (err) {
    console.warn("logInsight refused:", err?.message || err);
  }
}/*@end core10*/
/*@lift core11*/

// ── CR (Clothing Refill / "Shop Refill") fulfilment = a REAL hub→store transfer ──
// A shop's CR request is fulfilled per-size by the warehouse. Each fulfilled size
// moves stock hub→store through the single writer, on its OWN reason so it stays
// separable from the Clothing-SOLD replenishment ledger (which tallyRefills nets
// under CLOTHING_REFILL_REASON). Negative-guarded — applyMovement refuses to drive
// the hub cell below zero (returns insufficient_stock instead).
const CLOTHING_CR_REASON      = "clothing_cr";
const CLOTHING_CR_UNDO_REASON = "clothing_cr_undo";
// ── Uncounted send (the warehouse override) ───────────────────────────────────
// The clothing buffer is scattered/uncounted: an item can be physically at the hub
// yet have a 0 (or missing) /stock cell there, so the normal transfer_out is blocked
// ("no stock"). The override lets a warehouse/admin add the requested units DIRECTLY
// into the destination shop with NO source deduction — a `received` movement, whose
// only cell effect is +to (see applyMovement.cellDeltas). Use ONLY when the goods are
// physically present but uncounted; if the DB actually holds them elsewhere (Trophy/
// Central) this creates a reconcilable overcount, so every such move is stamped
// CLOTHING_CR_UNCOUNTED_REASON in the ledger to be found/reconciled later.
const CLOTHING_CR_UNCOUNTED_REASON      = "clothing_cr_uncounted";
const CLOTHING_CR_UNCOUNTED_UNDO_REASON = "clothing_cr_uncounted_undo";

// IDEMPOTENCY: both directions are keyed on the order line + its CREATION DATE +
// fulfil GENERATION (clothingRefillGen, bumped by each undo). Within one
// (order,date,gen): a re-tapped Send, a flag-write that failed after the
// transfer landed, or two devices racing the batch all collapse into ONE ledger
// movement — while a later undo→re-fulfil cycle (next gen) moves stock again as
// it should. crMovementId itself lives in crQueueGrouping.js (imported above)
// so the grouping test pins the REAL id builder; the createdAt each call must
// thread in is the LINE's own request date — crLineCreatedAt — because a
// product-grouped card holds lines from several requests (see that module).

async function fireCRRefill({ store, productId, size, qty, from, actorRole, orderId, createdAt, gen = 0 }) {
  return applyMovement({
    type: "transfer_out",
    productId, size, qty,
    from, to: store,
    reason: CLOTHING_CR_REASON,
    actorRole: actorRole || null,
    link: { orderId, refillId: `cr_${store}_${productId}` },
    movementId: crMovementId("cr", orderId, createdAt, gen),
  });
}

// Reverse ONE fulfilled CR size: store→hub, netted against the forward move.
async function reverseCRRefill({ store, productId, size, qty, hub, orderId, createdAt, gen = 0, actorRole }) {
  return applyMovement({
    type: "transfer_out",
    productId, size, qty,
    from: store, to: hub,
    reason: CLOTHING_CR_UNDO_REASON,
    actorRole: actorRole || null,
    link: { orderId, refillId: `cr_${store}_${productId}` },
    movementId: crMovementId("crundo", orderId, createdAt, gen),
  });
}

// Uncounted send: add the requested units straight into the destination shop, NO
// source deduction (type "received" → +to only). Idempotent on the same line/date/gen.
async function fireCRUncounted({ store, productId, size, qty, actorRole, orderId, createdAt, gen = 0 }) {
  return applyMovement({
    type: "received",
    productId, size, qty,
    to: store,
    reason: CLOTHING_CR_UNCOUNTED_REASON,
    actorRole: actorRole || null,
    link: { orderId, refillId: `cr_${store}_${productId}` },
    movementId: crMovementId("cruncounted", orderId, createdAt, gen),
  });
}

// Reverse an uncounted send: it was created from nothing, so undo destroys it — a
// NEGATIVE adjustment on the shop cell (−from). Rules gate `adjustment` to admin, so
// undoing an uncounted send needs an admin (warehouse can send, only admin can undo).
async function reverseCRUncounted({ store, productId, size, qty, orderId, createdAt, gen = 0, actorRole }) {
  return applyMovement({
    type: "adjustment",
    productId, size, qty,
    from: store,
    reason: CLOTHING_CR_UNCOUNTED_UNDO_REASON,
    actorRole: actorRole || null,
    link: { orderId, refillId: `cr_${store}_${productId}` },
    movementId: crMovementId("cruncountedundo", orderId, createdAt, gen),
  });
}

// Run ONE CR movement leg, normalising a thrown error or a void return into a
// { ok:false, reason } result so callers can branch uniformly.
// The order writes a Shop Refill send used to fire and forget (the reject, the
// retry plan) are now awaited, so the card's reload hold covers them — but for
// at most 8 s: offline, the write waits in the local queue and must not wedge
// the card (CodeRabbit, #1122). updateOrder never throws.
const ORDER_SETTLE_MS = 8000;
function settleOrderWrite(p) {
  let t;
  return Promise.race([Promise.resolve(p), new Promise((r) => { t = setTimeout(r, ORDER_SETTLE_MS); })]).finally(() => clearTimeout(t));
}

async function runCRLeg(fn) {
  try { return (await fn()) || { ok: false, reason: "transfer failed" }; }
  catch { return { ok: false, reason: "network error" }; }
}/*@end core11*/
/*@lift core12*/

// Canonical "ready/collected on date X" — earliest of readyAt and collectedAt,
// returned as a SA-time YYYY-MM-DD string. Null if neither timestamp exists.
// Used by Source "Today's Request" and Insights Net Sales (day mode) so both
// derive from the same live-order field, not the append-only insights_log
// (which keeps phantom events when orders are flipped, edited, or deleted).
// Timestamp fields may be an ISO string OR an epoch-ms number (different writers
// over time). Coerce to a comparable ms number so a sort NEVER calls .localeCompare
// on a number — which throws "localeCompare is not a function" and white-screens
// the whole view (this is what broke the Returns screen). Newest-first sorts become
// tsMs(b) - tsMs(a). Safe for strings too (ISO sorts chronologically either way).
function tsMs(v) {
  if (v == null || v === "") return 0;
  const n = typeof v === "number" ? v : new Date(v).getTime();
  return Number.isNaN(n) ? 0 : n;
}/*@end core12*/
/*@lift core13*/

function useReturnsLog() {
  const authReady = useAuthReady();
  const [log, setLog] = useState([]);
  const mirrored = useMirroredPath("returns_log", authReady);
  const live = mirrored.verdict === "fallback";
  const shape = useCallback((data) => {
    if (!data) return [];
    return Object.values(data).filter(Boolean)
      .sort((a, b) => tsMs(b.timestamp) - tsMs(a.timestamp));
  }, []);
  useEffect(() => {
    if (live || !mirrored.settled) return;
    setLog(shape(mirrored.value));
  }, [live, mirrored.settled, mirrored.value, shape]);
  useEffect(() => {
    if (!authReady || !live) return undefined;
    // Shared and kept across a screen switch (utils/sharedLiveRead.js).
    // The error callback is as quiet as the bare onValue it replaces.
    const unsub = subscribeLivePath("returns_log", snap => {
      setLog(shape(snap.val()));
    }, () => {});
    return () => unsub();
    // `live` is LOAD-BEARING in this list. Without it the effect only re-runs
    // when authReady moves, so a device whose mirror goes unusable mid-session
    // — a census drift, an expired cursor — would fall back to the live path
    // and never open the subscription, leaving Returns frozen on the last
    // mirrored value until a reload. (Sonnet architect review, PR #618.)
  }, [authReady, live, shape]);
  return log;
}/*@end core13*/
/*@lift core14*/

function useCustomersDb() {
  const authReady = useAuthReady();
  const [customers, setCustomers] = useState({});
  // /customers is 1.8 MB and 9,662 records. Same value either way — `|| {}`
  // is applied to both, so an empty node is `{}` on both paths exactly as it
  // is today.
  const mirrored = useMirroredPath("customers", authReady);
  const live = mirrored.verdict === "fallback";
  useEffect(() => {
    if (live || !mirrored.settled) return;
    setCustomers(mirrored.value || {});
  }, [live, mirrored.settled, mirrored.value]);
  useEffect(() => {
    if (!authReady || !live) return undefined;
    // Shared and kept across a screen switch (utils/sharedLiveRead.js).
    const unsub = subscribeLivePath("customers", snap => {
      setCustomers(snap.val() || {});
    }, () => {});
    return () => unsub();
  }, [authReady, live]);
  return customers;
}

// Customer index for the Assistant order-entry autocomplete — one entry per
// distinct phone, built from /customers (1.12 MB).
//
// It used to be derived from /insights_log, which meant downloading 18.73 MB on
// every Store Assistant mount to extract names and phone numbers. The comment
// that justified it ("/customers only stores opt-in flags") was simply wrong:
// live /customers carries `phone` on 100% of its 6,523 records, `name` on 99.9%
// and `lastOrderAt` on 97.2%, and covers 6,363 of the 6,379 pairs the log-derived
// index produced — 99.7%. The 16 it does not cover are documented in the PR:
// 8 numbers last seen on or before 2026-05-07, 6 where a NAME was typed into the
// phone field, and 2 junk 2-3 digit values.
//
// FIELDS: `phone` and `name` only. `lastOrderAt` is carried for ORDERING ONLY —
// matchCustomers sorts newest-first on it, so dropping it would silently reorder
// the five suggestions staff see. `orderCount` is deliberately NOT derived here:
// nothing in the dropdown reads it.
//
// DUPLICATES: the same number is stored under two keys for 34 customers (local
// "06…" and international "276…" forms). One winner per normalised number:
// non-empty name first, then most recent lastOrderAt, then the international key
// form. The index is keyed by normalised phone, so it cannot contain duplicates.
function useCustomerIndex() {
  const customersDb = useCustomersDb();
  return useMemo(() => buildCustomerIndex(customersDb), [customersDb]);
}/*@end core14*/
/*@lift core15*/

// ─── ORDER NUMBER COUNTER ─────────────────────────────────────────────────────
// Cycles 001 → 999 → 001, resets at SA midnight. Uses a Firebase transaction so
// two devices placing orders at the same time get unique numbers.
//
// The day key MUST NOT come from the device clock. /orderCounter and
// /refillCounter are single shared nodes, and the transactions below reset the
// counter to 1 whenever the stored day != the day key the caller computed. So a
// device that disagrees about the calendar date — wrong timezone OR wrong clock —
// resets the sequence for EVERYONE, re-issuing 001, 002 … Because orders are
// keyed by their number (/orders/001), a re-issued number silently OVERWRITES
// the earlier order. On 2026-07-17 this reset the counter 4 times and destroyed
// 47 orders before the numbers were pinned to server time (PR #236).
// getTodayKey / getNextOrderNumber MOVED to src/utils/orderCounter.js
// (2026-09-08), byte-identical, because the wall-walk "Request Display" raises
// an ordinary display-partner request from the Stock section and needs the same
// number space. Imported at the top of this file; nothing about the rule
// changed, and a second copy of it is exactly what the note above warns about.

// ─── SHOP-REFILL NUMBER COUNTER ───────────────────────────────────────────────
// Clothing "Shop Refill" requests get their OWN daily counter, kept completely
// separate from the sneaker orderCounter above. This is why:
//   • The sneaker sequence (001–999) is what shows on the customer TV and gets
//     written on shoeboxes — one shoe = one number. A busy day of clothing
//     refills must NOT eat into (or fragment) that sequence.
//   • Refill numbers are prefixed "R" (R001, R002 …) so a refill node key
//     (/orders/R001-1) can never collide with a sneaker node key (/orders/001),
//     and the two live in independent number spaces.
// ONE R-number is drawn per refill CART (not per line — see placeRefillRequests),
// so a 30-size refill burns exactly one refill number, never 30. Daily reset +
// 001–999 cycle mirror the sneaker counter (refills are ephemeral too, and
// /orders is daily-scoped by design). The per-line node keys are R{n}-{i}.
// getNextRefillNumber now lives beside getNextOrderNumber in
// utils/orderCounter.js (same transaction, unchanged for Marathon PE / Trophy:
// /refillCounter, "R001"). A shop with its own number prefix draws from its own
// counter and gets "RP001" — see utils/orderNumbering.js.

// ─── HUB 2 DISPATCH HOLD ──────────────────────────────────────────────────────
// Hub 2 fulfils shop orders that physically TRAVEL to the shop, so telling the
// customer the instant the warehouse taps Sent pulls them in before the parcel
// lands. For Hub 2 "Ready" only, the customer-facing reveal (TV board + voice +
// WhatsApp) is held this long after Sent; the warehouse side is unaffected (the
// order is READY immediately, still POS-collectable). OOS / Tomorrow are never
// held. The reveal instant is written once as notifyReadyAt (single source of
// truth the TV gates on and the server sweep sends the WhatsApp at), so this
// constant lives in exactly one place. Change here to retune (no other edits).
const HUB2_DISPATCH_HOLD_MS = 6 * 60 * 1000;
// Hubs whose parcels physically travel to the shop → hold the customer reveal.
// The server sweep is hub-agnostic (it keys off notifyReadyAt), so this set is
// the ONLY place that decides which hubs are held.
// Sections: the per-hub answer lives in utils/sectionRouting.js (dispatchHoldMs)
// — Hub 2 and, since 9 Nov 2026, Hub 3. The constant's value is shared by both.
const HELD_DISPATCH_HUBS = { has: (hub) => dispatchHoldMs(hub) > 0 };/*@end core15*/
/*@lift core16*/

// Matches the sidebar breakpoint: true below `px` wide (tablet and down).
//
// A COMPUTER HOLDS THE DESKTOP LAYOUT MUCH FURTHER DOWN — but not forever.
// Every caller uses this to choose between the desktop workspace and the
// phone/tablet UI, so the breakpoint is per-PLATFORM (see src/device/platform.js):
//
//   phone / tablet → the caller's own breakpoint (1024 / 980), unchanged
//   computer       → DESKTOP_NARROW_FLOOR (760), so it still stacks when a window
//                    really is too small, but a normal till never does
//
// The shops' Proline tills are Windows x64 POS terminals with a touchscreen on a
// 1024x600 panel: innerWidth is exactly 1024, `(max-width: 1024px)` MATCHES at
// 1024, and the desktop workspaces promised "≥1024px" were handing a real
// computer the phone layout. Windows display scaling made it worse (a 1366px
// panel reports 1092px at 125% scale, 910px at 150%). Touch and panel size
// describe how a device is used, not what it is — but a 500px-wide browser
// window on a laptop IS genuinely better stacked, which is what the floor is for.
function useIsNarrow(px = 980) {
  // Hardware fact, fixed for the life of the tab — read once, never re-measured.
  const [platform] = useState(() => detectPlatform());
  const effectivePx = narrowBreakpointFor(platform, px);
  const [narrow, setNarrow] = useState(
    () => typeof window !== "undefined" && window.innerWidth <= effectivePx,
  );
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${effectivePx}px)`);
    const onChange = (e) => setNarrow(e.matches);
    setNarrow(mq.matches);
    // Safari < 14 only has addListener/removeListener.
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else mq.addListener(onChange);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener("change", onChange);
      else mq.removeListener(onChange);
    };
  }, [effectivePx]);
  return narrow;
}/*@end core16*/
/*@lift core17*/
// ONE REJECT BUTTON (Junid, 26 Nov 2026): when Central has none, this button
// used to read "Out of stock" right beside the card's own "Out of stock" — two
// buttons for one action. The card's button is the one (it runs the same
// updateStatus out-of-stock path; the website chain move and single-piece
// write-down follow from that status on the poller). So in that case this slot
// shows nothing (hideWhenOOS); with Central holding the size it is
// "Schedule for Tomorrow".

const SEND_CONFIRM_MS = 15000;/*@end core17*/

export {
  sendWhatsAppTemplate, ROLES, ROLE_TO_PERMISSION, STATUS, FONT, BG, CARD, BLUE, BORDER, RADIUS, GLOW, usePersistedTab, useAuthReady,
  ALL_PRODUCTS_BY_ID, resolveProductById, useProducts, HUB_LABELS, SHOP_LABELS, CR_HUB_BY_UNIVERSE, NO_UNAVAILABLE, NO_LAST_PAIR, crHubsNow,
  getProductHubs, useOrders, useHubOrders, writeOrder, updateOrder, logInsight, CLOTHING_CR_REASON, CLOTHING_CR_UNDO_REASON,
  CLOTHING_CR_UNCOUNTED_REASON, CLOTHING_CR_UNCOUNTED_UNDO_REASON, fireCRRefill, reverseCRRefill, fireCRUncounted, reverseCRUncounted, ORDER_SETTLE_MS,
  settleOrderWrite, runCRLeg, tsMs, useReturnsLog, useCustomersDb, useCustomerIndex, HUB2_DISPATCH_HOLD_MS, HELD_DISPATCH_HUBS, useIsNarrow,
  SEND_CONFIRM_MS,
};
