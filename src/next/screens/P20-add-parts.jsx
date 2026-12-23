// Small pieces the three P20-add screens share (S145-REDESIGN). Drawing only:
// every rule is in the lifted engines next to the old files.
import React, { useEffect, useRef } from "react";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { Group, Icon, Row, Warn, cx } from "../kit";
import { useNav, useScreen } from "../nav";
import { SCREENS, openOldApp } from "../registry";
import { writeSwitch } from "../writes";
import { ProductPic } from "./shared";

/** A boxed message in the page. tone: "warn" (yellow first sentence), "bad" (red), "good" (green), else plain. */
export function Note({ tone, children, role }) {
  if (tone === "warn" && typeof children === "string") return <div className="nx-note nx-t-sub" role={role}><Warn text={children} /></div>;
  return (
    <div className={cx("nx-note nx-t-sub", tone === "bad" && "nx-red", tone === "good" && "nx-green")} role={role || (tone === "bad" ? "alert" : undefined)}>
      {tone === "warn" && <Icon name="warning" size={16} className="nx-yellow" />}
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{children}</span>
    </div>
  );
}

/** Words under a group's title, in the page's side margin. */
export const Lead = ({ children, className }) => <p className={cx("nx-t-sub nx-l2", className)} style={{ margin: "0 var(--m-side) 14px", overflowWrap: "anywhere" }}>{children}</p>;

/** The product to add stock to: its own page in the new app when that is built, else today's product page.
 *  prefill: what was typed in the form, carried as today (AdminView's receivePrefill). */
export function useOpenProduct() {
  const nav = useNav();
  return (app, productId, prefill) => {
    if (!productId) return;
    if (SCREENS["products.detail"] && app?.access?.canOpen("products.detail")) nav.replace("products.detail", { productId, prefill: prefill || null });
    else openOldApp("products.list", `#product/${productId}`);
  };
}

/** "Is it one of these?" — today's CandidateCards rows: photo, name, the code that matched, why it is here, and the action. */
export function CandidateRows({ suggestions, onPick, cta = "Add Stock", limit = 6, photo = 64, disabled }) {
  return (
    <div className="nx-group"><div className="nx-group__b">
      {suggestions.slice(0, limit).map((s) => (
        <div key={s.product.id} className="nx-item" style={{ "--nx-ph": `${photo}px` }} data-candidate={s.product.id}>
          <button type="button" className="nx-item__tap" disabled={disabled} aria-label={`${cta}: ${s.product.name || "Unnamed product"}`} onClick={() => onPick(s.product)} />
          <ProductPic product={s.product} size={photo} />
          <span className="nx-row__t">
            <span className="nx-clip2">{s.product.name || "Unnamed product"}</span>
            {s.code && <span className="nx-t-fn nx-l2 nx-num">{formatStyleCodeForDisplay(s.code)}{s.field === "pending" ? " (pending)" : ""}</span>}
            {!!s.reasons?.length && <span className="nx-t-fn nx-l2 nx-clip2">{s.reasons.join(" · ")}</span>}
          </span>
          <span className="nx-cap nx-cap--tint" aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", flex: "none", pointerEvents: "none" }}>{cta}</span>
        </div>
      ))}
    </div></div>
  );
}

/** After a save with stock: the engine asks for Initial Distribution (distribProduct), when the old
 *  AdminView opened its card. Open it once. how: "push" over this screen, or "replace" this screen. */
export function useDistributeWhenAsked(H, how = "push") {
  const nav = useNav(), scr = useScreen(); const asked = useRef(null);
  const p = H?.distribProduct || null;
  useEffect(() => {
    if (!p) { asked.current = null; return; }
    if (!scr.top || asked.current === p) return;
    asked.current = p; nav[how]("products.distribute", { productId: p.id, from: "add" });
  }, [p, scr.top, nav, how]);
}

/** Writing buttons stay off on the preview until their same-writes test and review have passed (Junid, 22:55).
 *  The one switch is src/next/writes.js. A job goes in PASSED ("add.save": true) only with the passed
 *  same-writes run and the review named in the commit. P20's jobs, one per button that writes:
 *    add.save           Save Product (createProduct, uploads)
 *    add.lookup         the style code lookup (resolveStyleCode, labelAlias)
 *    add.readlabel      the billed label reader (readStyleCodeLabel): tongue label and box barcode photos
 *    add.exempt         "Add Without a Style Code" (the exemption is written with the product)
 *    print.open         "Print Labels": setPrintOpen(false), then the print sheet (stock.barcodes, P18's BarcodePrint,
 *                       which reserves barcodes as it opens). The same key in P20-add-saving.jsx gates onDraftReceived;
 *                       both are listed in docs/newapp/P20-add-checklist.md ("The print.open key"). Flip them together.
 *    (Still Saving and Share Out keep their own keys, in their own files) */
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
export const NOT_TESTED = "Not tested yet";
export const NotTested = ({ job }) => (mayWrite(job) ? null : <p className="nx-t-fn nx-amber" role="note" style={{ margin: 0, textAlign: "center" }}>{NOT_TESTED}</p>);

/** The print step the old screen opened after stock was received (BarcodePrint, P18's): a way on to it, or not now. */
export function PrintStep({ H, app }) {
  const nav = useNav(); const lr = H?.printOpen ? H.lastReceived : null;
  if (!lr) return null;
  const print = () => {
    if (!mayWrite("print.open")) return;   // the print sheet reserves barcodes: a write
    const { items, productId } = lr; H.setPrintOpen(false);
    if (SCREENS["stock.barcodes"] && app?.access?.canOpen("stock.barcodes")) nav.push("stock.barcodes", { productId, items });
    else openOldApp("stock.barcodes");
  };
  return (
    <Group header="Print Labels" footer="The stock arrived. Print a label for each unit before it goes on the shelf.">
      <Row title={<span className="nx-clip">{lr.productName || "New product"}</span>} sub={lr.items.map((r) => `${r.size}×${r.added}`).join(", ")} />
      <Row button icon="printer" title="Print Labels" sub={mayWrite("print.open") ? undefined : NOT_TESTED} disabled={!mayWrite("print.open")} data-act="print" onClick={print} />
      <Row button title="Not Now" data-act="print-later" onClick={() => H.setPrintOpen(false)} />
    </Group>
  );
}
