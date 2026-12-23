// ─── ENGINE: every place a person may open, with its permission check and count ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useMemo } from "react";
import { photoReplacementQueue } from "../utils/photoReplacement";
import { usePermissions } from "../components/PermissionsContext";
import { useBrandCheckCount } from "../components/concrete/BrandCheckTab";
import { canVerifyBrand } from "../components/concrete/concreteStore";
import { BRAND_CHECK_TAB, CONCRETE_PRODUCTS_CARD } from "../config/temporaryCards";
import { hasSlipScope } from "../components/cardrecon/slipScope";
import { usePrefetchSlipTerminals } from "../components/cardrecon/slipTerminals";
import { enginePolicyVisibleForViewer } from "../config/enginePolicy";
import { displayChecksVisibleForViewer, primeDisplayCheckSwitches } from "../config/displayChecks";
import HubCleanupCard from "../components/stock/HubCleanupCard";
import { hubSneakerCountVisibleForViewer } from "../config/hubSneakerCount";
import StockHoldCard from "../components/stock/StockHoldCard";
import DisplayRegistrationCard from "../components/stock/DisplayRegistrationCard";
import { useShopifyAwaitingCount } from "../components/shopify/ShopifyPublishView";
import { isCardHidden } from "../components/hiddenCards";
import { STOCK_HOLD_ENABLED } from "../config/stockHold";
import { isPineDesignerRow } from "../components/stock/pineDesignerCore";
import { isHub3PullRow } from "../components/stock/firstBatchCore";
import { useRefillRequests } from "../components/stock/useStock";
import { SALE_RAISED_REQUESTS } from "../config/saleRaisedRequests";
import { STOCK_LOCATOR_NAME } from "../components/stockLocator/locatorName.js";
import {
  ROLES, ROLE_TO_PERMISSION, STATUS, getSADateString, useRestockLogRaw, RoleIcons, useIsNarrow,
} from "./core";

export function useHomeEngine({ onSelect, orders, returnsLog, products, hasPermission, canAccessStock, isSuperAdmin, push, mute }) {/*@lift useHomeEngine*/
  const isDesktop = !useIsNarrow(1024);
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
      (isSuperAdmin || hasPermission("shopify_publish"))      && { key:"new_arrivals", icon:RoleIcons.new_arrivals, name:"New Arrivals", desc:"New uploads · generated photo · approve", onClick:()=>(window.location.hash = "#new-arrivals") },
      // Black Friday 2026 — Junid approves each stock-price group; the Mac mini posts
      // the approved ones to the 14 WhatsApp groups. Super-admin only (the
      // bfCampaign* callables re-check it server-side).
      // CONCRETE PRODUCTS — TEMPORARY (Junid, 20 Nov 2026): mark which clothing
      // is Concrete-only. Junid or a stockRole admin (canVerifyBrand — the
      // mark IS the brand check). One flag removes tile and route:
      // src/config/temporaryCards.js CONCRETE_PRODUCTS_CARD.
      CONCRETE_PRODUCTS_CARD && canVerifyBrand(homeUser, homePerm) && { key:"concrete_products", icon:RoleIcons.concrete_products, name:"Concrete Products", desc:"Temporary · mark clothing Concrete-only", onClick:()=>(window.location.hash = "#concrete-products") },
      isSuperAdmin                                             && { key:"black_friday", icon:RoleIcons.black_friday, name:"Black Friday", desc:"Price groups · approve · WhatsApp", onClick:()=>(window.location.hash = "#black-friday") },
      // BF Candidates (Junid, 23 Nov 2026): stock that isn't moving → ONE in-store sale price until Mon 30 Nov.
      isSuperAdmin                                             && { key:"bf_candidates", icon:RoleIcons.bf_candidates, name:"BF Candidates", desc:"Slow stock · one sale price · stores + WhatsApp", onClick:()=>(window.location.hash = "#bf-candidates") },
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
  const anyCards = groups.some(g => g.cards.length > 0);/*@end useHomeEngine*/
  return {
    isDesktop, homeUser, homePerm, homeSignOut, homeDevice, enginePolicyViewer, name, today, incoming, restockToday, openRefillRequests, sourceBadge,
    assistantBadge, setDcPrimed, dcVisible, hubCountVisible, hubCountCard, stockHoldCard, displayRegCard, shopifyVisible, shopifyBadge, socialVisible,
    brandCheckBadge, tvAdVisible, photoQueueCount, stockLocatorVisible, groups, anyCards,
  };
}
