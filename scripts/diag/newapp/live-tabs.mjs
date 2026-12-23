// ─── EVERY TAB OF TODAY'S APP → WHERE IT IS IN THE NEW ONE (S145-REDESIGN) ────
// Used by map.mjs (the capability map) and tabs.mjs (the check that opens each one).
// The list of tabs itself is S152's, made from the live code; this file only says where each one went.
//   at    the new app's screen (src/next/registry.js)       cap  its line in the capability map
//   press what to press in today's app, once its screen is open, to come to this tab (" *": more words may follow)
//   own   the new screen is for this one tab: its button must open today's app ON it, whatever tab that device had open last
//   gone  not on the live app: why. Settled from commit 340fe2d7.
import { SCREENS } from "../../../src/next/registry.js";
import fs from "node:fs";
export const LIVE_TABS = new URL("../../../docs/newapp/live-tabs.tsv", import.meta.url);
export function liveLines(file = LIVE_TABS) {
  const rows = fs.readFileSync(file, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).slice(1);
  return rows.map((l) => { const [role, tab, sub, when, where] = l.split("\t"); return { role, tab, sub, when, where }; });
}
export const PLACE = {};
const at = (key, cap, more = {}) => ({ at: key, cap, ...more });
/** One old screen: its own line, then its sub-tabs as [name in the list, capability id, label in today's app or list of presses, more]. */
const tab = (name, key, cap, subs = [], more = {}) => { PLACE[`${name}|-`] = at(key, cap, more); for (const [sub, id, press, own] of subs) PLACE[`${name}|${sub}`] = at(key, id, { press: press ? [].concat(press) : [sub], ...own }); };

tab("Store Assistant", "shop.browse", "A057", [["Sneaker order", "A057", "Sneakers"], ["Clothing order", "A057", "Clothing"]]);
tab("Display Checks", "shop.checks", "C254", [["Today", "C252"], ["Availability", "C243"], ["Analytics", "C242"], ["Settings", "C250"]]);
tab("Card Slip", "shop.cardslip", "C227");
tab("Track Order", "orders.track", "A089"); tab("TV Display", "orders.tv", "A156"); tab("Online Orders", "orders.online", "A148");

tab("Warehouse", "orders.home", "A070");
const HUB = { "Order Queue": ["orders.queue", "A076"], "CR Orders": ["orders.refills", "A084"], "Display Refills": ["orders.display", "A082"], Layby: ["orders.layby", "A081"], Concrete: ["orders.concrete", "A080"], Marathon: ["orders.pulls", "A079"] };
for (const [hub, names] of [[1, ["Order Queue", "Display Refills", "Layby", "Concrete"]], [2, ["Order Queue", "CR Orders", "Display Refills", "Layby", "Concrete"]], [3, ["Order Queue", "CR Orders", "Display Refills", "Layby", "Marathon"]]])
  for (const n of names) PLACE[`Warehouse|Hub ${hub} > ${n}`] = at(HUB[n][0], HUB[n][1], { hub: `hub${hub}`, press: [n], own: true });
PLACE["Warehouse|CR Orders > Open"] = at("orders.refills", "A084", { hub: "hub2", press: ["CR Orders", "Open ("] });
PLACE["Warehouse|CR Orders > History"] = at("orders.refills", "A086", { hub: "hub2", press: ["CR Orders", "History ("] });
PLACE["Warehouse|Hub 3 > Marathon > Hub 1"] = at("orders.pulls", "T006", { hub: "hub3", press: ["Marathon", "Hub 1"] });
PLACE["Warehouse|Hub 3 > Marathon > Hub 2"] = at("orders.pulls", "T007", { hub: "hub3", press: ["Marathon", "Hub 2"] });
const NO_STOCKROOM = "Not on the live app: Concrete Stockroom is not a location any more (REMOVED_LOCATION_IDS, src/utils/networkRegistry.js:137). Concrete's hub is Hub 3.";
["Order Queue", "CR Orders", "Display Refills", "Layby"].forEach((n, i) => { PLACE[`Warehouse|Concrete Stockroom > ${n}`] = at(HUB[n][0], `T00${i + 1}`, { gone: NO_STOCKROOM }); });
PLACE["Warehouse|Trial hub C > Order Queue"] = at("orders.queue", "T005", { hub: "hubC", saved: true, press: ["Order Queue"] });   // no picker offers Hub C; a device already on it keeps it

tab("Source", "stock.restock", "A102", [["Hub 1 Refill", "A103"], ["Hub 2 Refill", "A103"], ["Hub 3 Refill", "A103"], ["Pine", "C363"], ["Concrete (stockroom / shop tabs)", "C363", "Concrete"],
  ["line switch > Sneakers", "A103", ["Hub 2 Refill", "Sneakers"]], ["line switch > Clothing", "A103", ["Hub 2 Refill", "Clothing"]]]);
PLACE["Source|Other shop tabs from the registry"] = at("stock.restock", "T008", { gone: "Not on the live app today: every other shop (Marathon PE, Trophy) is in SOURCE_TABS_REMOVED (src/utils/sectionRouting.js:301). A shop added to the registry later gets a tab by itself." });
PLACE["Source|Clothing Sold view"] = at("stock.restock.sold", "A096", { gone: "Not on the live app: ClothingSoldView (src/App.jsx:18114) is in the code but no screen draws it." });
const history = (sub, press, more = {}) => { PLACE[`Source|Refill History${sub ? ` > ${sub}` : ""}`] = at("stock.restock.history", sub ? "C150" : "A105", { press: ["Refill History", ...(press ? [press] : [])], own: true, ...more }); };
history("", null); history("requested", "Open"); history("queued", "Queued"); history("fulfilled", "Refilled"); history("rejected", "Rejected"); history("withdrawn", "No longer needed"); history("parked", "Parked");
history("display_in (only when counted)", "Display → hub", { counted: true }); history("display_out (only when counted)", "Sent out", { counted: true });

const OWN = { own: true };
PLACE["Stock|-"] = at("stock.home", "C161");
for (const [name, key, cap] of [["Transfer", "stock.transfer", "C164"], ["In Transit", "stock.transit", "C101"], ["Set Qty", "stock.setqty", "C154"], ["History", "stock.movements", "C130"], ["Move Excess", "stock.excess", "C129"]]) PLACE[`Stock|${name}`] = at(key, cap, { press: [name], ...OWN });
PLACE["Stock|Adjust"] = at("stock.setqty", "C001", { press: ["Adjust"] });   // its home is Set Quantity; the tab is beside it
const none = (cap, why) => ({ at: null, cap, why });
// Admin tabs with no row yet: checked like the others from the day the registry has them.
for (const [name, key, cap, why] of [["Count", "stock.count.session", "C020", " (Hub Count opens another screen, Hub Stock Cleanup)"], ["Counted", "stock.count.review", "C021", ""], ["Duplicates", "stock.duplicates", "C035", ""], ["Display Records", "stock.displays.records", "C027", " (Display Registration opens the wall, not the records)"]])
  PLACE[`Stock|${name}`] = SCREENS[key] ? at(key, cap, { press: [name], ...OWN }) : none(cap, `no row for it in the new app${why}`);
tab("Stock Locator", "stock.locator", "C341"); tab("Barcodes", "stock.barcodes", "C014"); tab("Price Labels", "stock.labels", "C144");
tab("Stock Audit", "stock.audit", "C156", [["Out of Stock", "C156"], ["Audit", "C156"]]);
tab("Hub Count & Displays (home card)", "stock.count", "C095"); for (const [n, c] of [["Register", "C084"], ["Count", "C085"], ["Leftovers", "C086"]]) PLACE[`Hub Count & Displays|${n}`] = at("stock.count", c, { press: ["Hub count & displays", "Hub 1", n] });
tab("Shipment Release (home card)", "stock.shipment", "C159"); tab("Display Registration (home card)", "stock.displays", "C029");
tab("Inventory Health", "stock.health", "C055"); tab("Missing Products", "stock.missing", "C122", [["Sneakers", "C122"], ["Clothing", "C122"]]);
tab("Attention", "stock.attention", "C006", [["Low Stock", "C006"], ["Overstock", "C006"], ["Dead Stock", "C006"]]);
tab("Total Stock", "stock.totals", "C131"); tab("Engine Policy", "stock.settings", "C038", [["Categories", "C038"], ["Seating", "C039"], ["Arming", "C040"]]);

tab("Admin", "products.home", "A031");
for (const [name, key, cap, press, own] of [["Products", "products.list", "A033", "Products", true], ["All products", "products.list", "A032", "All products"], ["Assign Categories", "products.categories", "C186", "Assign"], ["Categories", "products.categories", "A019", "Categories", true],
  ["Missing Prices", "products.prices", "A021", "Missing Prices", true], ["Bulk Pricing", "products.pricing", "C191", "Pricing", true], ["Specials", "products.specials", "C211", "Specials", true], ["Taxonomy", "products.settings", "C222", "Taxonomy", true]]) PLACE[`Admin|${name}`] = at(key, cap, { press: [press], own });
PLACE["Admin|Taxonomy > Size runs"] = at("products.settings", "C222", { press: ["Taxonomy", "Size runs"], own: true });
PLACE["Admin|Taxonomy > Categories"] = at("products.settings", "C220", { press: ["Taxonomy", "Categories"], own: true, last: true });
PLACE["Admin|Brand Check"] = at("products.concrete", "C298", { gone: "Not on the live app: BRAND_CHECK_TAB is false (src/config/temporaryCards.js)." });
tab("AI Studio", "products.photos", "A027", [["Photo Studio", "A014"], ["Style Kit", "A018"], ["Name Cleanup", "A025"], ["Reorder", "A029"], ["Spend", "A028"]]);
tab("Photo Replacement", "products.photos.replace", "C311"); tab("New Arrivals", "products.arrivals", "C307", [["New", "C307"], ["Approved", "C307"], ["Done", "C307"]]);
tab("Shopify Publishing", "products.publish", "C328", [["Marathon", "C327"], ["Concrete", "C327"]]); tab("Marketing", "products.marketing", "C113", [["Marketing", "C113", "Marketing *"], ["Display", "C113", "Display *"]]);
tab("Concrete Products", "products.concrete", "C301"); tab("Black Friday", "products.bf", "C286", [["New arrivals", "C286", "New Arrivals ("], ["Review", "C286", "To review ("], ["Approved", "C286", "Approved ("], ["Posted", "C286", "Posted ("]]);
tab("BF Candidates", "products.bf.candidates", "C282", [["Clothing", "C282", "Clothing ("], ["Sneakers", "C282", "Sneakers ("], ["On sale", "C282", "On sale ("]]);

tab("Internal Insights", "you.insights", "A123", [["Overview", "A112"], ["Sales Summary", "A120"], ["Product Search", "A113"], ["Out of Stock", "A114"], ["Size Popularity", "A115"], ["Busiest Times", "A116"], ["Returns", "A117"], ["Clothing Refills", "A118"], ["Stock Depleted", "A119"], ["AI Reorder", "A121"]]);
tab("Customers", "you.customers", "A006", [["Insights", "A007"], ["Customer List", "A009"], ["Broadcast", "A010"]]); tab("Group Broadcast", "you.broadcast", "A130");
tab("Social", "you.social", "C336", [["Queue", "C338"], ["Album", "C332"], ["Style library", "C340"], ["Generate", "C333"], ["Policy", "C334"]]);
tab("User Management", "you.team", "C274"); tab("Order Alerts", "you.alerts", "C359"); tab("Cost Watch", "you.cost", "C196"); tab("Mirror Fleet", "you.mirror", "C201"); tab("Shipping", "you.shipping", "C208"); tab("Network", "you.network", "C202");
tab("Device Codes", "you.devices", "C349"); tab("Card Recon", "you.cards", "C223"); tab("TV Ad", "you.screens", "C268");
