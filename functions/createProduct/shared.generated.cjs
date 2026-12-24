// GENERATED — DO NOT EDIT. Source: src/createProduct/createProductCore.js
// Rebuild: node scripts/build-create-product-shared.mjs
// (src/createProduct/sharedBundle.test.js fails if this file is stale.)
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

// src/createProduct/createProductCore.js
var createProductCore_exports = {};
__export(createProductCore_exports, {
  BARCODE_MAX: () => BARCODE_MAX,
  CREATE_KEYS_ROOT: () => CREATE_KEYS_ROOT,
  SKU_MAX: () => SKU_MAX,
  STYLE_CODE_INDEX_PATH: () => STYLE_CODE_INDEX_PATH,
  TAXONOMY_PATH: () => TAXONOMY_PATH,
  buildCreatePlan: () => buildCreatePlan,
  buildProductRecord: () => buildProductRecord,
  cleanCreatePayload: () => cleanCreatePayload,
  indexCodesFor: () => indexCodesFor,
  normalisePrintedBarcode: () => normalisePrintedBarcode,
  normaliseResult: () => normaliseResult,
  openingMovementId: () => openingMovementId,
  openingStockUpdates: () => openingStockUpdates,
  reject: () => reject,
  reserveCounters: () => reserveCounters,
  resolveTaxonomy: () => resolveTaxonomy,
  sizeCodeCountFor: () => sizeCodeCountFor,
  sizeCodesNeeded: () => sizeCodesNeeded,
  styleCodeClaimFor: () => styleCodeClaimFor
});
module.exports = __toCommonJS(createProductCore_exports);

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
  const ids = [.../* @__PURE__ */ new Set([...Object.keys(DEFAULT_NETWORK.locations), ...Object.keys(rawLocs)])];
  for (const id of ids) {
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
function listLocations(registry, filter) {
  const f = filter || {};
  return Object.values(reg(registry).locations).filter((l) => f.includeRetired ? true : l.retired !== true).filter((l) => f.type ? l.type === f.type : true).filter((l) => f.section ? l.section === f.section : true).filter((l) => f.liveOnly ? l.live === true : true).filter((l) => f.solveOnly ? l.solve === true : true).filter((l) => f.autoRefillOnly ? l.autoRefill !== "off" : true).sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id));
}
function hubsOf(registry, filter) {
  return listLocations(registry, { ...filter || {}, type: "hub" });
}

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
var CODE_RE = /^(\d|[a-z]{1,2} ?\d|[a-z]{3,4}\d)/;
var SUPPLIER_FOLDED;
var fold = (s) => ` ${String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’'`]/g, "").replace(/&/g, " & ").replace(/[^a-z0-9&]+/g, " ").replace(/ +/g, " ").trim()} `;
function brandInfo(name) {
  const t = fold(name);
  if (t.trim() === "") return { brand: null, flag: null, source: null };
  if (SUPPLIER_FOLDED.some((l) => t.startsWith(` ${l} `)) || CODE_RE.test(t.trim())) return { brand: null, flag: null, source: "supplier" };
  let best = null;
  for (const [order, b] of BRANDS.entries()) {
    for (const a of b.aliases) {
      const fa = fold(a);
      const at = b.start ? t.startsWith(fa) ? 0 : -1 : t.indexOf(fa);
      if (at < 0) continue;
      if (!best || at < best.at || at === best.at && order < best.order) best = { at, order, brand: b.brand };
    }
  }
  if (best && best.brand === "Nike" && / (air jordan|jordan \d+) /.test(t)) return { brand: "Jordan", flag: null, source: "list" };
  if (best) return { brand: best.brand, flag: null, source: "list" };
  return { brand: null, flag: "unrecognised", source: null };
}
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
var PERFUME_CATEGORY = "Perfume";
function isPerfume(record) {
  return !!record && record.category === PERFUME_CATEGORY;
}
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
function catByKey(registry, key) {
  if (!registry || !key) return null;
  const c = registry.cats && registry.cats[key];
  return c && typeof c === "object" ? c : null;
}
function isOneSize(cat) {
  if (!cat) return false;
  if (cat.sizeMode === "one") return true;
  const raw = rawSizes(cat);
  return raw.length === 1 && raw[0] === ONE_SIZE_SENTINEL;
}
function rawSizes(cat) {
  const raw = cat && cat.sizes;
  const arr = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];
  return arr.map((s) => String(s).trim()).filter(Boolean);
}
function sizesOf(cat) {
  if (!cat) return [];
  if (isOneSize(cat)) return [ONE_SIZE_SENTINEL];
  return rawSizes(cat);
}
var VALID_LEGACY_PRODUCT_TYPES = ["clothing", "sneaker"];
function isLegalLegacy(legacy) {
  if (!legacy || typeof legacy !== "object") return false;
  if (!TOP_CATEGORIES.includes(legacy.category)) return false;
  if (legacy.productType != null && !VALID_LEGACY_PRODUCT_TYPES.includes(legacy.productType)) return false;
  return true;
}
function legacyFor(registry, key) {
  const cat = catByKey(registry, key);
  if (!cat || !cat.legacy) return null;
  if (cat.active === false) return null;
  const legacy = {
    category: cat.legacy.category == null ? null : String(cat.legacy.category),
    subcategory: cat.legacy.subcategory == null || cat.legacy.subcategory === "" ? null : String(cat.legacy.subcategory),
    productType: cat.legacy.productType == null || cat.legacy.productType === "" ? null : String(cat.legacy.productType)
  };
  return isLegalLegacy(legacy) ? legacy : null;
}

// src/utils/headwearCategory.js
var CAPS_BEANIES_KEY = "caps-beanies";
var FITTED_CAPS_KEY = "fitted-caps";
var HEADWEAR_KEYS = /* @__PURE__ */ new Set([CAPS_BEANIES_KEY, FITTED_CAPS_KEY, "visors"]);
var BEANIE = /\bbeanies?\b/i;
var BUCKET_HAT = /\bbucket[\s-]*hats?\b/i;
var CAP = /\bcaps?\b/i;
var NOT_NORMAL = /\bvisors?\b|\bfitted\b|\b59\s*fifty\b|\bcap[\s-]*sleeves?\b|\bcap[\s-]*toe\b|\b(swim|swimming|shower|lens|bottle)[\s-]*caps?\b/i;
function normalHeadwearKind(name) {
  const n = String(name ?? "");
  if (!n.trim() || NOT_NORMAL.test(n)) return null;
  if (BEANIE.test(n)) return "beanie";
  if (BUCKET_HAT.test(n)) return "bucket-hat";
  if (CAP.test(n)) return "cap";
  return null;
}
function headwearCategoryKeyFor(name, categoryKey) {
  if (!normalHeadwearKind(name)) return null;
  const key = typeof categoryKey === "string" ? categoryKey.trim() : "";
  if (HEADWEAR_KEYS.has(key)) return null;
  return CAPS_BEANIES_KEY;
}

// src/utils/sizeRuns.js
var BASE_LETTER_RANK = { S: 1, M: 2, L: 3 };
function xlCount(s) {
  const m1 = /^(X+)L$/.exec(s);
  if (m1) return m1[1].length;
  const m2 = /^([1-9]\d*)XL$/.exec(s);
  if (m2) return parseInt(m2[1], 10);
  return null;
}
function xsCount(s) {
  const m1 = /^(X+)S$/.exec(s);
  if (m1) return m1[1].length;
  const m2 = /^([1-9]\d*)XS$/.exec(s);
  if (m2) return parseInt(m2[1], 10);
  return null;
}
function letterRank(s) {
  const u = String(s).toUpperCase();
  const xs = xsCount(u);
  if (xs != null) return 1 - xs;
  if (u in BASE_LETTER_RANK) return BASE_LETTER_RANK[u];
  const xl = xlCount(u);
  if (xl != null) return 3 + xl;
  return null;
}
function numericValue(s) {
  const t = String(s).trim();
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return parseFloat(t);
}
function compareSizes(a, b) {
  const na = numericValue(a), nb = numericValue(b);
  if (na != null && nb != null) return na - nb;
  const la = letterRank(a), lb = letterRank(b);
  if (la != null && lb != null) return la - lb;
  if (na != null) return -1;
  if (nb != null) return 1;
  return String(a).localeCompare(String(b));
}
function canonicalSizeKey(size) {
  const s = String(size).toUpperCase();
  const n = numericValue(s);
  if (n != null) return String(n);
  const xl = xlCount(s);
  if (xl != null) return `${xl}XL`;
  const xs = xsCount(s);
  if (xs != null) return `${xs}XS`;
  return s;
}
function appendSizeToRun(sizes, size) {
  const cur = (sizes || []).map(String);
  let at = cur.length;
  for (let i = 0; i < cur.length; i++) {
    if (compareSizes(cur[i], size) > 0) {
      at = i;
      break;
    }
  }
  const next = [...cur.slice(0, at), size, ...cur.slice(at)];
  const check = [...next.slice(0, at), ...next.slice(at + 1)];
  if (check.length !== cur.length || check.some((s, i) => s !== cur[i])) {
    throw new Error("appendSizeToRun: add-only invariant violated");
  }
  return next;
}
function withEnsured(base, extras) {
  let out = base.map(String);
  for (const e of extras) {
    if (!out.some((s) => canonicalSizeKey(s) === canonicalSizeKey(e))) out = appendSizeToRun(out, e);
  }
  return out;
}
var SIZE_RUN_SEED = {
  apparel: { key: "apparel", label: "Apparel (letters)", sizes: withEnsured(SIZES_APPAREL, ["XXXL", "4XL"]) },
  footwear: { key: "footwear", label: "Footwear (UK)", sizes: [...SIZES_FOOTWEAR] },
  kids: { key: "kids", label: "Kids Shoes (EU)", sizes: [...SIZES_KIDS] },
  "fitted-cap": { key: "fitted-cap", label: "Fitted Caps (cm)", sizes: [...SIZES_FITTED_CAP] },
  gloves: { key: "gloves", label: "Gloves", sizes: [...SIZES_GLOVES] }
};
function runSizes(run) {
  const raw = run && run.sizes;
  const arr = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];
  return arr.map((s) => String(s).trim()).filter(Boolean);
}
function sizeRunsOf(registry) {
  const live = registry && registry.sizeRuns && typeof registry.sizeRuns === "object" ? registry.sizeRuns : {};
  const out = {};
  for (const [k, run] of Object.entries(SIZE_RUN_SEED)) out[k] = { ...run, sizes: [...run.sizes] };
  for (const [k, run] of Object.entries(live)) {
    if (!run || typeof run !== "object") continue;
    const sizes = runSizes(run);
    if (!sizes.length) continue;
    out[k] = { key: k, label: run.label || out[k] && out[k].label || k, sizes };
  }
  return out;
}
function sizesForCat(registry, cat) {
  if (!cat) return [];
  if (isOneSize(cat)) return [ONE_SIZE_SENTINEL];
  const rk = cat.sizeRunKey;
  if (rk && typeof rk === "string") {
    const runs = sizeRunsOf(registry);
    const run = runs[rk];
    const sizes = runSizes(run);
    if (sizes.length) return sizes;
  }
  return sizesOf(cat);
}

// src/utils/styleCode.js
var STYLE_CODE_FORMATS = [
  // Nike / Jordan modern: two letters + 6+3 digits.  CT8527-016 → CT8527016
  { name: "nike-alpha-6-3", re: /^[A-Z]{2}\d{7}$/ },
  // Nike / Jordan legacy: all-numeric 6+3.           315122-111 → 315122111
  { name: "numeric-6-3", re: /^\d{9}$/ },
  // Puma: numeric 6+2.                                380190-01  → 38019001
  { name: "puma-6-2", re: /^\d{8}$/ },
  // New Balance: model block then a colour suffix.    ML574EVG, U574WR2, M990GL6
  { name: "new-balance", re: /^[A-Z]{1,3}\d{3,4}[A-Z]{1,3}\d{0,2}$/ },
  // adidas: a single block, no separator at all.      IE3437, S79770, B75806
  { name: "adidas-block", re: /^[A-Z]{1,2}\d{4,6}$/ },
  // Lacoste — 2 digits + 3 letters (SMA men / SFA women / SUJ-CUJ kids…) +
  // 4 digits, often behind a "7-" footwear-category prefix on the tongue label
  // and often carrying a 2-3 char colour suffix. Researched 2026-08-06 against
  // live listings: 43SMA0034 · 46SMA0032 · 7-47SMA0057042 · 46SMA0041J18 ·
  // 7-45SMA0004075. The label form (with the 7) and the web form (without)
  // normalise DIFFERENTLY — both are accepted; our own system always reads the
  // label, so identities stay consistent within it.
  { name: "lacoste-ref", re: /^7?\d{2}(?!(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d)[A-Z]{3}\d{4}(?:[A-Z0-9]{2,3})?$/ },
  // ── LABEL SERIAL — the multi-token-label widening (owner spec 2026-08-13) ──
  // Some labels print code tokens no brand list catalogues: Timberland prints
  // A6CWNEN3 and A8425 side by side, Lacoste adds a long production-order
  // serial (TTJJ21FB00001). These are letter/digit INTERLEAVED runs — at least
  // two letter→digit alternations, 6-16 chars — which no boilerplate word or
  // address fragment produces (OR97005 has one alternation and is refused).
  // APPENDED LAST deliberately: styleCodeFormat returns the FIRST match, so
  // every code that already had a brand name keeps it; this only widens what
  // counts as code-shaped. It is matching/alias vocabulary — the brands above
  // stay the canonical shapes staff are taught to look for.
  // The leading lookahead refuses strings composed ENTIRELY of size-system
  // markers + digits ("US10UK9", "EUR42CM27"), including gender-qualified
  // markers (USM8UK8, USW8UK8) and a trailing width word (US10UK9WIDE) —
  // the one non-code shape that also interleaves (CodeRabbit, PR #354). The
  // OCR path masks size lines before extraction; this guard covers the paths
  // that validate a bare string (tier-2 output, typed).
  { name: "label-serial", re: /^(?!(?:(?:USM|USW|UKM|UKW|US|UK|EU|EUR|FR|JP|JPN|CM|BR|MX|CN|KR|AU|SIZE)\d+)+(?:WIDE)?$)(?=[A-Z0-9]{6,16}$)(?:[A-Z]+\d+){2,}[A-Z]{0,8}$/ }
];
function normaliseStyleCode(raw) {
  if (typeof raw !== "string") return "";
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function styleCodeFormat(raw) {
  const norm = normaliseStyleCode(raw);
  if (!norm) return null;
  const hit = STYLE_CODE_FORMATS.find((f) => f.re.test(norm));
  return hit ? hit.name : null;
}
function formatStyleCodeForDisplay(raw) {
  const norm = normaliseStyleCode(raw);
  if (!norm) return "";
  switch (styleCodeFormat(norm)) {
    case "nike-alpha-6-3":
    case "numeric-6-3":
      return `${norm.slice(0, -3)}-${norm.slice(-3)}`;
    case "puma-6-2":
      return `${norm.slice(0, -2)}-${norm.slice(-2)}`;
    default:
      return norm;
  }
}

// src/utils/eanBarcode.js
var PRINTED_BARCODE_LENGTHS = [8, 12, 13];
function eanCheckDigit(body) {
  const digits = String(body ?? "");
  if (!/^\d+$/.test(digits)) return null;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const fromRight = digits.length - 1 - i;
    sum += Number(digits[i]) * (fromRight % 2 === 0 ? 3 : 1);
  }
  return (10 - sum % 10) % 10;
}
function hasValidCheckDigit(code) {
  const s = String(code ?? "");
  if (!/^\d{2,}$/.test(s)) return false;
  const expected = eanCheckDigit(s.slice(0, -1));
  return expected != null && expected === Number(s[s.length - 1]);
}
var REFUSE_EMPTY = "empty";
var REFUSE_LENGTH = "length";
var REFUSE_CHECK_DIGIT = "check_digit";
function normalisePrintedBarcode(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return { ok: false, reason: REFUSE_EMPTY, message: "No barcode number was read." };
  const digits = text.replace(/[\s-]/g, "");
  if (!/^\d+$/.test(digits) || !PRINTED_BARCODE_LENGTHS.includes(digits.length)) {
    return {
      ok: false,
      reason: REFUSE_LENGTH,
      message: `“${text}” is not a printed barcode — those are 13 digits (EAN-13), 12 (UPC-A) or 8 (EAN-8).`
    };
  }
  if (!hasValidCheckDigit(digits)) {
    return {
      ok: false,
      reason: REFUSE_CHECK_DIGIT,
      message: `${digits} failed its check digit — one of the numbers is wrong. Photograph the barcode again, or type it from the box.`
    };
  }
  return { ok: true, code: digits };
}
function indexCodesFor(code) {
  const s = String(code ?? "");
  if (!/^\d+$/.test(s)) return [];
  if (s.length === 12) return [s, `0${s}`];
  if (s.length === 13 && s.startsWith("0")) return [s, s.slice(1)];
  return [s];
}
var PRINTED_FREE = "free";
var PRINTED_ALREADY = "already";
var PRINTED_CONFLICT = "conflict";
var PRINTED_SIZE_MISMATCH = "size_mismatch";
function printedBarcodeOutcome(owners, productId, expectedSize = "_") {
  const rows = Array.isArray(owners) ? owners : [];
  const wanted = normaliseIndexSize(expectedSize);
  const clash = rows.find((r) => r && r.productId && r.productId !== productId);
  if (clash) return { kind: PRINTED_CONFLICT, code: clash.code, otherProductId: clash.productId };
  const wrongSize = rows.find((r) => r && r.productId === productId && r.productId && normaliseIndexSize(r.size) !== wanted);
  if (wrongSize) {
    return {
      kind: PRINTED_SIZE_MISMATCH,
      code: wrongSize.code,
      indexedSize: normaliseIndexSize(wrongSize.size),
      expectedSize: wanted
    };
  }
  const free = rows.filter((r) => r && !r.productId).map((r) => r.code);
  if (!free.length && rows.length) return { kind: PRINTED_ALREADY };
  return { kind: PRINTED_FREE, codes: free };
}
function normaliseIndexSize(size) {
  return size == null || size === "" ? "_" : String(size);
}

// src/utils/newProductRecord.js
var isPrintedBarcode = (v) => normalisePrintedBarcode(v).ok;
var VALID_HUBS = [...hubsOf(SEED_REGISTRY)].sort((a, b) => b.section - a.section || a.sort - b.sort).map((l) => l.id);
function cleanHubs(hubs, isClothing) {
  const cleaned = (Array.isArray(hubs) ? hubs : []).filter((h) => isClothing ? h !== "hub1" : true).filter((h) => VALID_HUBS.includes(h));
  if (cleaned.length) return [...new Set(cleaned)];
  return isClothing ? ["hub2"] : ["hub1"];
}
function buildNewProduct(registry, formIn, extras = {}) {
  let fixKey = headwearCategoryKeyFor(formIn && formIn.name, formIn && formIn.categoryKey);
  if (fixKey) {
    const chosen = catByKey(registry, formIn.categoryKey);
    if (!chosen || !isOneSize(chosen) || !legacyFor(registry, fixKey)) fixKey = null;
  }
  const form = fixKey ? { ...formIn, categoryKey: fixKey } : formIn;
  const cat = catByKey(registry, form && form.categoryKey);
  const legacy = legacyFor(registry, form && form.categoryKey);
  if (!cat || !legacy) return null;
  const runSizes2 = sizesForCat(registry, cat);
  if (!runSizes2.length) return null;
  let sizes;
  if (runSizes2.length === 1 && runSizes2[0] === "_") {
    sizes = runSizes2;
  } else {
    const chosen = new Set(
      (Array.isArray(form.sizeRun) ? form.sizeRun : []).map((x) => String(x).trim()).filter(Boolean)
    );
    sizes = runSizes2.filter((sz) => chosen.has(String(sz)));
    if (!sizes.length) return null;
  }
  const isClothing = legacy.productType === "clothing";
  const product = {
    name: String(form.name || "").trim(),
    // ── NEW — inert. Nothing in either repo reads it yet.
    categoryKey: cat.key,
    // ── LEGACY — load-bearing. Do not remove.
    category: legacy.category,
    brand: extras.brand ?? null,
    // "unrecognised" when the name names no known brand (src/utils/brands.js) —
    // the product is saved with NO brand rather than its first word. Omitted otherwise.
    ...extras.brandFlag ? { brandFlag: extras.brandFlag } : {},
    ...extras.brandSource ? { brandSource: extras.brandSource } : {},
    photo: form.photo,
    photoUrl: extras.photoUrl ?? null,
    hubs: cleanHubs(form.hubs, isClothing),
    sizes,
    id: extras.id
  };
  if (legacy.subcategory != null) product.subcategory = legacy.subcategory;
  if (legacy.productType != null) product.productType = legacy.productType;
  const stockNum = Number(form.stockPrice);
  const retailNum = Number(form.retailPrice);
  if (Number.isFinite(stockNum) && stockNum > 0) product.stockPrice = stockNum;
  if (Number.isFinite(retailNum) && retailNum > 0) product.retailPrice = retailNum;
  product.hasShoeBoxOption = isClothing ? false : !!form.hasShoeBoxOption;
  if (extras.photoUploaded && extras.photoUpdatedAt != null) product.photoUpdatedAt = extras.photoUpdatedAt;
  const styleCodeNormalised = normaliseStyleCode(extras.styleCode);
  if (styleCodeNormalised) {
    const typed = String(extras.styleCode || "").trim();
    product.styleCode = typed || formatStyleCodeForDisplay(styleCodeNormalised);
    product.styleCodeNormalised = styleCodeNormalised;
  }
  if (typeof extras.labelColorway === "string" && extras.labelColorway.trim()) {
    product.labelColorway = extras.labelColorway.trim().slice(0, 64);
  }
  if (typeof extras.labelUpc === "string" && /^\d{12,14}$/.test(extras.labelUpc)) {
    product.labelUpc = extras.labelUpc;
  }
  if (typeof extras.labelModelName === "string" && extras.labelModelName.trim()) {
    product.labelModelName = extras.labelModelName.trim().slice(0, 64);
  }
  if (isPerfume(legacy) && typeof extras.printedBarcode === "string" && isPrintedBarcode(extras.printedBarcode)) {
    product.printedBarcode = extras.printedBarcode;
  }
  const clean = cleanDominantColours(extras.dominantColours);
  if (clean) product.dominantColours = clean;
  const exempt = extras.exempt;
  if (exempt && typeof exempt.reason === "string" && exempt.reason) {
    product.styleCodeExempt = true;
    product.styleCodeExemptReason = exempt.reason;
    product.styleCodeExemptBy = exempt.by ?? null;
    product.styleCodeExemptAt = Number.isFinite(exempt.at) ? exempt.at : null;
  }
  return product;
}
function cleanDominantColours(swatches) {
  if (!Array.isArray(swatches) || !swatches.length) return null;
  const clean = swatches.filter((s) => s && Number.isFinite(s.r) && Number.isFinite(s.g) && Number.isFinite(s.b)).slice(0, 3).map((s) => ({ r: s.r, g: s.g, b: s.b, w: Number.isFinite(s.w) ? s.w : 0 }));
  return clean.length ? clean : null;
}
function stampStyleCodeProvenance(product, intake, confirmedBy) {
  if (!product || !intake) return product;
  if (!product.styleCodeNormalised) return product;
  if (intake.styleCodeSource != null) product.styleCodeSource = intake.styleCodeSource;
  if (intake.styleCodeFetchedAt != null) product.styleCodeFetchedAt = intake.styleCodeFetchedAt;
  if (confirmedBy != null) product.styleCodeConfirmedBy = confirmedBy;
  return product;
}
function isSetSafe(value) {
  if (value === void 0) return false;
  if (value === null || typeof value !== "object") return true;
  return Object.values(value).every(isSetSafe);
}

// src/utils/searchIdentity.js
var SEARCH_IDENTITY_PATH = "product_identity";
function buildRecordIdentity(product, { at = null, by = "migration" } = {}) {
  const text = String(product?.name ?? "").trim();
  if (!text) return null;
  const brand = String(product?.brand ?? "").trim();
  return {
    text,
    source: "record",
    confidence: null,
    ...brand ? { brand } : {},
    capturedAt: at,
    capturedBy: by
  };
}

// src/utils/sizeKey.js
var ILLEGAL_RTDB_CHARS = /[.#$[\]/\s]/g;
function encodeSizeKey(size) {
  if (typeof size === "number") size = String(size);
  if (typeof size !== "string") return size;
  return size.replace(ILLEGAL_RTDB_CHARS, "_");
}
function stockSizeKey(size) {
  if (size == null || size === "" || size === "Free Size") return "_";
  return encodeSizeKey(size);
}
var ILLEGAL_SEGMENT = /[.#$/[\]]/;
function assertSafeSegment(segment, label = "segment") {
  const s = String(segment);
  if (s === "" || ILLEGAL_SEGMENT.test(s)) {
    throw new Error(
      `Illegal RTDB path ${label}: "${s}" — a key must be non-empty and cannot contain ".", "#", "$", "/", "[" or "]". Encode it first (encodeSizeKey/stockSizeKey).`
    );
  }
  return s;
}
function stockCellPath(loc, productId, size) {
  return `stock/${assertSafeSegment(loc, "location")}/${assertSafeSegment(productId, "productId")}/${assertSafeSegment(stockSizeKey(size), "size key")}`;
}

// src/components/admin/receiveEntries.js
function receiveEntries(sizes, values) {
  return sizes.map((s) => [s, parseInt(values[s], 10)]).filter(([, n]) => Number.isFinite(n) && n > 0);
}
function zeroEntries(sizes, values) {
  return sizes.filter((s) => {
    const raw = values[s];
    if (raw == null || String(raw).trim() === "") return false;
    const n = Number(String(raw).trim());
    return n === 0;
  });
}

// src/components/stock/barcode.js
var BARCODE_DIGITS = 8;
var BARCODE_MAX = 99999999;
function formatBarcode(n) {
  return String(n).padStart(BARCODE_DIGITS, "0");
}
function barcodeSizeKey(size) {
  if (size == null || size === "") return "_";
  return encodeSizeKey(size);
}
function barcodeIndexRecord(productId, size, at) {
  const rec = { productId, at };
  if (size != null && size !== "") rec.size = size;
  return rec;
}

// src/utils/styleCodeClaimCore.js
var STYLE_CODE_INDEX_PATH = "style_code_index";
function buildClaim({ productId, uid, nowMs }) {
  const claim = { productId: String(productId), claimedAt: Number(nowMs) };
  if (uid) claim.claimedBy = String(uid);
  return claim;
}

// src/createProduct/createProductCore.js
var TAXONOMY_PATH = "settings/productTaxonomy";
function resolveTaxonomy(v) {
  const usable = !!(v && typeof v === "object" && v.cats && typeof v.cats === "object" && Object.keys(v.cats).length > 0);
  return usable ? v : TAXONOMY_SEED;
}
var CREATE_KEYS_ROOT = "product_create_keys";
var SKU_MAX = 9999;
var KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
var PID_RE = /^p[0-9]{10,16}$/;
var ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
var str = (v, max) => typeof v === "string" ? v.slice(0, max) : null;
var finiteOrNull = (v) => typeof v === "number" && Number.isFinite(v) ? v : null;
function reject(code, message) {
  return { ok: false, code, message };
}
function cleanCreatePayload(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  if (typeof p.key !== "string" || !KEY_RE.test(p.key)) return reject("invalid-argument", "This save has no valid key. Reload and save again.");
  if (typeof p.productId !== "string" || !PID_RE.test(p.productId)) return reject("invalid-argument", "This save has no valid product id. Reload and save again.");
  const f = p.form && typeof p.form === "object" ? p.form : {};
  const name = String(f.name ?? "").trim();
  if (!name) return reject("invalid-argument", "Give the product a name.");
  if (name.length > 200) return reject("invalid-argument", "That name is too long.");
  if (typeof f.categoryKey !== "string" || !f.categoryKey) return reject("invalid-argument", "Pick a category.");
  const recvLoc = typeof p.recvLoc === "string" && ID_RE.test(p.recvLoc) ? p.recvLoc : null;
  if (!recvLoc) return reject("invalid-argument", "Pick the location this stock is being received into before saving.");
  const recvQtys = {};
  if (p.recvQtys && typeof p.recvQtys === "object") {
    for (const [k, v] of Object.entries(p.recvQtys)) {
      if (typeof k !== "string" || k.length > 24) continue;
      if (typeof v !== "string" && typeof v !== "number") continue;
      const sv = String(v).trim();
      if (/^\d+$/.test(sv)) {
        const digits = sv.replace(/^0+(?=\d)/, "");
        if (digits.length > 8) return reject("invalid-argument", "That quantity is too large. Check the numbers and save again.");
        recvQtys[k] = digits;
      } else recvQtys[k] = sv.slice(0, 8);
    }
  }
  const i = p.intake && typeof p.intake === "object" ? p.intake : null;
  const exempt = i && i.exempt && typeof i.exempt === "object" && typeof i.exempt.reason === "string" && i.exempt.reason ? { reason: i.exempt.reason.slice(0, 80) } : null;
  const by = p.by && typeof p.by === "object" ? p.by : {};
  const stamp = {
    deviceId: str(by.deviceId, 64),
    personName: str(by.personName, 80),
    ...typeof by.store === "string" ? { store: by.store.slice(0, 40) } : {},
    ...typeof by.homeStore === "string" ? { homeStore: by.homeStore.slice(0, 40) } : {},
    ...by.away === true ? { away: true } : {}
  };
  return {
    ok: true,
    payload: {
      key: p.key,
      productId: p.productId,
      form: {
        name,
        categoryKey: f.categoryKey.slice(0, 64),
        sizeRun: (Array.isArray(f.sizeRun) ? f.sizeRun : []).slice(0, 40).map((x) => String(x).slice(0, 24)),
        photo: typeof f.photo === "string" ? f.photo.slice(0, 16) : "",
        hubs: (Array.isArray(f.hubs) ? f.hubs : []).slice(0, 8).map((x) => String(x).slice(0, 40)),
        stockPrice: typeof f.stockPrice === "number" || typeof f.stockPrice === "string" ? String(f.stockPrice).slice(0, 16) : "",
        retailPrice: typeof f.retailPrice === "number" || typeof f.retailPrice === "string" ? String(f.retailPrice).slice(0, 16) : "",
        hasShoeBoxOption: f.hasShoeBoxOption === true,
        printedBarcode: typeof f.printedBarcode === "string" ? f.printedBarcode.slice(0, 20) : null
      },
      intake: i ? {
        styleCode: str(i.styleCode, 64),
        labelColorway: str(i.labelColorway, 64),
        labelUpc: str(i.labelUpc, 16),
        labelModelName: str(i.labelModelName, 64),
        styleCodeSource: str(i.styleCodeSource, 40),
        styleCodeFetchedAt: finiteOrNull(i.styleCodeFetchedAt),
        exempt
      } : null,
      recvLoc,
      recvQtys,
      by: stamp
    }
  };
}
function reserveCounters(current, sizeCodeCount) {
  const lastSku = current && typeof current.lastSku === "number" ? current.lastSku : 0;
  const lastBarcode = current && typeof current.lastBarcode === "number" ? current.lastBarcode : 0;
  const n = Math.max(0, Number(sizeCodeCount) || 0);
  const nextSku = lastSku + 1;
  const lastUsed = lastBarcode + 1 + n;
  if (nextSku > SKU_MAX) return { error: "SKU counter exhausted (max 9999). Contact admin to expand width." };
  if (lastUsed > BARCODE_MAX) return { error: "Barcode counter exhausted (max 99999999). Contact admin to expand width." };
  const sizeCodes = [];
  for (let k = 0; k < n; k += 1) sizeCodes.push(formatBarcode(lastBarcode + 2 + k));
  return {
    meta: { ...current || {}, lastSku: nextSku, lastBarcode: lastUsed },
    sku: String(nextSku).padStart(4, "0"),
    barcode: formatBarcode(lastBarcode + 1),
    sizeCodes
  };
}
function buildProductRecord({ taxonomy, payload, uid, nowMs }) {
  const { form, intake } = payload;
  const b = brandInfo(form.name);
  const product = buildNewProduct(taxonomy, form, {
    id: payload.productId,
    photoUrl: null,
    brand: b.brand,
    brandFlag: b.flag,
    brandSource: b.source,
    styleCode: intake ? intake.styleCode : null,
    labelColorway: intake ? intake.labelColorway : null,
    labelUpc: intake ? intake.labelUpc : null,
    labelModelName: intake ? intake.labelModelName : null,
    printedBarcode: form.printedBarcode || null,
    dominantColours: null,
    // The exemption is stamped with the CALLER's uid, never one from the payload.
    exempt: intake && intake.exempt ? { reason: intake.exempt.reason, by: uid, at: nowMs } : null,
    photoUploaded: false,
    photoUpdatedAt: null
  });
  if (!product) return null;
  const printedCode = product.printedBarcode || null;
  delete product.printedBarcode;
  product.createdBy = { uid, deviceId: payload.by.deviceId ?? null, at: nowMs };
  product.newArrivalAt = nowMs;
  stampStyleCodeProvenance(product, intake, uid);
  if (typeof product.styleCodeFetchedAt === "number" && product.styleCodeFetchedAt > nowMs) product.styleCodeFetchedAt = nowMs;
  return { product, printedCode };
}
function sizeCodeCountFor(product, printedCode) {
  if (printedCode) return 0;
  return (product.sizes && product.sizes.length ? product.sizes : [null]).length;
}
function openingStockUpdates({ productId, loc, sizes, recvQtys, uid, nowIso, by, movementIdFor }) {
  const updates = {};
  const received = [];
  const seeded = [];
  for (const zSize of zeroEntries(sizes, recvQtys)) {
    updates[stockCellPath(loc, productId, zSize)] = { qty: 0, v: 0, mv: "seed", lastType: "count", state: "live", updatedAt: nowIso, updatedBy: uid };
    seeded.push(zSize);
  }
  for (const [size, qty] of receiveEntries(sizes, recvQtys)) {
    const mvId = movementIdFor(size);
    const path = stockCellPath(loc, productId, size);
    updates[`stock_movements/${mvId}`] = {
      type: "received",
      productId,
      size,
      qty: Number(qty),
      from: null,
      to: loc,
      before: { [loc]: 0 },
      after: { [loc]: Number(qty) },
      actor: uid,
      actorRole: null,
      ts: nowIso,
      appliedAt: nowIso,
      reason: null,
      link: { orderId: null, transferId: null, refillId: null, saleId: null, deviceId: by && by.deviceId ? by.deviceId : null },
      by
    };
    updates[`${path}/qty`] = Number(qty);
    updates[`${path}/v`] = 0;
    updates[`${path}/mv`] = mvId;
    updates[`${path}/lastType`] = "received";
    updates[`${path}/updatedAt`] = nowIso;
    updates[`${path}/updatedBy`] = uid;
    received.push({ size, added: Number(qty), movementId: mvId });
  }
  return { updates, received, seeded };
}
function openingMovementId(productId, size) {
  return `np_${productId}_${barcodeSizeKey(size)}`.replace(/[.#$/[\]\s]/g, "_");
}
function buildCreatePlan({ taxonomy, payload, uid, nowMs, nowIso, reserved, canStock, printedOwners = null, locationExists = true }) {
  const built = buildProductRecord({ taxonomy, payload, uid, nowMs });
  if (!built) return reject("failed-precondition", "That category is no longer available. Pick a category again.");
  const { product, printedCode } = built;
  const id = product.id;
  product.sku = reserved.sku;
  product.barcode = reserved.barcode;
  const warnings = [];
  const updates = {};
  const sizes = product.sizes;
  const sizeList = sizes.length ? sizes : [null];
  let printedAttached = false;
  let mintCodes = !printedCode;
  if (printedCode) {
    const parsed = normalisePrintedBarcode(printedCode);
    const verdict = parsed.ok ? printedBarcodeOutcome(printedOwners || [], id, "_") : { kind: "invalid" };
    if (!canStock) {
      warnings.push({ kind: "printed_barcode_not_attached", code: printedCode, reason: "no_stock_role" });
    } else if (parsed.ok && verdict.kind === PRINTED_FREE && verdict.codes && verdict.codes.length) {
      const record = barcodeIndexRecord(id, "_", nowIso);
      for (const c of verdict.codes) updates[`barcodes/${c}`] = record;
      product.printedBarcode = parsed.code;
      printedAttached = true;
    } else {
      mintCodes = true;
      warnings.push({
        kind: "printed_barcode_not_attached",
        code: printedCode,
        reason: verdict.kind === PRINTED_CONFLICT ? "conflict" : verdict.kind,
        otherProductId: verdict.otherProductId || null
      });
    }
  }
  let mintedCodes = null;
  if (mintCodes) {
    if (!canStock) {
      warnings.push({ kind: "barcodes_not_minted", reason: "no_stock_role" });
    } else if (reserved.sizeCodes.length < sizeList.length) {
      return { ok: false, code: "needs-size-codes", needed: sizeList.length };
    } else {
      mintedCodes = [];
      product.barcodes = {};
      sizeList.forEach((size, k) => {
        const code = reserved.sizeCodes[k];
        product.barcodes[barcodeSizeKey(size)] = code;
        updates[`barcodes/${code}`] = barcodeIndexRecord(id, size, nowIso);
        mintedCodes.push({ size: size == null ? "_" : size, code });
      });
    }
  }
  let received = [];
  let seeded = [];
  const wantsStock = zeroEntries(sizes, payload.recvQtys).length + receiveEntries(sizes, payload.recvQtys).length > 0;
  if (wantsStock && !canStock) {
    warnings.push({ kind: "stock_not_received", reason: "no_stock_role", sizes: receiveEntries(sizes, payload.recvQtys).map(([s, n]) => `${s}×${n}`), zeros: zeroEntries(sizes, payload.recvQtys) });
  } else if (wantsStock && !locationExists) {
    warnings.push({ kind: "stock_not_received", reason: "unknown_location", sizes: receiveEntries(sizes, payload.recvQtys).map(([s, n]) => `${s}×${n}`), zeros: zeroEntries(sizes, payload.recvQtys) });
  } else if (wantsStock) {
    const stock = openingStockUpdates({
      productId: id,
      loc: payload.recvLoc,
      sizes,
      recvQtys: payload.recvQtys,
      uid,
      nowIso,
      by: {
        deviceId: payload.by.deviceId ?? null,
        personName: payload.by.personName ?? null,
        atMs: nowMs,
        ...payload.by.store ? { store: payload.by.store } : {},
        ...payload.by.homeStore ? { homeStore: payload.by.homeStore } : {},
        ...payload.by.away ? { away: true } : {}
      },
      movementIdFor: (size) => openingMovementId(id, size)
    });
    Object.assign(updates, stock.updates);
    received = stock.received;
    seeded = stock.seeded;
  }
  if (!isSetSafe(product)) return reject("internal", "The product record could not be built safely. Nothing was saved.");
  updates[`products/${id}`] = product;
  const identity = buildRecordIdentity(product, { at: nowMs, by: "rename-guard" });
  if (identity) updates[`${SEARCH_IDENTITY_PATH}/${id}`] = identity;
  const result = {
    ok: true,
    productId: id,
    name: product.name,
    sku: product.sku,
    barcode: product.barcode,
    sizes,
    recvLoc: payload.recvLoc,
    received: received.map(({ size, added }) => ({ size, added })),
    seeded,
    printedBarcode: printedAttached ? product.printedBarcode : null,
    barcodes: mintedCodes,
    styleCodeNormalised: product.styleCodeNormalised || null,
    styleCode: product.styleCode || null,
    warnings,
    createdAt: nowMs
  };
  return { ok: true, product, updates, result };
}
function normaliseResult(r) {
  const x = r && typeof r === "object" ? r : {};
  return {
    ok: true,
    productId: x.productId ?? null,
    name: x.name ?? "",
    sku: x.sku ?? null,
    barcode: x.barcode ?? null,
    sizes: Array.isArray(x.sizes) ? x.sizes : [],
    recvLoc: x.recvLoc ?? null,
    received: Array.isArray(x.received) ? x.received : [],
    seeded: Array.isArray(x.seeded) ? x.seeded : [],
    printedBarcode: x.printedBarcode ?? null,
    barcodes: Array.isArray(x.barcodes) ? x.barcodes : null,
    styleCodeNormalised: x.styleCodeNormalised ?? null,
    styleCode: x.styleCode ?? null,
    warnings: Array.isArray(x.warnings) ? x.warnings.map((w) => ({ ...w })) : [],
    createdAt: x.createdAt ?? null
  };
}
function sizeCodesNeeded(args) {
  const built = buildProductRecord(args);
  if (!built) return 0;
  const n = (built.product.sizes.length ? built.product.sizes : [null]).length;
  const dry = buildCreatePlan({ ...args, reserved: { sku: "0000", barcode: "00000000", sizeCodes: Array.from({ length: n }, (_, k) => `dry${k}`) } });
  return dry.ok && dry.result.barcodes ? n : 0;
}
function styleCodeClaimFor(product, uid, nowMs) {
  if (!product || !product.styleCodeNormalised) return null;
  return { path: `${STYLE_CODE_INDEX_PATH}/${product.styleCodeNormalised}`, claim: buildClaim({ productId: product.id, uid, nowMs }) };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  BARCODE_MAX,
  CREATE_KEYS_ROOT,
  SKU_MAX,
  STYLE_CODE_INDEX_PATH,
  TAXONOMY_PATH,
  buildCreatePlan,
  buildProductRecord,
  cleanCreatePayload,
  indexCodesFor,
  normalisePrintedBarcode,
  normaliseResult,
  openingMovementId,
  openingStockUpdates,
  reject,
  reserveCounters,
  resolveTaxonomy,
  sizeCodeCountFor,
  sizeCodesNeeded,
  styleCodeClaimFor
});
