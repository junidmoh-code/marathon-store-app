// ── THE HOUSE STYLE CHOOSER: MARATHON | CONCRETE (Junid, 30 Nov 2026) ─────────
// Every Generate / Regenerate asks, at the tap, which house style: Marathon — the house style exactly as it is — or
// Concrete — the fixed Concrete plate (the garment steamed by Gemini on white, then hung on the approved plate by
// code; clothing only). The chooser opens on the product's own division (Concrete-only products → Concrete, every
// other product → Marathon); Junid always picks. A bulk Generate asks once for the whole batch. Nothing is
// remembered between taps. The chooser itself is src/components/shared/LookAsk.jsx.
import { isConcreteProduct } from "./concreteListing.js";

export const LOOK_MARATHON = "marathon";
export const LOOK_CONCRETE = "concrete";
export const LOOKS = Object.freeze([LOOK_MARATHON, LOOK_CONCRETE]);
export const LOOK_LABEL = Object.freeze({ marathon: "Marathon", concrete: "Concrete" });
export const LOOK_HINT = Object.freeze({
  marathon: "Marathon house style, as it is now",
  concrete: "Concrete fixed plate — only the garment changes (clothing only)",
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
 * The plates' readiness as the chooser shows it: { ready, single, set } from a concretePlates "get" answer, or
 * null when unknown (not an owner, offline). Pure.
 */
export function plateReadiness(plates) {
  if (!plates || typeof plates !== "object") return null;
  const single = !!(plates.single && plates.single.approved);
  const set = !!(plates.set && plates.set.approved);
  return { ready: single || set, single, set };
}
