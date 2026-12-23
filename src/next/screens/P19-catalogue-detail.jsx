// ─── ONE PRODUCT (P19-catalogue, products.detail) ────────────────────────────
// Today's AdminProductDetail, drawn as grouped sections: photo, box photo, name,
// style code, type, sizes, receive stock, pricing, identifiers, hubs, delete.
// Every read, save, check and message is the engine's (engine/productDetail.jsx,
// run once by hosts/P19-catalogue.jsx); this file only draws what it returns and
// calls what it gives.
//
// Five old parts are shown as they are, because their logic lives inside them and
// may not be copied (BUILDING.md step 3): ProductNameEditor, IdentityLine, FindBox
// and UploadBox, PrintedBarcodeCapture, PriceFlag. The two flows that open after a
// receive (InitialDistributionWizard, BarcodePrint) are today's own, on top.
import React from "react";
import { createPortal } from "react-dom";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { seedSearchIdentityFrom } from "../../engine/core";
import { ProductNameEditor } from "../../components/admin/ProductNameEditor.jsx";
import PrintedBarcodeCapture from "../../components/admin/PrintedBarcodeCapture";
import PriceFlag from "../../components/admin/PriceFlag";
import FindBox, { UploadBox, hasBoxTools, boxKindOf } from "../../components/shared/FindBox";
import IdentityLine from "../../components/shared/IdentityLine.jsx";
import BarcodePrint from "../../components/stock/BarcodePrint";
import InitialDistributionWizard from "../../components/stock/InitialDistributionWizard";
import { labelIsRedundant } from "../../components/stock/printedBarcodeStore";
import { labelFor, transferTargets } from "../../components/stock/locations";
import { SizeTag } from "../../components/SizeTag";
import { getDeviceId } from "../../device/deviceId";
import { identityFor } from "../../utils/labelIdentity";
import { isPerfume } from "../../utils/productCategory";
import { TRIAL_HUB, warehouseHubGroups } from "../../utils/sectionRouting";
import { currentNetwork } from "../../utils/networkStore";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { Button, DayHeader, Group, Icon, IconButton, Page, Photo, Row, Segmented, Shelf, SkeletonRows, State, SwitchRow, Warn } from "../kit";
import { CheckRow, Field, NumberField, PickerRow } from "../parts";
import { useNav } from "../nav";
import { useOverlay } from "../overlays";
import { useProductDetail } from "../hosts/P19-catalogue.jsx";
import { OrderPic, Photos } from "./shared";

// The same two callables today's product page is given (App.jsx: setProductNameCall, productBoxApi). Neither is
// exported from App.jsx; see the hand-in.
const setProductNameCall = httpsCallable(functions, "setProductName");
const productBoxApi = { boxFind: async (data) => (await httpsCallable(functions, "boxFind", { timeout: 30_000 })(data)).data };

// Junid, 22:55: on the preview (live data) every control that writes is OFF, with "Not tested yet" beside it,
// until its same-writes test (writes.mjs) AND its review have passed. Reading, looking and choosing stay on.
// Switched on here, in one place, when both have passed.
export const writes = { on: false };
const Untested = () => <span className="nx-t-fn nx-l2" data-not-tested="">Not tested yet</span>;
/** An old part that writes, shown as it is but not pressable until writes are on. */
const Off = ({ children }) => (writes.on ? children : <div inert="" aria-disabled="true" data-writes-off="">{children}</div>);

/** Today's own overlay, over the new app, closed by the phone's back button too. */
function Old({ onClose, children }) { useOverlay(true, onClose); return createPortal(children, document.body); }
const Pad = ({ children, style }) => <div style={{ padding: "12px 16px", ...style }}>{children}</div>;

export function ProductDetail({ productId }) {
  const app = useRoot(), D = useProductDetail(), nav = useNav();
  const listed = (app?.products || []).find((p) => p.id === productId);
  if (!app?.products?.length) return <Page title="Product" large={false}><SkeletonRows n={6} photo={56} /></Page>;
  if (!listed) return <Page title="Product" large={false}><State icon="tag" title="This product is no longer here" text="It was deleted, or merged into another product." action={{ text: "Back to All Products", onClick: () => nav.pop() }} /></Page>;
  if (!D || D.product?.id !== productId) return <Page title={listed.name} large={false}><SkeletonRows n={6} photo={56} /></Page>;
  return <Detail D={D} app={app} />;
}

function Detail({ D, app }) {
  const p = D.product, allProducts = app.products || [];
  // Every hub in the network registry, as today's Hubs section lists them.
  const hub = warehouseHubGroups(currentNetwork()).flatMap((g) => g.items).filter((h) => h.id !== TRIAL_HUB);
  const sizesHeld = D.sizeChoices.filter((s) => D.productSizes.includes(s));
  const locs = transferTargets(D.recvRegistry).map((l) => ({ value: l.id, label: labelFor(l.id, D.recvRegistry) }));
  const priceKeys = (e) => { if (e.key === "Enter") e.target.blur(); };
  const off = !writes.on;
  return (
    <>
      <Page title={p.name} large={false}>
        <button type="button" className="nx-hero" aria-label={D.photos.length > 1 ? `View ${D.photos.length} photos` : "View photo"} disabled={!D.photos.length} onClick={() => D.setGalleryView(D.photos)}>
          <OrderPic order={{ productId: p.id }} product={p} size="100%" full />
        </button>
        <div style={{ padding: "16px var(--m-side) 20px", display: "grid", gap: 4 }}>
          <h1 className="nx-t-t2" style={{ margin: 0 }}>{p.name}</h1>
          <span className="nx-t-fn nx-l2" data-testid="activity">{D.activity}</span>
        </div>
        {D.saveError && <div className="nx-note" role="alert" data-product-save-error=""><Icon name="warning" size={20} className="nx-red" /><div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>{D.saveError}</div><IconButton icon="close" size={16} label="Dismiss" style={{ margin: "-12px -12px -12px 0", color: "var(--m-l2)" }} onClick={() => D.setSaveError(null)} /></div>}

        {/* PHOTO */}
        <input ref={D.fileRef} type="file" accept="image/*" hidden onChange={D.handlePhotoFile} data-testid="photo-file" />
        <Group header={D.photos.length > 1 ? `Photo · ${D.photos.length}` : "Photo"}>
          <Row button title={D.photoUploading ? "Uploading…" : "Replace Photo"} value={off ? <Untested /> : undefined} disabled={off || D.photoUploading} onClick={() => D.fileRef.current?.click()} data-act="replace-photo" />
          {p.photoUrl && <Row red title="Remove Photo" value={off ? <Untested /> : undefined} disabled={off || D.photoUploading} onClick={D.removePhoto} data-act="remove-photo" />}
          {D.canUndoPhoto && <Row button title="Undo Photo" sub="Put the previous photo back" value={off ? <Untested /> : undefined} disabled={off || D.photoUploading} onClick={D.undoPhoto} data-act="undo-photo" />}
        </Group>
        {D.extras.length > 0 && <section style={{ marginBottom: 24 }}><div className="nx-group__h nx-t-fn" style={{ paddingLeft: 32 }}>Extra Angles</div>
          <Shelf items={D.extras.map((u) => ({ key: u, label: "View extra angle", node: <Photo src={u} size={64} />, onClick: () => D.setGalleryView(D.photos.length ? D.photos : [u]) }))} /></section>}

        {/* BOX PHOTO: not for clothing (the backend's own test) */}
        {D.isSneakerForBox && <>
          <input ref={D.boxFileRef} type="file" accept="image/*" hidden onChange={D.handleBoxFile} data-testid="box-file" />
          <Group header="Box Photo" footer="Used by AI house-style shots to show the real retail box.">
            <Row title="Box Photo" value={p.photoBoxUrl ? undefined : "None"} right={p.photoBoxUrl ? <button type="button" className="nx-ib" aria-label="View box photo" onClick={() => D.setGalleryView([p.photoBoxUrl])}><Photo src={p.photoBoxUrl} size={36} icon="box" /></button> : null} />
            <Row button title={D.boxUploading ? "Uploading…" : p.photoBoxUrl ? "Replace Box Photo" : "Add Box Photo"} value={off ? <Untested /> : undefined} disabled={off || D.boxUploading} onClick={() => D.boxFileRef.current?.click()} data-act="box-photo" />
            {p.photoBoxUrl && <Row red title="Remove Box Photo" value={off ? <Untested /> : undefined} disabled={off || D.boxUploading} onClick={D.removeBoxPhoto} data-act="remove-box-photo" />}
          </Group>
        </>}
        {hasBoxTools(p) && p.id && <Pad style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", padding: "0 var(--m-side) 24px" }}>
          <Off><span data-testid="product-boxtools" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <FindBox r={{ pid: p.id, name: p.name }} kind={boxKindOf(p)} api={productBoxApi} />
            <UploadBox pid={p.id} kind={boxKindOf(p)} api={productBoxApi} />
          </span></Off>{off && <Untested />}
          </span>
        </Pad>}

        {/* NAME, STYLE CODE */}
        <Group header="Name" footer={off ? <Untested /> : undefined}><Pad><Off><ProductNameEditor key={p.id} product={p} allProducts={allProducts} call={setProductNameCall} deviceId={getDeviceId()} buildExtras={D.nameExtras} beforeSave={() => seedSearchIdentityFrom(p)} /></Off></Pad></Group>
        <Group header="Style Code" footer="Tap a code to copy it."><Pad><IdentityLine {...identityFor(p, D.identity.map)} emptyText={D.identity.ready ? "No style code, claim or label alias on record" : "Loading…"} /></Pad></Group>

        {/* TYPE, SIZES */}
        <Group header="Type" footer={off ? <Untested /> : D.typeBusy ? "Changing…" : "A product with stock or sales can only change type by the owners. Every change is logged."}>
          <Pad style={{ padding: "6px 16px" }}><Off><Segmented label="Type" value={p.productType || "sneaker"} onChange={D.setType} options={[["sneaker", "Sneaker"], ["clothing", "Clothing"]]} /></Off></Pad>
        </Group>
        <Group header="Available Sizes" footer={off ? <Untested /> : "A tap adds or removes the size at once."}>
          <Pad><div className="nx-sizes">{D.sizeChoices.map((s) => <button type="button" key={s} className="nx-sz" data-size={s} aria-pressed={D.productSizes.includes(s)} disabled={off} onClick={() => D.toggleSize(s)}><b><SizeTag size={s} item={p} /></b></button>)}</div></Pad>
        </Group>

        {/* RECEIVE STOCK: optional, its own action */}
        <DayHeader label="Receive Stock" note="Add re-order quantities, optional" open={D.recvOpen} onToggle={() => D.setRecvOpen((o) => !o)} />
        {D.recvOpen && <>
          <Group footer={<>Posts received movements; changes nothing else on this product.{D.prefillDropped.length > 0 && <Warn text={`${D.prefillDropped.join(", ")} could not be carried over. This product does not have ${D.prefillDropped.length === 1 ? "that size" : "those sizes"}. Add ${D.prefillDropped.length === 1 ? "it" : "them"} to its size list above first if it should.`} />}</>}>
            <PickerRow label="Receive Into" value={D.recvLoc || null} onChange={(v) => D.setRecvLoc(v ?? "")} options={locs} placeholder="Required" title="Receive Into" />
            {D.productSizes.length === 0 ? <Row title="Add sizes above first." />
              : sizesHeld.map((s) => <NumberField key={s} label={`Size ${formatSize(s, p)}`} value={D.recvQtys[s] == null || D.recvQtys[s] === "" ? null : Number(D.recvQtys[s])} onChange={(v) => D.setRecvQtys((q) => ({ ...q, [s]: v == null ? "" : String(v) }))} />)}
          </Group>
          <Pad style={{ padding: "0 var(--m-side) 8px", display: "grid", gap: 6, justifyItems: "center" }}>
            <Button kind="tint" busy={D.recvBusy} disabled={off || !D.recvLoc} data-act="receive" onClick={D.doReceive}>{D.recvLoc ? `Receive into ${labelFor(D.recvLoc, D.recvRegistry)}` : "Pick a Destination First"}</Button>{off && <Untested />}
          </Pad>
          <div className="nx-t-fn" role="status" style={{ minHeight: 34, padding: "0 var(--m-side) 16px" }}>{D.recvMsg && <span className={D.recvMsg.ok ? "nx-green" : "nx-red"}>{D.recvMsg.text}</span>}</div>
        </>}

        {/* PRICING */}
        <Group header="Pricing (ZAR)" footer={<><PriceFlag pid={p.id} categoryKey={p.categoryKey} stockPrice={D.stockPriceDraft} retailPrice={D.retailPriceDraft} />{off && <Untested />}</>}>
          <Field label="Stock Price" prefix="R" inputMode="decimal" placeholder="—" value={D.stockPriceDraft} disabled={off || D.priceSaving} onChange={D.setStockPriceDraft} onBlur={() => D.savePrice("stockPrice", D.stockPriceDraft)} onKeyDown={priceKeys} data-testid="stock-price" />
          <Field label="Retail Price" prefix="R" inputMode="decimal" placeholder="—" value={D.retailPriceDraft} disabled={off || D.priceSaving} onChange={D.setRetailPriceDraft} onBlur={() => D.savePrice("retailPrice", D.retailPriceDraft)} onKeyDown={priceKeys} data-testid="retail-price" />
          {!D.isClothing && <SwitchRow title="Shoebox Option" on={p.hasShoeBoxOption === true} disabled={off} onChange={D.toggleShoebox} />}
        </Group>

        {/* IDENTIFIERS: read only (the POS sequence) */}
        <Group header="Identifiers">
          <Row title="Barcode" value={<span className="nx-num">{typeof p.barcode === "string" && p.barcode.trim() ? p.barcode : "—"}</span>} />
          <Row title="SKU" value={<span className="nx-num">{typeof p.sku === "string" && p.sku.trim() ? p.sku : "—"}</span>} />
          {isPerfume(p) && <Pad>
            {D.indexWarning && <div style={{ paddingBottom: 10 }}><Warn text={D.indexWarning} /></div>}
            <Off><PrintedBarcodeCapture productId={p.id} products={allProducts} value={(D.recapture || !D.printedCode) ? null : D.printedCode} busy={D.savingPrintedBarcode} onCapture={D.savePrintedBarcode} onClear={D.clearPrintedBarcode} /></Off>{off && <Untested />}
          </Pad>}
        </Group>

        {/* HUBS */}
        <Group header="Hubs" footer={<>{D.isClothing && "Clothing cannot be stocked at Hub 1. "}{off && <Untested />}</>}>
          {hub.map(({ id, label }) => { const no = D.isClothing && id === "hub1"; return <CheckRow key={id} title={label} on={D.productHubs.includes(id) && !no} disabled={off || no} onChange={() => D.toggleHub(id)} data-hub={id} />; })}
        </Group>

        <Group><Row red title="Delete Product" value={off ? <Untested /> : undefined} disabled={off} onClick={D.handleDelete} data-act="delete-product" /></Group>
      </Page>
      <Photos photos={D.galleryView} onClose={() => D.setGalleryView(null)} />
      {D.distribOpen && <Old onClose={() => { D.setDistribOpen(false); if (!labelIsRedundant(D.printedCode, D.indexCheck)) D.setPrintOpen(true); }}>
        <InitialDistributionWizard product={p} onClose={() => { D.setDistribOpen(false); if (!labelIsRedundant(D.printedCode, D.indexCheck)) D.setPrintOpen(true); }} />
      </Old>}
      {D.printOpen && D.lastReceived && <Old onClose={() => D.setPrintOpen(false)}>
        <BarcodePrint product={{ id: D.lastReceived.productId, name: D.lastReceived.productName, photoUrl: D.lastReceived.photoUrl }} items={D.lastReceived.items} onClose={() => D.setPrintOpen(false)} />
      </Old>}
    </>
  );
}
