// ─── THE ROUTE HIERARCHY (Junid, 6 Nov; Back changed 26 Dec 2026) ────────────
//
// Back goes to the screen you really came from (wayBack.js). This hierarchy is
// only for the case where there is no such screen: the app was opened straight
// on this one (a link, a reload, a screen remembered from last time). Then Back
// goes to the PARENT, computed from where the app is (the role and the hash).
// A long-press goes Home at once.
//
//   Home                                  role none, no panel
//   ├─ Store Assistant · Warehouse ·      the three home tiles
//   │  Display Check                      → parent: Home
//   └─ Admin                              the Admin panel on Home
//      ├─ every Admin card                any other role, or an #admin/… /
//      │                                  #new-arrivals screen → parent: Admin
//      ├─ Products (Admin, any section)   → parent: Admin
//      │  └─ Product edit                 #product/{id} → parent: Products
//      ├─ Shopify publisher               → parent: Admin
//      │  └─ Shopify product              #shopify/{pid} → parent: Shopify publisher
//      └─ User management                 #admin/users → parent: Admin
//         └─ One user                     #admin/users/{uid} → parent: User management
//
// Pure: no React, no window — App.jsx applies the answer.

import { isMissingProductsHash } from "../../utils/missingProductsRoute.js";

/** Roles reached from a Home tile (not from the Admin panel). */
export const HOME_TILE_ROLES = new Set(["assistant", "warehouse", "display_checks"]);

/** Hash screens that open over everything (App.jsx's #admin/… mounts). */
const ADMIN_HASH = /^#(admin\/(users|notifications|cost|mirror|network|online-orders|shipping|devices)|new-arrivals|black-friday|bf-candidates|bf-sale-list|house-styles)(\/|$)/;

/** Admin cards on their own hash that keep their own design (not the admin design system). */
const ADMIN_CARD_HASH = /^#(bf-candidates|photo-replacement|concrete-products)$/;

/**
 * Where "up one level" goes from here.
 * @param {{ role: string|null, hash: string }} at
 * @returns {{ level: "home"|"admin"|"card", hash?: string, role?: null, panel?: "admin"|null, label: string }}
 *   level "card": stay on the role, set the hash (an item → its list);
 *   level "admin": Home with the Admin panel open; level "home": Home.
 */
export function parentOf({ role = null, hash = "" } = {}) {
  const h = String(hash || "").replace(/\/+$/, "");
  // Item → its card (a hash under the same screen).
  if (/^#product\/.+/.test(h)) return { level: "card", hash: "", label: "Products" };
  if (/^#shopify\/.+/.test(h)) return { level: "card", hash: "", label: "Shopify" };
  const user = h.match(/^#admin\/users\/.+/);
  if (user) return { level: "card", hash: "#admin/users", label: "Users" };
  // Opened from a card, not from Admin: back goes to that card, as in today's app.
  if (/^#house-styles(\/|$)/.test(h)) return { level: "card", hash: "#black-friday", label: "New Arrivals" };

  // New Arrivals is a Home tile as well: back goes Home, like the other tiles.
  if (h === "#black-friday" || h === "#new-arrivals") return { level: "home", hash: "", role: null, panel: null, label: "Home" };
  // The link to Missing Products (the screen itself is a role): an Admin card.
  if (isMissingProductsHash(h)) return { level: "admin", hash: "", role: null, panel: "admin", label: "Admin" };
  // An Admin card opened by hash → Admin.
  if (ADMIN_HASH.test(h) || ADMIN_CARD_HASH.test(h)) return { level: "admin", hash: "", role: null, panel: "admin", label: "Admin" };
  if (!role) return { level: "home", hash: "", role: null, panel: null, label: "Home" };
  if (HOME_TILE_ROLES.has(role)) return { level: "home", hash: "", role: null, panel: null, label: "Home" };
  return { level: "admin", hash: "", role: null, panel: "admin", label: "Admin" };
}

/** Screens that wear the admin design system (src/styles/sky-admin.css). */
// Stock joins it (Junid 12 Nov, Stock redesign): glass fields, navy chips,
// navy-outline actions with a red icon only.
export const ADMIN_DESIGN_ROLES = new Set(["admin", "shopify_publish", "social", "ai_studio", "tv_ad", "stock"]);
export function isAdminDesignScreen(role, hash = "") {
  const h = String(hash || "");
  return ADMIN_DESIGN_ROLES.has(role) || /^#product\//.test(h) || /^#shopify\//.test(h) || ADMIN_HASH.test(h.replace(/\/+$/, ""));
}

/** Home itself, from anywhere (the long-press). */
export const HOME = Object.freeze({ level: "home", hash: "", role: null, panel: null, label: "Home" });

/** Every parent of a screen, the nearest first, Home last. Home itself has none. */
export function parentsOf({ role = null, hash = "", panel = null } = {}) {
  const out = [];
  let at = { role, hash: String(hash || ""), panel };
  while (at.role || at.hash || at.panel) {
    if (at.panel && !at.role && !at.hash) at = { role: null, hash: "", panel: null };
    else { const up = parentOf(at); at = { role: up.level === "card" ? at.role : null, hash: up.hash || "", panel: up.panel || null }; }
    out.push(at);
  }
  return out;
}

// The pill's name for each screen: short enough for a phone's header.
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
export function skyScreenTag(role, hash) {
  const h = String(hash || "").replace(/\/$/, "");
  const k = Object.keys(SKY_HASH_TAGS).find((p) => h === p || h.startsWith(p + "/"));
  // An address opened over a role's screen (House styles from Admin) is the screen on view.
  return k ? SKY_HASH_TAGS[k] : SKY_SCREEN_TAGS[role] || "Marathon";
}
/** What the round button calls the screen it goes to. */
export function placeName(at) {
  if (!at) return "Home";
  if (!at.role && !at.hash) return at.panel === "admin" ? "Admin" : at.panel === "account" ? "Settings" : "Home";
  const n = skyScreenTag(at.role, at.hash);
  if (at.role === "assistant" && n === "Marathon") return "Order";   // the order view draws its own header and has no tag
  return at.role === "admin" && n === "Admin" ? "Products" : n;
}
