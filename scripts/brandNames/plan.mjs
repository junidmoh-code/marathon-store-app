// ─── BRAND NAMES IN PRODUCT NAMES — the decisions, pure (S143-BRANDNAMES, Junid 23 Dec 2026) ───
// House rule: a branded product's name STARTS with the correctly spelt brand, the rest stays as staff wrote it.
// proposeName(name) → { to, brand, written, why } or null when the name is already right / carries no known brand.
// Only a brand that IS WRITTEN in the name counts; nothing is ever guessed from a photo or the brand field.
//
// Each row: [correct spelling, correct written forms, misspelt written forms]. Forms are lowercase words; a space also
// matches "-", "." , "’" or "&" between the words. Longer forms win. Sorted out from the till search list
// (S142 tillSearch/brands.json) + the store app's src/utils/brands.js + what is really in the catalogue.
const ROWS = [
  ["Nike Air Jordan", ["nike air jordan"], ["air nike jordan"]],
  ["Air Jordan", ["air jordan"], ["ait jordan", "air jordon", "air jorden"]],
  ["Jordan", ["jordan"], ["jordon", "jorden", "jordn"]],
  ["Nike SB", ["nike sb"], ["sb nike"]],
  ["Nike Air", ["nike air"], ["air nike", "nile air"]],
  ["Nike", ["nike"], ["nile", "nikee", "nke", "nkie", "nyke", "enike"]],
  ["Adidas", ["adidas"], ["addidas", "adiddas", "addias", "adidass"]],
  ["Lacoste", ["lacoste"], ["lacoster", "lacosta", "locoste", "lacost", "lacosste", "lacosto"]],
  ["Hugo Boss", ["hugo boss"], ["higo boss", "hu boss", "hugoboss"]],
  ["Boss", ["boss"], ["bosss"]],
  ["Emporio Armani", ["emporio armani"], ["empirio armani", "empori armani", "empori arman", "emporio arman"]],
  ["Giorgio Armani", ["giorgio armani"], ["glorgio armani", "glorgio arman", "giorgio arman"]],
  ["Armani Exchange", ["armani exchange"], ["armai exchange"]],
  ["Armani", ["armani"], ["armai"]],
  ["Karl Lagerfeld", ["karl lagerfeld"], ["kalr lagerfeld", "karla lagerfeld", "karl lagerfield"]],
  ["Louis Vuitton", ["louis vuitton"], ["louis vitton", "louis viton", "louis vuiton"]],
  ["Diesel", ["diesel"], ["diesal", "deisel", "duesel"]],
  ["Gucci", ["gucci"], ["guccie", "guccl"]],
  ["Christian Dior", ["christian dior"], []], ["Dior", ["dior"], []],
  ["Prada", ["prada"], ["plada", "planda", "pranda"]],
  ["Hermes Paris", ["hermes paris", "hermès paris"], ["hemes paris", "hames paris"]],
  ["Hermes", ["hermes", "hermès"], ["hemes", "hames"]],
  ["Dolce & Gabbana", ["dolce gabbana", "dolce and gabbana"], ["dolce gabana", "dolce gabanna"]],
  ["Timberland", ["timberland"], ["timbalend"]],
  ["Birkenstock", ["birkenstock"], ["blrkenstock", "birkestock"]],
  ["Calvin Klein", ["calvin klein"], ["kelvin klein"]],
  ["Michael Kors", ["michael kors"], ["micheal kors"]],
  ["Saint Michael", ["saint michael"], ["saint micheal"]],
  ["Daniel Wellington", ["daniel wellington"], ["deniel wellington"]],
  ["Philipp Plein", ["philipp plein"], ["phillip plein", "phillip plain", "philip plein"]],
  ["Loro Piana", ["loro piana"], ["lori piano", "loro piano", "rolo piana", "rlori piano", "laia piana", "laina piana", "lori piana"]],
  ["Brunello Cucinelli", ["brunello cucinelli"], []],
  ["Christian Louboutin", ["christian louboutin"], ["christina louboutin", "christians louboutin"]],
  ["Alexander McQueen", ["alexander mcqueen"], ["alexander mc queen", "alexandra maqueen", "alexander maqueen"]],
  ["Under Armour", ["under armour"], ["under amour", "under armor"]],
  ["Ray-Ban", ["ray ban", "rayban"], ["lay ban", "ray ben"]],
  ["Montblanc", ["montblanc", "mont blanc"], ["montblaknc"]],
  ["Enfants Riches Deprimes", ["enfants riches deprimes", "enfants riches déprimés"], ["infants riches deprimes"]],
  ["Maison Margiela", ["maison margiela"], ["mansion mergaila"]],
  ["Tommy Hilfiger", ["tommy hilfiger"], ["lortommy hilfiger"]],
  ["True Religion", ["true religion"], ["tlue religion"]],
  ["Tom Ford", ["tom ford"], ["tomford", "top ford"]],
  ["TAG Heuer", ["tag heuer"], ["tagheuer"]],
  ["The North Face", ["the north face"], ["the north force"]],
  ["Polo Ralph Lauren", ["polo ralph lauren"], []], ["Ralph Lauren", ["ralph lauren"], []],
  ["Porsche x Boss", ["porsche x boss"], ["porche x boss"]],
  ["Essentials Fear of God", ["essentials fear of god"], ["essential fear of god", "essential fear of gid", "essentials fear of gid"]],
  ["Fear of God", ["fear of god"], ["fear of gid"]],
  ["Essentials", ["essentials"], []],
  ["Karl", ["karl"], []], ["Kayali", ["kayali"], ["kay ali"]],
  ["G-Star Raw", ["g star raw"], []], ["G-Star", ["g star", "gstar"], []],
  ["Purple Brand", ["purple brand"], ["purple bland"]],
  ["Havaianas", ["havaianas"], ["havanas"]],
  ["Paul & Shark", ["paul shark", "paul and shark"], []],
  ["Gallery Dept", ["gallery dept"], []],
  ["Stüssy", ["stussy", "stüssy"], ["stssy"]],
  ["Coach New York", ["coach new york"], []],
  ["Descente", ["descente"], []],
  ["Casablanca", ["casablanca"], ["casa blanca"]],
  ["Dsquared2", ["dsquared2"], ["dsqured2"]],
  ["On Cloud", ["on cloud"], ["oncloud"]],
  ["John Richmond", ["john richmond"], []], ["New Balance", ["new balance"], ["new balence", "new bala"]], ["New Era", ["new era"], []],
  ["Patek Philippe", ["patek philippe"], []], ["Tiffany & Co.", ["tiffany & co", "tiffany co"], []], ["Bottega Veneta", ["bottega veneta"], []],
  ["Miu Miu", ["miu miu"], []], ["Stone Island", ["stone island"], []], ["Palm Angels", ["palm angels"], []],
  ["Giuseppe Zanotti", ["giuseppe zanotti"], ["giuseppe zanott"]], ["Steve Madden", ["steve madden"], ["steve maddsen"]],
  ...["Balenciaga", "Versace", "Amiri", "Puma", "Givenchy", "Converse", "Umbro", "Reebok", "Valentino", "BALR", "UGG", "Moncler", "Swarovski",
    "Chanel", "Celine", "Rolex", "Hoka", "Loewe", "Nocta", "Rhude", "Fendi", "Burberry", "Lululemon", "Skechers", "Cartier", "Omega", "Supreme",
    "Balmain", "Replay", "Iceberg"].map((b) => [b, [b.toLowerCase()], []]),
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const FORMS = ROWS.flatMap(([brand, ok, bad]) => [...ok.map((f) => [f, brand, false]), ...bad.map((f) => [f, brand, true])])
  .sort((a, b) => b[0].length - a[0].length)
  .map(([f, brand, misspelt]) => ({ brand, misspelt, form: f, re: new RegExp(`(?<![\\p{L}\\p{N}])${f.split(" ").map(esc).join("[\\s.’'&-]*[\\s.’'&-]")}(?![\\p{L}])`, "iu") }));

// A name that already starts with one of these is a branded name in its own right (a model line, a collaboration, a house
// label): its order is never changed.
const LEADS = /^(air force|air max|airmax|airforce|sb dunk|dunk|samba|yeezy|a bathing ape|bathing ape|bape|hugo|karl|coco chanel|ck|lv|d&g|patek|fragment design|bad bunny|travis scott|supreme|comme des|versus|heuer|creed|psg|goyard|hublot|audemars|dc |vans|on|ea7|i essentials|bleu de|blue de|de chanel|matin kim|michael jordan|stephen curry|kobe bryant|lebron)\b/i;
const PREFIX = /^(kid(?:[’']?s)?|men(?:[’']?s)?|women(?:[’']?s)?|lad(?:y|ies)[’']?s?|boy[’']?s?[’']?|girl[’']?s?[’']?)\s+/i; // "Kids Nike …" is Junid's own rule: Kids stays first
const COLLAB = /\sx\s/i;
// Words that make "jordan"/"nike"… part of something else than the maker's name.
const NOT_BRAND = [/\bmichael jordan\b/i, /\bfly emirates\b/i];

const MODEL_AFTER_AIR = /^[\s-]*(max|force|jordan|zoom|vapormax|presto|huarache|foamposite|flightposite|more|griffey|pegasus|dn|structure|humara|rift|snax|monarch|tuned|span|kukini|penny|swoopes)(?:es|s)?\b/i;

/** Every known brand written in the name, longest form first, without overlaps: [{ brand, misspelt, at, len, text }] in name order. */
export function brandsIn(name) {
  const s = String(name || ""); const used = []; const out = [];
  for (const f of FORMS) {
    const m = f.re.exec(s); if (!m) continue;
    const a = m.index, b = a + m[0].length;
    // "Nike Air Max", "Nike Air Force", "Nike SB Dunk": Air / SB belongs to the model, so only "Nike" is the brand that moves.
    if (!f.misspelt && ((f.brand === "Nike Air" && MODEL_AFTER_AIR.test(s.slice(b))) || (f.brand === "Nike SB" && /^[\s-]*dunks?\b/i.test(s.slice(b))))) continue;
    if (used.some(([x, y]) => a < y && b > x)) continue;
    used.push([a, b]); out.push({ brand: f.brand, misspelt: f.misspelt, at: a, len: m[0].length, text: m[0] });
  }
  return out.sort((x, y) => x.at - y.at);
}
const squash = (s) => s.replace(/\s+/g, " ").replace(/\s+([,.])(?=\s|$)/g, "$1").trim();
// The word that used to open the name is a plain garment word ("Golf", "T-shirt"): it no longer starts the name.
// "off white" is nearly always the colour here, so Off-White is never read as a brand.
const GENERIC = /^(golf|t[ -]?shirts?|tracksuits?|pants?|jeans?|bags?|belts?|caps?|cup|watch|jacket|slides?|paper|sweat\w*|hoodies?|furry|sport|tshirts?|beanies?|shirts?)\b/i;
const lowerFirst = (s) => s.replace(GENERIC, (m) => m.toLowerCase());

export function proposeName(name) {
  const raw = String(name || ""); if (!raw.trim()) return null;
  const old = raw
    .replace(/^(\s*)essential(ly)?\b/i, "$1Essentials")              // the Essentials label, only as the first word
    .replace(/\bhugo (\d+) boss\b/i, "Hugo Boss $1")                 // "Cap Hugo 6075074 boss baseball"
    .replace(/\bloro pain at shirt/i, "Loro Piana t shirt");
  const early = old !== raw;
  if (NOT_BRAND.some((re) => re.test(old))) return null;
  const found = brandsIn(old); if (!found.length) return null;
  // 1. spelling, in place, for every brand written wrong
  let s = old; for (const f of [...found].reverse()) if (f.misspelt) s = s.slice(0, f.at) + f.brand + s.slice(f.at + f.len);
  const misspelt = found.filter((f) => f.misspelt);
  // 2. the brand to the front (never for collaborations or a name that already leads with a brand)
  const pre = (PREFIX.exec(s.trimStart()) || [""])[0]; const body = s.trimStart().slice(pre.length); const now = brandsIn(body); const first = now[0];
  let to = s, moved = false;
  if (first && first.at > 0 && !LEADS.test(body) && !COLLAB.test(body)) {
    const front = first.misspelt ? first.brand : (first.brand === "G-Star Raw" || first.brand === "G-Star") ? first.text : first.brand;
    const rest = squash(body.slice(0, first.at) + " " + body.slice(first.at + first.len).replace(/^-+(?=\p{L})/u, " "));
    to = `${pre}${front} ${lowerFirst(rest)}`; moved = true;
  }
  to = squash(to);
  if (!misspelt.length && !moved && !early) return null;
  if (to.toLowerCase() === squash(raw).toLowerCase()) return null;
  return { to, brand: (misspelt[0] || first).brand, written: (misspelt[0] || first).text, why: [misspelt.length || early ? "misspelt" : null, moved ? "brand to front" : null].filter(Boolean).join(" + ") };
}
