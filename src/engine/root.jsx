// ─── ENGINE: who is signed in, what they may open, and the data every screen shares ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useMemo } from "react";
import { useActiveStore } from "../utils/activeStore";
import { usePermissions } from "../components/PermissionsContext";
import { CONCRETE_PRODUCTS_CARD } from "../config/temporaryCards";
import { hasSlipScope } from "../components/cardrecon/slipScope";
import { displayChecksVisibleForViewer } from "../config/displayChecks";
import { hubSneakerCountVisibleForViewer } from "../config/hubSneakerCount";
import { stockAuditVisibleForViewer } from "../config/stockAudit";
import { isCardHidden, isRoleHidden } from "../components/hiddenCards";
import { STOCK_HOLD_ENABLED } from "../config/stockHold";
import { usePushRegistration } from "../push/usePush";
import { usePushMute } from "../push/useMute";
import { useForegroundPush } from "../push/useForegroundPush";
import { isMissingProductsHash } from "../utils/missingProductsRoute";
import { hasStockAccess } from "../components/stock/stockAccess";
import { useNetwork } from "../utils/useNetwork";
import { siblingOrderShop, mergeSharedOrders } from "../utils/sharedOrders";
import {
  ROLES, ROLE_TO_PERMISSION, useAuthReady, useProducts, useOrders, useReturnsLog,
} from "./core";

export function useAppEngine() {/*@lift useAppEngine*/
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
  // /#new-arrivals — the New Arrivals card (the daily 09:30 email links here).
  // Recognises the hash only; the mount below gates, and the callables are
  // what actually refuse.
  const wantNewArrivals = hash === "#new-arrivals" || hash === "#new-arrivals/";
  // /#black-friday — the Black Friday 2026 card. Recognises the hash only; the
  // mount below gates (super admin), and the callables are what actually refuse.
  const wantBlackFriday = hash === "#black-friday" || hash === "#black-friday/";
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
  const returnsLog = useReturnsLog();/*@end useAppEngine*/
  return {
    authUser, permRecord, isSuperAdmin, hasPermission, doSignOut, deviceIdentity, permSaved, permReadError, push, mute, foregroundPush,
    insightsAuthReady, displayChecksRouteOpen, stockRole, canAccessStock, hubCountRouteOpen, stockHoldRouteOpen, displayRegRouteOpen,
    stockAuditRouteOpen, shopifyRouteOpen, socialRouteOpen, tvAdRouteOpen, aiStudioRouteOpen, canMint, hash, setHash, wantAdmin, wantUserMgmt,
    wantPushAssign, wantCostWatch, wantMirrorFleet, wantNewArrivals, wantBlackFriday, wantHouseStyles, wantBfCandidates, wantBfSaleList,
    wantPhotoReplacement, wantConcreteProducts, wantNetwork, wantOnlineOrders, wantShipping, wantDeviceCodes, isAdmin, role, setRole, orderNetwork,
    products, activeStoreState, activeShopForMe, myShop, ordersHeld, orders, siblingShop, siblingOrders, sharedOrders, returnsLog,
  };
}
