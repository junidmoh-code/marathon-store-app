// GENERATED — DO NOT EDIT. Source: src/components/stock/displayAutoShared.js (node scripts/build-display-auto-shared.mjs)
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/components/stock/displayAutoShared.js
var displayAutoShared_exports = {};
__export(displayAutoShared_exports, {
  DISPLAY_ROWS_ROOT: () => DISPLAY_ROWS_ROOT,
  OPEN_REQUEST_MIRROR_ROOT: () => OPEN_REQUEST_MIRROR_ROOT,
  REQUEST_LOCK_MS: () => REQUEST_LOCK_MS,
  REQUEST_LOCK_ROOT: () => REQUEST_LOCK_ROOT,
  WALL_WALK_STATUS: () => WALL_WALK_STATUS,
  formatOrderKey: () => formatOrderKey,
  gatedSneakerHubs: () => gatedSneakerHubs,
  isOpenDisplayRequest: () => isOpenDisplayRequest,
  lockHeld: () => lockHeld,
  nextCounterValue: () => nextCounterValue,
  orderCounterPath: () => orderCounterPath,
  orderPrefixFor: () => orderPrefixFor,
  productIsFootwear: () => productIsFootwear,
  requestLockPath: () => requestLockPath,
  requestStoreFor: () => requestStoreFor,
  rowIsOpen: () => rowIsOpen,
  rowSegment: () => rowSegment,
  wallWalkOrder: () => wallWalkOrder
});
module.exports = __toCommonJS(displayAutoShared_exports);

// src/utils/serverTime.js
var SA_OFFSET_MS = 2 * 60 * 60 * 1e3;

// src/utils/brands.js
var BRANDS = Object.freeze([
  // Sub-brand rules first: an Air Jordan is a Jordan even with "Nike" in the name.
  { brand: "Jordan", aliases: ["air jordan", "jordan", "jordan1", "jumpman"] },
  { brand: "Nike", aliases: ["nike", "air force", "airforce", "air max", "nikeairmax", "nike sb", "air nike"] },
  { brand: "Adidas", aliases: ["adidas", "yeezy"] },
  { brand: "Adidas", aliases: ["samba"], start: true },
  { brand: "Lacoste", aliases: ["lacoste", "lacoster", "lacosta", "locoste"] },
  { brand: "Boss", aliases: ["hugo boss", "boss", "boos", "higo boss"] },
  { brand: "Boss", aliases: ["hugo", "higo"], start: true },
  { brand: "Karl Kani", aliases: ["karl kani"] },
  { brand: "Karl Lagerfeld", aliases: ["karl lagerfeld", "kalr lagerfeld"] },
  { brand: "Karl Lagerfeld", aliases: ["karl", "kalr"], start: true },
  { brand: "Christian Louboutin", aliases: ["christian louboutin", "louboutin", "loubiton", "christina louboutin", "christians louboutin"] },
  { brand: "Alexander McQueen", aliases: ["alexander mcqueen", "alexander mc queen", "mcqueen", "mc queen", "alexandra maqueen", "maqueen"] },
  { brand: "Louis Vuitton", aliases: ["louis vuitton", "lv"] },
  { brand: "Dolce & Gabbana", aliases: ["dolce & gabbana", "dolce and gabbana", "dolce&gabbana", "dolce gabbana", "d&g"] },
  { brand: "Armani", aliases: ["giorgio armani", "glorgio armani", "emporio armani", "empirio armani", "armani exchange", "armani", "armai"] },
  { brand: "Diesel", aliases: ["diesel", "diesal"] },
  { brand: "Gucci", aliases: ["gucci", "guccie", "guccl"] },
  { brand: "Dior", aliases: ["christian dior", "dior"] },
  { brand: "Prada", aliases: ["prada", "plada", "planda", "pranda"] },
  { brand: "Hermès", aliases: ["hermes", "hermès", "hemes"] },
  { brand: "Timberland", aliases: ["timberland", "timbalend"] },
  { brand: "Birkenstock", aliases: ["birkenstock", "birkestock"] },
  { brand: "Calvin Klein", aliases: ["calvin klein", "kelvin klein"] },
  { brand: "Calvin Klein", aliases: ["ck"], start: true },
  { brand: "Michael Kors", aliases: ["michael kors", "micheal kors"] },
  { brand: "Daniel Wellington", aliases: ["daniel wellington", "deniel wellington"] },
  { brand: "Philipp Plein", aliases: ["philipp plein", "phillip plein", "phillip plain", "philipp-plein"] },
  { brand: "Loro Piana", aliases: ["loro piana", "lori piano", "loro piano", "rolo piana"] },
  { brand: "Brunello Cucinelli", aliases: ["brunello cucinelli", "brunello"] },
  { brand: "Dr. Martens", aliases: ["dr martens", "dr. martens", "doc martens"] },
  { brand: "Under Armour", aliases: ["under armour", "under amour"] },
  { brand: "Ray-Ban", aliases: ["ray-ban", "ray ban", "rayban"] },
  { brand: "Bottega Veneta", aliases: ["bottega veneta", "bottega"] },
  { brand: "Comme des Garçons", aliases: ["comme des garcons", "comme des garçons", "cdg"] },
  { brand: "Montblanc", aliases: ["montblanc", "mont blanc", "montblaknc"] },
  { brand: "Saint Michael", aliases: ["saint michael"] },
  { brand: "Paul & Shark", aliases: ["paul & shark", "paul and shark", "paul&shark"] },
  { brand: "Gallery Dept.", aliases: ["gallery dept", "gallery dept."] },
  { brand: "Enfants Riches Déprimés", aliases: ["enfants riches deprimes", "enfants riches déprimés", "infants riches deprimes"] },
  { brand: "BAPE", aliases: ["bape", "a bathing ape", "bapesta"] },
  { brand: "Patek Philippe", aliases: ["patek philippe", "patek"] },
  { brand: "Tiffany & Co.", aliases: ["tiffany & co", "tiffany and co"] },
  // Never bare "tiffany": it is also a colourway ("Tiffany blue Nike Dunk").
  { brand: "Matin Kim", aliases: ["matin kim"] },
  { brand: "John Richmond", aliases: ["john richmond"] },
  { brand: "Fear of God", aliases: ["fear of god"] },
  { brand: "Fear of God", aliases: ["essentials", "essential", "essentially"], start: true },
  { brand: "New Balance", aliases: ["new balance"] },
  { brand: "New Era", aliases: ["new era", "59fifty", "9fifty"] },
  { brand: "G-Star", aliases: ["g-star", "g star", "gstar"] },
  { brand: "The North Face", aliases: ["the north face", "north face"] },
  { brand: "Ralph Lauren", aliases: ["ralph lauren", "polo ralph"] },
  { brand: "Tommy Hilfiger", aliases: ["tommy hilfiger"] },
  { brand: "Tommy Hilfiger", aliases: ["tommy"], start: true },
  { brand: "Off-White", aliases: ["off-white", "off white"] },
  { brand: "True Religion", aliases: ["true religion"] },
  { brand: "Stone Island", aliases: ["stone island"] },
  { brand: "Levi's", aliases: ["levi's", "levis", "levi’s"] },
  { brand: "Levi's", aliases: ["levi"], start: true },
  { brand: "Stüssy", aliases: ["stussy", "stüssy"] },
  { brand: "Purple Brand", aliases: ["purple brand", "purple-brand", "purple bland", "purple-bland"] },
  // Never the bare word "on" ("On sale", "On feet"): only the shoe lines.
  { brand: "On", aliases: ["on running", "on cloud", "cloudmonster", "cloudsurfer", "cloudnova"] },
  { brand: "Alo", aliases: ["alo yoga", "alo"], start: true },
  { brand: "Represent", aliases: ["represent"], start: true },
  { brand: "Replay", aliases: ["replay"], start: true },
  { brand: "Iceberg", aliases: ["iceberg"], start: true },
  { brand: "Giuseppe Zanotti", aliases: ["giuseppe zanotti", "zanotti"] },
  { brand: "Onitsuka Tiger", aliases: ["onitsuka tiger", "onitsuka"] },
  { brand: "DC", aliases: ["dc shoes"] },
  { brand: "Zara", aliases: ["zara"], start: true },
  { brand: "Fila", aliases: ["fila"], start: true },
  { brand: "Vans", aliases: ["vans"], start: true },
  // Brands that are not ordinary words — recognised anywhere in the name.
  ...[
    "Versace",
    "Amiri",
    "Puma",
    "Balenciaga",
    "Givenchy",
    "Converse",
    "Umbro",
    "Dsquared2",
    "Reebok",
    "Valentino",
    "BALR",
    "UGG",
    "Moncler",
    "Swarovski",
    "Chanel",
    "Celine",
    "Rolex",
    "Hoka",
    "Loewe",
    "Nocta",
    "Rhude",
    "Miu Miu",
    "Fendi",
    "Burberry",
    "Lululemon",
    "Vlone",
    "Kappa",
    "Hummel",
    "Skechers",
    "Benetton",
    "Cartier",
    "Descente",
    "Affliction",
    "Supreme",
    "Havaianas",
    "Vialli",
    "Moschino",
    "Balmain",
    "Kenzo",
    "Asics",
    "Salomon",
    "Crocs",
    "Golden Goose",
    "Jacquemus",
    "Ami Paris",
    "Palm Angels",
    "Trapstar",
    "Corteiz",
    "Hellstar",
    "Chrome Hearts",
    "Casablanca",
    "Barrow"
  ].map((b) => ({
    brand: b,
    aliases: b === "Dsquared2" ? ["dsquared2", "dsquared"] : b === "Havaianas" ? ["havaianas", "havanas"] : b === "Descente" ? ["descente"] : [b.toLowerCase()]
  }))
]);
var SUPPLIER_LABELS = Object.freeze([
  "yomo",
  "yono",
  "shouzhan",
  "shouzhani",
  "shouzahani",
  "shou",
  "shambeen",
  "shambeent",
  "shabeen",
  "yishanhou",
  "yishanshou",
  "barley",
  "barley-damai",
  "bluremo",
  "bruremo",
  "bluerty",
  "rendttk",
  "paganism",
  "paganism-ete",
  "liaoxun",
  "giavceye",
  "bangouluo",
  "mojia",
  "chaolepai",
  "chaolpai",
  "aborfend",
  "bansongjin",
  "bansong",
  "blamacar",
  "blamahar",
  "wanchao",
  "jaja&nana",
  "canong",
  "agzian",
  "ceooo",
  "gongyi",
  "gongy",
  "parlamenter",
  "jie",
  "mf",
  "ms",
  "m",
  "mfour",
  "glfs",
  "lx",
  "bs",
  "ykk",
  "jinyaotong",
  "pattabon",
  "xds",
  "allaccess",
  "allaccese",
  "wululu",
  "ommf",
  "nakamajiang",
  "qiexu",
  "chaoxianxing",
  "csfgang",
  "bvtd",
  "borsod",
  "nsiminte",
  "extreme",
  "seventeen",
  "dkey",
  "hscp",
  "crv",
  "cvt",
  "aloha"
]);
var SUPPLIER_FOLDED;
var fold = (s) => ` ${String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’'`]/g, "").replace(/&/g, " & ").replace(/[^a-z0-9&]+/g, " ").replace(/ +/g, " ").trim()} `;
SUPPLIER_FOLDED = SUPPLIER_LABELS.map((l) => fold(l).trim());

// src/utils/productCategory.js
var CATEGORY_TREE = {
  Footwear: ["Sneakers", "Soccer Boots", "Sandals & Slides", "Boots"],
  Clothing: [
    "T-Shirts",
    "Jerseys",
    "Caps & Hats",
    "Tracksuits & Sets",
    "Jeans & Denim",
    "Polos",
    "Hoodies & Sweatshirts",
    "Jackets & Coats",
    "Cargos & Pants",
    "Shorts & Vests",
    "Underwear & Socks",
    "Clothing — Uncategorized"
  ],
  Accessories: ["Bags", "Belts", "Watches", "Eyewear", "Jewellery", "Gloves", "Balaclavas & Masks"],
  Perfume: ["Perfume"]
};
var TOP_CATEGORIES = Object.keys(CATEGORY_TREE);
var PRICE_RECORD_CATEGORY = "Price Products";
var PRICE_RECORD_NORM = PRICE_RECORD_CATEGORY.toLowerCase();

// src/utils/productTaxonomy.js
var SIZES_APPAREL = ["S", "M", "L", "XL", "XXL", "XXXL"];
var SIZES_FOOTWEAR = ["3", "4", "5", "5.5", "6", "7", "8", "9", "10", "11", "12", "13"];
var SIZES_KIDS = ["26", "27", "28", "29", "30", "31", "32", "33"];
var SIZES_FITTED_CAP = ["55", "56", "57", "58", "59", "60", "61", "62", "63"];
var SIZES_GLOVES = ["M", "L"];
var ONE_SIZE_SENTINEL = "_";
var SIZES_ONE = [ONE_SIZE_SENTINEL];
var FLAG_UNSET = "unset";
var EMPTY_FLAGS = { refillManaged: FLAG_UNSET, displayChecks: FLAG_UNSET, oneSize: FLAG_UNSET };
var TAXONOMY_TOPS = {
  footwear: { key: "footwear", label: "Footwear", order: 1 },
  clothing: { key: "clothing", label: "Clothing", order: 2 }
};
var SEED_ROWS = [
  // ── Footwear-sized ─────────────────────────────────────────────────────────
  ["sneakers", "Sneakers", "footwear", SIZES_FOOTWEAR, "Footwear", "Sneakers", "sneaker"],
  ["running-shoes", "Running Shoes", "footwear", SIZES_FOOTWEAR, "Footwear", "Sneakers", "sneaker"],
  ["boots", "Boots", "footwear", SIZES_FOOTWEAR, "Footwear", "Boots", "sneaker"],
  ["soccer-boots", "Soccer Boots", "footwear", SIZES_FOOTWEAR, "Footwear", "Soccer Boots", "sneaker"],
  ["slides", "Slides", "footwear", SIZES_FOOTWEAR, "Footwear", "Sandals & Slides", "sneaker"],
  ["loafers", "Loafers", "footwear", SIZES_FOOTWEAR, "Footwear", null, "sneaker"],
  // Kids shoe sizes 26–33 read as pants WAISTS to the shared size classifier,
  // so Footwear is pinned here exactly as the old form's kids override did.
  ["kids-shoes", "Kids Shoes", "footwear", SIZES_KIDS, "Footwear", "Sneakers", "sneaker"],
  // ── Apparel (S..XXXL) ──────────────────────────────────────────────────────
  ["t-shirts", "T-Shirts", "clothing", SIZES_APPAREL, "Clothing", "T-Shirts", "clothing"],
  ["golf-t-shirts", "Golf T-Shirts", "clothing", SIZES_APPAREL, "Clothing", "Polos", "clothing"],
  ["hoodies", "Hoodies", "clothing", SIZES_APPAREL, "Clothing", "Hoodies & Sweatshirts", "clothing"],
  ["sweaters", "Sweaters", "clothing", SIZES_APPAREL, "Clothing", "Hoodies & Sweatshirts", "clothing"],
  ["jackets", "Jackets", "clothing", SIZES_APPAREL, "Clothing", "Jackets & Coats", "clothing"],
  ["tracksuits", "Tracksuits", "clothing", SIZES_APPAREL, "Clothing", "Tracksuits & Sets", "clothing"],
  ["pants", "Pants", "clothing", SIZES_APPAREL, "Clothing", "Cargos & Pants", "clothing"],
  ["jeans", "Jeans", "clothing", SIZES_APPAREL, "Clothing", "Jeans & Denim", "clothing"],
  ["shorts", "Shorts", "clothing", SIZES_APPAREL, "Clothing", "Shorts & Vests", "clothing"],
  ["cargo-pants", "Cargo Pants", "clothing", SIZES_APPAREL, "Clothing", "Cargos & Pants", "clothing"],
  ["basketball-vests", "Basketball Vests", "clothing", SIZES_APPAREL, "Clothing", "Shorts & Vests", "clothing"],
  ["baseball-shirts", "Baseball Shirts", "clothing", SIZES_APPAREL, "Clothing", "Jerseys", "clothing"],
  ["soccer-jerseys", "Soccer Jerseys", "clothing", SIZES_APPAREL, "Clothing", "Jerseys", "clothing"],
  ["dresses", "Dresses", "clothing", SIZES_APPAREL, "Clothing", null, "clothing"],
  ["underwear", "Underwear", "clothing", SIZES_APPAREL, "Clothing", "Underwear & Socks", "clothing"],
  // ── Own size sets ──────────────────────────────────────────────────────────
  // Fitted Caps carry productType "clothing", so the engine MANAGES them — but
  // sizes 55–63 match no key in config.defaultRunByStore (S..XXXL only), so a
  // rule-based target can never resolve for them at any store. They depend
  // entirely on explicit /stock_targets rows and otherwise sit in the No-Target
  // queue. Same accepted shape as Gloves and the one-size accessories below;
  // stated here so nobody assumes caps get automatic replenishment.
  ["fitted-caps", "Fitted Caps", "clothing", SIZES_FITTED_CAP, "Clothing", "Caps & Hats", "clothing"],
  // Gloves are M/L — REAL standard-run sizes, so the engine resolves targets for
  // them wherever a store already carries them. Verified 2026-07-26 as the
  // existing, intended behaviour: the one live glove product already holds
  // seed-script targets (hub2 M:3 L:3, marathon-pe M:2 L:2), and 552 accessory ×
  // destination pairs are already in the rule lane. Keeping productType
  // "clothing" therefore preserves today's behaviour AND Display Checks.
  ["gloves", "Gloves", "clothing", SIZES_GLOVES, "Accessories", "Gloves", "clothing"],
  // ── One-size ("_") ─────────────────────────────────────────────────────────
  // productType "clothing" matches the 333 live accessories, so Display Checks
  // keep firing on a sale (owner decision — these are the high-value display
  // items). The engine sees them but can never resolve a target for "_", so they
  // surface in the No-Target queue as dismissible entries. Accepted noise.
  ["bags", "Bags", "clothing", SIZES_ONE, "Accessories", "Bags", "clothing"],
  ["belts", "Belts", "clothing", SIZES_ONE, "Accessories", "Belts", "clothing"],
  ["watches", "Watches", "clothing", SIZES_ONE, "Accessories", "Watches", "clothing"],
  ["chains-bracelets", "Chains & Bracelets", "clothing", SIZES_ONE, "Accessories", "Jewellery", "clothing"],
  ["sunglasses", "Sunglasses", "clothing", SIZES_ONE, "Accessories", "Eyewear", "clothing"],
  ["caps-beanies", "Caps & Beanies", "clothing", SIZES_ONE, "Clothing", "Caps & Hats", "clothing"],
  // Perfume is the ONE category that omits productType — matching the 53 live
  // perfume records byte-for-byte. It stays OUT of the refill lane (no
  // productType → the size heuristic sees only "_") while Display Checks still
  // fire, because that trigger identifies perfume by CATEGORY, not productType.
  ["perfumes", "Perfumes", "clothing", SIZES_ONE, "Perfume", "Perfume", null]
];
var TAXONOMY_SEED = {
  version: 1,
  tops: TAXONOMY_TOPS,
  cats: Object.fromEntries(SEED_ROWS.map(([key, label, top, sizes, lCat, lSub, lType], i) => [
    key,
    {
      key,
      label,
      top,
      order: i + 1,
      sizeMode: sizes === SIZES_ONE ? "one" : "list",
      sizes: [...sizes],
      legacy: { category: lCat, subcategory: lSub, productType: lType },
      flags: { ...EMPTY_FLAGS },
      active: true
    }
  ]))
};

// src/utils/footwearLine.js
var FOOTWEAR_CATEGORY_KEYS = Object.freeze([
  "sneakers",
  "running-shoes",
  "boots",
  "soccer-boots",
  "slides",
  "loafers",
  "kids-shoes"
]);
var FOOTWEAR_OWN_NUMBERS_KEYS = Object.freeze(["kids-shoes"]);
var FOOTWEAR_LEGACY_CATEGORY = "Footwear";
function productIsFootwear(product) {
  if (!product) return false;
  const key = typeof product.categoryKey === "string" ? product.categoryKey.trim() : "";
  if (key) return FOOTWEAR_CATEGORY_KEYS.includes(key);
  return product.category === FOOTWEAR_LEGACY_CATEGORY;
}

// src/utils/networkRegistry.js
var CREDIT_SCOPES = Object.freeze(["shared", "section"]);
var AUTO_REFILL_MODES = Object.freeze(["off", "solved", "all"]);
var DEFAULT_NETWORK = Object.freeze({
  creditScope: "shared",
  // The two divisions. The NAME is the owner's (Network card, stored at
  // /network/sections/{n}/name); these are the seed. Sort puts Marathon, the
  // division that has always traded, first in every list of divisions.
  sections: Object.freeze({
    1: Object.freeze({ id: 1, name: "Concrete", sort: 2 }),
    2: Object.freeze({ id: 2, name: "Marathon", sort: 1 })
  }),
  locations: Object.freeze({
    central: Object.freeze({
      id: "central",
      name: "Central",
      type: "central",
      section: null,
      solve: true,
      autoRefill: "all",
      sort: 0,
      aliases: Object.freeze(["Central"])
    }),
    // Merged into Central on 2026-07-26 and deactivated. Still registered
    // because historic movements name them; both were Central's own building.
    studio: Object.freeze({
      id: "studio",
      name: "Studio",
      type: "central",
      section: null,
      solve: false,
      autoRefill: "off",
      retired: true,
      sort: 1,
      aliases: Object.freeze(["Studio"])
    }),
    base: Object.freeze({
      id: "base",
      name: "Base",
      type: "central",
      section: null,
      solve: false,
      autoRefill: "off",
      retired: true,
      sort: 2,
      aliases: Object.freeze(["Base"])
    }),
    "marathon-pine": Object.freeze({
      id: "marathon-pine",
      name: "Marathon Pine",
      type: "store",
      section: 1,
      solve: true,
      autoRefill: "solved",
      sort: 10,
      posId: "pine",
      universe: "pine",
      policyLike: "marathon-pe",
      numberPrefix: "P",
      aliases: Object.freeze(["pine", "Pine", "Marathon Pine", "marathon pine", "Pinetown"]),
      tills: Object.freeze([Object.freeze({ tillId: "till-1", name: "Till 1" })])
    }),
    concrete: Object.freeze({
      id: "concrete",
      name: "Concrete",
      type: "store",
      section: 1,
      solve: true,
      autoRefill: "solved",
      sort: 11,
      posId: "concrete",
      universe: "concrete",
      policyLike: "marathon-pe",
      numberPrefix: "C",
      aliases: Object.freeze(["Concrete", "marathon-concrete", "Marathon Concrete"]),
      tills: Object.freeze([
        Object.freeze({ tillId: "till-1", name: "Till 1" }),
        Object.freeze({ tillId: "till-2", name: "Till 2" }),
        Object.freeze({ tillId: "till-3", name: "Till 3" })
      ])
    }),
    hub3: Object.freeze({
      id: "hub3",
      name: "Hub 3",
      type: "hub",
      section: 1,
      solve: true,
      autoRefill: "solved",
      sort: 12,
      policyLike: "hub2",
      aliases: Object.freeze(["Hub 3", "hub 3", "Hub3"])
    }),
    "marathon-pe": Object.freeze({
      id: "marathon-pe",
      name: "Marathon PE",
      type: "store",
      section: 2,
      solve: true,
      autoRefill: "all",
      sort: 20,
      posId: "pe",
      universe: "central",
      aliases: Object.freeze(["pe", "PE", "Marathon PE", "marathon pe", "Marathon", "marathon"]),
      tills: Object.freeze([
        Object.freeze({ tillId: "till-1", name: "Till 1" }),
        Object.freeze({ tillId: "till-2", name: "Till 2" }),
        Object.freeze({ tillId: "till-3", name: "Till 3" })
      ])
    }),
    trophy: Object.freeze({
      id: "trophy",
      name: "Trophy",
      type: "store",
      section: 2,
      solve: true,
      autoRefill: "all",
      sort: 21,
      posId: "trophy",
      universe: "central",
      aliases: Object.freeze(["Trophy"]),
      tills: Object.freeze([
        Object.freeze({ tillId: "till-1", name: "Till 1" }),
        Object.freeze({ tillId: "till-2", name: "Till 2" })
      ])
    }),
    hub1: Object.freeze({
      id: "hub1",
      name: "Hub 1",
      type: "hub",
      section: 2,
      solve: true,
      autoRefill: "all",
      sort: 22,
      aliases: Object.freeze(["Hub 1", "hub 1", "Hub1"])
    }),
    hub2: Object.freeze({
      id: "hub2",
      name: "Hub 2",
      type: "hub",
      section: 2,
      solve: true,
      autoRefill: "all",
      sort: 23,
      aliases: Object.freeze(["Hub 2", "hub 2", "Hub2"])
    })
  }),
  // store → category key → the hub holding that store's back stock.
  // DEFAULT_CATEGORY covers every category not named.
  backStock: Object.freeze({
    "marathon-pe": Object.freeze({ _default: "hub2", sneakers: "hub1" }),
    trophy: Object.freeze({ _default: "hub2", sneakers: "hub1" }),
    "marathon-pine": Object.freeze({ _default: "hub3" }),
    concrete: Object.freeze({ _default: "hub3" })
  }),
  // store → product id → hub. Empty at seed.
  productOverrides: Object.freeze({})
});
var TRANSIT_ID = "in_transit";
var REMOVED_LOCATION_IDS = Object.freeze(["concrete-stockroom"]);
var REMOVED_ALIAS_SPELLINGS = Object.freeze(["concrete-stockroom", "Concrete Stockroom", "concreteStockroom"]);
function isObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
function asList(v) {
  if (Array.isArray(v)) return v.filter((x) => x !== null && x !== void 0);
  if (isObj(v)) return Object.keys(v).sort((a, b) => Number(a) - Number(b)).map((k) => v[k]).filter((x) => x !== null && x !== void 0);
  return [];
}
function aliasKey(s) {
  return typeof s === "string" ? s.trim().toLowerCase().replace(/[\s_]+/g, " ") : "";
}
function normSection(v) {
  const n = Number(v);
  return n === 1 || n === 2 ? n : null;
}
function normTills(v) {
  const out = [];
  for (const t of asList(v)) {
    if (!isObj(t) || typeof t.tillId !== "string" || !t.tillId) continue;
    out.push({ tillId: t.tillId, name: typeof t.name === "string" && t.name ? t.name : t.tillId });
  }
  return out;
}
var LOCATION_TYPES = Object.freeze(["store", "hub", "central"]);
function normLocation(id, raw, seed) {
  const r = isObj(raw) ? raw : {};
  const s = isObj(seed) ? seed : {};
  const type = LOCATION_TYPES.includes(r.type) ? r.type : LOCATION_TYPES.includes(s.type) ? s.type : null;
  if (!type) return null;
  const section = type === "central" ? null : normSection(r.section) !== null ? normSection(r.section) : normSection(s.section);
  if (type !== "central" && section === null) return null;
  const hasNew = typeof r.solve === "boolean" || AUTO_REFILL_MODES.includes(r.autoRefill);
  let solve, autoRefill;
  if (hasNew) {
    solve = typeof r.solve === "boolean" ? r.solve : s.solve === true;
    autoRefill = AUTO_REFILL_MODES.includes(r.autoRefill) ? r.autoRefill : AUTO_REFILL_MODES.includes(s.autoRefill) ? s.autoRefill : "off";
  } else if (typeof r.live === "boolean") {
    solve = r.live;
    autoRefill = r.live ? "all" : "off";
  } else {
    solve = s.solve === true;
    autoRefill = AUTO_REFILL_MODES.includes(s.autoRefill) ? s.autoRefill : "off";
  }
  const live = solve && autoRefill === "all";
  const aliases = [...new Set([...asList(s.aliases), ...asList(r.aliases)].filter((a) => typeof a === "string" && a.trim()))];
  const tills = r.tills !== void 0 && normTills(r.tills).length ? normTills(r.tills) : normTills(s.tills);
  const serves = asList(r.serves !== void 0 ? r.serves : s.serves).filter((x) => typeof x === "string");
  const out = {
    id,
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim() : s.name || id,
    type,
    section,
    solve,
    autoRefill,
    live,
    sort: Number.isFinite(Number(r.sort)) && r.sort !== null && r.sort !== void 0 ? Number(r.sort) : Number.isFinite(s.sort) ? s.sort : 999,
    aliases
  };
  const posId = typeof r.posId === "string" && r.posId ? r.posId : s.posId;
  if (posId) out.posId = posId;
  const universe = typeof r.universe === "string" && r.universe ? r.universe : s.universe;
  if (universe) out.universe = universe;
  if (type === "store") out.tills = tills;
  if (serves.length) out.serves = serves;
  if (typeof r.retired === "boolean" ? r.retired : s.retired === true) out.retired = true;
  const policyLike = typeof r.policyLike === "string" && r.policyLike ? r.policyLike : s.policyLike;
  if (policyLike && policyLike !== id) out.policyLike = policyLike;
  const numberPrefix = typeof r.numberPrefix === "string" && /^[A-Z]{1,3}$/.test(r.numberPrefix) ? r.numberPrefix : s.numberPrefix;
  if (numberPrefix) out.numberPrefix = numberPrefix;
  return out;
}
function normSections(raw) {
  const r = isObj(raw) ? raw : Array.isArray(raw) ? Object.fromEntries(Array.from(raw, (v, i) => [i, v])) : {};
  const out = {};
  for (const n of [1, 2]) {
    const s = DEFAULT_NETWORK.sections[n];
    const x = isObj(r[n]) ? r[n] : isObj(r[String(n)]) ? r[String(n)] : {};
    const name = typeof x.name === "string" && x.name.trim() ? x.name.trim().slice(0, 40) : s.name;
    const sort = typeof x.sort === "number" && Number.isFinite(x.sort) ? x.sort : s.sort;
    out[n] = { id: n, name, sort };
  }
  return out;
}
function normalizeNetwork(raw) {
  const r = isObj(raw) ? raw : {};
  const rawLocs = isObj(r.locations) ? r.locations : {};
  const locations = {};
  const ids2 = [.../* @__PURE__ */ new Set([...Object.keys(DEFAULT_NETWORK.locations), ...Object.keys(rawLocs)])];
  for (const id of ids2) {
    if (id === TRANSIT_ID || REMOVED_LOCATION_IDS.includes(id)) continue;
    const loc = normLocation(id, rawLocs[id], DEFAULT_NETWORK.locations[id]);
    if (loc) locations[id] = loc;
  }
  const aliasIndex = {};
  const reserved = new Set(REMOVED_ALIAS_SPELLINGS.map(aliasKey));
  const claim = (alias, id) => {
    const k = aliasKey(alias);
    if (k && !reserved.has(k) && !(k in aliasIndex)) aliasIndex[k] = id;
  };
  for (const id of Object.keys(locations)) claim(id, id);
  for (const id of Object.keys(locations)) {
    const l = locations[id];
    claim(l.name, id);
    if (l.posId) claim(l.posId, id);
    for (const a of l.aliases) claim(a, id);
  }
  const backStock = {};
  const productOverrides = {};
  const hubOk = (store, hub) => {
    const s = locations[store];
    const h = locations[hub];
    if (!s || s.type !== "store" || !h || h.type !== "hub") return false;
    if (h.section !== s.section) return false;
    if (h.serves && !h.serves.includes(store)) return false;
    return true;
  };
  const rawBack = isObj(r.backStock) ? r.backStock : {};
  for (const store of Object.keys(locations)) {
    if (locations[store].type !== "store") continue;
    const merged = { ...DEFAULT_NETWORK.backStock[store] || {}, ...isObj(rawBack[store]) ? rawBack[store] : {} };
    const clean = {};
    for (const cat of Object.keys(merged)) {
      if (typeof merged[cat] === "string" && hubOk(store, merged[cat])) clean[cat] = merged[cat];
      else if (DEFAULT_NETWORK.backStock[store] && hubOk(store, DEFAULT_NETWORK.backStock[store][cat])) clean[cat] = DEFAULT_NETWORK.backStock[store][cat];
    }
    backStock[store] = clean;
    const rawOv = isObj(r.productOverrides) && isObj(r.productOverrides[store]) ? r.productOverrides[store] : {};
    const ov = {};
    for (const pid of Object.keys(rawOv)) if (typeof rawOv[pid] === "string" && hubOk(store, rawOv[pid])) ov[pid] = rawOv[pid];
    productOverrides[store] = ov;
  }
  return {
    creditScope: CREDIT_SCOPES.includes(r.creditScope) ? r.creditScope : DEFAULT_NETWORK.creditScope,
    sections: normSections(r.sections),
    locations,
    aliasIndex,
    backStock,
    productOverrides
  };
}
var SEED_REGISTRY = normalizeNetwork(null);
function reg(registry) {
  return registry && registry.locations && registry.aliasIndex ? registry : SEED_REGISTRY;
}
function resolveLocationId(registry, anyName) {
  if (anyName === TRANSIT_ID) return TRANSIT_ID;
  const k = aliasKey(anyName);
  if (!k) return null;
  const id = reg(registry).aliasIndex[k];
  return id || null;
}
function locationOf(registry, anyName) {
  const id = resolveLocationId(registry, anyName);
  return id && id !== TRANSIT_ID ? reg(registry).locations[id] : null;
}
function sectionOf(registry, anyName) {
  const l = locationOf(registry, anyName);
  return l ? l.section : null;
}
function isLive(registry, anyName) {
  const l = locationOf(registry, anyName);
  return !!l && l.live === true;
}
function solveOn(registry, anyName) {
  const l = locationOf(registry, anyName);
  return !!l && l.solve === true;
}
function autoRefillMode(registry, anyName) {
  const l = locationOf(registry, anyName);
  return l && AUTO_REFILL_MODES.includes(l.autoRefill) ? l.autoRefill : "off";
}
function autoRefillOn(registry, anyName) {
  return autoRefillMode(registry, anyName) !== "off";
}
function listLocations(registry, filter) {
  const f = filter || {};
  return Object.values(reg(registry).locations).filter((l) => f.includeRetired ? true : l.retired !== true).filter((l) => f.type ? l.type === f.type : true).filter((l) => f.section ? l.section === f.section : true).filter((l) => f.liveOnly ? l.live === true : true).filter((l) => f.solveOnly ? l.solve === true : true).filter((l) => f.autoRefillOnly ? l.autoRefill !== "off" : true).sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
}
function storesOf(registry, filter) {
  return listLocations(registry, { ...filter || {}, type: "store" });
}
function hubsOf(registry, filter) {
  return listLocations(registry, { ...filter || {}, type: "hub" });
}
function numberPrefixFor(registry, anyStore) {
  const l = locationOf(registry, anyStore);
  return l && l.type === "store" && l.numberPrefix ? l.numberPrefix : null;
}

// src/utils/concreteListing.js
var CONCRETE_SHIP_AT = Date.UTC(2026, 10, 15, 20, 0, 0);

// src/utils/networkStore.js
var current = SEED_REGISTRY;
function currentNetwork() {
  return current;
}

// src/components/stock/concreteDivision.js
var DIVISION_HUB = "hub3";
var DIVISION_SHOPS = Object.freeze(["concrete", "marathon-pine"]);
var DIVISION_LOCATIONS = Object.freeze([DIVISION_HUB, ...DIVISION_SHOPS]);
var DIVISION_FOOTWEAR_KEYS = Object.freeze(["boots", "designer-shoes", "kids-shoes", "loafers", "running-shoes", "slides", "sneakers", "soccer-boots"]);
var DIVISION_NEVER_KEEPS = Object.freeze({ concrete: Object.freeze(["perfumes"]) });
var SNEAKER_SOLVE_HUBS = Object.freeze(["hub1", "hub2", "hub3"]);

// src/components/stock/sectionRouting.js
var net = (network) => network && network.locations && network.aliasIndex ? network : currentNetwork();
var ids = (list) => list.map((l) => l.id);
var filters = ({ section, liveOnly, solveOnly, autoRefillOnly } = {}) => ({
  ...section ? { section } : {},
  ...liveOnly ? { liveOnly: true } : {},
  ...solveOnly ? { solveOnly: true } : {},
  ...autoRefillOnly ? { autoRefillOnly: true } : {}
});
function hubIds(network, opts = {}) {
  return ids(hubsOf(net(network), filters(opts)));
}
var NON_HUB_FLOW_KEYS = Object.freeze(["sneakers", "slides"]);

// src/components/stock/stockTrust.js
var TRUST_SOURCES = Object.freeze(["solve", "refill", "count"]);
var TRUSTING_TYPES = Object.freeze(["received", "transfer_in", "transfer_out"]);

// src/components/stock/missingProductsCore.js
var FOOTWEAR_GROUP_KEYS = Object.freeze([...FOOTWEAR_CATEGORY_KEYS, "designer-shoes"]);

// src/components/stock/availabilityCore.js
var READY_PROMISE_MAX_AGE_MS = 20 * 60 * 1e3;
function gatedSneakerHubs(network) {
  const N = net(network);
  return hubIds(N).filter((h) => sectionOf(N, h) === 2 ? isLive(N, h) : solveOn(N, h) && autoRefillOn(N, h));
}

// src/utils/stores.js
var shopsInOrder = (network) => [...storesOf(network)].sort((a, b) => b.section - a.section || a.sort - b.sort || a.id.localeCompare(b.id));
var SHORT_SHOP_LABEL = { "marathon-pine": { when: "Marathon Pine", label: "Pine" } };
function shopLabelOf(shopId, network = currentNetwork()) {
  const l = locationOf(network, shopId);
  if (!l || l.type !== "store") return shopId || "";
  const short = SHORT_SHOP_LABEL[l.id];
  return short && l.name === short.when ? short.label : l.name;
}
function shopIdsOf(network = currentNetwork()) {
  return shopsInOrder(network).map((l) => l.id);
}
function shopUniverse(shopId, network = currentNetwork()) {
  const l = locationOf(network, shopId);
  return l && l.type === "store" && l.universe ? l.universe : null;
}
var universesOf = (network) => [...new Set(shopsInOrder(network).map((l) => l.universe).filter(Boolean))];
var STORE_IDS = universesOf(SEED_REGISTRY);
var STORE_LABELS = Object.fromEntries(STORE_IDS.map((u) => [
  u,
  u === "central" ? "Central" : shopLabelOf(shopsInOrder(SEED_REGISTRY).find((l) => l.universe === u).id, SEED_REGISTRY)
]));
var SHOP_TO_UNIVERSE = Object.fromEntries(shopsInOrder(SEED_REGISTRY).map((l) => [l.id, l.universe]));
var SHOP_IDS = shopIdsOf(SEED_REGISTRY);
var SHOP_LABELS = Object.fromEntries(SHOP_IDS.map((id) => [id, shopLabelOf(id, SEED_REGISTRY)]));

// src/components/stock/displayRowCore.js
var DISPLAY_ROWS_ROOT = "settings/displayRows";
var SAFE_SEGMENT = /^[^.#$/[\]\s]+$/;
var seg = (s) => {
  const v = String(s ?? "");
  return SAFE_SEGMENT.test(v) ? v : null;
};
var rowSegment = seg;
function rowIsOpen(row) {
  return !!row && row.status === "open" && typeof row.sizeKey === "string" && row.sizeKey.length > 0 && !/^_+$/.test(row.sizeKey);
}
var requestStoreFor = (order) => order?.displayPairRequest === true && order?.displayPairStore || order?.destShop || null;
function isOpenDisplayRequest(order) {
  if (!order || order.requestDisplayPartner !== true) return false;
  if (order.cancelled === true) return false;
  if (order.displayRefillScheduledAt && !order.displayRefillStatus) return true;
  if (order.displayRefillStatus) return false;
  if (order.status === "collected" || order.status === "out_of_stock") return false;
  return true;
}

// src/components/stock/locations.js
var DEFAULT_LOCATIONS = [
  { id: "studio", label: "Studio", kind: "warehouse", sellable: false, active: false },
  { id: "central", label: "Central", kind: "warehouse", sellable: false, active: true },
  { id: "base", label: "Base", kind: "warehouse", sellable: false, active: false },
  { id: "hub1", label: "Hub 1", kind: "warehouse", sellable: false, active: true },
  { id: "hub2", label: "Hub 2", kind: "warehouse", sellable: false, active: true },
  { id: "hub3", label: "Hub 3", kind: "warehouse", sellable: false, active: true },
  { id: "marathon-pe", label: "Marathon PE", kind: "store", sellable: true, active: true },
  { id: "trophy", label: "Trophy", kind: "store", sellable: true, active: true },
  { id: "marathon-pine", label: "Pine", kind: "store", sellable: true, active: true },
  // Concrete (Section 1, with Pine and Hub 3) — a STORE with no stockroom:
  // stock sent to it lands in the shop. The live /locations record is this
  // one; "Set up the network" registers it from here (networkSettingsCore).
  { id: "concrete", label: "Concrete", kind: "store", sellable: true, active: true },
  { id: "in_transit", label: "In Transit", kind: "transit", sellable: false, active: true }
];
var _defaultById = Object.fromEntries(DEFAULT_LOCATIONS.map((l) => [l.id, l]));
function labelFor(locationId, registry) {
  if (registry && registry[locationId]?.label) return registry[locationId].label;
  return _defaultById[locationId]?.label || locationId || "—";
}

// src/components/stock/displayRequestCore.js
var WALL_WALK_STATUS = "display_request";
var REQUEST_LOCK_ROOT = "settings/displayRows_meta/requestLocks";
var REQUEST_LOCK_MS = 2 * 60 * 1e3;
var OPEN_REQUEST_MIRROR_ROOT = "settings/displayRows_meta/openRequests";
var SAFE = /^[^.#$/[\]\s]+$/;
var requestLockPath = (store, productId) => SAFE.test(String(store ?? "")) && SAFE.test(String(productId ?? "")) ? `${REQUEST_LOCK_ROOT}/${store}/${productId}` : null;
function lockHeld(lock, nowMs) {
  const at = Number(lock?.claimAt);
  return Number.isFinite(at) && Math.abs(nowMs - at) < REQUEST_LOCK_MS;
}
function wallWalkOrder({ orderId, store, hub, product, nowIso, by }) {
  return {
    id: orderId,
    productId: product.id,
    productName: product.name || "",
    productPhoto: product.photo ?? null,
    productPhotoUrl: product.photoUrl ?? null,
    productCategory: product.category || "",
    productType: product.productType || "sneaker",
    size: null,
    sentSize: null,
    customerName: `Display wall — ${labelFor(store)}`,
    customerPhone: null,
    customerId: null,
    customerCode: null,
    customerPending: false,
    hub,
    placedAtHub: hub,
    placedStore: shopUniverse(store) || "central",
    destShop: store,
    requestDisplay: false,
    requestDisplayPartner: true,
    displayPairRequest: false,
    displayPairStore: null,
    wallWalk: true,
    raisedBy: by || null,
    raisedAt: nowIso,
    status: WALL_WALK_STATUS,
    readyNotifyPending: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    readyAt: null,
    outOfStockAt: null,
    comingTomorrowAt: null,
    collectedAt: null,
    // ── THE FIFTEEN-MINUTE PATH'S OWN FIELDS (App.jsx, the READY patch) ──
    displayRefillScheduledAt: nowIso,
    displayRefillHub: hub,
    displayRefillStatus: null,
    displayRefilledAt: null,
    displayRefillStockDepletedAt: null,
    displayRefilledBy: null
  };
}

// src/utils/tvOrdersRange.js
var TV_ONLINE_ORDER_KEY_RANGES = Object.freeze([
  Object.freeze(["AAA", "QZZ"]),
  Object.freeze(["RAA", "ZZZ"])
]);

// src/utils/orderNumbering.js
var ORDER_COUNTER_PATH = "orderCounter";
var ORDER_COUNTER_BY_STORE_PATH = "orderCounter_byStore";
function assertUsablePrefix(prefix) {
  if (prefix && prefix[0] === "R") {
    throw new Error(`Order number prefix "${prefix}" starts with R, which is reserved for refill carts. Change it on the Network card.`);
  }
  return prefix || null;
}
function orderPrefixFor(network, shop) {
  return assertUsablePrefix(shop ? numberPrefixFor(network, shop) : null);
}
function counterPath(shared, byStore, network, shop) {
  const prefix = orderPrefixFor(network, shop);
  return prefix ? `${byStore}/${resolveLocationId(network, shop)}` : shared;
}
function orderCounterPath(network, shop) {
  return counterPath(ORDER_COUNTER_PATH, ORDER_COUNTER_BY_STORE_PATH, network, shop);
}
function nextCounterValue(current2, todayKey) {
  if (!current2 || current2.day !== todayKey) return { day: todayKey, counter: 1 };
  const next = current2.counter >= 999 ? 1 : current2.counter + 1;
  return { day: todayKey, counter: next };
}
var pad3 = (n) => String(n).padStart(3, "0");
function formatOrderKey(prefix, counter) {
  return `${assertUsablePrefix(prefix) || ""}${pad3(counter)}`;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DISPLAY_ROWS_ROOT,
  OPEN_REQUEST_MIRROR_ROOT,
  REQUEST_LOCK_MS,
  REQUEST_LOCK_ROOT,
  WALL_WALK_STATUS,
  formatOrderKey,
  gatedSneakerHubs,
  isOpenDisplayRequest,
  lockHeld,
  nextCounterValue,
  orderCounterPath,
  orderPrefixFor,
  productIsFootwear,
  requestLockPath,
  requestStoreFor,
  rowIsOpen,
  rowSegment,
  wallWalkOrder
});
