// MADE-UP DATA for the redesign QA build and its screenshots. No real customer, phone, PIN or staff member.
import { JUNID_EMAIL } from "../../../src/config/superAdmins.js";
import { photo } from "./photos.js";

export const PROFILES = {
  super: { uid: "qa-super", email: JUNID_EMAIL, displayName: "Owner" },
  assistant: { uid: "qa-assistant", email: "thandi@example.invalid" },
  warehouse: { uid: "qa-warehouse", email: "sipho@example.invalid" },
  tv: { uid: "qa-tv", email: null, anonymous: true },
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
const USERS = {
  "qa-super": { displayName: "Owner", email: JUNID_EMAIL, stockRole: "admin", permissions: [] },
  "qa-assistant": { displayName: "Thandi M.", email: "thandi@example.invalid", destShop: "marathon-pe", permissions: ["store_assistant", "place_orders"] },
  "qa-warehouse": { displayName: "Sipho K.", email: "sipho@example.invalid", stockRole: "warehouse", permissions: ["warehouse", "source"] },
  "qa-u4": { displayName: "Lerato N.", email: "lerato@example.invalid", destShop: "trophy", permissions: ["store_assistant", "place_orders", "display_checks"] },
  "qa-u5": { displayName: "Bongani D.", email: "bongani@example.invalid", stockRole: "store", destShop: "marathon-pine", permissions: ["store_assistant", "stock_management", "barcode"] },
  "qa-u6": { displayName: "Aisha P.", email: "aisha@example.invalid", stockRole: "admin", permissions: ["product_admin", "insights", "shopify_publish", "card_recon", "customer_data", "broadcast"] },
  "qa-u7": { displayName: "Kagiso Vandermerwe-Dlamini (weekend relief)", email: "kagiso.weekend.relief.counter@example.invalid", permissions: [] },
  "qa-u8": { displayName: "Naledi R.", email: "naledi@example.invalid", stockRole: "warehouse", permissions: ["warehouse", "source", "stock_management", "stock_add"], sections: { 2: true } },
};
function buildCustomers() {
  const c = {};
  PEOPLE.forEach((name, i) => { const ph = phone(i + 1); c[ph] = { phone: ph, name, optedIn: i % 4 !== 3, customerCode: `MC${1000 + i}`, customerId: `qa-c${i}`, createdAt: iso(daysAgo(60 - i)), lastOrderAt: iso(daysAgo(i % 9)), orderCount: 1 + ((i * 7) % 23), email: i % 3 ? undefined : `customer${i}@example.invalid`, address: i % 2 ? "1 Example Street" : undefined }; });
  return c;
}

export const CALLABLES = {};

export function buildSeed() {
  const insights_log = {}, returns_log = {}, restock_log = {};
  const orders = buildOrders(insights_log, returns_log, restock_log);
  const refill_requests = buildRefills();
  return {
    users: USERS,
    products: Object.fromEntries(PRODUCTS.map((p) => [p.id, p])),
    products_meta: { lastSku: 1048, lastBarcode: 20047 },
    barcodes: Object.fromEntries(PRODUCTS.map((p) => [p.barcode, { productId: p.id, at: p.createdAt }])),
    locations: Object.fromEntries([["central", "Central", "warehouse"], ["hub1", "Hub 1", "warehouse"], ["hub2", "Hub 2", "warehouse"], ["hub3", "Hub 3", "warehouse"], ["marathon-pe", "Marathon PE", "store"], ["trophy", "Trophy", "store"], ["marathon-pine", "Pine", "store"], ["concrete", "Concrete", "store"], ["in_transit", "In Transit", "transit"]].map(([id, label, kind]) => [id, { id, label, kind, sellable: kind === "store", active: true }])),
    stock: buildStock(refill_requests),
    orders, insights_log, returns_log, restock_log,
    refill_requests,
    transfers: buildTransfers(),
    customers: buildCustomers(),
  };
}
