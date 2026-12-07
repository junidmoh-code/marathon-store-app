// ─── BOX KINDS — which products get a box, and which kind (Junid, 7 Dec 2026 19:18) ─────────────────────────────
// "Find box and Upload box must be on EVERY product that is not clothing … sneakers, watches, every accessory,
// glasses/sunglasses, perfume, belts, bags, caps, jewellery, everything. Only clothing has no box buttons."
//
// ONE helper for the app (every card, the product screens) and the server (boxFind, the Mac mini box finder):
// decided by an explicit CLOTHING list (the exclusion list), so a new non-clothing category gets the buttons on
// its own. Then the RIGHT KIND of box: a watch gets a watch box, glasses a case, perfume a perfume box, jewellery a
// jewellery box, a bag a dust bag, a cap a cap box — never a shoebox for a non-shoe.
//
// Read from the product's categoryKey first (products, New Arrivals), then the Black Friday row's kind
// (blackFriday/na.cjs kindOf), then the category, then the name. Pure, no imports: Vite and Node both load it.

/** Category keys that are CLOTHING: no box buttons. Everything else gets them. */
export const CLOTHING_KEYS = Object.freeze(new Set([
  "t-shirts", "golf-t-shirts", "shirts", "golf-shirts", "polos", "polo-shirts", "tops", "vests", "basketball-vests", "tank-tops",
  "hoodies", "sweatshirts", "sweaters", "jumpers", "knitwear", "cardigans",
  "pants", "track-pants", "joggers", "jeans", "trousers", "shorts", "swim-shorts", "swimwear", "leggings", "skirts",
  "tracksuits", "ladies-tracksuits", "kids-tracksuits", "sets", "two-piece-sets", "suits",
  "jackets", "puffer-jackets", "windbreakers", "coats", "gilets", "soccer-jerseys", "jerseys", "rugby-jerseys",
  "dresses", "underwear", "boxers", "socks", "pyjamas", "kids-clothing", "baby-clothing", "clothing",
  // Every Clothing key in the product catalogue (functions/createProduct/shared.generated.cjs) but the caps.
  "cargo-pants", "baseball-shirts", "sweaters", "jeans", "gloves",
]));

/** The box kinds: what the card calls it, what the web search asks for, the drawn box's shape. */
export const BOX_KINDS = Object.freeze({
  shoe: { label: "shoe box", search: "shoe box" },
  watch: { label: "watch box", search: "watch box" },
  glasses: { label: "glasses case", search: "sunglasses case" },
  perfume: { label: "perfume box", search: "perfume box" },
  jewellery: { label: "jewellery box", search: "jewelry box" },
  bag: { label: "dust bag", search: "dust bag" },
  cap: { label: "cap box", search: "cap box" },
  belt: { label: "belt box", search: "belt box" },
  wallet: { label: "wallet box", search: "wallet box" },
  gift: { label: "box", search: "box packaging" },
});

const KEY_KIND = Object.freeze({
  "sneakers": "shoe", "running-shoes": "shoe", "boots": "shoe", "soccer-boots": "shoe", "slides": "shoe", "loafers": "shoe",
  "kids-shoes": "shoe", "designer-shoes": "shoe", "sandals": "shoe", "shoes": "shoe", "footwear": "shoe",
  "caps-beanies": "cap", "fitted-caps": "cap", "caps": "cap", "beanies": "cap", "visors": "cap", "hats": "cap", "bucket-hats": "cap",
  "watches": "watch", "sunglasses": "glasses", "eyewear": "glasses", "glasses": "glasses",
  "perfumes": "perfume", "perfume": "perfume", "fragrances": "perfume", "colognes": "perfume",
  "bags": "bag", "backpacks": "bag", "handbags": "bag", "belts": "belt", "wallets": "wallet", "cardholders": "wallet",
  "chains-bracelets": "jewellery", "jewellery": "jewellery", "jewelry": "jewellery", "rings": "jewellery", "necklaces": "jewellery", "earrings": "jewellery",
});
// Black Friday's own kinds (blackFriday/na.cjs kindOf).
const BF_KIND = Object.freeze({
  sneakers: "shoe", footwear: "shoe", headwear: "cap", perfume: "perfume", bags: "bag", belts: "belt",
  sunglasses: "glasses", watches: "watch", jewellery: "jewellery", accessories: "gift",
});
const CATEGORY_KIND = Object.freeze({ Footwear: "shoe", Perfume: "perfume", Accessories: "gift", Watches: "watch", Eyewear: "glasses", Jewellery: "jewellery", Bags: "bag" });
const NAME_KIND = Object.freeze([
  [/\bbelt ?bags?\b/i, "bag"], // a belt bag is a bag
  [/\b(perfume|eau de|edp|edt|parfum|cologne|fragrance)\b/i, "perfume"],
  [/\b(watch(es)?|whatch(es)?|nautilus|royal oak|santos|submariner|daytona|datejust|aquanaut|seamaster|speedmaster)\b/i, "watch"],
  [/\b(sunglass(es)?|shades|eyewear|glasses|spectacles)\b/i, "glasses"],
  [/\b(wallets?|card ?holders?)\b/i, "wallet"],
  [/\b(belts?)\b/i, "belt"],
  [/\b(chains?|bracelets?|necklaces?|earrings?|rings?|pendants?|bangles?|cuffs?)\b/i, "jewellery"],
  [/\b(caps?|beanies?|bucket hat|hats?|visors?|snapback|trucker)\b/i, "cap"],
  [/\b(bags?|backpacks?|pouch|tote|duffle|sling|crossbody|handbag)\b/i, "bag"],
]);
const nameKind = (name) => { const n = String(name || ""); for (const [re, k] of NAME_KIND) if (re.test(n)) return k; return null; };

/**
 * The box kind of a product or card row, or null for CLOTHING (no box buttons).
 * r: { categoryKey?, kind? (a Black Friday row), category?, subcategory?, name? }. Pure.
 */
export function boxKindOf(r) {
  if (!r || typeof r !== "object") return null;
  // categoryKey (products, New Arrivals) or cat (Black Friday candidates / rows carry the key as cat).
  const key = String(r.categoryKey || r.cat || "").trim().toLowerCase();
  const name = r.name || "";
  if (key) {
    if (CLOTHING_KEYS.has(key)) return null;
    // A key under the Clothing category that is not a cap (a new clothing key not listed yet) is clothing too.
    if (String(r.category || "") === "Clothing" && KEY_KIND[key] !== "cap") return null;
    // A Footwear category is a shoe whatever the name says ("Adidas Bag Runner"); otherwise the name, then the category.
    return KEY_KIND[key] || (String(r.category || "") === "Footwear" ? "shoe" : null) || nameKind(name) || CATEGORY_KIND[String(r.category || "")] || "gift";
  }
  const bf = String(r.kind || "").trim().toLowerCase();
  if (bf) {
    if (bf === "clothing") return null;
    return BF_KIND[bf] || nameKind(name) || "gift";
  }
  const cat = String(r.category || "");
  if (cat === "Clothing") return nameKind(name) === "cap" ? "cap" : null;
  const sub = KEY_KIND[String(r.subcategory || "").trim().toLowerCase().replace(/\s*&\s*/g, "-").replace(/\s+/g, "-")];
  if (cat) return sub || CATEGORY_KIND[cat] || nameKind(name) || "gift";
  // No category at all (older products): a shoe unless the name says otherwise — Find box was always on these
  // (architect review, PR #1137); boxFind treats them the same way. (productType "clothing" is NOT read with a
  // category: the taxonomy also gives it to watches, bags and caps — only here, with nothing else to go on.)
  if (String(r.productType || "").toLowerCase() === "clothing") return sub || (nameKind(name) && nameKind(name) !== "shoe" ? nameKind(name) : null);
  return sub || nameKind(name) || "shoe";
}

/** Does this product or row get Find box and Upload box? (Everything but clothing.) Pure. */
export const hasBoxTools = (r) => boxKindOf(r) !== null;

/** The label of a kind ("watch box"), "box" when unknown. Pure. */
export const boxLabel = (kind) => (BOX_KINDS[kind] || BOX_KINDS.gift).label;

/**
 * The library / search key of a box: the brand key for a SHOE (exactly as before), else "{brand}--{kind}" (a brand's
 * watch box is not its shoebox). Fits box-brands KEY_RE (brand slugs never hold "--"). Pure.
 */
export function boxKeyOf(brandKey, kind) {
  const k = String(brandKey || "");
  if (!k || !kind || kind === "shoe") return k;
  const suffix = `--${kind}`;
  if (k.length + suffix.length <= 40) return `${k}${suffix}`;
  // Too long: a short stable hash keeps two long makers apart (never one box for both).
  let h = 2166136261; for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  const tag = h.toString(36).slice(0, 6);
  return `${k.slice(0, 40 - suffix.length - tag.length - 1).replace(/-+$/, "")}-${tag}${suffix}`;
}

/** { brandKey, kind } of a box key. Pure. */
export function splitBoxKey(boxKey) {
  const m = /^(.*?)--([a-z]+)$/.exec(String(boxKey || ""));
  return m && BOX_KINDS[m[2]] ? { brandKey: m[1], kind: m[2] } : { brandKey: String(boxKey || ""), kind: "shoe" };
}
