// ─── stock.displays.records: Display Records (P14-displays, S145-REDESIGN) ───
// Today: the "Display Records" tab of the Stock console, src/components/stock/DisplayRecordsTab.jsx, mode "records",
// drawn only for actorRole "admin" (StockView.jsx line 128). Its reads and its one writer (removeDisplayFact) are that
// file's own code, lifted word for word into DisplayRecordsTab.engine.jsx and run by RecordsHost, which mounts only for
// an admin. This file only draws. Retiring asks first, as today, and moves no stock.
// The "unregistered" mode of the same file (map line C026) is not reachable today: nothing passes mode="unregistered"
// (StockView.jsx line 128 is the only caller). It is left out, not brought back.
import React, { useState } from "react";
import { ACTIONABLE_CLASSES, CLEANUP_CLASSES, retireEffectLine, retireKey } from "../../components/stock/displayRecordCleanup";
import { rowSizeText } from "../../components/stock/displayRowCore";
import { labelFor } from "../../components/stock/locations";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { useRecords } from "../hosts/P14-displays.jsx";
import { NOT_TESTED, mayWrite } from "../packages/P14-displays.js";
import { ActionSheet, Alert, Button, DayHeader, Icon, IconButton, Page, Segmented, SkeletonRows, State } from "../kit";
import { CurrentAppRow } from "../parts";

// The words of today's tab for each kind of record (DisplayRecordsTab.jsx, CLASS_META).
const META = {
  replaced: { title: "Replaced", tone: "nx-yellow", blurb: "A shop floor shows this product on display at a DIFFERENT size. This row is the pair that was replaced." },
  sold: { title: "Sold", tone: "nx-yellow", blurb: "The display left the floor and nothing replaced it." },
  over: { title: "Over-registered", tone: "nx-l2", blurb: "More units are claimed on display than there are shop floors showing that size. Nothing here says where the extras went, so they are reported and not offered — a floor showing the size explains a unit, it does not contradict one." },
  gone: { title: "Product gone", tone: "nx-red", blurb: "The product record was deleted or merged away — nothing can sell it, so nobody is looking after this display." },
  unverified: { title: "No shop on record", tone: "nx-l2", blurb: "Registered before shops were recorded, or with no shop picked. There is no evidence either way, so nothing here can be retired — use Display Registration to attach a shop." },
  matched: { title: "Confirmed", tone: "nx-green", blurb: "A shop floor shows this product at this size. These records are right and are left alone." },
};
const TITLE = "Display Records";

function Evidence({ row }) {
  if (!row.evidence?.length) return null;
  return row.evidence.map((e, i) => (
    <span key={i} className={`nx-t-fn ${e.kind === "live" ? "nx-amber" : "nx-l2"}`}>
      {e.kind === "live" ? `On display at ${labelFor(e.store)} — size ${formatSize(e.size ?? e.sizeKey)}`
        : e.kind === "unattributed" ? `Left ${labelFor(e.store)}${e.size ? ` — was size ${formatSize(e.size)}` : ""} · no hub on the record, so it counts for neither`
        : `Left ${labelFor(e.store)}${e.size ? ` — was size ${formatSize(e.size)}` : ""}`}
      {e.at ? <span className="nx-l3">{`  ·  ${String(e.at).slice(0, 10)}`}</span> : null}
    </span>
  ));
}

export function DisplayRecords() {
  const app = useRoot(), E = useRecords();
  const [hubs, setHubs] = useState(false);
  if (app && app.stockRole !== "admin") return <Page title={TITLE}><State icon="warning" title="Admins Only" text="Display records are admin-only." /></Page>;
  if (!E) return <Page title={TITLE}><SkeletonRows n={6} photo={0} /></Page>;

  const loaded = E.registerLoaded && E.slotsLoaded;
  const total = Object.values(E.counts).reduce((a, b) => a + b, 0);
  const pickHub = (h) => { E.setHub(h); E.setConfirm(null); E.setBulk(false); E.setNote(null); };
  const all = E.allActionable.length, s = all === 1 ? "" : "s";
  // The row whose Retire was tapped, for the question (today an inline Confirm / Cancel under the row).
  const asking = E.confirm ? CLEANUP_CLASSES.flatMap((c) => E.pending(c)).find((r) => retireKey(E.hub, r) === E.confirm) : null;
  // Today: one button per hub. Two to four as segments; more than four from a list.
  const segs = E.HUBS.length > 1 && E.HUBS.length <= 4;
  const under = segs ? <Segmented label="Hub" options={E.HUBS.map((h) => [h, labelFor(h)])} value={E.hub} onChange={pickHub} /> : null;
  const context = E.HUBS.length > 4 ? <button type="button" className="nx-context" data-act="hub" onClick={() => setHubs(true)} aria-label={`${labelFor(E.hub)}. Change hub`}>{labelFor(E.hub)}<Icon name="down" size={15} /></button> : null;

  return (
    <>
      <Page title={TITLE} context={context} under={under} stick={under ? 44 : 0}>
        <CurrentAppRow screen="stock.displays.records" may={[mayWrite("retire")]} />
        <p className="nx-t-fn nx-l2" data-testid="records-count" style={{ padding: "0 var(--m-side)", margin: "4px 0 8px" }}>
          {loaded ? `${labelFor(E.hub)}: ${total} live records` : "Loading…"}
        </p>
        <p className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side)", margin: "0 0 12px" }}>
          A display record tells the count that a booked pair is standing on a shop floor, so the shelf should be one short. When the record is wrong the counter is handed a difference that is not real. Retiring one moves no stock — it only stops the hub expecting that pair to be out at a shop.
        </p>
        {E.note && <div className="nx-note" role="status" data-testid="records-note">
          <Icon name={E.note.tone === "err" ? "warning" : "check"} size={20} className={E.note.tone === "err" ? "nx-red" : "nx-green"} />
          <div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>{E.note.text}</div>
          <IconButton icon="close" size={16} label="Dismiss" onClick={() => E.setNote(null)} style={{ margin: "-12px -12px -12px 0", color: "var(--m-l2)" }} />
        </div>}
        {!loaded ? <SkeletonRows n={5} photo={0} /> : <>
          {E.actionableCount > 0 && <div style={{ padding: "0 var(--m-side) 12px" }}>
            {!mayWrite("retire") && <p className="nx-t-fn nx-l3" data-testid="not-tested" style={{ margin: "0 0 6px" }}>{NOT_TESTED}</p>}
            <Button kind="red" busy={E.busy === "bulk"} disabled={!!E.busy || !mayWrite("retire")} data-act="retire-all" onClick={() => E.setBulk(true)}>{`Retire All ${all} Contradicted Record${s} at ${labelFor(E.hub)}`}</Button>
          </div>}
          {!total && <State icon="check" title="No Records" text={`${labelFor(E.hub)} has no live display records.`} />}
          {CLEANUP_CLASSES.map((cls) => {
            const rows = E.pending(cls), meta = META[cls] || { title: cls, tone: "nx-l2", blurb: "" }, isOpen = E.open.has(cls), actionable = ACTIONABLE_CLASSES.has(cls);
            if (!rows.length && !E.counts[cls]) return null;
            return (
              <section key={cls} data-records-class={cls}>
                <DayHeader label={meta.title} count={rows.length} open={isOpen} onToggle={() => E.toggle(cls)} />
                <p className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side)", margin: "0 0 6px" }}>{meta.blurb}</p>
                {isOpen && rows.map((row) => {
                  const k = retireKey(E.hub, row);
                  return (
                    <div key={k} className="nx-item nx-order" data-record={k} style={{ "--nx-ph": "0px" }}>
                      <span className="nx-order__t">
                        <span className="nx-t-sub" style={{ fontWeight: 600 }}>{row.productName}{row.deactivated && <span className="nx-tag" style={{ marginLeft: 8 }}>finished line</span>}</span>
                        <span className="nx-t-fn nx-l2">Registered size {formatSize(rowSizeText(row))}{row.qty > 1 ? ` · ${row.qty} units` : ""}{row.at ? ` · ${String(row.at).slice(0, 10)}` : ""}</span>
                        <span className={`nx-t-fn ${meta.tone}`}>{row.why}</span>
                        <Evidence row={row} />
                        {actionable && <span className="nx-order__f nx-live" style={{ justifyContent: "flex-end" }}>
                          {!mayWrite("retire") && <span className="nx-t-fn nx-l3" data-testid="not-tested">{NOT_TESTED}</span>}
                          <button type="button" className="nx-cap nx-cap--grey" data-act="retire" disabled={!!E.busy || !mayWrite("retire")} aria-busy={E.busy === k || undefined} onClick={() => { E.setConfirm(k); E.setNote(null); }}>Retire</button>
                        </span>}
                      </span>
                    </div>
                  );
                })}
              </section>
            );
          })}
        </>}
      </Page>
      <ActionSheet open={hubs} onClose={() => setHubs(false)} title="Which hub?" items={E.HUBS.map((h) => ({ key: h, text: labelFor(h), check: h === E.hub, onClick: () => pickHub(h) }))} />
      <Alert open={!!asking} title={asking ? `Retire ${asking.productName}?` : ""} message={asking ? `${retireEffectLine(asking)}${E.note?.tone === "err" ? ` ${E.note.text}` : ""}` : ""}
        buttons={[{ text: "Cancel", disabled: !!E.busy, onClick: () => E.setConfirm(null) }, { text: E.busy && E.busy === E.confirm ? "Retiring…" : "Confirm", red: true, bold: true, disabled: !!E.busy, onClick: () => { if (!mayWrite("retire")) return; if (asking) E.retire(asking); } }]} />
      <Alert open={!!E.bulk} title={`Retire ${all} record${s}?`}
        message="Every one of these is contradicted by a live shop record. No stock moves. Each hub cell will expect one more pair on the shelf at the next count. Nothing with an unknown shop is included."
        buttons={[{ text: "Cancel", disabled: !!E.busy, onClick: () => E.setBulk(false) }, { text: "Yes, retire them", red: true, bold: true, disabled: !!E.busy, onClick: () => { if (!mayWrite("retire")) return; E.retireAll(); } }]} />
    </>
  );
}
