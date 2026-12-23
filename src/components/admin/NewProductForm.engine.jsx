// ─── ENGINE of NewProductForm.jsx ───
// Moved out of NewProductForm.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useNewProductFormEngine: what the new product form still needs before it can be saved
import { totalUnits } from "./SizeQtyBoxes.jsx";
import { guideFor, missingPhotoSteps } from "./photoGuides.js";


export function useNewProductFormEngine({
  styleCode, suggestedImageUrl, onChangeStyleCode,
  form, setForm,
  taxonomy, taxonomySource,
  selectedCat, formSizes, formOneSize, formIsClothing,
  selectCategory, toggleHub, toggleShoebox,
  recvQtys, setRecvQtys,
  recvLoc, setRecvLoc, recvRegistry,
  fileInputRef, handleImageUpload, onGuidedPhoto,
  products, isPerfume, onCapturePrintedBarcode, onClearPrintedBarcode, onUseAutoBarcode,
  nameSuggestions,
  saving, saveAttempted, onSave,
}) {/*@lift useNewProductFormEngine*/
  const nameOk = !!form.name.trim();
  const catOk = !!selectedCat;
  const hubsOk = form.hubs.length > 0;
  const locOk = !!recvLoc;
  // ── PERFUME: THE BARCODE IS AN ANSWER, NOT A DEFAULT ──────────────────────
  // Perfume boxes already carry a real EAN, so the save waits for one of two
  // deliberate answers: the printed code was captured, or the operator tapped
  // the fallback because it would not read. Neither is assumed. Every other
  // category is untouched — its barcode auto-generates on save exactly as before.
  const barcodeOk = !isPerfume || !!form.printedBarcode || !!form.printedBarcodeAuto;
  // ── THE SIZE RUN IS CHOSEN, NOT ASSUMED (owner fix 3, 2026-08-06) ──────────
  // The category defines what sizes are POSSIBLE; the operator taps the ones
  // this product actually comes in. Default: nothing selected — a deliberate
  // act. One-size categories skip the selector ("_" sentinel, unchanged).
  const sizeRun = Array.isArray(form.sizeRun) ? form.sizeRun : [];
  const chosenSizes = formOneSize ? formSizes : formSizes.filter((sz) => sizeRun.includes(String(sz)));
  const sizesOk = formOneSize || chosenSizes.length > 0;
  const toggleRunSize = (sz) => {
    setForm((f) => {
      const cur = Array.isArray(f.sizeRun) ? f.sizeRun : [];
      return { ...f, sizeRun: cur.includes(sz) ? cur.filter((x) => x !== sz) : [...cur, sz] };
    });
    // Deselecting clears the quantity too — the unit total must never count a
    // size the save will not persist.
    setRecvQtys((q) => (sizeRun.includes(sz) ? { ...q, [sz]: "" } : q));
  };
  // ── GUIDED PHOTOS (owner spec 2026-10-02) ─────────────────────────────────
  // Footwear gets two REQUIRED guided steps (shoe + its box); clothing one
  // optional garment step; everything else keeps the plain photo button. The
  // guide is chosen off the CATEGORY KEY (photoGuides → footwearLine), so a
  // console rename never changes it. `photoMissing` is the "why can't I save"
  // list — empty for every category that requires no photo.
  const photoGuide = guideFor({ categoryKey: form.categoryKey, isClothing: formIsClothing });
  const photoMissing = missingPhotoSteps(photoGuide, form);
  const photosOk = photoMissing.length === 0;
  const canSave = !saving && nameOk && catOk && hubsOk && locOk && sizesOk && barcodeOk && photosOk;
  const units = totalUnits(Object.fromEntries(chosenSizes.map((sz) => [sz, recvQtys[sz]])));
  const sizeCount = chosenSizes.length;/*@end useNewProductFormEngine*/
  return {
    nameOk, catOk, hubsOk, locOk, barcodeOk, sizeRun, chosenSizes, sizesOk, toggleRunSize, photoGuide, photoMissing, photosOk, canSave, units, sizeCount,
  };
}
