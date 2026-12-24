// ─── ENGINE: shared helpers and data hooks ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { ref, onValue, set, update, remove, push, runTransaction, get, query, orderByChild, equalTo } from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL, getBlob, deleteObject } from "firebase/storage";
import { onAuthStateChanged } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { database, storage, auth, functions } from "../firebase";
import { SEARCH_IDENTITY_PATH, buildRecordIdentity, shouldReplaceIdentity } from "../utils/searchIdentity";
import { filterMergedProducts, followMerge } from "../utils/mergedProducts";
import { loadImageFile, encodeCompressed } from "../utils/productPhotoEncode";
import { writeApprovedThumbFromUrl } from "../utils/productThumb";
import { serverNowMs, saDateString } from "../utils/serverTime";
import { markScreenReady } from "../offline/screenReady";
import { useMirroredPath } from "../offline/useMirroredPath";
import { useOrdersGap } from "../offline/useOrdersGap.js";
import { applyOrdersGap } from "../offline/ordersGap.js";
import { useNewestOrdersWindow } from "../offline/newestOrdersWindow.js";
import { PrimaryPhoto } from "../components/shared/PrimaryPhoto.jsx";
import { notePendingUpdate } from "../offline/pendingWrites";
import { subscribeLivePath, subscribeLiveQuery, childQueryKey } from "../utils/sharedLiveRead";
import { buildCustomerIndex, byMostRecentOrder } from "../insights/customerIndex";
import { detectPlatform, narrowBreakpointFor } from "../device/platform";
import { setUpdateBusy } from "../update/updateChecker";
import { brandOnRename } from "../utils/brands.js";
import { TOP_CATEGORIES, UNCATEGORIZED_TOP } from "../utils/productCategory";
import { saSignificantDigits } from "../utils/phone";
import { resolveCustomerKey } from "../utils/orderCustomer";
import { orderActionName, stampPatch, stampRecord } from "../device/deviceStamp";
import { applyMovement } from "../components/stock/applyMovement";
import { listenerRetryDelay } from "../utils/listenerRetry";
import { currentNetwork } from "../utils/networkStore";
import { crHubIds, hubLabel as registryHubLabel, orderIsAtHub, hubOrderField, dispatchHoldMs } from "../utils/sectionRouting";
import { shopLabelOf } from "../utils/stores";
import { ensureBarcodes } from "../components/stock/barcodeStore";
import { readBarcodeOwners } from "../components/stock/printedBarcodeStore";
import { withoutUndefined } from "../utils/withoutUndefined";
import { QUEUE_INCOMING, QUEUE_READY } from "../components/layby/contract";
import { crMovementId } from "../components/stock/crQueueGrouping";
import { headwearRenamePatch } from "../utils/headwearCategory.js";
import { MAX_REFS_SENT as SK_MAX_REFS_SENT } from "../../functions/lib/style-kit-catalogue.mjs";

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
}

// Compress an image File in-browser to maxDim / maxBytes and return a JPEG
// blob — the same scale-then-step-quality-down pipeline the product photo
// uploads use, promisified for the Style Kit / box-photo upload paths (which
// need bigger targets than the 800px/200KB product thumbnails: references
// drive scene fidelity, so they keep more detail). The loop itself now lives
// ONCE in utils/productPhotoEncode.js (dataURLToBlob too) — it was copied here
// and in handleImageUpload, and the guided-photo work needed it a third time.
async function compressImageFile(file, maxDim, maxBytes) {
  const img = await loadImageFile(file);
  return encodeCompressed(img, img.width, img.height, maxDim, maxBytes).blob;
}

// ── OFFLINE-MIRROR THUMBNAIL: the Storage leg ────────────────────────────────
// The POS tills cache products/{id}/thumb_300.webp so till search shows
// pictures with no network. Nothing generated one for a NEW photo until now —
// see src/utils/productThumb.js for why this is a browser encode and not a
// Storage trigger (the functions project is shared with marathon-pos-app).
// writeProductThumb owns the path, the encode and the never-throw contract;
// this is only "put these bytes there", bound to this app's Storage handle.
const uploadThumbObject = (path, blob, metadata) =>
  uploadBytes(storageRef(storage, path), blob, metadata);
// The repair leg. A thumbnail that could NOT be replaced is deleted rather than
// left standing: the photo it depicts has just been replaced, so it is wrong,
// and a wrong thumbnail under a marker the till believes is current is never
// revisited — where a missing one is retried every 6h and regenerated by the
// POS repo's generate.mjs. See writeProductThumb.
const removeThumbObject = (path) => deleteObject(storageRef(storage, path));

// ── THE APPROVED AI PHOTO NEEDS ITS OWN THUMBNAIL ────────────────────────────
// Approving an AI re-shoot points products/{id}/photoUrl at the proposal object
// and deliberately leaves photo.jpg alone. The offline thumbnail lives at ONE
// deterministic path per product and was generated from photo.jpg — so before
// this, an approval left the shop showing the clean white-background photo
// while every till showed the ORIGINAL, for ever. The logic lives in
// productThumb.js (testable, no Firebase imports); this binds it to this app's
// Storage handle.
//
// getBlob, not fetch(). The proposal URL carries a Firebase download token,
// which is a bearer credential that works without reference to the rules;
// getBlob goes through the SDK and is gated by them. (The bucket's CORS allows
// both — verified live, 2026-09-04.)
const downloadByUrl = (url) => getBlob(storageRef(storage, url));
const writeApprovedProposalThumb = (productId, proposedUrl) =>
  writeApprovedThumbFromUrl(productId, proposedUrl, {
    download: downloadByUrl, upload: uploadThumbObject, remove: removeThumbObject,
  });

// FIND BOX / UPLOAD BOX (S38-BOXFIX): the boxFind callable (functions/boxFinder) for the product page.
const productBoxApi = { boxFind: async (data) => (await httpsCallable(functions, "boxFind", { timeout: 30_000 })(data)).data };

// Upload a sneaker's box photo → products/{id}/source_box.jpg + photoBoxUrl.
// House-style sneaker generations attach it automatically so the AI reproduces
// the REAL box instead of guessing. Used by the Regenerate popup + product page.
async function uploadBoxPhoto(productId, file) {
  const blob = await compressImageFile(file, 1200, 400 * 1024);
  const sRef = storageRef(storage, `products/${productId}/source_box.jpg`);
  // Bounded cache (NOT immutable): this path is reused when the box photo is
  // replaced, so cap staleness at 7 days rather than risk a year-stale copy.
  await uploadBytes(sRef, blob, { contentType: "image/jpeg", cacheControl: "public, max-age=604800" });
  const url = await getDownloadURL(sRef);
  // (boxSkipped: a marker from the short-lived "No box" option — cleared here.)
  await update(ref(database, `products/${productId}`), { photoBoxUrl: url, boxPhotoUpdatedAt: serverNowMs(), boxSkipped: null });
  return url;
}

// Clean product placeholder icon — replaces 👟 emoji
function ProductIcon({ size = 28, color = "#4A7FFF", opacity = 0.6 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeOpacity={opacity} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0 }}>
      <path d="M2 17h13a4 4 0 003-1.4l3-3.4a2 2 0 00-1.5-3.3l-5.4-.1a2 2 0 01-1.5-.7l-1.7-2A3 3 0 008.4 5H4a2 2 0 00-2 2v10z"/>
      <line x1="2" y1="14" x2="20" y2="14"/>
      <line x1="6" y1="9" x2="6" y2="14"/>
      <line x1="10" y1="9" x2="10" y2="14"/>
    </svg>
  );
}

// Renders a product photo thumbnail (img for URLs, clean SVG fallback otherwise).
// Returns "" for non-string inputs so downstream callers (e.g. InsightReorderTab)
// that occasionally pass a falsy productName don't crash on render.
const _normPhotoKey = s => typeof s === "string"
  ? s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\s*-\s*/g, '-')
  : "";

// photoMap shape: { [productName]: { id, photoUrl, photo }, [PHOTO_MAP_BY_ID]: { [id]: entry } }
// By id first when the caller has one (a product or productId); then exact name;
// then normalized key (trim, collapse spaces, lowercase, remove spaces around
// hyphens) to handle old order names that drifted from catalog.
const PHOTO_MAP_BY_ID = Symbol("photoMapById");/*@end core1*/
/*@lift core2*/

// Helper to render product photo or icon — replaces inline `{p.photoUrl ? <img> : "👟"}` patterns
//
// `productId` is optional and is the offline mirror's hook: given one, this
// serves the device's own 300px thumbnail instead of fetching the ~109 KB
// original from Storage. Without one it behaves exactly as it always has, so
// a call site that has no id is not a bug — it is simply not mirrored.
//
// `product` (the live one, when the caller has it) wins over `url`, which is
// then only the snapshot saved on an order/line; `full` is for a detail view.
function ProductPhoto({ productId = null, product = null, url, photo, size = 60, radius = 10, bg = "rgba(255,255,255,.08)", full = false }) {
  const src = url || (photo && (photo.startsWith("data:") || photo.startsWith("http")) ? photo : null);
  return (
    <div style={{ width:size, height:size, borderRadius:radius, background:bg, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0, overflow:"hidden" }}>
      <PrimaryPhoto product={product || { id: productId, photoUrl: src }} productId={productId ?? product?.id} snapshot={src}
        size={full ? "full" : "thumb"} alt="" style={{ width:"100%", height:"100%", objectFit:"cover" }} onError={e => { e.currentTarget.style.display = "none"; }}
        fallback={<ProductIcon size={Math.round(size * 0.5)} />}/>
    </div>
  );
}/*@end core2*/
/*@lift core3*/

// All of a product's photos for the viewer: primary photoUrl first, then any kept
// extra angles (products/{id}.gallery), deduped. Used everywhere a gallery shows.
function productPhotos(p) {
  const out = [];
  if (p?.photoUrl) out.push(p.photoUrl);
  if (Array.isArray(p?.gallery)) for (const u of p.gallery) if (u && !out.includes(u)) out.push(u);
  return out;
}

// Generated sneaker-wall tiles (marathon-photo-studio) are transparent PNGs at products/<id>/studio-wall.png.
const isStudioTile = (u) => typeof u === "string" && /products%2F[A-Za-z0-9_-]+%2Fstudio-wall\.png/.test(u);
const STUDIO_GROUND = { background: "radial-gradient(120% 100% at 50% 40%,#fff 0%,#eef0f3 70%,#e3e6eb 100%)" };/*@end core3*/
/*@lift core4*/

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
const STATUS = { INCOMING: QUEUE_INCOMING, READY: QUEUE_READY, OUT_OF_STOCK: "out_of_stock", COLLECTED: "collected", COMING_TOMORROW: "coming_tomorrow" };

// ─── SIZE RANGE + SUBSTITUTE HELPERS ──────────────────────────────────────────
// Canonical numeric range used to decide whether a ±1 substitute is in bounds.
// Matches the spread of SNEAKER_SIZES / SIZES_FOOTWEAR ([3..13] since
// 2026-08-08); kept here so the Warehouse picker doesn't have to import it.
const SIZE_MIN = 3;
const SIZE_MAX = 13;   // run extended to 12/13 (2026-08-08) — substitutes may now offer them

// Given a requested size string, returns { below, above } as size strings
// representing one FULL size down / up (delta ±1.0). Either side is null when
// out of [SIZE_MIN, SIZE_MAX] range. Half-size in → half-size out:
//   "5"   → { below: "4",   above: "6" }
//   "5.5" → { below: "4.5", above: "6.5" }
//   "3"   → { below: null,  above: "4" }
//   "11"  → { below: "10",  above: null }
function subSizeOptions(requestedSize) {
  const n = Number(requestedSize);
  if (!isFinite(n)) return { below: null, above: null };
  const fmt = v => (v % 1 === 0 ? String(v) : v.toFixed(1));
  const lo = n - 1;
  const hi = n + 1;
  return {
    below: lo >= SIZE_MIN ? fmt(lo) : null,
    above: hi <= SIZE_MAX ? fmt(hi) : null,
  };
}

// Source view displays sentSize when present, falling back to the requested
// size. Everywhere else still reads order.size directly so the audit/UX trail
// upstream remains unchanged.
function sourceDisplaySize(order) {
  return order.sentSize || order.size || null;
}

// ─── DESIGN TOKENS ────────────────────────────────────────────────────────────
const FONT   = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
const BG     = "#000000";
const CARD   = "rgba(4,5,10,1)";
const BLUE   = "#4A7FFF";
const BLUE_L = "#6A9FFF";
const BORDER = "1px solid rgba(60,110,255,.12)";/*@end core4*/
/*@lift core5*/
const RADIUS = "14px";
const GLOW   = "0 0 12px rgba(60,110,255,.15)";

const STATUS_CONFIG = {
  incoming:         { label: "Incoming",             color: "#4A7FFF", bg: "rgba(60,110,255,.15)",   border: "rgba(60,110,255,.35)",  icon: "" },
  ready:            { label: "Ready for Collection", color: "#4ADE80", bg: "rgba(74,222,128,.15)",   border: "rgba(74,222,128,.35)",  icon: "" },
  out_of_stock:     { label: "Out of Stock",          color: "#F87171", bg: "rgba(248,113,113,.15)",  border: "rgba(248,113,113,.35)", icon: "" },
  collected:        { label: "Collected",             color: "#9CA3AF", bg: "rgba(156,163,175,.15)",  border: "rgba(156,163,175,.35)", icon: "" },
  coming_tomorrow:  { label: "Coming Tomorrow",       color: BLUE_L,    bg: "rgba(74,130,255,.15)",   border: "rgba(74,130,255,.35)",  icon: "" },
};/*@end core5*/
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
}

// ─── SKU + BARCODE AUTO-GENERATION (POS Phase 2) ─────────────────────────────
// Reserves the next sequential SKU + barcode for a new product. Both counters
// live at /products_meta and are advanced together inside a single
// runTransaction so two concurrent add-product calls can't collide on the
// same number. Today they march in lockstep (product 0001 → barcode 00000001).
// A future size-level barcode feature will advance the barcode counter per
// (product, size) while SKU continues advancing per product, so the two
// counters are tracked independently even though they currently increment
// together. See SCHEMA.md for the /products_meta layout.
//
// Atomicity caveat: the transaction reserves the number atomically, but the
// subsequent /products/{id} write is a separate operation. If that write
// fails (network drop after the transaction commits) the counter has already
// advanced and the SKU/barcode pair is "burned" — i.e. there'll be a gap in
// the sequence. Gaps are acceptable; the alternative (decrementing the
// counter on failure) is racy and worse. Burns are logged for visibility.
const SKU_MAX     =     9999; // 4-digit zero-padded ceiling
const BARCODE_MAX = 99999999; // 8-digit zero-padded ceiling

async function reserveNextSkuAndBarcode() {
  const metaRef = ref(database, "products_meta");
  let reserved = null;
  const tx = await runTransaction(metaRef, (current) => {
    const lastSku     = (current && typeof current.lastSku     === "number") ? current.lastSku     : 0;
    const lastBarcode = (current && typeof current.lastBarcode === "number") ? current.lastBarcode : 0;
    const nextSku     = lastSku     + 1;
    const nextBarcode = lastBarcode + 1;
    if (nextSku     > SKU_MAX)     { reserved = { error: "SKU counter exhausted (max 9999). Contact admin to expand width." };       return; /* abort */ }
    if (nextBarcode > BARCODE_MAX) { reserved = { error: "Barcode counter exhausted (max 99999999). Contact admin to expand width." }; return; /* abort */ }
    reserved = {
      sku:     String(nextSku).padStart(4, "0"),
      barcode: String(nextBarcode).padStart(8, "0"),
    };
    // Preserve any other fields someone has added to /products_meta in the
    // future — only overwrite the two counter keys we own.
    return { ...(current || {}), lastSku: nextSku, lastBarcode: nextBarcode };
  });
  if (!tx.committed) {
    // Transaction was aborted by `return;` (exhaustion) — an operator-facing
    // failure ("contact admin to expand width"), so flag it as one instead of
    // relying on the catch block to recognise the prose.
    throw operatorError(reserved?.error || "SKU/barcode reservation aborted.");
  }
  return reserved; // { sku, barcode }
}

// Mint a shop barcode as the fallback AND PROVE IT RESOLVES.
//
// ensureBarcodes deliberately swallows its own reverse-index errors (a failed
// index write costs only POS resolvability and self-heals on the next mint), so
// its resolving is NOT implied by its returning. Telling an operator "a shop
// barcode has been generated" on that basis is how a product ends up scannable
// nowhere while everyone believes it is fine. This returns the code only when
// /barcodes actually names this product. (Codex review, PR #340.)
async function mintAndVerifyFallbackBarcode(productId, sizes) {
  try {
    const minted = await ensureBarcodes(productId, sizes.length ? sizes : [null]);
    const code = Object.values(minted || {})[0]?.code;
    if (!code) return null;
    const owners = await readBarcodeOwners([code]);
    return owners[0] && owners[0].productId === productId ? code : null;
  } catch (err) {
    console.warn("fallback shop barcode could not be minted or verified:", err);
    return null;
  }
}

// ─── AN ERROR THE OPERATOR IS MEANT TO READ ──────────────────────────────────
// addProduct's catch block shows a generic "please try again" for anything it
// does not recognise, because raw failures are noise on a shop floor. Some
// failures, though, ARE the instruction — "this code is already on another
// product, add stock to that one instead". Those must survive the filter.
//
// It used to decide that by pattern-matching the message text, which silently
// swallowed every style-code claim message and left the operator retrying an
// action that could never succeed. Intent is now flagged, not inferred: if the
// message is written FOR a person, say so here. (CodeRabbit, PR #312.)
function operatorError(message) {
  const err = new Error(message);
  err.showToOperator = true;
  return err;
}

function addProductToFirebase(product) {
  if (!product || !product.id || !product.name) {
    console.warn("addProductToFirebase: refusing to write invalid product", product);
    return Promise.reject(new Error("Invalid product payload"));
  }
  // Errors must propagate to the caller — addProduct relies on this rejecting
  // when the /products/{id} write fails so the catch block runs (otherwise
  // a failed write would silently burn the reserved sku/barcode pair AND
  // clear the form as if save succeeded).
  return set(ref(database, `products/${product.id}`), product)
    // Identity from birth. The rename guard protects a product that ALREADY
    // has an identity, but a product created after the migration ran would
    // have none until someone renamed it — the index would fall back to
    // `name`, which is exactly the field a later rename rewrites. Seeding here
    // closes that window. After the write, and best-effort: a failed seed must
    // not fail the save (the caller relies on this promise to know the product
    // was created), and the index falls back to `name` in the meantime anyway.
    .then((r) => seedSearchIdentityFrom(product).then(() => r, () => r))
    .catch(err => { console.warn("Add product failed:", err); throw err; });
}

function deleteProductFromFirebase(id) {
  return remove(ref(database, `products/${id}`))
    .catch(err => console.warn("Delete product failed:", err));
}

// ─── THE ONE PLACE A PRODUCT IS RENAMED ──────────────────────────────────────
// Both renaming paths come through here — the Review-Names approve button and
// the admin product page's name field — so this is where the searchable
// identity is protected, once, for every caller present and future.
//
// The problem it solves: `name` is brand-first ("Lacoste Gripshot Lace Boot"),
// and that brand is the ONLY thing the storefront search can match on, because
// none of those words are allowed to exist on Shopify. Renaming a product to a
// compliant public name therefore destroys its searchability — silently, with
// no copy left anywhere.
//
// So before the new name lands, the OUTGOING one is seeded into
// /product_identity/{pid} as source "record". Seeding is a no-op when an
// identity already exists (shouldReplaceIdentity refuses a same-rank write with
// no new information is not the case here — a "record" write DOES outrank a
// "vision" guess, which is correct: the name the product was received under
// beats anything read off a photo).
//
// Best effort by design: a rename must not fail because the identity write did.
// Losing one seed costs a rebuild; refusing the rename costs Junid his edit.
async function seedSearchIdentityFrom(product) {
  if (!product?.id) return;
  const incoming = buildRecordIdentity(product, { at: Date.now(), by: "rename-guard" });
  if (!incoming) return;
  try {
    // A TRANSACTION, not read-then-write. Two renames of the same product fired
    // close together (a double-submit before the re-render) would otherwise both
    // read the same "existing" and both decide to write — last one wins, and
    // which one that is depends on network timing. The precedence rule is the
    // whole value of this field; it has to be evaluated against what is actually
    // stored at the moment of the write.
    const idRef = ref(database, `${SEARCH_IDENTITY_PATH}/${product.id}`);
    await runTransaction(idRef, (existing) => {
      if (!shouldReplaceIdentity(existing, incoming)) return undefined; // abort, keep what is there
      return { ...incoming, ...(existing?.text ? { supersededText: existing.text } : {}) };
    });
  } catch (err) {
    console.warn("search identity seed failed (the rename still applies):", err);
  }
}

function updateProductName(id, newName, product = null) {
  if (!id || !newName.trim()) return Promise.resolve();
  // Seed FIRST, then rename. The other order would race: a rebuild landing
  // between the two would read the new public name as the identity.
  return seedSearchIdentityFrom(product && product.id === id ? product : { id, name: null })
    .then(() => {
      // A product with no brand (or a flagged one) gets its brand re-derived
      // from the new name; a set brand is never touched (brands.js brandOnRename).
      const b = product && product.id === id ? brandOnRename(product, newName.trim()) : null;
      // A rename to a cap / beanie / bucket hat name re-files a one-size
      // product under Caps & Beanies in the same write (utils/headwearCategory.js).
      // Read by key, fresh: the caller may hold only the outgoing name.
      return get(ref(database, `products/${id}`)).then((snap) => {
        const hw = headwearRenamePatch(snap.val(), newName.trim());
        return update(ref(database, `products/${id}`), { name: newName.trim(), ...(b || {}), ...(hw || {}) });
      });
    })
    .catch(err => console.warn("updateProductName failed:", err));
}/*@end core6*/
/*@lift core7*/

// Canonical clothing size order. Clothing products use the same `sizes`
// array shape as sneakers — letter sizes for tops, numeric WAIST sizes for bottoms.
const CLOTHING_SIZES = ["S", "M", "L", "XL", "XXL", "XXXL", "4XL"];
// Bottoms/pants breakdown — numeric waist sizes. A SECOND clothing size set: bottoms
// are still productType "clothing" (same routing/hubs/no-shoebox), they just use this
// waist breakdown instead of letters. The two sets are DISJOINT, so a product's size
// family is inferable from its stored sizes (see clothingChoicesFor).
const BOTTOMS_SIZES = ["28", "30", "32", "34", "36", "38", "40"];
// True when every stored size is a waist size → this clothing product is bottoms.
// (The letters-vs-bottoms choice itself lives in AdminProductDetail, which
// resolves the letter list through the taxonomy registry's apparel run.)
const isWaistSizeSet = (sizes) =>
  Array.isArray(sizes) && sizes.length > 0 && sizes.every(s => BOTTOMS_SIZES.includes(String(s)));
// Kids sneaker breakdown — EU kids sizes. A sneaker-type product (same routing/
// hubs/shoebox as adult sneakers) that uses this set instead of 3–11. Adult
// sneakers top out at 11, so a sneaker whose sizes are ≥20 is a kids product.
const KIDS_SIZES = ["26", "27", "28", "29", "30", "31", "32", "33", "34", "35"];
const isKidsSizeSet = (sizes) =>
  Array.isArray(sizes) && sizes.length > 0 && sizes.some(s => Number(s) >= 20);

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

// The sentinels InsightsView already uses for its All Time period, hoisted so
// the two all-time screens ask for the same window in the same words.
const ALL_TIME_START = "0000-01-01T00:00:00.000Z";
const ALL_TIME_END   = "9999-12-31T23:59:59.999Z";

// The SA date, re-stamped on a slow tick. A window read is an effect, and a
// millisecond clock as its dependency would re-run it on every render; a till
// is also left open across midnight, so the boundary still has to move. Same
// pattern as useInsightsLogRecentDays.
function useSaDayTick() {
  const [day, setDay] = useState(() => saDateString());
  useEffect(() => {
    const t = setInterval(() => setDay(saDateString()), 60_000);
    return () => clearInterval(t);
  }, []);
  return day;
}

// ─── SOUTH AFRICA TIME HELPERS ────────────────────────────────────────────────
// Server-anchored (see src/utils/serverTime.js). These are load-bearing in BOTH
// directions: getSADateString() stamps the restock log's `date` AND decides what
// counts as "today" in the queues. A device whose date was a day behind wrote
// orders into yesterday and the warehouse queue never showed them.
const getSADateString = saDateString;/*@end core11*/
/*@lift core12*/

// Parses "YYYY-MM-DD" as a local-time Date (avoids UTC-parse gotcha).
function dateStrToLocal(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}/*@end core12*/
/*@lift core13*/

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
}/*@end core13*/
/*@lift core14*/

// Raw OOS log for today — real-time stream, no compilation needed.
function useRestockLogRaw(date) {
  const authReady = useAuthReady();
  const [entries, setEntries] = useState(null);   // { date, rows }
  // One day of /restock_log. Small on its own, but the whole node is 8.0 MB
  // and already mirrored, so reading one day from the local copy costs
  // nothing at all rather than a subscription per day viewed.
  const mirrored = useMirroredPath(date ? `restock_log/${date}` : null, authReady && !!date);
  const live = mirrored.verdict === "fallback";
  // Entries are stamped with the date they were read for: across SA midnight
  // the date moves before the new day's snapshot lands, and the old day's rows
  // must not be served under the new date meanwhile (Sonnet architect, #784).
  const stamp = (rows) => setEntries({ date, rows });

  useEffect(() => {
    if (live || !mirrored.settled) return;
    const data = mirrored.value;
    stamp(data ? Object.values(data).filter(Boolean) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, mirrored.settled, mirrored.value]);

  useEffect(() => {
    if (!authReady || !date || !live) return undefined;
    const unsub = onValue(ref(database, `restock_log/${date}`), snap => {
      const data = snap.val();
      stamp(data ? Object.values(data).filter(Boolean) : []);
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, date, live]);
  return entries && entries.date === date ? entries.rows : EMPTY_RESTOCK_ROWS;
}
const EMPTY_RESTOCK_ROWS = Object.freeze([]);/*@end core14*/
/*@lift core15*/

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
}

function orderSaleDate(order) {
  const r = order.readyAt     ? new Date(order.readyAt).getTime()     : null;
  const c = order.collectedAt ? new Date(order.collectedAt).getTime() : null;
  const ts = (r && c) ? Math.min(r, c) : (r || c);
  if (!ts) return null;
  return new Date(ts + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}/*@end core15*/
/*@lift core16*/

// Composite "this exact order was SUCCESSFULLY returned" lookup —
// `${SA-date}::${orderNumber}`. orderNumber is DAILY-SCOPED (it resets each day),
// so a bare all-time set of returned numbers wrongly flags today's freshly-SOLD
// #001 as returned just because some PAST day's #001 was returned. Keying by the
// return's own SA-date (same basis as returnedOrderIdsOnSADate above) and matching
// on the order side via orderSaleDate(o) confines each match to a single day.
// Only rows that actually LEDGERED (ledgered === true — a reversed transfer, an
// idempotent re-tap, or a clothing/accessory "stays at shop" that needs no move)
// mark the card green. A failed reverse (write error) or an unresolved footwear
// return stays actionable so it can be RETRIED — otherwise a silent failure would
// read as "Returned" and could never be re-run (the original PE-negative bug).
function returnedCompositeKeySet(returnsLog) {
  const set = new Set();
  (returnsLog || []).forEach(r => {
    if (!r.orderNumber || !r.timestamp) return;
    if (r.ledgered !== true) return;   // failures / unledgered stay actionable
    const d = new Date(new Date(r.timestamp).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    set.add(`${d}::${r.orderNumber}`);
  });
  return set;
}/*@end core16*/
/*@lift core17*/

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
}

// ─── CUSTOMER DATABASE ────────────────────────────────────────────────────────
// New customer records are keyed by the canonical local phone form
// ("0XXXXXXXXX", see customerWriteKey in utils/phone) — the same shape the POS
// mints at the till, so one person = one record across both apps. Records
// created before this change may still live under the international "27…" key;
// every read probes all shapes (phoneKeyVariants) and updates in place.
// resolveCustomerKey + the order-time identity flow (C-number claim, order
// bookkeeping upsert) live in utils/orderCustomer.js.
function phoneToKey(phone) {
  return (phone || "").replace(/\D/g, "") || "unknown";
}

function setCustomerOptIn(phone, optedIn) {
  if (phoneToKey(phone) === "unknown") return;
  // Same variant resolution — opting in must not create a stub twin at the
  // other key shape when the customer already exists.
  resolveCustomerKey(phone).then(({ key, existing }) => {
    update(ref(database, `customers/${key}`), { optedIn, phone: existing?.phone || phone });
  }).catch(err => console.warn("setCustomerOptIn failed:", err));
}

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
}

// Match against the customer index. `mode` picks the field to prefix-match.
// Returns up to 5 hits, newest first. Empty query → empty list.
function matchCustomers(customers, query, mode) {
  const q = (query || "").trim();
  if (!q) return [];
  const hits = [];
  if (mode === "phone") {
    // Match on national significant digits so a typed local "0…" query finds
    // customers stored in international "+27…" form (and vice-versa).
    const needle = saSignificantDigits(q);
    if (!needle) return [];
    for (const c of customers) {
      if (saSignificantDigits(c.phone).startsWith(needle)) hits.push(c);
    }
  } else {
    const needle = q.toLowerCase();
    for (const c of customers) {
      if ((c.name || "").toLowerCase().startsWith(needle)) hits.push(c);
    }
  }
  // Shared comparator (src/insights/customerIndex.js) so the ordering staff see
  // is asserted by unit test in the layer that owns it. Same contract as before:
  // most recent first, missing dates last.
  hits.sort(byMostRecentOrder);
  return hits.slice(0, 5);
}/*@end core17*/
/*@lift core18*/

export function useBroadcastHistory() {
  const authReady = useAuthReady();
  const [broadcasts, setBroadcasts] = useState([]);
  useEffect(() => {
    if (!authReady) return;
    // Shared and held through a short hide (utils/sharedLiveRead.js).
    const unsub = subscribeLivePath("broadcasts", snap => {
      const data = snap.val();
      if (!data) { setBroadcasts([]); return; }
      setBroadcasts(Object.values(data).filter(Boolean)
        .sort((a, b) => tsMs(b.sentAt) - tsMs(a.sentAt)));
    }, (err) => console.warn("/broadcasts read failed:", err?.message ?? err));
    return () => unsub();
  }, [authReady]);
  return broadcasts;
}

function saveBroadcast(record) {
  push(ref(database, "broadcasts"), record)
    .catch(err => console.warn("saveBroadcast failed:", err));
}

// Phase 3 (Group Broadcast). Distinct from useBroadcastHistory above, which
// tracks per-customer template sends. This one reads /broadcastHistory and
// powers the Recent Broadcasts list in BroadcastGroupsView. Returns up to 10
// most recent records sorted by timestamp desc.
function useGroupBroadcastHistory() {
  const authReady = useAuthReady();
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (!authReady) return;
    const unsub = onValue(ref(database, "broadcastHistory"), snap => {
      const data = snap.val();
      if (!data) { setItems([]); return; }
      setItems(Object.entries(data)
        .map(([id, v]) => ({ id, ...(v || {}) }))
        .sort((a, b) => tsMs(b.timestamp) - tsMs(a.timestamp))
        .slice(0, 10));
    });
    return () => unsub();
  }, [authReady]);
  return items;
}/*@end core18*/
/*@lift core19*/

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
const HELD_DISPATCH_HUBS = { has: (hub) => dispatchHoldMs(hub) > 0 };

// Customer-facing view of an order under the dispatch hold. Only a held hub's
// "Ready" orders carry notifyReadyAt (written by updateStatus), so this no-ops for
// everything else. While held it reads as INCOMING ("being prepared") — not
// announced, not on the ready timer; at reveal it becomes READY with readyAt moved
// to the reveal instant, so the 8-min board window and the voice freshness check
// both count from reveal, not from the earlier warehouse Sent.
function holdHub2Ready(o, nowMs) {
  if (!o || o.status !== STATUS.READY || !o.notifyReadyAt) return o;
  const revealMs = Date.parse(o.notifyReadyAt);
  if (isNaN(revealMs)) return o;                       // malformed → don't hold (fail open, customer still told)
  if (nowMs < revealMs) return { ...o, status: STATUS.INCOMING };
  return { ...o, readyAt: o.notifyReadyAt };
}/*@end core19*/
/*@lift core20*/

// ─── ROLE SELECTOR ────────────────────────────────────────────────────────────
// ── Role icon SVGs (match HTML design exactly) ─────────────────────────────
const RoleIcons = {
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
};/*@end core20*/
/*@lift core21*/

// ─── ADMIN VIEW ───────────────────────────────────────────────────────────────
// Sneaker size options (clothing uses CLOTHING_SIZES). Hoisted to module
// scope so both AdminView's Add Product form and AdminProductDetail's size
// editor share the same source of truth.
const SNEAKER_SIZES = ["3","4","5","5.5","6","7","8","9","10","11","12","13"];

// `#product/{id}` is the detail-page route. Returns null when the hash is
// anything else (empty, #admin, etc.).
function parseProductHash() {
  const m = (window.location.hash || "").match(/^#product\/(.+)$/);
  return m ? m[1] : null;
}

// ─── AI NAME CLEANUP — REVIEW & APPROVE ───────────────────────────────────────
// Live view of /aiAssistant/nameProposals (written by the cleanProductNames Cloud
// Function — a vision + typed-name merge). The catalogue name changes ONLY when an
// admin approves a row here; nothing auto-applies. Approve writes the (optionally
// edited) suggested name to /products/{id}.name and marks the proposal approved;
// Reject marks it rejected; both decisions stop the row reappearing on a re-run.
export function useNameProposals() {
  const [proposals, setProposals] = useState({});
  // Shared and held (utils/sharedLiveRead.js): AI Studio opened this list once
  // per mount — and the photo list twice, from two tabs — and a trip to
  // another app cost it again. Measured 27 Nov 2026: names 873,650 B, photos
  // 592,901 B. One listener now, kept through a short hide.
  useEffect(() => {
    const unsub = subscribeLivePath("aiAssistant/nameProposals", snap => setProposals(snap.val() || {}),
      (err) => console.warn("/aiAssistant/nameProposals read failed:", err?.message ?? err));
    return () => unsub();
  }, []);
  return proposals;
}

// ─── AI PHOTO CLEANUP — REVIEW & APPROVE ──────────────────────────────────────
// Side-by-side original vs AI white-background re-shoot (written by the
// generateProductPhotos function to /aiAssistant/photoProposals). Approve swaps the
// product's photoUrl to the white-bg version but KEEPS the original (stored in
// photoUrlOriginal; the original file at products/{id}/photo.jpg is never touched).
// Reject discards. Nothing auto-applies.
export function usePhotoProposals() {
  const [proposals, setProposals] = useState({});
  // Shared and held (utils/sharedLiveRead.js): AI Studio opened this list once
  // per mount — and the photo list twice, from two tabs — and a trip to
  // another app cost it again. Measured 27 Nov 2026: names 873,650 B, photos
  // 592,901 B. One listener now, kept through a short hide.
  useEffect(() => {
    const unsub = subscribeLivePath("aiAssistant/photoProposals", snap => setProposals(snap.val() || {}),
      (err) => console.warn("/aiAssistant/photoProposals read failed:", err?.message ?? err));
    return () => unsub();
  }, []);
  return proposals;
}

// FIX_PRESETS, costByEngineStr and photoFailureSuffix moved to
// components/shopify/aiStudioCore.js when the Shopify product page gained the
// same regenerator — one definition, imported by both surfaces.

// ─── "RECENT" PICKER CATEGORY ─────────────────────────────────────────────────
// Newest photo uploads across ALL categories. Upload time = photoUpdatedAt
// (stamped on every admin photo upload/replace since 2026-07); fallback is the
// creation time encoded in the product id ("p" + serverNowMs() — every product id
// in the DB conforms), so legacy products sort correctly too. AI-studio
// approvals deliberately do NOT stamp photoUpdatedAt: an approved re-shoot
// isn't a new upload.
const RECENT_DAYS = 14; // ~20 uploads/day currently → a fortnight is plenty of lookback…
const RECENT_CAP  = 100; // …but render only the newest 100 (thumbnails are lazy-loaded, so a bigger grid than PICK_RENDER_CAP stays cheap)
const uploadTs = (p) => {
  if (typeof p?.photoUpdatedAt === "number" && p.photoUpdatedAt > 0) return p.photoUpdatedAt;
  const n = Number(String(p?.id || "").slice(1));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
// SA-time (UTC+2, no DST) day bucket → header label "Today" / "Yesterday" / "3 Jul".
const saDay = (ms) => new Date(ms + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);/*@end core21*/
/*@lift core22*/

// ─── STYLE KIT — HOUSE-STYLE REFERENCE MANAGER + CATALOGUE ────────────────────
// Super-admin panel (inside AI Studio) for the reference images + locked prompts
// that drive house-style generations. Since 20 Nov 2026 (Junid) it is a
// CATALOGUE: one kit per catalogue category (Sneakers, Clothing, Caps, Beanies,
// Sunglasses, Perfumes, Bags, Belts, Jerseys, Slides, Tracksuits, Accessories …),
// sub-categories Junid makes himself (Caps > Trucker), and one-tap assignment of
// any category or product to a kit. Which kit a product uses is decided by ONE
// shared module — functions/lib/style-kit-catalogue.mjs — imported here, by the
// Shopify / AI Studio publisher and by the New Arrivals / Black Friday generator.
// Everything lives at /aiAssistant/styleKit/{kit} = { label?, parent?, prompt?, refs }
// (+ _routes/categories, _routes/products) and Storage aiStudio/styleKit/{kit}/{refId}.jpg;
// every generator re-reads it per call — changes apply to the NEXT generation.
// Cosmetic garment-type labels for CLOTHING refs — organisation only, so the
// spread across types is visible at a glance. The generator ignores them and
// sends the first enabled clothing refs regardless of label.
const STYLE_KIT_KINDS = ["cap", "tee", "jeans", "jacket", "tracksuit", "other"];
const STYLE_KIT_MAX_SENT = SK_MAX_REFS_SENT;/*@end core22*/
/*@lift core23*/

const NAME_HIGH_CONFIDENCE = 0.85;/*@end core23*/
/*@lift core24*/

// Missing-Prices category chips: All + the real top-levels (so a new category
// appears automatically) + an Uncategorized catch-all. Keys match typeOf()
// outputs. Module-scope (pure, derived from constants) so it has a stable
// identity across renders and can't become a stale-closure trap.
const MISSING_PRICE_FILTERS = [
  ["all", "All"],
  ...TOP_CATEGORIES.map((c) => [c, c]),
  [UNCATEGORIZED_TOP, "Uncategorized"],
];/*@end core24*/
/*@lift core25*/
// `photoPerm: true` = a tool a `photo_generation` holder may also see. Exactly
// one tool carries it. Everything else is super-admin only, so granting photo
// generation opens the Photo Studio and nothing beside it — including Spend,
// which is the owner's own view of the bill and not a staff surface.
const AI_TOOLS = [
  { id: "photos",   label: "Photo Studio", desc: "White-bg + house-style shots", photoPerm: true },
  { id: "stylekit", label: "Style Kit",    desc: "House-style references" },
  { id: "names",    label: "Name Cleanup", desc: "Tidy product names" },
  { id: "reorder",  label: "Reorder",      desc: "Plan + slow movers" },
  { id: "spend",    label: "Spend",        desc: "What AI is costing, and who spent it" },
];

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
}

// Tolerant epoch-ms parse for status timestamps that may be ISO strings or ms.
const aiTsMs = (v) => (typeof v === "number" ? v : Date.parse(v) || 0);/*@end core25*/
/*@lift core26*/

// ─── ADMIN PRODUCT ROW ───────────────────────────────────────────────────────
// Compact tappable card in the admin list. Single-line metadata combines
// type, hubs, and size count. Tap anywhere on the row → hash navigates to
// #product/{id} which AdminView's hashchange listener catches.
function AdminProductRow({ product }) {
  const isClothing = (product.productType || "sneaker") === "clothing";
  const hubs       = getProductHubs(product);
  const hubLabel   = hubs.length ? hubs.map(h => HUB_LABELS[h] || h).join(", ") : "—";
  const sizes      = Array.isArray(product.sizes) ? product.sizes : [];
  const sizeCount  = sizes.length || (isClothing && product.stock ? Object.keys(product.stock).length : 0);
  const meta       = `${isClothing ? "Clothing" : "Sneaker"} · ${hubLabel} · ${sizeCount} size${sizeCount === 1 ? "" : "s"}`;

  return (
    <div onClick={() => { window.location.hash = "product/" + product.id; }}
         style={{
           display:"flex", alignItems:"center", gap:12,
           background:"rgba(255,255,255,.03)",
           border:"1px solid rgba(255,255,255,.07)",
           borderRadius:14, padding:"10px 14px", marginBottom:8, cursor:"pointer",
         }}>
      <ProductPhoto productId={product.id} product={product} url={product.photoUrl} photo={product.photo} size={56} radius={10}/>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontSize:16, fontWeight:600, color:"#fff", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{product.name}</div>
        <div style={{ fontSize:12, color:"rgba(255,255,255,.5)", marginTop:4, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{meta}</div>
      </div>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0 }}>
        <polyline points="9 18 15 12 9 6"/>
      </svg>
    </div>
  );
}

// ─── ADMIN PRODUCT DETAIL ────────────────────────────────────────────────────
// Full-page edit surface reached via #product/{id}. Type/sizes/hubs save on
// every toggle; the name is Edit → Save (ProductNameEditor, 27 Nov 2026). Photo replace runs the
// existing compression pipeline and uploads immediately on file pick (no
// preview step; consistent with the auto-save theme). Delete prompts for
// confirmation then navigates back.
const setProductTypeCall = httpsCallable(functions, "setProductType");
const setProductNameCall = httpsCallable(functions, "setProductName");/*@end core26*/
/*@lift core27*/
// ONE REJECT BUTTON (Junid, 26 Nov 2026): when Central has none, this button
// used to read "Out of stock" right beside the card's own "Out of stock" — two
// buttons for one action. The card's button is the one (it runs the same
// updateStatus out-of-stock path; the website chain move and single-piece
// write-down follow from that status on the poller). So in that case this slot
// shows nothing (hideWhenOOS); with Central holding the size it is
// "Schedule for Tomorrow".

const SEND_CONFIRM_MS = 15000;/*@end core27*/
/*@lift core28*/

// ONE COMPACT card PER PRODUCT per destination shop (accordion) — the Open
// queue arrives here already merged by mergeActiveCRBatches, so its size lines
// may span several requests raised at different times; each line keeps its own
// orderId/createdAt/status and its own stepper + reject. Collapsed: small photo
// (tap → lightbox), name, destination shop, and a sizes · units summary chip —
// many fit on screen, scannable like the Clothing-Sold list. Tap to expand THAT
// card into the per-size fulfil/reject steppers + Send; the parent keeps one
// card open at a time. Send fires a real hub2→store transfer per fulfilled size
// (onFulfill → fulfillCRBatch, idempotent per line+date+generation). History
// cards still hold exactly one request.
// Shop Refill sends on the wire, across every card: the automatic app reload
// waits for them (S25-FASTSAVE). Module-level, so collapsing the card or
// leaving the tab mid-send still holds it.
let crSendsInFlight = 0;
const noteCrSend = (d) => { crSendsInFlight = Math.max(0, crSendsInFlight + d); setUpdateBusy("cr-send", crSendsInFlight > 0); };/*@end core28*/
/*@lift core29*/

// ─── CUSTOMER VIEW ────────────────────────────────────────────────────────────
// Shop the order was placed for. destShop is the source of truth; fall back to
// the Pine universe for legacy orders that only carry placedAtHub.
function orderShopLabel(o) {
  if (o?.destShop && SHOP_LABELS[o.destShop]) return SHOP_LABELS[o.destShop];
  // Hub 3 serves Pine AND Concrete now, so the hub no longer names the shop.
  // Only an order with NO destShop — one from before orders carried it, when
  // Hub 3 was Pine's alone — is still read off its hub.
  if (!o?.destShop && o?.placedAtHub === "hub3") return SHOP_LABELS["marathon-pine"] || "Pine";
  return null;
}
// "2h ago" / "just now" relative time (recomputed on render).
function relTime(iso) {
  if (!iso) return null;
  const mins = Math.floor((serverNowMs() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
function absTime(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
}/*@end core29*/
/*@lift core30*/
// Returns YYYY-MM-DD for `daysAgo` days before today in SA time.
function getSAPastDateString(daysAgo) {
  const t = serverNowMs() + 2 * 60 * 60 * 1000 - daysAgo * 24 * 60 * 60 * 1000;
  return new Date(t).toISOString().slice(0, 10);
}/*@end core30*/
/*@lift core31*/

function groupCount(arr, keyFn) {
  const map = {};
  arr.forEach(item => { const k = keyFn(item); map[k] = (map[k]||0)+1; });
  return Object.entries(map).map(([label,value])=>({label,value})).sort((a,b)=>b.value-a.value);
}

const INSIGHT_ACTION = {
  placed:       { label:"Placed",       color:"#4ADE80", bg:"rgba(74,222,128,.15)" },
  ready:        { label:"Ready",        color:"#4A7FFF", bg:"rgba(60,110,255,.15)" },
  out_of_stock: { label:"Out of Stock", color:"#F87171", bg:"rgba(248,113,113,.15)" },
  tomorrow:     { label:"Tomorrow",     color:BLUE_L,   bg:"rgba(74,130,255,.15)" },
};/*@end core31*/
/*@lift core32*/

// ─── GLOBAL INSIGHTS DATE PICKER ─────────────────────────────────────────────
// ─── INSIGHTS: GLOBAL DATE PICKER ────────────────────────────────────────────
// Three modes: Day (date input + arrows), Week (Mon–Sun + arrows), Month (+ arrows).
// Sits between the tab bar and tab content; state lives in InsightsView.
const _MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];/*@end core32*/
/*@lift core33*/

// ─────────────────────────────────────────────────────────────────────────────
// Group Broadcast (Phase 3)
// ─────────────────────────────────────────────────────────────────────────────
// Admin-only screen for sending caption + media broadcasts to selected
// WhatsApp groups via the broadcast service VM. Access is gated in
// RoleSelector (the card only renders when isAdmin === true) and in the
// App view cascade (BROADCAST_GROUPS branch checks isAdmin).
//
// Flow:
//   1. Fetch groups on mount via getBroadcastGroups Cloud Function (us-central1).
//   2. Multi-select groups, write caption, optionally attach up to 5 media
//      (uploaded in parallel via uploadBroadcastMedia → Firebase Storage).
//   3. Send button opens a confirmation modal showing recipient count.
//   4. On confirm, calls sendBroadcast Cloud Function → on success, pushes
//      history record to /broadcastHistory and resets the form.
//   5. Recent Broadcasts section reads /broadcastHistory (top 10).

const MAX_PHOTOS = 50;
const MAX_VIDEOS = 50;/*@end core33*/
/*@lift core34*/

function bcastRelTime(date) {
  const diff = Math.floor((serverNowMs() - date.getTime()) / 1000);
  if (diff < 60)     return "just now";
  if (diff < 3600)   { const m = Math.floor(diff / 60);    return `${m} min${m === 1 ? "" : "s"} ago`; }
  if (diff < 86400)  { const h = Math.floor(diff / 3600);  return `${h} hr${h === 1 ? "" : "s"} ago`; }
  if (diff < 604800) { const d = Math.floor(diff / 86400); return `${d} day${d === 1 ? "" : "s"} ago`; }
  return date.toLocaleDateString();
}/*@end core34*/

export {
  sendWhatsAppTemplate, compressImageFile, uploadThumbObject, removeThumbObject, downloadByUrl, writeApprovedProposalThumb, productBoxApi,
  uploadBoxPhoto, ProductIcon, _normPhotoKey, PHOTO_MAP_BY_ID, ProductPhoto, productPhotos, isStudioTile, STUDIO_GROUND, ROLES, ROLE_TO_PERMISSION,
  STATUS, SIZE_MIN, SIZE_MAX, subSizeOptions, sourceDisplaySize, FONT, BG, CARD, BLUE, BLUE_L, BORDER, RADIUS, GLOW, STATUS_CONFIG, usePersistedTab,
  useAuthReady, ALL_PRODUCTS_BY_ID, resolveProductById, useProducts, SKU_MAX, BARCODE_MAX, reserveNextSkuAndBarcode, mintAndVerifyFallbackBarcode,
  operatorError, addProductToFirebase, deleteProductFromFirebase, seedSearchIdentityFrom, updateProductName, CLOTHING_SIZES, BOTTOMS_SIZES,
  isWaistSizeSet, KIDS_SIZES, isKidsSizeSet, HUB_LABELS, SHOP_LABELS, CR_HUB_BY_UNIVERSE, NO_UNAVAILABLE, NO_LAST_PAIR, crHubsNow, getProductHubs,
  useOrders, useHubOrders, writeOrder, updateOrder, logInsight, ALL_TIME_START, ALL_TIME_END, useSaDayTick, getSADateString, dateStrToLocal,
  CLOTHING_CR_REASON, CLOTHING_CR_UNDO_REASON, CLOTHING_CR_UNCOUNTED_REASON, CLOTHING_CR_UNCOUNTED_UNDO_REASON, fireCRRefill, reverseCRRefill,
  fireCRUncounted, reverseCRUncounted, ORDER_SETTLE_MS, settleOrderWrite, runCRLeg, useRestockLogRaw, EMPTY_RESTOCK_ROWS, tsMs, orderSaleDate,
  returnedCompositeKeySet, useReturnsLog, phoneToKey, setCustomerOptIn, useCustomersDb, useCustomerIndex, matchCustomers, saveBroadcast,
  useGroupBroadcastHistory, HUB2_DISPATCH_HOLD_MS, HELD_DISPATCH_HUBS, holdHub2Ready, RoleIcons, SNEAKER_SIZES, parseProductHash, RECENT_DAYS,
  RECENT_CAP, uploadTs, saDay, STYLE_KIT_KINDS, STYLE_KIT_MAX_SENT, NAME_HIGH_CONFIDENCE, MISSING_PRICE_FILTERS, AI_TOOLS, useIsNarrow, aiTsMs,
  AdminProductRow, setProductTypeCall, setProductNameCall, SEND_CONFIRM_MS, crSendsInFlight, noteCrSend, orderShopLabel, relTime, absTime,
  getSAPastDateString, groupCount, INSIGHT_ACTION, _MONTHS, MAX_PHOTOS, MAX_VIDEOS, bcastRelTime,
};
