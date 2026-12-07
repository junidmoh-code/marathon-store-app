// ─── FIND BOX — the brand of a product, from its name (Junid, 5 Dec 2026) ─────
// "Vans off the wall…" → Vans, "adidas Samba…" → adidas, "Diesel…" → Diesel. ONE table of known brands for the
// server (boxFind, bfGenerate) and the Mac mini box finder (tools/boxfinder). Multi-word brands are matched first
// ("New Balance", "Onitsuka Tiger", "Enfants Riches Deprimes"), case-insensitive, anywhere in the name (a word
// like "Kids" or "Mens" in front never hides the brand); the earliest match in the name wins. No known brand in
// the name: the product's own brand field when it has one, else the name's first real word.
// The key is a lower-case slug (the same keys as the New Arrivals brand box library, studio/compose.mjs brandKey).
"use strict";

// [display name, key, ...aliases]. Order does not matter: aliases are tried longest first.
const BRANDS = [
  ["Nike", "nike"], ["Jordan", "jordan", "air jordan"], ["adidas", "adidas", "addidas", "adiddas", "adizero"], ["Lacoste", "lacoste", "lacoster"],
  ["On", "on", "on running", "on cloud"], ["New Balance", "new-balance", "nb"], ["Diesel", "diesel"], ["Puma", "puma"],
  ["UGG", "ugg"], ["Comme des Garçons", "comme-des-garcons", "comme des garçons", "comme des garcons", "cdg"],
  ["Dr. Martens", "dr-martens", "dr. martens", "dr martens", "doc martens"], ["Descente", "descente"],
  ["The North Face", "the-north-face", "the north face", "north face", "tnf"], ["Karl Lagerfeld", "karl-lagerfeld", "karl lagerfeld"],
  ["Skechers", "skechers"], ["DC", "dc", "dc shoes"], ["Converse", "converse"], ["Lululemon", "lululemon"],
  ["Timberland", "timberland"], ["Alexander McQueen", "alexander-mcqueen", "alexander mcqueen", "alexandra maqueen", "mcqueen"],
  ["BAPE", "bape", "a bathing ape"], ["Under Armour", "under-armour", "under armour", "under armor"], ["Vans", "vans"],
  ["Onitsuka Tiger", "onitsuka-tiger", "onitsuka tiger", "onitsuka"], ["ASICS", "asics"], ["Reebok", "reebok"], ["Fila", "fila"],
  ["Enfants Riches Déprimés", "enfants-riches-deprimes", "enfants riches deprimes", "enfants riches déprimés", "erd"],
  ["Gucci", "gucci"], ["Louis Vuitton", "louis-vuitton", "louis vuitton", "lv"], ["Balenciaga", "balenciaga"], ["Prada", "prada"],
  ["Versace", "versace"], ["Dior", "dior", "christian dior"], ["Givenchy", "givenchy"], ["Valentino", "valentino", "valentino garavani"],
  ["Christian Louboutin", "christian-louboutin", "christian louboutin", "louboutin"], ["Dolce & Gabbana", "dolce-gabbana", "dolce & gabbana", "dolce and gabbana", "dolce & gabana", "dolce gabana", "dolce gabbana", "d&g"],
  ["Amiri", "amiri"], ["Supreme", "supreme"], ["Giuseppe Zanotti", "giuseppe-zanotti", "giuseppe zanotti", "zanotti"],
  ["Off-White", "off-white", "off white"], ["Hugo Boss", "boss", "hugo boss"], ["Replay", "replay"], ["Dsquared2", "dsquared2"],
  ["Havaianas", "havaianas", "havanas"], ["Crocs", "crocs"], ["Birkenstock", "birkenstock"], ["Salomon", "salomon"], ["Hoka", "hoka", "hoka one one"],
  ["Saucony", "saucony"], ["Mizuno", "mizuno"], ["Kappa", "kappa"], ["Ellesse", "ellesse"], ["Tommy Hilfiger", "tommy-hilfiger", "tommy hilfiger"],
  ["Polo Ralph Lauren", "ralph-lauren", "polo ralph lauren", "ralph lauren"], ["Calvin Klein", "calvin-klein", "calvin klein"],
  ["Rick Owens", "rick-owens", "rick owens"], ["Golden Goose", "golden-goose", "golden goose", "ggdb"], ["Axel Arigato", "axel-arigato", "axel arigato"],
  ["Common Projects", "common-projects", "common projects"], ["Maison Margiela", "maison-margiela", "maison margiela", "margiela"],
  ["Yeezy", "yeezy"], ["Clarks", "clarks"], ["Hush Puppies", "hush-puppies", "hush puppies"], ["Caterpillar", "caterpillar", "cat footwear"],
  // S38-BOXFIX (6 Dec 2026): brands on New Arrivals / Black Friday that fell back to a first word ("John" for John Richmond).
  ["Emporio Armani", "armani", "emporio armani", "empirio armani", "giorgio armani", "armani exchange", "ea7"],
  ["John Richmond", "john-richmond", "john richmond", "richmond"], ["Alo", "alo", "alo yoga"],
  ["Brunello Cucinelli", "brunello-cucinelli", "brunello cucinelli", "cucinelli"], ["Hermès", "hermes", "hermès"],
  ["BALR.", "balr", "balr."], ["Loro Piana", "loro-piana", "loro piana"], ["Zara", "zara"], ["Hugo", "hugo"],
  // S38-BOXFIX (7 Dec 2026): watch, perfume, eyewear, bag and cap brands (box kinds beyond the shoebox).
  ["Cartier", "cartier"], ["Rolex", "rolex"], ["Patek Philippe", "patek-philippe", "patek philippe", "patek"],
  ["Audemars Piguet", "audemars-piguet", "audemars piguet", "audemars", "royal oak"], ["Omega", "omega"],
  ["Richard Mille", "richard-mille", "richard mille"], ["Hublot", "hublot"], ["TAG Heuer", "tag-heuer", "tag heuer"],
  ["Swarovski", "swarovski"], ["Michael Kors", "michael-kors", "michael kors", "micheal kors", "michael kor"],
  ["Chanel", "chanel"], ["Tiffany & Co.", "tiffany", "tiffany & co.", "tiffany & co", "tiffany and co", "tiffany co"],
  ["Daniel Wellington", "daniel-wellington", "daniel wellington"], ["Casio", "casio", "g-shock", "g shock"],
  ["Ray-Ban", "ray-ban", "ray ban", "rayban"], ["Oakley", "oakley"], ["Tom Ford", "tom-ford", "tom ford", "tomford"],
  ["Yves Saint Laurent", "ysl", "yves saint laurent", "saint laurent"], ["Carolina Herrera", "carolina-herrera", "carolina herrera"],
  ["Creed", "creed"], ["Paco Rabanne", "paco-rabanne", "paco rabanne", "rabanne"], ["Jean Paul Gaultier", "jean-paul-gaultier", "jean paul gaultier", "jpg"],
  ["New Era", "new-era", "new era"], ["Stone Island", "stone-island", "stone island"],
  ["Fear of God", "fear-of-god", "fear of god", "fear of god essentials", "essentials", "essential"], ["Bottega Veneta", "bottega-veneta", "bottega veneta", "bottega"],
  ["Burberry", "burberry"], ["Goyard", "goyard"], ["Philipp Plein", "philipp-plein", "philipp plein", "philip plein"],
  ["Chrome Hearts", "chrome-hearts", "chrome hearts"], ["Fendi", "fendi"], ["Celine", "celine"], ["Montblanc", "montblanc", "mont blanc"],
];

const NAMES = new Map(); // key → display name
const ALIASES = [];      // [alias, key], longest first
for (const [name, key, ...aliases] of BRANDS) {
  if (!NAMES.has(key)) NAMES.set(key, name);
  for (const a of new Set([name.toLowerCase(), key.replace(/-/g, " "), ...aliases])) ALIASES.push([a.toLowerCase(), key]);
}
ALIASES.sort((a, b) => b[0].length - a[0].length);

// Words in front of a name that are never a brand (the fallback skips them).
const NOT_A_BRAND = new Set(["kids", "kid", "mens", "men", "men's", "womens", "women", "women's", "ladies", "boys", "girls", "junior", "juniors", "new", "original", "the", "a", "black", "white", "unisex"]);

const norm = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MATCHERS = ALIASES.map(([a, key]) => [new RegExp(`(^|[^a-z0-9])${esc(norm(a))}(?=$|[^a-z0-9])`), key]);
// Very short aliases ("on", "nb", "lv", "dc", "erd", "cdg") are only trusted as the name's FIRST word: "on" in the
// middle of a name is a word, not a brand.
const FIRST_ONLY = new Set(["on", "nb", "lv", "dc", "erd", "cdg", "tnf", "d&g", "boss", "ysl", "jpg", "creed", "essentials", "essential"]);

/** A brand name safe to show and to put in a search: letters, digits, & . - and spaces, at most 40. Pure. */
function clean(s) { return String(s || "").replace(/[^\p{L}\p{N}&. -]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40); }
/** A safe key for any brand name (lower-case slug), or "" for nothing. Pure. */
function slug(s) { return norm(s).replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40); }

/**
 * The brand of a product. → { brand, key, known } | null (nothing at all to go on).
 * name: the product's name / caption; brandField: its brand field (used only when the name names no known brand). Pure.
 */
function brandOf(name, brandField = null) {
  const n = norm(name);
  let best = null;
  for (const [re, key] of MATCHERS) {
    const m = re.exec(n);
    if (!m) continue;
    const at = m.index + m[1].length;
    const alias = m[0].slice(m[1].length);
    if (FIRST_ONLY.has(alias) && at !== 0) continue;
    if (!best || at < best.at) best = { at, key };
  }
  if (best) return { brand: NAMES.get(best.key), key: best.key, known: true };
  // The brand field: a known brand by that name, else the field itself.
  const f = norm(brandField);
  if (f) {
    const hit = ALIASES.find(([a]) => a === f);
    if (hit) return { brand: NAMES.get(hit[1]), key: hit[1], known: true };
    const k = slug(brandField);
    const shown = clean(brandField);
    if (k && shown) return { brand: shown, key: k, known: false };
  }
  // The name's first real word.
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  const first = words.find((w) => !NOT_A_BRAND.has(norm(w)));
  if (!first) return null;
  const k = slug(first);
  const shown = clean(first);
  return k && shown ? { brand: shown, key: k, known: false } : null;
}

/** The display name for a key (a known brand), or null. Pure. */
const brandName = (key) => NAMES.get(key) || null;
/** Every known brand: [{ brand, key }]. */
const knownBrands = () => [...NAMES.entries()].map(([key, brand]) => ({ brand, key }));
const KEY_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

module.exports = { brandOf, brandName, knownBrands, slug, clean, KEY_RE, _internals: { ALIASES, norm } };
