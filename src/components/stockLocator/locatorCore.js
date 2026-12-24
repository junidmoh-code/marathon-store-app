// ─── STOCK LOCATOR — CORE ─────────────────────────────────────────────────────
// Pure: no React, no firebase. Turns the raw /stock/{loc}/{pid} values of ONE
// product into the rows the screen draws.
//
// Counts the cells that EXIST (Object.keys), not only product.sizes, so a cell at
// a size the record no longer lists is still found. A negative cell shows as 0
// (owner decision 2026-08-22, same as Total Stock). RTDB hands back an ARRAY for
// consecutive numeric keys, with holes — Object.keys covers both shapes.
import { decodeSizeKey, decodedCellKey } from "../../utils/sizeKey";
import { labelFor } from "../stock/locations";

export const LOCATOR_LOCATION_IDS = ["marathon-pe", "trophy", "marathon-pine", "concrete", "hub1", "hub2", "hub3", "central"];
export const TRANSIT_ID = "in_transit";
export const READ_LOCATION_IDS = [...LOCATOR_LOCATION_IDS, TRANSIT_ID]; // fixed length 9

const SHOPS = new Set(["marathon-pe", "trophy", "marathon-pine", "concrete"]);
const HUBS = new Set(["hub1", "hub2", "hub3"]);

export function locationKind(id) {
  if (SHOPS.has(id)) return "Shop";
  if (HUBS.has(id)) return "Hub";
  if (id === "central") return "Warehouse";
  if (id === TRANSIT_ID) return "On the road";
  return "";
}

/** "00041487" -> "41487"; null when the product carries no 8-digit label number. */
export function labelNumberOf(product) {
  const is8 = (c) => typeof c === "string" || typeof c === "number" ? /^\d{8}$/.test(String(c)) : false;
  const c = is8(product?.barcodes?._) ? product.barcodes._ : (is8(product?.barcode) ? product.barcode : null);
  return c == null ? null : String(c).replace(/^0+/, "") || "0";
}

const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });

export function locatorView(product, cellsByLoc, registry) {
  const declared = Array.isArray(product?.sizes) ? product.sizes : [];
  // decoded cell key -> catalogue spelling
  const spelling = new Map();
  for (const s of declared) {
    const d = decodedCellKey(s);
    if (!spelling.has(d)) spelling.set(d, s);
  }
  const declaredOrder = declared.map((s) => decodedCellKey(s));
  const rank = (key) => { const i = declaredOrder.indexOf(key); return i < 0 ? Infinity : i; };
  const order = (a, b) => {
    const ra = rank(a.key), rb = rank(b.key);
    if (ra !== rb) return ra < rb ? -1 : 1;
    return natural(a.key, b.key);
  };

  const rowFor = (id) => {
    const raw = cellsByLoc?.[id];
    const sizes = [];
    if (raw && typeof raw === "object") {
      for (const k of Object.keys(raw)) {
        if (k === "_meta") continue;
        const qty = raw[k]?.qty;
        if (typeof qty !== "number" || !Number.isFinite(qty)) continue;
        const shown = Math.max(0, qty);
        if (shown <= 0) continue;
        const key = decodeSizeKey(k);
        const label = key === "_" ? null : (spelling.has(key) ? spelling.get(key) : key);
        sizes.push({ key, label, qty: shown });
      }
    }
    sizes.sort(order);
    const total = sizes.reduce((s, x) => s + x.qty, 0);
    return { id, label: id === TRANSIT_ID ? "In Transit" : labelFor(id, registry), total, sizes };
  };

  const base = LOCATOR_LOCATION_IDS.map(rowFor);
  const transit = rowFor(TRANSIT_ID);
  const all = transit.total > 0 ? [...base, transit] : base;
  const pos = all.filter((r) => r.total > 0)
    .map((r, i) => [r, i]).sort((a, b) => b[0].total - a[0].total || a[1] - b[1]).map((x) => x[0]);
  const zero = all.filter((r) => r.total <= 0);
  const rows = [...pos, ...zero];

  const by = new Map();
  for (const r of rows) for (const s of r.sizes) {
    const e = by.get(s.key);
    if (e) e.qty += s.qty; else by.set(s.key, { key: s.key, label: s.label, qty: s.qty });
  }
  const bySize = [...by.values()].sort(order);
  return { rows, total: rows.reduce((s, r) => s + r.total, 0), bySize, inStockCount: pos.length };
}
