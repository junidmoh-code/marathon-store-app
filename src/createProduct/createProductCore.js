// ─── CREATE A PRODUCT — everything the Add Product save WRITES, as one plan ──
//
// Junid, 1 Dec 2026: "when I save a new product, the app accepts me
// immediately and the work finishes elsewhere." The work now finishes in the
// `createProduct` Cloud Function. This module is the work itself, with no
// firebase in it, so that:
//
//   • the FUNCTION runs it (functions/createProduct/shared.generated.cjs is
//     this file bundled — scripts/build-create-product-shared.mjs — and a test
//     fails if the committed bundle is not byte-for-byte what this source
//     builds to, so there is no second copy to drift);
//   • the PHONE runs the same validation before it accepts a draft;
//   • the TESTS run it against the client's own writers: the opening-stock
//     writes are compared, path for path and value for value, with what
//     src/components/stock/applyMovement.js and setCellState write.
//
// It derives nothing new. The record is utils/newProductRecord.js
// (buildNewProduct — category, subcategory and productType from the ONE
// category key, productType left out for Perfume, exactly as PR #280 built
// it); the opening-stock entries are components/admin/receiveEntries.js; the
// barcode records are components/stock/barcode.js; the printed-barcode verdict
// is utils/eanBarcode.js; the search identity is utils/searchIdentity.js; the
// style-code claim is utils/styleCodeClaimCore.js.
//
// NO CLOCK IS READ HERE. `nowMs` / `nowIso` are handed in by the caller (the
// function's own server clock), which also keeps every test deterministic.

import { buildNewProduct, stampStyleCodeProvenance, isSetSafe } from "../utils/newProductRecord.js";
import { brandInfo } from "../utils/productCategory.js";
import { buildRecordIdentity, SEARCH_IDENTITY_PATH } from "../utils/searchIdentity.js";
import { stockCellPath } from "../utils/sizeKey.js";
import { receiveEntries, zeroEntries } from "../components/admin/receiveEntries.js";
import { barcodeSizeKey, barcodeIndexRecord, formatBarcode, BARCODE_MAX } from "../components/stock/barcode.js";
import {
  normalisePrintedBarcode, indexCodesFor, printedBarcodeOutcome, PRINTED_FREE, PRINTED_CONFLICT,
} from "../utils/eanBarcode.js";
import { STYLE_CODE_INDEX_PATH, buildClaim } from "../utils/styleCodeClaimCore.js";
import { TAXONOMY_SEED } from "../utils/productTaxonomy.js";

export const TAXONOMY_PATH = "settings/productTaxonomy";
// The registry the form itself would use (components/admin/useTaxonomy.js):
// the live one when it is usable, the seed when it is not.
export function resolveTaxonomy(v) {
  const usable = !!(v && typeof v === "object" && v.cats && typeof v.cats === "object" && Object.keys(v.cats).length > 0);
  return usable ? v : TAXONOMY_SEED;
}

export const CREATE_KEYS_ROOT = "product_create_keys";
export const SKU_MAX = 9999;                       // 4-digit zero-padded ceiling (App.jsx reserveNextSkuAndBarcode)
export { BARCODE_MAX, STYLE_CODE_INDEX_PATH };

const KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
const PID_RE = /^p[0-9]{10,16}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : null);
const finiteOrNull = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** A rejection the person must fix: never retried, shown with the draft intact. */
export function reject(code, message) {
  return { ok: false, code, message };
}

// ── THE PAYLOAD ────────────────────────────────────────────────────────────
// One small object, the same on the phone and the server. Everything is
// whitelisted and re-typed here; nothing else the client sends is looked at.
// (uid, timestamps, sku, barcode and the derived category fields are never
// taken from the payload — the server makes them.)
export function cleanCreatePayload(raw) {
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
      // A whole number keeps its VALUE however it was typed ("000000005" is
      // 5); anything else is left for receiveEntries to refuse.
      const sv = String(v).trim();
      if (/^\d+$/.test(sv)) {
        const digits = sv.replace(/^0+(?=\d)/, "");
        // Never a different number from the one typed: too big is refused.
        if (digits.length > 8) return reject("invalid-argument", "That quantity is too large. Check the numbers and save again.");
        recvQtys[k] = digits;
      } else recvQtys[k] = sv.slice(0, 8);
    }
  }
  const i = p.intake && typeof p.intake === "object" ? p.intake : null;
  const exempt = i && i.exempt && typeof i.exempt === "object" && typeof i.exempt.reason === "string" && i.exempt.reason
    ? { reason: i.exempt.reason.slice(0, 80) } : null;   // its time is the server's, never the payload's
  const by = p.by && typeof p.by === "object" ? p.by : {};
  const stamp = {
    deviceId: str(by.deviceId, 64),
    personName: str(by.personName, 80),
    ...(typeof by.store === "string" ? { store: by.store.slice(0, 40) } : {}),
    ...(typeof by.homeStore === "string" ? { homeStore: by.homeStore.slice(0, 40) } : {}),
    ...(by.away === true ? { away: true } : {}),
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
        printedBarcode: typeof f.printedBarcode === "string" ? f.printedBarcode.slice(0, 20) : null,
      },
      intake: i ? {
        styleCode: str(i.styleCode, 64),
        labelColorway: str(i.labelColorway, 64),
        labelUpc: str(i.labelUpc, 16),
        labelModelName: str(i.labelModelName, 64),
        styleCodeSource: str(i.styleCodeSource, 40),
        styleCodeFetchedAt: finiteOrNull(i.styleCodeFetchedAt),
        exempt,
      } : null,
      recvLoc,
      recvQtys,
      by: stamp,
    },
  };
}

// ── THE COUNTERS ───────────────────────────────────────────────────────────
// reserveNextSkuAndBarcode's arithmetic (one SKU, one product barcode) plus
// the per-size barcodes ensureBarcodes would have reserved one transaction at
// a time — all in the ONE /products_meta transaction the function runs. Pure:
// the function calls this inside the transaction callback, so it can re-run.
//
//   → { meta, sku, barcode, sizeCodes: [code × n] }  or  { error }
export function reserveCounters(current, sizeCodeCount) {
  const lastSku = (current && typeof current.lastSku === "number") ? current.lastSku : 0;
  const lastBarcode = (current && typeof current.lastBarcode === "number") ? current.lastBarcode : 0;
  const n = Math.max(0, Number(sizeCodeCount) || 0);
  const nextSku = lastSku + 1;
  const lastUsed = lastBarcode + 1 + n;
  if (nextSku > SKU_MAX) return { error: "SKU counter exhausted (max 9999). Contact admin to expand width." };
  if (lastUsed > BARCODE_MAX) return { error: "Barcode counter exhausted (max 99999999). Contact admin to expand width." };
  const sizeCodes = [];
  for (let k = 0; k < n; k += 1) sizeCodes.push(formatBarcode(lastBarcode + 2 + k));
  return {
    meta: { ...(current || {}), lastSku: nextSku, lastBarcode: lastUsed },
    sku: String(nextSku).padStart(4, "0"),
    barcode: formatBarcode(lastBarcode + 1),
    sizeCodes,
  };
}

// ── THE RECORD ─────────────────────────────────────────────────────────────
// What addProductOnce built before `set(products/{id})`, in the same order,
// minus the photo (attached by the phone when its upload lands). Returns null
// when the category no longer resolves — the caller refuses the save.
export function buildProductRecord({ taxonomy, payload, uid, nowMs }) {
  const { form, intake } = payload;
  const b = brandInfo(form.name);
  const product = buildNewProduct(taxonomy, form, {
    id: payload.productId,
    photoUrl: null,
    brand: b.brand, brandFlag: b.flag, brandSource: b.source,
    styleCode: intake ? intake.styleCode : null,
    labelColorway: intake ? intake.labelColorway : null,
    labelUpc: intake ? intake.labelUpc : null,
    labelModelName: intake ? intake.labelModelName : null,
    printedBarcode: form.printedBarcode || null,
    dominantColours: null,
    // The exemption is stamped with the CALLER's uid, never one from the payload.
    exempt: intake && intake.exempt ? { reason: intake.exempt.reason, by: uid, at: nowMs } : null,
    photoUploaded: false,
    photoUpdatedAt: null,
  });
  if (!product) return null;
  const printedCode = product.printedBarcode || null;
  delete product.printedBarcode;                    // only ever written with its index entry
  product.createdBy = { uid, deviceId: payload.by.deviceId ?? null, at: nowMs };
  product.newArrivalAt = nowMs;
  stampStyleCodeProvenance(product, intake, uid);
  // When the label was read is the phone's to say, but never later than now.
  if (typeof product.styleCodeFetchedAt === "number" && product.styleCodeFetchedAt > nowMs) product.styleCodeFetchedAt = nowMs;
  return { product, printedCode };
}

/** How many per-size shop barcodes this product needs minted (0 for a printed code). */
export function sizeCodeCountFor(product, printedCode) {
  if (printedCode) return 0;
  return (product.sizes && product.sizes.length ? product.sizes : [null]).length;
}

// ── OPENING STOCK — EXACTLY WHAT applyMovement AND setCellState WRITE ───────
//
// For a product that did not exist a moment ago, every cell is absent, so the
// client writers' read-then-write collapses to constants: a received lands on
// before 0 → after qty at v 0; a counted zero seeds { qty 0, v 0, mv "seed" }.
// The keys and values below are the client's, in the client's shape — one flat
// multi-path object, the ledger row whole and the cell field by field — and
// createProductOpeningStock.twin.test.js runs the REAL applyMovement and
// setCellState beside this and compares the two objects whole.
//
//   by        the phone's device stamp (deviceStamp(): who, on which device)
//   movementId(size)  the ledger id — deterministic per product+size, so a
//                     repeated save can never apply a size twice
export function openingStockUpdates({ productId, loc, sizes, recvQtys, uid, nowIso, by, movementIdFor }) {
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
      by,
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

/** The ledger id of one size's opening stock: fixed by the product and the size. */
export function openingMovementId(productId, size) {
  return `np_${productId}_${barcodeSizeKey(size)}`.replace(/[.#$/[\]\s]/g, "_");
}

// ── THE PLAN ───────────────────────────────────────────────────────────────
// One flat multi-path object: the product, its search identity, its barcodes,
// its opening stock and ledger rows, and the idempotency record — written by
// the function in ONE atomic update, so a product can never exist half-made.
//
//   canStock        the caller holds a stockRole (the /stock and /barcodes
//                   rules' own gate). Without it the product is still made,
//                   exactly as the form made it, and the result says which
//                   parts were left out so the phone can say so loudly.
//   printedOwners   who owns each index form of a captured printed code, read
//                   by the function just before (null = none captured)
//   reserved        reserveCounters' result
export function buildCreatePlan({ taxonomy, payload, uid, nowMs, nowIso, reserved, canStock, printedOwners = null, locationExists = true }) {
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

  // Barcodes. A captured printed code that is free is THE barcode; otherwise
  // every size gets a shop code (the form's own fallback when a printed code
  // turns out to be someone else's).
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
        kind: "printed_barcode_not_attached", code: printedCode,
        reason: verdict.kind === PRINTED_CONFLICT ? "conflict" : verdict.kind,
        otherProductId: verdict.otherProductId || null,
      });
    }
  }
  let mintedCodes = null;
  if (mintCodes) {
    if (!canStock) {
      warnings.push({ kind: "barcodes_not_minted", reason: "no_stock_role" });
    } else if (reserved.sizeCodes.length < sizeList.length) {
      // Reserved for a printed code that then could not be used: the caller
      // re-reserves and plans again. Never a silent short mint.
      return { ok: false, code: "needs-size-codes", needed: sizeList.length };
    } else {
      // A LIST, not a map keyed by size: "5.5" is not a legal database key,
      // and this result is stored (the idempotency record).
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

  // Opening stock.
  let received = []; let seeded = [];
  const wantsStock = zeroEntries(sizes, payload.recvQtys).length + receiveEntries(sizes, payload.recvQtys).length > 0;
  if (wantsStock && !canStock) {
    warnings.push({ kind: "stock_not_received", reason: "no_stock_role", sizes: receiveEntries(sizes, payload.recvQtys).map(([s, n]) => `${s}×${n}`), zeros: zeroEntries(sizes, payload.recvQtys) });
  } else if (wantsStock && !locationExists) {
    warnings.push({ kind: "stock_not_received", reason: "unknown_location", sizes: receiveEntries(sizes, payload.recvQtys).map(([s, n]) => `${s}×${n}`), zeros: zeroEntries(sizes, payload.recvQtys) });
  } else if (wantsStock) {
    const stock = openingStockUpdates({
      productId: id, loc: payload.recvLoc, sizes, recvQtys: payload.recvQtys, uid, nowIso,
      by: { deviceId: payload.by.deviceId ?? null, personName: payload.by.personName ?? null, atMs: nowMs,
            ...(payload.by.store ? { store: payload.by.store } : {}), ...(payload.by.homeStore ? { homeStore: payload.by.homeStore } : {}), ...(payload.by.away ? { away: true } : {}) },
      movementIdFor: (size) => openingMovementId(id, size),
    });
    Object.assign(updates, stock.updates);
    received = stock.received; seeded = stock.seeded;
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
    createdAt: nowMs,
  };
  return { ok: true, product, updates, result };
}

// The answer, in ONE shape whether it is fresh or read back from the stored
// record: the database drops nulls and empty lists, so a repeat of the same
// key would otherwise answer with fields missing.
export function normaliseResult(r) {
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
    createdAt: x.createdAt ?? null,
  };
}

// How many per-size shop barcodes this save will mint — asked BEFORE the
// counters are reserved, by running the plan itself with stand-in codes, so
// there is one rule for "printed code or shop codes", not two.
export function sizeCodesNeeded(args) {
  const built = buildProductRecord(args);
  if (!built) return 0;
  const n = (built.product.sizes.length ? built.product.sizes : [null]).length;
  const dry = buildCreatePlan({ ...args, reserved: { sku: "0000", barcode: "00000000", sizeCodes: Array.from({ length: n }, (_, k) => `dry${k}`) } });
  return dry.ok && dry.result.barcodes ? n : 0;
}

/** The claim the function attempts (create-once) after the product exists. */
export function styleCodeClaimFor(product, uid, nowMs) {
  if (!product || !product.styleCodeNormalised) return null;
  return { path: `${STYLE_CODE_INDEX_PATH}/${product.styleCodeNormalised}`, claim: buildClaim({ productId: product.id, uid, nowMs }) };
}

export { indexCodesFor, normalisePrintedBarcode };
