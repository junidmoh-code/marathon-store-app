// ─── SHARE OUT (S145-REDESIGN, P20-add) ───────────────────────────────────────
// Today's Initial Distribution (components/stock/InitialDistributionWizard.jsx):
// after new stock lands at Central, send the first units to the shops and hubs.
// Every rule and write is the lifted useInitialDistributionEngine; the steps,
// words and buttons are the old card's. Opened by the add flow when the engine
// asks for it (distribProduct), exactly when the old screen opened the card.
import React, { useEffect, useRef } from "react";
import { destLabel } from "../../components/stock/distributionSuggest";
import { useInitialDistributionEngine, clearDistDraft } from "../../components/stock/InitialDistributionWizard.engine.jsx";
import { useAdmin as useAddEngine } from "../hosts/P19-catalogue.jsx";   // the one AdminView engine, P19's host
import { Button, Group, Page, Row, State, Stepper, cx } from "../kit";
import { CheckRow } from "../parts";
import { useNav } from "../nav";
import { ProductPic } from "./shared";
import { Lead, Note, NotTested, WRITES_TESTED } from "./P20-add-parts.jsx";

const Foot = ({ children }) => <div className="nx-foot">{children}</div>;

export function DistributeScreen() {
  const H = useAddEngine(), nav = useNav();
  const product = H?.distribProduct || null;
  const left = useRef(false), hRef = useRef(H); hRef.current = H;
  // as AdminView: closing the wizard clears it and, unless the box's own barcode is used, opens Print Labels.
  const close = () => {
    const h = hRef.current; if (left.current || !h || !h.distribProduct) return; left.current = true;
    h.setDistribProduct(null); if (!h.distribUsesPrintedBarcode) h.setPrintOpen(true);
  };
  const onClose = () => { close(); nav.pop(); };
  // Back is the old card's ✕: the same close.
  useEffect(() => close, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!H) return <Page title="Share Out" />;
  if (!product) return <Page title="Share Out"><State icon="send" title="Nothing to share out" text="When new stock is received at Central, its first share-out to the shops and hubs opens here." /></Page>;
  return <Wizard key={product.id} product={product} onClose={onClose} />;
}

function Wizard({ product, onClose }) {
  const W = useInitialDistributionEngine({ product, onClose });
  const { network, draft, step, central, dests, alloc, locsOn, setLocsOn, busy, draftWarn, result, sizes, start, remaining, overAllocated, enabledLines,
    setQty, runTransfers, setFailedQty, destTotals, totalUnits, centralLeft, retryLines } = W;
  const head = (
    <Group><Row title={<span className="nx-clip2">{product.name}</span>} sub="Initial distribution" right={<ProductPic product={product} size={44} />} /></Group>
  );
  const page = (footer, body) => <Page title="Share Out" footer={footer ? <Foot>{footer}</Foot> : null}>{head}{body}</Page>;

  if (step === "resume") return page(<>
    <Button data-act="resume" busy={busy} disabled={!WRITES_TESTED} onClick={() => runTransfers(draft.pending, draft.moved || 0)}>Resume Distribution</Button><NotTested />
    <Button kind="plain" data-act="discard" disabled={busy} onClick={() => { clearDistDraft(product.id); onClose(); }}>Discard Distribution</Button>
  </>, <>
    <Note tone="warn">{`Unfinished distribution found. ${draft.pending.length} line${draft.pending.length === 1 ? "" : "s"} · ${draft.pending.reduce((n, l) => n + l.qty, 0)} units were not confirmed sent${draft.moved > 0 ? ` (${draft.moved} units already landed and will never be re-sent)` : ""}.`}</Note>
    <Group>{draft.pending.map((l, i) => <Row key={i} title={destLabel(l.dest, network)} value={<span className="nx-num">{`size ${l.size} × ${l.qty}`}</span>} />)}</Group>
    <Lead>Resume finishes exactly this batch — lines that already landed are recognised and never sent twice. Discard abandons the pending lines and closes; anything already sent stays in Movement History.</Lead>
  </>);

  if (step === "ask") return page(<>
    <Button data-act="start" disabled={central == null} onClick={start}>Start Distribution</Button>
    <Button kind="plain" data-act="skip" onClick={onClose}>Skip for Now</Button>
  </>, <>
    <Lead>This product has been received successfully.</Lead>
    <Lead>Would you like to distribute it now? Skip keeps everything at Central — nothing is created.</Lead>
  </>);

  if (step === "edit") { const off = busy || overAllocated.length > 0 || enabledLines.length === 0; return page(<>
    <Button kind="fill" data-act="create" busy={busy} disabled={off || !WRITES_TESTED} onClick={() => runTransfers(enabledLines)}>{`Create ${enabledLines.length} transfer line${enabledLines.length === 1 ? "" : "s"}`}</Button><NotTested />
    <Button kind="plain" data-act="cancel" disabled={busy} onClick={() => !busy && onClose()}>Cancel</Button>
  </>, <>
    <Group header="Send To">{dests.map((dest) => <CheckRow key={dest} title={destLabel(dest, network)} on={!!locsOn[dest]} disabled={busy} data-dest={dest} onChange={() => !busy && setLocsOn((l) => ({ ...l, [dest]: !l[dest] }))} />)}</Group>
    {dests.filter((d) => locsOn[d]).map((dest) => (
      <Group key={dest} header={`${destLabel(dest, network)} · ${sizes.reduce((n, s) => n + (alloc[dest]?.[s] || 0), 0)} units`}>
        {sizes.map((s) => { const q = alloc[dest]?.[s] || 0, max = q + Math.max(0, remaining[s]); return (
          <Row key={s} title={`Size ${s}`} right={<><span className="nx-num" style={{ minWidth: 24, textAlign: "center", fontWeight: 600 }}>{q}</span>
            <Stepper label={`size ${s} to ${destLabel(dest, network)}`} minusOff={busy || q <= 0} plusOff={busy || q >= max} onMinus={() => setQty(dest, s, q - 1)} onPlus={() => setQty(dest, s, q + 1)} /></>} />
        ); })}
      </Group>
    ))}
    <Group header="Remaining at Central" footer={overAllocated.length > 0 ? <span className="nx-red">{`More allocated than Central holds for size${overAllocated.length > 1 ? "s" : ""} ${overAllocated.join(", ")} — reduce before confirming.`}</span> : null}>
      <div className="nx-sizes" style={{ padding: 12 }}>{sizes.map((s) => (
        <span key={s} className="nx-sz" data-out={remaining[s] === 0 ? "" : undefined}><b className={cx("nx-num", remaining[s] < 0 ? "nx-red" : remaining[s] > 0 && "nx-green")}>{remaining[s]}</b><small>{s}</small></span>
      ))}</div>
    </Group>
    <Lead>{destTotals.length ? `Sending ${totalUnits} units — ${destTotals.map((d) => `${destLabel(d.dest, network)} ${d.units}`).join(" · ")}. ${centralLeft} stay at Central.` : "Nothing allocated yet — everything stays at Central."}</Lead>
  </>); }

  if (step === "done" && result) {
    const failed = result.failed.length > 0;
    return page(failed ? <>
      <Button data-act="retry" busy={busy} disabled={busy || retryLines.length === 0 || !WRITES_TESTED} onClick={() => runTransfers(retryLines, result.moved)}>Retry Failed Lines</Button><NotTested />
      <Button kind="plain" data-act="close" disabled={busy} onClick={() => !busy && onClose()}>Close (Keep for Later)</Button>
    </> : <Button data-act="done" onClick={onClose}>Done</Button>, <>
      <Note tone={failed ? "warn" : "good"}>{`${result.moved} units distributed${failed ? ` — ${result.failed.length} line(s) failed` : " — done"}`}</Note>
      {failed && <>
        {draftWarn && <Note tone="warn">Storage is blocked on this device, so the recovery draft could NOT be saved — note these failed lines before closing.</Note>}
        <Lead>Failed lines are kept safe — closing now saves them, and this product offers Resume next time. Lower a quantity (or set it to 0 to drop the line) and retry:</Lead>
        <Group>{result.failed.map((f, i) => (
          <Row key={i} title={`${destLabel(f.dest, network)} · size ${f.size}`} sub={<span className="nx-red">{f.reason}</span>}
            right={<><span className={cx("nx-num", f.qty > 0 ? undefined : "nx-l2")} style={{ minWidth: 24, textAlign: "center", fontWeight: 600 }}>{f.qty}</span>
              <Stepper label={`size ${f.size}`} minusOff={busy} plusOff={busy} onMinus={() => setFailedQty(i, f.qty - 1)} onPlus={() => setFailedQty(i, f.qty + 1)} /></>} />
        ))}</Group>
      </>}
    </>);
  }
  return page(null, <Lead>{"\u00a0"}</Lead>);
}
