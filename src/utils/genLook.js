// ── THE HOUSE STYLE CHOOSER: MARATHON | CONCRETE (Junid, 30 Nov 2026) ─────────
// Every Generate / Regenerate asks, at the tap, which house style: Marathon — the house style exactly as it is — or
// Concrete — the fixed Concrete plate (the garment steamed by Gemini on white, then hung on the approved plate by
// code; clothing only). The chooser opens on the product's own division (Concrete-only products → Concrete, every
// other product → Marathon); Junid always picks. A bulk Generate asks once for the whole batch. Nothing is
// remembered between taps. The chooser itself is src/components/shared/LookAsk.jsx.
import { isConcreteProduct } from "./concreteListing.js";
import { isGarment } from "../../functions/lib/style-kit-catalogue.mjs";

export const LOOK_MARATHON = "marathon";
export const LOOK_CONCRETE = "concrete";
export const LOOKS = Object.freeze([LOOK_MARATHON, LOOK_CONCRETE]);
export const LOOK_LABEL = Object.freeze({ marathon: "Marathon", concrete: "Concrete" });
export const LOOK_HINT = Object.freeze({
  marathon: "Marathon house style, as it is now",
  concrete: "Concrete fixed plate — only the product changes (clothing, bags, caps, accessories)",
});

/** A stored value → a look ("marathon" unless it is exactly "concrete"). Pure. */
export const lookOf = (v) => (v === LOOK_CONCRETE ? LOOK_CONCRETE : LOOK_MARATHON);

/**
 * The chooser's starting choice for a product: its division. Concrete-only products (concreteProduct /
 * legacy listOnConcrete — concreteListing.js), or a row the server marks division "concrete", start on
 * Concrete; everything else on Marathon. Pure.
 */
export function defaultLookFor(product) {
  if (!product || typeof product !== "object") return LOOK_MARATHON;
  if (product.division === LOOK_CONCRETE || product.concrete === true) return LOOK_CONCRETE;
  return isConcreteProduct(product) ? LOOK_CONCRETE : LOOK_MARATHON;
}

/** The default for a batch: Concrete only when every product in it is Concrete. Pure. */
export const defaultLookForAll = (products) =>
  (Array.isArray(products) && products.length && products.every((p) => defaultLookFor(p) === LOOK_CONCRETE) ? LOOK_CONCRETE : LOOK_MARATHON);

/** The `style` field a generate call sends: only Concrete is sent (absent = Marathon, as before). Pure. */
export const styleField = (look) => (lookOf(look) === LOOK_CONCRETE ? { style: LOOK_CONCRETE } : {});

/** The house style a saved photo was made in (houseStyle, or the older style:"concrete" mark). Pure. */
export const houseStyleOf = (gen) => {
  if (!gen || typeof gen !== "object") return null;
  if (gen.houseStyle === LOOK_CONCRETE || gen.houseStyle === LOOK_MARATHON) return gen.houseStyle;
  return gen.style === LOOK_CONCRETE ? LOOK_CONCRETE : null;
};

/**
 * The plates' readiness as the chooser shows it: { ready, single, set, bag } from a concretePlates "get" answer, or
 * null when unknown (not an owner, offline). Pure.
 */
export function plateReadiness(plates) {
  if (!plates || typeof plates !== "object") return null;
  const single = !!(plates.single && plates.single.approved);
  const set = !!(plates.set && plates.set.approved);
  const bag = !!(plates.bag && plates.bag.approved);
  return { ready: single || set || bag, single, set, bag };
}

export const PLATE_LABEL = Object.freeze({ single: "PLATE-SINGLE", set: "PLATE-SET", bag: "PLATE-BAG" });
// The server's routing (functions/newArrivals/studio/concrete.mjs concretePlateFor), for the chooser's notice only —
// the server decides. Accessory category keys and the Black Friday build's kinds → PLATE-BAG.
const BAG_KEYS = new Set(["bags", "caps-beanies", "fitted-caps", "visors", "sunglasses", "belts", "wallets", "perfumes", "watches", "chains-bracelets", "gloves", "accessories"]);
const BAG_KINDS = new Set(["bags", "headwear", "perfume", "belts", "sunglasses", "watches", "jewellery", "accessories"]);
const SET_KEYS = new Set(["tracksuits"]);
const SINGLE_KEYS = new Set(["t-shirts", "golf-t-shirts", "hoodies", "sweaters", "jackets", "pants", "jeans", "shorts", "cargo-pants", "basketball-vests", "baseball-shirts", "soccer-jerseys", "dresses", "underwear"]);
const FOOTWEAR_KEYS = new Set(["sneakers", "running-shoes", "boots", "soccer-boots", "slides", "loafers", "kids-shoes", "designer-shoes", "sandals"]);

/**
 * The Concrete plate a product needs: "single" | "set" | "bag" | "footwear" (refused) | null (cannot tell here — the
 * server decides). From its categoryKey, else a Black Friday row's kind. Pure.
 */
export function concretePlateNeed(product) {
  if (!product || typeof product !== "object") return null;
  const key = String(product.categoryKey || "").trim();
  if (BAG_KEYS.has(key)) return "bag";
  if (SET_KEYS.has(key)) return "set";
  if (SINGLE_KEYS.has(key)) return "single";
  if (FOOTWEAR_KEYS.has(key)) return "footwear";
  const kind = String(product.kind || "").trim();
  if (BAG_KINDS.has(kind)) return "bag";
  if (kind === "sneakers" || product.category === "Footwear") return "footwear";
  return null;
}

/**
 * Why Concrete cannot be chosen for this product, or null: footwear has no plate; a plate the product needs is not
 * approved. Unknown readiness or need → null (the server refuses in plain words if it must). Pure.
 */
export function concreteBlockFor(readiness, need) {
  if (need === "footwear") return "Concrete has no footwear plate — choose Marathon.";
  if (!readiness || !need || !PLATE_LABEL[need]) return null;
  if (readiness[need]) return null;
  const what = need === "bag" ? "the bag on the plinth photo on House Styles › Concrete › Bags" : need === "set" ? "the black tracksuit photo on House Styles › Concrete › Clothing" : "the pink pants photo on House Styles › Concrete › Clothing";
  return `${PLATE_LABEL[need]} is not approved yet — upload ${what}, then approve the plate.`;
}

/**
 * Concrete is clothing only (its plates are garment plates). A Black Friday row carries `kind`; a New Arrivals
 * item carries `division` ("clothing" | "footwear"); a product record carries `category` / `productType`. Pure.
 */
export function isClothingProduct(p) {
  if (!p || typeof p !== "object") return true; // unknown: ask (the server refuses a non-garment in plain words)
  // A New Arrivals item carries the product summary (with its categoryKey) under `product`.
  const src = p.product && typeof p.product === "object" ? { ...p.product, ...p, categoryKey: p.categoryKey || p.product.categoryKey } : p;
  // The generator's own rule (style-kit-catalogue isGarment): the catalogue key decides, else the top category.
  if (src.categoryKey || src.category || src.productType) return isGarment(src);
  // A Black Friday row: its kind.
  if (typeof src.kind === "string" && src.kind) return src.kind === "clothing";
  return true; // nothing known: ask
}

/** The chooser's starting choice: the house the product's last photo was made in, else its division. Pure. */
export const startLookFor = (p) => (p && (p.houseStyle === LOOK_CONCRETE || p.houseStyle === LOOK_MARATHON) ? p.houseStyle : defaultLookFor(p));

/** The house of a New Arrivals item's shown generation (its last one), or null. Pure. */
export function lastHouseOf(item) {
  const g = item && item.generations && typeof item.generations === "object" ? item.generations : null;
  if (!g) return null;
  const list = Object.entries(g).filter(([, v]) => v && typeof v === "object").map(([id, v]) => ({ id, ...v }));
  const cur = list.find((x) => x.id === item.currentGen) || list.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))[0];
  return cur ? houseStyleOf(cur) : null;
}

/** Said when a non-clothing product is made in Marathon without asking. */
export const MARATHON_ONLY_NOTE = "Concrete has no plate for this kind (footwear) — made in Marathon";

/**
 * Can this product be made in Concrete? Garments (PLATE-SINGLE / PLATE-SET) and bags, caps and accessories (PLATE-BAG,
 * the plinth); footwear has no Concrete plate, so it is Marathon. The plate it needs decides (concretePlateNeed); with no catalogue key, the garment
 * rule (isClothingProduct). Pure.
 */
export function concreteCapable(p) {
  const need = concretePlateNeed(p && p.product && typeof p.product === "object" ? { ...p.product, ...p, categoryKey: p.categoryKey || p.product.categoryKey } : p);
  if (need === "single" || need === "set" || need === "bag") return true;
  if (need === "footwear") return false;
  return isClothingProduct(p);
}

/** A generation failure in plain words for the card (never just "failed"). Pure. */
export function plainFailure(reason) {
  const r = String(reason || "").replace(/^No photo — /, "").trim();
  if (!r) return "the photo could not be made (no reason was recorded)";
  if (/PLATE-(SINGLE|SET) is not approved yet|no approved plate/i.test(r)) return "Concrete has no background plate yet — upload the Concrete reference photos on House Styles and approve the plates";
  if (/has no Concrete plate|clothing plates only/i.test(r)) return "Concrete has no plate for this kind of product — choose Marathon for it";
  if (/prepaid credit has run out|402/i.test(r)) return "the Gemini credit has run out — top it up, then tap again";
  if (/busy|429|503|overloaded/i.test(r)) return "the photo service was busy — tap again";
  if (/paused/i.test(r)) return "generation is paused on the New Arrivals card";
  return r.length > 160 ? `${r.slice(0, 157)}…` : r;
}
