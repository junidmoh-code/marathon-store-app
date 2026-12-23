// ─── WHEN THE BRAND LIST ALONE MAY DECIDE — pure (S143-BRANDNAMES, Junid 23 Dec 2026 20:35) ───
// The local model has no room on this Mac for much of the day. A correction needs no second opinion when its wording is
// of a kind that was approved product by product, against the photo, on 23 Dec 2026 (426 approved, 4 rejected) and can
// mean nothing else in a clothes shop. Everything else is doubtful and still waits for the model.
// Left out on purpose: Boss (it was HUGO twice), New Era (it was '47), and everyday words or place names: Karl,
// Essentials, Supreme, Omega, Jordan, Casablanca, On Cloud, Purple Brand, Saint Michael, Fear of God, Gallery Dept.
import { proposeName, brandsIn } from "./plan.mjs";

const SURE = new Set(["Lacoste", "Nike", "Nike Air", "Nike Air Jordan", "Air Jordan", "Adidas", "Diesel", "Karl Lagerfeld", "Hugo Boss", "Louis Vuitton", "G-Star Raw",
  "Balenciaga", "Hermes", "Hermes Paris", "Philipp Plein", "Under Armour", "Armani", "Armani Exchange", "Emporio Armani", "Giorgio Armani", "Michael Kors",
  "Calvin Klein", "Amiri", "Cartier", "Christian Louboutin", "Enfants Riches Deprimes", "Gucci", "True Religion", "Dior", "Prada", "Loro Piana",
  "Alexander McQueen", "Daniel Wellington", "Dolce & Gabbana", "Dsquared2", "Givenchy", "Loewe", "Maison Margiela", "Montblanc", "Polo Ralph Lauren",
  "Ray-Ban", "TAG Heuer", "The North Face", "Tommy Hilfiger"]);
// Misspellings that are, or are one letter from, some other word or name.
const UNSURE_FORMS = new Set(["nile", "nile air", "nke", "nkie", "nyke", "enike", "hames", "hames paris", "plada", "planda", "pranda", "armai", "lay ban", "ray ben"]);
// "Nike style", "for Nike", "Nike x …": the brand may not be the maker.
const OTHER_MAKER = /\b(style|type|look|like|inspired|copy|replica|fake|for|fits|not|no|non|x|vs|or|with|dupe|dupes|copies|imitation|compatible|fit|fitting|replicas|lookalike|mane|hugo(?![\s-]*boss))\b/i;

// Words that may stand before the brand. Any other word there, or behind the brand, may be a second maker ("Fred Perry Nike", "Sacai Nike waffle").
const PLAIN = new Set(`t tee tees shirt shirts tshirt tshirts golf golfer polo tracksuit tracksuits track suit set top tops vest jersey sweater sweatshirt hoodie hoodies hoody jacket
  jackets puffer coat pants pant jean jeans denim short shorts cargo chino sock socks underwear boxer boxers cap caps hat beanie beanies bucket scarf glove gloves belt belts bag bags handbag
  sling backpack wallet purse paper paperbag watch watches bracelet ring chain necklace sunglasses glasses perfume cologne shoe shoes sneaker sneakers boot boots loafer loafers slide slides
  sandal sandals slipper slippers heels flops flip leather suede canvas cotton linen wool knit knitted long sleeve round neck v formal casual sport sports summer winter
  kid kids kid's men mens men's women womens women's ladies boys girls baby small medium large big mini s m l xl xxl xs
  black white red blue green yellow orange pink purple brown grey gray cream beige khaki navy gold silver maroon burgundy olive tan camel nude lilac turquoise light dark dack bright full and`.split(/\s+/));
// Model-line words from the approved batch.
const LINE = new Set(["air", "force", "max", "dunk", "low", "high", "mid", "retro", "baseball", "paris"]);
/** May this correction go ahead without the local model? */
export function isClear(name, plan = proposeName(name)) {
  if (!plan) return false;
  const found = brandsIn(name); // read in the name AS TYPED: a rewritten opening ("Essentially", "Loro pain at shirt") finds none, or another brand
  if (found.length !== 1 || found[0].brand !== plan.brand || !SURE.has(plan.brand)) return false;
  if (/([&+/,:;–-]|\band)\s*$/i.test(name.slice(0, found[0].at))) return false; // "Golf & Nike shorts"
  const plain = (s) => s.toLowerCase().split(/[\s,.\-/&#+():*]+/).every((w) => !w || w.length === 1 || /\d/.test(w) || PLAIN.has(w) || LINE.has(w));
  const before = name.slice(0, found[0].at);
  // A brand that moves: every other word must be plain. Only a spelling put right at the front changes nothing else.
  if (before.trim() && !(plain(before) && plain(name.slice(found[0].at + found[0].len)))) return false;
  const form = found[0].text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return !UNSURE_FORMS.has(form) && !OTHER_MAKER.test(name);
}
