// MADE-UP DATA for the redesign QA build and its screenshots. No real customer, phone, PIN or staff member.
import { JUNID_EMAIL } from "../../../src/config/superAdmins.js";
import { photo } from "./photos.js";
import { addMore, moreAnswer, typedCode, saveIssues, boxAnswer } from "./more.js";
import { policyAnswer } from "./policy.js";
import { TAXONOMY_SEED } from "../../../src/utils/productTaxonomy.js";
import { ROLE_DEFAULT_PERMS, permFlagsFor } from "../../../src/components/permissionCatalog.js";
import { SEED_REGISTRY } from "../../../src/utils/networkRegistry.js";

export const PROFILES = {
  super: { uid: "qa-super", email: JUNID_EMAIL, displayName: "Owner" },
  assistant: { uid: "qa-assistant", email: "thandi@example.invalid" },
  warehouse: { uid: "qa-warehouse", email: "sipho@example.invalid" },
  tv: { uid: "qa-tv", email: null, anonymous: true },
  // One per kind of account in the tab check (scripts/diag/newapp/tabs.mjs): the PIN presets, then the same with every condition met.
  ...Object.fromEntries(["admin", "admin-plus", "hubstaff", "hubstaff-plus", "shopstaff", "shopstaff-plus", "grants", "checksonly"].map((k) => [k, { uid: `qa-${k}`, email: `${k}@example.invalid` }])),
  none: null,
};

// ── clock: every date is relative to now; "today" never slips into yesterday (SA = UTC+2) ──
const NOW = Date.now();
const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, SA = 2 * HOUR;
const saMidnight = Math.floor((NOW + SA) / DAY) * DAY - SA;
const saDate = (ms) => new Date(ms + SA).toISOString().slice(0, 10);
const iso = (ms) => new Date(ms).toISOString();
const today = (minsAgo) => Math.max(saMidnight + 1000 + Math.max(0, 900 - minsAgo) * 100, NOW - minsAgo * MIN);
const daysAgo = (d, mins = 0) => saMidnight - d * DAY + 9 * HOUR + (mins % 540) * MIN;
const PUSH = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
let seq = 0;
const pushId = (ms) => { let n = Math.floor(ms), o = ""; for (let i = 0; i < 8; i++) { o = PUSH[n % 64] + o; n = Math.floor(n / 64); } return o + "qa" + String(++seq).padStart(10, "0"); };
let rnd = 7; const rand = (n) => (rnd = (rnd * 16807) % 2147483647) % n;
const pick = (a) => a[rand(a.length)];
const phone = (i) => String(i).padStart(10, "0");
const PEOPLE = ["Thandi M.", "Sipho K.", "Lerato N.", "Bongani D.", "Aisha P.", "Kagiso T.", "Naledi R.", "Musa Z.", "Precious V.", "Devan S.", "Zanele H.", "Yusuf A.", "Nomsa G.", "Peter L.", "Ayanda B.", "Fatima E.", "Sizwe C.", "Megan W."];

// ── catalogue ──
const FOOT = ["3", "4", "5", "5.5", "6", "7", "8", "9", "10", "11"];
const APP = ["S", "M", "L", "XL", "XXL"];
const ONE = ["_"];
const CAT = {
  sneakers: ["Footwear", "Sneakers", "sneaker", FOOT, "sneaker", ["hub1"], 1199],
  "running-shoes": ["Footwear", "Sneakers", "sneaker", FOOT, "sneaker", ["hub1"], 999],
  boots: ["Footwear", "Boots", "sneaker", FOOT, "boot", ["hub1"], 1499],
  slides: ["Footwear", "Sandals & Slides", "sneaker", FOOT, "slide", ["hub1"], 399],
  "t-shirts": ["Clothing", "T-Shirts", "clothing", APP, "tee", ["hub2"], 299],
  hoodies: ["Clothing", "Hoodies & Sweatshirts", "clothing", APP, "hoodie", ["hub2"], 649],
  jackets: ["Clothing", "Jackets & Coats", "clothing", APP, "jacket", ["hub2"], 899],
  jeans: ["Clothing", "Jeans & Denim", "clothing", APP, "pants", ["hub2"], 599],
  shorts: ["Clothing", "Shorts & Vests", "clothing", APP, "shorts", ["hub2"], 349],
  "caps-beanies": ["Clothing", "Caps & Hats", "clothing", ONE, "cap", ["hub2"], 249],
  bags: ["Accessories", "Bags", "clothing", ONE, "bag", ["hub2"], 449],
  belts: ["Accessories", "Belts", "clothing", ONE, "belt", ["hub2"], 199],
  watches: ["Accessories", "Watches", "clothing", ONE, "watch", ["hub2"], 799],
  perfumes: ["Perfume", "Perfume", null, ONE, "perfume", ["hub2"], 549],
};
const NAMES = [
  ["sneakers", "Northpeak", "Court Classic White"], ["sneakers", "Northpeak", "Court Classic Black Gum"], ["sneakers", "Velo", "Airstride 90 Sail Orange"],
  ["sneakers", "Velo", "Airstride 90 Midnight Navy"], ["sneakers", "Kairo", "Dune Low Sand Olive"], ["sneakers", "Kairo", "Dune Low Triple Black"],
  ["sneakers", "Solstice", "Retro Runner Cream Green"], ["sneakers", "Solstice", "Retro Runner Grey Red"], ["sneakers", "Northpeak", "Heritage Mid Burgundy"],
  ["sneakers", "Velo", "Skyline Mesh Ice Blue"], ["sneakers", "Kairo", "Terrace Gum Sole Forest"],
  ["sneakers", "Northpeak", "Heritage Mid Anniversary Edition Vintage Sail / University Burgundy / Muslin with Extra Laces"],
  ["sneakers", "Solstice", "Cloudfoam Trainer Stone"], ["sneakers", "Velo", "Pulse Knit Volt"], ["sneakers", "Kairo", "Harbour Canvas Ecru"],
  ["running-shoes", "Velo", "Tempo Run 3 Coral"], ["running-shoes", "Velo", "Tempo Run 3 Graphite"], ["running-shoes", "Northpeak", "Distance Pro Navy"],
  ["boots", "Kairo", "Ridge Boot Tan"], ["boots", "Kairo", "Ridge Boot Black"], ["slides", "Solstice", "Poolside Slide Black"], ["slides", "Northpeak", "Recovery Slide Sand"],
  ["t-shirts", "Marathon Club", "Essential Tee White"], ["t-shirts", "Marathon Club", "Essential Tee Black"], ["t-shirts", "Northpeak", "Box Logo Tee Forest"],
  ["t-shirts", "Solstice", "Washed Graphic Tee Stone"], ["hoodies", "Marathon Club", "Heavyweight Hoodie Charcoal"], ["hoodies", "Kairo", "Pullover Hoodie Rust"],
  ["hoodies", "Velo", "Zip Fleece Navy"], ["jackets", "Northpeak", "Trail Shell Jacket Olive"], ["jackets", "Kairo", "Quilted Puffer Black"],
  ["jeans", "Solstice", "Straight Leg Denim Indigo"], ["jeans", "Kairo", "Cargo Pant Khaki"], ["shorts", "Velo", "Training Short Black"],
  ["caps-beanies", "Marathon Club", "Six Panel Cap Navy"], ["caps-beanies", "Northpeak", "Trucker Cap Cream"], ["caps-beanies", "Solstice", "Ribbed Beanie Rust"],
  ["caps-beanies", "Kairo", "Washed Dad Cap Olive"], ["bags", "Northpeak", "Everyday Backpack Black"], ["bags", "Solstice", "Crossbody Pouch Sand"],
  ["belts", "Kairo", "Leather Belt Brown"], ["watches", "Velo", "Field Watch Steel"],
  ["perfumes", "Atelier Nine", "Amber Oud 100ml"], ["perfumes", "Atelier Nine", "Cedar Rain 50ml"], ["perfumes", "Maison Lune", "Night Bloom 100ml"],
  ["perfumes", "Maison Lune", "Citrus Salt 75ml"], ["sneakers", "Solstice", "Sample Pair No Photo Yet"], ["t-shirts", "Velo", "Run Club Tee Volt"],
];
const PRODUCTS = NAMES.map(([cat, brand, name], i) => {
  const [category, subcategory, productType, sizes, shape, hubs, price] = CAT[cat];
  const id = `p${String(1700000000000 + (NAMES.length - i) * 911)}`;
  const full = `${brand} ${name}`;
  const retail = price + (i % 4) * 100;
  const noPhoto = name.includes("No Photo");
  const p = {
    id, name: full, brand, category, subcategory, categoryKey: cat, sizes: [...sizes], hubs, sku: String(1001 + i), barcode: String(20000 + i).padStart(8, "0"),
    photo: "", photoUrl: noPhoto ? null : photo(shape, i), retailPrice: retail, stockPrice: Math.round(retail * 0.46),
    styleCode: category === "Footwear" ? `QA${1000 + i}-${String(100 + (i % 7))}` : null,
    createdAt: iso(daysAgo(i < 8 ? i % 4 : 10 + i)), photoUpdatedAt: daysAgo(i < 8 ? i % 4 : 10 + i),
    ...(productType ? { productType } : {}),
  };
  if (!p.styleCode) delete p.styleCode;
  if (i === 3 || i === 24) p.retailPrice = null;
  if (i === 9 || i === 40) delete p.stockPrice;
  return p;
});
const SHOES = PRODUCTS.filter((p) => p.category === "Footwear");
const CLOTHES = PRODUCTS.filter((p) => p.category !== "Footwear");
const enc = (s) => String(s).replace(/\./g, "_");

// ── stock ──
const SHOPS = ["marathon-pe", "trophy", "marathon-pine", "concrete"];
const LOCS = ["central", "hub1", "hub2", "hub3", ...SHOPS];
function buildStock(requests) {
  const stock = Object.fromEntries(LOCS.map((l) => [l, {}]));
  PRODUCTS.forEach((p, i) => {
    const shoe = p.category === "Footwear";
    for (const loc of LOCS) {
      if (shoe && loc === "hub2" && i % 3) continue;
      if (!shoe && loc === "hub1") continue;
      if (loc === "concrete" && i % 2) continue;
      if (i === 46 && loc !== "central") continue;              // received, not yet distributed
      const base = loc === "central" ? 18 : loc.startsWith("hub") ? 7 : 3;
      const cells = {};
      p.sizes.forEach((s, k) => {
        let q = (i * 7 + k * 3 + loc.length * 5) % (base + 1);
        if (i === 0 && loc === "central") q = 240 + k * 17;      // large counts
        if (i === 34 && loc === "central") q = 12480;
        if ((i + k) % 11 === 0) q = 0;
        if (i === 5 && loc === "marathon-pe" && k === 4) q = -2; // negative: a warning case
        cells[enc(s)] = { qty: q, v: 3, mv: "seed", updatedAt: iso(today(30 + i)), updatedBy: "qa-warehouse" };
      });
      stock[loc][p.id] = cells;
    }
  });
  // in Central only (Missing Products) and nearly gone everywhere (Attention)
  for (const i of [4, 17, 24, 36]) for (const loc of LOCS) if (loc !== "central") delete stock[loc][PRODUCTS[i].id];
  for (const i of [21, 27, 41]) for (const loc of LOCS) for (const c of Object.values(stock[loc][PRODUCTS[i].id] || {})) c.qty = 0;
  [21, 27, 41].forEach((i, n) => { const c = Object.values(stock["marathon-pe"][PRODUCTS[i].id] || {})[0]; if (c) c.qty = n + 1; });
  // open asks are work only while the asking shelf is short
  for (const r of Object.values(requests)) if (r.status === "open") { const c = stock[r.requestingLocation]?.[r.productId]?.[enc(r.size)]; if (c) c.qty = 0; const src = stock[r.source]?.[r.productId]?.[enc(r.size)]; if (src && src.qty < r.qty) src.qty = r.qty + 6; }
  return stock;
}

// ── orders: every status, today and earlier ──
const HUB_OF = (p, shop) => (shop === "marathon-pine" || shop === "concrete" ? "hub3" : p.category === "Footwear" ? "hub1" : "hub2");
function buildOrders(log, returns, restock) {
  const orders = {};
  const add = (id, p, i, status, at, extra = {}) => {
    const shop = extra.destShop || (i % 5 === 4 ? "trophy" : "marathon-pe");
    const hub = HUB_OF(p, shop);
    const size = p.sizes[(i * 3 + 2) % p.sizes.length];
    const name = extra.customerName || PEOPLE[i % PEOPLE.length];
    const later = (m) => iso(Math.min(NOW - 30000, at + m * MIN));
    const o = {
      id, productId: p.id, productName: p.name, productPhoto: "", productPhotoUrl: p.photoUrl, size, sentSize: null, qty: 1,
      productType: p.productType || "clothing", customerName: name, customerPhone: phone((i % 18) + 1), hub, placedAtHub: hub,
      placedStore: hub === "hub3" ? "pine" : "central", destShop: shop, section: hub === "hub3" ? 1 : 2,
      requestDisplay: false, requestDisplayPartner: false, status, createdAt: iso(at), updatedAt: later(12),
      readyAt: status === "ready" || status === "collected" ? later(12) : null,
      outOfStockAt: status === "out_of_stock" ? later(9) : null,
      comingTomorrowAt: status === "coming_tomorrow" ? later(9) : null,
      collectedAt: status === "collected" ? later(34) : null,
      ...extra,
    };
    if (o.status === "ready" || o.status === "collected") o.sentSize = o.sentSize || o.size;
    orders[id] = o;
    const base = { productId: p.id, productName: p.name, productCategory: p.category, productType: o.productType, size: o.size, customerName: name, customerPhone: o.customerPhone, orderNumber: id, placedAtHub: hub, destShop: o.destShop, placedStore: o.placedStore, section: o.section, qty: o.qty };
    const push = (action, ts) => { log[pushId(Date.parse(ts))] = { ...base, action, timestamp: ts }; };
    push("placed", o.createdAt);
    if (o.readyAt) push("ready", o.readyAt);
    if (o.outOfStockAt) push("out_of_stock", o.outOfStockAt);
    if (o.comingTomorrowAt) push("coming_tomorrow", o.comingTomorrowAt);
    if (o.collectedAt) { push("collected", o.collectedAt); const d = saDate(at); (restock[d] = restock[d] || {})[pushId(at)] = { date: d, timestamp: o.collectedAt, productId: p.id, productName: p.name, photo: "", photoUrl: p.photoUrl, size: o.size, orderNumber: id, hub, placedAtHub: hub, destShop: o.destShop, qty: 1 }; }
  };
  const ST = ["incoming", "ready", "collected", "collected", "incoming", "out_of_stock", "ready", "coming_tomorrow", "collected", "incoming"];
  for (let i = 0; i < 56; i++) add(String(i + 1).padStart(3, "0"), SHOES[i % SHOES.length], i, ST[i % ST.length], today(600 - i * 10.5));
  for (let i = 0; i < 14; i++) add(String(60 + i).padStart(3, "0"), CLOTHES[i % CLOTHES.length], i + 3, ST[(i + 1) % ST.length], today(300 - i * 20), { productType: "clothing" });
  for (let i = 0; i < 10; i++) add("P" + String(i + 1).padStart(3, "0"), PRODUCTS[(i * 5) % 44], i + 2, ST[i % ST.length], today(280 - i * 24), { destShop: i % 3 === 2 ? "concrete" : "marathon-pine" });
  // customer collects 2+ items, and a long note-worthy name
  add("090", PRODUCTS[11], 11, "incoming", today(18), { customerName: "Nomvula-Khumalo-Vandermerwe J.", requestDisplayPartner: true });
  add("091", PRODUCTS[11], 12, "ready", today(25), { customerName: "Thandi M." });
  for (let i = 0; i < 4; i++) add(String(40 + i + 80).padStart(3, "0"), SHOES[i + 3], i, "ready", today(14 + i), { readyAt: iso(NOW - (1 + i) * MIN * 0.5) });
  // clothing shop refills (CR)
  for (let i = 0; i < 16; i++) {
    const p = CLOTHES[(i * 3) % CLOTHES.length]; const st = i < 9 ? "incoming" : i < 13 ? "ready" : "out_of_stock";
    const at = today(400 - i * 22);
    add(`R${1 + (i >> 2)}-${1 + (i % 4)}`, p, i, i % 4 === 3 && i < 9 ? "incoming" : st, at, {
      customerName: "Shop Refill", customerPhone: null, productType: "clothing", qty: 1 + (i % 4), destShop: i % 6 === 5 ? "marathon-pine" : "marathon-pe",
      clothingRefillStatus: st === "ready" ? "refilled" : st === "out_of_stock" ? "out_of_stock" : null,
      clothingRefilledAt: st === "ready" ? iso(Math.min(NOW - 1000, at + 20 * MIN)) : null,
      clothingOutOfStockAt: st === "out_of_stock" ? iso(Math.min(NOW - 1000, at + 20 * MIN)) : null,
    });
  }
  // display refills: due now, done, shelf empty
  for (let i = 0; i < 8; i++) {
    const p = SHOES[(i * 2 + 1) % SHOES.length]; const at = today(200 - i * 14);
    add(String(100 + i).padStart(3, "0"), p, i + 5, "collected", at, {
      destShop: "marathon-pe", requestDisplayPartner: true, displayRefillScheduledAt: iso(NOW - (30 + i * 9) * MIN), displayRefillHub: "hub1",
      displayRefillStatus: i === 6 ? "refilled" : i === 7 ? "stockDepleted" : null,
      displayRefilledAt: i === 6 ? iso(NOW - 20 * MIN) : null, displayRefillStockDepletedAt: i === 7 ? iso(NOW - 40 * MIN) : null,
      displayRefilledBy: i === 6 ? "Sipho" : null, displayDivision: "marathon",
    });
  }
  // earlier days
  for (let d = 1; d <= 34; d++) {
    const n = d < 8 ? 14 : 5;
    for (let i = 0; i < n; i++) {
      const p = i % 4 === 3 ? CLOTHES[(d + i) % CLOTHES.length] : SHOES[(d * 2 + i * i) % SHOES.length];
      const st = i % 7 === 5 ? "out_of_stock" : "collected";
      const tmp = String(2000 + d * 20 + i);
      add(tmp, p, d + i, st, daysAgo(d, i * 41));
      if (d > 3) delete orders[tmp];                                    // old orders live on in the log only
      else if (i % 9 === 0) returns[pushId(daysAgo(d, i * 41 + 100))] = { timestamp: iso(daysAgo(d, i * 41 + 100)), date: saDate(daysAgo(d)), orderNumber: tmp, productId: p.id, productName: p.name, qty: 1, size: p.sizes[1 % p.sizes.length], ledgered: i % 2 === 0, customerName: PEOPLE[i % PEOPLE.length] };
    }
  }
  for (let i = 0; i < 7; i++) {
    const p = SHOES[(i * 3) % SHOES.length]; const t = today(40 + i * 35);
    returns[pushId(t)] = { timestamp: iso(t), date: saDate(t), orderNumber: String(3 + i).padStart(3, "0"), productId: p.id, productName: p.name, qty: 1, size: p.sizes[(i + 3) % p.sizes.length], ledgered: i !== 2, customerName: PEOPLE[i] };
  }
  return orders;
}

// ── refill requests (open + history) and transfers ──
function buildRefills() {
  const out = {};
  const dests = ["hub1", "hub2", "hub3", "marathon-pe", "hub1", "hub2"];
  for (let i = 0; i < 84; i++) {
    const to = dests[i % dests.length];
    const p = to === "hub1" ? SHOES[(i * 5) % SHOES.length] : to === "hub2" ? CLOTHES[(i * 3) % CLOTHES.length] : PRODUCTS[(i * 7) % 44];
    const size = p.sizes[(i * 3 + 1) % p.sizes.length];
    const done = i >= 60;
    const at = done ? daysAgo(1 + (i % 6), i * 31) : i % 4 === 0 ? today(60 + i * 3) : daysAgo(1 + (i % 3), i * 17);
    const id = pushId(at);
    out[id] = {
      productId: p.id, size, qty: i === 8 ? 36 : 1 + (i % 4), requestingLocation: to, source: to.startsWith("hub") ? "central" : to === "marathon-pe" ? "central" : "hub3",
      status: done ? (i % 5 === 0 ? "cancelled" : "fulfilled") : "open", createdAt: iso(at), origin: "engine",
      ...(done ? { resolvedAt: iso(Math.min(NOW - 5000, at + 3 * HOUR)), resolvedBy: "qa-warehouse", ...(i % 5 === 0 ? { cancelReason: "out_of_stock" } : { fulfilledBy: { movementId: "seed", qty: 1 + (i % 4) } }) } : {}),
    };
  }
  return out;
}
function buildTransfers() {
  const t = {};
  const mk = (i, from, to, status, mins, n, extra = {}) => {
    const lines = {};
    for (let k = 0; k < n; k++) { const p = (to === "hub1" ? SHOES : PRODUCTS)[(i * 7 + k) % (to === "hub1" ? SHOES : PRODUCTS).length]; lines[p.id] = { [enc(p.sizes[k % p.sizes.length])]: 1 + ((i + k) % 5), ...(p.sizes.length > 3 ? { [enc(p.sizes[(k + 2) % p.sizes.length])]: 2 } : {}) }; }
    t[`qa-transfer-${i}`] = { status, from, to, reason: "manual", createdAt: iso(NOW - mins * MIN), createdBy: "qa-warehouse", lines, ...extra };
  };
  mk(1, "central", "hub1", "dispatched", 45, 6); mk(2, "central", "hub2", "dispatched", 130, 4); mk(3, "central", "hub3", "dispatched", 1500, 12);
  mk(4, "central", "hub1", "received", 2900, 3, { receivedAt: iso(NOW - 2800 * MIN), receivedBy: "qa-warehouse" });
  return t;
}

// ── people ──
const preset = (key, stockRole, more) => ({ displayName: `Preset ${key}`, email: `${key}@example.invalid`, username: key, permissions: ROLE_DEFAULT_PERMS[{ admin: "admin", hubstaff: "warehouse", shopstaff: "store_assistant" }[key.split("-")[0]]], ...(stockRole ? { stockRole } : {}), ...more });
const GRANTS = ["display_checks", "display_manager", "shopify_publish", "card_recon", "photo_generation", "engine_policy"];
const USERS = {
  "qa-admin": preset("admin", "admin"), "qa-admin-plus": preset("admin-plus", "admin"),
  "qa-hubstaff": preset("hubstaff", "warehouse"), "qa-hubstaff-plus": preset("hubstaff-plus", "admin"),
  "qa-shopstaff": preset("shopstaff", null), "qa-shopstaff-plus": preset("shopstaff-plus", "admin"),
  "qa-grants": { displayName: "Extra Grants", email: "grants@example.invalid", username: "grants", destShop: "marathon-pe", permissions: GRANTS, permFlags: permFlagsFor(GRANTS), cardSlipTills: { "marathon-pe": { "till-1": true } } },
  // Only the display checks, nothing else (P02).
  "qa-checksonly": { displayName: "Checks Only", email: "checksonly@example.invalid", username: "checksonly", destShop: "marathon-pe", permissions: ["display_checks"], permFlags: permFlagsFor(["display_checks"]) },
  "qa-super": { displayName: "Owner", email: JUNID_EMAIL, username: "owner", stockRole: "admin", permissions: [] },
  "qa-assistant": { displayName: "Thandi M.", email: "thandi@example.invalid", username: "thandi", destShop: "marathon-pe", permissions: ["store_assistant", "place_orders"] },
  "qa-warehouse": { displayName: "Sipho K.", email: "sipho@example.invalid", username: "sipho", stockRole: "warehouse", permissions: ["warehouse", "source"] },
  "qa-u4": { displayName: "Lerato N.", email: "lerato@example.invalid", username: "lerato", destShop: "trophy", permissions: ["store_assistant", "place_orders", "display_checks"] },
  "qa-u5": { displayName: "Bongani D.", email: "bongani@example.invalid", username: "bongani", stockRole: "store", destShop: "marathon-pine", permissions: ["store_assistant", "stock_management", "barcode"] },
  "qa-u6": { displayName: "Aisha P.", email: "aisha@example.invalid", username: "aisha", stockRole: "admin", permissions: ["product_admin", "insights", "shopify_publish", "card_recon", "customer_data", "broadcast"] },
  "qa-u7": { displayName: "Kagiso Vandermerwe-Dlamini (weekend relief)", email: "kagiso.weekend.relief.counter@example.invalid", username: "kagiso_weekend_relief_counter", permissions: [] },
  "qa-u8": { displayName: "Naledi R.", email: "naledi@example.invalid", username: "naledi", stockRole: "warehouse", permissions: ["warehouse", "source", "stock_management", "stock_add"], sections: { 2: true } },
};
function buildCustomers() {
  const c = {};
  PEOPLE.forEach((name, i) => { const ph = phone(i + 1); c[ph] = { phone: ph, name, optedIn: i % 4 !== 3, customerCode: `MC${1000 + i}`, customerId: `qa-c${i}`, createdAt: iso(daysAgo(60 - i)), lastOrderAt: iso(daysAgo(i % 9)), orderCount: 1 + ((i * 7) % 23), email: i % 3 ? undefined : `customer${i}@example.invalid`, address: i % 2 ? "1 Example Street" : undefined }; });
  return c;
}

// ── everything else a screen reads ──
function buildExtras(orders, log, stock) {
  const sd = saDate(NOW), yd = saDate(NOW - DAY);
  const P = (i) => PRODUCTS[i % PRODUCTS.length];
  const size = (p, k) => p.sizes[k % p.sizes.length];
  const byPid = (n, f) => Object.fromEntries(Array.from({ length: n }, (_, i) => [P(i).id, f(i, P(i))]));

  // laybys
  const laybys = {}, laybyPulls = {};
  const LST = ["inTransitToStorage", "inTransitToStorage", "storedAtHub", "storedAtHub", "pullRequested", "pullRequested", "sentToStore", "collected", "rejected", "inTransitToStorage"];
  LST.forEach((status, i) => {
    const id = `qa-layby-${i}`, inv = `L-${String(45 + i).padStart(5, "0")}`, hub = i % 4 === 3 ? "hub2" : "hub1";
    const items = [P(i * 3), P(i * 3 + 1)].slice(0, 1 + (i % 2)).map((p, k) => ({ productId: p.id, name: p.name, productName: p.name, size: size(p, i + k), qty: 1, price: (p.retailPrice || 999) * 100, photoUrl: p.photoUrl }));
    const at = iso(NOW - (i * 7 + 2) * HOUR);
    laybys[id] = { laybyId: id, invoiceNo: inv, status, storageHub: hub, hub, originStore: i % 3 ? "marathon-pe" : "trophy", customerName: PEOPLE[i], customerPhone: phone(i + 1), createdBy: "Thandi M.", createdAt: at, itemCount: items.length, items, total: 189900, paid: 60000, balance: 129900, dueDate: iso(NOW + (20 - i * 4) * DAY), scanDeadline: iso(NOW + (i === 1 ? -5 : 20) * HOUR) };
    if (["pullRequested", "sentToStore", "rejected"].includes(status)) laybyPulls[`qa-pull-${i}`] = { laybyId: id, invoiceNo: inv, status: status === "pullRequested" ? "pending" : status === "sentToStore" ? "sentToStore" : "rejected", storageHub: hub, hub, fromHub: hub, toStore: "marathon-pe", store: "marathon-pe", requestedByStore: "marathon-pe", customerName: PEOPLE[i], customerPhone: phone(i + 1), items, itemCount: items.length, requestedAt: at, disposition: i === 5 ? "return_to_stock" : "collect", ...(status === "sentToStore" ? { sentAt: iso(NOW - HOUR) } : {}) };
  });

  // display slots, register rows, display checks
  const slots = {}, rows = {}, sent = {};
  ["marathon-pe", "trophy"].forEach((store, s) => {
    slots[store] = {}; rows[store] = {};
    SHOES.slice(s * 4, s * 4 + 14).forEach((p, i) => {
      const sz = size(p, i + 2), at = iso(NOW - (i + 1) * 9 * HOUR);
      slots[store][p.id] = { productId: p.id, productName: p.name, size: sz, sizeKey: enc(sz), bookedHub: "hub1", source: "send", at, by: "qa-warehouse", orderId: null, prevSize: null };
      const rowId = pushId(NOW - (i + 1) * 9 * HOUR);
      rows[store][p.id] = { [rowId]: { rowId, store, productId: p.id, productName: p.name, size: sz, sizeKey: enc(sz), bookedHub: "hub1", status: "open", openedAt: at, openedBy: "qa-warehouse", openedVia: "send", events: { a: { at, what: "sent", by: "qa-warehouse", detail: { size: sz } } } } };
    });
  });
  SHOES.slice(3, 9).forEach((p, i) => { sent[p.id] = { productId: p.id, productName: p.name, size: size(p, 3), sizeKey: enc(size(p, 3)), bookedHub: "hub1", orderId: String(i + 1), at: iso(NOW - i * HOUR) }; });

  const dcActive = {}, dcDay = {};
  for (let i = 0; i < 14; i++) {
    const p = CLOTHES[(i * 2) % CLOTHES.length], status = i < 8 ? "open" : i < 11 ? "held" : "completed", id = `qa-dc-${i}`, at = today(200 - i * 11);
    const rec = { id, checkId: id, dedupeKey: id, productId: p.id, productName: p.name, photoUrl: p.photoUrl, category: p.category, size: size(p, i), status, qty: 1, soldAt: iso(at), saleAt: iso(at), createdAt: at, openedAt: at, store: "marathon-pe", assigneeName: "Thandi M.", stockQty: status === "held" ? 0 : 4 };
    dcActive[id] = rec;
    if (status === "completed") dcDay[id] = { ...rec, completedAt: at + 20 * MIN, completedByName: "Lerato N.", result: i === 12 ? "no_stock" : "confirmed" };
  }
  for (let i = 0; i < 9; i++) { const p = CLOTHES[i + 8], id = `qa-dcd-${i}`; dcDay[id] = { id, checkId: id, productId: p.id, productName: p.name, photoUrl: p.photoUrl, size: size(p, i), status: "completed", createdAt: today(500 - i * 20), completedAt: today(460 - i * 20), completedByName: i % 2 ? "Thandi M." : "Lerato N.", result: i % 4 === 3 ? "no_stock" : "confirmed", store: "marathon-pe" }; }
  const dcSettings = Object.fromEntries(SHOPS.map((sh) => [sh, { enabled: sh !== "concrete", scope: null, config: { wakeDelayMinutes: 15, repeatWindowMinutes: 60, closeTime: "18:00" }, roster: { locked: false, days: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d, i) => [d, { uid: i % 2 ? "qa-u4" : "qa-assistant", name: i % 2 ? "Lerato N." : "Thandi M." }])) } }]));

  // stock movements
  const stock_movements = {};
  const MT = ["received", "transfer_out", "transfer_in", "sold", "adjustment", "return"];
  for (let i = 0; i < 70; i++) {
    const p = P(i % 9 ? i : 0), t = NOW - i * 47 * MIN, type = MT[i % MT.length];
    stock_movements[pushId(t)] = { type, productId: p.id, size: enc(size(p, i)), qty: 1 + (i % 6), from: type === "received" || type === "return" ? null : "central", to: type === "sold" || type === "transfer_out" ? null : "marathon-pe", ts: iso(t), actor: "qa-warehouse", actorRole: "warehouse", reason: type === "adjustment" ? "recount after delivery" : null, before: { "marathon-pe": 4 }, after: { "marathon-pe": 5 } };
  }

  // health
  const pidRows = (n, f) => Array.from({ length: n }, (_, i) => ({ pid: P(i * 3).id, loc: ["marathon-pe", "trophy", "hub2", "hub1"][i % 4], size: size(P(i * 3), i + 1), ...f(i) }));
  const ex = (n, f) => ({ count: n, items: pidRows(Math.min(n, 12), f) });
  const stock_exceptions = { latest: {
    at: iso(NOW - 25 * MIN), ts: iso(NOW - 25 * MIN),
    negativeCells: ex(3, () => ({ qty: -2 })), belowTarget: ex(128, () => ({ have: 1, keep: 3, deficit: 2 })), excess: ex(64, () => ({ have: 14, keep: 4, excess: 10 })),
    missingSizes: ex(21, (i) => ({ sizes: ["6", "7"], source: "central", units: 4 + i })), waitingForStock: ex(9, () => ({ hub: "hub2", upHas: 0, wanted: 3 })),
    awaitingSupplier: ex(6, () => ({ wanted: 4 })), awaitingUpstream: ex(4, () => ({ upstream: "central", upHas: 7, wanted: 3 })), failedRefills: ex(2, () => ({ error: "source cell empty" })),
    stuckRefills: ex(3, () => ({ ageHours: 52 })), recountNeeded: ex(5, () => ({ have: 0, hubHas: 2 })), shortfalls: ex(4, (i) => ({ uncovered: 1, sold: 3, events: 2, lastTs: iso(NOW - i * HOUR) })),
    noTarget: ex(17, () => ({ units: 6 })), unarmedFootwear: ex(3, () => ({ units: 8 })), unorderableFootwear: { count: 2, items: [{ pid: P(2).id, byLoc: { central: 14 } }, { pid: P(11).id, byLoc: { trophy: 3 } }] },
    footwearPolicyDrift: ex(1, () => ({ keep: 2 })), shortNotRequested: ex(7, (i) => ({ have: 0, keep: 2, hub: i % 2 ? "hub2" : "hub1", hubHas: 3 + i, upstream: "central", upHas: 12, reason: ["recount", "cooldown", "throttled", "awaiting_upstream"][i % 4] })), divisionPolicy: ex(2, () => ({ keep: 1 })), unintroduced: ex(11, () => ({ units: 9 })),
  }, strandedTransit: { at: iso(NOW - HOUR), count: 1, items: [{ transferId: "qa-transfer-3", from: "central", to: "hub3", ageHours: 25, units: 24 }] } };
  const runs = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [pushId(NOW - i * HOUR), { startedAt: iso(NOW - i * HOUR), finishedAt: iso(NOW - i * HOUR + 40000), counts: { intents: i === 3 ? 0 : 14 - i, shadow: 0, closes: 5 + i }, ...(i === 3 ? { error: "scan timed out reading stock" } : {}) }]));
  const open = {};
  Object.values(log).length;
  const refill_engine = { runs, open, retryState: Object.fromEntries(["marathon-pe", "trophy", "hub2"].map((dest, d) => [dest, Object.fromEntries(SHOES.slice(d * 3, d * 3 + 3).map((p, i) => [p.id, { [enc(size(p, i))]: { retryCount: 1 + i, nextRetryAt: NOW + (i + 2) * HOUR, source: dest === "hub2" ? "central" : "hub2" } }]))])),
    refusalWriteoffs: {}, refusalWriteoffDigestStatus: { status: "sent", at: NOW - 5 * HOUR, sentAt: iso(NOW - 5 * HOUR), date: yd },
    hub3Pull: { open: byPid(9, (i, p) => ({ pid: p.id, productId: p.id, size: size(p, i), qty: 1 + (i % 3), from: i % 2 ? "hub2" : "hub1", requestingLocation: i % 2 ? "hub2" : "hub1", status: "open", source: "hub3", createdAt: iso(today(90 + i)) })) },
    pineDesigner: { open: Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`qa-pd-${i}`, { productId: SHOES[i + 2].id, size: size(SHOES[i + 2], i), qty: 1 + (i % 2), source: "hub1", hub: "hub1", requestingLocation: "hub3", status: "open", createdAt: iso(today(120 + i)) }])) } };

  // source answers
  const restock_requests = { [sd]: Object.fromEntries(SHOES.slice(0, 4).map((p, i) => [p.id, { [enc(size(p, i))]: { response: i % 2 ? "out_of_stock" : "available", respondedOn: sd } }])) };

  // card recon
  const TERMS = [["67000001", "marathon-pe", "till-1", "absa", "email"], ["67000002", "marathon-pe", "till-2", "absa", "both"], ["67000003", "marathon-pe", "till-3", "standard-bank", "photo"], ["67000004", "trophy", "till-1", "absa", "email"], ["67000005", "trophy", "till-2", "absa", "typed"], ["67000006", "marathon-pine", "till-1", "standard-bank", "photo"]];
  const cardTerminals = Object.fromEntries(TERMS.map(([tid, storeId, tillId, bank, capture], i) => [tid, { tid, storeId, tillId, bank, capture, label: `${tillId.replace("till-", "Till ")}`, section: storeId === "marathon-pine" ? 1 : 2, reportSource: capture === "email" ? "email" : "photo", order: i }]));
  const intake = { a: { at: today(120), receivedAt: today(121), subject: "Banking Report for Batch 41 of Terminal 67000001", attachments: [{ tid: "67000001", outcome: "recorded", closedAt: today(125) }] }, b: { at: today(60), receivedAt: today(60), subject: "Banking Report for Batch 58 of Terminal 67000004", attachments: [{ tid: "67000004", outcome: "refused", reason: "Totals do not add up to the batch lines — R120.00 short." }] } };
  const paymentEvents = Object.fromEntries(TERMS.map(([, storeId, tillId], i) => [`pe${i}`, { at: today(200 - i * 9), method: "card", storeId, tillId, amount: 129900 + i * 5000 }]));

  // broadcast history, AI proposals, reorder plan, social, shopify
  const broadcastHistory = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [pushId(NOW - i * DAY), { timestamp: iso(NOW - i * DAY - HOUR), userEmail: "owner@example.invalid", groupCount: 2 + (i % 4), totalRecipients: 180 * (2 + (i % 4)), captionPreview: ["New arrivals just landed", "Weekend special on caps", "Back in stock: Court Classic", "Holiday trading hours"][i % 4], mediaCount: 1 + (i % 3), status: i === 3 ? "error" : "ok", broadcastId: `qa-b${i}`, durationMs: 42000 }]));
  const broadcasts = Object.fromEntries(Array.from({ length: 4 }, (_, i) => [pushId(NOW - i * 3 * DAY), { message: "New arrivals in store this week.", sentAt: iso(NOW - i * 3 * DAY), timestamp: iso(NOW - i * 3 * DAY), recipientCount: 12 + i, count: 12 + i, sentBy: "Owner" }]));
  const nameProposals = byPid(14, (i, p) => ({ id: p.id, current: p.name, name: p.name, suggested: `${p.name} — ${["Low Top", "Relaxed Fit", "Classic"][i % 3]}`, confidence: i < 8 ? 0.4 + i * 0.05 : 0.86 + (i - 8) * 0.01, category: p.category, status: i < 11 ? "pending" : "approved", photoUrl: p.photoUrl, createdAt: NOW - i * HOUR }));
  const photoProposals = byPid(8, (i, p) => ({ id: p.id, name: p.name, originalUrl: p.photoUrl, proposedUrl: PRODUCTS[(i + 2) % 40].photoUrl, style: "studio-dark", engine: "gemini", template: "sneaker", costUSD: 0.04, status: i < 6 ? "pending" : "approved", createdAt: NOW - i * HOUR, ...(i === 2 ? { qualityFlag: "soft focus" } : {}) }));
  const reorderPlan = { status: { state: "done", startedAt: NOW - 3 * DAY, finishedAt: NOW - 3 * DAY + 90000 }, latest: { generatedAt: NOW - 3 * DAY, plan: {
    summary: "Sneakers are selling ahead of cover; two clothing lines are slow.",
    recommendations: Array.from({ length: 12 }, (_, i) => ({ productName: P(i).name, productId: P(i).id, action: ["reorder", "review", "slow_mover", "skip"][i % 4], priority: ["high", "medium", "low"][i % 3], totalSuggested: 24 - i, suggestedSizes: { 7: 6, 8: 8 }, sizes: { 7: 6, 8: 8 }, reasoning: "Sold out twice in the last fortnight.", reason: "Sold out twice in the last fortnight." })),
    topSellers: Array.from({ length: 5 }, (_, i) => ({ productName: P(i).name, unitsSold: 40 - i * 6, note: "steady" })), sleepers: [{ productName: P(30).name, unitsSold: 1, note: "no movement" }], dataQualityNotes: ["Two products have no stock price."] } } };
  // The first two drafts can be approved. The third keeps the shop words ("in store"), so its Approve stays off (socialCore.js, SHOP_PHRASES).
  const social_posts = Object.fromEntries(["draft", "draft", "draft", "approved", "approved", "posted", "posted", "failed", "discarded", "sample"].map((status, i) => {
    const media = [0, 1, 2].slice(0, 1 + (i % 3)).map((k) => ({ url: PRODUCTS[i * 3 + k].photoUrl, type: "image" }));
    return [`qa-post-${i}`, { kind: ["single", "flatlay", "pairing", "new_arrivals", "outfit"][i % 5], status, caption: i < 2 ? "Fresh in this week. Clean lines, easy colours." : "Fresh in this week. Clean lines, easy colours. Come and see them in store.", media, products: [{ id: PRODUCTS[i * 3].id, name: PRODUCTS[i * 3].name }], platforms: { instagram: true, facebook: true, tiktok: i % 2 === 0 }, scheduledAt: NOW + (i - 4) * 5 * HOUR, createdAt: NOW - i * HOUR, updatedAt: NOW - i * HOUR, ...(status === "posted" || status === "failed" ? { results: { instagram: { state: status === "failed" ? "failed" : "posted", attempts: 1, at: NOW - i * HOUR, ...(status === "failed" ? { error: "Media upload rejected" } : {}) }, facebook: { state: "posted", attempts: 1 } } } : {}) }];
  }));
  const shopify_publish = byPid(30, (i, p) => {
    const state = ["live", "live", "blocked", "nominated", "draft", "awaiting", "awaiting", "awaiting"][i % 8];
    return { state, liveState: state === "live" ? "live" : null, cleanName: p.name.replace(/^\S+ /, ""), condition: "new", updatedAt: NOW - i * HOUR, nominatedAt: NOW - i * HOUR, ...(i % 8 === 6 ? { nameApprovedAt: NOW - HOUR } : {}), ...(state === "blocked" ? { blockedReason: "No photo good enough for the web" } : {}), ...(i % 8 === 5 ? { nameProposal: { name: `${p.name.replace(/^\S+ /, "")} Low`, confidence: "high", proposedAt: NOW - HOUR } } : {}) };
  });

  // insights rollup popular list, specials, attention lists, TV settings
  const specials = byPid(6, (i, p) => ({ name: p.name, photoUrl: p.photoUrl, startedByEmail: "owner@example.invalid", wasPrice: p.retailPrice || 999, price: Math.round((p.retailPrice || 999) * 0.8), startedAt: iso(NOW - (i + 1) * DAY), plannedEndAt: iso(NOW + 5 * DAY) }));
  const attention_lists = { marketing: { items: Object.fromEntries(PRODUCTS.slice(0, 9).map((p, i) => [p.id, { addedAt: NOW - i * HOUR, addedBy: "qa-super" }])) }, display: { items: Object.fromEntries(PRODUCTS.slice(20, 27).map((p, i) => [p.id, { addedAt: NOW - i * HOUR, addedBy: "qa-super" }])) } };
  // A picture inside the address (data:) is never drawn by src/utils/tvBackgrounds.js, so these are files of the app.
  const promoPhotos = Object.fromEntries([1, 2, 3].map((i) => [`ph${i}`, { url: "/icons/icon-512.png", path: `products/tv-backgrounds/ph${i}.jpg`, thumbUrl: "/icons/icon-192.png", thumbPath: `products/tv-backgrounds/ph${i}_thumb.jpg`, name: `Made-up wall ${i}`, order: i, enabled: i !== 3, uploadedAt: NOW - i * DAY, addedAt: NOW - i * DAY, addedBy: "qa-super" }]));

  // admin cards
  const push_assignments = { hub1: { "qa-warehouse": true }, hub2: { "qa-u8": true }, hub3: {}, central: { "qa-super": true } };
  const push_tokens = { "qa-warehouse": { d1: { token: "qa", updatedAt: NOW - HOUR, platform: "android", userAgent: "QA tablet" } }, "qa-super": { d2: { token: "qa", updatedAt: NOW - DAY, platform: "ios", userAgent: "QA phone" } } };
  const costDay = (d, usd) => ({ date: d, usd, coverage: d === sd ? 0.6 : 1, hoursMissing: [], bytes: usd * 9e8, byPath: [], lines: [{ id: "rtdb", label: "Database downloads", usd: usd * 0.7 }, { id: "fn", label: "Cloud functions", usd: usd * 0.3 }], rows: [{ key: "orders", label: "Orders", usd: usd * 0.4, bytes: 4e8 }, { key: "stock", label: "Stock", usd: usd * 0.3, bytes: 3e8 }, { key: "products", label: "Products", usd: usd * 0.2, bytes: 2e8 }], unattributed: { usd: usd * 0.1, share: 0.1 }, unattributedUsd: usd * 0.1, unattributedShare: 0.1, total: usd, byCause: [{ key: "Orders screens", usd: usd * 0.4 }, { key: "Stock screens", usd: usd * 0.3 }, { key: "Product catalogue", usd: usd * 0.2 }], byDevice: [{ key: "Hub 1 tablet", usd: usd * 0.5 }, { key: "Till 2", usd: usd * 0.2 }] });
  const cost_watch = { latest: costDay(yd, 2.84), daily: { [sd]: costDay(sd, 1.12), [yd]: costDay(yd, 2.84) }, suggestions: { generatedAt: NOW - DAY, items: [{ id: "s1", title: "Orders read in full by one screen", detail: "Scope the read to the hub.", costNowUsdPerDay: 0.9, savingUsdPerDay: 0.6, savingUsdPerMonth: 18, risk: "Low", prompt: "Example prompt." }, { id: "s2", title: "Photos fetched at full size in lists", detail: "Use the thumbnail.", costNowUsdPerDay: 0.4, savingUsdPerDay: 0.2, savingUsdPerMonth: 6, risk: "None", prompt: "Example prompt." }] } };
  const mirror_devices = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`qa-dev-${i}`, { deviceId: `qa-dev-${i}`, label: ["Hub 1 tablet", "Hub 2 tablet", "Till 1", "Till 2", "Central scanner", "Assistant phone", "Pine counter"][i], at: NOW - (i === 4 ? 3 * DAY : i * 4 * MIN), lastSyncAt: NOW - i * 6 * MIN, bytesToday: (i + 1) * 1.7e6, rows: 42000 + i * 13, photos: 900 + i, switchOn: i !== 5, complete: i !== 3, downloading: i === 3, pending: i === 1 ? 2 : 0, build: "qa.0", email: "staff@example.invalid", storage: { persisted: true, wipesToday: i === 6 ? 2 : 0, lastWipeAt: i === 6 ? NOW - HOUR : null }, ...(i === 2 ? { guard: { leg: "orders", reason: "too_many_reads" } } : {}) }]));
  const online = byPid(0, () => null);
  const online_orders = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`WEB${1001 + i}`, { ref: `WEB${1001 + i}`, orderRef: `#${1001 + i}`, status: ["new", "picking", "ready", "needs_attention", "new", "packed"][i], attentionOpen: i === 3, createdAt: NOW - i * HOUR, customerName: PEOPLE[i], customer: { name: PEOPLE[i], phone: phone(i + 1), address: "1 Example Street" }, total: 1299 + i * 100, ...(i === 3 ? { attention: { kind: "no_stock", reason: "Size not found on the shelf", at: NOW - 2 * HOUR } } : {}), lines: { l1: { name: P(i).name, productId: P(i).id, size: size(P(i), i), qty: 1, source: { status: i === 3 ? "no_stock" : "picking", loc: "marathon-pe" } } } }]));
  const online_escalations = { e1: { orderRef: "#1004", ref: "WEB1004", status: "needs_attention", reason: "Size not found on the shelf", raisedAt: NOW - 2 * HOUR, at: NOW - 2 * HOUR, level: "owner", productName: P(3).name } };

  // missing products & counts
  const missingHidden = { [P(44).id]: { at: NOW - 3 * DAY, by: "qa-super", reason: "discontinued" } };

  return {
    laybys, laybyPulls, stock_movements, stock_exceptions, refill_engine, restock_requests, card_batch_intake: intake,
    pos: { paymentEvents }, broadcastHistory, broadcasts, aiAssistant: { nameProposals, photoProposals }, insights: { reorderPlan }, social_posts,
    shopify_publish, shopify_publish_concrete: byPid(8, (i) => ({ state: i % 2 ? "live" : "awaiting", cleanName: P(i).name })),
    social_library: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`qa-post-lib-${i}`, { postId: `qa-post-lib-${i}`, kind: ["single", "flatlay", "outfit"][i % 3], media: [{ url: PRODUCTS[i * 4].photoUrl, type: "image" }], products: [{ pid: PRODUCTS[i * 4].id }], createdAt: NOW - i * DAY }])),
    social_style_refs: Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`qa-ref-${i}`, { type: "image", url: PRODUCTS[i * 5 + 1].photoUrl, note: i % 2 ? "" : "Warm light, plain backdrop", tags: ["studio", i % 2 ? "dark" : "light"], enabled: i !== 4, addedAt: NOW - i * DAY }])),
    network: JSON.parse(JSON.stringify(SEED_REGISTRY)), specials, attention_lists, push_assignments, push_tokens, cost_watch, mirror_devices, online_orders, online_escalations,
    displayChecks: { "marathon-pe": { [sd]: dcDay } }, displayChecks_active: { "marathon-pe": dcActive }, displayChecks_settings: dcSettings,
    insights_rollup: { popularSneakers: { items: SHOES.slice(0, 20).map((p, i) => ({ id: p.id, n: 60 - i })) } },
    config: {
      assistantView: {}, cardTerminals, duplicates: { ready: true, stats: { pairs: 6, open: 4, updatedAt: NOW - HOUR } }, onlineOrders: { enabled: true, handoverText: "Hand to the packer at the back counter." },
      refillEngine: { enabled: true, mode: { hub1: "live", hub2: "live", "marathon-pe": "live", trophy: "live" }, routes: { hub1: "central", hub2: "central", hub3: "central", "marathon-pe": "hub2", trophy: "hub2", "marathon-pine": "hub3", concrete: "hub3" } },
      shipping: { enabled: true, flatRate: 99, freeOver: 1500, provider: "courier" }, transit: { enabled: true },
    },
    settings: {
      productTaxonomy: TAXONOMY_SEED,
      stockAudit: { hub: Object.fromEntries(["hub1", "hub2"].map((h) => [h, { latest: { saDate: sd, at: today(400), oos: { total: 9, rows: SHOES.slice(0, 9).map((p, i) => ({ k: `${p.id}_${i}`, p: p.id, n: p.name, s: size(p, i), r: "no_stock", q: i % 3, w: h, c: 1 + (i % 2) })) } } }])),
        ...Object.fromEntries(["marathon-pe", "trophy"].map((st) => [st, { latest: { saDate: sd, at: today(400), rotation: { walked: 12, rows: SHOES.slice(4, 14).map((p, i) => ({ p: p.id, n: p.name, z: [{ s: size(p, i), q: 2 }, { s: size(p, i + 1), q: 1 }] })) } } }])) },
      displaySlots: slots, displayRows: rows, displaySent: { marathon: sent }, restockWindowDays: 40, missingProductsHidden: missingHidden,
      stockHold: { config: { enabled: true, delegates: { "qa-u8": true, "qa-admin-plus": true, "qa-hubstaff-plus": true, "qa-shopstaff-plus": true } }, held: { hub1: Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`h${i}`, { productId: SHOES[i].id, productName: SHOES[i].name, size: size(SHOES[i], i), qty: 2 + i, from: "central", to: "hub1", heldAt: NOW - (5 + i) * HOUR, releaseMs: NOW + (i + 1) * HOUR, shipmentId: `${saDate(NOW)}_1400`, windowLabel: "14:00" }])) } },
      tvAd: { enabled: false, mediaUrl: PRODUCTS[2].photoUrl, mediaType: "image", intervalSeconds: 300, durationSeconds: 15, updatedAt: NOW - DAY },
      tvPromo: { enabled: true, title: "Holiday hours", text: "Open 08:00 to 18:00 all week", updatedAt: NOW - DAY },
      tvBackgrounds: { photos: promoPhotos, mode: "default", defaultId: "ph1", rotateSeconds: 30, updatedAt: NOW - DAY, updatedBy: "qa-super" },
    },
  };
}

const POOL = () => PRODUCTS.filter((p) => p.photoUrl);
const bfRow = (p, i, tab) => ({ pid: p.id, name: p.name, price: Math.round((p.retailPrice || 799) * 0.7), qty: 60 - i * 6, sizes: p.sizes.length > 1 ? `${p.sizes[0]}-${p.sizes[p.sizes.length - 1]}` : "One size", kind: p.category === "Footwear" ? "footwear" : "clothing", big: 60 - i * 6 >= 30, na: false, photo: p.photoUrl, shown: p.photoUrl, use: "current", genId: null, generatedUrl: null, generations: 0, generating: false, styleApproved: true, tab, changedSinceApproval: false, posted: null });
const arrival = (p, i, status) => ({ pid: p.id, status, enqueuedAt: NOW - i * HOUR, statusAt: NOW - i * HOUR, name: p.name, originalUrl: p.photoUrl, generatedUrl: status === "new" ? null : p.photoUrl, suggestedName: p.name.replace(/^\S+ /, ""), ...(status === "new" ? {} : { verdict: { pass: true, failed: [], label: "✓ passed" } }), sourceUrl: p.photoUrl, product: { name: p.name, photoUrl: p.photoUrl, stockPrice: p.stockPrice, retailPrice: p.retailPrice, sizes: p.sizes } });   // photoUrl and sourceUrl as functions/newArrivals/core.cjs gives them
const REFS = (n) => POOL().slice(n, n + 3).map((p, i) => ({ id: `r${n}${i}`, url: p.photoUrl, path: "qa" }));
function census() {
  const counts = {}; for (const p of PRODUCTS) counts[p.categoryKey] = (counts[p.categoryKey] || 0) + 1;
  const DEST = ["hub1", "hub2", "marathon-pe", "trophy"];
  const categories = Object.entries(counts).map(([key, n], i) => {
    const sizes = CAT[key][3], one = sizes.length === 1, armed = i % 4 !== 3;
    const hubs = CAT[key][5][0] === "hub1" ? ["hub1", "marathon-pe", "trophy"] : ["hub2", "marathon-pe", "trophy"];
    const entry = armed ? Object.fromEntries(hubs.map((l) => [l, { carriedOnly: true, target: l.startsWith("hub") ? 6 : 3, minQty: 2 }])) : null;
    return { key, label: TAXONOMY_SEED.cats[key]?.label || key, products: n, units: n * 34, ownRowCells: i === 2 ? 6 : 0, ownRowProducts: i === 2 ? 1 : 0, entry, effectiveEntry: entry, armed: armed ? hubs : [], armedEffective: armed ? hubs : [], policySource: armed ? "category" : null, groupKey: null, memberOfGroup: null, inTaxonomy: true,
      sizeRun: one ? [] : [...sizes], sizeRunExtra: [], sizeRunEmpty: one, sizeRunOneSize: one, imageUrl: PRODUCTS.find((p) => p.categoryKey === key && p.photoUrl)?.photoUrl || null,
      carriage: Object.fromEntries(DEST.map((d) => [d, { carries: hubs.includes(d), products: hubs.includes(d) ? n : 0, units: hubs.includes(d) ? n * 9 : 0 }])) };
  });
  return { ok: true, destinations: DEST, cap: 75, history: [{ at: NOW - 2 * DAY, by: "Owner", categoryKey: "sneakers" }], groups: {}, groupEntries: [], categories };
}
// Which till's card slip has gone out since the page opened, so "today's slip is in" can be seen on that till only.
// The slip's day is the trading day, which changes at 06:00, as in the app and on the server.
const slipAt = {};
const slipDay = (ms) => saDate(new Date(ms + SA).getUTCHours() < 6 ? ms - 7 * HOUR : ms);
const SLIP_TILLS = [["67000001", "marathon-pe", 1], ["67000002", "marathon-pe", 2], ["67000003", "marathon-pe", 3], ["67000004", "trophy", 1], ["67000005", "trophy", 2], ["67000006", "marathon-pine", 1]];
// Only this person's own tills, as the server answers: read from the made-up record, so it follows a job that changes it.
const myTills = () => { const mine = globalThis.window?.__qa?.get?.("users/qa-grants/cardSlipTills") ?? { "marathon-pe": { "till-1": true } }; return SLIP_TILLS.filter(([, store, n]) => mine?.[store]?.[`till-${n}`] === true); };
const NEEDS_OVERRIDE = "qa-dc-3";
export const CALLABLES = {
  // Card Slip (P03): one till for the person with a till, "Sent" with a receipt. Everything else answers as before.
  cardBatchCapture: (d) => {
    if (d?.action === "slipTills") return { ok: true, dayYmd: slipDay(Date.now()), tills: myTills().map(([tid, storeId, n]) => ({ tid, storeId, tillId: `till-${n}`, label: `Till ${n}`, typed: tid === "67000005", photoFirst: ["67000003", "67000006"].includes(tid), portal: false, sent: slipAt[tid] ? { at: slipAt[tid] } : null })) };
    if (d?.action === "slip") { const at = (slipAt[d.pickedTid] = Date.now()); return { ok: true, received: true, receipt: { at, dayYmd: slipDay(at) } }; }
    return { ok: true };
  },
  // Add Product (P20), Find Box (P19): more.js.
  resolveStyleCode: (d) => typedCode(d, MADE), productSaveIssues: () => saveIssues(MADE), boxFind: (d) => boxAnswer(d, MADE),
  // Display Checks (P02): one check (qa-dc-3) says stock is still counted, until the person insists.
  completeDisplayCheck: (d) => (d?.result === "no_stock" && d.checkId === NEEDS_OVERRIDE && d.override !== true ? { ok: false, needsOverride: true, stockQty: 2 } : { ok: true }),
  // Card Terminals (P29): the shops and tills to choose from.
  cardTerminalAdmin: (d) => (d?.action === "options" ? { ok: true, unassigned: {}, stores: [["marathon-pe", "Marathon PE", 2, 3], ["trophy", "Trophy", 2, 2], ["marathon-pine", "Pine", 1, 1]].map(([storeId, label, section, n]) => ({ storeId, label, section, tills: Array.from({ length: n }, (_, i) => ({ tillId: `till-${i + 1}`, name: `Till ${i + 1}` })) })) } : { ok: true }),
  // Device Codes (P25): two people, a shop device, one device revoked. No real code.
  deviceEnrolmentAdmin: (d) => (d?.action === "list" ? { ok: true, email: { lastSentAtMs: NOW - 2 * HOUR, queued: 2 },
    people: [["qa-p1", "Thandi M.", "person", 2, 1, 2], ["qa-p2", "Hub tablet", "shared", 1, 1, 1]].map(([personId, name, kind, section, devices, maxDevices]) => ({ personId, name, kind, section, devices, maxDevices, status: "active", canManageCodes: false, createdAtMs: NOW - 9 * DAY, createdBy: "Owner" })),
    devices: [["qa-d1", "Thandi M.", "person", 2, "iPhone", "active"], ["qa-d2", "Hub tablet", "shared", 1, "iPad", "active"], ["qa-d3", "Thandi M.", "person", 2, "Android phone", "revoked"]].map(([deviceId, personName, kind, section, deviceType, status], i) => ({ deviceId, personName, kind, section, deviceType, status, enrolledAtMs: NOW - (8 - i) * DAY, lastSeenAtMs: NOW - (i + 1) * HOUR, rejectCount: 0, ...(status === "revoked" ? { revokedAtMs: NOW - DAY } : {}) })) }
    : d?.action === "createCode" ? { ok: true, code: "00000000", person: { personId: "qa-p3", name: d.name, kind: d.kind || "person", section: d.section ?? 2, status: "active", devices: 0, maxDevices: d.kind === "shared" ? 1 : 2, canManageCodes: false, createdAtMs: NOW, createdBy: "Owner" } } : { ok: true }),
  setCategoryPolicy: (d) => policyAnswer(d, census, { PRODUCTS, NOW, DAY }),   // policy.js (P17)
  getBroadcastGroups: { groups: ["VIP customers", "Sneaker drop list", "Staff announcements", "Pine locals and regulars with a very long group name"].map((name, i) => ({ id: `g${i}`, name, participantCount: 180 * (i + 1), isAdmin: true })) },
  houseStyles: () => ({ ok: true, groups: ["clothing", "bags", "caps", "accessories", "footwear"], styles: Object.fromEntries(["marathon", "concrete"].map((h, k) => [h, Object.fromEntries(["clothing", "bags", "caps", "accessories", "footwear"].map((g, i) => [g, { refs: i < 3 ? REFS(k * 5 + i * 3) : [], note: i ? "" : "Soft window light, plain plinth." }]))])) }),
  bfCampaignList: () => ({ section: "main", newArrivals: [], review: POOL().slice(0, 7).map((p, i) => bfRow(p, i, "review")), approved: POOL().slice(7, 10).map((p, i) => bfRow(p, i, "approved")), posted: [], rejected: [], totals: { review: 7, approved: 3, rejected: 0, spentZar: 12.5 }, styles: {}, schedule: null, plan: [], postingPaused: false, meta: { main: 10, big: 5, under: 22 } }),
  bfSaleList: (d) => { const rows = POOL().slice(22, 34).map((p, i) => ({ pid: p.id, name: p.name, tab: d?.tab || "clothing", qty: 40 - i * 2, arrivedOn: "10 Jul 2026", received: 40, sold: i, stockPrice: p.stockPrice || 200, retailPrice: p.retailPrice || 350, locs: { "marathon-pe": 30 - i, central: 10 }, photo: p.photoUrl, ownPhoto: p.photoUrl, sale: i < 3 ? { price: 199, until: "Mon 30 Nov", endDay: saDate(NOW + 7 * DAY) } : null, posted: null })); return { rows, counts: { clothing: 12, sneakers: 8, onSale: 3, removed: 1 }, total: 12, more: false, cutoff: "july", cutoffs: ["may", "june", "july", "august"].map((k) => ({ key: k, label: k[0].toUpperCase() + k.slice(1) })), saleEnds: null, defaultEndDay: saDate(NOW + 7 * DAY), defaultUntil: "Mon 30 Nov", today: saDate(NOW), locNames: { "marathon-pe": "Marathon PE", central: "Central" }, meta: { builtAt: NOW - HOUR } }; },
  bfSaleStoreList: { ok: true, stores: [{ loc: "marathon-pe", name: "Marathon PE", items: POOL().slice(22, 28).map((p, i) => ({ pid: p.id, name: p.name, photo: p.photoUrl, qty: 9 - i, until: "Mon 30 Nov", price: 199 })), back: [] }, { loc: "trophy", name: "Trophy", items: [], back: [] }] },
  bfSaleSet: (d) => (d?.action === "removed" ? { ok: true, removed: [{ pid: "z", name: "Old Tee" }] } : { ok: true, done: d?.pids || [] }),
  // Skip and its Undo answer as functions/newArrivals/newArrivals.js does (skip, restore).
  newArrivalsSkip: (d) => ({ skippedPids: d?.pids || [], skipped: [] }), newArrivalsRestore: (d) => ({ restored: d?.pids || [], skipped: [] }),
  newArrivalsList: (d) => { const tab = d?.tab || "new"; const items = POOL().slice(0, tab === "new" ? 6 : 4).map((p, i) => arrival(p, i, tab === "approved" ? "approved" : tab === "done" ? "approved" : i < 4 ? "ready" : "new")); return { ok: true, items, total: items.length, nextCursor: null, tabCounts: { new: 6, approved: 4, done: 4 }, groupCounts: { sneakers: 6, clothing: 3 }, pause: { generate: false, post: false }, canPause: true }; },
};

// Hub 1's register of pairs out on display (one row on a size the wall no longer shows, so there is something to retire: P14),
// and a count under way at Hub 2 with one correction that waits for an admin (P12).
function buildHubCount(stock, slots) {
  const register = {}, at = iso(NOW - 30 * HOUR);
  Object.values(slots["marathon-pe"]).slice(0, 6).forEach((s, i) => {
    const p = PRODUCTS.find((x) => x.id === s.productId), k = i === 0 ? enc(p.sizes.find((z) => enc(z) !== s.sizeKey)) : s.sizeKey;
    register[`${p.id}__${k}`] = { productId: p.id, sizeKey: k, qty: 1, bumps: 1, at, by: "qa-warehouse" };
  });
  const out = { register: { hub1: register } };
  for (const p of SHOES) { const hit = Object.entries(stock.hub2?.[p.id] || {}).find(([, c]) => Number.isInteger(c?.qty) && c.qty > 1); if (!hit) continue;
    const [sizeKey, { qty }] = hit;
    out.sessions = { hub2: { sessionId: "qa-count-hub2", hub: "hub2", openedAt: at, openedBy: "qa-warehouse", doneCells: 1 } };
    out.counted = { hub2: { "qa-count-hub2": { [`${p.id}::${sizeKey}`]: { productId: p.id, sizeKey, expected: qty, actual: qty - 1, action: "flag", offShelf: 0, offShelfNote: null, at, by: "qa-warehouse", movementId: null, live: qty, settled: true } } } };
    break; }
  return out;
}

export function buildSeed() {
  const insights_log = {}, returns_log = {}, restock_log = {};
  const orders = buildOrders(insights_log, returns_log, restock_log);
  const refill_requests = buildRefills();
  const stock = buildStock(refill_requests);
  const extras = buildExtras(orders, insights_log, stock);
  extras.settings.hubSneakerCount = buildHubCount(stock, extras.settings.displaySlots);
  return addMore({
    ...extras,
    users: USERS,
    products: Object.fromEntries(PRODUCTS.map((p) => [p.id, p])),
    products_meta: { lastSku: 1048, lastBarcode: 20047 },
    barcodes: Object.fromEntries(PRODUCTS.map((p) => [p.barcode, { productId: p.id, at: p.createdAt }])),
    locations: Object.fromEntries([["central", "Central", "warehouse"], ["hub1", "Hub 1", "warehouse"], ["hub2", "Hub 2", "warehouse"], ["hub3", "Hub 3", "warehouse"], ["marathon-pe", "Marathon PE", "store"], ["trophy", "Trophy", "store"], ["marathon-pine", "Pine", "store"], ["concrete", "Concrete", "store"], ["in_transit", "In Transit", "transit"]].map(([id, label, kind]) => [id, { id, label, kind, sellable: kind === "store", active: true }])),
    stock,
    orders, insights_log, returns_log, restock_log,
    refill_requests,
    transfers: buildTransfers(),
    customers: buildCustomers(),
    // One row, so that /stock_targets answers with something: the Decision Queue and Introduce Products wait for that (P15, P09).
    // Of a product that does not exist, at In Transit, which is no shop and no hub: no list, count or suggestion can take it up.
    stock_targets: { in_transit: { "qa-none": { M: { target: 0, minQty: 0 } } } },
  }, MADE);
}

// What a job asks for by name on top of all this: more.js.
const MADE = { PRODUCTS, SHOES, CLOTHES, NOW, DAY, HOUR, enc };
export const extraAnswer = (name, data) => moreAnswer(name, data, { ...MADE, usual: (x, of = name) => { const a = CALLABLES[of]; return typeof a === "function" ? a(x) : a ?? { ok: true }; } });
