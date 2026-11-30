// ─── STYLE KIT CATALOGUE — ONE KIT PER CATALOGUE CATEGORY (Junid, 20 Nov 2026) ─
// The single source of truth for "which Style Kit does this product use".
// Imported by the app (the Style Kit Catalogue: counts, assignment), by the
// Shopify / AI Studio publisher (functions/index.js generateProductPhotos) and
// by the ONE shared generator New Arrivals and Black Friday call
// (newArrivals/studio/studio.mjs) — so the three can never route differently.
//
// PURE. No I/O, no Firebase, no network.
//
// WHERE IT LIVES (RTDB, super-admin only — database.rules.json aiAssistant/styleKit):
//   /aiAssistant/styleKit/{kitKey} = { label?, parent?, prompt?, refs:{refId:{url,path,enabled,addedAt,…}} }
//   /aiAssistant/styleKit/_routes/categories/{categoryKey} = kitKey   (Junid's re-assignment of a category)
//   /aiAssistant/styleKit/_routes/products/{pid}           = kitKey   (Junid's assignment of one product)
// "sneaker" and "clothing" are the two kits that existed before the Catalogue;
// their keys, refs and prompts are unchanged.
//
// ROUTING (every Generate): the product's own assignment, else its category's
// kit, then that kit's parent chain, then the house-style default (the old
// sneaker/clothing choice, byte-for-byte). A kit with NO ENABLED REFERENCES is
// skipped — a new, empty kit never changes a single generation until Junid has
// put photos in it.

export const ROUTES_KEY = "_routes";
export const MAX_REFS_SENT = 6; // KEEP IN SYNC with HOUSE_MAX_REFS (functions/index.js) — "first 6 sent"

/** The two kits that were the whole Style Kit before the Catalogue. Their behaviour is the default. */
export const BASE_KITS = Object.freeze(["sneaker", "clothing"]);

// The built-in kits, one per catalogue category Junid named (and the ones the
// live taxonomy holds). `parent` is the next kit tried when this one has no
// enabled references; null = straight to the house-style default.
export const BUILTIN_KITS = Object.freeze([
  { key: "sneaker",    label: "Sneakers",    parent: null },
  { key: "slides",     label: "Slides",      parent: "sneaker" },
  { key: "boots",      label: "Boots",       parent: "sneaker" },
  { key: "clothing",   label: "Clothing",    parent: null },
  { key: "jerseys",    label: "Jerseys",     parent: "clothing" },
  { key: "tracksuits", label: "Tracksuits",  parent: "clothing" },
  { key: "caps",       label: "Caps",        parent: null },
  { key: "beanies",    label: "Beanies",     parent: null },
  { key: "sunglasses", label: "Sunglasses",  parent: "accessories" },
  { key: "perfumes",   label: "Perfumes",    parent: null },
  { key: "bags",       label: "Bags",        parent: "accessories" },
  { key: "belts",      label: "Belts",       parent: "accessories" },
  { key: "watches",    label: "Watches",     parent: "accessories" },
  { key: "jewellery",  label: "Jewellery",   parent: "accessories" },
  { key: "accessories", label: "Accessories", parent: null },
].map(Object.freeze));
const BUILTIN = Object.fromEntries(BUILTIN_KITS.map((k) => [k.key, k]));

// Every catalogue category (taxonomy categoryKey) → its kit. A key not listed
// falls back on the product's legacy fields below.
export const CATEGORY_KIT = Object.freeze({
  "sneakers": "sneaker", "running-shoes": "sneaker", "kids-shoes": "sneaker", "designer-shoes": "sneaker",
  "loafers": "sneaker", "soccer-boots": "sneaker",
  "boots": "boots",
  "slides": "slides", "sandals": "slides",
  "soccer-jerseys": "jerseys", "baseball-shirts": "jerseys",
  "tracksuits": "tracksuits", "ladies-tracksuits": "tracksuits",
  "caps-beanies": "caps", "fitted-caps": "caps", "caps": "caps", "visors": "caps",
  "beanies": "beanies",
  "sunglasses": "sunglasses",
  "perfumes": "perfumes",
  "bags": "bags",
  "belts": "belts",
  "watches": "watches",
  "chains-bracelets": "jewellery",
  "gloves": "accessories", "iphone": "accessories",
  "t-shirts": "clothing", "golf-t-shirts": "clothing", "hoodies": "clothing", "sweaters": "clothing",
  "jackets": "clothing", "pants": "clothing", "jeans": "clothing", "shorts": "clothing",
  "cargo-pants": "clothing", "basketball-vests": "clothing", "dresses": "clothing", "underwear": "clothing",
  "shirts": "clothing", "suits": "clothing",
});

// Products with no categoryKey: the legacy subcategory, then the top category.
const SUBCATEGORY_KIT = Object.freeze({
  "Sneakers": "sneaker", "Soccer Boots": "sneaker", "Boots": "boots", "Sandals & Slides": "slides", "Slides": "slides",
  "Jerseys": "jerseys", "Tracksuits & Sets": "tracksuits",
  "Caps & Hats": "caps", "Caps": "caps", "Hats": "caps", "Beanies": "beanies",
  "Eyewear": "sunglasses", "Perfume": "perfumes", "Bags": "bags", "Belts": "belts",
  "Watches": "watches", "Jewellery": "jewellery", "Gloves": "accessories", "Balaclavas & Masks": "accessories",
});
const TOP_KIT = Object.freeze({ Footwear: "sneaker", Clothing: "clothing", Accessories: "accessories", Perfume: "perfumes" });
const NAME_KIT = Object.freeze([
  [/\b(perfume|eau de|edp|edt|cologne|fragrance)\b/i, "perfumes"],
  [/\bbeanies?\b/i, "beanies"],
  [/\b(caps?|snapback|trucker|visors?|bucket hat)\b/i, "caps"],
  [/\b(sunglass(es)?|shades|eyewear)\b/i, "sunglasses"],
  [/\bbelts?\b/i, "belts"],
  [/\bwatch(es)?\b/i, "watches"],
  [/\b(chains?|bracelets?|necklaces?|pendants?)\b/i, "jewellery"],
  [/\b(bags?|backpacks?|pouch|sling bag|duffel)\b/i, "bags"],
]);
const BEANIE_RE = /\bbeanies?\b/i;

const str = (v) => (typeof v === "string" ? v.trim() : "");
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** The house-style default — EXACTLY the choice generateProductPhotos made before the Catalogue. Pure. */
export function defaultTemplate(product) {
  const p = product || {};
  return p.category === "Clothing" || p.productType === "clothing" ? "clothing" : "sneaker";
}

/** The kit a product's CATEGORY maps to by default (no Junid override). null = none. Pure. */
export function defaultCategoryKit(product) {
  const p = product || {};
  const key = str(p.categoryKey);
  const name = str(p.name);
  let kit = key ? CATEGORY_KIT[key] || null : null;
  if (!kit && !key) kit = SUBCATEGORY_KIT[str(p.subcategory)] || null;
  if (!kit && !key) {
    for (const [re, k] of NAME_KIT) if (re.test(name)) { kit = k; break; }
  }
  if (!kit) kit = TOP_KIT[str(p.category)] || null;
  // "Caps & Beanies" is one taxonomy category: a beanie goes to Beanies.
  if (kit === "caps" && BEANIE_RE.test(name)) kit = "beanies";
  return kit;
}

/** A kit key Junid may create: lowercase letters, digits and dashes, not a reserved/built-in key. Pure. */
export function slugKitKey(label) {
  return str(label).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

/**
 * Every kit the node knows: the built-ins (label/parent overridable) plus the
 * sub-categories Junid made (any non-reserved child carrying a label). Pure.
 * → { [key]: { key, label, parent, builtin, custom } }
 */
export function kitDefs(node) {
  const n = isObj(node) ? node : {};
  const out = {};
  for (const b of BUILTIN_KITS) {
    const v = isObj(n[b.key]) ? n[b.key] : {};
    out[b.key] = { key: b.key, label: str(v.label) || b.label, parent: b.parent, builtin: true, custom: false };
  }
  for (const [key, v] of Object.entries(n)) {
    if (key.startsWith("_") || out[key] || !isObj(v) || !str(v.label)) continue;
    out[key] = { key, label: str(v.label), parent: str(v.parent) || null, builtin: false, custom: true };
  }
  // A parent that does not exist (deleted) is dropped, never followed.
  for (const k of Object.values(out)) if (k.parent && !out[k.parent]) k.parent = null;
  return out;
}

/** The enabled references of one kit, oldest first (the order "first 6 sent" means). Pure. */
export function enabledRefs(node, kitKey) {
  const t = isObj(node) && isObj(node[kitKey]) ? node[kitKey] : {};
  return Object.entries(isObj(t.refs) ? t.refs : {})
    .filter(([, r]) => r && r.url && r.enabled !== false)
    .sort(([, a], [, b]) => (a.addedAt || 0) - (b.addedAt || 0))
    .map(([id, r]) => ({ id, ...r }));
}

/** The kit a category is assigned to: Junid's re-assignment, else the default map. Pure. */
export function categoryKitOf(node, categoryKey) {
  const defs = kitDefs(node);
  const routed = str(node?.[ROUTES_KEY]?.categories?.[categoryKey]);
  if (routed && defs[routed]) return routed;
  return CATEGORY_KIT[categoryKey] || null;
}

/**
 * The kits tried for this product, most specific first, ending with the
 * house-style default. Pure.
 *   1. Junid's assignment of THIS product
 *   2. its category's kit (Junid's re-assignment, else the default map / legacy fields)
 *   3. each kit's parent, in turn
 *   4. the house-style default (sneaker | clothing — the pre-Catalogue choice)
 */
export function kitChain(product, pid, node) {
  const defs = kitDefs(node);
  const chain = [];
  const push = (k) => { let cur = k, guard = 0; while (cur && defs[cur] && !chain.includes(cur) && guard++ < 10) { chain.push(cur); cur = defs[cur].parent; } };
  const own = str(pid) ? str(node?.[ROUTES_KEY]?.products?.[pid]) : "";
  if (own && defs[own]) push(own);
  const key = str(product?.categoryKey);
  const routedCat = key ? str(node?.[ROUTES_KEY]?.categories?.[key]) : "";
  push(routedCat && defs[routedCat] ? routedCat : defaultCategoryKit(product));
  const fallback = defaultTemplate(product);
  if (!chain.includes(fallback)) chain.push(fallback);
  return chain;
}

/** The kit a product is COVERED by (its first kit, whether or not it has photos yet). Pure. */
export function coveringKit(product, pid, node) {
  return kitChain(product, pid, node)[0];
}

/**
 * The kit that will actually drive this product's generation: the first in its
 * chain with at least one enabled reference, else the house-style default.
 * → { kit, label, chain, base, dedicated, refs (enabled, oldest first), prompt, promptFamily }
 *   dedicated: false when the result is one of the two pre-Catalogue kits.
 */
export function resolveKit(product, pid, node) {
  const defs = kitDefs(node);
  const chain = kitChain(product, pid, node);
  // The house-style default — never "whatever came last in the chain" (a product hand-assigned to Clothing
  // whose category kit is Caps would otherwise fall to an empty Caps).
  const fallback = defaultTemplate(product);
  const kit = chain.find((k) => enabledRefs(node, k).length > 0) || fallback;
  const { prompt, family } = promptFor(node, kit);
  return {
    kit, label: defs[kit]?.label || kit, chain, base: BASE_KITS.includes(kit) ? kit : null,
    dedicated: !BASE_KITS.includes(kit), refs: enabledRefs(node, kit), prompt, promptFamily: family,
  };
}

/**
 * The locked prompt for a kit: its own saved prompt; else the nearest parent's
 * saved prompt; a kit under Sneakers / Clothing inherits that kit's default;
 * any other kit gets the generic house prompt. Pure.
 * family: "sneaker" | "clothing" | "generic" — decides whether a box photo is sent.
 */
export function promptFor(node, kitKey) {
  const defs = kitDefs(node);
  let cur = kitKey, guard = 0, custom = null;
  while (cur && defs[cur] && guard++ < 10) {
    const saved = str(node?.[cur]?.prompt);
    if (!custom && saved) custom = saved;
    if (BASE_KITS.includes(cur)) return { prompt: custom || HOUSE_DEFAULT_PROMPTS[cur], family: cur };
    cur = defs[cur].parent;
  }
  return { prompt: custom || HOUSE_PROMPT_GENERIC, family: "generic" };
}

/** How many products each kit covers (coveringKit), for the Catalogue. Pure. → { [kit]: n } */
export function kitCounts(products, node) {
  const out = {};
  // A { pid: product } map (the server) or an array of { id, … } (the app's products list).
  const rows = Array.isArray(products) ? products.map((p) => [p && p.id, p]) : Object.entries(products || {});
  for (const [pid, p] of rows) {
    if (!p || p.deleted || p.archived) continue;
    const k = coveringKit(p, pid, node);
    out[k] = (out[k] || 0) + 1;
  }
  return out;
}

// ── THE PROMPTS ─────────────────────────────────────────────────────────────
// The sneaker and clothing defaults are the pre-Catalogue code defaults, moved
// here unchanged from functions/index.js (HOUSE_PROMPT_*) so the panel and the
// function read the SAME text (they were two hand-synced copies).
export const HOUSE_PROMPT_CLOTHING = [
  "You are re-shooting a product photo in our store's signature house style. The STYLE REFERENCE",
  "images show our exact studio scene — recreate that scene precisely: the same backdrop and wall,",
  "the same hangers and display hardware, the same lighting direction, softness and colour grade,",
  "the same camera height, distance, angle and framing, and the same layout and spacing. The output",
  "must look like it was shot in the SAME session, in the SAME spot, with the SAME lighting rig as",
  "the references.",
  "CRITICAL — the references define ONLY the scene and styling. The garments shown in the references",
  "are DIFFERENT products: none of their design, colour, fabric, branding or details may appear in",
  "the output.",
  "The PRODUCT image shows the actual item to photograph. Keep the product's design EXACTLY —",
  "identical shape, proportions, colour, materials, patterns, logos and text. Never redesign,",
  "restyle, recolour, or invent details the real product does not have. Render every brand wordmark",
  "and logo crisply and correctly — properly letter-formed, correctly spelled, matching the real",
  "brand's exact lettering; never garbled, warped or fake-looking.",
  "Present the garments as a coordinated SET, displayed exactly the way the reference sets are",
  "displayed — every piece visible in the product photo (e.g. hoodie and matching joggers) arranged",
  "together in the same configuration, on the same hangers, with the same spacing as the references.",
  "If the product photo shows a single piece, present just that piece in the identical scene and",
  "position. Settle out the creases a garment picks up from packing, folding or a hanger — but anything",
  "set into the cloth by WEAR stays. Natural drape, squared shoulders and straight hems; nothing cropped",
  "or cut off.",
  "Render the product's colours as the ITEM ACTUALLY IS — never washed out or over-exposed by the",
  "rendering, and never freshened either: colour genuinely lost to fading or yellowing stays lost. Darks",
  "must not be lifted or greyed by the exposure. Match the exposure and white balance of the reference",
  "scene so the product sits naturally in its lighting. Tack-sharp focus and fine detail throughout; a",
  "photorealistic result indistinguishable from a real photo of THIS item taken in our studio.",
].join(" ");

export const HOUSE_PROMPT_SNEAKER = [
  "You are re-shooting a product photo in our store's signature house style. The STYLE REFERENCE",
  "images show our exact studio scene — recreate it precisely: the same backdrop, surface, lighting",
  "direction, softness and colour grade, the same camera height, angle and framing, and the same",
  "shoe-and-box composition and spacing as the references. The output must look like it was shot in",
  "the SAME session, in the SAME spot, with the SAME lighting rig.",
  "CRITICAL — the references define ONLY the scene, layout and styling. The sneakers and boxes shown",
  "in them are DIFFERENT products: none of their design, colourway or branding may appear in the",
  "output.",
  "The PRODUCT image shows the actual sneaker to photograph. Keep its design EXACTLY — identical",
  "shape, proportions, colourway, materials, patterns, logos and text. Show the OUTER (lateral)",
  "branded display side facing the camera, keeping the SAME side and SAME left/right facing as the",
  "product photo — never flip, mirror or rotate to the plain inner side. Never redesign or invent",
  "details.",
  "Display the sneaker WITH its retail box, positioned exactly as the boxes are positioned in the",
  "references. If a BOX image is provided, reproduce that exact box — its true colours, graphics,",
  "logos and label text, correctly spelled and crisply rendered. If no box image is provided, show",
  "this exact model's authentic retail box using your knowledge of the real product; keep all box",
  "text and branding accurate and legible, and never invent box artwork that doesn't exist.",
  "Colours as the ITEM ACTUALLY IS — darks not lifted or greyed by the exposure, and colour genuinely",
  "lost to fading left lost; match the reference scene's exposure and white balance. Tack-sharp focus",
  "and detail; a photorealistic result indistinguishable from a real photo of THIS item in our studio.",
].join(" ");

// Every kit that is not under Sneakers or Clothing (Caps, Perfumes, Bags, …)
// until Junid saves its own prompt in the panel.
export const HOUSE_PROMPT_GENERIC = [
  "You are re-shooting a product photo in our store's signature house style. The STYLE REFERENCE",
  "images show exactly how we photograph this kind of product — recreate their scene precisely: the",
  "same backdrop, surface and display props, the same lighting direction, softness and colour grade,",
  "the same camera height, angle and distance, and the same framing and position of the product in",
  "the frame. The output must look like it was shot in the SAME session as the references.",
  "CRITICAL — the references set ONLY the scene, the angle, the lighting and the framing. The products",
  "shown in them are DIFFERENT items: never copy their design, colour, logo, text, shape or any detail",
  "into the output.",
  "The PRODUCT image shows the REAL item to photograph. Keep it EXACTLY — the same kind of product, the",
  "same colour or colours, the same logos and text, the same shape and proportions, the same materials,",
  "hardware, stitching and every detail. Never redesign, restyle, recolour, simplify or invent details,",
  "and never turn it into a different product. Render every logo and wordmark crisply and correctly",
  "spelled, matching the real brand's lettering.",
  "If a BOX image is provided, show that exact box beside the product the way the references show",
  "packaging; if none is provided, do not add a box or any object that is not in the product photo.",
  "Colours as the ITEM ACTUALLY IS — never washed out, brightened or shifted, darks not lifted or",
  "greyed; match the reference scene's exposure and white balance. Tack-sharp focus and fine detail; a",
  "photorealistic result indistinguishable from a real photo of THIS item in our studio.",
].join(" ");

export const HOUSE_DEFAULT_PROMPTS = Object.freeze({ clothing: HOUSE_PROMPT_CLOTHING, sneaker: HOUSE_PROMPT_SNEAKER });

// ── THE DRIFT CHECK (Junid, 20 Nov 2026) ────────────────────────────────────
// After every generation the result is compared with the ORIGINAL staff photo.
// Drifted → one retry; drifted again → the product's own cut-out is used.
export const DRIFT_MODEL = "gemini-3.7-flash";
export const DRIFT_PROMPT = [
  "You are checking an AI product photo for a shop. IMAGE 1 is the shop's own photo of the REAL product.",
  "IMAGE 2 is a new studio photo that must show THE SAME physical item.",
  "Ignore everything that is allowed to change: the background, the display props, the lighting, the camera",
  "angle, the framing, the size in the frame, creases, and any retail box or packaging.",
  "Judge ONLY the product itself: is it the same kind of product, with the same colour or colours, the same",
  "logos, text and graphics, the same shape and proportions, and the same distinctive details (straps,",
  "hardware, stitching, panels, lenses, cap, label)?",
  "Answer \"drifted\" ONLY for a clear difference a customer would notice — a different colour, a missing,",
  "changed or invented logo or graphic, a different shape, or a different product. Small rendering",
  "differences and details simply hidden by the new angle are \"same\".",
  "Reply with JSON only: {\"verdict\":\"same\"|\"drifted\",\"issues\":\"<one short sentence, empty if same>\"}",
].join(" ");

/** Read the drift model's text answer. Unreadable → null (unchecked, never a drift). Pure. */
export function parseDriftAnswer(text) {
  const t = String(text || "");
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    const v = String(j.verdict || "").toLowerCase();
    if (v !== "same" && v !== "drifted") return null;
    return { drift: v === "drifted", issues: String(j.issues || "").slice(0, 200) };
  } catch { return null; }
}

// ── THE GARMENT FINISH + THE GARMENT QUALITY CHECK (Junid, 21 Nov 2026) ─────
// Junid called a brown knit polo (white collar) unprofessional: creased, hung
// crooked, and the layout diagram's rectangle drawn into the wall. Every
// clothing generation — T-shirts, polos, hoodies, jerseys, tracksuits, all of
// them — now carries GARMENT_FINISH, and every one is checked after it is made
// for the four faults he named PLUS the drift check's "same product". One call,
// one answer. Failed → ONE retry told exactly what to fix → failed again → the
// product cut out of its own photo. A failed image is never kept as the photo.

/** Clothing — the products the garment finish and the garment check apply to. Pure. */
export function isGarment(product) {
  const p = product || {};
  // A catalogue key that maps to a kit decides (a "Clothing" product filed under caps or bags is not a garment);
  // only a product with no such key falls back on its top category.
  const kit = CATEGORY_KIT[str(p.categoryKey)];
  if (kit) return kit === "clothing" || kit === "jerseys" || kit === "tracksuits";
  return p.category === "Clothing" || p.productType === "clothing";
}

// THE STEAM (Junid, 29 Nov 2026, second brief): steaming is the PRIMARY instruction for every garment — the
// first paragraph of the prompt, not a footnote. The 28 Nov photos copied the staff photo's creases because the
// old wording ("keep … textures exactly", "if unsure, keep it") told the model to copy the fabric as photographed.
// Restored 29 Nov 2026 evening (docs/steam-live-path.md): #1037 had replaced it with a "fidelity first" paragraph
// ("reproduce … exactly"), and the live regenerates copied every crease again. Junid's rule stands: wrinkles and
// handling creases removed; sewn pleats, seams, hems, pockets, drawstrings, straps, logos, hardware kept; nothing
// added; colour shifts acceptable.
//
// FIT, POCKETS, PROPORTIONS (Junid, 30 Nov 2026 — docs/steam-live-path.md Part 2): the baggy 9160# pants came back
// as slim straight-cut trousers, the green pair's button-flap pockets as slanted pockets, the wide short pink 2375#
// as long and narrow. "Hangs straight and symmetrical … legs falling straight down and parallel" is gone ("hanging
// naturally on the hanger"); the three rules below are in BOTH candidate prompts, in Junid's words. Never "when in
// doubt, preserve the original" or "do not generate a new version": that made Gemini hand the photo back.
export const GARMENT_FIT = [
  "Keep the garment's exact fit and volume. A baggy or wide-leg garment must stay just as baggy and wide: same leg",
  "width from hip to hem, same drape and fullness. Removing creases means smoothing the fabric surface, not",
  "tightening, slimming or tailoring the garment.",
].join(" ");
export const GARMENT_POCKETS = "Pockets, flaps, buttons and closures must match the original exactly in type, shape and position.";
export const GARMENT_PROPORTIONS = [
  "Keep the garment's exact proportions: the same length relative to its width as in the original photo. Do not",
  "lengthen, stretch or elongate it to fill the frame. Leave natural space around the garment rather than enlarging it.",
].join(" ");
const FULL_FRAME = [
  "FULL FRAME: one photograph filling the whole frame with the house background edge to edge — never a white or",
  "light card, border, letterbox or a cut-out pasted onto a background, and no rectangle, guide line or text.",
].join(" ");
const LIGHT = "LIGHT: soft studio light matching the house-style Marathon wall, with a subtle soft shadow of the garment on the wall.";

// CANDIDATE "house": the steam-first prompt of 29 Nov, with the 30 Nov fixes.
const HOUSE_STEAM = [
  "THE MAIN JOB — STEAM THE GARMENT. The garment must look freshly steamed and pressed: every visible wrinkle,",
  "crumple and crease from handling is removed and the fabric is smooth. The GARMENT PHOTO shows the garment",
  "creased from being packed, folded and hung — those creases are NOT part of the garment. Do NOT copy the fabric",
  "as it is photographed: redraw every panel of it smooth, the way it looks straight off a professional",
  "steamer — no folds, no crumpling, no bunching, no diagonal pull lines, no creases across the legs, knees,",
  "sleeves or body. The garment is hanging naturally on the hanger. A result whose fabric still shows the creases of",
  "the GARMENT PHOTO is a failure — and so is returning the GARMENT PHOTO itself or a lightly edited copy of it:",
  "the result is a NEW photograph, the garment re-rendered steamed on the BACKGROUND PLATE.",
  `FIT AND VOLUME: ${GARMENT_FIT}`,
].join(" ");
const HOUSE_KEEP = [
  "WHAT STAYS: sewn pleats, seams, hems, pockets, drawstrings, straps, logos and hardware stay as they are on the",
  `garment, in the same place; nothing is added. ${GARMENT_POCKETS} Everything else about the fabric is steamed smooth. A seam (a`,
  "knee panel seam across the leg, a side seam) stays as ONE clean stitched line with smooth fabric right up to it",
  "on both sides: any crumpling, puckering or folds beside a seam, at the knees or at the hem are handling creases",
  "and are steamed out.",
  `PROPORTIONS: ${GARMENT_PROPORTIONS}`,
  FULL_FRAME,
  LIGHT,
].join(" ");

// CANDIDATE "master": Junid's own master prompt (30 Nov 2026), adapted to the pipeline — point 3 is the house
// presentation (the plate, the hanger, the framing), unchanged; the card path puts its compose and PLACEMENT there.
const MASTER_STEAM = [
  "Make the clothing look professionally steamed, as if just prepared for a premium clothing store catalogue.",
  "1. Fabric treatment: remove visible wrinkles, unwanted creases, folding marks and compression lines. Smooth the",
  "fabric naturally into a clean, professionally steamed appearance. Preserve the fabric's texture, grain, thickness",
  "and material. Keep natural shadows and subtle contours so it looks real, never plastic, flat or painted.",
  "2. Preserve every product detail: exact shape, silhouette and proportions; original colour, shade and wash; all",
  "stitching, seams, hems, pockets, zippers, buttons, drawstrings, elastic waistbands, logos, prints and embroidery;",
  `same fit, length, width and construction. Add or remove no product detail. ${GARMENT_FIT} ${GARMENT_POCKETS} ${GARMENT_PROPORTIONS}`,
].join(" ");
export const MASTER_PRESENTATION_HEAD = "3. Presentation — the house look:";
const MASTER_RESULT = "4. Result: the exact same physical product after professional steaming, photorealistic, suitable for a premium online store.";
// The Style Kit kits and the Shopify publisher put their own scene prompt between the steam and this tail, and the
// kit's references decide the hanger — so their tail is unnumbered and names no hanger (Sonnet review, #1042).
const MASTER_KEEP = [FULL_FRAME, LIGHT, MASTER_RESULT.replace(/^4\. Result: /, "RESULT: ")].join(" ");

/** The two candidates (30 Nov 2026 bake-off). steam = what goes FIRST; keep = what closes the prompt. */
export const GARMENT_PROMPTS = Object.freeze({
  house: Object.freeze({ steam: HOUSE_STEAM, keep: HOUSE_KEEP, fullFrame: FULL_FRAME, light: LIGHT, result: null }),
  master: Object.freeze({ steam: MASTER_STEAM, keep: MASTER_KEEP, fullFrame: FULL_FRAME, light: LIGHT, result: MASTER_RESULT }),
});
/** The live garment prompt — the Style Kit clothing kits and the Shopify publisher send the same words. */
// The bake-off on the live card (30 Nov 2026, docs/steam-live-path.md §7): master steamed smoother and kept every
// detail (pink 2375#'s leopard print, green 9160#'s button-flap pockets); house lost the print and left 9160# creased.
export const GARMENT_PROMPT_LIVE = "master";
export const GARMENT_STEAM = GARMENT_PROMPTS[GARMENT_PROMPT_LIVE].steam;
export const GARMENT_KEEP = GARMENT_PROMPTS[GARMENT_PROMPT_LIVE].keep;
/** For a single-paragraph slot (Style Kit clothing kits, the Shopify publisher): the steam first, then what stays. */
export const GARMENT_FINISH = `${GARMENT_STEAM} ${GARMENT_KEEP}`;

// The faults the check may name. "product" and "colour" are the drift check's; the rest are Junid's 21 Nov list.
export const GARMENT_FAULTS = Object.freeze(["product", "colour", "lines", "wrinkles", "tilt"]);

export const GARMENT_CHECK_PROMPT = [
  "You are checking an AI studio photo of a CLOTHING item for a shop before it is posted. IMAGE 1 is the shop's",
  "own photo of the REAL garment. IMAGE 2 is the new studio photo, which must show THE SAME garment, professionally.",
  "The background, hanger, lighting, framing and size in the frame are allowed to change. Report each fault that",
  "a customer would clearly notice in IMAGE 2:",
  "\"product\" — a different garment, or a missing, changed or invented logo, graphic, print or detail;",
  "\"colour\" — the body colour, collar colour, trims or button colour differ from IMAGE 1;",
  "\"lines\" — any rectangle, frame line, border, box outline, dashed or guide line, grid, label or text in the",
  "picture that is not part of the garment or the backdrop (the backdrop's own mesh, rails and posts are fine);",
  "\"wrinkles\" — clearly visible wrinkles, creases, fold lines or crumpling on the garment: soft uneven ripples,",
  "diagonal creases, crumpled areas or a fold with a raised ridge. Knit texture, ribbing, pleats and designed seams",
  "are NOT wrinkles, and a straight, even line running across the garment that is also in IMAGE 1 (a knit panel",
  "join, seam, stripe or rib line) is part of the design, NOT a wrinkle. Creasing WORN INTO the fabric by use that",
  "is also in IMAGE 1 (a permanent elbow or knee break, a stretched hem) is the item's real condition and must stay,",
  "so it is NOT a fault — but packing creases, fold lines and hanger creases are ALWAYS faults;",
  "\"tilt\" — the garment hangs tilted, leaning, twisted or clearly off-centre, or its shoulders or hem are not level.",
  "Small rendering differences and details hidden by the angle are not faults.",
  "Reply with JSON only: {\"faults\":[<zero or more of \"product\",\"colour\",\"lines\",\"wrinkles\",\"tilt\">],",
  "\"issues\":\"<one short sentence naming what is wrong, empty if nothing>\"}",
].join(" ");

/**
 * Read the garment check's answer. Unreadable → null (unchecked, never a fail).
 * → { drift (= failed), faults: [...], issues }  Pure.
 */
export function parseGarmentAnswer(text) {
  const t = String(text || "");
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    if (!Array.isArray(j.faults)) return null;
    const faults = GARMENT_FAULTS.filter((f) => j.faults.map((x) => String(x).toLowerCase().trim()).includes(f));
    return { drift: faults.length > 0, faults, issues: String(j.issues || "").slice(0, 200) };
  } catch { return null; }
}

const FIX_TEXT = Object.freeze({
  product: "it CHANGED THE GARMENT — this time the garment is exactly the one in the product photo, every logo, print and detail as it is",
  colour: "the COLOUR DRIFTED — this time the body colour, collar colour, trims and buttons are exactly as in the product photo",
  lines: "it DREW A RECTANGLE OR LINES into the picture — this time the picture holds only the backdrop and the garment, with no rectangle, frame line, border, box, guide line or text anywhere",
  wrinkles: "the garment was LEFT WRINKLED — this time it is freshly steamed and pressed, with no wrinkle, crease or fold line, the fabric smooth and its texture sharp (every seam, panel line, stripe, collar and trim the garment is MADE with stays exactly as in the product photo)",
  tilt: "the garment HUNG CROOKED — this time it hangs perfectly straight and centred, shoulders level and symmetrical, hem straight, sleeves falling evenly",
});

/** The fix the retry is told, from the faults the check found. null when there is nothing to fix. Pure. */
export function garmentFixNote(faults) {
  const fs = GARMENT_FAULTS.filter((f) => (faults || []).includes(f));
  if (!fs.length) return null;
  return `FIX FROM THE LAST ATTEMPT (it failed the quality check): ${fs.map((f) => FIX_TEXT[f]).join("; ")}.`;
}

// ── THE FIDELITY CHECK (29 Nov 2026) — MANUAL TOOL ONLY ──────────────────────
// One cheap vision call compares the source photo with a result and answers in fixed JSON. It is NOT run on
// generation any more (docs/steam-live-path.md: one tap = one Gemini call, Junid approves by hand); only the
// manual scripts/newArrivals/fidelityRecheck.mjs uses it.
export const FIDELITY_MODEL = "gemini-3.7-flash";
export const FIDELITY_FIELDS = Object.freeze(["silhouette", "pockets", "closures", "details", "colourFamily"]);
export const FIDELITY_CHECK_PROMPT = [
  "You check AI studio photos for a clothing and footwear shop before they can be approved. IMAGE 1 is the shop's",
  "own photo of the REAL item. IMAGE 2 is the AI studio photo, which must show THE SAME item.",
  "ALLOWED in IMAGE 2 (never a fail): a different background; different lighting; wrinkles, creases and crumples",
  "from handling removed (steamed); the item hanging or standing straighter; a slight change of tone or",
  "brightness; a different size in the frame.",
  "Judge each field \"pass\" or \"fail\" by comparing IMAGE 2 with IMAGE 1:",
  "\"silhouette\" — the same cut and shape: the same fit and leg/sleeve width (wide stays wide, tapered stays",
  "tapered), the same length and proportions, the same type of item;",
  "\"pockets\" — the same pockets: the same number, type (flap, button-flap, slash, patch, welt, cargo) and position;",
  "\"closures\" — the same waistband, fly, buttons, zips, snaps, laces and drawstrings (a drawstring present in",
  "IMAGE 1 is present in IMAGE 2, and none is added);",
  "\"details\" — the same seams, panels, hems, logos, prints, labels and hardware, and NOTHING ADDED that IMAGE 1",
  "does not have (an added pressed centre crease, pocket, seam, trim or logo is a fail);",
  "\"colourFamily\" — the same colour family and roughly the same shade (khaki stays khaki, not cream or grey;",
  "a slight tone shift passes).",
  "A detail hidden in IMAGE 1 by a fold or the angle is not a fail. Be strict: a customer who received the item",
  "in IMAGE 1 after seeing IMAGE 2 must not feel misled.",
  "Reply with JSON only: {\"silhouette\":\"pass\"|\"fail\",\"pockets\":\"pass\"|\"fail\",\"closures\":\"pass\"|\"fail\",",
  "\"details\":\"pass\"|\"fail\",\"colourFamily\":\"pass\"|\"fail\",\"verdict\":\"pass\"|\"fail\",",
  "\"reason\":\"<one short sentence naming what differs, empty if pass>\"}",
].join(" ");

/**
 * Read the fidelity answer. → { pass, fields: { silhouette: true|false, … }, failed: [names], reason } or null
 * when unreadable. The verdict is a fail when ANY field fails, whatever the model put in "verdict". Pure.
 */
export function parseFidelityAnswer(text) {
  const m = String(text || "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  let j;
  try { j = JSON.parse(m[0]); } catch { return null; }
  const val = (v) => (String(v || "").toLowerCase().trim() === "pass" ? true : String(v || "").toLowerCase().trim() === "fail" ? false : null);
  const fields = {};
  for (const f of FIDELITY_FIELDS) { const v = val(j[f]); if (v === null) return null; fields[f] = v; }
  const failed = FIDELITY_FIELDS.filter((f) => !fields[f]);
  const verdict = val(j.verdict);
  const pass = failed.length === 0 && verdict !== false;
  return { pass, fields, failed: pass ? [] : (failed.length ? failed : ["details"]), reason: String(j.reason || "").slice(0, 240) };
}
