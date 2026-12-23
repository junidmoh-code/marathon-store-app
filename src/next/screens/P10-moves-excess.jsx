// ─── EXCESS STOCK (stock.excess: C129 Move Excess, C052/C053 Excess to Central) ──
// Move Excess: src/components/stock/MoveExcess.jsx, admin only (StockView mounts it for actorRole "admin").
// Every number, list, clamp and write is its engine's (MoveExcess.engine.jsx): the cards, the two destination
// views, the location filter, the search, the pick lists, transferTo() with its tap-time stock re-reads.
// Excess to Central (hub sneakers back to Central) is ExcessHubToCentral.jsx, a guarded file whose state,
// clamp and moves are copied word for word into hosts/P10-moves-excess-central.jsx: its own screen, stock.excess.central.
import React from "react";
import { useRoot } from "../engine";
import { accessFor } from "../access";
import { writeSwitch } from "../writes";
import { Group, Menu, NavRow, Page, Row, Search, Segmented, SkeletonRows, State, Warn } from "../kit";
import { CurrentAppRow } from "../parts";
import { NumberField } from "../parts/fields";
import { stockActorRole, useExcess } from "../hosts/P10-moves.jsx";
import { ProductPic, useGrow } from "./shared";

// The one write switch (src/next/writes.js): a key goes true here only with its passed same-writes job and review.
const PASSED = {
  "move-excess": true,   // P10-moves/excess: move a store's surplus to Central; P10-moves-s/excess: a shop's surplus to the hub that needs it — S145T LOOK, confirm on batch 4 version B; review PASS a05064390a48d5760
  "print-picklist": true,   // P10-moves-s/excess: print the pick list to Hub 2 (moves nothing) — S145T LOOK, confirm on batch 4 version B; review PASS a05064390a48d5760
};
const mayWrite = writeSwitch(PASSED);
const NotTested = ({ k }) => (mayWrite(k) ? null : <span className="nx-t-fn nx-l2" data-untested={k}>Not tested yet</span>);

/** One size's number, typed or stepped: the same bounds the old chips were given; the engine clamps again on read. */
function SizeLine({ E, c, s, which, busy }) {
  const hub = which === "hub";
  const qty = hub ? E.hubQtyOf(c, s) : E.centralQtyOf(c, s);
  const max = hub ? (s.toHub || 0) : (E.bufferHub(c.loc) ? s.excess : Math.max(s.have - s.target, 0));
  const set = (v) => E.setEdits((prev) => ({ ...prev, [`${c.key}|${s.size}|${which}`]: Math.max(0, Math.min(max, v)) }));
  return (
    <Row title={`Size ${s.size}`} sub={`Has ${s.have}, target ${s.target} · recommended ${hub ? s.toHub : (s.toCentral || 0)}`}
      right={<NumberField label={`Size ${s.size}`} value={qty} min={0} max={max} disabled={busy} onChange={(v) => set(Number(v) || 0)} />} />
  );
}

function Card({ E, c, header }) {
  const hubView = E.destView === "hub", dest = hubView ? E.hubDestOf(c.loc) : E.CENTRAL;
  const sizes = hubView ? c.sizes.filter((s) => (s.toHub || 0) > 0) : c.sizes;
  const total = c.sizes.reduce((t, s) => t + (hubView ? E.hubQtyOf(c, s) : E.centralQtyOf(c, s)), 0);
  const recommended = c.sizes.reduce((t, s) => t + ((hubView ? s.toHub : s.toCentral) || 0), 0);
  const busy = E.busy === c.key;
  // As MoveExcess.jsx draws it: the hub section only for a store that is not a buffer hub and has a hub
  // recommendation; the Central section always. The card itself shows either way.
  const section = !hubView || (!E.bufferHub(c.loc) && recommended > 0);
  return (
    <div data-card={c.key}>
      <Group header={header} footer={`Recommended ${recommended}: ${hubView ? "covers its refill need" : "the true surplus"}.`}>
        <div className="nx-row nx-row--2">
          <ProductPic product={E.byId.get(c.pid)} size={44} />
          <span className="nx-row__t"><span className="nx-clip2">{c.name}</span><span className="nx-t-fn nx-l2">{E.label(c.loc)} · {c.totalExcess} above target</span></span>
        </div>
        {section && sizes.map((s) => <SizeLine key={s.size} E={E} c={c} s={s} which={hubView ? "hub" : "central"} busy={busy} />)}
        {section && <Row button title={busy ? "Transferring…" : `Transfer ${total} to ${hubView ? E.label(dest) : "Central"}`} sub={<NotTested k="move-excess" />} disabled={busy || total === 0 || !mayWrite("move-excess")}
          onClick={() => { if (!mayWrite("move-excess")) return; E.transferTo(c, hubView ? "hub" : "central"); }} data-act="transfer" />}
      </Group>
    </div>
  );
}

export function ExcessScreen() {
  const app = useRoot(), E = useExcess();
  const admin = stockActorRole(app) === "admin";
  const shown = E?.shown || [];
  const [n, end] = useGrow(shown.length, `${E?.destView}|${E?.locFilter}|${E?.search}`, 20);
  if (!admin) return <Page title="Excess Stock"><State icon="parcel" title="For Admins" text="Moving excess stock is for accounts with the admin stock role." /></Page>;
  if (!E) return <Page title="Excess Stock"><SkeletonRows n={5} photo={44} /></Page>;

  const view = <Segmented label="Send to" value={E.destView} onChange={E.setDestView}
    options={[["hub", `To ${E.hubViewLabel}`, E.destTotals.hub], ["central", "To Central", E.destTotals.central]]} />;
  const places = [{ text: `All Places (${E.shown.length})`, icon: E.locFilter === "all" ? "check" : undefined, onClick: () => E.setLocFilter("all") },
    ...E.sources.map((l) => ({ key: l, text: `${E.label(l)} (${E.locCount(l)})`, icon: E.locFilter === l ? "check" : undefined, onClick: () => E.setLocFilter(l) }))];
  // Printing sends a pick list to the printer: a write job of its own, off until it passes.
  const mayPrint = mayWrite("print-picklist");
  const prints = E.routes.map((r) => ({ key: `${r.from}>${r.to}`, text: `${E.label(r.from)} → ${E.label(r.to)} (${r.units})${mayPrint ? "" : " · Not tested yet"}`, icon: "printer",
    disabled: !r.units || !mayPrint, onClick: () => { if (!mayWrite("print-picklist")) return; E.printRoute(r); } }));
  const trail = <><Menu label="Place" icon="sliders" items={places} /><Menu label="Print Pick Lists" icon="printer" items={prints} /></>;

  // The garment heading goes over the first card of its group (shelf order, as today).
  const cards = []; let left = n;
  for (const g of E.groups) {
    g.items.forEach((c, i) => { if (left-- > 0) cards.push(<Card key={c.key} E={E} c={c} header={i === 0 ? `${g.label} · ${g.items.length} product${g.items.length === 1 ? "" : "s"} · ${g.units} units above target` : undefined} />); });
  }
  const r = E.lastResult;
  return (
    <Page title="Excess Stock" trail={trail} stick={56 + 52} under={<>{view}<Search value={E.search} onChange={E.setSearch} placeholder="Search products" /></>}>
      <CurrentAppRow screen="stock.excess" may={[mayWrite("move-excess"), mayPrint]} />
      {accessFor(app).canOpen("stock.excess.central") && (
        <Group header="Hubs" footer="Hub stock over target, back to Central. Also under Inventory Health.">
          <NavRow to="stock.excess.central" icon="parcel" />
        </Group>
      )}
      <Group footer={`Above approved targets${E.movedTotal > 0 ? `. ${E.movedTotal} units moved this session` : ""}. Printing a pick list moves nothing: confirm here after.${E.locFilter !== "all" ? ` Showing ${E.label(E.locFilter)} only.` : ""}`}>
        <Row title="Excess Rebalance" value={`${shown.length} product${shown.length === 1 ? "" : "s"}`} />
        {r && <Row icon="check" title={`${r.name}: ${r.moved} units to ${String(r.dest).split(" + ").map((d) => E.label(d)).join(" + ")}`} />}
      </Group>
      {r && r.failed.length > 0 && <Group footer={<Warn text={`Failed: ${r.failed.join(" · ")}`} />}><Row title="Some sizes did not move" red /></Group>}
      {!shown.length
        ? <State icon="check" title={E.search.trim() ? "No Results" : "Nothing to Rebalance"}
            text={`${E.locFilter === "all" ? "No location holds" : `${E.label(E.locFilter)} holds nothing`} meaningfully above its approved targets.`} />
        : <>{cards}{end}</>}
    </Page>
  );
}
