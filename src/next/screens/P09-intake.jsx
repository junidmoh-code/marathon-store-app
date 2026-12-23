// ─── INTRODUCE PRODUCTS (P09-intake, S145C-STOCKMOVE): stock.introduce ──────
// Today: Health > Introduce Existing (IntroduceExisting.jsx, a GUARDED file: read and called, never changed).
// What is read: the same four hooks, in the host (hosts/P09-intake.jsx). What is worked out and saved: the
// file's own exports, computeUnintroduced, destsFrom and migrateToEngine, with the arguments it passes them.
// Restated from its component body, because no export holds them (named in the hand-in):
//   - who may apply: the owner or stockRole "admin" (line 27);
//   - never work out the list from half-loaded data (line 30);
//   - the apply step's guard, arguments and order (lines 55-65).
// The policy preview (which runs, how many target cells: lines 44-53 and 110-121) is a calculation inside the
// body: it opens in today's app.
import React, { useMemo, useState } from "react";
import { computeUnintroduced, destsFrom, migrateToEngine } from "../../components/stock/introduceExistingCore";
import { nameOf } from "../../components/stock/sectionRouting";
import { useRoot } from "../engine";
import { useIntroduce } from "../hosts/P09-intake";
import { Button, Group, Page, Row, SkeletonRows, State, Warn } from "../kit";
import { openOldApp } from "../registry";
import { ProductPic } from "./shared";

const SHOWN = 60;   // today's list shows the first 60, and says how many more
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function IntroduceProducts() {
  const app = useRoot(), R = useIntroduce();
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(null), [result, setResult] = useState(null);
  const allStock = R?.allStock, allTargetsRaw = R?.allTargetsRaw, config = R?.config, network = R?.network;
  const allTargets = allTargetsRaw || {};
  const isAdmin = !!app && (app.isSuperAdmin || app.permRecord?.stockRole === "admin");
  const loading = !R || allTargetsRaw == null || !allStock || !Object.keys(allStock).length;
  const dests = useMemo(() => destsFrom(config), [config]);
  const products = app?.products;
  const byId = useMemo(() => new Map((products || []).map((p) => [p.id, p])), [products]);
  const items = useMemo(
    () => (loading ? [] : computeUnintroduced(allStock, allTargets, byId, dests, config?.categoryPolicy)),
    [loading, allStock, allTargets, byId, dests, config],   // eslint-disable-line react-hooks/exhaustive-deps
  );
  const migratable = items.filter((i) => i.migratable);
  const numeric = items.filter((i) => !i.migratable);

  const apply = async () => {
    if (busy || !isAdmin || !migratable.length) return;
    setBusy(true);
    setResult(null);
    const res = await migrateToEngine(items, {
      config, approvedBy: "introduce-existing", onProgress: setProgress, network,
    });
    setResult(res);
    setBusy(false);
    setProgress(null);
  };

  const numericNote = numeric.length > 0 ? `${plural(numeric.length, "product", "products")} with numeric sizes still need sizes decided in the Decision Queue.` : null;
  const policyRow = <Row icon="open" title="See the Policy in the Current App" sub="Runs for shops and the buffer hub, and target cells" chevron data-act="policy" onClick={() => openOldApp("stock.introduce")} />;

  if (result) {
    const ok = !result.failed.length;
    return (
      <Page title="Introduce Products">
        <State icon={ok ? "check" : "warning"} title={ok ? "Migration Complete" : "Finished With Errors"}
          text={`${result.done} of ${result.total} products introduced. ${result.cells} target cells written (batch ${result.batchId}).`} />
        <Group footer={ok ? null : <Warn text={`${result.failed.join(" · ")}. Safe to run again: targets already written are untouched.`} />}>
          {result.skippedTaken > 0 && <Row title={`${plural(result.skippedTaken, "product", "products")} skipped`} sub="Targets appeared since (another admin or the wizard). Nothing was overwritten." />}
          <Row title="The engine manages them from the next scan" sub="Refills and distribution requests appear by themselves." />
          {numericNote && <Row title={numericNote} />}
        </Group>
      </Page>
    );
  }

  if (loading) return <Page title="Introduce Products"><SkeletonRows n={6} photo={56} /></Page>;

  if (!items.length) {
    return (
      <Page title="Introduce Products">
        <State icon="check" title="Nothing Awaiting Migration" text="Every circulating product is already under engine management. New supplier products go through the Decision Queue." />
      </Page>
    );
  }

  const footer = (
    <div className="nx-foot">
      {isAdmin
        ? migratable.length > 0 && (
          <Button data-act="introduce" disabled={busy} onClick={apply}>
            {busy ? `Introducing ${progress ? `${progress.done} of ${progress.total}` : ""}` : `Introduce ${plural(migratable.length, "Product", "Products")} to the Engine`}
          </Button>)
        : <div className="nx-t-fn nx-l2" style={{ textAlign: "center", padding: "8px 0" }}>Admin only. Ask an admin to run the migration.</div>}
    </div>
  );
  return (
    <Page title="Introduce Products" footer={footer}>
      <Group header={`${plural(migratable.length, "product", "products")} ready for the engine`}
        footer={<>
          <span style={{ display: "block", marginBottom: 8 }}>{`These already circulate at ${dests.map((l) => nameOf(l, network)).join(" / ")} but were never given targets. They are not new products and this is not a decision: your approved policy is applied, following each store's own assortment. From the next scan the engine creates the refill and distribution work, paced at ${config?.maxIntentsPerRun ?? 200} requests per hourly scan, and the warehouse validates it; nothing moves without a person.`}</span>
          <Warn text={`Expect busy warehouse queues while the backlog drains. Before tapping, set maxIntentsPerRun to the pace the warehouse can absorb per scan: the scan runs 13 times a day (07:00 to 19:00), so the daily ceiling is 13 times that number.${numericNote ? ` ${numericNote}` : ""}`} />
        </>}>
        {policyRow}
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
      {migratable.length > SHOWN && <div className="nx-group__f nx-t-fn" style={{ paddingInline: "var(--m-side)", textAlign: "center" }}>And {migratable.length - SHOWN} more, all included in the one tap.</div>}
    </Page>
  );
}
