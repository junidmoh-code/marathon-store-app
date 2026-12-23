// P17-policy: stock.product, one product's targets and where it sits, and the product actions.
// Today this is two places: Engine Policy > Seating > a product > Change (SeatingTab.jsx, SeatingActions.jsx,
// ProductTargetEditor.jsx), and the "⋯" on product rows (ProductActions.jsx ProductActionSheet). Drawn once here;
// other packages link to it with { productId, title }.
// WHO SEES WHAT, as today:
//   - Where it sits, and changing it: only for Engine Policy (enginePolicyVisibleForViewer, the gate the old card,
//     its route and its Seating tab all ask). Inside, every button asks its own rule (useSeatingActions).
//   - Deactivate / Reactivate / Merge / Zero: only for useCanRetireProducts (owner or stockRole admin).
// READS, as today: the seating read (readSeatingContext, per location and product) only for Engine Policy people,
// through the lifted Seating tab hook; the holdings read only when the actions sheet opens, as the old sheet did.
import React, { useCallback, useEffect, useState } from "react";
import { enginePolicyVisibleForViewer } from "../../config/enginePolicy";
import { useCanRetireProducts } from "../../components/stock/ProductActions.jsx";
import { useProductActionSheetEngine } from "../../components/stock/ProductActions.engine.jsx";
import { useSeatingTabEngine } from "../../components/stock/SeatingTab.engine.jsx";
import { labelFor } from "../../components/stock/locations";
import { isDeactivated, deactivationLine } from "../../utils/deactivation";
import { decodeSizeKey } from "../../utils/sizeKey";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { Alert, Group, Page, Row, Sheet, SkeletonRows, State, Warn, showToast } from "../kit";
import { useNav } from "../nav";
import { SCREENS } from "../registry";
import { NOT_TESTED, viewerOf } from "../packages/P17-policy.js";
import { writeSwitch } from "../writes";

// THE ONE WRITE SWITCH (src/next/writes.js): one key per write job, true only with a named passed test and review.
const PASSED = {};
const mayWrite = writeSwitch(PASSED);
import { ProductPic } from "./shared";
import { SeatLine, SeatSheet, plural } from "./P17-policy-parts.jsx";

// The old card's note (EnginePolicyCard flash) stays 9 seconds; so does this one.
const NOTE_MS = 9000;
export const flashToast = (kind, text) => showToast({ bad: kind !== "ok", text, icon: "check" }, NOTE_MS);

export function ProductStock({ productId }) {
  const app = useRoot(), nav = useNav(), front = nav.tab === "stock";
  const canRetire = useCanRetireProducts();
  const [actions, setActions] = useState(false);
  if (!app?.products) return <Page title="Product" large={false}><SkeletonRows n={4} /></Page>;
  const product = app.products.find((p) => p.id === productId) || null;
  if (!product) return <Page title="Product" large={false}><State icon="box" title="Product Not Found" text="It is not in the product list any more." /></Page>;
  const viewer = viewerOf(app), policy = enginePolicyVisibleForViewer(viewer), off = isDeactivated(product);
  return (
    <>
      <Page title={product.name} large={false}>
        <div style={{ display: "flex", gap: 14, alignItems: "center", padding: "12px var(--m-side) 16px" }}>
          <ProductPic product={product} size={76} />
          <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
            <h1 className="nx-t-t3 nx-clip2" style={{ margin: 0 }}>{product.name}</h1>
            {off && <span className="nx-t-fn nx-l2">{deactivationLine(product) || "Deactivated"}</span>}
            {(product.sizes || []).length > 0 && <span className="nx-t-fn nx-l2">{plural((product.sizes || []).length, "size")}</span>}
          </div>
        </div>
        {policy && front ? <Seating products={app.products} viewer={viewer} productId={productId} />
          : !canRetire && <State icon="box" title="Nothing to Change Here" text="Where a product sits is set in Engine Policy." />}
        {canRetire && <Group><Row title="Deactivate, Merge or Zero" chevron onClick={() => setActions(true)} data-act="product-actions" /></Group>}
      </Page>
      {canRetire && <Sheet open={actions} onClose={() => setActions(false)} title="Product Actions" detent="content" label="Product actions">
        {actions && <ProductActions product={product} products={app.products} onClose={() => setActions(false)} />}
      </Sheet>}
    </>
  );
}

// ── Where it sits: the Seating tab, for this one product ──
function Seating({ products, viewer, productId }) {
  const nav = useNav();
  const E = useSeatingTabEngine({ products, viewer, flash: flashToast });
  const { pid, choose } = E;
  useEffect(() => { if (pid !== productId && !pid) choose(productId); }, [pid, productId, choose]);
  // A barcode scanned while this is open chooses that product, as on the Seating tab: here that opens it.
  useEffect(() => { if (pid && pid !== productId) nav.replace("stock.product", { productId: pid, title: E.byId[pid]?.name }); }, [pid, productId, nav, E.byId]);
  const [open, setOpen] = useState("");
  const done = useCallback((msg) => { flashToast("ok", msg); setOpen(""); E.refresh(); }, [E]);
  const seat = E.rows.find((r) => r.loc === open) || null;
  return (
    <>
      <Group header={E.loading ? "Where It Sits · reading…" : `Where It Sits · ${E.seatedCount} seated`}
        footer={E.error ? <Warn text={`${E.error}. Refresh to try again.`} /> : null}>
        {!E.full && E.loading ? <SkeletonRows n={4} photo={0} /> : E.rows.map((s) => (
          <SeatLine key={s.loc} seat={s} label={labelFor(s.loc, E.registry)} onOpen={() => setOpen(s.loc)} />
        ))}
        <Row title={E.loading ? "Reading…" : "Refresh"} button disabled={E.loading} onClick={E.refresh} data-act="refresh" />
      </Group>
      <SeatSheet open={!!seat} onClose={() => setOpen("")} seat={seat} product={E.product} label={seat ? labelFor(seat.loc, E.registry) : ""}
        registry={E.registry} locations={E.contextLocations} destinations={E.rowLocations} ctx={E.full} viewer={viewer}
        onDone={done} onFail={(msg) => flashToast("bad", msg)} />
    </>
  );
}

// ── Deactivate, reactivate, merge, zero (ProductActions.jsx ProductActionSheet) ──
function ProductActions({ product, products, onClose }) {
  const nav = useNav();
  const E = useProductActionSheetEngine({ product, products, onChanged: undefined, onClose });
  const { held, busy, note, confirmZero, deactivated, totalHeld, registry } = E;
  const toggleJob = deactivated ? "product-reactivate" : "product-deactivate";
  const on = mayWrite(toggleJob) && mayWrite("product-zero"); // the note under the buttons
  const merge = SCREENS["stock.duplicates.merge"];
  return (
    <>
      <Group header="Stock" footer={held && totalHeld > 0 ? "Stock does not block deactivation. Zeroing these cells is a separate action." : null}>
        {held === null ? <Row title="Checking what it holds…" />
          : totalHeld === 0 ? <Row title="Holds no stock anywhere." />
          : held.map((r) => <Row key={r.loc} title={labelFor(r.loc, registry)} value={String(r.qty)}
              sub={r.sizes.map((s) => `${formatSize(decodeSizeKey(s.sizeKey))}×${s.qty}`).join(" ")} />)}
      </Group>
      <Group footer={note ? (note.tone === "err" ? <Warn text={note.text} /> : note.text) : (!on ? NOT_TESTED : null)}>
        <Row title={deactivated ? "Reactivate" : "Deactivate"} sub={deactivated ? "Put it back on the lists" : "Retire this finished line"} button red={!deactivated}
          disabled={busy || !mayWrite(toggleJob)} onClick={(...a) => { if (!mayWrite(toggleJob)) return; E.doToggle(...a); }} data-act="deactivate" />
        <Row title="Merge Into Another Product…" button disabled={busy || !merge}
          sub={merge ? undefined : "Not in the new app yet"} onClick={merge ? () => { onClose(); nav.push("stock.duplicates.merge", { productId: product.id, title: product.name }); } : undefined} data-act="merge" />
        {totalHeld > 0 && <Row title={`Zero Its ${plural(totalHeld, "Remaining Unit")}`} sub="Separate action" button red disabled={busy || !mayWrite("product-zero")} onClick={() => E.setConfirmZero(true)} data-act="zero" />}
      </Group>
      <Alert open={confirmZero} title={`Zero ${plural(totalHeld, "unit")}?`}
        message={`Across ${plural((held || []).length, "location")}. Each cell is written as a negative adjustment with a reason. It lands in the ledger and can be adjusted back.`}
        buttons={[{ text: "Cancel", onClick: () => E.setConfirmZero(false) }, { text: busy ? "Zeroing…" : "Yes, Zero Them", bold: true, onClick: (...a) => { if (!mayWrite("product-zero")) return; E.doZero(...a); } }]} />
    </>
  );
}
