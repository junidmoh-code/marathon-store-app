// P17-policy: stock.product, one product's targets and where it sits, and the product actions.
// Today this is two places: Engine Policy > Seating > a product > Change (SeatingTab.jsx, SeatingActions.jsx,
// ProductTargetEditor.jsx), and the "⋯" on product rows (ProductActions.jsx ProductActionSheet). Drawn once here;
// other packages link to it with { productId, title }.
// WHO SEES WHAT, as today:
//   - Where it sits: only for Engine Policy (enginePolicyVisibleForViewer). It is a row that opens Engine Policy's
//     Seating (stock.settings.seating) with this product chosen, so the seating read happens there, at the moment
//     it does today (a product picked in Seating), never on this screen (review2-P17, point 2).
//   - Deactivate / Reactivate / Merge / Zero: today they sit only behind the Order screen's "⋯" (Store Assistant),
//     and the sheet itself asks useCanRetireProducts. So here: useCanRetireProducts AND canOpen("shop.browse"),
//     as MergeRow asks (review2-P17, point 1).
// READS: none on open. The holdings read only when the actions sheet opens, as the old sheet did.
import React, { useState } from "react";
import { enginePolicyVisibleForViewer } from "../../config/enginePolicy";
import { useCanRetireProducts } from "../../components/stock/ProductActions.jsx";
import { useProductActionSheetEngine } from "../../components/stock/ProductActions.engine.jsx";
import { labelFor } from "../../components/stock/locations";
import { isDeactivated, deactivationLine } from "../../utils/deactivation";
import { decodeSizeKey } from "../../utils/sizeKey";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { Alert, Group, NavRow, Page, Row, Sheet, SkeletonRows, State, Warn, showToast } from "../kit";
import { CurrentAppRow } from "../parts";
import { SCREENS } from "../registry";
import { NOT_TESTED, viewerOf } from "../packages/P17-policy.js";
import { writeSwitch } from "../writes";

// THE ONE WRITE SWITCH (src/next/writes.js): one key per write job, true only with a named passed test and review.
const PASSED = {};
const mayWrite = writeSwitch(PASSED);
import { ProductPic } from "./shared";
import { Tags, plural } from "./P17-policy-parts.jsx";
import { MergeRow } from "./P17-gap-merge.jsx";

// The old card's note (EnginePolicyCard flash) stays 9 seconds; so does this one.
const NOTE_MS = 9000;
export const flashToast = (kind, text) => showToast({ bad: kind !== "ok", text, icon: "check" }, NOTE_MS);

export function ProductStock({ productId }) {
  const app = useRoot();
  const canRetire = useCanRetireProducts() && !!app?.access?.canOpen("shop.browse");
  const [actions, setActions] = useState(false);
  if (!app?.products) return <Page title="Product" large={false}><SkeletonRows n={4} /></Page>;
  const product = app.products.find((p) => p.id === productId) || null;
  if (!product) return <Page title="Product" large={false}><State icon="box" title="Product Not Found" text="It is not in the product list any more." /></Page>;
  const viewer = viewerOf(app), policy = enginePolicyVisibleForViewer(viewer), off = isDeactivated(product);
  return (
    <>
      <Page title={product.name} large={false}>
        {canRetire && <CurrentAppRow screen="shop.browse" may={[mayWrite(off ? "product-reactivate" : "product-deactivate"), mayWrite("product-zero")]} />}
        <div style={{ display: "flex", gap: 14, alignItems: "center", padding: "12px var(--m-side) 16px" }}>
          <ProductPic product={product} size={76} />
          <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
            <h1 className="nx-t-t3 nx-clip2" style={{ margin: 0 }}>{product.name}</h1>
            {off && <><Tags items={[{ text: "DEACTIVATED" }]} /><span className="nx-t-fn nx-l2">{deactivationLine(product)}</span></>}
            {(product.sizes || []).length > 0 && <span className="nx-t-fn nx-l2">{plural((product.sizes || []).length, "size")}</span>}
          </div>
        </div>
        {policy ? (SCREENS["stock.settings.seating"] && <Group><NavRow to="stock.settings.seating" params={{ productId }} icon="pin" title="Where It Sits" /></Group>)
          : !canRetire && <State icon="box" title="Nothing to Change Here" text="Where a product sits is set in Engine Policy." />}
        {canRetire && <Group><Row title="Deactivate, Merge or Zero" chevron onClick={() => setActions(true)} data-act="product-actions" /></Group>}
      </Page>
      {canRetire && <Sheet open={actions} onClose={() => setActions(false)} title="Product Actions" detent="content" label="Product actions">
        {actions && <ProductActions product={product} products={app.products} onClose={() => setActions(false)} />}
      </Sheet>}
    </>
  );
}

// ── Deactivate, reactivate, merge, zero (ProductActions.jsx ProductActionSheet) ──
function ProductActions({ product, products, onClose }) {
  const E = useProductActionSheetEngine({ product, products, onChanged: undefined, onClose });
  const { held, busy, note, confirmZero, deactivated, totalHeld, registry } = E;
  const toggleJob = deactivated ? "product-reactivate" : "product-deactivate";
  const on = mayWrite(toggleJob) && mayWrite("product-zero"); // the note under the buttons
  return (
    <>
      <Group header={held && totalHeld > 0 ? `Still Holds ${plural(totalHeld, "Unit")}` : "Stock"} footer={held && totalHeld > 0 ? "Stock does not block deactivation. Zeroing these cells is a separate action." : null}>
        {held === null ? <Row title="Checking what it holds…" />
          : totalHeld === 0 ? <Row title="Holds no stock anywhere." />
          : held.map((r) => <Row key={r.loc} title={labelFor(r.loc, registry)} value={String(r.qty)}
              sub={r.sizes.map((s) => `${formatSize(decodeSizeKey(s.sizeKey))}×${s.qty}`).join(" ")} />)}
      </Group>
      <Group footer={note ? (note.tone === "err" ? <Warn text={note.text} /> : note.text) : (!on ? NOT_TESTED : null)}>
        <Row title={deactivated ? "Reactivate" : "Deactivate"} sub={deactivated ? "Put it back on the lists" : "Retire this finished line"} button red={!deactivated}
          disabled={busy || !mayWrite(toggleJob)} onClick={(...a) => { if (!mayWrite(toggleJob)) return; E.doToggle(...a); }} data-act="deactivate" />
        <MergeRow product={product} busy={busy} onClose={onClose} />
        {totalHeld > 0 && <Row title={`Zero Its ${plural(totalHeld, "Remaining Unit")}`} sub="Separate action" button red disabled={busy || !mayWrite("product-zero")} onClick={() => E.setConfirmZero(true)} data-act="zero" />}
      </Group>
      <Alert open={confirmZero} title={`Zero ${plural(totalHeld, "unit")}?`}
        message={`Across ${plural((held || []).length, "location")}. Each cell is written as a negative adjustment with a reason. It lands in the ledger and can be adjusted back.`}
        buttons={[{ text: "Cancel", onClick: () => E.setConfirmZero(false) }, { text: busy ? "Zeroing…" : "Yes, Zero Them", bold: true, onClick: (...a) => { if (!mayWrite("product-zero")) return; E.doZero(...a); } }]} />
    </>
  );
}
