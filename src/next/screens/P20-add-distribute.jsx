// ─── SHARE OUT (P20-add, products.distribute) ────────────────────────────────
// Today's Initial Distribution wizard (InitialDistributionWizard.jsx), drawn as a
// screen of steps: resume an unfinished batch, ask, choose, done or retry.
// Every read, sum, draft and transfer is the lifted engine's
// (InitialDistributionWizard.engine.jsx, run once by hosts/P20-add-distribute.jsx):
// runTransfers is called with exactly the arguments the old buttons give it,
// and its own `if (busy) return` is the double-tap guard, as today.
//
// Opened with { productId, from }:
//   from "add"    after a new product was saved with stock at Central (A036).
//                 Closing does what AdminView's onClose does: distribProduct
//                 cleared, then the print sheet unless the box carries its own barcode.
//   from "detail" after a receive on one product (A043). Closing does what
//                 AdminProductDetail's onClose does: distribOpen cleared, then the
//                 print sheet unless the printed label makes it redundant.
// The print sheet itself is drawn by the screen underneath (products.add, products.detail).
import React, { useEffect, useRef } from "react";
import { destLabel } from "../../components/stock/distributionSuggest";
import { clearDistDraft } from "../../components/stock/InitialDistributionWizard.engine.jsx";
import { labelIsRedundant } from "../../components/stock/printedBarcodeStore";
import { Button, Group, Page, Row, SkeletonRows, State, Stepper, Warn } from "../kit";
import { CheckRow, useLeaveGuard } from "../parts";
import { useNav } from "../nav";
import { useAdmin, useProductDetail } from "../hosts/P19-catalogue.jsx";
import { useDistribution, productIdOf } from "../hosts/P20-add-distribute.jsx";
import { ProductPic } from "./shared";
import { writeSwitch } from "../writes";

/** Buttons that create transfers stay off until their same-writes test (writes/P20-add-distribute.mjs) AND
 *  review have passed: the one switch, src/next/writes.js. A job goes in PASSED only with both named in the commit. */
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
const NOT_TESTED = "Not tested yet";
/** Each button's job, and the same check at the start of what it does (Enter or a double tap cannot get round it). */
const guarded = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn(...a); };

const plural = (n, one, many = `${one}s`) => (n === 1 ? one : many);

/** What closing does, for the screen that opened this one. Runs once. */
function useClose({ from, productId }) {
  const A = useAdmin(), D = useProductDetail();
  const ctx = useRef(); ctx.current = { A, D };
  const done = useRef(false), alive = useRef(false);
  const run = () => {
    if (done.current) return; done.current = true;
    const { A: a, D: d } = ctx.current;
    if (from === "add" && a) {
      a.setDistribProduct(null);
      // The print step reserves barcodes as it opens: it is a write, gated as one ("print.open").
      if (!a.distribUsesPrintedBarcode && mayWrite("print.open")) a.setPrintOpen(true);
    } else if (from === "detail" && d && d.product?.id === productId) {
      d.setDistribOpen(false);
      if (!labelIsRedundant(d.printedCode, d.indexCheck) && mayWrite("print.open")) d.setPrintOpen(true);
    }
  };
  // Back arrow, edge swipe or the phone's back: the screen goes, and closing happens as with ✕ today.
  // (A microtask later, so a development double mount is not taken for a close.)
  useEffect(() => { alive.current = true; return () => { alive.current = false; queueMicrotask(() => { if (!alive.current) run(); }); }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return run;
}

export function DistributeScreen(props) {
  const nav = useNav(), V = useDistribution(), A = useAdmin();
  // products.add opens this bare when the engine asks (distribProduct): that is the add flow.
  const given = productIdOf(props), first = useRef(null);
  if (!first.current) first.current = given || A?.distribProduct?.id || null;   // kept: closing clears distribProduct
  const productId = first.current;
  const from = props.from || (!given && productId ? "add" : null);
  const close = useClose({ from, productId });
  // Today ✕ and a tap outside do nothing while transfers are on their way: here Back asks first.
  const guard = useLeaveGuard(!!V?.busy, { title: "Still Sending", message: "Transfers are being created. Leave and they carry on; the result is not shown.", leaveText: "Leave" });
  const leave = () => { close(); guard.done(); nav.pop(); };
  const title = "Share Out";
  if (!productId) return <Page title={title} large={false}><State icon="warning" title="No Product" text="Open Share Out from a product." action={{ text: "Back", onClick: () => nav.pop() }} /></Page>;
  if (!V || V.productId !== productId) return <Page title={title} large={false}><SkeletonRows n={4} photo={56} /></Page>;
  return <Steps V={V} leave={leave} title={title} />;
}

function Head({ product }) {
  return (
    <div className="nx-item" style={{ "--nx-ph": "56px" }}>
      <ProductPic product={product} size={56} />
      <span className="nx-row__t"><span className="nx-clip2">{product.name}</span><span className="nx-t-fn nx-l2">Initial distribution</span></span>
    </div>
  );
}

function Steps({ V, leave, title }) {
  const { product, network, step, busy } = V;
  const foot = (...kids) => <div className="nx-foot">{kids}</div>;
  const untested = (job) => !mayWrite(job) && <div className="nx-t-fn nx-l2" data-testid="not-tested" style={{ textAlign: "center" }}>{NOT_TESTED}</div>;

  if (step === "resume") {
    const d = V.draft, units = d.pending.reduce((n, l) => n + l.qty, 0);
    return (
      <Page title={title} large={false} footer={foot(
        <Button key="r" data-act="resume" busy={busy} disabled={!mayWrite("distribute.resume")} onClick={guarded("distribute.resume", () => V.runTransfers(d.pending, d.moved || 0))}>{busy ? "Resuming…" : "Resume Distribution"}</Button>,
        <React.Fragment key="n">{untested("distribute.resume")}</React.Fragment>,
        <Button key="d" kind="grey" data-act="discard" disabled={busy} onClick={() => { clearDistDraft(product.id); leave(); }}>Discard Distribution</Button>,
      )}>
        <Head product={product} />
        <Group header="Unfinished Distribution Found" footer="Resume finishes exactly this batch. Lines that already landed are recognised and never sent twice. Discard abandons the pending lines and closes; anything already sent stays in Movement History.">
          <Row title={`${d.pending.length} ${plural(d.pending.length, "line")} · ${units} units were not confirmed sent`} sub={d.moved > 0 ? `${d.moved} units already landed and will never be re-sent` : undefined} />
          {d.pending.map((l, i) => <Row key={i} title={destLabel(l.dest, network)} value={`Size ${l.size} × ${l.qty}`} />)}
        </Group>
      </Page>
    );
  }

  if (step === "ask") {
    return (
      <Page title={title} large={false} footer={foot(
        <Button key="s" data-act="start" disabled={V.central == null} onClick={V.start}>Start Distribution</Button>,
        <Button key="k" kind="plain" data-act="skip" onClick={leave}>Skip for Now</Button>,
      )}>
        <Head product={product} />
        <Group footer="Skip keeps everything at Central. Nothing is created.">
          <Row title="This product has been received successfully." sub="Would you like to distribute it now?" />
        </Group>
      </Page>
    );
  }

  if (step === "edit") {
    const { dests, locsOn, alloc, sizes, remaining, overAllocated, enabledLines, destTotals, totalUnits, centralLeft } = V;
    const n = enabledLines.length;
    const off = busy || overAllocated.length > 0 || n === 0;
    return (
      <Page title={title} large={false} footer={foot(
        <Button key="c" kind="fill" data-act="create" busy={busy} disabled={off || !mayWrite("distribute.create")} onClick={guarded("distribute.create", () => V.runTransfers(enabledLines))}>{busy ? "Creating transfers…" : `Create ${n} Transfer ${plural(n, "Line")}`}</Button>,
        <React.Fragment key="n">{untested("distribute.create")}</React.Fragment>,
        <Button key="x" kind="plain" data-act="cancel" disabled={busy} onClick={leave}>Cancel</Button>,
      )}>
        <Head product={product} />
        <Group header="Send To">
          {dests.map((dest) => <CheckRow key={dest} data-dest={dest} title={destLabel(dest, network)} on={!!locsOn[dest]} disabled={busy} onChange={() => !busy && V.setLocsOn((l) => ({ ...l, [dest]: !l[dest] }))} />)}
        </Group>
        {dests.filter((d) => locsOn[d]).map((dest) => (
          <Group key={dest} header={`${destLabel(dest, network)} · ${sizes.reduce((t, s) => t + (alloc[dest]?.[s] || 0), 0)} units`}>
            {sizes.map((s) => {
              const q = alloc[dest]?.[s] || 0, max = q + Math.max(0, remaining[s]);
              return <Row key={s} data-line={`${dest}:${s}`} title={`Size ${s}`} right={<><span className="nx-num nx-t-h" style={{ minWidth: 28, textAlign: "center" }}>{q}</span><Stepper label={`${destLabel(dest, network)} size ${s}`} minusOff={busy || q <= 0} plusOff={busy || q >= max} onMinus={() => V.setQty(dest, s, Math.max(0, q - 1))} onPlus={() => V.setQty(dest, s, Math.min(max, q + 1))} /></>} />;
            })}
          </Group>
        ))}
        <Group header="Remaining at Central" footer={overAllocated.length > 0 ? <Warn text={`More allocated than Central holds for ${plural(overAllocated.length, "size")} ${overAllocated.join(", ")}. Reduce before confirming.`} /> : undefined}>
          {sizes.map((s) => <Row key={s} data-remaining={s} title={`Size ${s}`} value={<span className={remaining[s] < 0 ? "nx-red nx-num" : remaining[s] === 0 ? "nx-l3 nx-num" : "nx-green nx-num"}>{remaining[s]}</span>} />)}
        </Group>
        <div className="nx-t-fn nx-l2" data-testid="summary" style={{ padding: "0 var(--m-side) 24px" }}>
          {destTotals.length
            ? `Sending ${totalUnits} units: ${destTotals.map((d) => `${destLabel(d.dest, network)} ${d.units}`).join(" · ")}. ${centralLeft} stay at Central.`
            : "Nothing allocated yet. Everything stays at Central."}
        </div>
      </Page>
    );
  }

  if (step === "done" && V.result) {
    const { result, draftWarn, retryLines } = V;
    const failed = result.failed;
    if (!failed.length) {
      return (
        <Page title={title} large={false} footer={foot(<Button key="d" data-act="done" onClick={leave}>Done</Button>)}>
          <Head product={product} />
          <State icon="check" title={`${result.moved} Units Distributed`} text="Done." />
        </Page>
      );
    }
    return (
      <Page title={title} large={false} footer={foot(
        <Button key="r" data-act="retry" busy={busy} disabled={busy || retryLines.length === 0 || !mayWrite("distribute.retry")} onClick={guarded("distribute.retry", () => V.runTransfers(retryLines, result.moved))}>{busy ? "Retrying…" : "Retry Failed Lines"}</Button>,
        <React.Fragment key="n">{untested("distribute.retry")}</React.Fragment>,
        <Button key="k" kind="grey" data-act="keep" disabled={busy} onClick={() => !busy && leave()}>Close (Keep for Later)</Button>,
      )}>
        <Head product={product} />
        <Group header={`${result.moved} units distributed · ${failed.length} ${plural(failed.length, "line")} failed`}
          footer={<>{draftWarn && <Warn text="Storage is blocked on this device. The recovery draft could NOT be saved: note these failed lines before closing." />}
            Failed lines are kept safe. Closing now saves them, and this product offers Resume next time. Lower a quantity (or set it to 0 to drop the line) and retry.</>}>
          {failed.map((f, i) => (
            <Row key={i} data-failed={i} title={`${destLabel(f.dest, network)} · Size ${f.size}`} sub={<span className="nx-red">{f.reason}</span>}
              right={<><span className={f.qty > 0 ? "nx-num nx-t-h" : "nx-num nx-t-h nx-l3"} style={{ minWidth: 28, textAlign: "center" }}>{f.qty}</span><Stepper label={`${destLabel(f.dest, network)} size ${f.size}`} minusOff={busy} plusOff={busy} onMinus={() => V.setFailedQty(i, f.qty - 1)} onPlus={() => V.setFailedQty(i, f.qty + 1)} /></>} />
          ))}
        </Group>
      </Page>
    );
  }

  return <Page title={title} large={false}><SkeletonRows n={4} photo={56} /></Page>;
}
