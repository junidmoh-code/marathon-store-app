// ─── ENGINE: the product list, its search and filters, and adding a product (P19 list, P20 add flow) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect } from "react";
import { ref, get } from "firebase/database";
import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { database, storage, auth } from "../firebase";
import { adminListFilter } from "../components/admin/adminSearch";
import { productPhotoObjectPath } from "../utils/productPhotoPaths";
import { prepareProductPhoto } from "../utils/productPhotoEncode";
import { guideFor, missingPhotoSteps } from "../components/admin/photoGuides.js";
import { writeProductThumb } from "../utils/productThumb";
import { uploadPhotoMasterBestEffort } from "../utils/photoMasterBrowser";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import { getDeviceId } from "../device/deviceId";
import { acceptProductDraft, startProductOutbox, outbox as productOutbox } from "../createProduct/outboxBrowser";
import { serverCreateProductOn } from "../createProduct/flag";
import { useInsightsWindow } from "../insights/useInsightsWindow";
import { setUpdateBusy } from "../update/updateChecker";
import { brandInfo, TOP_CATEGORIES, UNCATEGORIZED, UNCATEGORIZED_TOP, topCategory, isPerfume } from "../utils/productCategory";
import { usePermissions } from "../components/PermissionsContext";
import { useBrandCheckCount } from "../components/concrete/BrandCheckTab";
import { canVerifyBrand, useConcreteLiveSet } from "../components/concrete/concreteStore";
import { BRAND_CHECK_TAB } from "../config/temporaryCards";
import { answerStyleCodeSibling, recordLabelCodes } from "../components/stock/hubCleanupStore";
import { extractDominantColours } from "../utils/dominantColours";
import { applyMovement, setCellState } from "../components/stock/applyMovement";
import { labelFor } from "../components/stock/locations";
import { useLocations } from "../components/stock/useStock";
import { intakeDistributes } from "../components/stock/intakeKinds";
import { requestIntakePopup } from "../components/stock/intakeRestock";
import { ensureBarcodes } from "../components/stock/barcodeStore";
import { attachPrintedBarcode } from "../components/stock/printedBarcodeStore";
import { fittedCapSizesValid } from "../utils/fittedCapSizes";
import { catByKey, isOneSize, legacyFor, needsAssignment, isAssignable } from "../utils/productTaxonomy";
import { headwearCategoryKeyFor } from "../utils/headwearCategory.js";
import { sizesForCat } from "../utils/sizeRuns";
import { buildNewProduct, stampStyleCodeProvenance } from "../utils/newProductRecord";
import { saveFailureMessage } from "../utils/saveFailureMessage";
import { useTaxonomy } from "../components/admin/useTaxonomy";
import { receiveEntries, zeroEntries } from "../components/admin/SizeQtyBoxes";
import { exactRowsOf, createAnywayPrompt, gatherExactTotals } from "../components/admin/duplicateGate";
import { rankCandidates } from "../utils/productDupMatch";
import { onceAtATime } from "../utils/onceAtATime";
import { productTotals } from "../components/stock/networkTotalsStore";
import { useStyleCodeConfig } from "../components/admin/useStyleCodeConfig";
import { styleCodeProgress } from "../utils/styleCodeCapture";
import { claimStyleCode, claimFailureMessage, writeProductThenClaim, CLAIM_OK, CLAIM_TAKEN } from "../utils/styleCodeClaim";
import {
  uploadThumbObject, removeThumbObject, useAuthReady, reserveNextSkuAndBarcode, mintAndVerifyFallbackBarcode, operatorError, addProductToFirebase,
  logInsight, ALL_TIME_START, ALL_TIME_END, useSaDayTick, parseProductHash, useIsNarrow, AdminProductRow,
} from "./core";

const today_useAdminEngine = { get startProductOutbox() { return startProductOutbox; } };
export function useAdminEngine({ products, orders, onExit }, { startProductOutbox = today_useAdminEngine.startProductOutbox } = {}) {/*@lift useAdminEngine*/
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
  const [showAdd, setShowAdd] = useState(false);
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
  const [productSearch, setProductSearch] = useState("");
  // Admin product list is split by top-level CATEGORY so every real category
  // (Footwear / Clothing / Accessories / Perfume, plus an Uncategorized catch-all)
  // is reachable — not just sneakers/clothing. Driven off topCategory (the real
  // `category` field), so a future 5th category surfaces automatically. Defaults
  // to Footwear.
  const [typeFilter, setTypeFilter] = useState("Footwear");
  // Admin section: the product list vs the AI name-cleanup review screen.
  // Persist the active admin tab so a refresh keeps you on the same page (role is
  // already persisted via localStorage; this keeps the section too).
  const [adminSection, setAdminSection] = useState(() => {
    try { return localStorage.getItem("marathon_admin_section") || "products"; } catch { return "products"; }
  });
  useEffect(() => { try { localStorage.setItem("marathon_admin_section", adminSection); } catch { /* storage off */ } }, [adminSection]);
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
  //    browser back clears it. Listener stays mounted for the whole view. ──
  const [detailId, setDetailId] = useState(() => parseProductHash());
  useEffect(() => {
    const onHashChange = () => setDetailId(parseProductHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);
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
  const filteredProducts = useMemo(() => {
    return adminListFilter(products, productSearch, typeFilter);
  }, [products, productSearch, typeFilter]);

  // THE LIST'S ROWS, BUILT ONCE PER LIST — not once per keystroke. Every tap
  // and letter in the Add Product form is state on this component, and the
  // list under the form is every product in the tab (1,000+): rebuilding it
  // each time was the lag on picking a category (measured 2 Dec 2026: ~90 ms
  // of script per tap at 4x CPU, almost all of it these rows). The same
  // elements are handed back until the list itself changes, so React skips
  // them outright.
  const productRows = useMemo(
    () => filteredProducts.map(p => <AdminProductRow key={p.id} product={p} />),
    [filteredProducts],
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
  const detailProduct = detailId ? products.find(p => p.id === detailId) : null;/*@end useAdminEngine*/
  return {
    adminUser, adminPerm, canBrandCheck, showBrandCheck, brandCheckCount, concreteLive, showAdd, setShowAdd, form, setForm, shoeboxTouched,
    setShoeboxTouched, intake, setIntake, categoryChosen, setCategoryChosen, styleCodeConfig, styleCodeStats, recvQtys, setRecvQtys, recvLoc, setRecvLoc,
    saveAttempted, setSaveAttempted, saving, setSaving, lastReceived, setLastReceived, printOpen, setPrintOpen, distribProduct, setDistribProduct,
    distribUsesPrintedBarcode, setDistribUsesPrintedBarcode, recvRegistry, dupLocationIds, receivePrefill, setReceivePrefill, fileInputRef,
    productSearch, setProductSearch, typeFilter, setTypeFilter, adminSection, setAdminSection, pendingCategoryCount, missingPriceCount,
    assignCategoryCount, detailId, setDetailId, adminSaDay, adminAuthReady, insightsLog, isWide, taxonomy, taxonomySource, selectedCat, formSizes,
    formOneSize, formLegacy, formIsClothing, formIsPerfume, useAutoBarcode, addProductRef, addProductGuard, resetAddProductForm, acceptedDraftKeys,
    addFormTyped, addFormBusy, fixDraft, openReceivedFollowUp, openReceivedRef, formBusyRef, fixDraftRef, onFixDraft, onDraftReceived, addProduct,
    addProductOnce, toggleHub, selectCategory, toggleShoebox, filteredProducts, productRows, categoryTabs, photoPrepSeq, applyProductPhotoFile,
    handleImageUpload, handleGuidedPhoto, detailProduct,
  };
}
