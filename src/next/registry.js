// ─── EVERY SCREEN OF THE NEW APP (S145-REDESIGN) ─────────────────────────────
// key → its name, the job in one sentence, and where that job is in the app
// staff use today. `card` is the key of today's home card: the SAME permission
// check decides both (engine/home.jsx). `role` / `hash` open it in the old app.
// `answers`: an address inside the old screen (not one of its own) that also brings
// the person here; never used to open the old app, whose card opens it by role alone.
// A key with no screen yet shows the "not built yet" page with that link.
const s = (title, job, card, where) => ({ title, job, card, ...where });
const A = { role: "assistant" }, W = { role: "warehouse" }, WT = (tab) => ({ role: "warehouse", tab }), SRC = { role: "source" }, ST = { role: "stock" }, AD = { role: "admin" };
export const SCREENS = {
  "shop.home": s("Shop", "Checks and slips for this shop.", null, {}),
  "shop.browse": s("Order", "Take a customer's order.", "assistant", A),
  "shop.refill.tracking": s("Refill Requests", "See what happened to the refill requests this shop sent.", "assistant", A),
  "shop.label": s("Find by Label", "Photograph a tongue label to find the shoe.", "assistant", A),
  "shop.stock": s("Shop Stock", "See what this shop holds.", "assistant", A),
  "shop.checks": s("Display Checks", "Check that each display is out and complete.", "display_checks", { role: "display_checks" }),
  "shop.cardslip": s("Card Slip", "Send today's card slip for your till.", "card_slip", { role: "card_slip" }),
  "shop.retag": s("Sale Re-tag List", "The pairs this shop must re-tag for the sale.", "assistant", { hash: "#bf-sale-list" }),
  "shop.pick": s("Shop", "Which shop this device orders for.", "assistant", A),
  "shop.settings": s("Shop Settings", "How ordering works on this device.", "assistant", A),
  "orders.home": s("Orders", "Everything that happens to an order after it is placed.", null, {}),
  "orders.hub": s("Hub", "One hub's work.", "warehouse", W),
  "orders.queue": s("Order Queue", "Send the orders the shops are waiting for.", "warehouse", WT("queue")),
  "orders.detail": s("Order", "One order.", "warehouse", W),
  "orders.refills": s("Clothing Refills", "Send clothing the shops need.", "warehouse", WT("clothing")),
  "orders.display": s("Display Refills", "Replace the pairs taken off a display.", "warehouse", WT("refills")),
  "orders.layby": s("Layby", "Receive layby parcels and find missing ones.", "warehouse", WT("layby")),
  "orders.pulls": s("Marathon Pulls", "Pairs Hub 3 must send to Marathon.", "warehouse", WT("marathon")),
  "orders.concrete": s("Concrete Requests", "Pairs Concrete asked this hub for.", "warehouse", WT("concrete")),
  "orders.track": s("Track an Order", "Where a customer's order is now.", "customer", { role: "customer" }),
  "orders.returns": s("Returns", "Items that came back.", "returns", { role: "returns" }),
  "orders.online": s("Website Orders", "Orders from the website that need someone.", "online_orders", { hash: "#admin/online-orders" }),
  "orders.tv": s("Customer TV", "The screen customers watch in the shop. It stays as it is.", "display", { role: "display" }),
  "orders.settings": s("Orders Settings", "This device's hub, slips and alerts.", null, {}),
  "stock.home": s("Stock", "Where stock is, and moving it.", null, {}),
  "stock.locator": s("Stock Locator", "Find any product in every location.", "stock_locator", { role: "stock_locator" }),
  "stock.restock": s("Restock", "Send stock from Central to the hubs and shops that need it.", "source", SRC),
  "stock.restock.history": s("Refill History", "What was asked for and what was sent, by day.", "source", { ...SRC, tab: "refillhistory" }),
  "stock.transfer": s("Transfer", "Move stock from one place to another by scanning.", "stock", { ...ST, tab: "transfer" }),
  "stock.transit": s("In Transit", "Transfers on the road, and any that got stuck.", "stock", { ...ST, tab: "intransit" }),
  "stock.excess": s("Excess Stock", "Move what a place has too much of.", "stock_admin", { ...ST, tab: "excess" }),
  "stock.shipment": s("Shipment Release", "Send out shipments that are being held.", "stock_hold", { role: "stock_hold" }),
  "stock.count": s("Hub Count", "Count a hub's sneakers.", "hub_count", { role: "hub_sneaker_count" }),
  "stock.count.session": s("Stock Take", "Count one place.", "stock_admin", { ...ST, tab: "count" }),
  "stock.count.review": s("Counted Stock", "Look at the differences and post them.", "stock_admin", { ...ST, tab: "recount" }),
  "stock.audit": s("Stock Audit", "Out of stock checks and the audit list.", "stock_audit", { role: "stock_audit" }),
  "stock.setqty": s("Set Quantity", "Correct how many are really there.", "stock", { ...ST, tab: "setqty", also: "adjust" }),
  "stock.displays": s("Display Registration", "Record which pair stands on each display.", "display_registration", { role: "display_registration" }),
  "stock.displays.records": s("Display Records", "Records that the shop floor contradicts.", "stock_admin", { ...ST, tab: "displayrecs" }),
  "stock.duplicates": s("Duplicates", "Two records of the same product.", "stock_admin", { ...ST, tab: "duplicates" }),
  "stock.barcodes": s("Barcodes", "Print product barcodes.", "barcodes", { role: "barcodes" }),
  "stock.labels": s("Price Labels", "Print name and price labels.", "price_labels", { role: "price_labels" }),
  "stock.health": s("Inventory Health", "The refill engine and anything unusual.", "health", { role: "health" }),
  "stock.missing": s("Missing Products", "At Central but not in the shops.", "missing_products", { role: "missing_products" }),
  "stock.attention": s("Attention", "Low stock, too much stock, and lines that do not move.", "attention", { role: "attention" }),
  "stock.totals": s("Total Stock", "One total for each product.", "total_stock", { role: "total_stock" }),
  "stock.movements": s("Movement History", "Every time stock moved.", "stock", { ...ST, tab: "history" }),
  "stock.settings": s("Stock Settings", "Engine policy and printers.", "engine_policy", { role: "engine_policy" }),
  "products.home": s("Products", "The catalogue: names, sizes, prices, photos.", null, {}),
  "products.list": s("All Products", "Find and change a product.", "admin", { ...AD, tab: "products" }),
  "products.add": s("Add Product", "Put a new product in, with its photos and stock.", "admin", { ...AD, tab: "products" }),
  "products.prices": s("Missing Prices", "Products that still need a price.", "admin", { ...AD, tab: "missing-prices" }),
  "products.categories": s("Categories", "Sort products that have no category.", "admin", { ...AD, tab: "review-categories" }),
  "products.pricing": s("Bulk Pricing", "Change many prices at once.", "admin", { ...AD, tab: "bulk-pricing" }),
  "products.specials": s("Specials", "Prices that start and end on a date.", "admin", { ...AD, tab: "specials" }),
  "products.marketing": s("Marketing Lists", "Products picked for advertising and display.", "marketing", { role: "marketing" }),
  "products.photos": s("AI Studio", "Make and approve product photos and names.", "ai_studio", { role: "ai_studio" }),
  "products.photos.replace": s("Photo Replacement", "Re-photograph new products.", "photo_replacement", { hash: "#photo-replacement" }),
  "products.arrivals": s("New Arrivals", "New uploads waiting for approval.", "new_arrivals", { hash: "#new-arrivals" }),
  "products.publish": s("Online Shop", "Clean names, set condition, publish.", "shopify_publish", { role: "shopify_publish", answers: "#shopify" }),
  "products.concrete": s("Concrete Products", "Mark clothing that belongs to Concrete only.", "concrete_products", { hash: "#concrete-products" }),
  "products.bf": s("Black Friday", "Price groups, approval and WhatsApp.", "black_friday", { hash: "#black-friday" }),
  "products.bf.candidates": s("Sale Candidates", "Slow stock that could go on sale.", "bf_candidates", { hash: "#bf-candidates" }),
  "products.settings": s("Product Settings", "Categories, sizes and house styles.", "admin", { ...AD, tab: "taxonomy" }),
  "products.settings.styles": s("House Styles", "The look of studio photos.", "black_friday", { hash: "#house-styles" }),
  "you.home": s("You", "Your account and this device.", null, {}),
  // The same list as shop.retag, for someone with no Shop area: today any signed-in person may open its link.
  "you.retag": s("Sale Re-tag List", "The pairs a shop must re-tag for the sale.", null, { hash: "#bf-sale-list" }),
  "you.account": s("Account", "Who is signed in, and what you can open.", null, {}),
  "you.device": s("This Device", "Alerts, printer and offline copy.", null, {}),
  "you.insights": s("Insights", "How the business is doing.", "insights", { role: "insights" }),
  "you.customers": s("Customers", "The customer list and messages to them.", "customers", { role: "customers_db" }),
  "you.broadcast": s("Group Broadcast", "Send to the WhatsApp groups.", "broadcast", { role: "broadcast_groups" }),
  "you.social": s("Social", "Posts, styles and making new ones.", "social", { role: "social" }),
  "you.cards": s("Card Machines", "Capture batch slips and see the difference.", "card_recon", { role: "card_recon" }),
  "you.cost": s("Cost Watch", "What the database costs, and who is spending it.", "cost_watch", { hash: "#admin/cost" }),
  "you.team": s("Team", "Staff accounts and what each person may do.", "user_mgmt", { hash: "#admin/users" }),
  "you.devices": s("Device Codes", "Which phone belongs to whom.", "device_codes", { hash: "#admin/devices" }),
  "you.alerts": s("Order Alerts", "Who is alerted, and for which hub.", "push_alerts", { hash: "#admin/notifications" }),
  "you.network": s("Network", "Shops, hubs and which one supplies which.", "network", { hash: "#admin/network" }),
  "you.shipping": s("Shipping", "Courier parcel sizes and boxes.", "shipping", { hash: "#admin/shipping" }),
  "you.mirror": s("Offline Copies", "Every device's offline copy.", "mirror_fleet", { hash: "#admin/mirror" }),
  "you.screens": s("TV Ads", "What plays over the shop screens, and when.", "tv_ad", { role: "tv_ad" }),
};
export const AREAS = [
  { key: "shop", label: "Shop", icon: "bag", root: "shop.browse" },
  { key: "orders", label: "Orders", icon: "tray", root: "orders.home" },
  { key: "stock", label: "Stock", icon: "stack", root: "stock.home" },
  { key: "products", label: "Products", icon: "tag", root: "products.home" },
  { key: "you", label: "You", icon: "person", root: "you.home" },
];
export const areaOf = (key) => key.split(".")[0];

/** The app staff use today. On the preview it is /old.html; on a test build it is the plain address. */
export const oldAppPath = () => (/\/new\.html$/.test(window.location.pathname) ? "/" : "/old.html");
/** Where today's app remembers which part of a screen was open. */
export const tabKey = (role) => (role === "admin" ? "marathon_admin_section" : `tabState:${role}`);
/** Asked before every way out to today's app; the frame sets it (App.jsx): not while a cart or an order on its way would be lost. */
let mayGo = () => true;
export const setExitGuard = (f) => { mayGo = f; };
/** hash: a longer address that brought the person here, passed on as it was. */
export function openOldApp(key, hash) {
  if (!mayGo()) return;
  const x = SCREENS[key] || {};
  try { if (x.role) localStorage.setItem("marathon_role", x.role); else localStorage.removeItem("marathon_role"); if (x.tab) localStorage.setItem(tabKey(x.role), x.tab); } catch { /* no storage: it opens on its home */ }
  window.location.assign(oldAppPath() + (hash || x.hash || ""));
}
