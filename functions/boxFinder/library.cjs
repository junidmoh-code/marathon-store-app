// ─── BRAND BOX LIBRARY (S38-BOXFIX, Junid 6 Dec 2026) ──────────────────────────────────────────────────────────
// "Most brands use one standard box for most models … one good, clean box photo per brand, plus model-specific
// boxes where they differ. Store it in Storage, reuse it forever. A brand found once is never searched again."
//
// RTDB (functions and the Mac mini only — no client rule; every read is by EXACT KEY, never a whole node):
//   box_library/brands/{brandKey}            the brand's box
//   box_library/models/{brandKey}__{model}   a model with its own box (Nike Air Force 1, Jordan retro)
//   box_library/styles/{styleKey}            the box already used for this style code
//   box_library/products/{pid}               the box already used for (or uploaded to) this product
//   each: { brand, key, url, thumb, path, kind: "photo" | "upload" | "generated", sourceUrl?, pageUrl?, at, by? }
//   box_library/genQueue/{brandKey}          { brand, at, by, model? }  the Mac mini draws a box (the free generator)
// Storage: box_library/{brandKey}/{id}.jpg (+ {id}_t.jpg), with a download token.
//
// LOOKUP ORDER: (a) product, then style code; (b) the model's box, then the brand's box — a real photo or an
// upload before a generated one; (b2) a box Junid already picked with S31's Find box; (c) the web search on the
// Mac mini (S31's Firecrawl route), which saves its best into the library; (d) the free generator.
// A GENERATED box never replaces a real photo or an upload; a real photo found later replaces a generated one.
"use strict";

const brands = require("../lib/box-brands.cjs");

const LIB = "box_library";
const PID_RE = /^-?[A-Za-z0-9_-]{1,64}$/;
const KIND_RANK = { upload: 3, photo: 2, generated: 1 };

// Models whose box differs from the brand's standard box. [brandKey, modelKey, label, pattern on the name].
const MODELS = [
  ["nike", "air-force-1", "Air Force 1", /\b(air force ?1|af ?1|af-1)\b/],
  ["nike", "sb-dunk", "SB Dunk", /\bsb dunk\b|\bdunk sb\b/],
  ["jordan", "retro", "Jordan retro", /\bretro\b|\b(air )?jordan ?([1-9]|1[0-4])\b|\baj ?([1-9]|1[0-4])\b/],
  ["adidas", "yeezy", "Yeezy", /\byeezy\b/],
];

/** The model with its own box, from the name. → { model, label } | null. Pure. */
function modelOf(brandKey, name) {
  const n = String(name || "").toLowerCase();
  for (const [b, model, label, re] of MODELS) if (b === brandKey && re.test(n)) return { model, label };
  return null;
}

/** A style code as a key ("AJ1285-101" → "aj1285-101"), or "". Pure. */
function styleKey(code) {
  const k = String(code || "").toLowerCase().replace(/[^a-z0-9-]+/g, "").slice(0, 40);
  return k.length >= 4 ? k : "";
}

const modelPath = (key, model) => `${LIB}/models/${key}__${model}`;

/** Is this a usable library entry? Pure. */
const usable = (e) => !!(e && typeof e.url === "string" && /^https:\/\//.test(e.url));

/** Should `next` replace `cur` in a library slot? Never a generated box over a real one. Pure. */
function replaces(cur, next) {
  if (!usable(next)) return false;
  if (!usable(cur)) return true;
  return (KIND_RANK[next.kind] || 0) >= (KIND_RANK[cur.kind] || 0);
}

/** What the card shows for a box. Pure. */
function boxView(e, from) {
  return { url: e.url, thumb: e.thumb || e.url, kind: e.kind || "photo", from, ...(e.sourceUrl ? { sourceUrl: e.sourceUrl } : {}), ...(e.model ? { model: e.model } : {}) };
}

// The box kinds (S38-BOXFIX, Junid 7 Dec 2026): ONE helper, shared with the app (lib/box-kinds.mjs, ESM).
let kindsMod = null;
const boxKinds = () => (kindsMod || (kindsMod = import("../lib/box-kinds.mjs").catch((e) => { kindsMod = null; throw e; })));

/** A perfume's own box is its fragrance's ("Dior Sauvage EDP 100ml" → sauvage). → { model, label } | null. Pure. */
function fragranceOf(brandKey, name) {
  const aliases = brands._internals.ALIASES.filter(([, k]) => k === brandKey).map(([a]) => a);
  let n = ` ${brands._internals.norm(name)} `;
  // Whole words only ("Dior Diorissimo" keeps Diorissimo — CodeRabbit, PR #1137).
  for (const a of aliases) n = n.replace(new RegExp(`(^|[^a-z0-9])${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^a-z0-9])`, "g"), "$1 ");
  const words = n.replace(/\b(eau de (parfum|toilette|cologne)|edp|edt|parfum|perfume|cologne|fragrance|for (men|women|him|her)|men|women|unisex|intense|spray|tester|\d+ ?ml|ml|\d+ ?oz|oz)\b/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 1 || /^\d$/.test(w)).slice(0, 3); // "Chanel No 5" keeps the 5
  const model = brands.slug(words.join(" ")).slice(0, 30);
  if (!model) return null;
  return { model, label: words.map((w) => w[0].toUpperCase() + w.slice(1)).join(" ") };
}

/**
 * The product: name, brand, style code — and THE BOX KIND (shoe, watch, glasses, perfume, …; null for clothing).
 * key is the BOX key: the brand key for a shoe (exactly as before), "{brand}--{kind}" otherwise; brandKey the brand's.
 */
async function productOf(db, pid) {
  // styleCodeNormalised (the app's canonical form) first, so "CT8527-016" and "CT8527016" share one slot.
  const fields = ["name", "brand", "styleCode", "styleCodeNormalised", "categoryKey", "category", "subcategory"];
  const [name, field, code, norm, categoryKey, category, subcategory] = await Promise.all(fields.map((f) => db.ref(`products/${pid}/${f}`).once("value").then((s) => s.val())));
  const b = brands.brandOf(name, field);
  if (!b) return null;
  const kinds = await boxKinds();
  // (A product with no category at all is a shoe unless its name says otherwise — the same rule as the cards.)
  const boxKind = kinds.boxKindOf({ categoryKey, category, subcategory, name });
  const kind = boxKind || "shoe"; // clothing: the card shows no buttons; a direct call still answers as before
  const model = kind === "shoe" ? modelOf(b.key, name) : kind === "perfume" ? fragranceOf(b.key, name) : null;
  return { ...b, brandKey: b.key, key: kinds.boxKeyOf(b.key, kind), boxKind: kind, boxLabel: kinds.boxLabel(kind), name: name || "", styleCode: norm || code || null, model };
}

/**
 * The box for this product, by the lookup order — exact-key reads only. → { box, entry, product } (box null when
 * nothing is in the library yet; then the caller asks the Mac mini).
 */
async function resolve(db, pid, product = null) {
  const p = product || await productOf(db, pid);
  if (!p) return { box: null, entry: null, product: null };
  const sk = styleKey(p.styleCode);
  // A failed read fails the lookup (never a lower-priority box in its place — CodeRabbit, PR #1131).
  const read = (path) => db.ref(path).once("value").then((s) => s.val());
  const [own, style, model, brand, picked] = await Promise.all([
    read(`${LIB}/products/${pid}`),
    sk ? read(`${LIB}/styles/${sk}`) : null,
    p.model ? read(modelPath(p.key, p.model.model)) : null,
    read(`${LIB}/brands/${p.key}`),
    read(`box_finder/brands/${p.key}/chosen`),
  ]);
  // Real boxes (a photo or an upload) first, in order; a drawn box only when there is no real one anywhere — so a
  // real photo found later always wins (architect review, PR #1131).
  const real = (e) => usable(e) && e.kind !== "generated";
  // A style code's box is that brand's only (two brands can carry the same code).
  const styleOk = style && (!style.key || style.key === p.key) ? style : null;
  const order = [
    [real(own) ? own : null, "product"], [real(styleOk) ? styleOk : null, "style"],
    [real(model) ? model : null, "model"], [real(brand) ? brand : null, "brand"],
    [usable(picked) ? { ...picked, kind: "photo" } : null, "picked"],
    [own, "product"], [styleOk, "style"], [model, "model"], [brand, "brand"],
  ];
  for (const [e, from] of order) if (usable(e)) return { box: boxView(e, from), entry: e, product: p };
  return { box: null, entry: null, product: p };
}

/** Put a box into a library slot, unless a better one is there already (a transaction). → true when written. */
async function put(db, path, entry) {
  let wrote = false;
  await db.ref(path).transaction((cur) => { if (!replaces(cur, entry)) { wrote = false; return undefined; } wrote = true; return entry; });
  return wrote;
}

/** Remember the box a product used (and its style code), so the next photo of it or its style is instant. */
async function rememberFor(db, pid, product, entry) {
  // A drawn box is never pinned to a product or style code (a real photo found later must reach it).
  if (!usable(entry) || !product || entry.kind === "generated") return;
  const e = { ...entry, key: product.key };
  await put(db, `${LIB}/products/${pid}`, e);
  const sk = styleKey(product.styleCode);
  if (sk) await put(db, `${LIB}/styles/${sk}`, e);
}

/** Ask the Mac mini to draw this brand's box (the free generator). Once per brand while one is waiting. */
async function queueGenerate(db, p, uid, nowMs) {
  // The box kind goes with it (a watch box is drawn, not a shoebox); a shoe's entry is exactly as before.
  const kindPart = p.boxKind && p.boxKind !== "shoe" ? { boxKind: p.boxKind, known: p.known !== false, ...(p.model ? { modelLabel: p.model.label } : {}) } : {};
  await db.ref(`${LIB}/genQueue/${p.key}`).transaction((cur) => (cur && nowMs - (Number(cur.at) || 0) < 120_000 ? undefined : { brand: p.brand, at: nowMs, by: uid || null, ...kindPart }));
}

module.exports = { LIB, MODELS, PID_RE, modelOf, fragranceOf, boxKinds, styleKey, modelPath, usable, replaces, boxView, productOf, resolve, put, rememberFor, queueGenerate };
