// What the app itself and at least one screen use. Moved out of App.jsx by scripts/split/split-app.mjs.
import { noteLiveProducts } from "../utils/cardPhoto";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { ref, update, query, orderByChild, equalTo } from "firebase/database";
import { onAuthStateChanged } from "firebase/auth";
import { database, auth } from "../firebase";
import { filterMergedProducts, followMerge } from "../utils/mergedProducts";
import { saDateString } from "../utils/serverTime";
import { markScreenReady } from "../offline/screenReady";
import { useMirroredPath } from "../offline/useMirroredPath";
import { useHeldValue } from "../utils/useHeldValue.js";
import { useOrdersGap } from "../offline/useOrdersGap.js";
import { applyOrdersGap } from "../offline/ordersGap.js";
import { PrimaryPhoto } from "../components/shared/PrimaryPhoto.jsx";
import { subscribeLivePath, subscribeLiveQuery, childQueryKey } from "../utils/sharedLiveRead";
import { listenerRetryDelay } from "../utils/listenerRetry";
import { QUEUE_INCOMING, QUEUE_READY } from "../components/layby/contract";

// Clean product placeholder icon — replaces 👟 emoji
export function ProductIcon({ size = 28, color = "#4A7FFF", opacity = 0.6 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeOpacity={opacity} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0 }}>
      <path d="M2 17h13a4 4 0 003-1.4l3-3.4a2 2 0 00-1.5-3.3l-5.4-.1a2 2 0 01-1.5-.7l-1.7-2A3 3 0 008.4 5H4a2 2 0 00-2 2v10z"/>
      <line x1="2" y1="14" x2="20" y2="14"/>
      <line x1="6" y1="9" x2="6" y2="14"/>
      <line x1="10" y1="9" x2="10" y2="14"/>
    </svg>
  );
}

// Helper to render product photo or icon — replaces inline `{p.photoUrl ? <img> : "👟"}` patterns
//
// `productId` is optional and is the offline mirror's hook: given one, this
// serves the device's own 300px thumbnail instead of fetching the ~109 KB
// original from Storage. Without one it behaves exactly as it always has, so
// a call site that has no id is not a bug — it is simply not mirrored.
//
// `product` (the live one, when the caller has it) wins over `url`, which is
// then only the snapshot saved on an order/line; `full` is for a detail view.
export function ProductPhoto({ productId = null, product = null, url, photo, size = 60, radius = 10, bg = "rgba(255,255,255,.08)", full = false }) {
  const src = url || (photo && (photo.startsWith("data:") || photo.startsWith("http")) ? photo : null);
  return (
    <div style={{ width:size, height:size, borderRadius:radius, background:bg, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, overflow:"hidden" }}>
      <PrimaryPhoto product={product || { id: productId, photoUrl: src }} productId={productId ?? product?.id} snapshot={src}
        size={full ? "full" : "thumb"} fade alt="" style={{ width:"100%", height:"100%", objectFit:"cover" }} onError={e => { e.currentTarget.style.display = "none"; }}
        fallback={<ProductIcon size={Math.round(size * 0.5)} />}/>
    </div>
  );
}
export const STATUS = { INCOMING: QUEUE_INCOMING, READY: QUEUE_READY, OUT_OF_STOCK: "out_of_stock", COLLECTED: "collected", COMING_TOMORROW: "coming_tomorrow" };

// ─── DESIGN TOKENS ────────────────────────────────────────────────────────────
export const FONT   = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
export const BG     = "#000000";
export const CARD   = "rgba(4,5,10,1)";
export const BLUE   = "#4A7FFF";
export const BORDER = "1px solid rgba(60,110,255,.12)";
export const RADIUS = "14px";
export const GLOW   = "0 0 12px rgba(60,110,255,.15)";

// Tracks Firebase anonymous-auth readiness for any data hook that needs it.
// Database rules require auth !== null; if onValue is called before sign-in
// completes, the read is rejected and the listener stays dead (it does not
// auto-retry on permission errors). Every data hook below gates its effect
// on this so the listener registers (or re-registers) once auth is live.
// Initial state reads auth.currentUser synchronously — covers the case where
// IndexedDB still has a cached anonymous credential (the regular Safari path).
export function useAuthReady() {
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
export function resolveProductById(id) {
  if (!id) return null;
  return followMerge(ALL_PRODUCTS_BY_ID, id);
}

// Legacy data: earlier versions stored products as { items: [...] } at /products.
// We migrate that on first read into per-id nodes so existing data isn't lost.
export function useProducts() {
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
      noteLiveProducts(ALL_PRODUCTS_BY_ID);   // a row that only carries a saved photo address asks the product for its present one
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
}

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
export function useOrders(scopeShop = null, enabled = true) {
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

// ─── SOUTH AFRICA TIME HELPERS ────────────────────────────────────────────────
// Server-anchored (see src/utils/serverTime.js). These are load-bearing in BOTH
// directions: getSADateString() stamps the restock log's `date` AND decides what
// counts as "today" in the queues. A device whose date was a day behind wrote
// orders into yesterday and the warehouse queue never showed them.
export const getSADateString = saDateString;

// Raw OOS log for today — real-time stream, no compilation needed.
export function useRestockLogRaw(date) {
  const authReady = useAuthReady();
  // One day of /restock_log. Small on its own, but the whole node is 8.0 MB
  // and already mirrored, so reading one day from the local copy costs
  // nothing at all rather than a subscription per day viewed.
  const path = date ? `restock_log/${date}` : null;
  const mirrored = useMirroredPath(path, authReady && !!date);
  const live = mirrored.verdict === "fallback";
  const held = useHeldValue();
  const [entries, setEntries] = useState(() => held.first({ key: path, on: authReady && !!date, live, mirrored },
    (v) => ({ date, rows: v ? Object.values(v).filter(Boolean) : [] }), null));   // { date, rows }
  // Entries are stamped with the date they were read for: across SA midnight
  // the date moves before the new day's snapshot lands, and the old day's rows
  // must not be served under the new date meanwhile (Sonnet architect, #784).
  const stamp = (rows) => setEntries({ date, rows });

  useEffect(() => {
    if (live || !mirrored.settled || held.drawn(mirrored.value)) return;
    const data = mirrored.value;
    stamp(data ? Object.values(data).filter(Boolean) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, mirrored.settled, mirrored.value]);

  useEffect(() => {
    if (!authReady || !date || !live) return undefined;
    // Shared and kept across a screen switch: Home's badge and Source read the same day.
    held.check(`restock_log/${date}`, () => setEntries(null));
    const unsub = subscribeLivePath(`restock_log/${date}`, snap => {
      if (held.drawn(snap)) return;
      const data = snap.val();
      stamp(data ? Object.values(data).filter(Boolean) : []);
    }, () => {});
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, date, live]);
  return entries && entries.date === date ? entries.rows : EMPTY_RESTOCK_ROWS;
}
const EMPTY_RESTOCK_ROWS = Object.freeze([]);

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
export function tsMs(v) {
  if (v == null || v === "") return 0;
  const n = typeof v === "number" ? v : new Date(v).getTime();
  return Number.isNaN(n) ? 0 : n;
}

export function useReturnsLog() {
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
}

// ─── ROLE SELECTOR ────────────────────────────────────────────────────────────
// ── Role icon SVGs (match HTML design exactly) ─────────────────────────────
export const RoleIcons = {
  photo_replacement: (
    // A camera — the card re-photographs new products.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/>
      <circle cx="12" cy="13" r="3.5"/>
    </svg>
  ),
  stock_audit: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/><path d="M9 11l3 3 7-7"/>
    </svg>
  ),
  stock: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9h18M3 15h18"/><rect x="2" y="4" width="20" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/><line x1="15" y1="4" x2="15" y2="20"/>
    </svg>
  ),
  assistant: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 01-8 0"/>
    </svg>
  ),
  warehouse: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>
    </svg>
  ),
  source: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v16"/>
    </svg>
  ),
  returns: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 102.13-9.36L1 10"/>
    </svg>
  ),
  // Display Registration tile (Junid 5 Nov): a screen with a registered tick.
  // Hub Count & Displays: a clipboard with a tally (hub sneaker count).
  hub_count: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="4" width="14" height="18" rx="2"/><path d="M9 2h6v4H9z"/><path d="M9 11v6M12 11v6M15 11v6M8 16l8-4"/>
    </svg>
  ),
  // Shipment Release: a box with an up arrow (held Central→hub boxes released).
  stock_hold: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-5 9 5v9l-9 5-9-5z"/><path d="M12 18v-7M9 13.5l3-3 3 3"/>
    </svg>
  ),
  display_registration: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><polyline points="8.5 10.5 11 13 15.5 8.5"/>
    </svg>
  ),
  display_checks: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 3h6a1 1 0 011 1v1a1 1 0 01-1 1H9a1 1 0 01-1-1V4a1 1 0 011-1z"/><path d="M8 4H6a2 2 0 00-2 2v14a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-2"/><polyline points="9 14 11 16 15 12"/>
    </svg>
  ),
  insights: (
    <svg viewBox="0 0 24 24" width="30" height="30" fill="#4A7FFF" stroke="none">
      <rect x="3" y="12" width="4" height="9" rx="1"/><rect x="10" y="6" width="4" height="15" rx="1"/><rect x="17" y="9" width="4" height="12" rx="1"/>
    </svg>
  ),
  display: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="20" height="13" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="16" x2="12" y2="21"/>
    </svg>
  ),
  customer: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="7" r="4"/><path d="M5 21c0-3.866 3.134-7 7-7s7 3.134 7 7"/>
    </svg>
  ),
  customers_db: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/>
    </svg>
  ),
  admin: (
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/>
    </svg>
  ),
  broadcast_groups: (
    // A paper plane — a message going out to the groups. It used to be a horn,
    // which was fine until the Social tile arrived carrying a speaker-and-waves:
    // two right-pointing horns on one screen. Send is the more precise idea for
    // this tile anyway, and it leaves the horn unambiguously Social's.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="m22 2-7 20-4-9-9-4Z"/>
      <path d="M22 2 11 13"/>
    </svg>
  ),
  concrete_products: (
    // A plain block — Concrete. TEMPORARY card (src/config/temporaryCards.js).
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#E5E5E5" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8 12 3l9 5v8l-9 5-9-5z"/>
      <path d="M3 8l9 5 9-5"/>
      <path d="M12 13v8"/>
    </svg>
  ),
  bf_candidates: (
    // A falling price — BF Candidates drops slow stock to one sale price.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#FBBF24" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6l6 6 4-4 8 8"/>
      <path d="M15 16h6v-6"/>
    </svg>
  ),
  black_friday: (
    // A price tag — the Black Friday card groups everything by its stock price.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/>
      <circle cx="7.5" cy="7.5" r="1.2"/>
    </svg>
  ),
  cost_watch: (
    // lucide-style "trending line in a frame": a cost chart, not a currency
    // symbol — the card is about where the money goes, not about money.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3v16a2 2 0 0 0 2 2h16"/>
      <path d="m7 15 3.5-4 3 2.5L20 7"/>
      <path d="M20 11V7h-4"/>
    </svg>
  ),
  shipping: (
    // A parcel box, lid flaps and centre seam: the Courier Guy parcel card.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 8 12 3 3 8v8l9 5 9-5Z"/>
      <path d="m3 8 9 5 9-5"/>
      <path d="M12 13v8"/>
      <path d="m7.5 5.5 9 5"/>
    </svg>
  ),
  network: (
    // One node feeding two branches: Central above, a section on each side.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="2.5" width="6" height="5" rx="1"/>
      <rect x="2.5" y="16.5" width="6" height="5" rx="1"/>
      <rect x="15.5" y="16.5" width="6" height="5" rx="1"/>
      <path d="M12 7.5V12"/>
      <path d="M5.5 16.5V12h13v4.5"/>
    </svg>
  ),
  online_orders: (
    // A shopping bag with a cursor arrow on it: an order placed on the website.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 7h14l-1.2 13a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9z"/>
      <path d="M9 7V5.5a3 3 0 0 1 6 0V7"/>
      <path d="m10.5 11.5 4.5 2-2 .7-.7 2z"/>
    </svg>
  ),
  mirror_fleet: (
    // lucide-style "tablet + arrow down": a device with a copy coming into it.
    // Deliberately NOT a cloud — the point of this screen is the devices, not
    // the database.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="2" width="16" height="20" rx="2"/>
      <path d="M12 7v7"/>
      <path d="m9 11 3 3 3-3"/>
      <path d="M10 18.5h4"/>
    </svg>
  ),
  device_codes: (
    // lucide-style "key + phone": a phone with a key beside it — a code that
    // lets one device in. Not a padlock (that reads as "locked out").
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="11" height="18" rx="2"/>
      <path d="M6.5 17.5h2"/>
      <circle cx="17.5" cy="9" r="2.5"/>
      <path d="M17.5 11.5V19"/>
      <path d="M17.5 15.5h2"/>
      <path d="M17.5 18h1.5"/>
    </svg>
  ),
  push_alerts: (
    // lucide-style "bell + check": the alert bell with a small tick, so it
    // reads as "who is signed up for alerts" rather than as an alert itself.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h14"/>
      <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
      <path d="m16 17 2 2 4-4"/>
    </svg>
  ),
  user_management: (
    // lucide-style "user + cog": person silhouette with a small adjust-mark to
    // distinguish from the customers_db two-people icon. Same stroke/weight.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="7" r="4"/>
      <path d="M3 21v-2a4 4 0 0 1 4-4h4"/>
      <circle cx="18" cy="17" r="3"/>
      <path d="m15.5 14.5-1-1"/>
      <path d="m21.5 19.5-1-1"/>
    </svg>
  ),
  ai_studio: (
    // lucide-style "sparkles": one large four-point star + two small accents.
    // Reads as AI / magic / something-generated — the AI Studio tile.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z"/>
      <path d="M19 14l.75 2.25L22 17l-2.25.75L19 20l-.75-2.25L16 17l2.25-.75L19 14z"/>
      <path d="M5 14l.6 1.9L7.5 16.5l-1.9.6L5 19l-.6-1.9L2.5 16.5l1.9-.6L5 14z"/>
    </svg>
  ),
  new_arrivals: (
    // A box with a sparkle: something that has just come in.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9.5 12 5l9 4.5v9L12 23l-9-4.5z"/>
      <path d="M3 9.5 12 14l9-4.5M12 14v9"/>
      <path d="M18.5 1.5v3M17 3h3"/>
    </svg>
  ),
  shopify_publish: (
    // Cloud with an up-arrow — pushing the catalogue OUT to the online store.
    // It was drawing the shopping bag, which is not merely similar to the Store
    // Assistant tile's icon but byte-for-byte the same path data: two tiles, one
    // picture. "Publish" is also the truer verb here — the bag says shop, and
    // the physical shop is what the other tile is for.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21v-8"/>
      <path d="m8.5 16.5 3.5-3.5 3.5 3.5"/>
      <path d="M20.9 18.1A5 5 0 0 0 18 9h-1.3A8 8 0 1 0 3 16.3"/>
    </svg>
  ),
  attention: (
    // A pennant on a staff — "this one is flagged". Deliberately unlike every
    // other tile: nothing else in this set is a diagonal silhouette on a
    // vertical, so Attention is recognisable by outline alone at 30px, before
    // any of the detail resolves. It used to share the Stock grid, which made
    // the two indistinguishable at a glance on the same screen.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <line x1="5" y1="3" x2="5" y2="21"/>
      <path d="M5 4h12l-2.5 4L17 12H5z"/>
    </svg>
  ),
  stock_locator: (
    // A map pin over a box: find a product, and where it sits.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a4 4 0 0 1 4 4c0 2.6-4 6-4 6s-4-3.4-4-6a4 4 0 0 1 4-4z"/><circle cx="12" cy="6" r="1.2"/><path d="M4 15l8-3 8 3v6l-8 2-8-2z"/><path d="M4 15l8 3 8-3M12 18v5"/>
    </svg>
  ),
  total_stock: (
    // Three boxes stacked — units of goods piled up, which is the one thing this
    // screen reports. Checked against the tiles it sits nearest before choosing:
    // the Warehouse cube is a single hexagonal solid and the Stock grid is one
    // framed rectangle, so a cluster of three separate squares shares an outline
    // with neither. A cylinder stack was drawn and rejected — it renders as the
    // universal database symbol, which is the wrong language for a shop screen.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="8" y="3" width="8" height="8" rx="1"/>
      <rect x="3" y="13" width="8" height="8" rx="1"/>
      <rect x="13" y="13" width="8" height="8" rx="1"/>
    </svg>
  ),
  social: (
    // lucide-style "megaphone" — content going out. Same stroke/weight as
    // every other tile icon.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11v2a1 1 0 0 0 1 1h3l6 4V6L7 10H4a1 1 0 0 0-1 1z"/>
      <path d="M17 8a5 5 0 0 1 0 8"/>
      <path d="M20 5a9 9 0 0 1 0 14"/>
    </svg>
  ),
  health: (
    // A pulse trace — the reading that tells you whether something is well.
    // Inventory Health shared the Insights bar chart with three other tiles;
    // this is the only zigzag in the set, so it separates at a glance.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 12h-4l-3 9L9 3l-3 9H2"/>
    </svg>
  ),
  missing_products: (
    // An empty shelf slot — a dashed outline where a product should be, with
    // the plus that fills it. The only dashed shape in the set.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="5.5" width="17" height="13" rx="3" strokeDasharray="3.2 3"/>
      <path d="M12 9.2v5.6M9.2 12h5.6"/>
    </svg>
  ),
  marketing: (
    // Concentric rings — the shortlist of products picked to push. Checked
    // against the Admin gear, the other round icon: a gear reads as a toothed
    // outline and this reads as clean nested circles, which hold apart at 30px.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9"/>
      <circle cx="12" cy="12" r="5"/>
      <circle cx="12" cy="12" r="1.4"/>
    </svg>
  ),
  engine_policy: (
    // Sliders — what each shop keeps and when to reorder, which is a screen of
    // thresholds and nothing else. Three tracks rather than the Stock section's
    // two-track Adjust glyph, and that one lives in a different icon set anyway.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <line x1="3" y1="6" x2="21" y2="6"/>
      <line x1="3" y1="12" x2="21" y2="12"/>
      <line x1="3" y1="18" x2="21" y2="18"/>
      <circle cx="8" cy="6" r="2"/>
      <circle cx="16" cy="12" r="2"/>
      <circle cx="10" cy="18" r="2"/>
    </svg>
  ),
  card_slip: (
    // A torn-off till slip: a paper strip with a zigzag tear at the foot and
    // three printed lines — the one thing this tile asks for.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 2.5h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5z"/>
      <line x1="9" y1="7.5" x2="15" y2="7.5"/>
      <line x1="9" y1="11" x2="15" y2="11"/>
      <line x1="9" y1="14.5" x2="12.5" y2="14.5"/>
    </svg>
  ),
  card_recon: (
    // A payment card: rounded rectangle with its magstripe band. The only
    // rounded-rect-with-a-bar in the set — checked against Display (screen on a
    // stand) and Barcodes (six free-standing rules, no frame).
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/>
      <line x1="2.5" y1="10" x2="21.5" y2="10"/>
      <line x1="6" y1="15" x2="11" y2="15"/>
    </svg>
  ),
  tv_ad: (
    // A TV screen with a play triangle: the queue board's monitor shape (see
    // Display's screen-on-a-stand) with a play glyph inside, standing in for
    // the ad creative it pops up over the board.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="4" width="20" height="14" rx="2"/>
      <path d="M8 22h8M12 18v4"/>
      <path d="M10.5 8.5l5 3-5 3z" fill="#4A7FFF" stroke="none"/>
    </svg>
  ),
  barcodes: (
    // A barcode. Six thin full-height rules at uneven spacing — deliberately not
    // the Insights chart's three fat bottom-aligned bars, which is the only
    // other striped icon in the set.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <line x1="4" y1="5" x2="4" y2="19"/>
      <line x1="8" y1="5" x2="8" y2="19"/>
      <line x1="11" y1="5" x2="11" y2="19"/>
      <line x1="15" y1="5" x2="15" y2="19"/>
      <line x1="17.5" y1="5" x2="17.5" y2="19"/>
      <line x1="20.5" y1="5" x2="20.5" y2="19"/>
    </svg>
  ),
  label_print: (
    // A printer with a sheet coming out. Both this and Barcodes were drawing the
    // Stock grid, so the two printing tiles and the Stock tile were one picture
    // three times over.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 9V3h10v6"/>
      <path d="M7 18H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/>
      <rect x="7" y="15" width="10" height="6" rx="1"/>
    </svg>
  ),
  price_labels: (
    // A swing tag with its string hole.
    <svg viewBox="0 0 24 24" width="30" height="30" stroke="#4A7FFF" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 13.5 13.5 20a2 2 0 0 1-2.8 0L3 12.3V3h9.3L20 10.7a2 2 0 0 1 0 2.8z"/>
      <circle cx="7.8" cy="7.8" r="1.4"/>
    </svg>
  ),
};
