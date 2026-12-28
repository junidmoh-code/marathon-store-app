// WHICH SCREEN IS THIS? (S161 round three). Pure: no React, no window.

// The hash screens AppInner opens, by the hash that opens them. An address INSIDE one of them (#admin/users/{uid},
// #house-styles/concrete, #bf-sale-list/{shop}) is the same screen.
const HASH_SCREENS = ["#admin/devices", "#concrete-products", "#bf-candidates", "#photo-replacement", "#bf-sale-list", "#house-styles",
  "#new-arrivals", "#black-friday", "#admin/online-orders", "#admin/network", "#admin/shipping", "#admin/mirror", "#admin/cost", "#admin/notifications", "#admin/users"];

/** The hash screen on view, or "" when the hash names none (an item inside a role's screen, #product/…, is none). */
export function hashScreenOf(hash, { signIn = false } = {}) {
  const h = String(hash || "").replace(/\/+$/, "");
  const hit = HASH_SCREENS.find((s) => h === s || h.startsWith(`${s}/`));
  // The old New Arrivals link opens the same card.
  if (hit) return hit === "#new-arrivals" ? "#black-friday" : hit;
  return signIn && h === "#admin" ? "#admin" : "";
}

/**
 * The lazy screens (their lazyScreen names) this person may open, likeliest next first: the background fetches these and
 * no others. The gates are the tiles' own; a miss only means that screen is fetched when it is opened.
 */
export function preloadListFor({ isSuperAdmin = false, hasPermission = () => false, canAccessStock = false, stockAdmin = false, displayChecks = false,
  hubCount = false, enginePolicy = false, cardSlip = false, brandCheck = false, stockHold = false, deviceCodes = false, hidden = () => false } = {}) {
  const may = (p) => isSuperAdmin || hasPermission(p);
  const list = [
    ["AssistantView", may("store_assistant"), "assistant"], ["WarehouseView", may("warehouse"), "warehouse"],
    ["BlackFridayScreen", isSuperAdmin, "black_friday"], ["SourceView", may("source"), "source"], ["DisplayChecks", displayChecks, "display_checks"],
    ["StockView", canAccessStock, "stock"], ["BarcodeCatalog", true, "barcodes"], ["AdminView", may("product_admin"), "admin"],
    ["StockLocator", canAccessStock, "stock"], ["CustomerView", may("product_admin"), "customer"], ["InsightsView", may("insights"), "insights"],
    ["HealthView", canAccessStock, "health"], ["MissingProductsScreen", canAccessStock, "missing_products"], ["StockAuditView", true, "stock_audit"],
    ["DisplayRegistrationView", canAccessStock, "display_registration"], ["PhotoReplacementScreen", true, "photo_replacement"], ["PriceLabels", true, "price_labels"],
    ["BfCandidatesScreen", isSuperAdmin, "bf_candidates"], ["ShopifyPublishTabs", isSuperAdmin || stockAdmin || may("shopify_publish"), "shopify_publish"],
    ["CustomersView", may("customer_data"), "customers"], ["CardReconScreen", may("card_recon"), "card_recon"], ["CardSlipScreen", cardSlip, "card_slip"],
    ["DuplicatesHome", hubCount, "hub_sneaker_count"], ["SocialView", isSuperAdmin || stockAdmin, "social"], ["AttentionView", canAccessStock, "attention"],
    ["NetworkTotals", canAccessStock, "total_stock"], ["EnginePolicyCard", enginePolicy, "engine_policy"], ["MarketingView", canAccessStock, "marketing"],
    ["BroadcastGroupsView", may("broadcast"), "broadcast"], ["AiStudioView", may("photo_generation"), "ai_studio"], ["HouseStylesPage", isSuperAdmin, "house_styles"],
    ["BfSaleStoreList", true, "bf_sale_list"], ["ConcreteProductsCard", brandCheck, "concrete_products"], ["TvWithAutoCollect", may("product_admin"), "display"],
    ["StockHoldRelease", stockHold, "stock_hold"], ["TvAdSettingsCard", isSuperAdmin || stockAdmin, "tv_ad"], ["ReturnsView", may("place_orders"), "returns"],
    ["DeviceCodesCard", isSuperAdmin || deviceCodes, "device_codes"], ["UserManagement", isSuperAdmin, "user_mgmt"], ["PushAssignmentsCard", isSuperAdmin, "push_alerts"],
    ["OnlineOrdersSettingsCard", isSuperAdmin, "online_orders"], ["ShippingCard", isSuperAdmin, "shipping"], ["NetworkSettingsCard", isSuperAdmin, "network"],
    ["CostWatchCard", isSuperAdmin, "cost_watch"], ["MirrorFleetCard", isSuperAdmin, "mirror_fleet"],
  ];
  return list.filter(([, ok, key]) => ok && !hidden(key)).map(([name]) => name);
}

// Shop and warehouse work of every day: the order wall (its product sheet and Checkout are in the same file), the warehouse,
// source and refill queue, displays, stock, barcodes and labels, the till's slip; and New Arrivals, a tile on Junid's Home.
const DAILY = new Set(["AssistantView", "WarehouseView", "BlackFridayScreen", "SourceView", "DisplayChecks", "StockView", "BarcodeCatalog", "StockLocator",
  "HealthView", "MissingProductsScreen", "StockAuditView", "DisplayRegistrationView", "PriceLabels", "CardReconScreen", "CardSlipScreen", "DuplicatesHome", "StockHoldRelease"]);
/** Of a person's list, the ones fetched straight after the first screen is drawn. The rest waits for quiet moments. */
export const dailyOf = (names) => names.filter((n) => DAILY.has(n));
