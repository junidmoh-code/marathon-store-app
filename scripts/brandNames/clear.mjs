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
const OTHER_MAKER = /\b(style|type|look|like|inspired|copy|replica|fake|for|fits|not|no|x|vs|or|hugo(?![\s-]*boss))\b/i;

/** May this correction go ahead without the local model? */
export function isClear(name, plan = proposeName(name)) {
  if (!plan) return false;
  const found = brandsIn(name); // read in the name AS TYPED: a rewritten opening ("Essentially", "Loro pain at shirt") finds none, or another brand
  if (found.length !== 1 || found[0].brand !== plan.brand || !SURE.has(plan.brand)) return false;
  const form = found[0].text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return !UNSURE_FORMS.has(form) && !OTHER_MAKER.test(name);
}
