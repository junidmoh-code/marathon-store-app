// [S127-DUPLICATES] Pure helpers for the photo duplicate finder. No I/O, no Firebase. Unit-tested (lib.test.mjs).
import crypto from "node:crypto";
import { studioPhotoOf } from "../../src/utils/aiPhoto.js";
import { brandFromLabel } from "../../src/utils/brands.js";
import { productIsFootwear } from "../../src/utils/footwearLine.js";

// The only /products/{pid}/{field} children this finder reads (one narrow read each). studioPhotoSource is what
// studioIsStale() (src/utils/aiPhoto.js) needs besides photoUpdatedAt. (There is no `studioPhotoAt` field in this codebase.)
export const FIELDS = Object.freeze([
  "name", "brand", "category", "categoryKey", "subcategory", "productType", "styleCode", "styleCodeNormalised",
  "photoUrl", "studioPhotoUrl", "studioPhotoSource", "photoUpdatedAt", "retailPrice", "mergedInto", "deactivated",
]);

export const DINO_MIN = 0.8;
export const SCORE_MIN = 0.8;
// [S127 tuning, 19 Dec, on the live catalogue] On the cropped product, a pair is judged only if it looks this alike
// AND its colours agree (a different colourway is never a duplicate). A shared style code replaces BOTH bars (look and
// colour) with SAME_CODE_LOOK_MIN: style codes are colourway-specific, so colour noise (lighting, crop) must not hide a
// code match; Opus still judges colour.
export const LOOK_MIN = { footwear: 0.90, rest: 0.94 };
export const COLOUR_MIN = 0.90;
export const SAME_CODE_LOOK_MIN = 0.80;
export const BRAND_CONFLICT_KEEP = 0.95;
export const CATEGORY_CONFLICT_KEEP = 0.93;
export const MAX_GROUPS = 300;
export const MIN_CONFIDENCE = 0.6;
export const CURSOR_MAX_AGE_MS = 25 * 24 * 3600e3;

export const sha1 = (s) => crypto.createHash("sha1").update(String(s)).digest("hex");
// The key changes when the URL changes OR the photo was re-shot at the same URL (photoUpdatedAt / studioPhotoSource.at).
export const photoKeyOf = (url, photoUpdatedAt = 0, studioAt = 0) => sha1(`${url}|${Number(photoUpdatedAt) || 0}|${Number(studioAt) || 0}`).slice(0, 12);
/** Same id the app's /duplicate_candidates uses. */
export const pairId = (a, b) => [a, b].sort().join("__");

/** The pid a /mirror_changes entry names, or null. `k` may be `pid` or `pid/...`. */
export function productPidOfFeedEntry(entry) {
  if (!entry || entry.n !== "products" || typeof entry.k !== "string") return null;
  const pid = entry.k.split("/")[0];
  return pid || null;
}

const FOOTWEAR_WORD_RE = /\b(footwear|sneakers?|boots|sandals?|slides|shoes?|heels|loafers?)\b/i;
/** Footwear: the app's own predicate (catalogue key / legacy category), plus the subcategory / productType words. */
export function isFootwearProduct(f) {
  if (productIsFootwear(f)) return true;
  if (typeof f?.categoryKey === "string" && f.categoryKey.trim()) return false; // a set registry key is authoritative
  return FOOTWEAR_WORD_RE.test(`${f?.subcategory || ""} ${f?.productType || ""}`);
}

const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The trimmed products.json record from a product's FIELDS; null when every field is empty (the product is gone). */
export function buildRecord(fields, now = Date.now()) {
  const f = fields || {};
  if (FIELDS.every((k) => f[k] == null)) return null;
  const studio = studioPhotoOf(f);
  const photo = studio || str(f.photoUrl);
  return {
    name: str(f.name), brand: str(f.brand), category: str(f.category), categoryKey: str(f.categoryKey),
    subcategory: str(f.subcategory), productType: str(f.productType), styleCode: str(f.styleCode),
    styleCodeNormalised: str(f.styleCodeNormalised),
    retailPrice: Number.isFinite(Number(f.retailPrice)) && f.retailPrice !== null && f.retailPrice !== "" ? Number(f.retailPrice) : null,
    mergedInto: f.mergedInto ? String(f.mergedInto) : null,
    deactivated: !!f.deactivated,
    photo, photoKey: photo ? photoKeyOf(photo, f.photoUpdatedAt, f.studioPhotoSource?.at) : null, studio: !!studio,
    footwear: isFootwearProduct(f), seenAt: now,
  };
}

/** Eligible = present, not merged, not deactivated, has a photo. */
export const isEligible = (rec) => !!rec && !rec.gone && !rec.mergedInto && !rec.deactivated && !!rec.photo && !!rec.photoKey;

export const photoFileName = (pid, photoKey) => `${pid}-${photoKey}.jpg`;

/** What photos.mjs must do: files to download (eligible, missing) and files to remove (stale / ineligible). Pure. */
export function planPhotos(products, existingFiles) {
  const have = new Set(existingFiles);
  const want = new Map();
  for (const [pid, rec] of Object.entries(products)) if (isEligible(rec)) want.set(photoFileName(pid, rec.photoKey), { pid, photoKey: rec.photoKey, url: rec.photo });
  const download = [...want.entries()].filter(([f]) => !have.has(f)).map(([file, v]) => ({ file, ...v }));
  const remove = existingFiles.filter((f) => /\.jpg$/.test(f) && !want.has(f));
  return { download, remove };
}

// ── Signals ─────────────────────────────────────────────────────────────────
/** Canonical brand of a product (the stored brand field, run through the app's brand canonicaliser), or null. */
export const canonicalBrand = (rec) => (rec?.brand ? brandFromLabel(rec.brand) : null);

const normCode = (c) => String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Every code a product answers to: its own styleCodeNormalised plus all codes in the identity map entry. */
export function codesOf(rec, identityEntry) {
  const s = new Set();
  if (rec?.styleCodeNormalised) s.add(normCode(rec.styleCodeNormalised));
  for (const c of identityEntry?.c || []) s.add(normCode(c));
  s.delete("");
  return s;
}

/** Pairs registered as DIFFERENT COLOURWAYS: both are owners (productId or a sibling) of one /style_code_index row. → Set<pairId>. */
export function siblingPairSet(styleIndex) {
  const out = new Set();
  for (const row of Object.values(styleIndex || {})) {
    if (!row || typeof row !== "object") continue;
    const owners = new Set();
    if (row.productId) owners.add(String(row.productId));
    for (const [id, v] of Object.entries(row.siblings && typeof row.siblings === "object" ? row.siblings : {})) if (v) owners.add(id);
    const list = [...owners];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) out.add(pairId(list[i], list[j]));
  }
  return out;
}

/** Was this pair dismissed in /config/duplicates/dismissed? Keys may be a pairId or a groupId (pids joined "__"). */
export function isDismissed(node, a, b) {
  if (!node || typeof node !== "object") return false;
  if (node[pairId(a, b)]) return true;
  for (const [key, v] of Object.entries(node)) {
    if (!v) continue;
    const parts = key.split("__");
    if (parts.includes(a) && parts.includes(b)) return true;
  }
  return false;
}

/**
 * One candidate pair → { keep, drop, score, signals }. Names are never a signal.
 * recA/recB: products.json records. codesA/codesB: Sets. siblings: Set<pairId>.
 */
export function evaluatePair({ a, b, recA, recB, dino, colour, codesA, codesB, siblings }) {
  const id = pairId(a, b);
  if (siblings?.has(id)) return { keep: false, drop: "siblings" };
  if (!!recA.footwear !== !!recB.footwear) return { keep: false, drop: "crossFamily" };
  const bA = canonicalBrand(recA), bB = canonicalBrand(recB);
  if (bA && bB && bA !== bB && dino < BRAND_CONFLICT_KEEP) return { keep: false, drop: "brandConflict" };
  if (recA.categoryKey && recB.categoryKey && recA.categoryKey !== recB.categoryKey && dino < CATEGORY_CONFLICT_KEEP) return { keep: false, drop: "categoryKey" };
  const sameCode = [...codesA].some((c) => codesB.has(c));
  const sameBrand = !!(bA && bB && bA === bB);
  if (sameCode ? dino < SAME_CODE_LOOK_MIN : (dino < LOOK_MIN[recA.footwear ? "footwear" : "rest"] || colour < COLOUR_MIN)) return { keep: false, drop: "lookOrColour" };
  const score = 0.75 * dino + 0.25 * colour + (sameCode ? 0.1 : 0) + (sameBrand ? 0.02 : 0);
  return { keep: true, score, signals: { sameCode, sameBrand } };
}

/**
 * pairs: [a, b, dino, colour][] (a < b). → shortlist rows sorted footwear first, then score desc.
 * Drops pairs involving an ineligible pid, dismissed pairs, and anything below scoreMin.
 */
export function buildShortlist({ pairs, products, identity = {}, siblings = new Set(), dismissed = null, scoreMin = SCORE_MIN }) {
  const out = [];
  const drops = {};
  for (const [a, b, dino, colour] of pairs) {
    const recA = products[a], recB = products[b];
    if (!isEligible(recA) || !isEligible(recB)) { drops.ineligible = (drops.ineligible || 0) + 1; continue; }
    if (isDismissed(dismissed, a, b)) { drops.dismissed = (drops.dismissed || 0) + 1; continue; }
    const r = evaluatePair({ a, b, recA, recB, dino, colour, codesA: codesOf(recA, identity[a]), codesB: codesOf(recB, identity[b]), siblings });
    if (!r.keep) { drops[r.drop] = (drops[r.drop] || 0) + 1; continue; }
    if (r.score < scoreMin) { drops.belowScore = (drops.belowScore || 0) + 1; continue; }
    out.push({ pairId: pairId(a, b), a, b, score: round(r.score), dinoCos: round(dino), colourSim: round(colour), footwear: !!recA.footwear, signals: r.signals });
  }
  out.sort((x, y) => Number(y.footwear) - Number(x.footwear) || y.score - x.score || (x.pairId < y.pairId ? -1 : 1));
  return { shortlist: out, drops };
}
const round = (n) => Math.round(n * 1e4) / 1e4;

// ── Grouping + publish payload ──────────────────────────────────────────────
/** Union-find over pairs [{a,b}] → arrays of pids (each sorted), sorted by first pid. */
export function connectedComponents(pairs) {
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  for (const { a, b } of pairs) {
    if (!parent.has(a)) parent.set(a, a);
    if (!parent.has(b)) parent.set(b, b);
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const comps = new Map();
  for (const x of parent.keys()) { const r = find(x); (comps.get(r) || comps.set(r, []).get(r)).push(x); }
  return [...comps.values()].map((c) => c.sort()).sort((x, y) => (x[0] < y[0] ? -1 : 1));
}

export const groupIdOf = (pids) => { const s = [...pids].sort().join("__"); return pids.length > 2 ? sha1(s).slice(0, 16) : s; };

/**
 * Which judged pairs are confirmed right now. Pure.
 *  judged: {pairId: {verdict, confidence, reason, photoKeys:[ka,kb]}}; shortlistById: Map pairId → row;
 *  products: products.json; fresh: {pid: {mergedInto, deactivated}} (narrow live reads); dismissed: node.
 * photoKeys are in pairId order (sorted pids) — the same order the judge stored them.
 */
export function selectConfirmed({ judged, shortlistById = new Map(), products, fresh = {}, dismissed = null }) {
  const out = [];
  for (const [id, j] of Object.entries(judged || {})) {
    if (!j || j.verdict !== "same" || !(Number(j.confidence) >= MIN_CONFIDENCE)) continue;
    const row = shortlistById.get(id); // only for entries written before judged.json carried a/b/score
    const p1 = j.a ?? row?.a, p2 = j.b ?? row?.b; // never re-split the id
    const score = Number.isFinite(j.score) ? j.score : row?.score;
    if (!p1 || !p2 || !Number.isFinite(score)) continue;
    const r1 = products[p1], r2 = products[p2];
    if (!isEligible(r1) || !isEligible(r2)) continue;
    const f1 = fresh[p1], f2 = fresh[p2];
    if (!f1 || !f2 || f1.mergedInto || f1.deactivated || f1.deleted || f2.mergedInto || f2.deactivated || f2.deleted) continue;
    if (!Array.isArray(j.photoKeys) || j.photoKeys[0] !== r1.photoKey || j.photoKeys[1] !== r2.photoKey) continue;
    if (isDismissed(dismissed, p1, p2)) continue;
    out.push({ pairId: id, a: p1, b: p2, confidence: Number(j.confidence), reason: String(j.reason || ""), score, footwear: !!(j.footwear ?? row?.footwear ?? r1.footwear) });
  }
  return out;
}

/**
 * Every CURRENT verdict (photoKeys still match) as [{a, b, verdict}] — the evidence a group is checked against.
 * Entries carry a/b (judge.mjs stores them); older entries fall back to the shortlist row.
 */
export function currentVerdicts({ judged, shortlistById, products }) {
  const out = [];
  for (const [id, j] of Object.entries(judged || {})) {
    const a = j?.a ?? shortlistById.get(id)?.a, b = j?.b ?? shortlistById.get(id)?.b;
    if (!a || !b || !j.verdict) continue;
    if (!Array.isArray(j.photoKeys) || j.photoKeys[0] !== products[a]?.photoKey || j.photoKeys[1] !== products[b]?.photoKey) continue;
    out.push({ a, b, verdict: j.verdict });
  }
  return out;
}

const mkGroup = (pids, mine, products) => {
  const pairs = {};
  let strength = 0;
  for (const p of mine) {
    pairs[p.pairId] = { confidence: p.confidence, reason: p.reason };
    strength = Math.max(strength, p.confidence * p.score);
  }
  const prods = {};
  for (const pid of pids) {
    const r = products[pid] || {};
    prods[pid] = { name: r.name ?? null, brand: r.brand ?? null, code: r.styleCodeNormalised ?? r.styleCode ?? null, price: r.retailPrice ?? null, photo: r.photo ?? null, studio: !!r.studio };
  }
  return { groupId: groupIdOf(pids), pids, pairs, strength: Math.round(strength * 1e4) / 1e4, footwear: pids.some((p) => products[p]?.footwear), products: prods };
};

/**
 * Confirmed pairs → groups (array, strongest first, top `max`). A connected component is published whole ONLY
 * when every pair between its pids that has a verdict says "same". If any pair inside it was judged otherwise
 * (different / unsure) the component is split: each confirmed pair is published as its own 2-group. Pure.
 * verdicts: currentVerdicts(...) (optional; without it nothing can veto).
 */
export function buildGroups(confirmed, products, max = MAX_GROUPS, verdicts = []) {
  const groups = [];
  for (const pids of connectedComponents(confirmed)) {
    const set = new Set(pids);
    const mine = confirmed.filter((p) => set.has(p.a));
    const contested = verdicts.some((v) => v.verdict !== "same" && set.has(v.a) && set.has(v.b));
    if (!contested) { groups.push(mkGroup(pids, mine, products)); continue; }
    // contested: a NON-OVERLAPPING set of confirmed pairs, strongest (confidence × score) first — no pid in two groups
    const used = new Set();
    for (const p of [...mine].sort((x, y) => y.confidence * y.score - x.confidence * x.score || (x.pairId < y.pairId ? -1 : 1))) {
      if (used.has(p.a) || used.has(p.b)) continue;
      used.add(p.a); used.add(p.b);
      groups.push(mkGroup([p.a, p.b].sort(), [p], products));
    }
  }
  groups.sort((x, y) => y.strength - x.strength || (x.groupId < y.groupId ? -1 : 1));
  return groups.slice(0, max);
}

/** The /config/duplicates/ready `groups` value: a MAP keyed by groupId (RTDB-safe), insertion order = strength order. */
export const groupsMap = (groups) => Object.fromEntries(groups.map((g) => [g.groupId, g]));

/** Comparable form of a ready doc (no updatedAt) for the "changed?" check. */
export const readyFingerprint = (ready) => JSON.stringify({ v: ready.v, groups: ready.groups });

/** Concurrency-limited map. */
export async function pmap(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}
