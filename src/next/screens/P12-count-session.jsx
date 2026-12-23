// ─── STOCK TAKE (P12-count: stock.count.session) ─────────────────────────────
// Today: the Count tab of the Stock console, src/components/stock/CountSession.jsx, for actorRole "admin" only.
// Its state, read and commit are lifted word for word into CountSession.engine.jsx and run by the host
// (hosts/P12-count.jsx). Each counted size is the same applyMovement / setCellState call as today. This file only draws.
import React from "react";
import { activeLocations, labelFor } from "../../components/stock/locations";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { CurrentAppRow, Field, PickerRow } from "../parts";
import { Button, Group, Page, Search, SkeletonRows, State, ToastView } from "../kit";
import { useScreen } from "../nav";
import { useCountSession } from "../hosts/P12-count.jsx";
import { NOT_TESTED, mayWrite } from "../packages/P12-count.js";
import { ProductPic } from "./shared";

export function CountSessionScreen() {
  const app = useRoot(), E = useCountSession(), scr = useScreen();
  // Today StockView draws this tab only for actorRole === "admin" (ADMIN_ONLY_TABS).
  if (app && app.stockRole !== "admin") return <Page title="Stock Take"><State icon="person" title="For Admins" text="Only a stock admin can run a stock take." /></Page>;
  if (!E) return <Page title="Stock Take"><SkeletonRows n={4} photo={44} /></Page>;
  const ready = !!E.loc && !!E.product;
  const options = activeLocations(E.registry).map((l) => ({ value: l.id, label: labelFor(l.id, E.registry) }));
  return (
    <>
      <Page title="Stock Take" footer={ready ? <div className="nx-foot"><Button busy={E.busy} disabled={!mayWrite("sessionCommit")} data-act="commit" onClick={() => { if (!mayWrite("sessionCommit")) return; E.commit(); }}>{mayWrite("sessionCommit") ? "Commit Counts" : `Commit Counts: ${NOT_TESTED}`}</Button></div> : null}>
        <CurrentAppRow screen="stock.count.session" may={[mayWrite("sessionCommit")]} />
        <Group>
          <PickerRow label="Location" icon="building" value={E.loc || null} onChange={(v) => E.setLoc(v || "")} options={options} placeholder="Choose" />
          {E.product && <div className="nx-item" style={{ "--nx-ph": "44px", minHeight: 60 }} data-testid="chosen-product">
            <ProductPic product={E.product} size={44} />
            <span className="nx-row__t"><span className="nx-clip">{E.product.name}</span><span className="nx-t-fn nx-l2">Product</span></span>
            <button type="button" className="nx-cap nx-cap--grey nx-live" data-act="change" onClick={() => { E.setProductId(""); E.setCounts({}); E.setQ(""); }}>Change</button>
          </div>}
        </Group>
        {!E.product && (
          <>
            <Search value={E.q} onChange={E.setQ} placeholder="Search product or barcode" />
            {E.q.trim() && (E.matches.length === 0
              ? <State icon="search" title="No Results" text={`No products match "${E.q.trim()}".`} />
              : <Group>{E.matches.map((p) => (
                <div key={p.id} className="nx-item" style={{ "--nx-ph": "44px", minHeight: 60 }}>
                  <button type="button" className="nx-item__tap" aria-label={p.name} data-act="pick" onClick={() => { E.setProductId(p.id); E.setCounts({}); E.setQ(""); }} />
                  <ProductPic product={p} size={44} />
                  <span className="nx-row__t"><span className="nx-clip">{p.name}</span>{p.category && <span className="nx-t-fn nx-l2">{p.category}</span>}</span>
                </div>))}</Group>)}
          </>
        )}
        {!ready ? (E.q.trim() && !E.product ? null : <State icon="count" title="Pick a Location and Product" text="Counting is per size: count what you have, leave the rest." />)
          : <Group header="Counted Quantity per Size" footer="System is what the stock holds now. The difference is recorded as an adjustment, and the size becomes live.">
            {E.sizes.map((s) => {
              const st = E.curState(s), live = st === "live";
              return <Field key={s} label={`Size ${formatSize(s, E.product)}`} value={E.counts[s] ?? ""} onChange={(v) => E.setCounts((c) => ({ ...c, [s]: v }))}
                inputMode="numeric" placeholder="Count" clear={false} data-size={s}
                hint={<span>System {E.curQty(s)} · <span className={live ? "nx-green" : "nx-amber"}>{live ? "live" : st}</span></span>} />;
            })}
          </Group>}
      </Page>
      {scr.id != null && <ToastView t={E.toast ? { bad: E.toast.kind !== "ok", text: E.toast.text } : null} onClose={() => E.setToast(null)} />}
    </>
  );
}
