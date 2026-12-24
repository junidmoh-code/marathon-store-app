// ─── ADD PRODUCT (S145-REDESIGN, P20-add) ─────────────────────────────────────
// Today's Add Product, step by step: what is it (category), the style code gate
// for the categories that need one, then the product form. Every rule, read and
// write is the old code's: useAdminEngine (src/engine/admin.jsx, through the
// host) holds the form and the save; each step's own logic is the lifted engine
// beside its old file (StyleCodeGate.engine.jsx and the rest). This file only
// draws, and passes on the same handlers AdminView passes today.
//
// Lifted handlers, used as they are: AdminView's Continue after the category and the
// gate's onProceed (makeCategoryContinue, makeGateProceed), StyleCodeGate's no-code
// bypass and "a new colourway of this code" (makeBypassConfirm, makeNewColourway).
// AdminView's onAddStock and the printed barcode's onCapture / onClear are lifted too (makeAddStockInstead,
// makeCaptureBoxBarcode, makeClearBoxBarcode). Still written out here (marked "as AdminView"): Cancel, and onPick
// (makePickExisting sets a hash the new nav reads as Back); StyleCodeGate's "already have it" target, worked out inline
// in its drawing (a sum, which the lifter cannot move; marked "as StyleCodeGate").
import React, { useEffect, useRef, useState } from "react";
import { EXEMPT_REASONS, STYLE_CODE_LOOKUP_ENABLED } from "../../config/styleCode";
import { formatStyleCodeForDisplay, isKnownStyleCodeFormat } from "../../utils/styleCode";
import { serverNowMs } from "../../utils/serverTime";
import { headwearCategoryKeyFor } from "../../utils/headwearCategory.js";
import { ONE_SIZE_SENTINEL, catByKey, groupedCategories, isAssignable } from "../../utils/productTaxonomy.js";
import { VALID_HUBS } from "../../utils/newProductRecord";
import { locationName } from "../../utils/networkRegistry";
import { currentNetwork } from "../../utils/networkStore";
import { labelFor, transferTargets } from "../../components/stock/locations.js";
import { cachedTotals, totalsFailed } from "../../components/stock/networkTotalsStore.js";
import { LabelCamera } from "../../components/stock/TongueLabelReader";
import {
  BLOCK_CLAIM_UNAVAILABLE, BLOCK_PRODUCT_UNAVAILABLE, BYPASS_NEEDS_DUPLICATE_CHECK, BYPASS_NEEDS_NAME, BYPASS_NEEDS_REASON,
  TARGET_CHOOSE, TARGET_READY, orderCandidatesByColourway, resolveAddStockTarget,
} from "../../components/admin/styleCodeGateLogic";
import { makeCategoryContinue } from "../../engine/adminCategoryContinue";
import { makeGateProceed } from "../../engine/adminGateProceed";
import { makeAddStockInstead } from "../../engine/adminAddStockInstead";
import { makeCaptureBoxBarcode } from "../../engine/adminCaptureBoxBarcode";
import { makeClearBoxBarcode } from "../../engine/adminClearBoxBarcode";
import { makeBypassConfirm, makeNewColourway, useStyleCodeGateEngine } from "../../components/admin/StyleCodeGate.engine.jsx";
import { useStyleCodeBypassEngine } from "../../components/admin/StyleCodeBypass.engine.jsx";
import { useNewProductFormEngine } from "../../components/admin/NewProductForm.engine.jsx";
import { rowReasons, useDuplicateSuggestEngine } from "../../components/admin/DuplicateSuggestPanel.engine.jsx";
import { DUP_RESOLVED, totalsKnowable } from "../../components/admin/duplicateGate.js";
import { usePrintedBarcodeEngine } from "../../components/admin/PrintedBarcodeCapture.engine.jsx";
import { groupForDisplay } from "../../components/admin/PrintedBarcodeCapture.jsx";
import { usePriceFlagEngine } from "../../components/admin/PriceFlag.engine.jsx";
import GuidedPhotoCamera, { cameraStreamAvailable } from "../../components/admin/GuidedPhotoCamera.jsx";
import { stepFilled } from "../../components/admin/photoGuides.js";
import { useRoot } from "../engine";
import { useAdmin as useAddEngine } from "../hosts/P19-catalogue.jsx";   // the one AdminView engine, P19's host
import { Button, Cover, Group, Icon, NavRow, Page, Photo, Row, Sheet, SkeletonRows, SwitchRow, cx } from "../kit";
import { CameraCover, CheckRow, Field, NumberField, PickerRow } from "../parts";
import { useNav, useScreen } from "../nav";
import { ProductPic } from "./shared";
import { CandidateRows, Lead, Note, NOT_TESTED, NotTested, PrintStep, mayWrite, useDistributeWhenAsked, useOpenProduct } from "./P20-add-parts.jsx";
import { BARCODE_TYPED, DUP_ADD_CTA, HubsFooter, NEW_COLOURWAY, PickMark, PoseThumb, photoHeader } from "./P20-add-more.jsx";

const Step = ({ children }) => <span className="nx-t-fn nx-l2">{children}</span>;
const Foot = ({ children }) => <div className="nx-foot">{children}</div>;

export function AddProduct() {
  const H = useAddEngine(), app = useRoot(), nav = useNav(), scr = useScreen(), open = useOpenProduct();
  // This screen IS the open form (AdminView's showAdd). After a save the engine closes it; this
  // screen then waits where the old one did, and opens Share Out or the print step when the
  // engine asks, as AdminView opened them.
  const wasOpen = useRef(false), going = useRef(false);
  useEffect(() => { if (H && !H.showAdd && !wasOpen.current) H.setShowAdd(true); }, [H]);
  const showAdd = !!H?.showAdd;
  if (showAdd) wasOpen.current = true;
  useDistributeWhenAsked(H, "replace");
  if (!H) return <Page title="Add Product"><SkeletonRows n={4} photo={0} /></Page>;
  if (!showAdd && wasOpen.current && !going.current) return <AfterSave H={H} app={app} />;

  const leave = (fn) => (...a) => { going.current = true; fn(...a); };
  // as AdminView: Cancel on the first two steps closes the form, keeping what was typed.
  const cancel = leave(() => { H.setShowAdd(false); H.setCategoryChosen(false); nav.pop(); });
  // The gate found the product — no new record; stock is added on its own page. AdminView's own handler (lifted)
  // closes the form; it is given no id, so it does not set today's "#product/<id>": a hash change fires popstate,
  // which the new app's nav takes as Back. The product's page is opened by nav instead.
  const onAddStock = leave((productId) => {
    makeAddStockInstead({ setShowAdd: H.setShowAdd, setIntake: H.setIntake, setCategoryChosen: H.setCategoryChosen })(null);
    if (productId) open(app, productId);
  });
  if (!H.categoryChosen) return <CategoryStep H={H} onCancel={cancel} />;
  if (!H.intake) return <GateStep H={H} products={app?.products || []} onCancel={cancel} onAddStock={onAddStock} />;
  // as AdminView: today's onPick (makePickExisting) word for word but for its last line, window.location.hash =
  // "product/" + p.id, which the new app's nav would take as Back; the product's page is opened by nav instead.
  // The detail engine takes the prefill from AdminView's receivePrefill, as today. Checked by P20-add.test.jsx.
  return <FormStep H={H} app={app} onPicked={leave(/*@copy makePickExisting*/(p) => {
                if (!p?.id) return;
                H.setReceivePrefill({ productId: p.id, loc: H.recvLoc, qtys: H.recvQtys, at: serverNowMs() });
                H.setShowAdd(false); H.setIntake(null); H.setCategoryChosen(false);
                open(app, p.id);
              }/*@end makePickExisting*/)} />;
}

/** Saved: the product is on its way (the outbox). Today's list under the form is Still Saving. */
function AfterSave({ H, app }) {
  return (
    <Page title="Add Product" footer={<Foot><Button data-act="add-another" onClick={() => H.setShowAdd(true)}>Add Another Product</Button></Foot>}>
      <PrintStep H={H} app={app} />
      <Note tone="good">Saved. It goes to the server by itself — nothing is lost if the connection drops. If stock arrived at Central, Share Out opens here when it lands.</Note>
      <Group><NavRow to="products.add.saving" title="Still Saving" icon="clock" /></Group>
    </Page>
  );
}

// ── STEP 1: WHAT IS IT? (CategoryFirstStep, C194, C195) ──
/** The category list as today's select shows it: by group, a misconfigured one there but off, a key that is no longer usable named. */
function categoryOptions(registry, value) {
  const out = [];
  if (value && !isAssignable(registry, value)) { const r = catByKey(registry, value); out.push({ value, label: `${r ? r.label : value} — unavailable, pick again`, disabled: true }); }
  for (const g of groupedCategories(registry)) for (const c of g.options) { const ok = isAssignable(registry, c.key); out.push({ value: c.key, label: ok ? c.label : `${c.label} — misconfigured, fix in console`, sub: g.label, disabled: !ok }); }
  return out;
}
function CategoryPicker({ H, error }) {
  return <div data-act="category" style={{ display: "contents" }}><PickerRow label="Category" title="Category" placeholder="Select a category…" options={categoryOptions(H.taxonomy, H.form.categoryKey)} value={H.form.categoryKey || null} onChange={H.selectCategory} search error={error} /></div>;
}
const Fallback = ({ long }) => <Note tone="warn">{`Using the built-in category list. The live registry could not be read.${long ? " Any category added or changed in the console recently may be missing or out of date here." : ""} Reload before adding products if you are not sure.`}</Note>;

function CategoryStep({ H, onCancel }) {
  const { ready } = H.styleCodeConfig, value = H.form.categoryKey;
  const chosen = !!value && !!ready;   // as CategoryFirstStep: never route on the default list
  const willGate = chosen && Array.isArray(H.styleCodeConfig.enforced) && H.styleCodeConfig.enforced.includes(value);
  // AdminView's own Continue (lifted, engine/adminCategoryContinue.jsx): no style code → straight to the form.
  const go = makeCategoryContinue({ setCategoryChosen: H.setCategoryChosen, form: H.form, styleCodeConfig: H.styleCodeConfig, setIntake: H.setIntake });
  return (
    <Page title="Add Product" context={<Step>Step 1 · What is it?</Step>}
      footer={<Foot><Button data-act="continue" disabled={!chosen} onClick={go}>{ready ? "Continue" : "Loading…"}</Button><Button kind="plain" data-act="cancel" onClick={onCancel}>Cancel</Button></Foot>}>
      {H.taxonomySource === "fallback" && <Fallback />}
      <Group header="Category · Required" footer="This sets the sizes and how the product is handled everywhere else."><CategoryPicker H={H} /></Group>
      <Lead className={willGate ? "nx-amber" : undefined}>{chosen ? (willGate ? "Next: the style code from the inside-tongue label." : "No style code needed for this category — you'll go straight to the details.") : "\u00a0"}</Lead>
    </Page>
  );
}

// ── STEP 2 FOR SNEAKERS: THE STYLE CODE GATE (C214-C219, C213, C312) ──
function GateStep({ H, products, onCancel, onAddStock }) {
  // AdminView's own onProceed (lifted, engine/adminGateProceed.jsx): the code goes to the form; a fetched name fills the name.
  const onProceed = makeGateProceed({ setIntake: H.setIntake, setForm: H.setForm });
  const G = useStyleCodeGateEngine({ onCancel, onProceed, onAddStock, products });
  const [labelCam, setLabelCam] = useState(false);   // the tongue-label camera, full screen (parts/camera.jsx)
  const code = G.result?.displayCode || formatStyleCodeForDisplay(G.normalised);
  const page = (footer, body) => <Page title="Add Sneaker" context={<Step>Step 1 of 2 · Style code</Step>} footer={<Foot>{footer}</Foot>}>{body}</Page>;
  const back = (text, fn) => <Button kind="plain" data-act="back" onClick={fn}>{text}</Button>;
  const similar = (warn) => G.similarStep && G.similarStep.suggestions.length > 0 && <><Note tone="warn">{warn(G.similarStep.suggestions.length)}</Note><CandidateRows suggestions={G.similarStep.suggestions} onPick={(p) => onAddStock(p.id)} /></>;
  const codeLine = <Group><Row title="Style Code" value={<span className="nx-num">{code}</span>} /></Group>;

  if (G.step === "similar" && G.similarStep) return page(<>
    <Button kind="tint" data-act="new-shoe" onClick={() => { G.setSimilarStep(null); onProceed(G.similarStep.payload); }}>None of These — It's a New Shoe</Button>
    {back("Different Code", () => { G.setSimilarStep(null); G.setStep("enter"); })}
  </>, <>
    <Note tone="warn">{`Check before creating a new product. ${G.similarStep.suggestions.length === 1 ? "One product in the catalogue looks like this code's shoe." : `${G.similarStep.suggestions.length} products in the catalogue look like this code's shoe.`} A duplicate splits one shoe's stock across two records — if it's one of these, add stock to it instead.`}</Note>
    <CandidateRows suggestions={G.similarStep.suggestions} onPick={(p) => onAddStock(p.id)} />
  </>);

  if (G.step === "existing") return <Existing G={G} products={products} onAddStock={onAddStock} onProceed={onProceed} page={page} back={back} />;

  if (G.step === "found") { const m = G.result.model || {}; return page(<>
    <Button data-act="confirm" onClick={G.confirmFetched}>Confirm — This Is It</Button>
    <Button kind="grey" data-act="reject" onClick={G.rejectFetched}>Not This Shoe — Enter It Myself</Button>
  </>, <>
    {G.result.correctedFrom && <Note tone="warn">{`Read ${formatStyleCodeForDisplay(G.result.correctedFrom)} off the label, but that's not a real code. ${G.result.displayCode} is, and it's one character away. Check the tongue label before confirming.`}</Note>}
    <Lead>Is this the shoe in your hand?</Lead>
    <div className="nx-hero" style={{ display: "grid", placeItems: "center" }}>{m.imageUrl ? <Photo src={m.imageUrl} size="100%" radius={0} /> : <span className="nx-t-sub nx-l2">No catalogue photo</span>}</div>
    <div style={{ padding: "16px var(--m-side) 20px", display: "grid", gap: 4 }}>
      <h2 className="nx-t-t2" style={{ margin: 0 }}>{[m.brand, m.model].filter(Boolean).join(" ") || "Unnamed"}</h2>
      {m.colorwayName && <span className="nx-t-sub nx-l2">{m.colorwayName}</span>}
      <span className="nx-t-fn nx-l2 nx-num">{G.result.displayCode}</span>
    </div>
    {similar((n) => `We may already have this shoe. The code is close to ${n === 1 ? "one product" : `${n} products`} in our own catalogue. If it's one of these, add stock to it instead of confirming a new record.`)}
    <Lead>Rejecting keeps the style code and opens a blank form. Nothing is saved until you save it.</Lead>
  </>); }

  if (G.step === "unavailable") return page(<>
    <Button data-act="retry" disabled={!!G.busy || !mayWrite("add.lookup")} onClick={() => { if (!mayWrite("add.lookup")) return; G.lookup(); }}>{G.busy === "resolving" ? "Checking…" : "Try the Lookup Again"}</Button><NotTested job="add.lookup" />
    {!G.result?.claimOrphaned && <Button kind="grey" data-act="anyway" onClick={G.rejectFetched}>Add It Anyway — Enter the Details</Button>}
    {back("Back", () => { G.setStep("enter"); G.setResult(null); })}
  </>, <>
    <Note tone="warn">Couldn't check the catalogue just now — so we can't tell you whether we already have this shoe. You can still add it: if this style code turns out to belong to an existing product, the save will stop and point you at it.</Note>
    {G.error && <Note tone="bad">{G.error}</Note>}
    {codeLine}
  </>);

  if (G.step === "unknown") return page(<>
    <Button data-act="details" onClick={G.rejectFetched}>Enter the Details</Button>
    {back("Different Code", () => { G.setStep("enter"); G.setResult(null); })}
  </>, <>
    <Note>Not in the catalogue. Nothing's wrong — plenty of stock isn't listed. Enter the details by hand; the style code is saved with it.</Note>
    {codeLine}
    {similar(() => "But check these first. Some brands print a different code per size, and a one-character misread looks exactly like a new code. If it's one of these, add stock instead of creating a duplicate.")}
  </>);

  // ── ENTER ──
  return (
    <>
      {page(<>
        <Button data-act="lookup" disabled={!G.canSubmit || !mayWrite("add.lookup")} onClick={() => { if (!mayWrite("add.lookup")) return; G.lookup(); }}>{G.busy === "resolving" ? "Checking…" : STYLE_CODE_LOOKUP_ENABLED ? "Continue" : "Save This Code and Continue"}</Button><NotTested job="add.lookup" />
        <Button kind="plain" data-act="cancel" onClick={onCancel}>Cancel</Button>
      </>, <>
        <Note>Sneakers arrive without boxes, so there's no barcode. Use the style code on the inside-tongue label — it's how we tell one colourway from another.{!STYLE_CODE_LOOKUP_ENABLED && " The code is saved with the product. We're not looking it up against the catalogue yet, so you go straight to the details."}</Note>
        <Group header="Photograph the Tongue Label">
          {/* Switched on: this app's button and its full-screen camera (parts/camera.jsx), which runs today's
              TongueLabelReader as it is, with the same onCode / onTokens. Off: the reader is not mounted at all. */}
          {mayWrite("add.readlabel") ? <>
            <Row button icon="camera" title="Photograph the Tongue Label" disabled={!!G.busy} data-act="read-label" onClick={() => setLabelCam(true)} />
            <CameraCover open={labelCam} reader="label" title="Tongue Label" onClose={() => setLabelCam(false)}
              onRead={(...a) => { setLabelCam(false); if (mayWrite("add.readlabel")) G.takeLabelRead(...a); }} onTokens={(...a) => { setLabelCam(false); if (mayWrite("add.readlabel")) G.takeLabelTokens(...a); }} />
          </>
            : <Row icon="camera" title={<span className="nx-l2">Photograph the Tongue Label</span>} sub={NOT_TESTED} data-act="read-label" />}
          {G.labelPhoto && <Row title={G.photoMatchesCode ? "Label photo kept with the code" : "Label photo not kept"} sub={G.photoMatchesCode ? null : "The code was changed after this photo, so it is no longer kept as evidence for it. Retake it to attach a label photo."}
            right={G.labelPhoto.dataUrl ? <Photo src={G.labelPhoto.dataUrl} size={56} style={{ opacity: G.photoMatchesCode ? 1 : 0.4 }} /> : null} />}
        </Group>
        {G.readNote && <Note tone={G.readNote.tone}>{G.readNote.text}</Note>}
        <Group header="Or Type It In" footer={G.normalised ? `Will be saved as ${G.normalised}${isKnownStyleCodeFormat(G.normalised) ? "" : " · unusual format, but we'll still look it up"}` : "\u00a0"}>
          <Field label="Style Code" data-testid="style-code" placeholder="CT8527-016" value={G.typed} autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="go"
            onChange={(t) => { G.setTyped(t); G.setPhotoForCode(null); }} onEnter={() => { if (G.canSubmit && mayWrite("add.lookup")) G.lookup(); }} />
        </Group>
        {G.error && <Note tone="bad">{G.error}</Note>}
        {/* A subordinate link, as today: the bypass must not look as easy as doing the job properly. */}
        <Group><Row title={<span className="nx-l2">This shoe has no style code</span>} chevron data-act="no-code" onClick={() => G.setBypassOpen(true)} /></Group>
      </>)}
      <Bypass open={G.bypassOpen} products={products} onCancel={() => G.setBypassOpen(false)}
        // StyleCodeGate's own onConfirm (lifted): the exemption is recorded so the bypass rate is countable.
        onConfirm={makeBypassConfirm({ onProceed })} />
    </>
  );
}

/** "We already have this shoe": the target must be certain (as StyleCodeGate's drawing works it out). */
function Existing({ G, products, onAddStock, onProceed, page, back }) {
  const { result, existing, claimedProduct, productById, selectedProductId, labelExtras, photoMatchesCode } = G;
  const target = resolveAddStockTarget({ claim: result.claim, owners: result.owners, existingProducts: existing, products, selectedId: selectedProductId });
  const mustChoose = target.kind === TARGET_CHOOSE, ready = target.kind === TARGET_READY;
  const unstampedOwners = mustChoose ? target.options.filter((id) => !existing.some((p) => p.id === id)).map(productById).filter(Boolean) : [];
  const cards = orderCandidatesByColourway(existing.length || unstampedOwners.length ? [...existing, ...unstampedOwners] : (claimedProduct ? [claimedProduct] : []), labelExtras && photoMatchesCode ? labelExtras.colorway : null);
  const ownerCount = Array.isArray(result.owners) ? result.owners.length : 0;
  return page(<>
    <Button data-act="add-stock" disabled={!ready} onClick={ready ? () => onAddStock(target.productId) : undefined}>{mustChoose ? "Select a Product First" : "Add Stock to This Product"}</Button>
    <div style={{ display: "grid", gap: 8 }}>
      {result.claim?.productId && <Button kind="plain" data-act="new-colourway" onClick={makeNewColourway({ onProceed, provenance: G.provenance, result, labelExtras, photoMatchesCode })}>{NEW_COLOURWAY}</Button>}
      {back("Different Code", () => { G.setStep("enter"); G.setResult(null); G.setSelectedProductId(null); })}
    </div>
  </>, <>
    <Note tone="good">We already have this shoe. Add stock to it rather than creating a second record.</Note>
    {ownerCount > 1 && !result.duplicate && <Note>{`${ownerCount} colourways share this style code — that's how this stock is labelled, nothing is wrong. Pick the one you're holding.`}</Note>}
    {result.duplicate && <Note tone="warn">{`${existing.length} products share this style code. That's been flagged for review — nothing has been merged or changed.`}</Note>}
    {mustChoose && <Note tone="warn">Which one are you holding? Tap it. Stock will only go where you say — adding it to the wrong one is very hard to spot later.</Note>}
    <div className="nx-group"><div className="nx-group__b">{cards.map((p) => {
      const full = productById(p.id) || p, chosen = ready ? target.productId === p.id : selectedProductId === p.id;
      const selectable = mustChoose && target.options.includes(p.id) && !!productById(p.id);
      return (
        <div key={p.id} className="nx-item" style={{ "--nx-ph": "64px" }} data-existing={p.id}>
          {selectable && <button type="button" className="nx-item__tap" aria-pressed={chosen} aria-label={`This one: ${full.name || "Unnamed product"}`} onClick={() => G.setSelectedProductId(p.id)} />}
          <ProductPic product={full} size={64} />
          <span className="nx-row__t">
            <span className="nx-clip2">{full.name || "Unnamed product"}</span>
            <span className="nx-t-fn nx-l2 nx-num">{result.displayCode}{full.category ? ` · ${full.category}` : ""}</span>
            {ready && target.basis === "claim" && target.productId === p.id && <span className="nx-t-fn nx-green">This code is registered to this product</span>}
          </span>
          {selectable ? <PickMark chosen={chosen} /> : chosen && <Icon name="check" size={20} className="nx-green" />}
        </div>
      );
    })}</div></div>
    {target.kind === "blocked" && <Note tone="bad">{`Can't safely add stock here. ${target.reason === BLOCK_CLAIM_UNAVAILABLE ? `This code is registered to product ${target.productId}, which isn't loaded on this device. Adding stock to anything else risks putting it on the wrong shoe.` : target.reason === BLOCK_PRODUCT_UNAVAILABLE ? "The matching product isn't loaded on this device, so we can't confirm which shoe it is." : "No product could be confirmed for this code."} Reload, or ask an admin to check it.`}</Note>}
  </>);
}

/** C213: adding a shoe without a style code. A sheet over the gate, as today's panel sits inside it. */
function Bypass({ open, products, onCancel, onConfirm }) {
  return <Sheet open={open} onClose={onCancel} title="No Style Code" detent="large" scrimCloses={false}>{open && <BypassBody products={products} onCancel={onCancel} onConfirm={onConfirm} />}</Sheet>;
}
function BypassBody({ products, onCancel, onConfirm }) {
  const B = useStyleCodeBypassEngine({ products, onCancel, onConfirm }); const short = B.trimmed.length < 3;
  return (
    <>
      <p className="nx-t-sub nx-l2" style={{ margin: "0 0 14px" }}>This product won't be protected against duplicates the way coded products are, so the name check below is the only thing standing between this and a second copy of a shoe we already have.</p>
      <Group header="1 · What is it called?"><Field label="Name" data-testid="bypass-name" placeholder="e.g. Gucci Ace Leather Sneaker" value={B.name} onChange={B.setName} onEnter={() => B.runSearch()} enterKeyHint="search" /></Group>
      <Group header="2 · Check we don't already have it" footer={B.duplicatesShown ? (B.matches.length === 0 ? <span className="nx-green">{`No existing product matches “${B.searchedName}”.`}</span>
        : <span className="nx-yellow">{`${B.matches.length} similar product${B.matches.length === 1 ? "" : "s"} already exist. If one of these is the shoe in your hand, cancel and add stock to it instead.`}</span>) : null}>
        <Row button title={B.duplicatesShown ? "Search Again" : "Search Existing Products"} icon="search" disabled={short} onClick={B.runSearch} data-act="dup-search" />
        {B.duplicatesShown && B.matches.map((m) => <div key={m.id} className="nx-item" style={{ "--nx-ph": "40px" }}><ProductPic product={m} size={40} /><span className="nx-row__t"><span className="nx-clip2">{m.name || "Unnamed"}</span>{m.category && <span className="nx-t-fn nx-l2">{m.category}</span>}</span></div>)}
      </Group>
      <Group header="3 · Why is there no code?">{EXEMPT_REASONS.map((r) => <CheckRow key={r.key} title={r.label} sub={r.hint} on={B.reason === r.key} onChange={() => B.setReason(r.key)} />)}</Group>
      <p className="nx-t-fn nx-red" role="status" style={{ minHeight: 18, margin: "0 var(--m-side) 12px" }}>{B.ready ? "" : B.readiness === BYPASS_NEEDS_NAME ? "Enter the product name first." : B.readiness === BYPASS_NEEDS_DUPLICATE_CHECK ? "Run the duplicate search for this name before continuing." : B.readiness === BYPASS_NEEDS_REASON ? "Choose a reason." : ""}</p>
      <div style={{ display: "grid", gap: 8, paddingBottom: "var(--m-bot)" }}>
        <Button data-act="bypass" disabled={!B.ready || !mayWrite("add.exempt")} onClick={() => { if (!B.ready || !mayWrite("add.exempt")) return; onConfirm({ name: B.trimmed, reason: B.reason }); }}>Add Without a Style Code</Button><NotTested job="add.exempt" />
        <Button kind="plain" data-act="bypass-back" onClick={onCancel}>Back to the Style Code</Button>
      </div>
    </>
  );
}

// ── STEP 2: THE PRODUCT (NewProductForm, C203, C198, C199, C200, C206, C210, C389) ──
function FormStep({ H, app, onPicked }) {
  const products = app?.products || [], { form, setForm } = H, intake = H.intake;
  const F = useNewProductFormEngine({
    styleCode: intake.styleCode, suggestedImageUrl: intake.suggestedImageUrl, form, setForm, taxonomy: H.taxonomy, taxonomySource: H.taxonomySource,
    selectedCat: H.selectedCat, formSizes: H.formSizes, formOneSize: H.formOneSize, formIsClothing: H.formIsClothing, recvQtys: H.recvQtys, setRecvQtys: H.setRecvQtys,
    recvLoc: H.recvLoc, isPerfume: H.formIsPerfume, saving: H.saving, saveAttempted: H.saveAttempted,
  });
  const tried = H.saveAttempted;
  const locations = transferTargets(H.recvRegistry).map((l) => ({ value: l.id, label: labelFor(l.id, H.recvRegistry) }));
  const qty = (s) => { const v = H.recvQtys[s]; return v === "" || v == null ? null : Number(v); };
  const setQty = (s) => (n) => H.setRecvQtys((q) => ({ ...q, [s]: n == null ? "" : String(n) }));
  const price = (k) => (form[k] === "" || form[k] == null ? null : Number(form[k]));
  const setPrice = (k) => (n) => setForm((f) => ({ ...f, [k]: n == null ? "" : String(n) }));
  const headwear = F.catOk && headwearCategoryKeyFor(form.name, form.categoryKey);
  return (
    <Page title="New Product" context={intake.styleCode ? <Step>Step 2 of 2</Step> : null}
      footer={<Foot><Button data-act="save" busy={H.saving} disabled={!F.canSave || !mayWrite("add.save")} onClick={() => { if (!mayWrite("add.save")) return; H.addProduct(); }}>Save Product</Button><NotTested job="add.save" /></Foot>}>
      {intake.styleCode && <Group><Row title="Style Code" sub={<span className="nx-num">{intake.styleCode}</span>} icon={intake.suggestedImageUrl ? undefined : "barcode"}
        right={<>{intake.suggestedImageUrl && <Photo src={intake.suggestedImageUrl} size={44} />}<button type="button" className="nx-cap nx-cap--grey" data-act="change-code" onClick={() => H.setIntake(null)}>Change</button></>} /></Group>}
      {H.taxonomySource === "fallback" && <Fallback long />}

      <Group header="Name · Required"><Field label="Name" data-testid="product-name" placeholder="e.g. Nike Air Force 1 Triple White" value={form.name} onChange={(t) => setForm((f) => ({ ...f, name: t }))} error={tried && !F.nameOk ? "Enter the product name." : null} /></Group>
      <Duplicates typed={form.name} products={products} locationIds={H.dupLocationIds} onPick={onPicked} />

      <Group header="Category · Required" footer={headwear ? <span className="nx-yellow">{H.formOneSize ? "This will be saved as Caps & Beanies, one size — caps, beanies and bucket hats always are." : "Caps, beanies and bucket hats are Caps & Beanies, one size — you will be asked to switch when you save."}</span> : null}>
        <CategoryPicker H={H} error={tried && !F.catOk ? "Pick a category — it sets the sizes and how this product is handled everywhere else." : null} />
      </Group>

      {H.formIsPerfume && <Printed key={form.categoryKey} H={H} products={products} error={tried && !F.barcodeOk} />}

      <Photos H={H} F={F} />

      <Group header={`Opening Stock · Required${H.selectedCat ? ` · ${H.selectedCat.label}, ${H.formOneSize ? "one size" : `${F.sizeCount} sizes`}` : ""}`}>
        <div data-act="receive-into" style={{ display: "contents" }}><PickerRow label="Receive Into" title="Receive Into" placeholder="— location —" options={locations} value={H.recvLoc || null} onChange={H.setRecvLoc} error={tried && !F.locOk ? "Pick where this stock is landing." : null} /></div>
      </Group>
      {!H.selectedCat ? <Lead>Pick a category above and its size breakdown appears here.</Lead> : <>
        {!H.formOneSize && <Group header="Which sizes does this product come in? · Required" footer={tried && !F.sizesOk ? <span className="nx-red">Tap the sizes this product actually comes in.</span> : "Only the sizes you select exist on this product — they alone get stock cells and barcodes."}>
          <div className="nx-sizes" style={{ padding: 12 }}>{H.formSizes.map((sz) => <button type="button" key={sz} className="nx-sz" data-size={sz} aria-pressed={F.sizeRun.includes(String(sz))} onClick={() => F.toggleRunSize(String(sz))}><b>{sz}</b></button>)}</div>
        </Group>}
        {(H.formOneSize || F.chosenSizes.length > 0) && <Group header="Quantity Received" footer={H.formOneSize ? "One-size product — a single stock line, no size breakdown." : null}>
          {H.formOneSize ? <NumberField label="Quantity" placeholder="0" data-qty={ONE_SIZE_SENTINEL} value={qty(ONE_SIZE_SENTINEL)} onChange={setQty(ONE_SIZE_SENTINEL)} />
            : F.chosenSizes.map((s) => <NumberField key={s} label={`Size ${s}`} placeholder="0" data-qty={s} value={qty(s)} onChange={setQty(s)} />)}
        </Group>}
        <Lead>Enter <b>0</b> for a size you did not receive — it still saves. <span className={F.units > 0 ? "nx-green nx-num" : "nx-num"} style={{ fontWeight: 600 }}>{F.units} unit{F.units === 1 ? "" : "s"} → {labelFor(H.recvLoc, H.recvRegistry) || "—"}</span></Lead>
      </>}

      <Group header="Hubs · Select at least one" footer={<HubsFooter tried={tried} hubsOk={F.hubsOk} clothing={H.formIsClothing} />}>
        {VALID_HUBS.map((id) => { const off = H.formIsClothing && id === "hub1"; return <CheckRow key={id} title={locationName(currentNetwork(), id)} on={form.hubs.includes(id) && !off} disabled={off} onChange={() => H.toggleHub(id)} data-hub={id} />; })}
      </Group>

      <Group header="Pricing (ZAR) · Optional" footer={<PriceFlag categoryKey={form.categoryKey} stockPrice={form.stockPrice} retailPrice={form.retailPrice} />}>
        <NumberField label="Stock Price" data-testid="stock-price" money value={price("stockPrice")} onChange={setPrice("stockPrice")} />
        <NumberField label="Retail Price" data-testid="retail-price" money value={price("retailPrice")} onChange={setPrice("retailPrice")} />
      </Group>

      {!H.formIsClothing && <Group><SwitchRow title="Shoebox Option" sub="Auto-checked for footwear" on={!!form.hasShoeBoxOption} onChange={H.toggleShoebox} /></Group>}
      <Lead>{H.formIsPerfume && form.printedBarcode ? "SKU is assigned automatically on save. This product uses the barcode printed on its box." : "SKU + barcode are assigned automatically on save."}</Lead>
    </Page>
  );
}

/** The red line under a price that looks wrong (PriceFlag, from the same live ceilings). */
function PriceFlag(props) {
  const { why } = usePriceFlagEngine({ pid: null, ...props });
  return why ? <span className="nx-red" role="alert" style={{ overflowWrap: "anywhere" }}>{why[0].toUpperCase() + why.slice(1)}. It can’t be approved, posted or put on the website until this is fixed.</span> : null;
}

/** C198: is the name being typed already in the catalogue? Never blocks. */
function Duplicates({ typed, products, locationIds, onPick }) {
  const D = useDuplicateSuggestEngine({ typed, products, locationIds, onPick });
  if (!D || D.engineReady !== true) return null;
  const rows = (list) => list.map((r) => ({ product: r.product, code: null, field: null, reasons: rowReasons(r.product, cachedTotals(r.product.id, locationIds), totalsFailed(r.product.id, locationIds), totalsKnowable(locationIds)) }));
  const createNew = <Row button title="None of These — Create New" data-act="create-new" onClick={() => D.setDismissedFor(D.query)} />;
  if (D.choice.kind === DUP_RESOLVED && !D.overridden) return (
    <>
      <Lead><span className="nx-yellow" style={{ fontWeight: 600 }}>Already in the catalogue. </span>This code is already <b>{D.choice.row.product.name || "a product"}</b>. Add the stock you have typed to it — you do not need to create it again.</Lead>
      <CandidateRows suggestions={rows([D.choice.row])} onPick={onPick} cta={DUP_ADD_CTA} photo={64} limit={1} />
      <Group><Row button title="Not This One?" data-act="not-this" onClick={() => D.setOverrideFor(D.query)} />{createNew}</Group>
    </>
  );
  return (
    <>
      {D.exact.length > 0 && <><Lead><span className="nx-yellow" style={{ fontWeight: 600 }}>Already in the catalogue</span></Lead><CandidateRows suggestions={rows(D.exact)} onPick={onPick} cta="Use This" limit={D.exact.length} /></>}
      {D.similar.length > 0 && <><Lead>Possibly the same</Lead><CandidateRows suggestions={rows(D.similar)} onPick={onPick} cta="Use This" limit={D.similar.length} /></>}
      <Group>{createNew}</Group>
    </>
  );
}

/** C200 and C199: the guided photo steps, with today's camera (the pose drawn on it) in a cover. */
function Photos({ H, F }) {
  const [camera, setCamera] = useState(null); const pickRef = useRef(null), pickFor = useRef(null);
  const { form } = H, guide = F.photoGuide, tried = H.saveAttempted;
  const pick = (st) => { pickFor.current = st; pickRef.current?.click(); };
  if (!guide) return (
    <Group header="Product Photo">
      <input ref={H.fileInputRef} type="file" accept="image/*" onChange={H.handleImageUpload} hidden />
      <Row button icon={form.photoUrl ? undefined : "camera"} title={form.photoUrl ? "Photo uploaded — tap to change" : "Tap to upload photo"} data-act="photo" disabled={H.saving}
        right={form.photoUrl ? <Photo src={form.photoUrl} size={44} /> : null} onClick={() => H.fileInputRef.current?.click()} />
    </Group>
  );
  return (
    <>
      <Group header={photoHeader(guide)}
        footer={F.photoMissing.length ? <span className={tried ? "nx-red" : undefined}>{`Still needed before saving: ${F.photoMissing.map((st) => st.title.toLowerCase()).join(" and ")}.`}</span> : null}>
        {guide.steps.map((st) => { const filled = stepFilled(st, form); return (
          <div key={st.id} data-photo-step={st.id}>
            <Row title={<>{st.title} <span className={cx("nx-t-fn", filled ? "nx-green" : "nx-red")}>{filled ? "Taken" : st.required ? "Required" : ""}</span></>} sub={st.instruction} right={<PoseThumb step={st} src={form.photoUrl || null} />} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, padding: "0 16px 12px" }}>
              <Button kind="tint" data-act="take-photo" disabled={H.saving} onClick={() => (cameraStreamAvailable() ? setCamera(st) : pick(st))}>{filled ? "Retake" : `Take ${st.title.toLowerCase()}`}</Button>
              <Button kind="grey" data-act="choose-photo" disabled={H.saving} onClick={() => pick(st)}>Choose from Photos</Button>
            </div>
          </div>
        ); })}
      </Group>
      <input ref={pickRef} type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files && e.target.files[0]; e.target.value = ""; if (file && pickFor.current) H.handleGuidedPhoto(pickFor.current, file); }} />
      <Cover open={!!camera} onClose={() => setCamera(null)} title={camera?.title || "Photo"}>
        {camera && <GuidedPhotoCamera step={camera} onCapture={(blob) => { const st = camera; setCamera(null); H.handleGuidedPhoto(st, blob); }} onFallback={() => { const st = camera; setCamera(null); pick(st); }} onClose={() => setCamera(null)} />}
      </Cover>
    </>
  );
}

/** C206: a perfume keeps the barcode printed on its box. Keyed on the category, as today. */
function Printed({ H, products, error }) {
  const { form, setForm } = H;
  // AdminView's own handlers (lifted): a checked code goes on the form and the shop-barcode answer is taken back.
  const onClear = makeClearBoxBarcode({ setForm });
  const P = usePrintedBarcodeEngine({
    productId: null, products, value: form.printedBarcode || null, usingAuto: !!form.printedBarcodeAuto, busy: H.saving,
    onCapture: makeCaptureBoxBarcode({ setForm }), onClear, onUseAuto: H.useAutoBarcode,
  });
  const tone = (t) => (t === "red" ? "bad" : t === "green" ? "good" : "warn");
  const busyText = P.working === "decoding" ? "Reading the barcode…" : P.working === "digits" ? "Reading the printed number…" : P.working === "checking" ? "Checking the barcode index…" : null;
  const foot = error ? <span className="nx-red">Photograph the barcode on the box — or tap “generate a shop barcode instead” if it will not read.</span> : null;
  const value = form.printedBarcode || null;
  if (value && !P.conflict) return (
    <>
      <Group header="Barcode · The code already printed on the box" footer={foot}>
        <Row title={<span className="nx-t-t3 nx-green nx-num" style={{ overflowWrap: "anywhere" }}>{groupForDisplay(value)}</span>} sub="Check this against the box before you continue." />
        <Row button title="Not This One — Photograph It Again" disabled={H.saving} data-act="barcode-again" onClick={() => { P.setNote(null); onClear(); }} />
      </Group>
      {P.note && <Note tone={tone(P.note.tone)}>{P.note.text}</Note>}
    </>
  );
  if (P.conflict) return (
    <Group header="Barcode · The code already printed on the box" footer={foot}>
      <Row title={<span className="nx-red">That barcode is already on another product</span>} sub={`${P.conflict.code} points at ${P.nameOf(P.conflict.otherProductId)}. One printed code belongs to one product, so this is the same product already in the catalogue — or the wrong box was photographed. Do not create a second record. Check the box; if it really is this product already, add stock to the existing one instead, or merge the records from Stock → Merge Products.`} />
      <Row button title="Photograph a Different Barcode" disabled={H.saving} data-act="barcode-different" onClick={() => { P.setConflict(null); P.setNote(null); }} />
    </Group>
  );
  return (
    <>
      <Group header="Barcode · The code already printed on the box" footer={foot}>
        {mayWrite("add.readlabel") && <input ref={P.fileRef} type="file" accept="image/*" capture="environment" onChange={(e) => { if (mayWrite("add.readlabel")) P.handlePhoto(e); else e.target.value = ""; }} hidden />}
        <Row button icon="camera" title={busyText || "Photograph the Barcode"} sub="The barcode already printed on the box — not a label you stick on." disabled={H.saving || !!P.working || !mayWrite("add.readlabel")} data-act="barcode-photo" onClick={() => { if (mayWrite("add.readlabel")) P.setCameraOpen(true); }} />{!mayWrite("add.readlabel") && <Row title={<span className="nx-l2">{NOT_TESTED}</span>} />}
        <Field label="Number" inputMode="numeric" {...BARCODE_TYPED} value={P.typed} onChange={P.setTyped} onEnter={() => P.applyTyped()}
          suffix={<button type="button" className="nx-cap nx-cap--grey" disabled={!P.typed.trim() || !!P.working || H.saving} onClick={() => P.applyTyped()}>Set</button>} />
        <Row button title={form.printedBarcodeAuto ? "Using a shop-generated barcode — tap to undo" : "Barcode unreadable — generate a shop barcode instead"} check={!!form.printedBarcodeAuto} disabled={H.saving || !!P.working} data-act="barcode-auto" onClick={H.useAutoBarcode} />
      </Group>
      {P.note && <Note tone={tone(P.note.tone)}>{P.note.text}</Note>}
      {form.printedBarcodeAuto && <Note tone="warn">A shop barcode will be generated on save, and you will need to print and stick a label on the box.</Note>}
      <Cover open={P.cameraOpen} onClose={() => P.setCameraOpen(false)} title="Barcode">
        {P.cameraOpen && <LabelCamera title="The barcode on the box" hint="Fill the frame with the barcode itself, straight on. One press takes three quick frames." shootLabel="◉ Capture the barcode"
          onFrames={(frames) => { P.setCameraOpen(false); if (mayWrite("add.readlabel")) P.processFrames(frames); }} onFallback={() => { P.setCameraOpen(false); P.fileRef.current && P.fileRef.current.click(); }} onClose={() => P.setCameraOpen(false)} />}
      </Cover>
    </>
  );
}
