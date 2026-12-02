// The perf harness's made-up dataset (no real data). Sized to the node sizes the
// code's own comments record for the live database: /products ~4.7 MB,
// /refill_requests ~9 MB, /stock ~1.5 MB a location, /restock_requests ~1.4 MB.
//   node scripts/diag/perf/seed.mjs <out.json> [--mirror]
import { writeFileSync } from "node:fs";
import { TAXONOMY_SEED } from "../../../src/utils/productTaxonomy.js";

let s = 12345;
const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const pad = (n, w) => String(n).padStart(w, "0");
const DAY = 86400000;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();

const FOOT = ["3", "4", "5", "5.5", "6", "7", "8", "9", "10", "11", "12", "13"];
const APP = ["S", "M", "L", "XL", "XXL", "XXXL"];
const BRANDS = ["Nike", "Adidas", "Puma", "New Balance", "Jordan", "Stussy", "Diesel", "Asics"];
const MODELS = ["Air Max 90", "Air Force 1", "Dunk Low", "Samba OG", "Gazelle", "550", "Suede Classic", "Gel Kayano", "Tee", "Hoodie", "Track Pant", "Cargo Short", "Varsity Jacket"];
const COLOURS = ["Triple White", "Black/White", "University Red", "Navy", "Olive", "Sand", "Grey Marl", "Panda", "Cream"];
const sizeKey = (z) => String(z).replace(/[.#$/\[\]\s]/g, "_");
const cell = (qty) => ({ qty, v: 3, mv: "m" + Math.floor(rnd() * 1e9).toString(36), lastType: "received", state: "live", updatedAt: iso(NOW - Math.floor(rnd() * 30) * DAY), updatedBy: "harness" });

const products = {}; const ids = [];
const N_PRODUCTS = 3000;
for (let i = 0; i < N_PRODUCTS; i++) {
  const id = "p" + (1795200000000 - i * 977771);
  const foot = i % 5 < 3;
  const name = `${pick(BRANDS)} ${pick(MODELS)} ${pick(COLOURS)} ${pad(i, 4)}`;
  const sizes = foot ? FOOT : APP;
  const barcodes = {}; for (const z of sizes) barcodes[sizeKey(z)] = pad(20000000 + i * 12 + sizes.indexOf(z), 8);
  products[id] = {
    id, name, brand: name.split(" ")[0], brandFlag: "ok", brandSource: "name",
    categoryKey: foot ? "sneakers" : "t-shirts", category: foot ? "Footwear" : "Clothing",
    subcategory: foot ? "Sneakers" : "T-Shirts", productType: foot ? "sneaker" : "clothing",
    sizes, hubs: [foot ? "hub1" : "hub2"], sku: pad(i + 1, 4), barcode: pad(10000000 + i, 8), barcodes,
    stockPrice: 600 + (i % 40) * 10, retailPrice: 1200 + (i % 40) * 25, hasShoeBoxOption: foot,
    photo: "", photoUrl: `https://fake.invalid/products/${id}/photo.jpg`, photoUpdatedAt: NOW - i * 1000,
    photoSourceUrl: `https://fake.invalid/products/${id}/source_photo.jpg`,
    photoMaster: { path: `products/${id}/master/${NOW}-abc.jpg`, w: 3024, h: 4032, bytes: 2400000, at: NOW - i * 1000, for: `https://fake.invalid/products/${id}/photo.jpg` },
    styleCode: `DD${pad(i, 4)}-${pad(i % 999, 3)}`, styleCodeNormalised: `DD${pad(i, 4)}${pad(i % 999, 3)}`, styleCodeSource: "label", styleCodeFetchedAt: NOW - i * 5000,
    dominantColours: [{ hex: "#ffffff", share: 0.6 }, { hex: "#111111", share: 0.3 }, { hex: "#c81e1e", share: 0.1 }],
    createdBy: { uid: "harness", deviceId: "dev-" + (i % 9), at: NOW - i * 3600000 }, newArrivalAt: NOW - i * 3600000,
    shopify: { productId: "gid://shopify/Product/" + (8000000000000 + i), handle: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), status: "active", syncedAt: NOW - i * 7000 },
  };
  ids.push(id);
}

const stock = {};
const fill = (loc, subset, lo, hi) => { stock[loc] = {}; for (const id of subset) { const p = products[id]; const c = {}; for (const z of p.sizes) c[sizeKey(z)] = cell(lo + Math.floor(rnd() * (hi - lo + 1))); stock[loc][id] = c; } };
const footIds = ids.filter((id) => products[id].productType === "sneaker");
const clothIds = ids.filter((id) => products[id].productType === "clothing");
fill("central", ids, 0, 12);
fill("hub1", footIds.slice(0, 950), 0, 3);
fill("hub2", [...clothIds, ...footIds.slice(0, 600)], 0, 4);
fill("hub3", ids.slice(0, 900), 0, 3);
fill("marathon-pe", ids.slice(0, 1500), 0, 2);
fill("trophy", ids.slice(0, 1500), 0, 2);

// /refill_requests — mostly history, a working day's worth still open.
const refill_requests = {};
const DESTS = ["hub1", "hub2", "hub3", "marathon-pe", "trophy", "marathon-pine", "concrete"];
const N_REQ = 21000;
for (let i = 0; i < N_REQ; i++) {
  const open = i < 420;
  const dest = open ? DESTS[i % 3] : pick(DESTS);
  const pid = dest === "hub1" ? pick(footIds.slice(0, 950)) : dest === "hub2" ? (i % 2 ? pick(clothIds) : pick(footIds.slice(0, 600))) : pick(ids);
  const p = products[pid];
  const created = NOW - (open ? 2 * DAY + i * 60000 : (3 + Math.floor(rnd() * 120)) * DAY);
  const key = "-R" + pad(created, 14) + pad(i, 6);
  refill_requests[key] = {
    productId: pid, size: pick(p.sizes), qty: 1 + (i % 3), sentQty: 0,
    requestingLocation: dest, sourceLocation: dest.startsWith("hub") ? "central" : "hub2",
    status: open ? "open" : pick(["fulfilled", "fulfilled", "fulfilled", "withdrawn", "refused"]),
    createdAt: iso(created), createdBy: "system:refill-scan", requestSource: "scan", runId: "run-" + pad(i % 4000, 5),
    reason: "below_policy", policy: { keep: 2, onHand: 0, open: 0, group: "footwear-run", leg: `${dest}<-central` },
    evidence: { scannedAt: iso(created), cellQty: 0, cellV: 4, targetSource: "categoryPolicy", note: "scan compared on hand against policy" },
    ...(open ? {} : { resolvedAt: iso(created + DAY), resolvedBy: "harness", movementId: "rrf_" + key, fulfilledQty: 1 + (i % 3) }),
  };
}

// /restock_requests — the Source responses, with the inline photos that make it heavy.
const restock_requests = {};
const blob = "data:image/jpeg;base64," + "A".repeat(2400);
for (let d = 0; d < 6; d++) {
  const date = iso(NOW - d * DAY).slice(0, 10); restock_requests[date] = {};
  for (let i = 0; i < 90; i++) restock_requests[date][`${pick(ids)}__${pick(FOOT)}`.replace(/\./g, "_")] = { response: pick(["sent", "sent", "none"]), sent: 1, at: iso(NOW - d * DAY), by: "harness", photo: blob };
}
const restock_log = {};
for (let d = 0; d < 6; d++) {
  const date = iso(NOW - d * DAY).slice(0, 10); restock_log[date] = {};
  for (let i = 0; i < 160; i++) { const pid = pick(ids); const p = products[pid]; restock_log[date]["-L" + pad(d, 2) + pad(i, 5)] = { productId: pid, productName: p.name, size: pick(p.sizes), qty: 1, store: pick(["marathon-pe", "trophy"]), hub: p.hubs[0], ts: iso(NOW - d * DAY - i * 60000), saleId: "s" + d + "-" + i }; }
}

// A little of every other node the offline mirror downloads (it treats an
// empty node as a failed download, correctly), so the mirror can finish.
const orders = {}; const customers = {}; const returns_log = {}; const stock_movements = {}; const insights_log = {};
for (let i = 0; i < 300; i++) {
  const pid = pick(ids); const p = products[pid];
  orders["o" + pad(i, 5)] = { productId: pid, productName: p.name, size: pick(p.sizes), qty: 1, destShop: pick(["marathon-pe", "trophy"]), hub: p.hubs[0], status: "collected", createdAt: iso(NOW - i * 600000), customer: "Customer " + i };
  customers["c" + pad(i, 5)] = { name: "Customer " + i, phone: "0000000" + pad(i, 3), createdAt: iso(NOW - i * DAY) };
}
for (let i = 0; i < 40; i++) returns_log["-T" + pad(i, 6)] = { productId: pick(ids), size: "M", at: iso(NOW - i * DAY), by: "harness" };
for (let i = 0; i < 4000; i++) { const pid = pick(ids); const ts = iso(NOW - (4000 - i) * 300000); stock_movements["-M" + pad(i, 8)] = { type: "sold", productId: pid, size: pick(products[pid].sizes), qty: 1, from: "marathon-pe", to: null, before: { "marathon-pe": 2 }, after: { "marathon-pe": 1 }, actor: "harness", ts, appliedAt: ts }; }
for (let i = 0; i < 6000; i++) { const pid = pick(ids); insights_log["-N" + pad(i, 8)] = { timestamp: iso(NOW - (6000 - i) * 400000), action: "order_placed", productId: pid, productName: products[pid].name, store: "marathon-pe" }; }
const displaySlots = { "marathon-pe": {}, trophy: {} }; const displayRows = { "marathon-pe": {} }; const register = { hub1: {} };
for (const id of ids.slice(0, 200)) { displaySlots["marathon-pe"][id] = { slot: "A1", at: NOW }; displaySlots.trophy[id] = { slot: "B2", at: NOW }; displayRows["marathon-pe"][id] = { r1: { size: "8", at: NOW, by: "harness" } }; register.hub1[id] = { size: "8", at: NOW }; }

const loc = (label, kind, sellable) => ({ label, kind, sellable, active: true });
const root = {
  products, stock, refill_requests, restock_requests, restock_log, orders, customers, returns_log, stock_movements, insights_log,
  clothing_sold_refills: { marker: { at: NOW } },
  locations: { central: loc("Central", "warehouse", false), hub1: loc("Hub 1", "hub", false), hub2: loc("Hub 2", "hub", false), hub3: loc("Hub 3", "hub", false),
    "marathon-pe": loc("Marathon PE", "store", true), trophy: loc("Trophy", "store", true), "marathon-pine": loc("Pine", "store", true), concrete: loc("Concrete", "store", true), in_transit: loc("In transit", "transit", false) },
  users: { harness: { displayName: "Harness", username: "harness", stockRole: "admin", destShop: "marathon-pe",
    permissions: ["store_assistant", "warehouse", "source", "place_orders", "insights", "product_admin", "customer_data", "user_management", "stock_add", "stock_management"] } },
  settings: { productTaxonomy: TAXONOMY_SEED, displaySlots, displayRows, hubSneakerCount: { register },
    stockHold: { config: { enabled: false }, held: { none: { at: NOW } } }, missingProductsHidden: { none: true } },
  config: { transit: { enabled: false }, refillEngine: { ruleBasedTargets: true, routes: { hub1: "central", hub2: "central", hub3: "central", "marathon-pe": "hub2", trophy: "hub2" }, releaseWindows: ["06:00", "14:00"], maxUnitsPerIntent: 20 } },
  products_meta: { lastSku: N_PRODUCTS, lastBarcode: 20000000 + N_PRODUCTS * 12 },
  mirror_switch: { enabled: process.argv.includes("--mirror") },
};
const out = process.argv[2];
// A location row names its own id (the app lists them by value, not by key).
for (const [id, l] of Object.entries(root.locations)) l.id = id;
const json = JSON.stringify(root);
writeFileSync(out, json);
const mb = (v) => (JSON.stringify(v).length / 1048576).toFixed(2) + " MB";
console.log(`seed → ${out}: total ${mb(root)}; products ${mb(products)}; refill_requests ${mb(refill_requests)}; stock/hub1 ${mb(stock.hub1)}; stock/hub2 ${mb(stock.hub2)}; restock_requests ${mb(restock_requests)}`);
