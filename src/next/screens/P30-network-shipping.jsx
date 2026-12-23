// ─── SHIPPING (P30-network: you.shipping) ────────────────────────────────────
// Today's screen: src/components/admin/ShippingCard.jsx, #admin/shipping (lines A150, C208, C209).
// Owner only: the card's own check is in its hook (the host).
//
// The read of /config/shipping, Save (update() of the editable keys only, never `live`), the order
// test (one exact-path get), the quote request and its one answer node are the card's hook, lifted
// word for word (useShippingEngine). Each field changes the card's numbers through the card's own
// `patch`, with the very change today's field makes: those one-line changes sit in today's drawing,
// so they are written out here letter for letter, and P30-network-shipping.test.jsx finds each of
// them unchanged in ShippingCard.jsx.
import React from "react";
import { ITEM_KINDS } from "../../shipping/shippingConfig.js";
import { orderRef } from "../../shipping/orderShipment.js";
import { RULE_TEXT, summariseContents } from "../../components/admin/ShippingCard.jsx";
import { useShipping } from "../hosts/P30-network.jsx";
import { Button, Group, Page, Row, Switch, SwitchRow, Warn } from "../kit";
import { CurrentAppRow } from "../parts";
import { Lines, mayWrite, NumRow, only, Stopped, TextRow, writeGate } from "./P30-network-bits.jsx";

const TITLE = "Shipping";
const Pre = ({ children }) => <pre className="nx-t-c1 nx-l2" style={{ margin: 0, padding: "10px 16px", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children}</pre>;

/** Length, width, height in cm: the old Dims, as three rows. */
function Dims({ obj, onChange, prefix }) {
  return (
    <>
      <NumRow label="Length" act={`${prefix} length cm`} value={obj.lengthCm} step={0.5} suffix="cm" onChange={(v) => onChange({ ...obj, lengthCm: v })} />
      <NumRow label="Width" act={`${prefix} width cm`} value={obj.widthCm} step={0.5} suffix="cm" onChange={(v) => onChange({ ...obj, widthCm: v })} />
      <NumRow label="Height" act={`${prefix} height cm`} value={obj.heightCm} step={0.5} suffix="cm" onChange={(v) => onChange({ ...obj, heightCm: v })} />
    </>
  );
}

/** One block of courier rates in the answer: the old RatesList. */
function Rates({ title, block }) {
  if (!block) return null;
  return (
    <Group header={title} footer={block.error ? <Warn text={block.error} /> : null}>
      {!block.error && !(block.rates?.length) && <Row title="No rates for this parcel." />}
      {(block.rates ?? []).map((r) => <Row key={r.code} title={`${r.code} · ${r.name}`} value={`R ${Number(r.rate).toFixed(2)} · ${r.chargedKg} kg`} />)}
    </Group>
  );
}

export function ShippingSettings() {
  const E = useShipping();
  if (E?.engineReady !== true) return <Stopped title={TITLE} v={E} rows={10} />;
  const { cfg, live, loadError, saveState, patch, save, refInput, setRefInput, order, orderState, quote, loadOrder, test, requestQuotes, unmeasuredCount } = E;
  // One switch per write (P30-network-bits.jsx): Save and Get Live Quotes each stay off, with "Not tested yet", until tested.
  const G = { save: writeGate("shipping.save"), quotes: writeGate("shipping.quotes") };

  return (
    // The Save bar is kept slim (4 px above and below the button, not 10): at 70 px it, with the tab bar, covered the
    // lowest 5 to 10 px of the field rows just above it, so those answered a tap over less than 44 px.
    <Page title={TITLE} footer={<div className="nx-foot" style={{ paddingBlock: 4 }}><Button busy={saveState === "saving"} disabled={G.save.off} onClick={only("shipping.save", save)} data-act="save-shipping">{G.save.off ? `Save · ${G.save.note}` : "Save"}</Button></div>}>
      <CurrentAppRow screen="you.shipping" may={[mayWrite("shipping.save"), mayWrite("shipping.quotes")]} />
      <Group footer={<>Courier Guy parcels are worked out from these numbers: nobody types a size or a weight.{unmeasuredCount > 0 && <span className="nx-amber"> {unmeasuredCount} still unmeasured.</span>}</>}>
        <Row title="Book Real Shipments" sub="Enable after measurement" value={live ? "On" : "Off, dry run"} right={<Switch on={live} label="Book real shipments" disabled onChange={() => {}} />} />
      </Group>
      {saveState === "saved" && <Group><Row icon="check" title="Saved." /></Group>}
      {saveState === "denied" && <Group footer={<Warn text="The database rule for /config/shipping has not been added yet." />}><Pre>{RULE_TEXT}</Pre></Group>}
      {saveState?.startsWith?.("error") && <Group footer={<Warn text={saveState} />}><Row title="Not Saved" /></Group>}
      {loadError && <Group footer={<Warn text={`Showing defaults. Could not read /config/shipping: ${loadError}`} />}><Row title="Defaults Shown" /></Group>}

      {ITEM_KINDS.map((k) => {
        const it = cfg.items[k];
        if (!it) return null;
        const setIt = (next) => patch((c) => { c.items[k] = next; return c; });
        return (
          <Group key={k} header={it.label}>
            <Dims obj={it} prefix={it.label} onChange={setIt} />
            {Array.isArray(it.bands) ? it.bands.map((b, i) => (
              <React.Fragment key={i}>
                <NumRow label={`Band ${i + 1}: up to ${it.sizeScale === "euKids" ? "EU" : "UK"} size`} act={`${it.label} band ${i + 1} size`} value={b.upToSize} step={0.5}
                  onChange={(v) => patch((c) => { c.items[k].bands[i].upToSize = v; return c; })} />
                <NumRow label={`Band ${i + 1}: weight`} act={`${it.label} band ${i + 1} kg`} value={b.kg} step={0.05} suffix="kg"
                  onChange={(v) => patch((c) => { c.items[k].bands[i].kg = v; return c; })} />
              </React.Fragment>
            )) : (
              <NumRow label="Weight" act={`${it.label} kg`} value={it.kg} step={0.05} suffix="kg" onChange={(v) => setIt({ ...it, kg: v })} />
            )}
            {it.flatCm !== undefined && <NumRow label="Lying flat" act={`${it.label} flat cm`} value={it.flatCm} step={0.1} suffix="cm" onChange={(v) => setIt({ ...it, flatCm: v })} />}
            <SwitchRow title="Measured" on={it.measured === true} onChange={(v) => setIt({ ...it, measured: v })} />
          </Group>
        );
      })}

      <Group header="The Sneaker Box (the Order Ships as One Parcel)" footer="Soft goods past the fill budget lie flat on top, each at its own flat thickness (above). No padding.">
        <Dims obj={cfg.shoebox} prefix="shoebox" onChange={(next) => patch((c) => { c.shoebox = next; return c; })} />
        <SwitchRow title="Measured" on={cfg.shoebox?.measured === true} onChange={(v) => patch((c) => { c.shoebox.measured = v; return c; })} />
        <NumRow label="Soft goods stuffed into each box, up to" act="shoebox fill budget kg" value={cfg.shoebox?.fillBudgetKg} step={0.1} suffix="kg"
          onChange={(v) => patch((c) => { c.shoebox.fillBudgetKg = v; return c; })} />
      </Group>

      {cfg.flatBag && (
        <Group header="Flat Courier Bag (Clothing, No Footwear)" footer="Thicker than the most: a box below.">
          <NumRow label="Length" act="flat bag length cm" value={cfg.flatBag.lengthCm} step={0.5} suffix="cm" onChange={(v) => patch((c) => { c.flatBag.lengthCm = v; return c; })} />
          <NumRow label="Width" act="flat bag width cm" value={cfg.flatBag.widthCm} step={0.5} suffix="cm" onChange={(v) => patch((c) => { c.flatBag.widthCm = v; return c; })} />
          <SwitchRow title="Measured" on={cfg.flatBag.measured === true} onChange={(v) => patch((c) => { c.flatBag.measured = v; return c; })} />
          <NumRow label="Goods' thickness, from" act="flat bag min height cm" value={cfg.flatBag.minHeightCm} step={0.5} suffix="cm" onChange={(v) => patch((c) => { c.flatBag.minHeightCm = v; return c; })} />
          <NumRow label="To" act="flat bag max height cm" value={cfg.flatBag.maxHeightCm} step={0.5} suffix="cm" onChange={(v) => patch((c) => { c.flatBag.maxHeightCm = v; return c; })} />
        </Group>
      )}

      {(cfg.boxes ?? []).map((b, i) => {
        const setB = (next) => patch((c) => { c.boxes[i] = next; return c; });
        return (
          <Group key={b.id ?? `seed-${i}`} header={`Box in Stock: ${b.code}`}>
            <TextRow label="Code" act={`box ${i + 1} code`} value={b.code} onChange={(e) => setB({ ...b, code: e.target.value })} />
            <TextRow label="Name" act={`box ${i + 1} label`} value={b.label ?? ""} onChange={(e) => setB({ ...b, label: e.target.value })} />
            <Dims obj={b} prefix={`box ${b.code}`} onChange={setB} />
            <NumRow label="Empty weight" act={`box ${b.code} empty kg`} value={b.tareKg} step={0.05} suffix="kg" onChange={(v) => setB({ ...b, tareKg: v })} />
            <SwitchRow title="Measured" on={b.measured === true} onChange={(v) => setB({ ...b, measured: v })} />
            <Row red title="Remove" data-act="remove-box" onClick={() => patch((c) => { c.boxes.splice(i, 1); return c; })} />
          </Group>
        );
      })}
      <Group>
        <Row button title="Add a Box" data-act="add-box" onClick={() => patch((c) => {
          c.boxes.push({ id: `box-${Date.now().toString(36)}`, code: `BOX${c.boxes.length + 1}`, label: "New box", lengthCm: 30, widthCm: 20, heightCm: 10, tareKg: 0.2, measured: false });
          return c;
        })} />
      </Group>

      <Group header="Volumetric Weight" footer="Chargeable weight = the larger of actual and L×W×H ÷ divisor. Courier Guy's own quote is always the price.">
        <NumRow label="Divisor the estimate uses (cm³ per kg), measured from TCG rates" act="volumetric divisor" value={cfg.volumetricDivisor} step={500}
          onChange={(v) => patch((c) => { c.volumetricDivisor = v; return c; })} />
        {Object.entries(cfg.divisorByServiceGroup ?? {}).map(([g, d]) => (
          <NumRow key={g} label={g} act={`divisor ${g}`} value={d} step={500} onChange={(v) => patch((c) => { c.divisorByServiceGroup[g] = v; return c; })} />
        ))}
      </Group>

      <Group header="Drop Box (TCG Locker)" footer={`Drop-off point ${cfg.dropBox.pickupPointId} (${cfg.dropBox.pickupPointProvider}), "Any locker".`}>
        <SwitchRow title="Use a locker when the parcel fits one" on={cfg.dropBox.enabled === true} onChange={(v) => patch((c) => { c.dropBox.enabled = v; return c; })} />
      </Group>
      {(cfg.dropBox.lockers ?? []).map((lk, i) => {
        const setL = (next) => patch((c) => { c.dropBox.lockers[i] = next; return c; });
        return (
          <Group key={lk.size} header={`Locker ${lk.size}`}>
            <Dims obj={lk} prefix={`locker ${lk.size}`} onChange={setL} />
            <NumRow label="At most" act={`locker ${lk.size} max kg`} value={lk.maxKg} step={0.5} suffix="kg" onChange={(v) => setL({ ...lk, maxKg: v })} />
            <TextRow label="Service" act={`locker ${lk.size} service`} value={lk.serviceCode} onChange={(e) => setL({ ...lk, serviceCode: e.target.value })} />
            <SwitchRow title="Measured" on={lk.measured === true} onChange={(v) => setL({ ...lk, measured: v })} />
          </Group>
        );
      })}
      <Group header="Above Every Locker: Door Collection" footer="Booking takes the cheapest door quote, never the services listed as excluded.">
        <TextRow label="Service" act="door service" value={cfg.doorServiceCode} onChange={(e) => patch((c) => { c.doorServiceCode = e.target.value; return c; })} />
        <TextRow label="Never" act="excluded services" value={(cfg.excludeServiceCodes ?? []).join(", ")}
          onChange={(e) => patch((c) => { c.excludeServiceCodes = e.target.value.split(",").map((s) => s.trim()).filter(Boolean); return c; })} />
      </Group>

      <Group header="Spend Ceiling">
        <NumRow label="Never book a parcel quoted above (incl. VAT)" act="max charge rand" value={cfg.maxChargeRand} step={10} suffix="R"
          onChange={(v) => patch((c) => { c.maxChargeRand = v; return c; })} />
      </Group>

      <Group header="Collected From">
        {["company", "street_address", "local_area", "city", "zone", "code"].map((f) => (
          <TextRow key={f} label={f.replace("_", " ")} act={`collection ${f}`} value={cfg.collectionAddress?.[f] ?? ""}
            onChange={(e) => patch((c) => { c.collectionAddress[f] = e.target.value; return c; })} />
        ))}
      </Group>
      <Group header="Collection Contact (Courier Guy Calls or Emails Them)"
        footer={!cfg.collectionContact?.mobile_number && !cfg.collectionContact?.email ? <Warn text="A mobile or email is needed before anything can be booked." /> : null}>
        {[["name", "name"], ["mobile_number", "mobile"], ["email", "email"]].map(([f, label]) => (
          <TextRow key={f} label={label} act={`collection contact ${label}`} value={cfg.collectionContact?.[f] ?? ""}
            onChange={(e) => patch((c) => { c.collectionContact = { ...(c.collectionContact ?? {}), [f]: e.target.value }; return c; })} />
        ))}
      </Group>

      <Group header="Test an Order" footer={orderState}>
        <TextRow label="Order" act="order ref" placeholder="Code (KQZ) or Shopify id" value={refInput} onChange={(e) => setRefInput(e.target.value)} onEnter={loadOrder} />
        <Row button title="Read Order" data-act="read-order" onClick={loadOrder} />
      </Group>
      {test && (
        <>
          <Group header={`${orderRef(order) || order.key} · /online_orders/${order.key}`}
            footer={[...test.addr.missing, ...test.contact.missing].length > 0 ? <Warn text={`Missing: ${[...test.addr.missing, ...test.contact.missing].join(", ")}`} /> : null}>
            {test.lines.map((l, i) => <Row key={i} title={`${l.qty} × ${l.name || l.productId}`} value={l.size ? `(${l.size})` : null} />)}
            <Lines>{[test.addr.address.street_address, test.addr.address.local_area, test.addr.address.city, test.addr.address.code].filter(Boolean).join(", ")}</Lines>
          </Group>
          {test.parcelError && <Group footer={<Warn text={test.parcelError} />}><Row title="No Parcel" /></Group>}
          {test.parcel && (
            <Group header={`${test.parcel.parcelCount} ${test.parcel.parcelCount === 1 ? "parcel" : "parcels"} · ${test.parcel.chargeableKg} kg chargeable in all`}
              footer={<>{test.parcel.guessed.length > 0 && <Warn text={`Guessed as a folded top: ${test.parcel.guessed.join(", ")}`} />}{test.parcel.unmeasured.length > 0 && <Warn text={`Built from unmeasured: ${test.parcel.unmeasured.join(", ")}`} />}</>}>
              <div data-testid="ship-parcels">
                {test.parcel.parcels.map((p, i) => (
                  <Lines key={i} tone=" ">{i + 1}. <b>{p.kind === "shoebox" ? "Shoebox" : p.kind === "flatBag" ? "Flat bag" : p.boxCode ?? "No standard box fits"}</b> · {p.lengthCm}×{p.widthCm}×{p.heightCm} cm · {p.actualKg} kg actual · {p.volumetricKg} kg vol · <b>{p.chargeableKg} kg</b><span className="nx-l2"> · {summariseContents(p.contents)}</span></Lines>
                ))}
              </div>
              <Row title={test.parcel.dropBoxEligible ? `Drop box: locker ${test.parcel.lockerSize}` : "Door-to-door"} value={test.parcel.service} />
              <Row button title="Get Live Quotes" value={G.quotes.note} data-act="get-quotes" disabled={G.quotes.off || quote?.state === "waiting"} onClick={only("shipping.quotes", requestQuotes)} />
            </Group>
          )}
          {quote?.state === "waiting" && <Group><Row title="Asking Courier Guy (via the Mac mini)…" right={<span className="nx-spin" aria-hidden="true" />} /></Group>}
          {quote?.state === "timeout" && <Group footer={<Warn text="The Mac mini did not answer within a minute. Is com.marathon.shippingquotes running?" />}><Row title="No Answer" /></Group>}
          {quote?.state === "denied" && <Group><Pre>{RULE_TEXT}</Pre></Group>}
          {quote?.state === "error" && <Group footer={<Warn text={quote.error} />}><Row title="No Quotes" /></Group>}
          {quote?.state === "answered" && (
            <>
              {quote.answer.error && <Group footer={<Warn text={quote.answer.error} />}><Row title="Courier Guy Said No" /></Group>}
              <Rates title="Drop Box (Locker)" block={quote.answer.locker} />
              <Rates title="Door Collection" block={quote.answer.door} />
              {quote.answer.chosen && <Group><Row title={`Booking would choose ${quote.answer.chosen.code}`} value={`R ${Number(quote.answer.chosen.rate).toFixed(2)}`} /></Group>}
            </>
          )}
        </>
      )}
    </Page>
  );
}
