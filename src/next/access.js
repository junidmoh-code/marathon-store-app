// ─── WHO MAY OPEN WHAT (S145-REDESIGN) ───────────────────────────────────────
// The SAME checks as today's home cards (engine/home.jsx) and route gates
// (engine/root.jsx), made from the same functions, without the counts beside
// them: those counts read data, and a tab bar is on screen all day.
// scripts/diag/newapp/access.mjs opens the old home and this list as each kind of
// person on made-up data and fails if they differ.
import { useEffect, useState } from "react";
import { ROLE_TO_PERMISSION, ROLES } from "../engine/core";
import { canReleaseStockHold } from "../config/stockHold";
import { loadHoldConfig } from "../components/stock/stockHoldStore";
import { isCardHidden, isRoleHidden } from "../components/hiddenCards";
import { canVerifyBrand } from "../components/concrete/concreteStore";
import { CONCRETE_PRODUCTS_CARD } from "../config/temporaryCards";
import { hasSlipScope } from "../components/cardrecon/slipScope";
import { enginePolicyVisibleForViewer } from "../config/enginePolicy";
import { SCREENS, AREAS, areaOf } from "./registry";

/** card → the old screen it opens: hiding either name hides both, as today. */
const ROLE_OF = Object.fromEntries(Object.values(SCREENS).filter((x) => x.card && x.role).map((x) => [x.card, x.role]));
/** The keys of the cards this person has today. `app` is what useAppEngine() returns. */
export function cardsFor(app) {
  const { authUser: user, permRecord: perm, isSuperAdmin: owner, hasPermission: has, canAccessStock: stock, deviceIdentity: device } = app;
  const role = (r) => has(ROLE_TO_PERMISSION[r]);
  const all = {
    assistant: role(ROLES.ASSISTANT), warehouse: role(ROLES.WAREHOUSE), source: role(ROLES.SOURCE),
    stock_locator: stock && !isCardHidden("stock", perm, owner),
    barcodes: true, price_labels: true, photo_replacement: true, stock_audit: app.stockAuditRouteOpen,
    display_checks: app.displayChecksRouteOpen, insights: role(ROLES.INSIGHTS), display: role(ROLES.DISPLAY), customer: role(ROLES.CUSTOMER),
    customers: role(ROLES.CUSTOMERS_DB), admin: role(ROLES.ADMIN),
    stock, health: stock, missing_products: stock, attention: stock, total_stock: stock, marketing: stock,
    new_arrivals: owner || has("shopify_publish"), concrete_products: CONCRETE_PRODUCTS_CARD && canVerifyBrand(user, perm),
    black_friday: owner, bf_candidates: owner, shopify_publish: app.shopifyRouteOpen, social: app.socialRouteOpen,
    broadcast: role(ROLES.BROADCAST_GROUPS), user_mgmt: owner,   // today others may see the card, but the page behind it is the owner's only
   
    push_alerts: owner, cost_watch: owner, mirror_fleet: owner, online_orders: owner, shipping: owner, network: owner,
    device_codes: owner || device?.canManageCodes === true, card_recon: role(ROLES.CARD_RECON), card_slip: hasSlipScope(perm),
    tv_ad: app.tvAdRouteOpen, ai_studio: app.aiStudioRouteOpen,
    engine_policy: enginePolicyVisibleForViewer({ email: user?.email, permFlags: perm?.permFlags }),
    // Not cards of the list, but rows beside it or screens opened from inside another.
    // stock_hold: only once this person is known to be the owner or a named delegate (useHoldAccess, below).
    // Returns has no card today (removed 29 Jul 2026), so no one opens it.
    hub_count: app.hubCountRouteOpen, stock_hold: app.stockHoldRouteOpen && app.stockHoldAllowed === true, display_registration: app.displayRegRouteOpen,
    stock_admin: stock && app.stockRole === "admin" && !isCardHidden("stock", perm, owner),
  };
  return new Set(Object.keys(all).filter((k) => all[k] && (k === "hub_count" || !isCardHidden(k, perm, owner)) && !isRoleHidden(ROLE_OF[k], perm, owner)));
}

/** The one small read today's Shipment Release card makes on the home. Here it is made when the Stock area is first
 *  opened (`wanted`), not at every sign-in. Closed until it answers. */
export function useHoldAccess({ stockHoldRouteOpen, authUser }, wanted) {
  const [ok, setOk] = useState(false); const email = authUser?.email, uid = authUser?.uid;
  useEffect(() => { let on = true; setOk(false); if (!stockHoldRouteOpen || !uid || !wanted) return undefined; loadHoldConfig().then((c) => { if (on) setOk(canReleaseStockHold({ email, uid }, c)); }).catch(() => {}); return () => { on = false; }; }, [stockHoldRouteOpen, email, uid, wanted]);
  return ok;
}
/** canOpen(key): may this person open this screen? Screens with no card are open to whoever has something in that area. */
export function accessFor(app) {
  const cards = cardsFor(app);
  const canOpen = (key) => { const x = SCREENS[key]; return !!x && (x.card ? cards.has(x.card) : areaHas(areaOf(key))); };
  const areaHas = (area) => area === "you" || Object.entries(SCREENS).some(([k, x]) => areaOf(k) === area && x.card && cards.has(x.card));
  return { cards, canOpen, areas: AREAS.filter((a) => (a.key === "shop" ? cards.has("assistant") || cards.has("display_checks") || cards.has("card_slip") : areaHas(a.key)))
    // Someone who checks displays or sends slips but takes no orders starts on a list of those jobs.
    .map((a) => (a.key === "shop" && !cards.has("assistant") ? { ...a, root: "shop.home" } : a)) };
}
