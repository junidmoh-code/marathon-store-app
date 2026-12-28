// AdminView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { SheetBack, useInnerBack } from "../components/sky/innerBack.js";
import { go, leaveScreen, useAddress, useKept } from "../components/sky/wayBack.js";
import { useOpenAtTop } from "../components/sky/openAtTop.js";
import { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue, useLayoutEffect } from "react";
import { ref, set, update, remove, runTransaction, get } from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { httpsCallable } from "../utils/callable.js";
import { database, storage, auth, functions } from "../firebase";
import FindBox, { UploadBox, hasBoxTools, boxKindOf } from "../components/shared/FindBox";
import { adminListFilter, missingPricesFilter, reviewCategoriesFilter } from "../components/admin/adminSearch";
import { productPhotoObjectPath } from "../utils/productPhotoPaths";
import { dataURLToBlob, prepareProductPhoto } from "../utils/productPhotoEncode";
import { guideFor, missingPhotoSteps } from "../components/admin/photoGuides.js";
import { writeProductThumb } from "../utils/productThumb";
import { setPrimaryPhotoInApp, undoPrimaryPhotoInApp } from "../utils/primaryPhotoBrowser";
import { uploadPhotoMasterBestEffort } from "../utils/photoMasterBrowser";
import { masterHistoryExtra } from "../utils/photoMaster";
import { undoTarget } from "../utils/primaryPhoto";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import { getDeviceId } from "../device/deviceId";
import { PrimaryPhoto } from "../components/shared/PrimaryPhoto.jsx";
import NearRows from "../components/shared/NearRows.jsx";
import SavingProductsList from "../createProduct/SavingProductsList.jsx";
import SaveIssuesList from "../createProduct/SaveIssuesList.jsx";
import { acceptProductDraft, startProductOutbox, outbox as productOutbox } from "../createProduct/outboxBrowser";
import { serverCreateProductOn } from "../createProduct/flag";
import { runPerCell } from "../utils/perCellParallel";
import { stockSizeKey } from "../utils/sizeKey";
import { useInsightsWindow } from "../insights/useInsightsWindow";
import { setUpdateBusy } from "../update/updateChecker";
import { brandOnRename } from "../utils/brands.js";
import { eventsForProduct } from "../utils/productActivity.js";
import { brandInfo, CATEGORY_TREE, TOP_CATEGORIES, UNCATEGORIZED, UNCATEGORIZED_TOP, topCategory, isPerfume } from "../utils/productCategory";
import { usePermissions } from "../components/PermissionsContext";
import AllProductsList from "../components/concrete/AllProductsList";
import BrandCheckTab, { useBrandCheckCount } from "../components/concrete/BrandCheckTab";
import { canVerifyBrand, useConcreteLiveSet } from "../components/concrete/concreteStore";
import { BRAND_CHECK_TAB } from "../config/temporaryCards";
import { SizeTag } from "../components/SizeTag";
// TEMPORARY — hub sneaker stock-take. Both of these render nothing once
// HUB_SNEAKER_COUNT_ENABLED is flipped off; removing the feature is deleting
// these three lines plus the two src/components/stock/hubCount* modules.
import IdentityLine from "../components/shared/IdentityLine.jsx";
import { identityFor } from "../utils/labelIdentity";
import { useLabelIdentity } from "../utils/labelIdentityStore";
import { changeProductType, saveProductPatch, useLiveProduct } from "../components/admin/productSave";
import { ProductNameEditor } from "../components/admin/ProductNameEditor.jsx";
import ChipTabs from "../components/shared/ChipTabs.jsx";
import { answerStyleCodeSibling, recordLabelCodes } from "../components/stock/hubCleanupStore";
import { extractDominantColours } from "../utils/dominantColours";
import { applyMovement, setCellState } from "../components/stock/applyMovement";
import { labelFor, transferTargets } from "../components/stock/locations";
import { currentNetwork } from "../utils/networkStore";
import { warehouseHubGroups, TRIAL_HUB } from "../utils/sectionRouting";
import { useLocations } from "../components/stock/useStock";
import { LocationPicker } from "../components/stock/widgets";
import BarcodePrint from "../components/stock/BarcodePrint";
import InitialDistributionWizard from "../components/stock/InitialDistributionWizard";
import { intakeDistributes } from "../components/stock/intakeKinds";
import { requestIntakePopup } from "../components/stock/intakeRestock";
import { ensureBarcodes } from "../components/stock/barcodeStore";
import { attachPrintedBarcode, readBarcodeOwners, inspectPrintedBarcode, labelIsRedundant } from "../components/stock/printedBarcodeStore";
import { PRINTED_ALREADY, PRINTED_CONFLICT, PRINTED_SIZE_MISMATCH } from "../utils/eanBarcode";
// ── New product taxonomy (31 categories, RTDB-backed registry) ───────────────
// The registry lives at /settings/productTaxonomy and is read LIVE, so adding a
// category later is a data edit — no code change, no deploy. `legacyFor` is the
// derivation that keeps newly-created products inside every existing automation.
import { isFittedCap, fittedCapChoices, canAddFittedCapSize, fittedCapSizesValid } from "../utils/fittedCapSizes";
import { catByKey, isOneSize, legacyFor, needsAssignment, isAssignable } from "../utils/productTaxonomy";
import { headwearCategoryKeyFor, headwearRenamePatch } from "../utils/headwearCategory.js";
import { sizesForCat, sizeRunsOf, runSizes, sizeFamily } from "../utils/sizeRuns";
import { buildNewProduct, stampStyleCodeProvenance } from "../utils/newProductRecord";
import { saveFailureMessage } from "../utils/saveFailureMessage";
import { useTaxonomy } from "../components/admin/useTaxonomy";
import { receiveEntries, zeroEntries } from "../components/admin/SizeQtyBoxes";
import NewProductForm from "../components/admin/NewProductForm";
import DuplicateSuggestPanel from "../components/admin/DuplicateSuggestPanel";
import { exactRowsOf, createAnywayPrompt, splitPrefillSizes, gatherExactTotals, prefillIsFresh } from "../components/admin/duplicateGate";
import { rankCandidates } from "../utils/productDupMatch";
import { onceAtATime } from "../utils/onceAtATime";
import { productTotals } from "../components/stock/networkTotalsStore";
import PrintedBarcodeCapture from "../components/admin/PrintedBarcodeCapture";
import AssignCategoriesTab from "../components/admin/AssignCategoriesTab";
import TaxonomyTab from "../components/admin/TaxonomyTab";
// ── SNEAKER INTAKE — style code first ────────────────────────────────────────
// Sneakers arrive without boxes, so there is no barcode. The inside-tongue style
// code is the identity, and it is now the FIRST question intake asks — which is
// what makes "do we already have this shoe?" answerable BEFORE anyone fills in a
// form. Uniqueness is CLAIMED (create-once on /style_code_index), never checked:
// a check-then-write race lets two tablets create two records for one shoe.
import StyleCodeGate from "../components/admin/StyleCodeGate";
import CategoryFirstStep from "../components/admin/CategoryFirstStep";
import { useStyleCodeConfig } from "../components/admin/useStyleCodeConfig";
import { isCategoryEnforced } from "../components/admin/styleCodeGateLogic";
import { styleCodeProgress } from "../utils/styleCodeCapture";
import { claimStyleCode, claimFailureMessage, writeProductThenClaim, CLAIM_OK, CLAIM_TAKEN } from "../utils/styleCodeClaim";
import { draftsFor, outOfLineWithKind } from "../utils/priceCarryOver";
import { needsCost, needsRetail, needsAny, typeOf, createdAt, updatedAt, validatePrices, emptyKind, clampPage } from "../utils/missingPrices";
// EVERY product price write goes through the guarded batch path (audit trail +
// specials interlock + restore-by-batchId) — never a bare update() on
// products/{id}/stockPrice|retailPrice. See priceStore.js.
import { applyPriceBatch, restorePriceBatch } from "../components/admin/priceStore";
import { saveMissingPrice } from "../components/admin/missingPriceSave";
import PriceFlag from "../components/admin/PriceFlag";
import { saveProductPrices, planProductPriceEdit } from "../components/admin/productPriceSave";
import { buildBulkFillPlan } from "../utils/bulkPricing";
import BulkPricePreview from "../components/admin/BulkPricePreview";
import BulkPricingTab from "../components/admin/BulkPricingTab";
import SpecialsTab from "../components/admin/SpecialsTab";
import { uploadThumbObject, removeThumbObject, uploadBoxPhoto, productPhotos, GalleryLightbox, bBlue, inputStyle, seedSearchIdentityFrom, HUB_LABELS, getProductHubs, logInsight, ALL_TIME_START, ALL_TIME_END, useSaDayTick, useIsNarrow } from "./shared.jsx";
import { ProductPhoto, FONT, useAuthReady } from "./base.jsx";

// FIND BOX / UPLOAD BOX (S38-BOXFIX): the boxFind callable (functions/boxFinder) for the product page.
const productBoxApi = { boxFind: async (data) => (await httpsCallable(functions, "boxFind", { timeout: 30_000 })(data)).data };

// ─── SKU + BARCODE AUTO-GENERATION (POS Phase 2) ─────────────────────────────
// Reserves the next sequential SKU + barcode for a new product. Both counters
// live at /products_meta and are advanced together inside a single
// runTransaction so two concurrent add-product calls can't collide on the
// same number. Today they march in lockstep (product 0001 → barcode 00000001).
// A future size-level barcode feature will advance the barcode counter per
// (product, size) while SKU continues advancing per product, so the two
// counters are tracked independently even though they currently increment
// together. See SCHEMA.md for the /products_meta layout.
//
// Atomicity caveat: the transaction reserves the number atomically, but the
// subsequent /products/{id} write is a separate operation. If that write
// fails (network drop after the transaction commits) the counter has already
// advanced and the SKU/barcode pair is "burned" — i.e. there'll be a gap in
// the sequence. Gaps are acceptable; the alternative (decrementing the
// counter on failure) is racy and worse. Burns are logged for visibility.
const SKU_MAX     =     9999; // 4-digit zero-padded ceiling
const BARCODE_MAX = 99999999; // 8-digit zero-padded ceiling

async function reserveNextSkuAndBarcode() {
  const metaRef = ref(database, "products_meta");
  let reserved = null;
  const tx = await runTransaction(metaRef, (current) => {
    const lastSku     = (current && typeof current.lastSku     === "number") ? current.lastSku     : 0;
    const lastBarcode = (current && typeof current.lastBarcode === "number") ? current.lastBarcode : 0;
    const nextSku     = lastSku     + 1;
    const nextBarcode = lastBarcode + 1;
    if (nextSku     > SKU_MAX)     { reserved = { error: "SKU counter exhausted (max 9999). Contact admin to expand width." };       return; /* abort */ }
    if (nextBarcode > BARCODE_MAX) { reserved = { error: "Barcode counter exhausted (max 99999999). Contact admin to expand width." }; return; /* abort */ }
    reserved = {
      sku:     String(nextSku).padStart(4, "0"),
      barcode: String(nextBarcode).padStart(8, "0"),
    };
    // Preserve any other fields someone has added to /products_meta in the
    // future — only overwrite the two counter keys we own.
    return { ...(current || {}), lastSku: nextSku, lastBarcode: nextBarcode };
  });
  if (!tx.committed) {
    // Transaction was aborted by `return;` (exhaustion) — an operator-facing
    // failure ("contact admin to expand width"), so flag it as one instead of
    // relying on the catch block to recognise the prose.
    throw operatorError(reserved?.error || "SKU/barcode reservation aborted.");
  }
  return reserved; // { sku, barcode }
}

// Mint a shop barcode as the fallback AND PROVE IT RESOLVES.
//
// ensureBarcodes deliberately swallows its own reverse-index errors (a failed
// index write costs only POS resolvability and self-heals on the next mint), so
// its resolving is NOT implied by its returning. Telling an operator "a shop
// barcode has been generated" on that basis is how a product ends up scannable
// nowhere while everyone believes it is fine. This returns the code only when
// /barcodes actually names this product. (Codex review, PR #340.)
async function mintAndVerifyFallbackBarcode(productId, sizes) {
  try {
    const minted = await ensureBarcodes(productId, sizes.length ? sizes : [null]);
    const code = Object.values(minted || {})[0]?.code;
    if (!code) return null;
    const owners = await readBarcodeOwners([code]);
    return owners[0] && owners[0].productId === productId ? code : null;
  } catch (err) {
    console.warn("fallback shop barcode could not be minted or verified:", err);
    return null;
  }
}

// ─── AN ERROR THE OPERATOR IS MEANT TO READ ──────────────────────────────────
// addProduct's catch block shows a generic "please try again" for anything it
// does not recognise, because raw failures are noise on a shop floor. Some
// failures, though, ARE the instruction — "this code is already on another
// product, add stock to that one instead". Those must survive the filter.
//
// It used to decide that by pattern-matching the message text, which silently
// swallowed every style-code claim message and left the operator retrying an
// action that could never succeed. Intent is now flagged, not inferred: if the
// message is written FOR a person, say so here. (CodeRabbit, PR #312.)
function operatorError(message) {
  const err = new Error(message);
  err.showToOperator = true;
  return err;
}

function addProductToFirebase(product) {
  if (!product || !product.id || !product.name) {
    console.warn("addProductToFirebase: refusing to write invalid product", product);
    return Promise.reject(new Error("Invalid product payload"));
  }
  // Errors must propagate to the caller — addProduct relies on this rejecting
  // when the /products/{id} write fails so the catch block runs (otherwise
  // a failed write would silently burn the reserved sku/barcode pair AND
  // clear the form as if save succeeded).
  return set(ref(database, `products/${product.id}`), product)
    // Identity from birth. The rename guard protects a product that ALREADY
    // has an identity, but a product created after the migration ran would
    // have none until someone renamed it — the index would fall back to
    // `name`, which is exactly the field a later rename rewrites. Seeding here
    // closes that window. After the write, and best-effort: a failed seed must
    // not fail the save (the caller relies on this promise to know the product
    // was created), and the index falls back to `name` in the meantime anyway.
    .then((r) => seedSearchIdentityFrom(product).then(() => r, () => r))
    .catch(err => { console.warn("Add product failed:", err); throw err; });
}

function deleteProductFromFirebase(id) {
  return remove(ref(database, `products/${id}`))
    .catch(err => console.warn("Delete product failed:", err));
}

// Canonical clothing size order. Clothing products use the same `sizes`
// array shape as sneakers — letter sizes for tops, numeric WAIST sizes for bottoms.
const CLOTHING_SIZES = ["S", "M", "L", "XL", "XXL", "XXXL", "4XL"];
// Bottoms/pants breakdown — numeric waist sizes. A SECOND clothing size set: bottoms
// are still productType "clothing" (same routing/hubs/no-shoebox), they just use this
// waist breakdown instead of letters. The two sets are DISJOINT, so a product's size
// family is inferable from its stored sizes (see clothingChoicesFor).
const BOTTOMS_SIZES = ["28", "30", "32", "34", "36", "38", "40"];
// True when every stored size is a waist size → this clothing product is bottoms.
// (The letters-vs-bottoms choice itself lives in AdminProductDetail, which
// resolves the letter list through the taxonomy registry's apparel run.)
const isWaistSizeSet = (sizes) =>
  Array.isArray(sizes) && sizes.length > 0 && sizes.every(s => BOTTOMS_SIZES.includes(String(s)));
// Kids sneaker breakdown — EU kids sizes. A sneaker-type product (same routing/
// hubs/shoebox as adult sneakers) that uses this set instead of 3–11. Adult
// sneakers top out at 11, so a sneaker whose sizes are ≥20 is a kids product.
const KIDS_SIZES = ["26", "27", "28", "29", "30", "31", "32", "33", "34", "35"];
const isKidsSizeSet = (sizes) =>
  Array.isArray(sizes) && sizes.length > 0 && sizes.some(s => Number(s) >= 20);

// ─── ADMIN VIEW ───────────────────────────────────────────────────────────────
// Sneaker size options (clothing uses CLOTHING_SIZES). Hoisted to module
// scope so both AdminView's Add Product form and AdminProductDetail's size
// editor share the same source of truth.
const SNEAKER_SIZES = ["3","4","5","5.5","6","7","8","9","10","11","12","13"];

// `#product/{id}` is the detail-page route. Returns null when the hash is
// anything else (empty, #admin, etc.).
function parseProductHash(hash) {
  const m = (hash || "").match(/^#product\/(.+)$/);
  return m ? m[1] : null;
}

// ── REVIEW UNCATEGORIZED ───────────────────────────────────────────────────────
// Admin screen to sort the "Clothing — Uncategorized" stragglers the classifier
// couldn't type (unbranded supplier codes / branded items with no type word). Each
// ── ORGANISER: bulk-sort the catalog into real categories ──────────────────────
// Work-queue for products the auto-classifier left as UNCATEGORIZED. Enhancements
// over the old one-at-a-time picker: multi-select + select-all-matching, one-shot
// BULK assign gated behind a before/after confirm table (never mass-write
// silently), single-action UNDO, and a progress bar. Writes ONLY subcategory +
// category (top-level) — NEVER productType, which is the behaviour cliff (refill /
// display-checks key off productType, so leaving it untouched keeps every product's
// refill + display-check behaviour exactly as it was). Reuses the existing
// `products` prop — no new RTDB listeners.
function AdminReviewCategoriesTab({ products = [] }) {
  const [q, setQ] = useKept("AdminReviewCategoriesTab.q", "");
  const [sel, setSel] = useState(() => new Set()); // selected product ids
  const [bulkSub, setBulkSub] = useState("");       // chosen target subcategory for the bulk assign
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savingId, setSavingId] = useState(null);   // per-row single assign
  const [undo, setUndo] = useState(null);           // { items:[{id,prevSub,prevCat}], sub } — last action, reversible
  const [baseline, setBaseline] = useState(null);   // initial backlog size for the progress bar

  const SELECT_CAP = 2000; // safety cap on select-all (backlog is a few hundred; never mass-select the whole catalog)

  const subToTop = useMemo(() => {
    const m = {};
    for (const [top, subs] of Object.entries(CATEGORY_TREE)) for (const s of subs) m[s] = top;
    return m;
  }, []);

  // Full backlog (unfiltered) — drives progress + the confirm counts. Catches
  // both the "Clothing — Uncategorized" subcategory AND products with no real
  // top-level category at all, so a category-less product can actually be sorted
  // here rather than silently never appearing.
  const allUncat = useMemo(
    () => (products || []).filter(p => p && p.id && (p.subcategory === UNCATEGORIZED || topCategory(p) === UNCATEGORIZED_TOP)),
    [products]);
  const remaining = allUncat.length;

  // Capture the starting backlog once (first time data is present) so the progress
  // denominator stays stable as the list empties. Bump it up if the backlog ever
  // grows past the baseline (new imports) so "organised" can't go negative.
  useEffect(() => {
    // Re-baseline to null once the backlog fully clears, so a later import starts
    // a fresh "organised N of M" rather than inheriting the previous run's total.
    setBaseline(b => (remaining > 0 ? (b == null ? remaining : Math.max(b, remaining)) : null));
  }, [remaining]);

  // Prune ids that have left the backlog (e.g. sorted by another admin via live
  // RTDB) so sel only ever holds in-backlog products — keeps every selection
  // indicator (toolbar visibility, Clear count) consistent with what will be
  // assigned. Returns the same Set when nothing changed to avoid a render loop.
  useEffect(() => {
    const valid = new Set(allUncat.map(p => p.id));
    setSel(s => {
      let changed = false; const n = new Set();
      for (const id of s) { if (valid.has(id)) n.add(id); else changed = true; }
      return changed ? n : s;
    });
  }, [allUncat]);
  const organised = baseline == null ? 0 : Math.max(0, baseline - remaining);
  const pct = baseline ? Math.round((organised / baseline) * 100) : 0;

  // Search-filtered, name-sorted view.
  const listQ = useDeferredValue(q);   // the letter shows at once, the list follows
  const list = useMemo(() => reviewCategoriesFilter(allUncat, listQ), [allUncat, listQ]);

  // Count of products currently sitting in a given subcategory (for before/after).
  const subCount = (sub) => (products || []).filter(p => p && p.subcategory === sub).length;

  const toggle = (id) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectAllMatching = () => setSel(s => {
    const n = new Set(s);
    // What is typed now, never a list still catching up.
    for (const p of reviewCategoriesFilter(allUncat, q)) { if (n.size >= SELECT_CAP) break; n.add(p.id); }
    return n;
  });
  const clearSel = () => setSel(new Set());
  // Derive from the FULL backlog (not the search-filtered list) so the selection —
  // and what actually gets written — never diverges from the toolbar count when
  // the search box is changed after selecting. Products that leave the backlog
  // (already sorted elsewhere) simply drop out, which is correct.
  const selectedList = useMemo(() => allUncat.filter(p => sel.has(p.id)), [allUncat, sel]);

  // If a live update empties the selection while the confirm dialog is open, close
  // it — there is nothing left to assign. (Declared AFTER selectedList to avoid a
  // temporal-dead-zone reference.)
  useEffect(() => {
    if (confirmOpen && selectedList.length === 0) setConfirmOpen(false);
  }, [confirmOpen, selectedList.length]);

  // Write subcategory + category for a set of products in ONE multi-path update,
  // recording prior values so the action can be undone.
  const applyAssign = async (items, sub) => {
    const top = subToTop[sub];
    if (!items.length || !sub || sub === UNCATEGORIZED || !top) return;
    const updates = {};
    const undoItems = [];
    for (const p of items) {
      updates[`products/${p.id}/subcategory`] = sub;
      updates[`products/${p.id}/category`] = top;
      undoItems.push({ id: p.id, prevSub: p.subcategory ?? null, prevCat: p.category ?? null });
    }
    setBusy(true);
    try {
      await update(ref(database), updates);
      setUndo({ items: undoItems, sub });
      // Deselect only what we just assigned — so a per-row quick assign doesn't
      // wipe an in-progress multi-selection (bulk assigns everything selected, so
      // this empties the set for that path anyway).
      setSel(s => { const n = new Set(s); for (const it of undoItems) n.delete(it.id); return n; });
      setConfirmOpen(false);
    } catch (e) { alert("Save failed: " + (e?.message || e)); }
    finally { setBusy(false); }
  };

  // Per-row single assign (instant, still reversible via undo).
  const assignOne = async (p, sub) => {
    if (!sub) return;
    setSavingId(p.id);
    try { await applyAssign([p], sub); }
    finally { setSavingId(null); }
  };

  const doUndo = async () => {
    if (!undo) return;
    const updates = {};
    for (const it of undo.items) {
      updates[`products/${it.id}/subcategory`] = it.prevSub;
      updates[`products/${it.id}/category`] = it.prevCat;
    }
    setBusy(true);
    try { await update(ref(database), updates); setUndo(null); }
    catch (e) { alert("Undo failed: " + (e?.message || e)); }
    finally { setBusy(false); }
  };

  const catOptions = useMemo(() => Object.entries(CATEGORY_TREE).map(([top, subs]) => (
    <optgroup key={top} label={top}>
      {subs.filter(s => s !== UNCATEGORIZED).map(s => <option key={s} value={s}>{s}</option>)}
    </optgroup>
  )), []);

  return (
    <div style={{ padding:"0 14px 30px" }}>
      <div style={{ display:"flex", alignItems:"center", gap:10, padding:"6px 0 8px" }}>
        <span style={{ fontSize:18, fontWeight:700, color:"#fff" }}>Sort Uncategorized</span>
        <span style={{ background:"rgba(245,158,11,.15)", border:"1px solid rgba(245,158,11,.35)", color:"#F59E0B", fontSize:12, fontWeight:700, padding:"3px 10px", borderRadius:12 }}>{remaining} to sort</span>
      </div>

      {/* Progress — organised N of the starting backlog */}
      {baseline > 0 && (
        <div style={{ marginBottom:12 }}>
          <div style={{ fontSize:12, color:"rgba(255,255,255,.6)", marginBottom:4 }}>Organised <b style={{ color:"#4ACA7A" }}>{organised}</b> of {baseline}</div>
          <div style={{ height:6, borderRadius:4, background:"rgba(255,255,255,.08)", overflow:"hidden" }}>
            <div style={{ width:`${pct}%`, height:"100%", background:"#4ACA7A", transition:"width .3s" }}/>
          </div>
        </div>
      )}

      <div className="sky-small" style={{ fontSize:12, color:"rgba(255,255,255,.45)", marginBottom:10 }}>
        Items the auto-classifier couldn’t type. Tick several (or “Select all matching”), pick one category, and assign in a single confirmed step. Only the category label changes — product type is untouched, so refill and display checks are unaffected.
      </div>

      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search these items… (e.g. “bag”)"
             style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", borderRadius:9, color:"#fff", padding:"9px 12px", fontSize:16, marginBottom:10 }}/>

      {/* Select-all-matching row */}
      {list.length > 0 && (
        <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:10, flexWrap:"wrap" }}>
          <button onClick={selectAllMatching}
                  style={{ background:"rgba(74,127,255,.15)", border:"1px solid rgba(74,127,255,.45)", color:"#9DBCFF", borderRadius:8, padding:"6px 10px", fontSize:12, fontWeight:700, cursor:"pointer" }}>
            Select all matching ({Math.min(list.length, SELECT_CAP)})
          </button>
          {sel.size > 0 && (
            <button onClick={clearSel} style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", color:"rgba(255,255,255,.65)", borderRadius:8, padding:"6px 10px", fontSize:12, cursor:"pointer" }}>Clear ({sel.size})</button>
          )}
        </div>
      )}

      {/* Bulk assign toolbar — visible once something is selected */}
      {sel.size > 0 && (
        <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:12, padding:"10px 12px", borderRadius:10, background:"rgba(74,127,255,.08)", border:"1px solid rgba(74,127,255,.3)", flexWrap:"wrap" }}>
          <span style={{ fontSize:13, fontWeight:700, color:"#fff" }}>{selectedList.length} selected →</span>
          <select value={bulkSub} onChange={e => setBulkSub(e.target.value)}
                  style={{ background:"rgba(255,255,255,.08)", border:"1px solid rgba(255,255,255,.2)", color:"#fff", borderRadius:8, padding:"7px 8px", fontSize:12, flex:"1 1 160px", minWidth:140 }}>
            <option value="" disabled>Assign to category…</option>
            {catOptions}
          </select>
          <button disabled={!bulkSub || busy || selectedList.length === 0} onClick={() => setConfirmOpen(true)}
                  style={{ background: bulkSub ? "#4A7FFF" : "rgba(255,255,255,.08)", color:"#fff", border:"none", borderRadius:8, padding:"8px 14px", fontSize:12, fontWeight:700, cursor: bulkSub && !busy ? "pointer" : "default", opacity: bulkSub && !busy ? 1 : .5 }}>
            Review &amp; assign
          </button>
        </div>
      )}

      {/* Undo banner — last action reversible */}
      {undo && (
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, marginBottom:12, padding:"9px 12px", borderRadius:10, background:"rgba(74,202,122,.1)", border:"1px solid rgba(74,202,122,.3)" }}>
          <span style={{ fontSize:12.5, color:"#B7F0CD" }}>Moved {undo.items.length} to <b>{undo.sub}</b>.</span>
          <div style={{ display:"flex", gap:8 }}>
            <button disabled={busy} onClick={doUndo} style={{ background:"rgba(255,255,255,.1)", border:"1px solid rgba(255,255,255,.2)", color:"#fff", borderRadius:7, padding:"5px 12px", fontSize:12, fontWeight:700, cursor: busy ? "default":"pointer" }}>Undo</button>
            <button onClick={() => setUndo(null)} style={{ background:"transparent", border:"none", color:"rgba(255,255,255,.5)", fontSize:16, cursor:"pointer", lineHeight:1 }}>×</button>
          </div>
        </div>
      )}

      {list.length === 0 && <div style={{ color:"#4ACA7A", fontSize:13, padding:"18px 4px", textAlign:"center" }}>{q ? "No matches." : "All sorted 🎉"}</div>}

      <NearRows items={list} keyOf={(p) => p.id} estimate={66} render={(p) => {
          const checked = sel.has(p.id);
          return (
          <div className={checked ? undefined : "prow"} onClick={() => toggle(p.id)}
               style={{ marginBottom:8, display:"flex", alignItems:"center", gap:10, padding:"8px 10px", borderRadius:10, cursor:"pointer",
                        background: checked ? "rgba(74,127,255,.12)" : "rgba(255,255,255,.03)",
                        border: checked ? "1px solid rgba(74,127,255,.5)" : "1px solid rgba(255,255,255,.07)" }}>
            <input type="checkbox" checked={checked} readOnly
                   style={{ width:17, height:17, accentColor:"#4A7FFF", flexShrink:0, cursor:"pointer" }}/>
            <PrimaryPhoto product={p} alt="" fallback={<span style={{ width:40, height:40, borderRadius:7, background:"rgba(255,255,255,.08)", flexShrink:0 }}/>}
                 style={{ width:40, height:40, borderRadius:7, objectFit:"cover", background:"rgba(255,255,255,.08)", flexShrink:0 }}/>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:13, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</div>
              <div style={{ fontSize:11, color:"rgba(255,255,255,.4)" }}>{p.brand ? p.brand + " · " : ""}{Array.isArray(p.sizes) ? p.sizes.slice(0,6).join("/") : ""}</div>
            </div>
            {/* Per-row quick single assign (instant, still undoable) */}
            <select disabled={savingId === p.id} value="" onClick={e => e.stopPropagation()} onChange={e => assignOne(p, e.target.value)}
                    style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", color:"#fff", padding:"7px 8px", fontSize:12, borderRadius:8, maxWidth:132, opacity: savingId === p.id ? .5 : 1 }}>
              <option value="" disabled>Move to…</option>
              {catOptions}
            </select>
          </div>
          );
        }} />

      {/* Before/after confirm — mandatory before any bulk write */}
      {confirmOpen && bulkSub && (
        <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.75)", display:"flex", alignItems:"center", justifyContent:"center", zIndex:1000, padding:16 }}
             onClick={() => !busy && setConfirmOpen(false)}><SheetBack onClose={() => setConfirmOpen(false)} can={!busy} />
          <div onClick={e => e.stopPropagation()}
               style={{ background:"#111", border:"1px solid rgba(255,255,255,.15)", borderRadius:14, padding:20, maxWidth:440, width:"100%", maxHeight:"85vh", overflow:"auto" }}>
            <div style={{ fontSize:16, fontWeight:700, color:"#fff", marginBottom:4 }}>Confirm bulk assign</div>
            <div style={{ fontSize:13, color:"rgba(255,255,255,.6)", marginBottom:14 }}>
              Move <b style={{ color:"#fff" }}>{selectedList.length}</b> product{selectedList.length===1?"":"s"} to <b style={{ color:"#9DBCFF" }}>{bulkSub}</b> <span style={{ color:"rgba(255,255,255,.4)" }}>(under {subToTop[bulkSub]})</span>.
            </div>

            {/* Before / after counts */}
            <div style={{ border:"1px solid rgba(255,255,255,.1)", borderRadius:10, overflow:"hidden", marginBottom:14 }}>
              <div style={{ display:"grid", gridTemplateColumns:"1fr auto auto", fontSize:12, fontWeight:700, color:"rgba(255,255,255,.5)", padding:"8px 12px", borderBottom:"1px solid rgba(255,255,255,.08)" }}>
                <span>Category</span><span style={{ textAlign:"right", width:64 }}>Before</span><span style={{ textAlign:"right", width:64 }}>After</span>
              </div>
              {[
                ["Uncategorized", remaining, remaining - selectedList.length],
                [bulkSub, subCount(bulkSub), subCount(bulkSub) + selectedList.length],
              ].map(([label, before, after]) => (
                <div key={label} style={{ display:"grid", gridTemplateColumns:"1fr auto auto", fontSize:13, color:"#fff", padding:"8px 12px" }}>
                  <span>{label}</span>
                  <span style={{ textAlign:"right", width:64, color:"rgba(255,255,255,.6)" }}>{before}</span>
                  <span style={{ textAlign:"right", width:64, fontWeight:700, color:"#4ACA7A" }}>{after}</span>
                </div>
              ))}
            </div>

            {/* Side-effect statement (per governance) */}
            <div style={{ fontSize:11.5, color:"rgba(255,255,255,.45)", background:"rgba(255,255,255,.03)", borderRadius:8, padding:"8px 10px", marginBottom:14 }}>
              Product <b>type</b> is unchanged — auto-refill and display checks follow product type, so they are <b>unaffected</b>. Only the category label changes. Reversible with Undo.
            </div>

            {/* Sample of what moves */}
            <div style={{ fontSize:11, color:"rgba(255,255,255,.5)", marginBottom:14 }}>
              {selectedList.slice(0,6).map(p => p.name).join(" · ")}{selectedList.length > 6 ? ` · +${selectedList.length - 6} more` : ""}
            </div>

            <div style={{ display:"flex", gap:8 }}>
              <button disabled={busy || selectedList.length === 0} onClick={() => applyAssign(selectedList, bulkSub)}
                      style={{ flex:1, background:"#4A7FFF", color:"#fff", border:"none", borderRadius:8, padding:"10px", fontSize:13, fontWeight:700, cursor: (busy||!selectedList.length)?"default":"pointer", opacity: (busy||!selectedList.length)?.6:1 }}>
                {busy ? "Assigning…" : `Assign ${selectedList.length}`}
              </button>
              <button disabled={busy} onClick={() => setConfirmOpen(false)}
                      style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", color:"rgba(255,255,255,.6)", borderRadius:8, padding:"10px 14px", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Missing-Prices category chips: All + the real top-levels (so a new category
// appears automatically) + an Uncategorized catch-all. Keys match typeOf()
// outputs. Module-scope (pure, derived from constants) so it has a stable
// identity across renders and can't become a stale-closure trap.
const MISSING_PRICE_FILTERS = [
  ["all", "All"],
  ...TOP_CATEGORIES.map((c) => [c, c]),
  [UNCATEGORIZED_TOP, "Uncategorized"],
];

// The empty-thumbnail line icon (a photo frame); sky-admin.css shows it on
// neutral glass, and only on the sky.
function EmptyThumbIcon() {
  return (
    <svg className="sky-thumb-empty__ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="M21 16l-5-5-8 8" />
    </svg>
  );
}

function MissingPricesTab({ products = [] }) {
  const [search, setSearch] = useKept("MissingPricesTab.search", "");
  const [sort, setSort] = useKept("MissingPricesTab.sort", "newest"); // "newest" | "oldest"
  const [filter, setFilter] = useKept("MissingPricesTab.filter", "all"); // "all" | a TOP_CATEGORIES value | "Uncategorized"
  const [pageWanted, setPage] = useKept("MissingPricesTab.pageWanted", 1);
  const [editProduct, setEditProduct] = useState(null); // product being priced
  const [costDraft, setCostDraft] = useState("");
  const [retailDraft, setRetailDraft] = useState("");
  const [saving, setSaving] = useState(false);
  // Photo expand toggle — holds { url, name } of the product photo being viewed
  // large, or null. Tapping the small photo opens it; tapping the large photo
  // (or ✕ / backdrop) closes it again.
  const [photoView, setPhotoView] = useState(null);
  // ── Bulk fill: select many, apply ONE stock and/or ONE retail price to all.
  // The plan is previewed (current → new, count, skips) and only the confirmed
  // plan is written — as one audited batch, undoable by its batchId.
  const [selected, setSelected] = useState(() => new Set());
  const [bulkStock, setBulkStock] = useState("");
  const [bulkRetail, setBulkRetail] = useState("");
  const [bulkOverwrite, setBulkOverwrite] = useState(false); // default SKIP already-priced
  const [bulkPreviewOpen, setBulkPreviewOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [lastBatch, setLastBatch] = useState(null); // { batchId, count } → Undo banner
  const PAGE_SIZE = 50;

  const CATEGORY_FILTERS = MISSING_PRICE_FILTERS;

  const list = useMemo(() => {
    let items = (products || []).filter(p => p && p.id && needsAny(p));
    if (filter !== "all") items = items.filter(p => typeOf(p) === filter);
    return missingPricesFilter(items, search, sort);
  }, [products, filter, search, sort]);

  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const page = clampPage(pageWanted, totalPages); // a list that got shorter never leaves a blank page
  const pageItems = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Category summary counts (across ALL missing-price products, before filter)
  const summary = useMemo(() => {
    const items = (products || []).filter(p => p && p.id && needsAny(p));
    const counts = { all: items.length };
    for (const [k] of CATEGORY_FILTERS.slice(1)) counts[k] = items.filter(p => typeOf(p) === k).length;
    return counts;
  }, [products]);

  const empty = emptyKind({ productCount: (products || []).length, rowCount: list.length, missingCount: summary.all });

  const fmtDate = (ts) => {
    if (!ts) return "—";
    const d = new Date(ts);
    return d.toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
  };

  const openEdit = (p) => {
    setEditProduct(p);
    const d = draftsFor(p);
    setCostDraft(d.cost);
    setRetailDraft(d.retail);
  };

  const savePrice = async () => {
    if (saving) return;
    // The missing-prices save (missingPriceSave.js), which writes through THE
    // product price save (productPriceSave.js). Asks before saving a retail
    // price below cost.
    let confirmed = false;
    const first = validatePrices(editProduct, costDraft, retailDraft);
    if (!first.ok) {
      if (first.needsConfirm) {
        if (!window.confirm(first.error)) return;
        confirmed = true;
      } else {
        alert(first.error);
        return;
      }
    }
    // Ask before saving a stock price far from the usual for its own kind.
    if (needsCost(editProduct)) {
      const hit = outOfLineWithKind({ product: editProduct, stockPrice: Number(costDraft), products });
      if (hit && !window.confirm(`R${Number(costDraft)} is far from the usual R${hit.median} for the ${hit.count} other ${hit.kindLabel} from this upload. Save R${Number(costDraft)} anyway?`)) return;
    }

    setSaving(true);
    try {
      const res = await saveMissingPrice(editProduct, costDraft, retailDraft, { confirmed });
      if (!res.ok) { alert("Save failed: " + res.error); return; } // finally resets saving
      // Open the next missing-price product for continuous entry.
      // Use openEdit so drafts are derived from the next product (preserves
      // the retail<cost confirmation for single-missing-price products).
      const idx = list.findIndex(p => p.id === editProduct.id);
      let next = idx >= 0 ? list[idx + 1] || null : null;
      // Skip products that no longer need any price (stale snapshot).
      let nextIdx = idx + 1;
      while (next && !needsAny(next)) {
        nextIdx++;
        next = list[nextIdx] || null;
      }
      if (next) {
        openEdit(next);
      } else {
        setEditProduct(null);
        setCostDraft("");
        setRetailDraft("");
        setPage(p => Math.min(p, totalPages));
      }
    } catch (e) {
      alert("Save failed: " + (e?.message || e));
    } finally {
      setSaving(false);
    }
  };

  // ── Bulk fill machinery ──
  const productsById = useMemo(() => Object.fromEntries((products || []).filter(p => p && p.id).map(p => [p.id, p])), [products]);
  // Selection survives paging but drops ids that left the missing list (priced
  // meanwhile) so the count over the button never overstates.
  const listIds = useMemo(() => new Set(list.map(p => p.id)), [list]);
  const liveSelected = useMemo(() => new Set([...selected].filter(id => listIds.has(id))), [selected, listIds]);
  const toggleSelect = (id) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const pageAllSelected = pageItems.length > 0 && pageItems.every(p => liveSelected.has(p.id));
  const togglePage = () => setSelected(prev => {
    const n = new Set(prev);
    for (const p of pageItems) pageAllSelected ? n.delete(p.id) : n.add(p.id);
    return n;
  });

  const bulkPlan = useMemo(() => (bulkPreviewOpen
    ? buildBulkFillPlan({ products, selectedIds: [...liveSelected], stockDraft: bulkStock, retailDraft: bulkRetail, overwrite: bulkOverwrite })
    : null), [bulkPreviewOpen, products, liveSelected, bulkStock, bulkRetail, bulkOverwrite]);

  const openBulkPreview = () => {
    const probe = buildBulkFillPlan({ products, selectedIds: [...liveSelected], stockDraft: bulkStock, retailDraft: bulkRetail, overwrite: bulkOverwrite });
    if (!probe.ok) { alert(probe.error); return; }
    setBulkPreviewOpen(true);
  };

  // try/finally so no rejection can strand the busy flag (CodeRabbit, PR #355).
  const applyBulkFill = async () => {
    if (!bulkPlan?.ok || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await applyPriceBatch({
        action: "bulk_fill",
        lines: bulkPlan.lines,
        label: `Missing Prices bulk fill — ${bulkPlan.count} products`,
      });
      if (!res.ok) { alert("Nothing was written: " + res.message); return; }
      setBulkPreviewOpen(false);
      setSelected(new Set());
      setBulkStock(""); setBulkRetail(""); setBulkOverwrite(false);
      setLastBatch({ batchId: res.batchId, count: res.count });
    } catch (e) {
      alert("Nothing was written: " + (e?.message || e));
    } finally {
      setBulkBusy(false);
    }
  };

  const undoLastBatch = async () => {
    if (!lastBatch || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await restorePriceBatch(lastBatch.batchId, productsById);
      if (!res.ok) { alert("Undo failed — nothing was changed: " + res.message); return; }
      setLastBatch(null);
    } catch (e) {
      alert("Undo failed — nothing was changed: " + (e?.message || e));
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div style={{ padding: "0 14px 30px" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0 12px" }}>
        <span style={{ fontSize: 18, fontWeight: 700, color: "#fff" }}>Missing Prices</span>
        <span style={{ background: "rgba(251,191,36,.15)", border: "1px solid rgba(251,191,36,.35)", color: "#FBBF24", fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 12 }}>{list.length}</span>
      </div>
      <div className="sky-small" style={{ fontSize: 12, color: "rgba(255,255,255,.45)", marginBottom: 12 }}>
        Products without a selling price. Assign prices immediately — saving opens the next one automatically. Tick several to fill one price across all of them.
      </div>

      {/* Undo banner — the last bulk batch stays reversible in one action */}
      {lastBatch && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(74,202,122,.08)", border: "1px solid rgba(74,202,122,.35)", borderRadius: 10, padding: "9px 12px", marginBottom: 12 }}>
          <span style={{ flex: 1, fontSize: 12, color: "#4ACA7A", fontWeight: 600 }}>
            Prices applied to {lastBatch.count} product{lastBatch.count === 1 ? "" : "s"} (batch {lastBatch.batchId.slice(0, 20)}…)
          </span>
          <button onClick={undoLastBatch} disabled={bulkBusy}
            style={{ background: "rgba(255,255,255,.08)", border: "1px solid rgba(255,255,255,.2)", borderRadius: 8, color: "#fff", padding: "6px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
            {bulkBusy ? "Undoing…" : "Undo"}
          </button>
          <button onClick={() => setLastBatch(null)} disabled={bulkBusy}
            style={{ background: "none", border: "none", color: "rgba(255,255,255,.4)", fontSize: 14, cursor: "pointer" }}>✕</button>
        </div>
      )}

      {/* Category summary */}
      <div style={{ marginBottom: 12 }}>
        <ChipTabs label="Category" value={filter} onChange={(k) => { setFilter(k); setPage(1); }} items={CATEGORY_FILTERS.map(([id, label]) => ({ id, label, count: summary[id] ?? 0 }))} />
      </div>

      {/* Controls */}
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <select value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}
          style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 12, cursor: "pointer" }}>
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
        </select>
        <input value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Search" aria-label="Search name, SKU or barcode"
          style={{ flex: 1, minWidth: 0, background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 16 }} />
        {list.length > 0 && (
          <button onClick={togglePage}
            style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "rgba(255,255,255,.75)", padding: "8px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            {pageAllSelected ? "Unselect page" : "Select page"}
          </button>
        )}
      </div>

      {/* Bulk fill bar — one stock and/or one retail price for the whole selection */}
      {liveSelected.size > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", background: "rgba(74,127,255,.07)", border: "1px solid rgba(74,127,255,.35)", borderRadius: 10, padding: "9px 10px", marginBottom: 12 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: "#9DBCFF" }}>{liveSelected.size} selected</span>
          <input value={bulkStock} onChange={e => setBulkStock(e.target.value)} placeholder="Stock price (R)" inputMode="decimal"
            style={{ width: 110, background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 12 }} />
          <input value={bulkRetail} onChange={e => setBulkRetail(e.target.value)} placeholder="Retail price (R)" inputMode="decimal"
            style={{ width: 110, background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 12 }} />
          <button onClick={openBulkPreview}
            style={{ background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
            Preview…
          </button>
          <button onClick={() => setSelected(new Set())}
            style={{ background: "none", border: "none", color: "rgba(255,255,255,.45)", fontSize: 12, cursor: "pointer" }}>Clear</button>
        </div>
      )}

      {/* Empty state */}
      {empty && (
        <div style={{ textAlign: "center", padding: "60px 20px", color: empty === "allPriced" ? "#4ACA7A" : "rgba(255,255,255,.6)", fontSize: 15, fontWeight: 600 }}>
          {empty === "loading" ? "Loading products…" : empty === "noMatch" ? "Nothing here matches. Other products still need a price: tap All or clear the search." : "✅ All products have prices."}
        </div>
      )}

      {/* Table */}
      {list.length > 0 && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {pageItems.map(p => (
              <div key={p.id} className={liveSelected.has(p.id) ? undefined : "prow"} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 10, background: liveSelected.has(p.id) ? "rgba(74,127,255,.08)" : "rgba(255,255,255,.03)", border: "1px solid " + (liveSelected.has(p.id) ? "rgba(74,127,255,.4)" : "rgba(255,255,255,.07)") }}>
                <input type="checkbox" checked={liveSelected.has(p.id)} onChange={() => toggleSelect(p.id)}
                  style={{ width: 16, height: 16, accentColor: "#4A7FFF", cursor: "pointer", flexShrink: 0 }} />
                <PrimaryPhoto product={p} alt="" className="sky-li__thumb"
                  fallback={<span className="sky-li__thumb sky-thumb-empty" style={{ width: 44, height: 44, borderRadius: 8, background: "rgba(255,255,255,.08)", flexShrink: 0 }}><EmptyThumbIcon /></span>}
                  style={{ width: 44, height: 44, borderRadius: 8, objectFit: "cover", background: "rgba(255,255,255,.08)", flexShrink: 0 }} />
                <div className="sky-li__body" style={{ flex: 1, minWidth: 0 }}>
                  <div className="sky-li__title sky-li__title--full" style={{ fontSize: 13, color: "#fff" }}>{p.name}</div>
                  {/* ONE secondary line (ellipsis): who, what, the SKU, the dates. */}
                  <div className="sky-li__sub sky-li__sub--full" style={{ fontSize: 11, color: "rgba(255,255,255,.4)", marginTop: 2 }}>
                    {p.brand ? `${p.brand} · ` : ""}{p.category || "—"} · SKU {p.sku || "—"}
                    {" · "}Created {fmtDate(createdAt(p))} · Updated {fmtDate(updatedAt(p))}
                  </div>
                </div>
                <div className="sky-li__end sky-li__end--stack" style={{ textAlign: "right", flexShrink: 0 }}>
                  <div data-status="awaiting" style={{ fontSize: 12, color: "#FBBF24", fontWeight: 700, marginBottom: 4 }}>
                    {needsCost(p) && needsRetail(p) ? "No Cost/Retail" : needsCost(p) ? "No Cost" : "No Retail"}
                  </div>
                  <button onClick={() => openEdit(p)} data-secondary=""
                    style={{ background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 8, padding: "6px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                    Edit Price
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 16 }}>
              <button onClick={() => setPage(Math.max(1, page - 1))} disabled={page === 1}
                style={{ background: page === 1 ? "rgba(255,255,255,.03)" : "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: page === 1 ? "rgba(255,255,255,.3)" : "#fff", padding: "7px 12px", fontSize: 12, cursor: page === 1 ? "default" : "pointer" }}>
                ← Prev
              </button>
              <span style={{ fontSize: 12, color: "rgba(255,255,255,.5)" }}>Page {page} of {totalPages} · {list.length} products</span>
              <button onClick={() => setPage(Math.min(totalPages, page + 1))} disabled={page === totalPages}
                style={{ background: page === totalPages ? "rgba(255,255,255,.03)" : "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: page === totalPages ? "rgba(255,255,255,.3)" : "#fff", padding: "7px 12px", fontSize: 12, cursor: page === totalPages ? "default" : "pointer" }}>
                Next →
              </button>
            </div>
          )}
        </>
      )}

      {/* Quick price-edit modal */}
      {editProduct && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.75)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}
          onClick={() => setEditProduct(null)}><SheetBack onClose={() => setEditProduct(null)} can={!saving} />
          <div style={{ background: "#111", border: "1px solid rgba(255,255,255,.15)", borderRadius: 14, padding: 20, maxWidth: 380, width: "100%" }}
            onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
              {/* Tap the photo to expand it; tap the expanded photo again to close. */}
              <PrimaryPhoto product={editProduct} alt=""
                fallback={<span style={{ width: 48, height: 48, borderRadius: 8, background: "rgba(255,255,255,.08)", flexShrink: 0 }} />}
                onClick={() => editProduct.photoUrl && setPhotoView({ url: editProduct.photoUrl, name: editProduct.name })}
                title={editProduct.photoUrl ? "Tap to expand" : ""}
                style={{ width: 48, height: 48, borderRadius: 8, objectFit: "cover", background: "rgba(255,255,255,.08)", cursor: editProduct.photoUrl ? "zoom-in" : "default", flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{editProduct.name}</div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,.4)" }}>{editProduct.brand ? `${editProduct.brand} · ` : ""}{editProduct.category || "—"}</div>
              </div>
            </div>
            {/* Pricing section — mirrors the product editor's "Pricing (ZAR)"
                block ("Stock Price" / "Retail Price" labels) but shows only the
                field(s) this product is actually missing, so Save & Next stays
                a fast single-field entry when only one price is absent. */}
            <div style={{ fontSize: 12, fontWeight: 600, color: "rgba(255,255,255,.5)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 8 }}>Pricing (ZAR)</div>
            <div className="sg-price" style={{ display: "flex", background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.07)", borderRadius: 10, overflow: "hidden", marginBottom: 14 }}>
              {needsCost(editProduct) && (
                <div style={{ flex: 1, padding: "12px 14px", borderRight: needsRetail(editProduct) ? "1px solid rgba(255,255,255,.06)" : "none" }}>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.45)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>Stock Price</div>
                  <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={costDraft}
                    onChange={e => setCostDraft(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") savePrice(); }}
                    autoFocus={needsCost(editProduct)}
                    style={{ width: "100%", background: "transparent", border: "none", outline: "none", color: "#fff", padding: "8px 14px", fontSize: 17, fontWeight: 500, fontFamily: "inherit", boxSizing: "border-box" }} />
                </div>
              )}
              {needsRetail(editProduct) && (
                <div style={{ flex: 1, padding: "12px 14px" }}>
                  <div style={{ fontSize: 11, color: "rgba(255,255,255,.45)", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 4 }}>Retail Price</div>
                  <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={retailDraft}
                    onChange={e => setRetailDraft(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") savePrice(); }}
                    autoFocus={!needsCost(editProduct)}
                    style={{ width: "100%", background: "transparent", border: "none", outline: "none", color: "#fff", padding: "8px 14px", fontSize: 17, fontWeight: 500, fontFamily: "inherit", boxSizing: "border-box" }} />
                </div>
              )}
            </div>
            <PriceFlag pid={editProduct.id} categoryKey={editProduct.categoryKey} stockPrice={costDraft} retailPrice={retailDraft} />
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={savePrice} disabled={saving}
                style={{ flex: "0 1 170px", marginLeft: "auto", background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 8, padding: "10px", fontSize: 13, fontWeight: 700, cursor: saving ? "default" : "pointer", opacity: saving ? 0.6 : 1 }}>
                {saving ? "Saving…" : "Save & Next"}
              </button>
              <button onClick={() => setEditProduct(null)}
                style={{ marginRight: "auto", background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "rgba(255,255,255,.6)", padding: "10px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Expanded photo overlay — opened by tapping the small photo in the Edit
          Price card. Tapping the expanded photo (or the backdrop / ✕) closes it,
          so the same photo tap toggles it back. Above the modal (zIndex 1100). */}
      {photoView && (
        <div onClick={() => setPhotoView(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.9)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 20 }}><SheetBack onClose={() => setPhotoView(null)} />
          <button onClick={() => setPhotoView(null)} aria-label="Close"
            style={{ position: "absolute", top: 16, right: 16, width: 40, height: 40, borderRadius: 20, background: "rgba(255,255,255,.12)", border: "1px solid rgba(255,255,255,.2)", color: "#fff", fontSize: 20, lineHeight: 1, cursor: "pointer" }}>×</button>
          <img src={photoView.url} alt={photoView.name || ""}
            title="Tap to close"
            style={{ maxWidth: "100%", maxHeight: "82vh", objectFit: "contain", borderRadius: 10, boxShadow: "0 12px 24px -6px rgba(0,0,0,.9)", cursor: "zoom-out" }} />
          {photoView.name && (
            <div style={{ marginTop: 14, color: "#fff", fontSize: 14, fontWeight: 600, textAlign: "center", maxWidth: 520 }}>{photoView.name}</div>
          )}
        </div>
      )}

      {/* Bulk-fill preview — the operator confirms EXACTLY this plan or nothing */}
      {bulkPreviewOpen && (
        <BulkPricePreview
          title="Fill missing prices"
          subtitle={[bulkStock.trim() && `Stock R${bulkStock.trim()}`, bulkRetail.trim() && `Retail R${bulkRetail.trim()}`].filter(Boolean).join(" · ")}
          plan={bulkPlan?.ok ? bulkPlan : null}
          overwrite={bulkOverwrite}
          onOverwriteChange={setBulkOverwrite}
          busy={bulkBusy}
          confirmLabel="Apply"
          onConfirm={applyBulkFill}
          onCancel={() => setBulkPreviewOpen(false)}
        />
      )}
    </div>
  );
}

// Shared size→quantity entry grid — used by BOTH the Add-Product "Opening stock"
// and the product-detail "Receive stock" blocks (identical layout, previously
// copy-pasted). `sizes` is the already-filtered list; values/onChange bind to the
// caller's qty state.
function SizeQtyGrid({ sizes, values, onChange }) {
  return (
    <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(64px, 1fr))", gap:10 }}>
      {sizes.map(s => (
        <div key={s} style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:2 }}>
          <div style={{ fontSize:13, fontWeight:700, color:"#6A9FFF" }}><SizeTag size={s} /></div>
          <div style={{ color:"rgba(120,150,255,.5)", fontSize:14, lineHeight:1 }}>↓</div>
          <input type="number" inputMode="numeric" min="0" placeholder="0"
            value={values[s] ?? ""}
            onChange={e => onChange(s, e.target.value)}
            style={{ ...inputStyle, width:"100%", boxSizing:"border-box", textAlign:"center", padding:"8px 4px" }} />
        </div>
      ))}
    </div>
  );
}

export function AdminView({ products, orders, onExit }) {
  // Concrete (second Shopify store): the All products marking list and the
  // Brand Check queue. Brand Check is Junid or a stockRole admin only.
  const { user: adminUser, permRecord: adminPerm } = usePermissions();
  const canBrandCheck = canVerifyBrand(adminUser, adminPerm);
  // The Brand Check TAB is hidden (temporaryCards.js) — canBrandCheck still
  // gates verify on All products.
  const showBrandCheck = BRAND_CHECK_TAB && canBrandCheck;
  const brandCheckCount = useBrandCheckCount(products, showBrandCheck);
  const concreteLive = useConcreteLiveSet(!!adminUser);
  // The AI features (Claude name-cleanup, Gemini/OpenAI photo generation,
  // pickup-board voice) moved to the super-admin-only AI Studio view — this
  // view is pure product management now (products + category sorting).
  // ── Add Product form state (collapsible at top of list) ─────────────────
  const [showAdd, setShowAdd] = useKept("AdminView.showAdd", false);   // open when left: open again on Back, at its first step (what was typed is not kept, as before)
useOpenAtTop(showAdd);
  // ── TAXONOMY REBUILD (2026-07-26) ───────────────────────────────────────
  // `categoryKey` is now the ONE product-type control: it replaced both the
  // dead "Category…" text dropdown and the four-chip Product Type row, which
  // were two spellings of the same concept. It selects a registry entry, and
  // that entry supplies BOTH the size breakdown to render AND — via legacyFor()
  // — the legacy category / subcategory / productType written on save, so a
  // product created here is indistinguishable to the refill sweep, Display
  // Checks and POS from one created by the old form. NOTHING is selected by
  // default and a save without one is refused.
  //
  // `sizes` is no longer picked by hand: it IS the set of sizes with a quantity
  // box, i.e. the whole size list of the chosen category. Opening stock is a
  // required, always-visible section now, so "which sizes does it come in" and
  // "how many of each did we receive" are one question, not two.
  //
  // POS Phase 2: stockPrice / retailPrice / hasShoeBoxOption. Prices are raw
  // <input type="number"> strings here and parsed on save — an empty field
  // round-trips to "not set" instead of 0. `shoeboxTouched` tracks a manual
  // toggle; once true we stop auto-syncing it from the category.
  // Guided photos: photoSourceBlob is the ≤2400px AI source copy of the
  // product photo — for footwear ONE photo of the shoe with its box (3 Oct).
  // See photoGuides.js and handleGuidedPhoto below.
  // sku + barcode are NOT in form state — they auto-generate at save time via
  // reserveNextSkuAndBarcode() so the sequence stays tight and gap-free.
  const [form, setForm] = useState({ name:"", categoryKey:"", sizeRun:[], photo:"", photoUrl:null, photoBlob:null, photoSourceBlob:null, photoMasterFile:null, hubs:["hub1"], stockPrice:"", retailPrice:"", hasShoeBoxOption:true, printedBarcode:null, printedBarcodeAuto:false });
  const [shoeboxTouched, setShoeboxTouched] = useState(false);
  // ── STYLE CODE INTAKE (step 1) ──────────────────────────────────────────
  // While null, "Add Product" shows the style-code gate instead of the create
  // form. The form only opens once a code has been entered AND a human has
  // either confirmed the fetched identity or chosen to enter it themselves.
  // Holds { styleCode, styleCodeNormalised, styleCodeSource, styleCodeFetchedAt,
  //         labelPhoto, suggestedName, suggestedBrand, suggestedImageUrl, model }.
  const [intake, setIntake] = useState(null);
  // ── STEP 0: WHAT ARE YOU ADDING? ────────────────────────────────────────
  // The gate used to run before this was asked, so a belt, a watch or a perfume
  // could not be created at all — the operator was asked for a manufacturer
  // style code those products have never had. Category first; only an ENFORCED
  // category then sees the gate.
  const [categoryChosen, setCategoryChosen] = useState(false);
  // The enforced set is DATA, read live from /config/styleCode, so widening the
  // net is a console edit. Fails open — see useStyleCodeConfig.
  const styleCodeConfig = useStyleCodeConfig();
  // Exemption counts, split by reason. Memoised off the products array the view
  // already holds — no extra read.
  const styleCodeStats = useMemo(() => styleCodeProgress(products), [products]);
  // Opening stock — REQUIRED and always visible (no longer collapsible). An
  // explicit 0 per size is allowed so nothing forces a fake number, but the
  // section cannot be skipped: a destination must be picked before saving.
  const [recvQtys, setRecvQtys] = useState({}); // { size: "n" }
  const [recvLoc, setRecvLoc] = useState(""); // destination — NO default; admin must pick each save
  // Set true by a blocked save attempt so required fields paint their error
  // state only AFTER the operator has tried, never on an untouched form.
  const [saveAttempted, setSaveAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  useInnerBack(showAdd ? () => setShowAdd(false) : null, "Products", { can: !saving }); // Back closes the form first; what is typed stays in it
  // After a save with opening stock, surface the inline Print-barcodes sheet for the
  // sizes just received (count defaults to units added). Lives at the view level so
  // it survives the New Product form unmounting on save.
  const [lastReceived, setLastReceived] = useState(null); // { productId, productName, items:[{size,added}] }
  const [printOpen, setPrintOpen] = useState(false);
  // Initial Distribution Wizard: set to the just-saved product when opening
  // stock landed at Central. Wizard shows first; the print sheet follows on close.
  const [distribProduct, setDistribProduct] = useState(null);
  // Whether the product now in the wizard uses the barcode printed on its own
  // box. Held separately because the code deliberately does NOT live on the
  // record object here — it is committed with the index rows, not with the
  // product — and the wizard's close handler must still know not to offer a
  // label. (CodeRabbit, PR #340.)
  const [distribUsesPrintedBarcode, setDistribUsesPrintedBarcode] = useState(false);
  const recvRegistry = useLocations();
  // ── EVERY LOCATION, for the duplicate panel's unit counts ─────────────────
  // "How many are on hand" is the number that tells a live record from an
  // abandoned twin, so it is summed over the WHOLE network — no exclusions.
  // (Total Stock's EXCLUDED_LOCATIONS exist to shape a reorder figure; this is
  // a recognition figure and a unit sitting at Pine is still a unit that exists.)
  // A RETIRED LOCATION IS NOT DROPPED. Filtering on `active !== false` saved a
  // read and produced a confident wrong number: a twin whose units all sit at a
  // retired location summed to 0, and the confirm then said "already exists as X
  // with 0 units" — which reads as "dead record, safe to replace" and pushes the
  // operator into making the duplicate. Units at a retired location are still
  // units that exist. (Adversarial delta review, PR #594.)
  const dupLocationIds = useMemo(
    () => Object.keys(recvRegistry || {}).sort(),
    [recvRegistry],
  );
  // ── THE HANDOFF INTO AN EXISTING PRODUCT ─────────────────────────────────
  // Picking a suggestion CREATES NOTHING. It carries the destination, the sizes
  // and the quantities already typed into the receive-stock section of that
  // product's own page — the same path a re-order has always used. Held here
  // rather than in the URL because it is a one-shot handoff, not a place.
  const [receivePrefill, setReceivePrefill] = useState(null); // { productId, loc, qtys }
  const fileInputRef = useRef(null);
  // ── List search + type filter ───────────────────────────────────────────
  const [productSearch, setProductSearch] = useKept("AdminView.productSearch", "");
  // Admin product list is split by top-level CATEGORY so every real category
  // (Footwear / Clothing / Accessories / Perfume, plus an Uncategorized catch-all)
  // is reachable — not just sneakers/clothing. Driven off topCategory (the real
  // `category` field), so a future 5th category surfaces automatically. Defaults
  // to Footwear.
  const [typeFilter, setTypeFilter] = useKept("AdminView.typeFilter", "Footwear");
  // Admin section: the product list vs the AI name-cleanup review screen.
  // Persist the active admin tab so a refresh keeps you on the same page (role is
  // already persisted via localStorage; this keeps the section too).
  const [adminSection, setAdminSection] = useKept("AdminView.adminSection", () => {
    try { return localStorage.getItem("marathon_admin_section") || "products"; } catch { return "products"; }
  });
  useEffect(() => { try { localStorage.setItem("marathon_admin_section", adminSection); } catch { /* storage off */ } }, [adminSection]);
useOpenAtTop(adminSection);
  // The AI review tabs moved to AI Studio — bounce any persisted AI section
  // (pre-move localStorage) back to Products, for everyone.
  useEffect(() => {
    if (adminSection === "review-names" || adminSection === "review-photos") setAdminSection("products");
  }, [adminSection]);
  const pendingCategoryCount = useMemo(() => (products || []).filter(p => p && (p.subcategory === UNCATEGORIZED || topCategory(p) === UNCATEGORIZED_TOP)).length, [products]);
  const missingPriceCount = useMemo(() => (products || []).filter(p => p && (p.retailPrice == null || p.retailPrice === "" || p.retailPrice === 0)).length, [products]);
  // New-taxonomy backlog: products with no categoryKey, excluding legacy sneakers
  // (auto-assigned by predicate). Badges the Assign Categories tab.
  const assignCategoryCount = useMemo(() => (products || []).filter(needsAssignment).length, [products]);
  // ── Detail routing (hash-driven) — #product/{id} opens the detail page,
  //    Back (sky/wayBack.js) closes it. ──
  const detailId = parseProductHash(useAddress());
  useOpenAtTop(detailId);
  // Insights log → fuels the detail page's "Last sold X · N orders all-time"
  // context line. orders[] alone isn't enough — it's daily-counter-ephemeral
  // (see project-insights-past-days-pattern memory).
  //
  // All-time, from the rollup: the line is a count and a most-recent timestamp
  // over every event this product has, so the window cannot be narrowed. The
  // 35.99 MB whole-node read it used to make can.
  const adminSaDay = useSaDayTick();
  const adminAuthReady = useAuthReady();
  const { log: insightsLog } = useInsightsWindow({
    startIso: ALL_TIME_START,
    endIso: ALL_TIME_END,
    allTime: true,
    enabled: adminAuthReady,
    saDay: adminSaDay,
  });
  // Desktop workspace gate (≥1024px). Mobile keeps the single column.
  const isWide = !useIsNarrow(1024);

  // ── The category registry (LIVE from /settings/productTaxonomy) ───────────
  // Replaces the old `product_categories` node, which never worked: it has no
  // entry in the live RTDB rules, so every "＋ Add new category…" push was
  // silently denied and the node is empty to this day. The registry read is
  // live, so a category added in the console appears here without a deploy.
  const { registry: taxonomy, source: taxonomySource } = useTaxonomy();
  // The chosen category's registry record — drives the size grid, the one-size
  // branch, the hub rules and the legacy derivation on save.
  // ASSIGNABLE, not merely resolvable. catByKey still returns a retired or
  // misconfigured category, so gating the form on its mere existence would let
  // an operator fill everything in and only discover the problem at save — and
  // the size grid would render off a category that cannot be used. legacyFor
  // already refuses these; this makes the FORM agree, so the refusal is visible
  // at the point of choosing rather than at the end. (CodeRabbit, PR #280.)
  const selectedCat = useMemo(
    () => (isAssignable(taxonomy, form.categoryKey) ? catByKey(taxonomy, form.categoryKey) : null),
    [taxonomy, form.categoryKey],
  );
  // Run-aware: the grid resolves through the category's sizeRunKey (live run →
  // seeded run → the category's own literal sizes), so a size added to a run in
  // the Taxonomy tab appears here immediately — no code change, no deploy.
  const formSizes = useMemo(() => (selectedCat ? sizesForCat(taxonomy, selectedCat) : []), [taxonomy, selectedCat]);
  const formOneSize = !!selectedCat && isOneSize(selectedCat);
  // Legacy values this category will write. Derived here (not at save time) so
  // the form can apply the SAME hub / shoebox rules the old productType chips
  // applied, from the same single source of truth.
  const formLegacy = useMemo(() => legacyFor(taxonomy, form.categoryKey), [taxonomy, form.categoryKey]);
  const formIsClothing = formLegacy?.productType === "clothing";
  // ── IS THIS A PERFUME? ────────────────────────────────────────────────────
  // Answered from the LEGACY TRIPLE the chosen category will write, through the
  // shared classifier — the same `category` field every automation reads, and
  // the same test the Display Checks trigger uses. Not the category key, not
  // the label: both are console-editable presentation, and a rename must never
  // change whether a product's barcode is captured or minted.
  const formIsPerfume = isPerfume(formLegacy);
  // A perfume whose barcode will not read falls back to the ordinary minted
  // shop code — but only by an explicit tap, which also clears any half-captured
  // code so the two answers can never both be live.
  const useAutoBarcode = () => setForm((f) => ({
    ...f, printedBarcode: null, printedBarcodeAuto: !f.printedBarcodeAuto,
  }));

  // ── ONE TAP IS ONE PRODUCT ────────────────────────────────────────────────
  // The Save button only disables on `saving`, and `saving` is not set until
  // AFTER the duplicate gate has awaited its per-location stock reads. That
  // await is real network I/O on shop-floor wifi, and through all of it the
  // button stayed live: two taps ran two addProduct calls, both read the same
  // still-unset gate, both raised a confirm, and an operator who
  // answered both created TWO products for one code — precisely the failure
  // this whole feature exists to prevent, produced by its own gate.
  //
  // A REF, NOT STATE. State updates are asynchronous; the second tap arrives
  // before any re-render, so a state flag would still be false when it reads it.
  // (Sonnet architect review, PR #594.)
  // The ref keeps the guard STABLE across renders while still calling the
  // CURRENT handler. A guard rebuilt every render holds a fresh, unlocked flag
  // and therefore locks nothing at all.
  //
  // NOT useMemo. React documents useMemo as a performance hint it MAY discard
  // and recompute — and a discarded memo hands back a brand-new, unlocked guard,
  // which is precisely the failure this guard exists to prevent. A ref is the
  // only thing React promises to keep. (Adversarial delta review, PR #594.)
  const addProductRef = useRef();
  const addProductGuard = useRef(null);
  if (!addProductGuard.current) addProductGuard.current = onceAtATime((...a) => addProductRef.current(...a));
  // The form, emptied for the next product. One function: the save below and
  // the hand-off to the outbox must leave the form in the very same state.
  const resetAddProductForm = () => {
    // Any photo still being prepared belongs to the product just saved.
    photoPrepSeq.current.photo += 1;
    setForm({ name:"", categoryKey:"", sizeRun:[], photo:"", photoUrl:null, photoBlob:null, photoSourceBlob:null, photoMasterFile:null, hubs:["hub1"], stockPrice:"", retailPrice:"", hasShoeBoxOption:true, printedBarcode:null, printedBarcodeAuto:false });
    setShoeboxTouched(false);
    setRecvQtys({});
    setSaveAttempted(false);
    setIntake(null);
    setCategoryChosen(false); // next Add Product starts at "what is it?" again
    // Keep the receiving location — an admin loading a delivery adds several
    // products into the SAME location in a row; re-picking it each time was
    // pure friction and a mis-pick risk.
    setShowAdd(false);
  };
  // Drafts THIS screen handed to the outbox (so their stock follow-up is
  // offered here, once, the way the old save offered it).
  const acceptedDraftKeys = useRef(new Set());
  useEffect(() => { startProductOutbox(); }, []);
  // ── NEVER RELOADED MID-FORM (S25-FASTSAVE) ───────────────────────────────
  // The app now takes a new build by itself at a quiet moment. A half-typed
  // product, a photo taken but not saved, a save running the old way, or the
  // distribute / print-labels step after a save is never that moment.
  const addFormTyped = showAdd && !!(String(form.name || "").trim() || form.photoBlob || form.photoUrl
    || Object.values(recvQtys || {}).some((q) => String(q ?? "").trim()));
  const addFormBusy = addFormTyped || saving || !!distribProduct || printOpen;
  useEffect(() => { setUpdateBusy("add-product-form", addFormBusy); }, [addFormBusy]);
  useEffect(() => () => setUpdateBusy("add-product-form", false), []);
  // A refused draft goes back into the form with every field it had.
  const fixDraft = (key) => {
    // The form may hold ANOTHER product, half typed and saved nowhere: ask
    // before putting this one over it. Cancel changes nothing — the rejected
    // draft stays in the list (CodeRabbit, #1055).
    const typing = showAdd && (String(form.name || "").trim() || form.photoBlob || form.photoUrl || Object.values(recvQtys || {}).some((q) => String(q ?? "").trim()));
    if (typing && !window.confirm("The form has a product you have not saved yet.\n\nPut this one in the form instead? What is typed there now will be lost.")) return;
    const d = productOutbox.takeBack(key);
    if (!d || !d.extras) return;
    const f = { ...d.extras.form };
    // A preview made in an earlier visit points at nothing now: make it again.
    if (f.photoBlob && (!f.photoUrl || /^blob:/.test(f.photoUrl))) { try { f.photoUrl = URL.createObjectURL(f.photoBlob); } catch { f.photoUrl = null; } }
    photoPrepSeq.current.photo += 1;
    setForm(f);
    setRecvQtys(d.extras.recvQtys || {});
    if (d.extras.recvLoc) setRecvLoc(d.extras.recvLoc);
    setIntake(d.extras.intake || null);
    setSaveAttempted(false);
    setCategoryChosen(true);
    setShowAdd(true);
    try { window.scrollTo({ top: 0 }); } catch { /* no window */ }
  };
  // Stock that arrived with a new product: the same two follow-ups the old
  // save opened (distribute from Central; print labels), from the saved row.
  const openReceivedFollowUp = async (d) => {
    const r = d && d.result;
    if (!r || !r.received || !r.received.length) return;
    const product = products.find((x) => x.id === r.productId) || { id: r.productId, name: r.name, sizes: r.sizes, photoUrl: null };
    setLastReceived({ productId: r.productId, productName: r.name, photoUrl: product.photoUrl ?? null, items: r.received });
    setDistribUsesPrintedBarcode(!!r.printedBarcode);
    // S67 (Junid, 11 Dec 2026): a sneaker or clothing item is distributed by
    // the intake pop-up — never the old wizard. A product not yet in the list
    // is asked its kind with two tiny keyed reads.
    let kind = { category: product.category, productType: product.productType };
    if (r.recvLoc === "central" && kind.category == null && kind.productType == null) {
      try {
        const [c, t] = await Promise.all([get(ref(database, `products/${r.productId}/category`)), get(ref(database, `products/${r.productId}/productType`))]);
        kind = { category: c.val(), productType: t.val() };
      } catch { /* unknown kind: the wizard, as before */ }
    }
    // S69 (Junid 11 Dec 12:36): a sneaker or clothing item never gets the old
    // Initial Distribution wizard — the intake pop-up instead (the save trigger
    // for a new product, the restock call for an existing one). Other kinds keep it.
    if (r.recvLoc === "central" && intakeDistributes(kind)) requestIntakePopup({ id: r.productId, ...kind });
    if (r.recvLoc === "central" && !intakeDistributes(kind)) setDistribProduct(product);
    else if (!r.printedBarcode) setPrintOpen(true);
  };
  const openReceivedRef = useRef(openReceivedFollowUp);
  useLayoutEffect(() => { openReceivedRef.current = openReceivedFollowUp; });
  // …and opened by itself, as before, when the product lands while nobody is
  // in the middle of adding the next one.
  const formBusyRef = useRef(false);
  useLayoutEffect(() => { formBusyRef.current = showAdd || !!distribProduct || printOpen; });
  useEffect(() => productOutbox.subscribe(() => {
    for (const d of productOutbox.getSnapshot()) {
      if (!d.result || !acceptedDraftKeys.current.has(d.key)) continue;
      acceptedDraftKeys.current.delete(d.key);
      if (!formBusyRef.current && d.result.received && d.result.received.length) openReceivedRef.current(d);
    }
  }), []);
  const fixDraftRef = useRef(fixDraft);
  useLayoutEffect(() => { fixDraftRef.current = fixDraft; });
  const onFixDraft = useCallback((key) => fixDraftRef.current(key), []);
  const onDraftReceived = useCallback((d) => openReceivedRef.current(d), []);

  const addProduct = addProductGuard.current;
  const addProductOnce = async () => {
    setSaveAttempted(true);
    // Category is REQUIRED — and it must resolve to a real registry entry with a
    // legacy derivation. Without it we cannot write the legacy fields, and a
    // product missing those would fall out of the refill sweep, Display Checks
    // and POS browse. Refuse rather than half-type it.
    if (!form.name.trim() || !form.categoryKey || !selectedCat || !formLegacy) return;
    if (!formSizes.length) return;
    if (form.categoryKey === "fitted-caps" && !fittedCapSizesValid(formSizes)) { alert("A fitted cap is saved with sizes 55 to 63 only."); return; }
    // ── A CAP, BEANIE OR BUCKET HAT IS CAPS & BEANIES, ONE SIZE (Junid, 20 Nov
    // 2026 — utils/headwearCategory.js). From another one-size category the
    // builder re-files it silently (same "_" size, nothing typed is lost).
    // From a SIZED category the typed quantities are keyed by sizes the product
    // will not have, so the form offers to switch to Caps & Beanies and asks
    // for the one quantity again rather than guess which size's number to
    // keep. Cancel keeps the chosen category (a name the rule misreads must
    // never block a save).
    {
      const fixKey = headwearCategoryKeyFor(form.name, form.categoryKey);
      if (fixKey && !formOneSize && isAssignable(taxonomy, fixKey)
          && window.confirm("Caps, beanies and bucket hats are Caps & Beanies, one size. Switch the category to Caps & Beanies? (You will enter the quantity once more.)\n\nCancel keeps the category you picked.")) {
        selectCategory(fixKey);
        return;
      }
    }
    // Opening stock is required as a SECTION: the destination must be picked.
    // The quantities themselves are not — an explicit 0 everywhere is a valid
    // answer ("received nothing yet"), it just writes no movements.
    if (!recvLoc) { alert("Pick the location this stock is being received into before saving."); return; }
    // Perfume: the barcode question must be ANSWERED, one way or the other.
    // Either the printed code was captured or the operator deliberately chose a
    // shop-generated one. Falling through silently would mint a code for a box
    // that already carries one — the exact waste this step exists to stop.
    if (formIsPerfume && !form.printedBarcode && !form.printedBarcodeAuto) {
      alert("Photograph the barcode printed on the box — or tap “generate a shop barcode instead” if it will not read.");
      return;
    }
    // ── GUIDED PHOTOS: footwear needs its one photo (the shoe with its box) ──
    // The same rule the form's Save button applies (missingPhotoSteps, pure, in
    // photoGuides.js), re-checked here because this handler is the gate and the
    // button is only its visible half. Clothing's garment step is optional and
    // every other category has no guide, so neither can be stopped here.
    const photoGuide = guideFor({ categoryKey: form.categoryKey, isClothing: formIsClothing });
    const photoMissing = missingPhotoSteps(photoGuide, form);
    if (photoMissing.length) {
      alert(`Before saving: take the ${photoMissing.map((st) => st.title.toLowerCase()).join(" and ")}.`);
      return;
    }
    // ── A SECOND RECORD FOR A CODE WE ALREADY HOLD IS A DELIBERATE ACT ──────
    // Re-derived HERE, from the name actually being saved, rather than read off
    // the panel: the panel's view is debounced and can be a keystroke behind,
    // and a gate that can be outrun by typing quickly is not a gate. Pure and in
    // memory against the catalogue this view already holds — no read.
    //
    // EXACT CODE MATCHES ONLY. A fuzzy name overlap gets the panel and nothing
    // else; a dialog in front of a guess is how the operator learns to dismiss
    // dialogs, including the one that mattered.
    // EVERY ATTEMPT CONFIRMS. There was a "already confirmed for this name"
    // flag; it was worse than useless. Cleared only on success, it stayed set
    // after a failed save — and the product record is written EARLY, so a later
    // step throwing (a rejected attachPrintedBarcode, say) left the form open,
    // the name unchanged and the flag standing. The obvious retry then sailed
    // past this gate and created a SECOND product with no dialog and no
    // /insights_log row: the duplicate that actually landed was the one with no
    // audit trail. Cleared on every exit instead, it could never be observed at
    // all — set and cleared inside one call.
    //
    // So there is no flag. Creating a twin asks, every time, because each
    // attempt to create one is its own deliberate act.
    //
    // BE HONEST ABOUT WHAT THE RETRY DIALOG BUYS. On that post-write path the
    // twin exists but its stock movements have not run, so the count read back
    // is a truthful 0 — and the dialog says "already exists as X with 0 units",
    // which duplicateGate's own header calls the sentence that pushes an
    // operator TOWARD the duplicate. The number is honest and the ask is right;
    // it simply does not argue the case on that one path. What the removal
    // actually fixes is the silent create with NO dialog and NO /insights_log
    // row — the duplicate that landed with no audit trail at all.
    // (Adversarial delta review, PR #594.)
    const exactDupes = exactRowsOf(rankCandidates(form.name, products));
    if (exactDupes.length) {
      // Unit counts for the sentence. gatherExactTotals holds BOTH unknown
      // rules — an empty location set is not read at all, and a failed read is
      // null — so neither can degrade into a confident "0 units".
      const totalsById = await gatherExactTotals(exactDupes, dupLocationIds, productTotals);
      if (!window.confirm(createAnywayPrompt(form.name, exactDupes, totalsById))) return;
      // The decision itself is the record. /insights_log is the append-only feed
      // this app already keeps; nothing new is invented for it, and consumers
      // filter on `action`, so an action they do not know is one they ignore.
      logInsight({
        // ISO, NOT MILLISECONDS — matching every other row in this node. It is
        // still server time (serverNowIso is serverNowMs formatted), so the
        // no-Date.now rule holds; a lone numeric timestamp in a node whose
        // readers sort and compare ISO strings is a schema divergence waiting to
        // be tripped over. (Fable spec review, PR #594.)
        timestamp: serverNowIso(),
        action: "duplicate_created_despite_match",
        productId: null,
        productName: form.name.trim(),
        productCategory: formLegacy?.category || "",
        productType: formLegacy?.productType || "",
        matchedProductIds: exactDupes.map((r) => r.product.id),
        matchedProductNames: exactDupes.map((r) => r.product.name || ""),
        matchedUnits: exactDupes.map((r) => {
          const t = totalsById[r.product.id];
          return t && Number.isFinite(t.total) ? t.total : null;
        }),
        by: auth.currentUser?.uid ?? null,
      });
    }
    // ── THE SERVER FINISHES IT (Junid, 1 Dec 2026) ─────────────────────────
    // With the switch on, the product is handed to the outbox — kept on this
    // device, sent to the createProduct function in the background, retried
    // until it lands — and the form is free NOW. Everything above (the
    // checks, the duplicate question) has already run exactly as before. With
    // the switch off, or when the function is not there, the save below runs
    // unchanged. See src/createProduct/.
    if (serverCreateProductOn()) {
      const accepted = acceptProductDraft({ form, recvQtys, recvLoc, intake, needsSources: photoGuide?.kind === "footwear" });
      if (!accepted.ok) { alert(accepted.message); return; }
      acceptedDraftKeys.current.add(accepted.key);
      resetAddProductForm();
      return;
    }
    setSaving(true);
    try {
      const id = "p" + serverNowMs();
      let photoUrl = form.photoUrl; // may be null or a preview data-URL

      // THE MASTER (photoMaster.js): the camera file at full resolution, beside
      // the display copy below. Started first so it uploads alongside it;
      // best-effort — a failed master never blocks a sale-floor save (the
      // product then stays in the Photo Replacement queue, which retakes it).
      const masterUpload = (form.photoBlob && form.photoMasterFile)
        ? uploadPhotoMasterBestEffort(id, form.photoMasterFile, { by: auth.currentUser?.uid ?? null })
        : null;
      if (form.photoBlob) {
        // Upload compressed image to Firebase Storage; store only the HTTPS URL in RTDB.
        const sRef = storageRef(storage, productPhotoObjectPath(id));
        // Bounded cache (NOT immutable): products/{id}/photo.jpg is overwritten
        // in place when the photo is re-shot, so cap staleness at 7 days.
        await uploadBytes(sRef, form.photoBlob, { contentType: "image/jpeg", cacheControl: "public, max-age=604800" });
        photoUrl = await getDownloadURL(sRef);
        // The offline-mirror thumbnail, written the instant the photo exists —
        // otherwise this product is a blank square on every offline till until
        // somebody re-runs the POS repo's generate.mjs by hand. Best-effort by
        // contract: writeProductThumb never throws, so the product still saves
        // if the encode or the write fails.
        await writeProductThumb(id, form.photoBlob, { upload: uploadThumbObject, remove: removeThumbObject });
      }

      // ── THE AI SOURCE COPIES (guided product photos, 2026-10-02) ──────────
      // photo.jpg above is the 800px app copy and stays exactly what it was.
      // These are the high-resolution originals (≤2400px, q0.9) the AI Studio
      // pipeline works from, at deterministic paths beside it:
      //   • source_photo.jpg → photoSourceUrl — for footwear the ONE photo of
      //     the shoe WITH its box (3 Oct); the New Arrivals generator takes both
      //     from it. A separate box photo is only ever added from the product
      //     page (uploadBoxPhoto → photoBoxUrl).
      // Uploaded BEFORE the record write so all of it lands in the ONE set()
      // below — no follow-up update that could fail and leave a shoe without
      // the box its own form refused to save without. Bounded cache (NOT
      // immutable): both paths are reused when a photo is replaced.
      //
      // Footwear: these are required, so a failed upload fails the save (no
      // record has been written yet — a retry creates nothing twice).
      // Clothing: the photo is optional, so its source copy is best-effort.
      const needsSources = photoGuide?.kind === "footwear";
      let photoSourceUrl = null;
      if (form.photoBlob && form.photoSourceBlob) {
        try {
          const srcRef = storageRef(storage, `products/${id}/source_photo.jpg`);
          // no-cache: these paths are reused, and a stale cached copy would be fed to the photo pipeline.
          await uploadBytes(srcRef, form.photoSourceBlob, { contentType: "image/jpeg", cacheControl: "no-cache" });
          photoSourceUrl = await getDownloadURL(srcRef);
        } catch (srcErr) {
          if (needsSources) throw srcErr;
          console.warn("source photo upload failed (product save continues):", srcErr);
        }
      }

      // ── LABEL PHOTO ─────────────────────────────────────────────────────
      // The evidence behind the style code: the actual photo of the actual
      // tongue label. Stored under products/ because that is the only Storage
      // prefix staff may write to (storage.rules has no catch-all), keyed by the
      // code so it is findable from the code alone. Best-effort — a failed
      // upload must never block the product, the code is what matters.
      let labelPhotoUrl = null;
      if (intake && intake.labelPhoto && intake.labelPhoto.blob) {
        try {
          const lRef = storageRef(storage, `products/_intake/${intake.styleCodeNormalised}/${id}.jpg`);
          await uploadBytes(lRef, intake.labelPhoto.blob, {
            contentType: "image/jpeg",
            // The evidence for a code never changes once taken — cache hard.
            cacheControl: "public, max-age=31536000, immutable",
          });
          labelPhotoUrl = await getDownloadURL(lRef);
        } catch (labelErr) {
          console.warn("label photo upload failed (product save continues):", labelErr);
        }
      }

      // ── THE RECORD — legacy derivation lives in buildNewProduct (pure, and
      //    tested against the signed-off table in newProductRecord.test.js).
      //    The chosen category supplies category / subcategory / productType so
      //    the refill sweep, Display Checks and POS treat this product exactly
      //    as they treat one made by the old form. Brand stays auto-parsed from
      //    the name by the shared classifier, as before.
      // Dominant colours off the product photo — the shoe's own palette, used
      // to ORDER sibling-colourway candidate lists (never to select). Best-
      // effort and browser-only; a failed extraction stores nothing.
      let dominantColours = null;
      if (form.photoBlob) {
        try { dominantColours = await extractDominantColours(form.photoBlob); } catch { dominantColours = null; }
      }

      const newProduct = buildNewProduct(taxonomy, form, {
        id,
        photoUrl: photoUrl ?? null,
        ...(({ brand, flag, source }) => ({ brand, brandFlag: flag, brandSource: source }))(brandInfo(form.name)),
        // The style code carried through from the gate. Absent for any product
        // added without one — the field is omitted, never nulled.
        styleCode: intake ? intake.styleCode : null,
        // Everything else the tongue label printed (colourway line, UPC, model
        // name) — evidence fields, omitted when the label printed none. The
        // UPC is NON-AUTHORITATIVE: this stock reuses one UPC across sizes.
        labelColorway: intake ? intake.labelColorway : null,
        labelUpc: intake ? intake.labelUpc : null,
        labelModelName: intake ? intake.labelModelName : null,
        // The manufacturer's own printed code, when one was captured (perfume).
        // Re-validated inside buildNewProduct; omitted, never nulled.
        printedBarcode: form.printedBarcode || null,
        dominantColours,
        // The bypass, when one was used. buildNewProduct refuses to record an
        // exemption with no reason — a bypass with no reason is a gap.
        exempt: intake ? intake.exempt : null,
        // A real photo uploaded with the product stamps the upload time (drives
        // the AI Photo Studio "Recent" view; legacy products fall back to the
        // id-encoded creation time).
        photoUploaded: !!form.photoBlob,
        photoUpdatedAt: form.photoBlob ? serverNowMs() : null,
      });
      // Category vanished mid-save (retired in the console between opening the
      // form and pressing save) — refuse rather than write a product with no
      // legacy fields, which would silently drop out of every automation.
      if (!newProduct) throw operatorError("That category is no longer available. Pick a category again.");
      const sizes = newProduct.sizes;
      // ── THE PRINTED CODE LEAVES THE INITIAL WRITE ─────────────────────────
      // buildNewProduct is still the GATE — it is what refuses a code on a
      // non-perfume category and re-validates the check digit — but the value
      // it produced is lifted out of the product's own set() and committed
      // later, in the SAME atomic multi-path update as the /barcodes rows.
      // Writing it here would mean the record could claim a code whose
      // registration then failed, which previously needed a compensating
      // removal that could itself fail. Now the database enforces it: either
      // the code resolves AND the record names it, or neither happened.
      // (CodeRabbit, PR #340.)
      const printedCode = newProduct.printedBarcode || null;
      delete newProduct.printedBarcode;
      // MERGE NOTE (2026-07-30): prices and the shoebox flag moved INTO
      // buildNewProduct during the form rewrite — main's inline copies of those
      // are intentionally not carried over here, they would be duplicates. The
      // createdBy stamp below is genuinely new and is preserved verbatim.
      //
      // ATTRIBUTION (createdBy, #283): who + which device saved this product. Store
      // the OPAQUE uid only — NOT the email: /products is readable by every signed-in
      // staff member, so an email on every record would broadcast staff identity
      // and duplicate PII catalogue-wide. The uid resolves to a name via the
      // admin-gated /users/{uid} record at display time. deviceId is a persistent
      // per-browser id (the store-app has no server device identity), so the same
      // tablet is recognizable even under a shared PIN login. Purely additive,
      // written once at creation; NEVER gates the save (every field tolerates
      // null: signed-out/anon → null uid, private-mode browser → null deviceId).
      // Products created before this ship carry no createdBy — readers treat it
      // as unknown.
      newProduct.createdBy = {
        uid: auth.currentUser?.uid ?? null,
        deviceId: getDeviceId(),
        at: serverNowMs(),
      };
      // NEW ARRIVALS MARKER: this record came through the upload form, so it
      // belongs in the New Arrivals card. Additive; newArrivalsEnqueue (the
      // onValueCreated trigger) turns it into the queue entry — the client
      // never writes /new_arrivals itself, so no rule is involved.
      newProduct.newArrivalAt = serverNowMs();
      // CONCRETE: the upload form no longer marks anything (Junid, 20 Nov
      // 2026) — staff add products exactly as before; Junid marks
      // Concrete-only products on the Concrete Products card.
      // The AI source copies uploaded above. Set only when present — the
      // record never carries a null for a photo it was not given.
      if (photoSourceUrl) newProduct.photoSourceUrl = photoSourceUrl;
      // The full-resolution master of THIS photo (forUrl ties it to photoUrl).
      const master = masterUpload ? await masterUpload : null;
      if (master && photoUrl && /^https:/.test(photoUrl)) newProduct.photoMaster = master.record(photoUrl);
      // ── STYLE CODE PROVENANCE ───────────────────────────────────────────
      // Where the suggested data came from and who accepted it. Recorded so a
      // wrong catalogue match can be traced back later — "who confirmed this,
      // from what, and against which photo of which label".
      // styleCodeSource is the /products enum: cache | api | websearch | manual.
      //
      // Stamped ONLY when the record carries a style code — the non-enforced
      // path (watches, clothing, perfume…) seeds a sentinel intake with no
      // provenance keys, and copying those unconditionally put `undefined`
      // into the record, which set() rejects client-side and the whole save
      // failed. See stampStyleCodeProvenance.
      stampStyleCodeProvenance(newProduct, intake, auth.currentUser?.uid ?? null);
      if (newProduct.styleCodeNormalised && labelPhotoUrl) newProduct.styleCodeLabelPhoto = labelPhotoUrl;

      // POS Phase 2: reserve the next sequential sku + barcode atomically
      // BEFORE the product write so two concurrent adds can't collide. If
      // reservation fails (counter exhausted or RTDB error), surface the
      // message and abort — no half-saved product, no advanced counter.
      const { sku, barcode } = await reserveNextSkuAndBarcode();
      newProduct.sku     = sku;
      newProduct.barcode = barcode;

      // ── THE PRODUCT MUST EXIST BEFORE THE CODE CAN BE CLAIMED ─────────────
      // The live rule on /style_code_index/$code validates:
      //     root.child('products').child(newData.child('productId').val()).exists()
      // `root` is the database before the write, so a claim for a product that
      // has not landed yet is REJECTED, even inside one multi-location update
      // with the product. Product first, claim second: writeProductThenClaim.
      // A failed product write propagates with nothing reserved.
      //
      // A failed claim must not be reported as a failed save: the product is
      // saved by then, and telling the operator otherwise sends them to create
      // it a second time. A lost claim means two products can carry one code,
      // which resolveStyleCode's collision scan and /duplicate_candidates surface.
      const { outcome: claimOutcome, claimError: claimErr } = await writeProductThenClaim({
        writeProduct: () => addProductToFirebase(newProduct),
        claim: newProduct.styleCodeNormalised
          ? () => claimStyleCode(newProduct.styleCodeNormalised, {
              productId: id,
              uid: auth.currentUser?.uid ?? null,
              nowMs: serverNowMs(),
            })
          : null,
      });
      if (claimOutcome) {
        const outcome = claimOutcome;
        if (outcome.kind === CLAIM_TAKEN) {
          // ── THE SIBLING PATH (owner spec 2026-08-07) ─────────────────────
          // The gate showed the claiming product(s) LARGE and the operator
          // answered "none of these — new colourway". Same code + different
          // colourway is NOT a duplicate: register this product as a SIBLING
          // owner. Both keep the code, neither is flagged, nothing lands in
          // /duplicate_candidates. The answer is recorded server-side.
          if (intake && intake.sibling) {
            try {
              const sib = await answerStyleCodeSibling({
                action: "differentColourway",
                code: newProduct.styleCodeNormalised,
                productId: id,
                otherId: intake.sibling.primaryId || outcome.productId || null,
              });
              console.log(`addProduct: ${newProduct.styleCodeNormalised} registered as colourway sibling`, sib);
            } catch (sibErr) {
              console.warn("addProduct: sibling registration failed (product already saved):", sibErr);
              alert(
                `Saved.\n\nBut recording it as a colourway of ${newProduct.styleCode} failed ` +
                `(${sibErr?.message || sibErr}). Scan it again from Hub Cleanup to answer the ` +
                `colourway question, or ask an admin.`
              );
            }
          } else {
            console.warn(`addProduct: style code ${newProduct.styleCodeNormalised} already claimed by ` +
              `${outcome.productId || "another product"}; ${id} saved but does not own it`);
            alert(
              `Saved.\n\nNote: style code ${newProduct.styleCode} is already on another product` +
              (outcome.productId ? ` (${outcome.productId})` : "") +
              `. Both now carry it — an admin should look at whether it's the same shoe (merge) ` +
              `or a different colourway (keep both).`
            );
          }
        } else if (outcome.kind !== CLAIM_OK) {
          console.warn(`addProduct: style code claim failed for ${id}:`, claimFailureMessage(outcome));
        }
      } else if (claimErr) {
        console.warn("addProduct: style code claim threw (product already saved):", claimErr);
        // The operator answered "new colourway" in the gate. A thrown claim
        // (network, permission) must not silently discard that answer — try
        // the sibling registration anyway (the callable handles both a
        // claimed and an unclaimed code), and say so if it also fails.
        if (intake && intake.sibling) {
          try {
            await answerStyleCodeSibling({
              action: "differentColourway",
              code: newProduct.styleCodeNormalised,
              productId: id,
              otherId: intake.sibling.primaryId || null,
            });
          } catch (sibErr) {
            console.warn("addProduct: sibling registration after claim failure also failed:", sibErr);
            alert(
              `Saved.\n\nBut recording it as a colourway of ${newProduct.styleCode} failed ` +
              `(${sibErr?.message || sibErr}). Scan it again from Hub Cleanup to answer the ` +
              `colourway question, or ask an admin.`
            );
          }
        }
      }

      // ── FILE THE LABEL'S OTHER CODE TOKENS (owner spec 2026-08-08) ─────────
      // A multi-token label: EVERY code-shaped token identifies this shoe, so
      // the untapped one(s) become exact code aliases of the new product — a
      // colleague who later scans or types the OTHER token lands here, not on
      // a second record. Server-side, a token another product already owns is
      // flagged through the duplicate flow instead of attached. Best-effort:
      // the product is saved either way, and the register/count surfaces retry.
      if (newProduct.styleCodeNormalised && intake && Array.isArray(intake.labelOtherCodes) && intake.labelOtherCodes.length) {
        recordLabelCodes({
          productId: id,
          chosenCode: newProduct.styleCodeNormalised,
          otherCodes: intake.labelOtherCodes,
        }).then((res) => {
          if (res && res.conflicts && res.conflicts.length) {
            console.warn(`addProduct: label token(s) ${res.conflicts.map((c) => c.code).join(",")} already owned elsewhere — flagged as possible duplicate`);
          }
        }).catch((err) => console.warn("addProduct: filing the label's other codes failed:", err));
      }

      // ── THE BARCODE — CAPTURED, OR MINTED ─────────────────────────────────
      // Default (every category): mint a code for every size now so the catalog
      // never has gaps (a sizeless/one-size product mints the "_" slot).
      // Best-effort — a creator without stockRole still saves the product; the
      // index heals on the next mint and the backfill covers anything missed.
      //
      // PERFUME WITH A CAPTURED CODE takes the other branch: the box already
      // carries a real EAN, so that code is registered into the SAME /barcodes
      // index the POS scans, and no shop code is minted for it. Nothing is
      // replaced — /barcodes is many-to-one, so this is an additional entry
      // pointing at the same product and size, and any label already printed
      // for this product keeps scanning.
      //
      // Registration runs AFTER the product write, never before: the rule on
      // /barcodes/$code validates that the referenced product exists.
      // Whether this product ACTUALLY ends up using the code from its box —
      // which is not the same question as whether one was captured. If
      // registration fails we mint a shop code instead, and that code needs a
      // printed label like any other. Deriving the no-label rule from the
      // ATTEMPT told staff to stick a label while suppressing the only screen
      // that prints one. (Codex review, PR #340.)
      let printedBarcodeActive = false;
      if (printedCode) {
        // The field was deliberately kept OUT of the product's own set() (see
        // above): it rides the same atomic commit as the index rows, so it can
        // never name a code that did not register. Nothing to compensate for.
        const attach = await attachPrintedBarcode({ productId: id, code: printedCode });
        // ── "INDEXED" IS THE QUESTION THAT MATTERS FOR SCANNING ──────────────
        // If the index rows landed, the box scans — even when recording the
        // code on the product record afterwards did not. Treating that as a
        // total failure minted a shop code the product did not need and told
        // the operator the barcode "was NOT attached" when it demonstrably
        // resolves. The two are reported separately. (Kimi review, PR #340.)
        printedBarcodeActive = attach.ok || attach.indexed === true;
        if (!attach.ok && attach.indexed) {
          alert(
            `Saved, and barcode ${printedCode} IS registered and scans correctly — but recording it on ` +
            `the product record failed (${attach.reason}). No label is needed. Open the product and ` +
            `photograph the barcode again to finish the record; it will report as already registered.`
          );
        }
        // attachPrintedBarcode words every outcome — an unreachable index, a
        // permission denial and a refusal each need a different instruction.
        const failure = attach.ok || attach.indexed ? null : attach.reason;
        if (failure) {
          // Mint a shop code so the product is scannable — and VERIFY it,
          // because ensureBarcodes swallows its own index-write errors by
          // design. Claiming "a shop barcode has been generated" without
          // checking is how a product ends up scannable nowhere while the
          // operator is told it is fine. (Codex review, PR #340.)
          const minted = await mintAndVerifyFallbackBarcode(id, sizes);
          alert(
            `Saved, but barcode ${printedCode} was NOT attached to this product — ${failure}.\n\n` +
            (minted
              ? `A shop barcode (${minted}) was generated instead — print and stick a label on the box.`
              : `A shop barcode could NOT be generated either, so THIS PRODUCT CANNOT BE SCANNED YET. ` +
                `Ask an admin with stock permission to open it from Stock → Barcodes and print a label.`)
          );
        }
      } else {
        ensureBarcodes(id, sizes.length ? sizes : [null]).catch(() => {});
      }

      // Opening stock: the entered quantities become `received` movements at the
      // chosen location via applyMovement — ledger-paired, never raw. A size left
      // blank or explicitly 0 writes NO movement (there is nothing to receive);
      // the product still saves. The product write already succeeded, so this
      // NEVER blocks the save; a denied movement (e.g. no stockRole) soft-warns
      // and can be entered later from Stock.
      try {
        const recvEntries = receiveEntries(sizes, recvQtys);
        // Selected sizes explicitly entered as 0 seed a qty-0 cell (the one
        // legitimate non-movement cell write, setCellState's rules-permitted
        // seed branch: qty 0, v 0, mv "seed"). This makes "enter 0 — it still
        // saves" TRUE: the cell exists, declaring the size carried, without
        // inventing a movement for stock that never arrived. setCellState
        // RESOLVES { ok:false } on a denied write (it never throws), so the
        // results are awaited and a failed seed is REPORTED — silently missing
        // cells would read as "not carried" to the refill engine. The product
        // save itself is never blocked.
        const failedSeeds = [];
        for (const zSize of zeroEntries(sizes, recvQtys)) {
          const seed = await setCellState(recvLoc, id, zSize, "live").catch((e) => ({ ok: false, reason: String(e?.message || e) }));
          if (!seed || !seed.ok) failedSeeds.push(zSize);
        }
        if (failedSeeds.length) {
          alert(
            `Product saved, but the zero-stock cells for size(s) ${failedSeeds.join(", ")} could not be created ` +
            `(you may lack stock permission). Those sizes will read as NOT carried until seeded from Stock → Set Quantity.`
          );
        }
        if (recvEntries.length) {
          const locLabel = labelFor(recvLoc, recvRegistry);
          let recOk = 0; const savedItems = []; const failed = [];
          for (const [size, n] of recvEntries) {
            const res = await applyMovement({ type: "received", productId: id, size, qty: n, to: recvLoc });
            if (res.ok) { recOk++; savedItems.push({ size, added: n }); }
            else failed.push(`${size}×${n}`);
          }
          if (failed.length) {
            // Receiving is per-size and NOT atomic (inherited behaviour — one
            // ledger movement per size). A partial failure must therefore name
            // the exact sizes that did NOT land, or the operator has no way to
            // know what to re-enter, and re-entering everything would
            // double-receive the sizes that succeeded.
            alert(
              `Product saved, and ${recOk} size(s) received into ${locLabel}.\n\n` +
              `NOT received: ${failed.join(", ")}\n\n` +
              `You may not have stock permission (stockRole). Add exactly these sizes from Stock → Set Quantity — ` +
              `do not re-enter the whole delivery or the sizes above will be counted twice.`
            );
          }
          // Surface the inline Print-barcodes sheet for the sizes that saved.
          //
          // EXCEPT when the product uses the barcode printed on its own box.
          // The print sheet calls ensureBarcodes on open, so offering it here
          // would MINT the shop code we just went to the trouble of not
          // minting — and hand the operator a label to stick over a barcode
          // that already works. The distribution wizard is still offered for
          // Central stock; only the label step is skipped.
          if (savedItems.length) {
            // The code that actually registered — NOT the one that was tried.
            const usesPrintedBarcode = printedBarcodeActive;
            // Payload always kept — the wizard-close handler decides whether to
            // OPEN the sheet, and it cannot render one without this.
            setLastReceived({ productId: id, productName: newProduct.name, photoUrl: newProduct.photoUrl ?? null, items: savedItems });
            // Stock landed at Central → offer initial distribution first; the
            // print sheet opens when the wizard closes. Other locations keep
            // the original save → print flow.
            setDistribUsesPrintedBarcode(usesPrintedBarcode);
            // S67 (Junid, 11 Dec 2026): a sneaker or clothing item is
            // distributed by the intake pop-up (IntakeRefillSheet) — the old
            // Initial Distribution Wizard no longer opens for it; the print
            // sheet opens straight away, under the pop-up.
            // S69 (Junid 11 Dec 12:36): never the old wizard for a sneaker or
            // clothing item (the save trigger plans its pop-up); other kinds keep it.
            if (recvLoc === "central" && !intakeDistributes(newProduct)) setDistribProduct(newProduct);
            else if (!usesPrintedBarcode) setPrintOpen(true);
          }
        }
      } catch (recErr) {
        console.warn("opening-stock receive failed:", recErr);
      }

      resetAddProductForm();
    } catch (err) {
      console.error("addProduct failed:", err);
      // Never the bare "please try again" — that swallowed the real error and
      // staff retried saves that could never succeed. saveFailureMessage shows
      // operator-flagged messages verbatim, gives recognised failure classes
      // their instruction, and surfaces the underlying error text for the rest.
      alert(saveFailureMessage(err));
    } finally {
      setSaving(false);
    }
  };
  // ASSIGNED IN A LAYOUT EFFECT, NOT DURING RENDER. React may replay or discard
  // a render, and a ref written during one that never commits leaks a handler
  // closed over state the UI never showed. useLayoutEffect (not useEffect) because
  // it runs before paint: a passive effect can be beaten by an operator tap on a
  // painted button, which would call the previous render's handler.
  // (CodeRabbit + React Doctor, PR #594.)
  useLayoutEffect(() => { addProductRef.current = addProductOnce; });

  // Per-product edit handlers (name/sizes/hubs/photo/delete) used to live
  // here as inline-editor flows in the list. They've been moved into
  // AdminProductDetail — list rows are now navigation targets only.

  const toggleHub  = h => setForm(f => ({ ...f, hubs:  f.hubs.includes(h)  ? f.hubs.filter(x=>x!==h)  : [...f.hubs,  h] }));
  // ── Picking a category is the ONE decision that reshapes the form ─────────
  // It swaps the size grid, and it applies the two rules the removed Product
  // Type chips used to apply, driven off the DERIVED productType so behaviour is
  // identical:
  //   • clothing cannot be stocked at Hub 1 (stripped, falling back to Hub 2);
  //   • clothing never has a shoebox (forced off), footwear defaults it on —
  //     unless the operator has manually toggled it (shoeboxTouched).
  // Changing category also clears the entered quantities: the size set is
  // different, so keeping numbers keyed to the old sizes would silently receive
  // stock against sizes the product does not have.
  const selectCategory = (nextKey) => {
    if (nextKey === form.categoryKey) return;
    const legacy = legacyFor(taxonomy, nextKey);
    const clothing = legacy?.productType === "clothing";
    setForm(f => {
      const hubs = clothing ? f.hubs.filter(h => h !== "hub1") : f.hubs;
      return {
        ...f,
        categoryKey: nextKey,
        // The size run resets with the category — selecting it is deliberate.
        sizeRun: [],
        // So does the barcode answer. It was given about a SPECIFIC product in
        // the operator's hand; carrying a perfume's EAN onto a sneaker would
        // register a one-size code against a product whose real sizes are "9"
        // and "10", and a POS scan would then resolve to the wrong stock cell.
        // buildNewProduct refuses it too — this is the visible half of that
        // guard, so the form never SHOWS a stale answer either. (Codex, #340.)
        printedBarcode: null,
        printedBarcodeAuto: false,
        hubs: hubs.length ? hubs : (clothing ? ["hub2"] : ["hub1"]),
        // Clothing forces the shoebox off even against a manual toggle (it is a
        // shoebox — clothing does not have one). Footwear only auto-sets it
        // while the operator has not taken manual control.
        ...(clothing ? { hasShoeBoxOption: false } : (shoeboxTouched ? {} : { hasShoeBoxOption: true })),
      };
    });
    setRecvQtys({});
  };
  const toggleShoebox = () => {
    setShoeboxTouched(true);
    setForm(f => ({ ...f, hasShoeBoxOption: !f.hasShoeBoxOption }));
  };

  // Products filtered by the active category tab + the search bar (substring,
  // case-insensitive). Bucketed by topCategory (the real `category` field), so
  // perfumes and accessories land in their own tabs instead of hiding under
  // Sneakers/Clothing; products with no category fall into "Uncategorized".
  const listSearch = useDeferredValue(productSearch);   // the letter shows at once, the list a moment after
  const filteredProducts = useMemo(() => {
    return adminListFilter(products, listSearch, typeFilter);
  }, [products, listSearch, typeFilter]);

  // THE LIST'S ROWS, BUILT ONCE PER LIST — not once per keystroke. Every tap
  // and letter in the Add Product form is state on this component, and the
  // list under the form is every product in the tab (1,000+): rebuilding it
  // each time was the lag on picking a category (measured 2 Dec 2026: ~90 ms
  // of script per tap at 4x CPU, almost all of it these rows). The same
  // elements are handed back until the list itself changes, so React skips
  // them outright.
  // 26 Dec: and only the rows near the screen are built at all (NearRows).
  const productRows = useMemo(
    () => (isWide ? filteredProducts.map((p) => <AdminProductRow key={p.id} product={p} />)   // side by side, as many as fit
      : <NearRows items={filteredProducts} keyOf={adminRowKey} estimate={88} render={adminRow} />),
    [filteredProducts, isWide],
  );

  // Category tabs above the list: the four real top-levels (from TOP_CATEGORIES,
  // so a future category appears automatically), plus an "Uncategorized" tab that
  // shows only when something actually needs it — or while it's the active tab, so
  // the selection never becomes invalid mid-organise. Each entry carries its own
  // count so nothing recomputes per-tab in the render.
  const categoryTabs = useMemo(() => {
    const counts = {};
    for (const p of products) { const c = topCategory(p); counts[c] = (counts[c] || 0) + 1; }
    const tabs = TOP_CATEGORIES.map(c => [c, c, counts[c] || 0]);
    if ((counts[UNCATEGORIZED_TOP] || 0) > 0 || typeFilter === UNCATEGORIZED_TOP) {
      tabs.push([UNCATEGORIZED_TOP, "Uncategorized", counts[UNCATEGORIZED_TOP] || 0]);
    }
    return tabs;
  }, [products, typeFilter]);

  // The product photo — compressed exactly as before (800px / 200 KB →
  // photoUrl + photoBlob → photo.jpg + thumbnail), and NOW ALSO a ≤2400px q0.9
  // source copy (photoSourceBlob → source_photo.jpg) for the AI Studio
  // pipeline. One decode feeds both; the encode lives in productPhotoEncode.js.
  // A picked file and a guided-camera shot both arrive here as a Blob.
  // ONE CURRENT PREPARATION PER SLOT. Encoding a photo takes a moment; a newer
  // pick of the same slot, or the form being saved and reset, makes an older
  // one stale — its result must never land (it would put the last product's
  // photo on the next one). Each slot has its own counter; a reset bumps both.
  const photoPrepSeq = useRef({ photo: 0 });
  const applyProductPhotoFile = (file) => {
    if (!file) return;
    const seq = ++photoPrepSeq.current.photo;
    prepareProductPhoto(file)
      // photoMasterFile: the camera's own file, kept whole — uploaded at save as
      // the full-resolution master (photoMaster.js). Never drawn, never resized.
      .then((p) => { if (seq === photoPrepSeq.current.photo) setForm(f => ({ ...f, photoUrl: p.photoUrl, photoBlob: p.photoBlob, photoSourceBlob: p.photoSourceBlob, photoMasterFile: file })); })
      .catch((err) => { if (seq !== photoPrepSeq.current.photo) return; console.warn("product photo prepare failed:", err); alert(err?.message || "Could not read that photo. Try another one."); });
  };
  const handleImageUpload = e => applyProductPhotoFile(e.target.files[0]);
  // A guided step's capture (photoGuides.js) fills the product photo — for
  // footwear the one photo of the shoe with its box.
  const handleGuidedPhoto = (step, file) => {
    if (!file) return;
    applyProductPhotoFile(file);
  };

  // Detail page: which product, and stale-hash guard. If the hash points
  // at a product that no longer exists (deleted in another tab), clear it.
  const detailProduct = detailId ? products.find(p => p.id === detailId) : null;
  useEffect(() => {
    if (detailId && products.length > 0 && !detailProduct) {
      leaveScreen();
    }
  }, [detailId, products.length, detailProduct]);

  // When the detail page is mounted, render JUST the detail (no list chrome).
  // Desktop: the detail carries its own full-width workspace shell, so skip the
  // 640px mobile column wrapper.
  if (detailProduct) {
    const detail = (
      <AdminProductDetail
        product={detailProduct}
        allProducts={products}
        insightsLog={insightsLog}
        receivePrefill={receivePrefill && receivePrefill.productId === detailProduct.id && prefillIsFresh(receivePrefill, serverNowMs()) ? receivePrefill : null}
        onPrefillConsumed={() => setReceivePrefill(null)}
        onBack={leaveScreen}
      />
    );
    if (isWide) return detail;
    return (
      <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:640, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
        {detail}
      </div>
    );
  }

  // Section toggle (Products ↔ Categories ↔ Missing Prices) — the AI tabs live in AI Studio now.
  // NO count badges here (owner call 2026-08-28): on a phone the numbers
  // spilled outside the chips. The counts still live on the desktop rail.
  const sectionToggle = (
    <div data-testid="admin-sections" style={{ padding:"4px var(--id-edge) 6px" }}>
      <ChipTabs sections label="Admin sections" value={adminSection} onChange={setAdminSection}
        items={[["products","Products"],["all-products","All products"],...(showBrandCheck ? [["brand-check","Brand Check"]] : []),["assign-categories","Assign"],["review-categories","Categories"],["missing-prices","Missing Prices"],["bulk-pricing","Pricing"],["specials","Specials"],["taxonomy","Taxonomy"]].map(([id, label]) => ({ id, label }))} />
    </div>
  );

  // Shared admin chrome (was copy-pasted across the four tab branches).
  const ADMIN_WRAP = { minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:640, margin:"0 auto", overflowX:"hidden", paddingBottom:40 };
  const adminTopBar = (
    <div data-legacy-header="" style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"50px 14px 12px" }}>
      <div onClick={onExit} style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.1)", borderRadius:10, padding:"8px 14px", fontSize:12, color:"rgba(255,255,255,.7)", cursor:"pointer" }}>← Switch View</div>
      <div className="sky-glass sky-glass--strong" style={{ textAlign:"center", borderRadius:14, padding:"4px 14px" }}>
        <div style={{ fontSize:10, color:"rgba(255,255,255,.4)", letterSpacing:"0.5px" }}>Viewing as:</div>
        <div style={{ fontSize:15, fontWeight:700, color:"#4A7FFF", letterSpacing:"0.5px" }}>ADMIN</div>
      </div>
      <div style={{ width:90 }}/>
    </div>
  );
  // A review tab (Names / Photos / Categories) is the same shell: wrapper → top bar
  // → section toggle → the tab body.
  const reviewShell = (tab) => (
    <div style={ADMIN_WRAP}>
      {adminTopBar}
      <div style={{ height:6 }}/>
      {sectionToggle}
      <div style={{ height:10 }}/>
      {tab}
    </div>
  );

  // Products body — header + add form + type filter + search + list + print sheet.
  // Shared by the mobile column and the desktop main pane.
  const productsBody = (
    <>
      <div>
        {/* PRODUCTS HEADER ROW */}
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"12px var(--id-edge) 12px" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10 }}>
            <span style={{ fontSize:20, fontWeight:700, color:"#fff" }}>Products</span>
            <span style={{ background:"rgba(60,110,255,.15)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:12, fontWeight:700, padding:"3px 10px", borderRadius:12 }}>{products.length}</span>
            {/* ── THE BYPASS RATE, WHERE IT CAN BE ACTED ON ──────────────────
                Shown next to the product count, in the screen where products are
                added — so a climbing exemption rate is visible to the people
                creating them, not buried in a report nobody opens. Amber past
                10%: at that point the bypass has stopped being the exception. */}
            {styleCodeStats.exempt > 0 && (
              <span title={Object.entries(styleCodeStats.exemptByReason)
                            .map(([r, n]) => `${r}: ${n}`).join("  ·  ")}
                    style={{ background: styleCodeStats.exemptPct >= 10 ? "rgba(251,191,36,.15)" : "rgba(255,255,255,.06)",
                             border: `1px solid ${styleCodeStats.exemptPct >= 10 ? "rgba(251,191,36,.45)" : "rgba(255,255,255,.12)"}`,
                             color: styleCodeStats.exemptPct >= 10 ? "#FBBF24" : "rgba(233,238,255,.55)",
                             fontSize:11, fontWeight:700, padding:"3px 9px", borderRadius:12, cursor:"help" }}>
                {styleCodeStats.exempt} no-code ({styleCodeStats.exemptPct}%)
              </span>
            )}
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <button onClick={() => setShowAdd(!showAdd)} style={{ background:"#4A7FFF", color:"#fff", border:"none", borderRadius:10, padding:"10px 18px", fontSize:13, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", gap:6, boxShadow:"0 0 14px rgba(60,110,255,.3)" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add Product
            </button>
          </div>
        </div>


        <div style={{ padding:"0 var(--id-edge)" }}>

      {/* ── STEP 0: WHAT ARE YOU ADDING? ──────────────────────────────────
          Category first. It is the one answer that decides everything after it
          — sizes, refill behaviour, POS behaviour, and whether a style code is
          asked for at all. The gate used to run BEFORE this, which made every
          non-sneaker product impossible to create. */}
      {showAdd && !categoryChosen && (
        <CategoryFirstStep
          taxonomy={taxonomy}
          taxonomySource={taxonomySource}
          value={form.categoryKey}
          onChange={selectCategory}
          enforced={styleCodeConfig.enforced}
          configReady={styleCodeConfig.ready}
          onCancel={() => { setShowAdd(false); setCategoryChosen(false); }}
          onContinue={() => {
            setCategoryChosen(true);
            // NOT ENFORCED → straight to the product form, no gate and no
            // style-code fields, exactly as before this feature existed.
            if (!isCategoryEnforced(form.categoryKey, styleCodeConfig.enforced)) {
              setIntake({ styleCode: "", styleCodeNormalised: "", exempt: null,
                          suggestedName: "", suggestedBrand: null, suggestedImageUrl: null, model: null });
            }
          }}
        />
      )}

      {/* ── STEP 1: THE STYLE CODE GATE — enforced categories only ─────────
          Confirming a catalogue match prefills name / brand / image; rejecting
          keeps the code and opens a blank form. Category is already chosen and
          is never inferred from the code — Nike apparel prints the same format
          as Nike footwear. */}
      {showAdd && categoryChosen && !intake && (
        <StyleCodeGate
          products={products}
          onCancel={() => { setShowAdd(false); setCategoryChosen(false); }}
          onAddStock={(productId) => {
            setShowAdd(false); setIntake(null); setCategoryChosen(false);
            if (productId) go({ role: "admin", hash: "#product/" + productId });
          }}
          onProceed={(payload) => {
            setIntake(payload);
            if (payload.suggestedName) setForm((f) => ({ ...f, name: payload.suggestedName }));
          }}
        />
      )}

      {showAdd && intake && (
        <NewProductForm
          styleCode={intake.styleCode}
          suggestedImageUrl={intake.suggestedImageUrl}
          onChangeStyleCode={() => setIntake(null)}
          form={form} setForm={setForm}
          taxonomy={taxonomy} taxonomySource={taxonomySource}
          selectedCat={selectedCat} formSizes={formSizes} formOneSize={formOneSize}
          formIsClothing={formIsClothing}
          selectCategory={selectCategory} toggleHub={toggleHub} toggleShoebox={toggleShoebox}
          recvQtys={recvQtys} setRecvQtys={setRecvQtys}
          recvLoc={recvLoc} setRecvLoc={setRecvLoc} recvRegistry={recvRegistry}
          fileInputRef={fileInputRef} handleImageUpload={handleImageUpload} onGuidedPhoto={handleGuidedPhoto}
          products={products}
          isPerfume={formIsPerfume}
          nameSuggestions={
            <DuplicateSuggestPanel
              typed={form.name}
              products={products}
              locationIds={dupLocationIds}
              onPick={(p) => {
                if (!p?.id) return;
                // Everything already typed travels with them. Sizes are filtered
                // against the TARGET product on arrival (splitPrefillSizes), and
                // anything it cannot hold is named on screen rather than dropped.
                setReceivePrefill({ productId: p.id, loc: recvLoc, qtys: recvQtys, at: serverNowMs() });
                setShowAdd(false); setIntake(null); setCategoryChosen(false);
                go({ role: "admin", hash: "#product/" + p.id });
              }}

            />
          }
          onCapturePrintedBarcode={(code) => setForm((f) => ({ ...f, printedBarcode: code, printedBarcodeAuto: false }))}
          onClearPrintedBarcode={() => setForm((f) => ({ ...f, printedBarcode: null }))}
          onUseAutoBarcode={useAutoBarcode}
          saving={saving} saveAttempted={saveAttempted} onSave={addProduct}
        />
      )}

      {/* CATEGORY TABS — one per real top-level category (+ Uncategorized when
          needed). Wraps to a second row on narrow screens so longer labels
          ("Accessories") stay readable. */}
      <div style={{ marginBottom:14 }}>
        <ChipTabs label="Category" max={2} value={typeFilter} onChange={setTypeFilter} items={categoryTabs.map(([id, label, count]) => ({ id, label, count }))} />
      </div>

      {/* Products the form has handed over and the server is finishing. */}
      <SavingProductsList onFix={onFixDraft} onReceived={onDraftReceived} />
      {/* Saved products whose background steps are overdue — for a person (S25-FASTSAVE). */}
      <SaveIssuesList />

      {/* PRODUCT SEARCH BAR (Phase 12A) */}
      <div style={{ marginBottom:14 }}>
        <input
          placeholder="Search name, code or photo number…"
          value={productSearch}
          onChange={e => setProductSearch(e.target.value)}
          style={{ ...inputStyle, fontSize:16, padding:"10px 14px" }}
        />
      </div>

      {/* CLEAN PRODUCT LIST — each row is a navigation target (taps push
          #product/{id} via AdminProductRow). All edit affordances moved to
          AdminProductDetail. */}
      <div>
        {filteredProducts.length === 0 && (
          <div style={{ textAlign:"center", color:"#555", padding:"2.5rem 1rem", fontSize:"0.9rem" }}>
            {listSearch.trim() ? "No products match your search." : `No ${typeFilter} products yet. Add one above.`}
          </div>
        )}
        <div data-testid="admin-product-list" style={isWide ? { display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(320px, 1fr))", gap:10, alignItems:"start" } : undefined}>
          {productRows}
        </div>
      </div>
      <div style={{ height:20 }}/>
        </div>
      </div>

      {/* Initial Distribution Wizard — after a new-product save with opening
          stock at Central. Closing it (skip or done) opens the print sheet. */}
      {distribProduct && (
        <InitialDistributionWizard
          product={distribProduct}
          // The no-label rule is stated HERE, not left to depend on
          // lastReceived being null. A product that carries the barcode
          // printed on its own box never gets a print sheet: opening one calls
          // ensureBarcodes, which would mint exactly the shop code this
          // feature exists to avoid. (CodeRabbit, PR #340.)
          onClose={() => {
            setDistribProduct(null);
            if (!distribUsesPrintedBarcode) setPrintOpen(true);
          }}
        />
      )}
      {/* Inline Print-barcodes sheet (#73), surfaced after a save with opening
          stock. Lives here (not in the unmounting New Product form) so it persists. */}
      {printOpen && lastReceived && (
        <BarcodePrint
          product={{ id: lastReceived.productId, name: lastReceived.productName, photoUrl: lastReceived.photoUrl }}
          items={lastReceived.items}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px) — rail of sections + titled main pane.
  //    Handles both admin sections; mobile keeps the single column below. ──
  if (isWide) {
    const NAV = [["products", "Products", products.length], ["all-products", "All products", 0], ...(showBrandCheck ? [["brand-check", "Brand Check", brandCheckCount]] : []), ["assign-categories", "Assign Categories", assignCategoryCount], ["review-categories", "Categories", pendingCategoryCount], ["missing-prices", "Missing Prices", missingPriceCount], ["bulk-pricing", "Bulk Pricing", 0], ["specials", "Specials", 0], ["taxonomy", "Taxonomy", 0]];
    const navItem = ([key, label, count]) => {
      const on = adminSection === key;
      return (
        <button key={key} onClick={() => setAdminSection(key)} aria-pressed={on}
          style={{ display:"flex", alignItems:"center", gap:11, width:"100%", textAlign:"left", cursor:"pointer", fontFamily:FONT, fontSize:13, fontWeight:600, borderRadius:10, padding:"9px 11px",
                   background: on ? "var(--sky-fill)" : "transparent", border: on ? "1px solid rgba(74,127,255,.42)" : "1px solid transparent",
                   color: on ? "#9DBCFF" : "rgba(233,238,255,.55)", transition:"background .14s, color .14s" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0, opacity:.9 }}>
            {key === "products"
              ? <><path d="M20 7h-9M20 12h-9M20 17h-9" /><circle cx="4" cy="7" r="1.6" /><circle cx="4" cy="12" r="1.6" /><circle cx="4" cy="17" r="1.6" /></>
              : key === "assign-categories"
              ? <><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></>
              : key === "review-categories"
              ? <><path d="M3 7h4l2 3h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" /></>
              : key === "bulk-pricing"
              ? <><path d="M20.59 13.41 12 22l-8.59-8.59A2 2 0 0 1 3 12V4a1 1 0 0 1 1-1h8a2 2 0 0 1 1.41.59L22 12z" /><circle cx="7.5" cy="7.5" r="1.2" /></>
              : key === "specials"
              ? <><line x1="19" y1="5" x2="5" y2="19" /><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /></>
              : <><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></>}
          </svg>
          <span style={{ flex:1 }}>{label}</span>
          {count > 0 && (
            <span style={{ background: on ? "transparent" : key === "missing-prices" ? "rgba(251,191,36,.15)" : "rgba(255,255,255,.06)", color: on ? "#fff" : key === "missing-prices" ? "#FBBF24" : "rgba(233,238,255,.5)", fontSize:11, fontWeight:800, minWidth:20, textAlign:"center", borderRadius:999, padding:"1px 6px", fontVariantNumeric:"tabular-nums" }}>{count}</span>
          )}
        </button>
      );
    };
    const title = adminSection === "all-products" ? "All products"
      : adminSection === "brand-check" ? "Brand Check"
      : adminSection === "assign-categories" ? "Assign Categories"
      : adminSection === "review-categories" ? "Categories"
      : adminSection === "missing-prices" ? "Missing Prices"
      : adminSection === "bulk-pricing" ? "Bulk Pricing"
      : adminSection === "specials" ? "Specials"
      : adminSection === "taxonomy" ? "Taxonomy" : "Products";
    const subtitle = adminSection === "all-products"
      ? "Every product. Mark which ones are Concrete-only (sold on the Concrete website only)."
      : adminSection === "brand-check"
      ? "New and re-marked products waiting for a brand check."
      : adminSection === "assign-categories"
      ? "Give every product its real category. Nothing else changes."
      : adminSection === "review-categories"
      ? "Sort uncategorised products into the browse tree."
      : adminSection === "missing-prices"
      ? "Products without a selling price — assign prices immediately."
      : adminSection === "bulk-pricing"
      ? "Reprice many products at once — fixed values or a percentage, previewed and undoable."
      : adminSection === "specials"
      ? "Run specials: the till charges the sale price; the normal price comes back exactly when you end it."
      : adminSection === "taxonomy"
      ? "Add sizes to a size run, and add categories — no code change, live everywhere at once."
      : "Add products, set sizes & pricing, and manage the catalogue.";
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"236px minmax(0,1fr)", overflow:"hidden" }}>
        {/* RAIL */}
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 13px 16px", display:"flex", flexDirection:"column", gap:3, overflow:"auto" }}>
          <div data-legacy-header="" style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 9px 10px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button className="one-back" onClick={onExit} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.6)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT, marginBottom:6 }}>&larr; Exit</button>
          <button onClick={() => { setAdminSection("products"); setShowAdd(true); }}
            style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:7, background:"rgba(74,127,255,.14)", border:"1px solid rgba(74,127,255,.4)", color:"#9DBCFF", borderRadius:10, padding:"10px 12px", fontSize:12.5, fontWeight:700, cursor:"pointer", fontFamily:FONT, marginBottom:8 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            New product
          </button>
          <div style={{ fontSize:9, letterSpacing:".2em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", padding:"6px 9px", fontWeight:700 }}>Manage</div>
          {NAV.map(navItem)}
          <div style={{ flex:1 }} />
          <div style={{ display:"flex", gap:8 }}>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color:"#9DBCFF", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{products.length}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>Products</div>
            </div>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color: pendingCategoryCount ? "#FBBF24" : "rgba(233,238,255,.5)", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{pendingCategoryCount}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>To sort</div>
            </div>
          </div>
        </aside>
        {/* MAIN */}
        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 30px 16px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4 }}>{title}</div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", marginTop:3 }}>{subtitle}</div>
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"18px 30px 48px" }}>
            <div style={{ maxWidth:1160, margin:"0 auto" }}>
              {adminSection === "all-products" ? <AllProductsList products={products} ProductPhoto={ProductPhoto} canVerify={canBrandCheck} liveOnConcrete={concreteLive} />
                : adminSection === "brand-check" && showBrandCheck ? <BrandCheckTab products={products} ProductPhoto={ProductPhoto} canVerify={canBrandCheck} liveOnConcrete={concreteLive} />
                : adminSection === "assign-categories" ? <AssignCategoriesTab products={products} registry={taxonomy} />
                : adminSection === "review-categories" ? <AdminReviewCategoriesTab products={products} />
                : adminSection === "missing-prices" ? <MissingPricesTab products={products} />
                : adminSection === "bulk-pricing" ? <BulkPricingTab products={products} />
                : adminSection === "specials" ? <SpecialsTab products={products} />
                : adminSection === "taxonomy" ? <TaxonomyTab registry={taxonomy} source={taxonomySource} />
                : productsBody}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (adminSection === "all-products") return reviewShell(<AllProductsList products={products} ProductPhoto={ProductPhoto} canVerify={canBrandCheck} liveOnConcrete={concreteLive} />);
  if (adminSection === "brand-check" && showBrandCheck) return reviewShell(<BrandCheckTab products={products} ProductPhoto={ProductPhoto} canVerify={canBrandCheck} liveOnConcrete={concreteLive} />);
  if (adminSection === "assign-categories") return reviewShell(<AssignCategoriesTab products={products} registry={taxonomy} />);
  if (adminSection === "review-categories") return reviewShell(<AdminReviewCategoriesTab products={products} />);
  if (adminSection === "missing-prices") return reviewShell(<MissingPricesTab products={products} />);
  if (adminSection === "bulk-pricing") return reviewShell(<BulkPricingTab products={products} />);
  if (adminSection === "specials") return reviewShell(<SpecialsTab products={products} />);
  if (adminSection === "taxonomy") return reviewShell(<TaxonomyTab registry={taxonomy} source={taxonomySource} />);

  return (
    <div style={ADMIN_WRAP}>
      {/* TOP BAR with Switch View */}
      {adminTopBar}

      {/* ADMIN HERO IMAGE */}
      <div style={{ position:"relative", height:200, overflow:"hidden" }}>
        <img src="/hero/admin.jpg" alt="Admin Panel" style={{ position:"absolute", top:0, left:0, width:"100%", height:"100%", objectFit:"cover", objectPosition:"left center" }}/>
        <div style={{ position:"absolute", bottom:0, left:0, right:0, height:70, background:"linear-gradient(transparent,#000)" }}/>
      </div>

      <div style={{ height:12 }}/>
      {sectionToggle}

      {productsBody}
    </div>
  );
}
export default AdminView;

// ─── ADMIN PRODUCT ROW ───────────────────────────────────────────────────────
// Compact tappable card in the admin list. Single-line metadata combines
// type, hubs, and size count. Tap anywhere on the row → hash navigates to
// #product/{id} which AdminView shows.
const adminRowKey = (p) => p.id, adminRow = (p) => <AdminProductRow product={p} />;
function AdminProductRow({ product }) {
  const isClothing = (product.productType || "sneaker") === "clothing";
  const hubs       = getProductHubs(product);
  const hubLabel   = hubs.length ? hubs.map(h => HUB_LABELS[h] || h).join(", ") : "—";
  const sizes      = Array.isArray(product.sizes) ? product.sizes : [];
  const sizeCount  = sizes.length || (isClothing && product.stock ? Object.keys(product.stock).length : 0);
  const meta       = `${isClothing ? "Clothing" : "Sneaker"} · ${hubLabel} · ${sizeCount} size${sizeCount === 1 ? "" : "s"}`;

  return (
    <div className="r3-press prow" onClick={() => { go({ role: "admin", hash: "#product/" + product.id }); }}
         style={{
           display:"flex", alignItems:"center", gap:12,
           background:"rgba(255,255,255,.03)",
           border:"1px solid rgba(255,255,255,.07)",
           borderRadius:14, padding:"10px 14px", marginBottom:8, cursor:"pointer",
         }}>
      <ProductPhoto productId={product.id} product={product} url={product.photoUrl} photo={product.photo} size={56} radius={10}/>
      <div style={{ flex:1, minWidth:0 }}>
        <div className="sg-nm" style={{ fontSize:16, fontWeight:600, color:"#fff", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{product.name}</div>
        <div style={{ fontSize:12, color:"rgba(255,255,255,.5)", marginTop:4, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{meta}</div>
      </div>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,.3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0 }}>
        <polyline points="9 18 15 12 9 6"/>
      </svg>
    </div>
  );
}

// ─── ADMIN PRODUCT DETAIL ────────────────────────────────────────────────────
// Full-page edit surface reached via #product/{id}. Type/sizes/hubs save on
// every toggle; the name is Edit → Save (ProductNameEditor, 27 Nov 2026). Photo replace runs the
// existing compression pipeline and uploads immediately on file pick (no
// preview step; consistent with the auto-save theme). Delete prompts for
// confirmation then navigates back.
const setProductTypeCall = httpsCallable(functions, "setProductType");
const setProductNameCall = httpsCallable(functions, "setProductName");

function AdminProductDetail({ product: listProduct, allProducts = [], insightsLog, receivePrefill = null, onPrefillConsumed, onBack }) {
  // What the SERVER holds, not the device's offline copy (productSave.js).
  const product = useLiveProduct(listProduct);
  // Every field saves through here: awaited, echoed, and a failure SHOWN.
  const [saveError, setSaveError] = useState(null);
  const save = async (patch, label) => {
    const res = await saveProductPatch({ id: product.id, patch, label });
    setSaveError(res.ok ? null : res.message);
    return res.ok;
  };
  const isClothing = (product.productType || "sneaker") === "clothing";
  const productSizes = Array.isArray(product.sizes) && product.sizes.length
    ? product.sizes
    : (isClothing && product.stock ? Object.keys(product.stock) : []);
  const productHubs = getProductHubs(product);
  // Desktop workspace gate (≥1024px). Mobile keeps the single column.
  const isWide = !useIsNarrow(1024);
  // Clothing products may use letters (tops) or the waist set (bottoms); a
  // sneaker whose sizes are ≥20 is a Kids product (26–35). Infer the breakdown
  // from the product's own sizes so editing shows the right buttons.
  //
  // RUN-AWARE: the letter and adult-sneaker choice lists resolve through the
  // taxonomy registry's size runs (apparel / footwear), so a size added in the
  // admin Taxonomy tab is offerable here too — the seeded runs are
  // byte-identical to the old CLOTHING_SIZES / SNEAKER_SIZES constants, which
  // remain the hard fallback. Kids (26–35) and waist sets stay constants: they
  // are edit-surface supersets with no matching run, and pointing them at a
  // run would REMOVE options.
  const detailTaxonomy = useTaxonomy();
  const detailRuns = sizeRunsOf(detailTaxonomy.registry);
  const apparelRun = runSizes(detailRuns.apparel);
  const footwearRun = runSizes(detailRuns.footwear);
  // A product that carries a categoryKey resolves its choice list through ITS
  // OWN category's run (sizesForCat — the same resolution the Add form and the
  // save path use), so a category on a custom run offers the right sizes here
  // too. Guarded by size FAMILY: a jeans product stored with waist sizes must
  // keep the waist buttons even though its category's run is letters —
  // otherwise its real sizes would become un-offerable. (CodeRabbit, PR #491.)
  const detailCat = catByKey(detailTaxonomy.registry, product.categoryKey);
  const detailCatSizes = detailCat ? sizesForCat(detailTaxonomy.registry, detailCat) : [];
  const familyMatches = detailCatSizes.length > 0 &&
    (productSizes.length === 0 || sizeFamily(detailCatSizes) === sizeFamily(productSizes));
  const sizeChoices = isFittedCap(product) ? fittedCapChoices(productSizes)
    : familyMatches ? detailCatSizes
    : isClothing
    ? (isWaistSizeSet(productSizes) ? BOTTOMS_SIZES : (apparelRun.length ? apparelRun : CLOTHING_SIZES))
    : isKidsSizeSet(productSizes) ? KIDS_SIZES
    : (footwearRun.length ? footwearRun : SNEAKER_SIZES);

  const [galleryView, setGalleryView] = useState(null); // open the photo gallery viewer
  const photos = productPhotos(product);
  const extras = Array.isArray(product.gallery) ? product.gallery.filter(Boolean) : [];

  // Name — local draft synced from RTDB, write on blur.
  // Every code and label alias this product answers to — the two admin-only
  // identity stores folded server-side (utils/labelIdentityStore).
  const identity = useLabelIdentity();
  // Name — read-only with Edit → Save / Cancel (ProductNameEditor): through the
  // setProductName callable, same rule as Type, every rename logged. The two
  // fields a rename always re-derived ride in the same write, unchanged.
  const nameExtras = (next) => ({ ...(brandOnRename(product, next) || {}),
    // Renamed to a cap / beanie / bucket hat while filed elsewhere: re-file it
    // under Caps & Beanies in the same save (one-size products only).
    ...(headwearRenamePatch(product, next, (k) => legacyFor(detailTaxonomy.registry, k)) || {}) });

  // Photo — pick file → compress in-browser → upload → set photoUrl. No
  // preview/confirm; the upload is the action. Compression pipeline is the
  // same one used by the Add Product form (800px max-dim, step quality down
  // until <200 KB).
  const fileRef = useRef(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const handlePhotoFile = (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setPhotoUploading(true);
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = async () => {
        try {
          const MAX_DIM = 800;
          const MAX_BYTES = 200 * 1024;
          const scale = Math.min(1, MAX_DIM / img.width, MAX_DIM / img.height);
          const canvas = document.createElement("canvas");
          canvas.width  = Math.round(img.width  * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
          let dataUrl = canvas.toDataURL("image/jpeg", 0.05);
          for (let q = 0.85; q > 0.05; q = Math.round((q - 0.05) * 100) / 100) {
            const candidate = canvas.toDataURL("image/jpeg", q);
            if (candidate.length * 0.75 <= MAX_BYTES) { dataUrl = candidate; break; }
          }
          const blob = dataURLToBlob(dataUrl);
          const sRef = storageRef(storage, productPhotoObjectPath(product.id));
          // THE ONE WRITE (setPrimaryPhoto). photo.jpg is overwritten in place,
          // so the picture it holds now is copied into the photo history FIRST
          // (Undo photo brings it back) — no copy, no overwrite. The thumbnail
          // is encoded from the local blob, before photoUrl moves.
          // photoUpdatedAt: upload-time stamp for the AI Photo Studio "Recent"
          // view. Only human uploads stamp it — an approved AI re-shoot isn't
          // a new upload, so approve() deliberately leaves it alone.
          // A replaced photo makes the hi-res upload copy stale: clear it so the
          // New Arrivals pipeline generates from the photo the product now shows.
          // The full-resolution master of the new photo (photoMaster.js) —
          // best-effort here, as on the Add Product form.
          const master = await uploadPhotoMasterBestEffort(product.id, file, { by: auth.currentUser?.uid || null });
          const res = await setPrimaryPhotoInApp(product.id, {
            product, overwrites: productPhotoObjectPath(product.id), source: "edit",
            historyExtra: masterHistoryExtra,
            by: auth.currentUser?.uid || null,
            // Bounded cache (NOT immutable): photo.jpg is overwritten in place on
            // a re-shoot, so cap staleness at 7 days instead of a year.
            produce: async () => {
              await uploadBytes(sRef, blob, { contentType: "image/jpeg", cacheControl: "public, max-age=604800" });
              // An overwrite can keep the same download token, so the URL would
              // not change: the version tag makes every re-shoot a new photoUrl
              // (mirror marker, Meta-ready trigger, Shopify follow all see it).
              return `${await getDownloadURL(sRef)}&v=${Date.now()}`;
            },
            extra: (next) => ({ photoUpdatedAt: serverNowMs(), photoSourceUrl: null, photoMaster: master && next ? master.record(next) : null }),
          }, { rebuildThumb: async () => await writeProductThumb(product.id, blob, { upload: uploadThumbObject, remove: removeThumbObject }) });
          if (!res.ok) throw new Error(res.message);
        } catch (err) {
          console.error("photo upload failed:", err);
          alert("Failed to save photo. Please try again.");
        } finally {
          setPhotoUploading(false);
        }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };
  const removePhoto = async () => {
    if (!product.photoUrl) return;
    if (!window.confirm(`Remove the photo for "${product.name}"?`)) return;
    // Through the one write: the photo goes to history, so Undo photo can bring it back.
    const res = await setPrimaryPhotoInApp(product.id, { product, newUrl: null, source: "edit", by: auth.currentUser?.uid || null });
    setSaveError(res.ok ? null : res.message);
  };
  // UNDO PHOTO — the previous primary comes back everywhere at once (and the
  // photo it replaces goes to history, so the undo can itself be undone).
  const canUndoPhoto = !!undoTarget(product);
  const undoPhoto = async () => {
    setPhotoUploading(true);
    try {
      const res = await undoPrimaryPhotoInApp(product.id, { product, by: auth.currentUser?.uid || null });
      setSaveError(res.ok ? null : res.message);
    } finally { setPhotoUploading(false); }
  };

  // ── THE PRINTED BARCODE (perfume) ─────────────────────────────────────────
  // Attaches the manufacturer's own EAN to a product that already exists. Both
  // paths land in ONE atomic multi-path update (attachPrintedBarcode):
  //   • /barcodes/{code} → { productId, size:"_" }   the scan resolution
  //   • /products/{id}/printedBarcode = code          the product's own copy
  // There is NO ordering to get wrong: either the code resolves AND the record
  // names it, or neither happened. /barcodes is create-only at the rules layer
  // and needs stockRole, so without it the whole commit is refused rather than
  // half-applied. Do not split these back into sequential writes.
  //
  // NOTHING IS EVER REMOVED. The auto-generated shop code this product already
  // has stays exactly where it is, in /products/{id}/barcodes and in /barcodes,
  // so every label already stuck on stock keeps scanning. /barcodes is
  // many-to-one by design — both numbers resolve to this product, size "_".
  const [recapture, setRecapture] = useState(false);
  const [savingPrintedBarcode, setSavingPrintedBarcode] = useState(false);
  // ── DOES THE RECORD AGREE WITH THE INDEX? ─────────────────────────────────
  // The field is written only after a successful index write, but a code can
  // still drift out of the index later (a merge repoint, a hand edit, an older
  // record from before this feature). Rendering the confirmed green number
  // straight from /products would then show a barcode no scanner resolves, and
  // nothing on screen would say so. So it is CHECKED, once, on open — and the
  // check is read-only and best-effort: it can warn, never block, never write.
  // (Codex + Kimi review, PR #340.)
  const [indexWarning, setIndexWarning] = useState(null);
  // ── "NO WARNING" IS NOT "CONFIRMED" ───────────────────────────────────────
  // indexWarning is null in THREE states: the check confirmed the code, the
  // check has not resolved yet, and the check itself failed. Only the first is
  // evidence. Treating all three as confirmation meant a failed read silently
  // withheld the print sheet for the rest of the session — leaving stock with
  // a code that may not be in the index at all and no label either. An
  // explicit status makes the difference unrepresentable. (CodeRabbit, #340.)
  // The status is BOUND TO THE CODE it was computed for. A bare status survives
  // a product change for one render, so the gate could read the PREVIOUS
  // product's "confirmed" against the new product's code — the one direction
  // that is dangerous. Carrying the code makes that unrepresentable rather than
  // relying on React flushing effects first. (Kimi review, PR #340.)
  const [indexCheck, setIndexCheck] = useState({ code: null, status: "unknown" });
  const printedCode = typeof product.printedBarcode === "string" ? product.printedBarcode : null;
  // Classification is a DEPENDENCY, not just a read. The capture block below
  // re-renders from isPerfume(product) every render, so leaving it out of the
  // deps let the two disagree: a product that became a perfume never got its
  // check, and one that stopped being a perfume kept a stale warning on screen.
  // (CodeRabbit, PR #340.)
  const productIsPerfume = isPerfume(product);
  useEffect(() => {
    if (!printedCode || !productIsPerfume) {
      setIndexWarning(null);
      setIndexCheck({ code: null, status: "unknown" });
      return;
    }
    let cancelled = false;
    // Clear the PREVIOUS code's warning as the new check starts. Leaving it up
    // meant a warning about code A stayed on screen describing code B — and if
    // B's read then threw, it stayed there indefinitely, wrong.
    // (Codex review, PR #340.)
    setIndexWarning(null);
    setIndexCheck({ code: printedCode, status: "unknown" });
    inspectPrintedBarcode(printedCode, product.id)
      .then((v) => {
        if (cancelled) return;
        if (v.kind === PRINTED_ALREADY) {
          setIndexWarning(null);
          setIndexCheck({ code: printedCode, status: "confirmed" });
          return;
        }
        setIndexCheck({ code: printedCode, status: "warned" });
        setIndexWarning(
          v.kind === PRINTED_CONFLICT
            ? `${printedCode} is shown on this product but the barcode index resolves it to a DIFFERENT product. A scan will not reach this one.`
            : v.kind === PRINTED_SIZE_MISMATCH
              ? `${printedCode} resolves to this product but at size “${v.indexedSize}”, not one-size — a scan would touch the wrong stock.`
              : `${printedCode} is shown on this product but is NOT in the barcode index, so scanning it will not find anything. Photograph it again to register it.`
        );
      })
      .catch(() => { /* a failed read is not evidence of anything */ });
    return () => { cancelled = true; };
  }, [printedCode, product.id, productIsPerfume]);
  const savePrintedBarcode = async (code) => {
    setSavingPrintedBarcode(true);
    try {
      // ONE tested function owns both writes, and they are ONE atomic commit —
      // the index rows and the product's copy of the code land together or not
      // at all. There is no ordering to get wrong any more, and nothing to
      // compensate for. (Stale comment corrected — Kimi review, PR #340.)
      const attach = await attachPrintedBarcode({ productId: product.id, code });
      if (attach.ok) {
        // attach.ok is itself proof the index resolves this code to this
        // product (a fresh atomic commit, or ALREADY). The effect will NOT
        // re-run — its deps are unchanged when the same code is re-captured —
        // so the status is confirmed here or it stays "warned" forever and the
        // operator is sent to print a label they just proved unnecessary.
        // (Kimi review, PR #340.)
        setRecapture(false);
        setIndexWarning(null);
        setIndexCheck({ code, status: "confirmed" });
        return;
      }
      // TELL THE TRUTH ABOUT WHAT LANDED. An index row is PERMANENT — it cannot
      // be deleted from the client — so "nothing was changed" is false whenever
      // `indexed` is true, and would send an operator off to register a code
      // that is already registered. (Codex + Kimi review, PR #340.)
      alert(attach.indexed
        ? `${code} IS now registered to this product and scans correctly, but recording it on the ` +
          `product record failed (${attach.reason}). Reload and try again — re-capturing the same ` +
          `code is safe and will report it as already registered.`
        : `${code} was not registered: ${attach.reason}.\n\nNothing was changed.`);
    } catch (err) {
      // attachPrintedBarcode reports its own failures rather than throwing, so
      // reaching here means something unforeseen. Silence would leave the
      // capture looking like it succeeded. (CodeRabbit, PR #340.)
      console.error("printed barcode save threw:", err);
      alert(`Could not register ${code} (${err?.message || err}). Check the product before trying again.`);
    } finally {
      setSavingPrintedBarcode(false);
    }
  };
  // "Photograph it again" reopens the capture WITHOUT touching what is stored.
  // A /barcodes entry cannot be deleted from the client (the rule permits a
  // write only when the slot is empty), so an entry that has been made is
  // permanent — capturing a different code adds another one rather than
  // replacing it, and both keep resolving to this product.
  const clearPrintedBarcode = () => setRecapture(true);

  // Box photo (sneakers) — the shoe's own retail-box shot, attached to AI
  // Photo Studio HOUSE-STYLE generations so the AI reproduces the real box.
  // Gate on the SAME clothing test the backend uses (category OR productType),
  // not the size-logic `isClothing` above (productType only), so the slot never
  // shows for a category:"Clothing" item whose box the function would ignore.
  const isSneakerForBox = !(product.category === "Clothing" || (product.productType || "") === "clothing");
  const boxFileRef = useRef(null);
  const [boxUploading, setBoxUploading] = useState(false);
  const handleBoxFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setBoxUploading(true);
    try { await uploadBoxPhoto(product.id, file); }
    catch (err) { console.error("box photo upload failed:", err); alert("Failed to save the box photo. Please try again."); }
    finally { setBoxUploading(false); }
  };
  const removeBoxPhoto = async () => {
    if (!product.photoBoxUrl) return;
    if (!window.confirm(`Remove the box photo for "${product.name}"?`)) return;
    await save({ photoBoxUrl: null }, "the box photo removal");
  };

  // Type — switching to Clothing strips Hub 1 (mirrors the Add Product
  // form's setProductType helper). Double-writes `hub` for back-compat per
  // the project-broadcast-api-async/14A double-write pattern.
  // Through the setProductType callable (productSave.changeProductType): the
  // server decides the patch (Clothing still strips Hub 1 and the shoebox;
  // back to Sneaker restores the hubs it had), refuses a product with stock or
  // sales unless Junid or MC is asking, and logs who, which device and when.
  const [typeBusy, setTypeBusy] = useState(false);
  const setType = async (nextType) => {
    if (typeBusy || nextType === (product.productType || "sneaker")) return;
    setTypeBusy(true);
    const res = await changeProductType({
      id: product.id, productType: nextType, deviceId: getDeviceId(), call: setProductTypeCall,
    });
    setSaveError(res.ok ? null : res.message);
    setTypeBusy(false);
  };

  const toggleSize = (s) => {
    // Fitted caps: a new size must be 55-63 (old letters can still be removed).
    if (isFittedCap(product) && !productSizes.includes(s) && !canAddFittedCapSize(s)) {
      setSaveError("A fitted cap is saved with 55 to 63 only.");
      return;
    }
    const next = productSizes.includes(s)
      ? productSizes.filter(x => x !== s)
      : [...productSizes, s];
    save({ sizes: next }, `size ${s}`);
    // GUARANTEE ON EDIT: mint barcodes for the (possibly new) size set so editing
    // a product never leaves a size without a code. Best-effort; idempotent
    // (ensureBarcode reuses any existing slot, only newly-added sizes get a code).
    ensureBarcodes(product.id, next.length ? next : [null])
      .catch((err) => setSaveError(`Size ${s} saved, but its barcode could not be made (${err?.message || err}). Toggle it again to retry.`));
  };

  const toggleHub = (h) => {
    if (isClothing && h === "hub1") return;
    const next = productHubs.includes(h)
      ? productHubs.filter(x => x !== h)
      : [...productHubs, h];
    if (next.length === 0) return; // require ≥1 hub
    save({ hubs: next }, "the hubs");
  };

  // POS Phase 2: local drafts for the two price fields so the input still
  // works while typing (decimals, partial values like "12."). Synced from
  // RTDB on mount and on external change, written back on blur. Empty input
  // → write null so the POS reader sees "not set" instead of 0.
  const [stockPriceDraft,  setStockPriceDraft]  = useState(typeof product.stockPrice  === "number" ? String(product.stockPrice)  : "");
  const [retailPriceDraft, setRetailPriceDraft] = useState(typeof product.retailPrice === "number" ? String(product.retailPrice) : "");
  useEffect(() => { setStockPriceDraft( typeof product.stockPrice  === "number" ? String(product.stockPrice)  : ""); }, [product.stockPrice]);
  useEffect(() => { setRetailPriceDraft(typeof product.retailPrice === "number" ? String(product.retailPrice) : ""); }, [product.retailPrice]);
  const revertPriceDraft = (field) => {
    if (field === "stockPrice")  setStockPriceDraft( typeof product.stockPrice  === "number" ? String(product.stockPrice)  : "");
    if (field === "retailPrice") setRetailPriceDraft(typeof product.retailPrice === "number" ? String(product.retailPrice) : "");
  };
  // Serialized: one price save in flight at a time (CodeRabbit, PR #355) — two
  // interleaved saves could each record a stale `from` and land out of order.
  // Both inputs are disabled while a save runs.
  const [priceSaving, setPriceSaving] = useState(false);
  // THE product price save (productPriceSave.saveProductPrices) — the one
  // copy shared with the Marketing card, Missing prices and the New Arrivals
  // card: through the guarded batch path, audited under a batchId, refused if
  // the product is on special (its retailPrice IS the special price; end the
  // special first so wasPrice can't go stale). 0, negatives and junk are
  // reverted (the POS contract: a price is unset/null, never 0). Retail below
  // the stock price asks first.
  const savePrice = async (field, draft) => {
    const plan = planProductPriceEdit(product, { [field]: draft });
    if (!plan.ok) { revertPriceDraft(field); return; }
    if (!Object.keys(plan.to).length) return; // unchanged — nothing to write or record
    if (priceSaving) { revertPriceDraft(field); return; } // one save at a time
    setPriceSaving(true);
    try {
      const label = `Edit: ${product.name || product.id}`;
      let res = await saveProductPrices(product, { [field]: draft }, { label });
      if (!res.ok && res.needsConfirm) {
        if (!window.confirm(res.error)) { revertPriceDraft(field); return; }
        res = await saveProductPrices(product, { [field]: draft }, { label, confirmed: true });
      }
      if (!res.ok) {
        revertPriceDraft(field);
        if (res.code === "on_special") alert(res.error);
        else setSaveError(`Could not save the ${field === "stockPrice" ? "stock price" : "retail price"}: ${res.error}`);
      }
    } finally { setPriceSaving(false); }
  };
  const toggleShoebox = () => {
    if (isClothing) return; // clothing never has a shoebox
    const next = !(product.hasShoeBoxOption === true);
    save({ hasShoeBoxOption: next }, "the shoebox option");
  };

  // POS Phase 2 (scanner workflow): sku + barcode are auto-assigned at
  // create time (reserveNextSkuAndBarcode + addProduct) and are displayed
  // read-only here. Editing would break the sequential invariant the POS
  // scanner workflow depends on, so there are intentionally no setters.
  // Legacy / backfilled values appear here exactly as stored; products that
  // pre-date the backfill render as "—" until PR B's script runs.

  const handleDelete = () => {
    if (!window.confirm(`Delete "${product.name}"? This cannot be undone.`)) return;
    deleteProductFromFirebase(product.id);
    onBack();
  };

  // Activity line — "Last sold X days ago · N orders all-time" from
  // insights_log (orders/{id} is daily-counter-ephemeral so can't be trusted
  // for historical aggregates; see project-insights-past-days-pattern memory).
  const activity = useMemo(() => {
    // By id, then by this name or a previous one (utils/productActivity.js).
    const productLog = eventsForProduct(insightsLog, product, allProducts);
    const placed     = productLog.filter(e => e.action === "placed");
    const sold       = productLog.filter(e => e.action === "collected" || e.action === "ready");
    let lastSoldLabel = "Never sold";
    if (sold.length > 0) {
      const ts = sold[0].timestamp; // log is sorted newest-first
      if (ts) {
        const daysAgo = Math.floor((serverNowMs() - new Date(ts).getTime()) / (24*60*60*1000));
        if (daysAgo <= 0)    lastSoldLabel = "Last sold today";
        else if (daysAgo === 1) lastSoldLabel = "Last sold yesterday";
        else                 lastSoldLabel = `Last sold ${daysAgo} days ago`;
      }
    }
    return `${lastSoldLabel} · ${placed.length} order${placed.length === 1 ? "" : "s"} all-time`;
  }, [insightsLog, allProducts, product.id, product.name, product.previousNames]);

  // Restock-existing (Stock rework): the same optional per-size receive as the
  // product-add form, for a product already in the system (re-orders arrive
  // constantly). Its own explicit action — independent of the edits above and
  // never required. Posts `received` movements into the default receiving
  // warehouse via applyMovement; soft-warns (no block) if the user lacks the
  // stockRole the rules require.
  const [recvOpen, setRecvOpen] = useState(false);
  const [recvQtys, setRecvQtys] = useState({});
  const [recvLoc, setRecvLoc] = useState(""); // destination — NO default; must be picked before receiving
  // ── ARRIVING FROM THE DUPLICATE PANEL ────────────────────────────────────
  // The operator typed a name that was already in the catalogue, tapped the
  // product, and everything they had entered travelled with them: the
  // destination, the sizes and the quantities. Nothing was created and nothing
  // was received — this only OPENS the section with their work in it, so the
  // receive is still their own deliberate tap on the same button as always.
  //
  // Sizes that this product does not have cannot be carried (receiving into one
  // would invent a stock cell), so they are named on screen. A silent drop here
  // means eleven units received against a belief of fourteen, surfacing weeks
  // later as a shortfall nobody can explain.
  const [prefillDropped, setPrefillDropped] = useState([]);
  const prefillKey = receivePrefill ? `${receivePrefill.productId}:${receivePrefill.loc}:${JSON.stringify(receivePrefill.qtys || {})}` : null;
  useEffect(() => {
    if (!receivePrefill || receivePrefill.productId !== product.id) return;
    const { carried, dropped } = splitPrefillSizes(receivePrefill.qtys, productSizes);
    setRecvQtys(carried);
    setPrefillDropped(dropped);
    // The destination is carried VERBATIM — "stock lands at the location
    // selected, unchanged". An empty one stays empty and the button stays
    // disabled, exactly as it does for any other receive.
    setRecvLoc(receivePrefill.loc || "");
    setRecvOpen(true);
    if (onPrefillConsumed) onPrefillConsumed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillKey, product.id]);
  const [recvBusy, setRecvBusy] = useState(false);
  const [recvMsg,  setRecvMsg]  = useState(null);
  const [lastReceived, setLastReceived] = useState(null); // { productId, productName, items:[{size,added}] }
  const [printOpen, setPrintOpen] = useState(false);
  // Initial Distribution Wizard: opens after a receive into Central (every
  // receiving event qualifies — owner decision). Print sheet follows on close.
  const [distribOpen, setDistribOpen] = useState(false);
  const recvRegistry = useLocations();
  const flashRecv = (ok, text) => { setRecvMsg({ ok, text }); setTimeout(() => setRecvMsg(null), 4000); };
  const doReceive = async () => {
    const entries = productSizes
      .map(s => [s, parseInt(recvQtys[s], 10)])
      .filter(([, n]) => Number.isFinite(n) && n > 0);
    if (!entries.length) return;
    if (!recvLoc) return flashRecv(false, "Choose a destination location to receive into first.");
    setRecvBusy(true);
    let ok = 0, fail = 0; const savedItems = [];
    // Every size is its own cell: written at the same time, not one after the
    // other (S25-FASTSAVE — the wait is the slowest size, not their sum). Same
    // movement, same cell, same ledger row as before.
    // Lane = the real cell key (two spellings of one size share a lane). A
    // deactivated product goes one size at a time, so the first receive
    // reactivates it exactly once, as before (Sonnet stock review, #1108).
    const results = await runPerCell(entries, ([size]) => stockSizeKey(size),
      ([size, n]) => applyMovement({ type: "received", productId: product.id, size, qty: n, to: recvLoc }),
      product.deactivated ? { concurrency: 1 } : undefined);
    entries.forEach(([size, n], i) => {
      if (results[i] && results[i].ok) { ok++; savedItems.push({ size, added: n }); }
      else fail++;
    });
    setRecvBusy(false);
    setRecvQtys({});
    const locLabel = labelFor(recvLoc, recvRegistry);
    if (fail) flashRecv(false, `${ok} received, ${fail} failed — you may not have stock permission (stockRole).`);
    else flashRecv(true, `Received ${ok} size${ok > 1 ? "s" : ""} into ${locLabel}.`);
    if (savedItems.length) {
      // A product that uses the barcode printed on its own box gets NO label
      // step: the print sheet mints a shop code on open (ensureBarcodes), which
      // would both undo the capture and hand the operator a sticker to put over
      // a working barcode. Distribution is still offered; only printing is not.
      // Suppress the label ONLY when the index has CONFIRMED that this exact
      // code resolves to this product. Decided by one pure, fully tested
      // function so loading, failure, staleness and a product change cannot
      // each be got subtly wrong at two call sites.
      const usesPrintedBarcode = labelIsRedundant(printedCode, indexCheck);
      // THE PAYLOAD IS ALWAYS KEPT. Discarding it here meant the decision was
      // frozen at receive time: if the code was confirmed then, lastReceived
      // went null, and a later close of the distribution wizard could ask for
      // the print sheet — which cannot render without a payload. Stock that had
      // become unscannable in the meantime would get no label at all. Keep the
      // payload; let the gate decide when to OPEN. (Codex review, PR #340.)
      setLastReceived({ productId: product.id, productName: product.name, photoUrl: product.photoUrl ?? null, items: savedItems });
      // S69 (Junid 11 Dec 12:36): a sneaker or clothing item received into
      // Central never opens the old Initial Distribution wizard — it gets the
      // intake pop-up (restock call). Every other category keeps the wizard.
      if (recvLoc === "central" && intakeDistributes(product)) requestIntakePopup(product);
      if (recvLoc === "central" && !intakeDistributes(product)) setDistribOpen(true);
      else if (!usesPrintedBarcode) setPrintOpen(true);
    }
  };

  const sectionTitle = { fontSize:12, fontWeight:600, color:"rgba(255,255,255,.5)", textTransform:"uppercase", letterSpacing:"0.06em", padding: isWide ? "14px 2px 8px" : "24px 18px 8px" };
  const card         = { background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.07)", borderRadius:14, margin: isWide ? 0 : "0 14px", overflow:"hidden" };
  const cardInner    = { padding:"14px 16px" };

  // Section cards — shared by the mobile column and the desktop two-column flow.
  const detailSections = (
    <>
      <div style={{ breakInside:"avoid" }}>
      {/* PHOTO */}
      <div style={sectionTitle}>Photo{photos.length > 1 ? ` · ${photos.length}` : ""}</div>
      <div className="prow" style={card}>
        <div style={{ ...cardInner, display:"flex", alignItems:"center", gap:14 }}>
          <div onClick={photos.length ? () => setGalleryView(photos) : undefined}
               title={photos.length > 1 ? `View ${photos.length} photos` : (photos.length ? "View photo" : undefined)}
               style={{ cursor: photos.length ? "zoom-in" : "default" }}>
            <ProductPhoto productId={product.id} product={product} url={product.photoUrl} photo={product.photo} size={140} radius={12} full/>
          </div>
          <div style={{ flex:1, display:"flex", flexDirection:"column", alignItems:"flex-start", gap:8 }}>
            <input ref={fileRef} type="file" accept="image/*" onChange={handlePhotoFile} style={{ display:"none" }} />
            <button onClick={() => fileRef.current?.click()} disabled={photoUploading}
                    style={{ background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:14, fontWeight:600, padding:"10px 14px", borderRadius:10, cursor: photoUploading ? "not-allowed" : "pointer", textAlign:"center", opacity: photoUploading ? 0.5 : 1 }}>
              {photoUploading ? "Uploading…" : "Replace photo"}
            </button>
            {product.photoUrl && (
              <button onClick={removePhoto} disabled={photoUploading} data-destructive=""
                      style={{ background:"rgba(180,40,40,.08)", border:"1px solid rgba(180,40,40,.25)", color:"#FF8888", fontSize:14, fontWeight:600, padding:"10px 14px", borderRadius:10, cursor: photoUploading ? "not-allowed" : "pointer", textAlign:"center", opacity: photoUploading ? 0.5 : 1 }}>
                Remove photo
              </button>
            )}
            {canUndoPhoto && (
              <button onClick={undoPhoto} disabled={photoUploading} title="Put the previous photo back"
                      style={{ background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.18)", color:"rgba(255,255,255,.8)", fontSize:14, fontWeight:600, padding:"10px 14px", borderRadius:10, cursor: photoUploading ? "not-allowed" : "pointer", textAlign:"center", opacity: photoUploading ? 0.5 : 1 }}>
                ↶ Undo photo
              </button>
            )}
          </div>
        </div>
        {extras.length > 0 && (
          <div style={{ ...cardInner, paddingTop:0, display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
            <span style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,.35)", letterSpacing:1 }}>EXTRA ANGLES</span>
            {extras.map((u, k) => (
              <img key={u} src={u} alt="" onClick={() => setGalleryView(photos.length ? photos : [u])}
                   style={{ width:46, height:46, objectFit:"cover", borderRadius:9, background:"#fff", border:"1px solid rgba(255,255,255,.12)", cursor:"zoom-in" }} />
            ))}
          </div>
        )}
        {/* BOX PHOTO — sneakers only. Attached automatically to house-style AI
            re-shoots so the generated scene shows the REAL retail box. */}
        {isSneakerForBox && (
          <div style={{ ...cardInner, display:"flex", alignItems:"center", gap:10, borderTop:"1px solid rgba(255,255,255,.05)", paddingTop:12 }}>
            {product.photoBoxUrl
              ? <img src={product.photoBoxUrl} alt="Box" onClick={() => setGalleryView([product.photoBoxUrl])}
                     style={{ width:46, height:46, objectFit:"cover", borderRadius:9, background:"#fff", border:"1px solid rgba(255,255,255,.12)", cursor:"zoom-in", flexShrink:0 }}/>
              : <span style={{ width:46, height:46, borderRadius:9, border:"1px dashed rgba(255,255,255,.22)", color:"rgba(255,255,255,.28)", fontSize:16, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>▣</span>}
            <span style={{ flex:1, minWidth:0 }}>
              <span style={{ display:"block", fontSize:12.5, fontWeight:600, color:"rgba(255,255,255,.8)" }}>Box photo</span>
              <span style={{ display:"block", fontSize:10.5, color:"rgba(255,255,255,.4)", marginTop:1 }}>Used by AI house-style shots to show the real retail box.</span>
            </span>
            <input ref={boxFileRef} type="file" accept="image/*" onChange={handleBoxFile} style={{ display:"none" }}/>
            <button onClick={() => boxFileRef.current?.click()} disabled={boxUploading}
                    style={{ background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:12, fontWeight:600, padding:"8px 12px", borderRadius:9, cursor: boxUploading ? "not-allowed" : "pointer", opacity: boxUploading ? 0.5 : 1, flexShrink:0 }}>
              {boxUploading ? "Uploading…" : product.photoBoxUrl ? "Replace" : "＋ Add"}
            </button>
            {product.photoBoxUrl && (
              <button onClick={removeBoxPhoto} disabled={boxUploading}
                      style={{ background:"transparent", border:"1px solid rgba(180,40,40,.25)", color:"#FF8888", fontSize:12, fontWeight:600, padding:"8px 12px", borderRadius:9, cursor: boxUploading ? "not-allowed" : "pointer", flexShrink:0 }}>
                Remove
              </button>
            )}
          </div>
        )}
        {/* FIND BOX / UPLOAD BOX (S38-BOXFIX, 6 Dec 2026): the brand box library's box for this shoe, or a photo of
            its box (saved here and, if ticked, for every shoe of the brand). Never the product's own photo. */}
        {hasBoxTools(product) && product.id && (
          <div data-testid="product-boxtools" style={{ ...cardInner, display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", paddingTop:4 }}>
            <FindBox r={{ pid: product.id, name: product.name }} kind={boxKindOf(product)} api={productBoxApi} style={{ background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:12, fontWeight:600, padding:"8px 12px", borderRadius:9, cursor:"pointer" }} />
            <UploadBox pid={product.id} kind={boxKindOf(product)} api={productBoxApi} style={{ background:"rgba(60,110,255,.12)", border:"1px solid rgba(60,110,255,.3)", color:"#4A7FFF", fontSize:12, fontWeight:600, padding:"8px 12px", borderRadius:9, cursor:"pointer" }} />
          </div>
        )}
      </div>
      {galleryView && <GalleryLightbox photos={galleryView} onClose={() => setGalleryView(null)} />}

      {/* NAME */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Name</div>
      <div style={card}>
        <div style={cardInner}>
          <ProductNameEditor key={product.id} product={product} allProducts={allProducts} call={setProductNameCall}
                             deviceId={getDeviceId()} buildExtras={nameExtras}
                             beforeSave={() => seedSearchIdentityFrom(product)} />
        </div>
      </div>

      {/* STYLE CODE AND LABEL ALIASES ─────────────────────────────────────
          Owner spec 2026-08-23: the code has to be readable off the product
          page, not only off the label, so a code can be read here and its twin
          found in the merge search. Every code this product answers to — its
          own field, its /style_code_index claim, sibling claims and code
          aliases — plus every label wording filed against it. Each chip copies
          itself in one tap. Read-only: this page never files an identity, the
          register and count passes do. */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Style code</div>
      <div style={card}>
        <div style={cardInner}>
          <IdentityLine {...identityFor(product, identity.map)}
                        emptyText={identity.ready ? "No style code, claim or label alias on record" : "Loading…"} />
        </div>
      </div>

      {/* TYPE */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Type</div>
      <div style={card}>
        <div style={{ display:"flex", padding:"6px" }}>
          {[["sneaker","Sneaker"],["clothing","Clothing"]].map(([val, label]) => {
            const on = (product.productType || "sneaker") === val;
            return (
              <button key={val} onClick={() => setType(val)} disabled={typeBusy}
                      style={{ flex:1, padding:"10px 0", borderRadius:10, border:"none", cursor: typeBusy ? "default" : "pointer", fontSize:14, fontWeight:600, opacity: typeBusy ? 0.6 : 1,
                               background: on ? "var(--sky-fill)" : "transparent",
                               color: on ? "#4A7FFF" : "rgba(255,255,255,.55)" }}>
                {label}
              </button>
            );
          })}
        </div>
        <div style={{ padding:"0 12px 10px", fontSize:11.5, color:"rgba(255,255,255,.4)", lineHeight:1.4 }}>
          {typeBusy ? "Changing…" : "A product with stock or sales can only have its Type changed by an owner or a manager. Every change is logged."}
        </div>
      </div>

      {/* SIZES */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Available sizes</div>
      <div style={card}>
        <div style={{ ...cardInner, display:"flex", gap:6, flexWrap:"wrap" }}>
          {sizeChoices.map(s => {
            const on = productSizes.includes(s);
            return (
              <button aria-pressed={on} key={s} onClick={() => toggleSize(s)}
                      style={{ padding:"7px 14px", borderRadius:8, border:`1px solid ${on ? "#4A7FFF" : "rgba(255,255,255,.1)"}`, background: on ? "var(--sky-fill)" : "rgba(255,255,255,.03)", color: on ? "#4A7FFF" : "rgba(255,255,255,.7)", cursor:"pointer", fontSize:13, fontWeight:600 }}><SizeTag size={s} item={product} /></button>
            );
          })}
        </div>
      </div>

      {/* RECEIVE STOCK (restock existing) — Stock rework. Optional per-size
          receive into a chosen location for a re-order; independent of the edits
          above, never required. Mirrors the product-add opening-stock section. */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Receive stock</div>
      <div style={card}>
        <div style={cardInner}>
          <button onClick={() => setRecvOpen(o => !o)}
            style={{ display:"flex", alignItems:"center", gap:8, width:"100%", textAlign:"left", background:"transparent", border:"none", color:"#bbb", cursor:"pointer", fontSize:13, fontWeight:600, padding:0 }}>
            <span style={{ color:"#6A9FFF", transform: recvOpen ? "rotate(90deg)" : "none", transition:"transform .15s", display:"inline-block" }}>▸</span>
            Add re-order quantities <span style={{ color:"#555", fontWeight:500, fontStyle:"italic" }}>· optional</span>
          </button>
          {recvOpen && (
            <div style={{ marginTop:14 }}>
              {/* Destination — required, no default. Must be picked before receiving. */}
              <div style={{ marginBottom:12 }}>
                <div style={{ fontSize:11, color:"#888", textTransform:"uppercase", letterSpacing:".04em", marginBottom:4 }}>Receive into <span style={{ color:"#F87171" }}>*required</span></div>
                <LocationPicker registry={recvRegistry} value={recvLoc} onChange={setRecvLoc} filter={transferTargets} />
              </div>
              {productSizes.length === 0 ? (
                <div style={{ color:"#666", fontSize:13 }}>Add sizes above first.</div>
              ) : (
                <SizeQtyGrid sizes={sizeChoices.filter(s => productSizes.includes(s))} values={recvQtys} onChange={(s, v) => setRecvQtys(q => ({ ...q, [s]: v }))} />
              )}
              <button onClick={doReceive} disabled={recvBusy || !recvLoc}
                style={{ ...bBlue, padding:"0.55rem 1.25rem", marginTop:14, opacity: (recvBusy || !recvLoc) ? 0.5 : 1 }}>
                {recvBusy ? "Receiving…" : recvLoc ? `Receive into ${labelFor(recvLoc, recvRegistry)}` : "Pick a destination first"}
              </button>
              {prefillDropped.length > 0 && (
                <div style={{ marginTop:10, fontSize:12.5, fontWeight:600, color:"#FBBF24", lineHeight:1.5 }}>
                  {prefillDropped.join(", ")} could not be carried over — this product does not have {prefillDropped.length === 1 ? "that size" : "those sizes"}.
                  Add {prefillDropped.length === 1 ? "it" : "them"} to its size list above first if it should.
                </div>
              )}
              {recvMsg && <div style={{ marginTop:10, fontSize:12.5, fontWeight:600, color: recvMsg.ok ? "#4ADE80" : "#FF9B9B" }}>{recvMsg.text}</div>}
              <div style={{ fontSize:11, color:"#666", marginTop:8 }}>
                Posts <span style={{ color:"#4ADE80" }}>received</span> movements; changes nothing else on this product.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* PRICING — POS Phase 2. Two optional ZAR price inputs (saved on blur)
          plus a shoebox checkbox. Blank input is allowed and writes null. */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Pricing (ZAR)</div>
      <div style={card}>
        <div style={{ display:"flex", padding:"0", borderBottom:"1px solid rgba(255,255,255,.06)" }}>
          <div style={{ flex:1, padding:"14px 16px", borderRight:"1px solid rgba(255,255,255,.06)" }}>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.45)", textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:4 }}>Stock Price</div>
            <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="—"
                   value={stockPriceDraft} disabled={priceSaving}
                   onChange={e => setStockPriceDraft(e.target.value)}
                   onBlur={() => savePrice("stockPrice", stockPriceDraft)}
                   onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                   style={{ width:"100%", background:"transparent", border:"none", outline:"none", color:"#fff", fontSize:17, fontWeight:500, padding:0, fontFamily:"inherit" }}/>
          </div>
          <div style={{ flex:1, padding:"14px 16px" }}>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.45)", textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:4 }}>Retail Price</div>
            <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="—"
                   value={retailPriceDraft} disabled={priceSaving}
                   onChange={e => setRetailPriceDraft(e.target.value)}
                   onBlur={() => savePrice("retailPrice", retailPriceDraft)}
                   onKeyDown={e => { if (e.key === "Enter") e.target.blur(); }}
                   style={{ width:"100%", background:"transparent", border:"none", outline:"none", color:"#fff", fontSize:17, fontWeight:500, padding:0, fontFamily:"inherit" }}/>
          </div>
        </div>
        <div style={{ padding:"0 16px" }}><PriceFlag pid={product.id} categoryKey={product.categoryKey} stockPrice={stockPriceDraft} retailPrice={retailPriceDraft} /></div>
        {/* Shoebox option — sneakers only; clothing never ships with one. */}
        {!isClothing && (
        <div onClick={toggleShoebox}
             style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"14px 16px", cursor:"pointer" }}>
          <div style={{ fontSize:15, color:"#fff", fontWeight:500 }}>Shoebox option</div>
          <div style={{
            width:24, height:24, borderRadius:6,
            background: product.hasShoeBoxOption === true ? "#4A7FFF" : "rgba(255,255,255,.06)",
            border:     product.hasShoeBoxOption === true ? "none" : "1px solid rgba(255,255,255,.18)",
            display:"flex", alignItems:"center", justifyContent:"center",
          }}>
            {product.hasShoeBoxOption === true && (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12"/>
              </svg>
            )}
          </div>
        </div>
        )}
      </div>

      {/* IDENTIFIERS — POS Phase 2 (scanner workflow). Read-only display of
          the sku + barcode auto-assigned at create time. Editing is
          intentionally not exposed: a manual change would break the
          sequential invariant the POS scanner workflow depends on. Legacy
          products that pre-date the backfill render "—" until PR B runs. */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Identifiers</div>
      <div style={card}>
        <div style={{ display:"flex", padding:"0" }}>
          <div style={{ flex:1, padding:"14px 16px", borderRight:"1px solid rgba(255,255,255,.06)" }}>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.45)", textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:4 }}>Barcode</div>
            <div style={{ color:"#fff", fontSize:17, fontWeight:500, fontFamily:"'SF Mono', Menlo, monospace" }}>
              {(typeof product.barcode === "string" && product.barcode.trim().length > 0) ? product.barcode : "—"}
            </div>
          </div>
          <div style={{ flex:1, padding:"14px 16px" }}>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.45)", textTransform:"uppercase", letterSpacing:"0.05em", marginBottom:4 }}>SKU</div>
            <div style={{ color:"#fff", fontSize:17, fontWeight:500, fontFamily:"'SF Mono', Menlo, monospace" }}>
              {(typeof product.sku === "string" && product.sku.trim().length > 0) ? product.sku : "—"}
            </div>
          </div>
        </div>
        {/* ── THE PRINTED BARCODE — PERFUME ONLY ─────────────────────────────
            Perfume that pre-dates this feature already has an auto-generated
            shop code; capturing the manufacturer's EAN here ADDS a second
            /barcodes entry pointing at the same product and size. The shop code
            is never removed or replaced, so labels already stuck on stock keep
            scanning, and either number resolves to this product. */}
        {isPerfume(product) && (
          <div style={{ borderTop:"1px solid rgba(255,255,255,.06)", padding:"14px 16px" }}>
            {indexWarning && (
              <div style={{ marginBottom:10, background:"rgba(248,113,113,.09)", border:"1px solid rgba(248,113,113,.4)",
                            borderRadius:11, padding:"10px 12px", fontSize:12.5, color:"#FFC9C9", lineHeight:1.5 }}>
                ⚠️ {indexWarning}
              </div>
            )}
            <PrintedBarcodeCapture
              productId={product.id}
              products={allProducts}
              value={(recapture || !printedCode) ? null : printedCode}
              busy={savingPrintedBarcode}
              onCapture={savePrintedBarcode}
              onClear={clearPrintedBarcode}
            />
          </div>
        )}
      </div>

      {/* HUBS — iOS-style grouped list */}

      </div>
      <div style={{ breakInside:"avoid" }}>
      <div style={sectionTitle}>Hubs</div>
      <div style={card}>
        {/* Sections: every hub in the network registry (Hub 3 serves Pine and Concrete). */}
        {warehouseHubGroups(currentNetwork()).flatMap((g) => g.items).filter((h) => h.id !== TRIAL_HUB).map(({ id: val, label }, i) => {
          const disabled = isClothing && val === "hub1";
          const on       = productHubs.includes(val) && !disabled;
          const isLast   = i === 2;
          return (
            <div key={val}>
              <div onClick={() => !disabled && toggleHub(val)}
                   style={{
                     display:"flex", alignItems:"center", justifyContent:"space-between",
                     padding:"14px 16px",
                     cursor: disabled ? "not-allowed" : "pointer",
                     opacity: disabled ? 0.4 : 1,
                   }}>
                <div style={{ fontSize:15, color:"#fff", fontWeight:500 }}>{label}</div>
                <div style={{
                  width:24, height:24, borderRadius:6,
                  background: on ? "#4A7FFF" : "rgba(255,255,255,.06)",
                  border: on ? "none" : "1px solid rgba(255,255,255,.18)",
                  display:"flex", alignItems:"center", justifyContent:"center",
                }}>
                  {on && (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"/>
                    </svg>
                  )}
                </div>
              </div>
              {!isLast && <div style={{ height:1, background:"rgba(255,255,255,.06)", margin:"0 16px" }}/>}
            </div>
          );
        })}
      </div>
      {isClothing && (
        <div style={{ padding:"8px 18px 0", fontSize:12, color:"rgba(255,255,255,.4)", fontStyle:"italic" }}>
          Clothing cannot be stocked at Hub 1.
        </div>
      )}

      {/* DELETE */}
      <div style={{ height:1, background:"rgba(255,255,255,.08)", margin:"32px 14px 16px" }}/>
      <div style={{ padding:"0 14px 28px" }}>
        <button onClick={handleDelete} data-destructive=""
                style={{ width:"100%", background:"rgba(220,38,38,.1)", border:"1px solid rgba(220,38,38,.35)", color:"#F87171", fontSize:15, fontWeight:600, padding:"14px", borderRadius:12, cursor:"pointer" }}>
          Delete product
        </button>
      </div>

      {/* Initial Distribution Wizard — after a receive into Central. Closing
          it (skip or done) opens the print sheet. */}
      {distribOpen && (
        <InitialDistributionWizard
          product={product}
          // Same no-label rule, stated explicitly here too: a product carrying
          // the barcode printed on its box never gets a print sheet, because
          // opening one mints a shop code via ensureBarcodes.
          onClose={() => {
            setDistribOpen(false);
            // Re-decided HERE, from the status as it stands NOW — the product
            // may have changed in another session while the wizard was open.
            if (!labelIsRedundant(printedCode, indexCheck)) setPrintOpen(true);
          }}
        />
      )}
      {/* Inline Print-barcodes sheet (#73), surfaced after a re-order receive. */}
      {printOpen && lastReceived && (
        <BarcodePrint
          product={{ id: lastReceived.productId, name: lastReceived.productName, photoUrl: lastReceived.photoUrl }}
          items={lastReceived.items}
          onClose={() => setPrintOpen(false)}
        />
      )}
      </div>
    </>
  );
  // Two-column CSS multi-column on desktop (each section kept intact via
  // break-inside), single column on mobile.
  const detailColumns = (
    <>
      {/* A save that did not land says so, in red, until the next one does. */}
      {saveError && (
        <div role="alert" data-product-save-error=""
             style={{ margin:"0 16px 12px", padding:"10px 12px", borderRadius:10, background:"rgba(248,113,113,.1)",
                      border:"1px solid rgba(248,113,113,.45)", color:"#F87171", fontSize:13.5, lineHeight:1.4,
                      display:"flex", gap:10, alignItems:"flex-start" }}>
          <span style={{ flex:1 }}>{saveError}</span>
          <button onClick={() => setSaveError(null)} aria-label="Dismiss"
                  style={{ background:"transparent", border:"none", color:"#F87171", fontSize:16, cursor:"pointer", padding:0 }}>✕</button>
        </div>
      )}
      <div style={{ columnCount: isWide ? 2 : 1, columnGap: 28 }}>
        {detailSections}
      </div>
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px) — rail with product summary + main pane. ──
  if (isWide) {
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"250px minmax(0,1fr)", overflow:"hidden" }}>
        {/* RAIL */}
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 15px 18px", display:"flex", flexDirection:"column", gap:12, overflow:"auto" }}>
          <div data-legacy-header="" style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 3px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button className="one-back" onClick={onBack} style={{ display:"flex", alignItems:"center", gap:7, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.65)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
            All products
          </button>
          <div style={{ display:"flex", justifyContent:"center", padding:"4px 0" }}>
            <div onClick={photos.length ? () => setGalleryView(photos) : undefined} style={{ cursor: photos.length ? "zoom-in" : "default" }}>
              <ProductPhoto productId={product.id} product={product} url={product.photoUrl} photo={product.photo} size={168} radius={16} full/>
            </div>
          </div>
          <div>
            <div style={{ fontSize:15, fontWeight:800, color:"#fff", lineHeight:1.25 }}>{product.name}</div>
            <div style={{ fontSize:11.5, color:"rgba(233,238,255,.45)", marginTop:5, lineHeight:1.4 }}>{activity}</div>
          </div>
          <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
            <span style={{ fontSize:10.5, fontWeight:700, color:"#9DBCFF", background:"rgba(74,127,255,.12)", border:"1px solid rgba(74,127,255,.25)", borderRadius:7, padding:"3px 9px", textTransform:"capitalize" }}>{product.productType || "sneaker"}</span>
            <span style={{ fontSize:10.5, fontWeight:700, color:"rgba(233,238,255,.6)", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", borderRadius:7, padding:"3px 9px" }}>{productSizes.length} size{productSizes.length !== 1 ? "s" : ""}</span>
            <span style={{ fontSize:10.5, fontWeight:700, color:"rgba(233,238,255,.6)", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", borderRadius:7, padding:"3px 9px" }}>{productHubs.length} hub{productHubs.length !== 1 ? "s" : ""}</span>
          </div>
          <div style={{ flex:1 }} />
          <button onClick={handleDelete} data-destructive="" style={{ background:"rgba(220,38,38,.1)", border:"1px solid rgba(220,38,38,.35)", color:"#F87171", fontSize:12.5, fontWeight:700, padding:"10px", borderRadius:11, cursor:"pointer", fontFamily:FONT }}>Delete product</button>
        </aside>
        {/* MAIN */}
        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 32px 16px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4, lineHeight:1.2 }}>{product.name}</div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", marginTop:3 }}>{activity}</div>
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"14px 32px 48px" }}>
            <div style={{ maxWidth:980, margin:"0 auto" }}>
              {detailColumns}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* TOP BAR with back chevron */}
      <div className="one-back" style={{ padding:"4px var(--id-edge) 8px", display:"flex", alignItems:"center" }}>
        <button type="button" className="id-btn" onClick={onBack}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6"/>
          </svg>
          Products
        </button>
      </div>

      {/* HEADER */}
      <div style={{ padding:"4px 18px 8px" }}>
        <div style={{ fontSize:22, fontWeight:700, color:"#fff", lineHeight:1.2 }}>{product.name}</div>
        <div style={{ fontSize:13, color:"rgba(255,255,255,.45)", marginTop:6 }}>{activity}</div>
      </div>

      {detailColumns}
    </div>
  );
}
