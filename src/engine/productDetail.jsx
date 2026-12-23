// ─── ENGINE: one product: photo, name, type, sizes, receive, prices, hubs, delete ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useRef, useMemo } from "react";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage, auth } from "../firebase";
import { productPhotoObjectPath } from "../utils/productPhotoPaths";
import { dataURLToBlob } from "../utils/productPhotoEncode";
import { writeProductThumb } from "../utils/productThumb";
import { setPrimaryPhotoInApp, undoPrimaryPhotoInApp } from "../utils/primaryPhotoBrowser";
import { uploadPhotoMasterBestEffort } from "../utils/photoMasterBrowser";
import { masterHistoryExtra } from "../utils/photoMaster";
import { undoTarget } from "../utils/primaryPhoto";
import { serverNowMs } from "../utils/serverTime";
import { getDeviceId } from "../device/deviceId";
import { runPerCell } from "../utils/perCellParallel";
import { stockSizeKey } from "../utils/sizeKey";
import { brandOnRename } from "../utils/brands.js";
import { eventsForProduct } from "../utils/productActivity.js";
import { isPerfume } from "../utils/productCategory";
import { useLabelIdentity } from "../utils/labelIdentityStore";
import { changeProductType, saveProductPatch, useLiveProduct } from "../components/admin/productSave";
import { applyMovement } from "../components/stock/applyMovement";
import { labelFor } from "../components/stock/locations";
import { useLocations } from "../components/stock/useStock";
import { intakeDistributes } from "../components/stock/intakeKinds";
import { requestIntakePopup } from "../components/stock/intakeRestock";
import { ensureBarcodes } from "../components/stock/barcodeStore";
import { attachPrintedBarcode, inspectPrintedBarcode, labelIsRedundant } from "../components/stock/printedBarcodeStore";
import { PRINTED_ALREADY, PRINTED_CONFLICT, PRINTED_SIZE_MISMATCH } from "../utils/eanBarcode";
import { isFittedCap, fittedCapChoices, canAddFittedCapSize } from "../utils/fittedCapSizes";
import { catByKey, legacyFor } from "../utils/productTaxonomy";
import { headwearRenamePatch } from "../utils/headwearCategory.js";
import { sizesForCat, sizeRunsOf, runSizes, sizeFamily } from "../utils/sizeRuns";
import { useTaxonomy } from "../components/admin/useTaxonomy";
import { splitPrefillSizes } from "../components/admin/duplicateGate";
import { saveProductPrices, planProductPriceEdit } from "../components/admin/productPriceSave";
import {
  uploadThumbObject, removeThumbObject, uploadBoxPhoto, productPhotos, deleteProductFromFirebase, CLOTHING_SIZES, BOTTOMS_SIZES, isWaistSizeSet,
  KIDS_SIZES, isKidsSizeSet, getProductHubs, SNEAKER_SIZES, useIsNarrow, setProductTypeCall,
} from "./core";

export function useProductDetailEngine({ product: listProduct, allProducts = [], insightsLog, receivePrefill = null, onPrefillConsumed, onBack }) {/*@lift useProductDetailEngine*/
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
  const cardInner    = { padding:"14px 16px" };/*@end useProductDetailEngine*/
  return {
    product, saveError, setSaveError, save, isClothing, productSizes, productHubs, isWide, detailTaxonomy, detailRuns, apparelRun, footwearRun,
    detailCat, detailCatSizes, familyMatches, sizeChoices, galleryView, setGalleryView, photos, extras, identity, nameExtras, fileRef, photoUploading,
    setPhotoUploading, handlePhotoFile, removePhoto, canUndoPhoto, undoPhoto, recapture, setRecapture, savingPrintedBarcode, setSavingPrintedBarcode,
    indexWarning, setIndexWarning, indexCheck, setIndexCheck, printedCode, productIsPerfume, savePrintedBarcode, clearPrintedBarcode, isSneakerForBox,
    boxFileRef, boxUploading, setBoxUploading, handleBoxFile, removeBoxPhoto, typeBusy, setTypeBusy, setType, toggleSize, toggleHub, stockPriceDraft,
    setStockPriceDraft, retailPriceDraft, setRetailPriceDraft, revertPriceDraft, priceSaving, setPriceSaving, savePrice, toggleShoebox, handleDelete,
    activity, recvOpen, setRecvOpen, recvQtys, setRecvQtys, recvLoc, setRecvLoc, prefillDropped, setPrefillDropped, prefillKey, recvBusy, setRecvBusy,
    recvMsg, setRecvMsg, lastReceived, setLastReceived, printOpen, setPrintOpen, distribOpen, setDistribOpen, recvRegistry, flashRecv, doReceive,
    sectionTitle, card, cardInner,
  };
}
