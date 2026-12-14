"use strict";
// ─── JAMIE STOCK-IN — new stock from Junid's own WhatsApp line ───────────────
//
// Junid, 6 Dec 2026: "From now on Junid sends Jamie product photos plus
// quantity, size breakdown and location, and they go into the system straight
// away … Give Jamie direct, scoped access to create/add stock in the store app
// (new product, or add quantity to an existing one) … Same rules as normal
// product add: the standard category, barcode, stock price and in-store price
// fields; styleCodeNormalised additive only; stock arrives through a proper
// stock-in record, not by editing counts. Every add is logged, so it can be
// undone."
//
// This module is the WHOLE of that access. It can do exactly four things:
//
//   stockIn          a NEW product, made by the Add Product save itself
//                    (createProduct's createProductAs: same SKU/barcode
//                    reservation, same record builder, same opening-stock
//                    `received` ledger rows, same style-code claim), with
//                    Junid's photo; OR stock added to an EXISTING product as
//                    `received` movements through applyMovementAdmin. A code
//                    already claimed by a product turns a create into an add.
//   fillMissingPrice a stock price / in-store price put on a product that has
//                    NONE. A price already there is never changed (changing
//                    an in-store price is Junid's decision alone).
//   undoStockIn      the stock a logged stock-in added is taken back off by an
//                    `adjustment` that names it. Nothing is deleted: a product
//                    this made stays, at 0 (deleting it is Junid's to decide).
//   findByStyleCode  who holds a code (one get on style_code_index/<code>).
//
// It never deletes, never edits a count directly, never changes a price that
// exists, never re-keys styleCodeNormalised, and touches no policy, target,
// refill or request node. Every call writes jamie_stockin_log/<ref>.
//
// Who may call it is decided by the CALLER (marathon-dm-agent checks the
// WhatsApp sender is Junid's own number in code before it runs
// scripts/jamie/stock-in.mjs). `db` / `bucket` are injected.

const crypto = require("node:crypto");
const { applyMovementAdmin } = require("./admin-movement.cjs");
const core = require("../createProduct/shared.generated.cjs");

const ACTOR = "system:jamie-stockin";
const LOG_ROOT = "jamie_stockin_log";
const STYLE_CODE_INDEX = "style_code_index";
const BUCKET_NAME = "marathon-club.firebasestorage.app";
const REF_RE = /^[A-Za-z0-9_-]{16,64}$/;

const val = (snap) => snap.val();
const read = async (db, path) => val(await db.ref(path).once("value"));
const normaliseStyleCode = (raw) => (typeof raw === "string" ? raw.toUpperCase().replace(/[^A-Z0-9]/g, "") : "");
const sizeKey = (size) => {
  const s = size == null ? "" : String(size).trim();
  if (!s || s === "Free Size") return "_";
  return s.replace(/[.#$/[\]\s]/g, "_");
};

/** A stable, database-safe ref from anything (a WhatsApp message id + line number, say). */
function refFor(...parts) {
  return "jsi" + crypto.createHash("sha256").update(parts.map(String).join("|")).digest("hex").slice(0, 29);
}

function cleanQtys(qtys) {
  const out = {};
  if (!qtys || typeof qtys !== "object") return null;
  for (const [k, v] of Object.entries(qtys)) {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 9999) return null;
    if (n > 0) out[String(k)] = n;
  }
  return Object.keys(out).length ? out : null;
}

function cleanPrice(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 1e6 ? Math.round(n * 100) / 100 : NaN;
}

const STOP = new Set(["the", "and", "with", "for", "men", "mens", "women", "womens", "ladies", "black", "white", "gold", "silver", "blue", "red", "green", "brown", "grey", "gray", "pink", "watch", "watches", "new"]);
const words = (t) => String(t || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));
/** Is the product holding a code plausibly the thing being loaded? A shared brand/model word. Pure. */
function plausiblySame(holderName, newName) {
  const a = new Set(words(holderName));
  return words(newName).some((w) => a.has(w));
}

// Junid, 14 Dec 2026: every branded product name starts with the brand (staff search the till by brand).
/** `name` with `brand` put first, unless it already starts with it. No brand: the name as given. Pure. */
function brandFirst(name, brand) {
  const n = String(name || "").trim().replace(/\s+/g, " ");
  const b = String(brand || "").trim().replace(/\s+/g, " ");
  if (!n || !b) return n;
  const lower = n.toLowerCase(), lead = b.toLowerCase();
  if (lower === lead || (lower.startsWith(lead) && !/[\p{L}\p{N}]/u.test(lower[lead.length]))) return n;
  return `${b} ${n}`;
}

async function findByStyleCode(db, code) {
  const norm = normaliseStyleCode(code);
  if (!norm) return null;
  const claim = await read(db, `${STYLE_CODE_INDEX}/${norm}`);
  return claim && typeof claim.productId === "string" ? { productId: claim.productId, styleCodeNormalised: norm } : null;
}

// Junid's photo onto a product that has none: the same object path, cache
// header and fields the Add Product follow-up writes (followUps.js), plus the
// till's 300px thumbnail when sharp is available. Best-effort for the thumb.
async function placePhoto({ db, bucket, sharp, now }, productId, photoPath) {
  const fs = require("node:fs");
  if (!bucket || !photoPath || !fs.existsSync(photoPath)) return { placed: false, why: !photoPath ? "no_photo" : !bucket ? "no_bucket" : "photo_missing" };
  const existing = await read(db, `products/${productId}/photoUrl`);
  if (existing) return { placed: false, why: "already_has_photo" };
  const objectPath = `products/${productId}/photo.jpg`;
  const token = crypto.randomUUID();
  let buf = fs.readFileSync(photoPath);
  if (sharp) { try { buf = await sharp(buf).rotate().resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer(); } catch { /* keep the original */ } }
  await bucket.file(objectPath).save(buf, { resumable: false, metadata: { contentType: "image/jpeg", cacheControl: "public, max-age=604800", metadata: { firebaseStorageDownloadTokens: token } } });
  const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(objectPath)}?alt=media&token=${token}`;
  const objects = [objectPath];
  if (sharp) {
    try {
      const thumb = await sharp(buf).resize({ width: 300, height: 300, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
      const thumbPath = `products/${productId}/thumb_300.webp`;
      await bucket.file(thumbPath).save(thumb, { resumable: false, metadata: { contentType: "image/webp", cacheControl: "public, max-age=604800" } });
      objects.push(thumbPath);
    } catch { /* the till falls back to the photo */ }
  }
  // Only if it still has none (someone may have added one meanwhile).
  const txn = await db.ref(`products/${productId}/photoUrl`).transaction((cur) => (cur ? undefined : url));
  if (!txn.committed) return { placed: false, why: "already_has_photo", objects };
  await db.ref(`products/${productId}/photoUpdatedAt`).set(now());
  return { placed: true, url, objects };
}

/**
 * spec = {
 *   ref,                       16-64 [A-Za-z0-9_-], the idempotency key (refFor(mid, n))
 *   location,                  a /locations id, e.g. "trophy"
 *   qtys,                      { size: n } — { "_": n } for one size
 *   productId?,                add to this existing product, OR
 *   create?: { name, brand? (put first in the name), categoryKey, sizeRun?, styleCode?, codeSource?: "internet"|"made_up", codeUrl?,
 *              stockPrice?, retailPrice? },
 *   photoPath?,                Junid's photo (create only)
 *   by,                        "jamie" | a worker tag
 *   source?: { channel, from, mid, at, text }
 * }
 * deps = { db, bucket?, sharp?, now, createProductAs }
 * → { ok:true, action:"created"|"added", productId, name, received:[{size,qty,movementId}], … } | { ok:false, reason }
 */
async function stockIn(spec, deps) {
  const { db, now } = deps;
  const s = spec || {};
  if (typeof s.ref !== "string" || !REF_RE.test(s.ref)) return { ok: false, reason: "bad_ref" };
  const prior = await read(db, `${LOG_ROOT}/${s.ref}`);
  if (prior && prior.status === "done") return { ...prior.result, repeated: true };
  if (typeof s.location !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(s.location)) return { ok: false, reason: "bad_location" };
  if (!(await read(db, `locations/${s.location}/id`)) && !(await read(db, `locations/${s.location}/label`))) return { ok: false, reason: "unknown_location" };
  const qtys = cleanQtys(s.qtys);
  if (!qtys) return { ok: false, reason: "bad_quantities" };
  const by = typeof s.by === "string" && s.by ? s.by.slice(0, 40) : "jamie";
  const source = s.source && typeof s.source === "object" ? {
    channel: String(s.source.channel || "whatsapp").slice(0, 20), from: String(s.source.from || "").slice(0, 20),
    mid: String(s.source.mid || "").slice(0, 120), at: Number(s.source.at) || null, text: String(s.source.text || "").slice(0, 500),
  } : null;
  const nowMs = now();
  const logBase = { at: nowMs, by, actor: ACTOR, location: s.location, source };
  await db.ref(`${LOG_ROOT}/${s.ref}`).update({ status: "pending", ...logBase });

  let productId = typeof s.productId === "string" && /^p[0-9]{10,16}$/.test(s.productId) ? s.productId : null;
  let existingBy = productId ? "named" : null;
  const c = s.create && typeof s.create === "object" ? s.create : null;
  if (!productId && !c) return fail(db, s.ref, "no_product_or_create");
  // A create already started for THIS ref (a retry after a crash between the product write and the log): it is
  // finished by createProductAs, which answers "repeated" from its key record. Never an add: the product that
  // create made would hold the style code by now, and an add would count its opening stock twice (Sonnet review).
  const startedCreate = !productId && c ? await read(db, `${core.CREATE_KEYS_ROOT}/${s.ref}`) : null;
  if (!productId && c && c.styleCode && !startedCreate) {
    const held = await findByStyleCode(db, c.styleCode);
    if (held) {
      // A code that is another product's: only when that product is plausibly the same thing (a word of its name
      // in the new name: brand or model). Otherwise nothing is merged; the owner is asked (Sonnet review).
      const holder = await read(db, `products/${held.productId}/name`);
      if (!plausiblySame(holder, brandFirst(c.name, c.brand))) return fail(db, s.ref, "style_code_held_by_other_product", { holder: { productId: held.productId, name: holder || null } });
      productId = held.productId; existingBy = "style_code";
    }
  }

  let result;
  if (productId) {
    // ── ADD TO AN EXISTING PRODUCT: one `received` movement per size ──────
    const product = await read(db, `products/${productId}`);
    if (!product || !product.id) return fail(db, s.ref, "product_not_found");
    const sizes = Array.isArray(product.sizes) && product.sizes.length ? product.sizes.map(String) : ["_"];
    const keyed = new Map(sizes.map((z) => [sizeKey(z), z]));
    const lines = [];
    for (const [z, n] of Object.entries(qtys)) {
      const real = keyed.get(sizeKey(z));
      if (real == null) return fail(db, s.ref, "size_not_on_product", { size: z, sizes });
      lines.push([real, n]);
    }
    const nowIso = new Date(nowMs).toISOString();
    const received = [];
    for (const [size, n] of lines) {
      const movementId = `${s.ref}_${sizeKey(size)}`;
      const r = await applyMovementAdmin(db, {
        type: "received", productId, size, qty: n, to: s.location, from: null,
        reason: `stock-in from Junid's WhatsApp (${by})`, movementId, actor: ACTOR, actorRole: "admin",
        link: { deviceId: "jamie-stockin", ref: s.ref },
      }, { nowIso });
      if (!r.ok) return fail(db, s.ref, `movement_${r.reason}`, { received, partial: received.length > 0, productId });
      received.push({ size, qty: n, movementId });
    }
    result = { ok: true, action: "added", existingBy, productId, name: product.name || "", sku: product.sku || null, barcode: product.barcode || null,
      styleCode: product.styleCode || null, location: s.location, received,
      stockPrice: product.stockPrice ?? null, retailPrice: product.retailPrice ?? null, photo: { placed: false, why: "existing_product" } };
  } else {
    // ── A NEW PRODUCT, THROUGH THE ADD PRODUCT SAVE ITSELF ────────────────
    const name = String(c.name || "").trim() ? brandFirst(c.name, c.brand) : "";
    if (!name) return fail(db, s.ref, "no_name");
    const stockPrice = cleanPrice(c.stockPrice), retailPrice = cleanPrice(c.retailPrice);
    if (Number.isNaN(stockPrice) || Number.isNaN(retailPrice)) return fail(db, s.ref, "bad_price");
    const codeSource = c.styleCode ? (c.codeSource === "internet" ? "internet" : "made_up") : null;
    const payload = {
      key: s.ref,
      productId: `p${nowMs}`,
      form: {
        name, categoryKey: String(c.categoryKey || ""), sizeRun: Array.isArray(c.sizeRun) ? c.sizeRun : [],
        photo: "", hubs: [], stockPrice: stockPrice ?? "", retailPrice: retailPrice ?? "", hasShoeBoxOption: false, printedBarcode: null,
      },
      intake: c.styleCode ? { styleCode: String(c.styleCode), styleCodeSource: codeSource === "internet" ? "jamie_web_lookup" : "jamie_made_up" } : null,
      recvLoc: s.location,
      recvQtys: Object.fromEntries(Object.entries(qtys).map(([k, v]) => [k, String(v)])),
      by: { deviceId: "jamie-stockin", personName: `Jamie stock-in (${by})` },
    };
    let made;
    try {
      made = await deps.createProductAs({ uid: ACTOR, canStock: true }, payload, { db, now, newId: () => crypto.randomUUID() });
    } catch (e) {
      return fail(db, s.ref, `create_failed: ${String((e && e.message) || e).slice(0, 200)}`);
    }
    productId = made.productId;
    const photo = await placePhoto(deps, productId, s.photoPath).catch((e) => ({ placed: false, why: `upload_failed: ${String(e && e.message).slice(0, 120)}` }));
    const received = (made.received || []).map(({ size, added }) => ({ size, qty: added, movementId: core.openingMovementId(productId, size) }));
    result = { ok: true, action: "created", productId, name: made.name, sku: made.sku, barcode: made.barcode, barcodes: made.barcodes || null,
      styleCode: made.styleCode || null, styleCodeNormalised: made.styleCodeNormalised || null, codeSource, codeUrl: c.codeUrl ? String(c.codeUrl).slice(0, 300) : null,
      location: s.location, received, stockPrice: stockPrice ?? null, retailPrice: retailPrice ?? null, photo, warnings: made.warnings || [] };
  }

  await db.ref(`${LOG_ROOT}/${s.ref}`).update({
    status: "done", ...logBase, action: result.action, productId: result.productId, name: result.name,
    received: result.received, result,
    undo: { movements: result.received.map((r) => ({ movementId: r.movementId, size: r.size, qty: r.qty })), createdProduct: result.action === "created", photoObjects: (result.photo && result.photo.objects) || [] },
  });
  return result;
}

async function fail(db, ref, reason, extra = {}) {
  await db.ref(`${LOG_ROOT}/${ref}`).update({
    status: extra.partial ? "partial" : "failed", reason, failedAt: Date.now(),
    ...(extra.partial ? { productId: extra.productId, received: extra.received, undo: { movements: extra.received.map((r) => ({ movementId: r.movementId, size: r.size, qty: r.qty })), createdProduct: false, photoObjects: [] } } : {}),
  }).catch(() => {});
  return { ok: false, reason, ...extra };
}

/**
 * Put a price on a product that has none. A price that is already there is
 * NEVER changed (Junid decides in-store prices): it is reported, not written.
 * → { ok, set: { stockPrice?, retailPrice? }, kept: { … } }
 */
async function fillMissingPrice({ db, now }, { productId, stockPrice, retailPrice, ref = null, by = "jamie" }) {
  if (typeof productId !== "string" || !/^p[0-9]{10,16}$/.test(productId)) return { ok: false, reason: "bad_product" };
  const sp = cleanPrice(stockPrice), rp = cleanPrice(retailPrice);
  if (Number.isNaN(sp) || Number.isNaN(rp) || (sp == null && rp == null)) return { ok: false, reason: "bad_price" };
  if (!(await read(db, `products/${productId}/id`))) return { ok: false, reason: "product_not_found" };
  const set = {}, kept = {};
  for (const [field, v] of [["stockPrice", sp], ["retailPrice", rp]]) {
    if (v == null) continue;
    const txn = await db.ref(`products/${productId}/${field}`).transaction((cur) => (cur == null || cur === "" || cur === 0 ? v : undefined));
    if (txn.committed) set[field] = v; else kept[field] = txn.snapshot.val();
  }
  if (ref && REF_RE.test(ref)) await db.ref(`${LOG_ROOT}/${ref}/prices`).push({ at: now(), by, set, kept });
  return { ok: true, productId, set, kept };
}

/**
 * Take back the stock a logged stock-in added: one `adjustment` per movement,
 * naming it. Never deletes anything. Refuses if units already sold (the
 * adjustment would overdraw) — those are reported for a person.
 */
async function undoStockIn({ db, now }, ref, { by = "jamie" } = {}) {
  if (typeof ref !== "string" || !REF_RE.test(ref)) return { ok: false, reason: "bad_ref" };
  const log = await read(db, `${LOG_ROOT}/${ref}`);
  if (!log || (log.status !== "done" && log.status !== "partial")) return { ok: false, reason: "nothing_to_undo" };
  if (log.undone) return { ok: true, already: true, undone: log.undone };
  const nowIso = new Date(now()).toISOString();
  const reversed = [], refused = [];
  for (const m of (log.undo && log.undo.movements) || []) {
    const r = await applyMovementAdmin(db, {
      type: "adjustment", productId: log.productId, size: m.size, qty: m.qty, from: log.location, to: null,
      reason: `undo Jamie stock-in ${ref}`, movementId: `${ref}_undo_${sizeKey(m.size)}`, actor: ACTOR, actorRole: "admin",
      link: { deviceId: "jamie-stockin", ref },
    }, { nowIso });
    (r.ok ? reversed : refused).push({ ...m, ...(r.ok ? { undoMovementId: r.movementId } : { reason: r.reason, available: r.available }) });
  }
  const undone = { at: now(), by, reversed, refused,
    productLeft: log.undo && log.undo.createdProduct ? `product ${log.productId} stays (0 stock); deleting it is Junid's decision` : null };
  if (!refused.length) await db.ref(`${LOG_ROOT}/${ref}/undone`).set(undone);
  return { ok: !refused.length, undone };
}

module.exports = { stockIn, fillMissingPrice, undoStockIn, findByStyleCode, brandFirst, refFor, normaliseStyleCode, plausiblySame, ACTOR, LOG_ROOT, BUCKET_NAME };
