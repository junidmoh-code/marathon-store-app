// ─── ONE PRODUCT (P19-catalogue, products.detail) ────────────────────────────
// Today's AdminProductDetail, drawn as grouped sections: photo, box photo, name, style code, type, sizes,
// receive stock, pricing, identifiers, hubs, delete. Every read, save, check and message is the engine's
// (engine/productDetail.jsx, run once by hosts/P19-catalogue.jsx) or a lifted engine of the old part
// (ProductNameEditor, IdentityLine, PriceFlag); this file only draws what they return and calls what they give.
// The one old part still shown as it is: PrintedBarcodeCapture, a camera reader (allowed by BUILDING.md).
// After a receive, today's two follow-ups are other packages' screens: the first distribution (P20,
// products.distribute) and the barcode labels (P18, stock.barcodes).
import React, { useEffect, useRef } from "react";
import * as core from "../../engine/core";
import { useProductNameEditorEngine } from "../../components/admin/ProductNameEditor.engine.jsx";
import { copyText, useIdentityChipEngine } from "../../components/shared/IdentityLine.engine.jsx";
import { usePriceFlagEngine } from "../../components/admin/PriceFlag.engine.jsx";
import PrintedBarcodeCapture from "../../components/admin/PrintedBarcodeCapture";
import { FindBoxPanel, UploadBoxPanel, boxKindOf, hasBoxTools } from "./P19-catalogue-box.jsx";
import { labelIsRedundant } from "../../components/stock/printedBarcodeStore";
import { labelFor, transferTargets } from "../../components/stock/locations";
import { SizeTag } from "../../components/SizeTag";
import { getDeviceId } from "../../device/deviceId";
import { identityFor } from "../../utils/labelIdentity";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { isPerfume } from "../../utils/productCategory";
import { TRIAL_HUB, warehouseHubGroups } from "../../utils/sectionRouting";
import { currentNetwork } from "../../utils/networkStore";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { DayHeader, Group, Page, Photo, Row, Shelf, SkeletonRows, State, SwitchRow, Warn } from "../kit";
import { CheckRow, Field, NumberField, PickerRow } from "../parts";
import { useNav, useScreen } from "../nav";
import { SCREENS } from "../registry";
import { useProductDetail } from "../hosts/P19-catalogue.jsx";
import { NOT_READY, NOT_TESTED, guard, tested } from "./P19-catalogue.jsx";
import { OrderPic, Photos } from "./shared";
import { NAME_FIELD, Summary } from "./P19-catalogue-more.jsx";

// Today's callable for a rename (App.jsx: setProductNameCall), asked of the lead as a shared helper in engine/core
// (with productBoxApi, for Find Box / Upload Box). Until that lift lands it is undefined: "Not ready yet".
const nameCall = () => core.setProductNameCall;   // read when drawn: it arrives with a later lift

/** The line beside a control that writes: why it is off, or nothing. */
const why = (k) => (tested(k) ? undefined : NOT_TESTED);
const can = (k) => tested(k);

export function ProductDetail({ productId }) {
  const app = useRoot(), D = useProductDetail(), nav = useNav();
  const listed = (app?.products || []).find((p) => p.id === productId);
  // As today (AdminView): when the open product disappears (deleted, merged), go back by itself, once. Only when it
  // was there first, and only while this screen is on top, so a screen above it is never closed instead.
  const top = useScreen().top, seen = useRef(false), left = useRef(false);
  if (listed) seen.current = true;
  useEffect(() => {
    if (listed || !seen.current || left.current || !top) return;
    left.current = true; nav.pop();
  }, [listed, top]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!app?.products?.length) return <Page title="Product" large={false}><SkeletonRows n={6} photo={56} /></Page>;
  if (!listed) return <Page title="Product" large={false}><State icon="tag" title="This Product Is No Longer Here" text="It was deleted, or merged into another product." action={{ text: "Back to All Products", onClick: () => nav.pop() }} /></Page>;
  if (!D || D.product?.id !== productId) return <Page title={listed.name} large={false}><SkeletonRows n={6} photo={56} /></Page>;
  return <Detail D={D} app={app} nav={nav} />;
}

function Detail({ D, app, nav }) {
  const p = D.product, allProducts = app.products || [];
  // Every hub in the network registry, as today's Hubs section lists them.
  const hubs = warehouseHubGroups(currentNetwork()).flatMap((g) => g.items).filter((h) => h.id !== TRIAL_HUB);
  const sizesHeld = D.sizeChoices.filter((s) => D.productSizes.includes(s));
  const locs = transferTargets(D.recvRegistry).map((l) => ({ value: l.id, label: labelFor(l.id, D.recvRegistry) }));
  const priceKeys = (e) => { if (e.key === "Enter") e.target.blur(); };
  const open = (k, params) => (SCREENS[k] && app.access?.canOpen?.(k) !== false ? () => nav.push(k, params) : null);
  const distribute = open("products.distribute", { productId: p.id, from: "detail" });
  // A043: after a receive, today opens the first-distribution wizard by itself. Here: P20's screen, by itself.
  // When it is closed, the label print follows as today (unless the printed barcode makes labels redundant).
  useEffect(() => {
    if (!D.distribOpen || !distribute) return;
    D.setDistribOpen(false); if (!labelIsRedundant(D.printedCode, D.indexCheck)) D.setPrintOpen(true); distribute();
  }, [D.distribOpen]);   // eslint-disable-line react-hooks/exhaustive-deps
  const labels = D.lastReceived ? open("stock.barcodes", { productId: D.lastReceived.productId, items: D.lastReceived.items }) : null;
  const hubNote = [D.isClothing ? "Clothing cannot be stocked at Hub 1." : "", why("hubs") || ""].filter(Boolean).join(" ");
  return (
    <>
      <Page title={p.name} large={false}>
        <button type="button" className="nx-hero" aria-label={D.photos.length > 1 ? `View ${D.photos.length} photos` : "View photo"} disabled={!D.photos.length} onClick={() => D.setGalleryView(D.photos)}>
          <OrderPic order={{ productId: p.id }} product={p} size="100%" full />
        </button>
        <Group footer={<span data-testid="activity">{D.activity}</span>}>
          <Row title={<span className="nx-t-h">{p.name}</span>} />
          <Summary type={p.productType} sizes={D.productSizes.length} hubs={D.productHubs.length} />
        </Group>
        {D.saveError && <Group><Row icon="warning" red title={D.saveError} sub="Tap to dismiss" role="alert" data-product-save-error="" onClick={() => D.setSaveError(null)} /></Group>}

        {/* PHOTO */}
        <input ref={D.fileRef} type="file" accept="image/*" hidden onChange={guard("photo", D.handlePhotoFile)} data-testid="photo-file" />
        <Group header={D.photos.length > 1 ? `Photo · ${D.photos.length}` : "Photo"}>
          <Row button title={D.photoUploading ? "Uploading…" : "Replace Photo"} sub={why("photo")} disabled={!can("photo") || D.photoUploading} onClick={guard("photo", () => D.fileRef.current?.click())} data-act="replace-photo" />
          {p.photoUrl && <Row red title="Remove Photo" sub={why("photo")} disabled={!can("photo") || D.photoUploading} onClick={guard("photo", D.removePhoto)} data-act="remove-photo" />}
          {D.canUndoPhoto && <Row button title="Undo Photo" sub={why("photo") || "Put the previous photo back"} disabled={!can("photo") || D.photoUploading} onClick={guard("photo", D.undoPhoto)} data-act="undo-photo" />}
        </Group>
        {D.extras.length > 0 && <Group header="Extra Angles">
          <Shelf items={D.extras.map((u) => ({ key: u, label: "View extra angle", node: <Photo src={u} size={64} />, onClick: () => D.setGalleryView(D.photos.length ? D.photos : [u]) }))} />
        </Group>}

        {/* BOX PHOTO: not for clothing (the backend's own test) */}
        {D.isSneakerForBox && <>
          <input ref={D.boxFileRef} type="file" accept="image/*" hidden onChange={guard("box-photo", D.handleBoxFile)} data-testid="box-file" />
          <Group header="Box Photo" footer="Used by AI house-style shots to show the real retail box.">
            {p.photoBoxUrl ? <Row title="Box Photo" chevron onClick={() => D.setGalleryView([p.photoBoxUrl])} right={<Photo src={p.photoBoxUrl} size={36} icon="box" />} /> : <Row title="Box Photo" value="None" />}
            <Row button title={D.boxUploading ? "Uploading…" : p.photoBoxUrl ? "Replace Box Photo" : "Add Box Photo"} sub={why("box-photo")} disabled={!can("box-photo") || D.boxUploading} onClick={guard("box-photo", () => D.boxFileRef.current?.click())} data-act="box-photo" />
            {p.photoBoxUrl && <Row red title="Remove Box Photo" sub={why("box-photo")} disabled={!can("box-photo") || D.boxUploading} onClick={guard("box-photo", D.removeBoxPhoto)} data-act="remove-box-photo" />}
          </Group>
        </>}
        {/* FIND BOX / UPLOAD BOX (C313/C314): drawn by P19-catalogue-box.jsx on the lifted engines; "Not ready yet" until
            productBoxApi is a shared helper in engine/core. */}
        {hasBoxTools(p) && <>
          <FindBoxPanel r={{ pid: p.id, name: p.name }} kind={boxKindOf(p)} api={core.productBoxApi} header="Find the Box" />
          <Group><UploadBoxPanel pid={p.id} kind={boxKindOf(p)} api={core.productBoxApi} /></Group>
        </>}

        {/* NAME, STYLE CODE */}
        {nameCall() ? <NameSection p={p} allProducts={allProducts} D={D} /> : <Group header="Name" footer={NOT_READY}><Row title={p.name} data-testid="name-text" /></Group>}
        <StyleCode p={p} D={D} />

        {/* TYPE, SIZES */}
        <Group header="Type" footer={why("type") || (D.typeBusy ? "Changing…" : "A product with stock or sales can only change type by the owners. Every change is logged.")}>
          {[["sneaker", "Sneaker"], ["clothing", "Clothing"]].map(([v, label]) => <Row key={v} title={label} check={(p.productType || "sneaker") === v} disabled={!can("type") || D.typeBusy} onClick={guard("type", () => D.setType(v))} data-type={v} />)}
        </Group>
        <Group header="Available Sizes" footer={why("sizes") || "A tap adds or removes the size at once."}>
          <div className="nx-sizes">{D.sizeChoices.map((s) => <button type="button" key={s} className="nx-sz" data-size={s} aria-pressed={D.productSizes.includes(s)} disabled={!can("sizes")} onClick={guard("sizes", () => D.toggleSize(s))}><b><SizeTag size={s} item={p} /></b></button>)}</div>
        </Group>

        {/* RECEIVE STOCK: optional, its own action. Choosing where and how many is not a write. */}
        <DayHeader label="Receive Stock" note="Add re-order quantities, optional" open={D.recvOpen} onToggle={() => D.setRecvOpen((o) => !o)} />
        {D.recvOpen && <Group footer={<>Posts received movements; changes nothing else on this product.{D.prefillDropped.length > 0 && <Warn text={`${D.prefillDropped.join(", ")} could not be carried over. This product does not have ${D.prefillDropped.length === 1 ? "that size" : "those sizes"}. Add ${D.prefillDropped.length === 1 ? "it" : "them"} to its size list above first if it should.`} />}</>}>
          <PickerRow label="Receive Into" value={D.recvLoc || null} onChange={(v) => D.setRecvLoc(v ?? "")} options={locs} placeholder="Required" title="Receive Into" />
          {D.productSizes.length === 0 ? <Row title="Add sizes above first." />
            : sizesHeld.map((s) => <NumberField key={s} label={`Size ${formatSize(s, p)}`} value={D.recvQtys[s] == null || D.recvQtys[s] === "" ? null : Number(D.recvQtys[s])} onChange={(v) => D.setRecvQtys((q) => ({ ...q, [s]: v == null ? "" : String(v) }))} />)}
          <Row button data-act="receive" disabled={!can("receive") || D.recvBusy || !D.recvLoc} onClick={guard("receive", D.doReceive)} sub={why("receive")}
            title={D.recvBusy ? "Receiving…" : D.recvLoc ? `Receive into ${labelFor(D.recvLoc, D.recvRegistry)}` : "Pick a Destination First"} />
          {D.recvMsg && <Row title={<span className={D.recvMsg.ok ? "nx-green" : "nx-red"} role="status">{D.recvMsg.text}</span>} />}
        </Group>}
        {(D.distribOpen || (D.printOpen && D.lastReceived)) && <Group header="After Receiving" footer="Today these open by themselves after a receive.">
          {D.distribOpen && <Row button title="Send First Stock Out" sub={distribute ? undefined : NOT_READY} disabled={!distribute} data-act="distribute"
            onClick={() => { D.setDistribOpen(false); if (!labelIsRedundant(D.printedCode, D.indexCheck)) D.setPrintOpen(true); distribute(); }} />}
          {D.printOpen && D.lastReceived && <Row button title="Print Barcode Labels" sub={labels ? undefined : NOT_READY} disabled={!labels} onClick={() => { D.setPrintOpen(false); labels(); }} data-act="print-labels" />}
          {D.printOpen && <Row button title="Not Now" onClick={() => D.setPrintOpen(false)} />}
        </Group>}

        {/* PRICING */}
        <Pricing p={p} D={D} priceKeys={priceKeys} />

        {/* IDENTIFIERS: read only (the POS sequence) */}
        <Group header="Identifiers" footer={isPerfume(p) ? why("printed-barcode") : undefined}>
          <Row title="Barcode" value={<span className="nx-num">{typeof p.barcode === "string" && p.barcode.trim() ? p.barcode : "—"}</span>} />
          <Row title="SKU" value={<span className="nx-num">{typeof p.sku === "string" && p.sku.trim() ? p.sku : "—"}</span>} />
          {isPerfume(p) && D.indexWarning && <Warn text={D.indexWarning} />}
          {isPerfume(p) && <div inert={can("printed-barcode") ? undefined : ""} data-writes-off={can("printed-barcode") ? undefined : ""}>
            <PrintedBarcodeCapture productId={p.id} products={allProducts} value={(D.recapture || !D.printedCode) ? null : D.printedCode} busy={D.savingPrintedBarcode} onCapture={guard("printed-barcode", D.savePrintedBarcode)} onClear={guard("printed-barcode", D.clearPrintedBarcode)} />
          </div>}
        </Group>

        {/* HUBS */}
        <Group header="Hubs" footer={hubNote || undefined}>
          {hubs.map(({ id, label }) => { const no = D.isClothing && id === "hub1"; return <CheckRow key={id} title={label} on={D.productHubs.includes(id) && !no} disabled={!can("hubs") || no} onChange={guard("hubs", () => D.toggleHub(id))} data-hub={id} />; })}
        </Group>

        <Group><Row red title="Delete Product" sub={why("delete")} disabled={!can("delete")} onClick={guard("delete", D.handleDelete)} data-act="delete-product" /></Group>
      </Page>
      <Photos photos={D.galleryView} onClose={() => D.setGalleryView(null)} />
    </>
  );
}

/** Today's ProductNameEditor, its logic lifted word for word (useProductNameEditorEngine). */
function NameSection({ p, allProducts, D }) {
  const E = useProductNameEditorEngine({ product: p, allProducts, call: nameCall(), deviceId: getDeviceId(), buildExtras: D.nameExtras, beforeSave: () => core.seedSearchIdentityFrom(p) });
  const off = !can("name.save");
  const foot = <>{E.message && <span role={E.bad ? "alert" : "status"} data-testid="name-status" className={E.bad ? "nx-red" : E.status?.kind === "saved" ? "nx-green" : undefined}>{E.message} </span>}
    {why("name.save") || "A product with stock or sales can only be renamed by the owners. Every rename is logged."}</>;
  if (!E.editing) return <Group header="Name" footer={foot}><Row title={p.name} data-testid="name-text" value="Edit" chevron disabled={off} onClick={guard("name.save", E.start)} data-act="name-edit" /></Group>;
  return (
    <Group header="Name" footer={foot}>
      <Field label="Name" {...NAME_FIELD} value={E.draft} disabled={E.saving} data-testid="name-input" onChange={(t) => { E.setDraft(t); if (E.status?.kind === "error") E.setStatus(null); }} onKeyDown={(e) => { if (e.key === "Escape") E.cancel(); }} onEnter={guard("name.save", E.save)} />
      <Row button title={E.saving ? "Saving…" : "Save Name"} disabled={off || !E.canSave} onClick={guard("name.save", E.save)} data-act="name-save" />
      <Row button title="Cancel" disabled={E.saving} onClick={E.cancel} data-act="name-cancel" />
    </Group>
  );
}

/** Today's IdentityLine: the codes and label aliases on record, each tapped to copy (copyText, lifted). */
function StyleCode({ p, D }) {
  const { codes = [], aliases = [] } = identityFor(p, D.identity.map) || {};
  if (!codes.length && !aliases.length) return <Group header="Style Code"><Row title={D.identity.ready ? "No style code, claim or label alias on record" : "Loading…"} /></Group>;
  return (
    <Group header="Style Code" footer="Tap a code to copy it.">
      {codes.map((c) => <CopyRow key={c} text={c} label={formatStyleCodeForDisplay(c) || c} sub="Code" />)}
      {aliases.map((tokens, i) => <CopyRow key={`a${i}_${tokens.join("_")}`} text={tokens.join(" ")} sub="Label says" tone="alias" />)}
    </Group>
  );
}
function CopyRow({ text, label, sub, tone = "code" }) {
  const C = useIdentityChipEngine({ text, label, tone });
  // Today's Chip tap, as it is: copy, then "copied" or "copy failed" for 1.4 s.
  const tap = async () => {
    const ok = await copyText(text);
    C.setState(ok ? "copied" : "failed");
    if (C.timer.current) clearTimeout(C.timer.current);
    C.timer.current = setTimeout(() => { C.timer.current = null; C.setState(null); }, 1400);
  };
  return <Row title={<span className="nx-num">{label || text}</span>} sub={sub} value={C.state === "copied" ? "Copied" : C.state === "failed" ? "Copy Failed" : "Copy"} onClick={tap} data-copy={text} />;
}

/** Pricing, with today's "price looks wrong" line (PriceFlag's logic, lifted: usePriceFlagEngine). */
function Pricing({ p, D, priceKeys }) {
  const F = usePriceFlagEngine({ pid: p.id, categoryKey: p.categoryKey, stockPrice: D.stockPriceDraft, retailPrice: D.retailPriceDraft });
  const off = !can("prices");
  return (
    <Group header="Pricing (ZAR)" footer={why("prices")}>
      <Field label="Stock Price" prefix="R" inputMode="decimal" placeholder="—" value={D.stockPriceDraft} disabled={off || D.priceSaving} onChange={D.setStockPriceDraft} onBlur={guard("prices", () => D.savePrice("stockPrice", D.stockPriceDraft))} onKeyDown={priceKeys} data-testid="stock-price" />
      <Field label="Retail Price" prefix="R" inputMode="decimal" placeholder="—" value={D.retailPriceDraft} disabled={off || D.priceSaving} onChange={D.setRetailPriceDraft} onBlur={guard("prices", () => D.savePrice("retailPrice", D.retailPriceDraft))} onKeyDown={priceKeys} data-testid="retail-price" />
      {F.why && <Warn text={`${F.why[0].toUpperCase() + F.why.slice(1)}. It can’t be approved, posted or put on the website until this is fixed.`} />}
      {!D.isClothing && <SwitchRow title="Shoebox Option" sub={why("shoebox")} on={p.hasShoeBoxOption === true} disabled={!can("shoebox")} onChange={guard("shoebox", D.toggleShoebox)} />}
    </Group>
  );
}
