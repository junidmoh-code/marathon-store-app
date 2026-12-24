// ─── INTRODUCE PRODUCTS (P09-intake, S145C-STOCKMOVE): stock.introduce ──────
// Today: Health > Introduce Existing (IntroduceExisting.jsx, a guarded file, left unchanged).
// Everything it reads, decides and writes is in the host (hosts/P09-intake-introduce.jsx): its exports, and
// its component body copied word for word. This file only draws, with the same words and the same states:
// loading, nothing awaiting, the list with its one button (admins only), and the result.
import React from "react";
import { nameOf } from "../../components/stock/sectionRouting";
import { useIntroduce } from "../hosts/P09-intake-introduce.jsx";
import { Button, Group, Page, Row, SkeletonRows, State, Warn } from "../kit";
import { CurrentAppRow } from "../parts";
import { mayWrite } from "./P09-intake-tested";
import { ProductPic } from "./shared";

const SHOWN = 60;   // today's list shows the first 60, and says how many more
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const runText = (run) => Object.entries(run || {}).map(([s, q]) => `${s}${q}`).join(" ");

export function IntroduceProducts() {
  const E = useIntroduce();
  const title = "Introduce Products";
  if (!E) return <Page title={title}><SkeletonRows n={6} photo={56} /></Page>;
  const { isAdmin, loading, busy, progress, result, dests, byId, items, migratable, numeric, cellEstimate, bufferLoc, run, hubRun, config, network, apply, networkSettled } = E;
  const numericNote = numeric.length > 0 ? `${plural(numeric.length, "numeric-size product", "numeric-size products")} still need sizes decided in the Decision Queue.` : null;

  if (result) {
    const ok = !result.failed.length;
    return (
      <Page title={title}>
        <State icon={ok ? "check" : "warning"} title={ok ? "Migration Complete" : "Migration Finished With Errors"}
          text={`${result.done} of ${result.total} products introduced. ${result.cells} target cells written (batch ${result.batchId}).`} />
        <Group footer={ok ? null : <Warn text={`${result.failed.join(" · ")}. Safe to run again: targets already written are untouched.`} />}>
          {result.skippedTaken > 0 && <Row title={`${result.skippedTaken} skipped`} sub="Targets appeared since (another admin or the wizard). Nothing was overwritten." />}
          <Row title="The Engine Manages Them From the Next Scan" sub="Refills and distribution requests appear by themselves." />
          {numericNote && <Row title="Numeric Sizes" sub={numericNote} />}
        </Group>
      </Page>
    );
  }

  // also until the network has answered: shop and hub names, and the runs worked out from them, change when it does
  // (press on c5/9852da64: the text jumped 18 px about 3.7 s after opening)
  if (loading || networkSettled === false) return <Page title={title}><div role="status" aria-label="Loading live stock and targets"><SkeletonRows n={6} photo={56} /></div></Page>;

  if (!items.length) {
    return (
      <Page title={title}>
        <State icon="check" title="Nothing Awaiting Migration" text="Every circulating product is already under engine management. New supplier products go through the Decision Queue." />
      </Page>
    );
  }

  const on = mayWrite("introduce");
  const go = () => { if (!mayWrite("introduce")) return; apply(); };
  const footer = (
    <div className="nx-foot">
      {isAdmin
        ? migratable.length > 0 && (
          <>
            <Button data-act="introduce" disabled={busy || !on} onClick={go}>
              {busy ? `Introducing ${progress ? `${progress.done} of ${progress.total}` : ""}` : `Introduce ${migratable.length} Products to the Engine`}
            </Button>
            {!on && <div className="nx-t-fn nx-l2" style={{ textAlign: "center" }} data-testid="not-tested">Not tested yet</div>}
          </>)
        : <div className="nx-t-fn nx-l2" style={{ textAlign: "center", padding: "8px 0" }}>Admin only. Ask an admin to run the migration.</div>}
    </div>
  );
  const bufferName = nameOf(bufferLoc, network);
  return (
    <Page title={title} footer={footer}>
      {isAdmin && migratable.length > 0 && <CurrentAppRow screen="stock.health" may={[on]} />}
      <Group header={`${plural(migratable.length, "existing product", "existing products")} ready for the engine`}
        footer={<>
          <span style={{ display: "block", marginBottom: 8 }}>
            These already circulate at {dests.map((l) => nameOf(l, network)).join(" / ")} but were never given targets. They are not new products and this is not a decision: your approved policy is applied following each store's own assortment (a store gets targets only for products it carries, by sales or stock; {bufferName} buffers everything). From the next scan the engine creates the refill and distribution work, paced at {config?.maxIntentsPerRun ?? 200} requests per hourly scan, and the warehouse validates it. Nothing moves without a person.
          </span>
          <Warn text={`Expect busy warehouse queues while the backlog drains. Before tapping, set maxIntentsPerRun to the pace the warehouse can absorb per scan: the scan runs 13 times a day (07:00 to 19:00), so the daily ceiling is 13 times that number.${numericNote ? ` ${numericNote}` : ""}`} />
        </>}>
        {/* the whole run, on as many lines as it needs (a value on the right would be cut at 390) */}
        <Row title="Shops" sub={runText(run)} data-run="shops" />
        <Row title={`${bufferName} Buffer`} sub={runText(hubRun)} data-run="buffer" />
        <Row title="Target Cells" value={cellEstimate.toLocaleString()} />
      </Group>
      <div className="nx-group__h nx-t-fn" style={{ paddingInline: "var(--m-side)" }}>Awaiting Engine</div>
      <div>
        {migratable.slice(0, SHOWN).map((i) => {
          const p = byId.get(i.pid);
          return (
            <div key={i.pid} className="nx-item" style={{ "--nx-ph": "56px", minHeight: 72 }}>
              <ProductPic product={p} size={56} />
              <span className="nx-row__t">
                <span className="nx-clip2">{p?.name || i.pid}</span>
                <span className="nx-t-fn nx-l2">{Object.entries(i.byLoc).filter(([, u]) => u > 0).map(([l, u]) => `${nameOf(l, network)} ${u}`).join(" · ")}</span>
                <span className="nx-t-fn nx-l2">Sizes {i.standardSizes.join(", ")}</span>
              </span>
            </div>
          );
        })}
      </div>
      {migratable.length > SHOWN && <div className="nx-group__f nx-t-fn" style={{ paddingInline: "var(--m-side)", textAlign: "center" }}>And {migratable.length - SHOWN} more, all included in the one tap above.</div>}
    </Page>
  );
}
