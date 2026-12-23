// ─── DECISION QUEUE (P15-health): stock.decisions ────────────────────────────
// Today: the Decision Queue card inside Inventory Health (src/components/stock/NoTargetQueue.jsx, GUARDED).
// Every card, every number and every write comes from P15-health-decisions-copied.jsx, NoTargetQueue's logic copied
// word for word. This file only draws: which card is open, which action, the words. Same people as today: targets
// and Exclude for an admin (shown locked for others, as today), Transfer for store, warehouse and admin, Later for all.
// Every button that writes is switched off with "Not tested yet" until its same-writes test and review have passed.
import React from "react";
import { useRoot } from "../engine";
import { Button, Group, Page, Row, SkeletonRows, State, Stepper } from "../kit";
import { CurrentAppRow } from "../parts";
import { ProductPic } from "./shared";
import { NotTested, mayWrite } from "./P15-health.jsx";

const DQ = ["dq-targets", "dq-distribute", "dq-exclude", "dq-later30", "dq-later60", "dq-later90", "dq-ignore", "dq-transfer"];
/** The handler starts with the switch (src/next/writes.js), then runs the copied writer. */
const guarded = (job, run) => () => { if (!mayWrite(job)) return; run(); };
/** The jobs this person has: later and ignore for all, transfer for those who may, the rest for an admin. */
const jobsOf = (Q) => DQ.filter((j) => Q.isAdmin || /^dq-(later|ignore)/.test(j) || (j === "dq-transfer" && Q.canTransfer));
import { allLocsFor, defaultDestFor, locLabel, useDecisionQueue } from "./P15-health-decisions-copied.jsx";

const Pill = ({ on, act, children, ...p }) => <button type="button" className={`nx-cap ${on ? "nx-cap--tint" : "nx-cap--grey"}`} data-act={act} {...p}>{children}</button>;
const H = ({ children }) => <div className="nx-group__h nx-t-fn">{children}</div>;

function Card({ Q, card }) {
  const open = Q.openKey === card.key, mode = Q.action[card.key] || null, busy = Q.busyKey === card.key;
  const dist = card.isNew ? Q.distributionOf(card) : null, on = (job) => mayWrite(job), lock = Q.isAdmin ? "" : " (Admin Only)";
  const tag = card.isNew ? "New Product" : card.noStandard ? "No Standard Run" : locLabel(card.loc);
  const sub = card.isNew ? `Central, ${card.units} units` : card.noStandard ? "Sizes need quantities" : "Awaiting target";
  const tq = (s) => Math.max(0, Math.min(Number(Q.edits[`${card.key}|t|${s.size}`] ?? s.qty) || 0, s.qty));
  return (
    <div role="listitem" className="nx-item" style={{ "--nx-ph": "56px", alignItems: "flex-start" }} data-card={card.key}>
      <ProductPic product={Q.byId.get(card.pid) || { id: card.pid }} size={56} />
      <span className="nx-row__t" style={{ flex: 1, minWidth: 0, display: "grid", gap: 4 }}>
        <span className="nx-clip2">{card.name}</span>
        <span className={`nx-t-fn ${card.isNew ? "nx-green" : "nx-amber"}`}>{tag} · {sub}</span>
        <span className="nx-t-fn nx-l2">{card.network.filter((n) => n.units > 0).map((n) => `${locLabel(n.loc)} ${n.units}`).join(" · ")}</span>
        <span className="nx-live"><Pill act="open" on={open} onClick={() => { Q.setOpenKey(open ? null : card.key); Q.setAction((a) => ({ ...a, [card.key]: card.isNew ? "wizard" : null })); }}>{open ? "Close" : card.isNew ? "Introduce" : "Decide"}</Pill></span>
        {open && <span className="nx-live" style={{ display: "grid", gap: 10, paddingTop: 6 }}>
          <span className="nx-t-fn nx-l2">{card.sizes.map((s) => `${s.size} ×${s.qty}`).join(" · ")} at {locLabel(card.loc)}</span>
          <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {card.isNew ? <Pill act="wizard" on={mode === "wizard"} disabled={!Q.isAdmin} onClick={() => Q.setAction((a) => ({ ...a, [card.key]: "wizard" }))}>Targets and Distribution{lock}</Pill>
              : <Pill act="targets" on={mode === "targets"} disabled={!Q.isAdmin} onClick={() => Q.setAction((a) => ({ ...a, [card.key]: "targets" }))}>Set Targets{lock}</Pill>}
            <Pill act="transfer" on={mode === "transfer"} disabled={!Q.canTransfer} onClick={() => Q.setAction((a) => ({ ...a, [card.key]: "transfer" }))}>Transfer</Pill>
            <Pill act="exclude" disabled={!on("dq-exclude") || !Q.isAdmin || busy} onClick={guarded("dq-exclude", () => Q.excludeHere(card))}>Exclude{lock}</Pill>
            <Pill act="later" on={mode === "later"} onClick={() => Q.setAction((a) => ({ ...a, [card.key]: "later" }))}>Later</Pill>
            {!DQ.every(on) && <NotTested />}
          </span>
          {mode === "later" && <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[30, 60, 90].map((d) => <Pill key={d} act={`later-${d}`} disabled={!on(`dq-later${d}`) || busy} onClick={guarded(`dq-later${d}`, () => Q.postpone(card, d))}>Remind in {d} Days</Pill>)}
            <Pill act="later-0" disabled={!on("dq-ignore") || busy} onClick={guarded("dq-ignore", () => Q.postpone(card, 0))}>Ignore Until Stock Moves</Pill>
          </span>}
          {(mode === "wizard" || mode === "targets") && <>
            {card.isNew && <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{Q.dests.map((l) => <Pill key={l} act={`loc-${l}`} on={Q.locEnabled(card, l)} onClick={() => Q.setLocsOn((o) => ({ ...o, [`${card.key}|${l}`]: !Q.locEnabled(card, l) }))}>{locLabel(l)}</Pill>)}</span>}
            <span className="nx-t-fn nx-l2">Target per size{card.isNew ? " (every ticked shop; Hub 2 gets its deeper buffer run by itself)" : ` at ${locLabel(card.loc)}`}, filled in with the standard run.</span>
            {card.sizes.map((s) => { const v = Q.targetOf(card, s.size), set = (n) => Q.setEdits((e) => ({ ...e, [`${card.key}|${s.size}`]: n }));
              return <span key={s.size} style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="nx-t-fn" style={{ flex: 1 }}><b>{s.size}</b> {v} <span className="nx-l3">({s.qty} at {locLabel(card.loc)})</span></span>
                <Stepper label={s.size} minusOff={busy || v <= 0} plusOff={busy || v >= 20} onMinus={() => set(v - 1)} onPlus={() => set(v + 1)} /></span>; })}
            {card.isNew && dist && <span className="nx-t-fn" data-dist="">
              {dist.perLoc.map(({ loc, lines }) => <span key={loc} style={{ display: "block" }}><b>{locLabel(loc)}:</b> {lines.map((l) => `${l.size}×${l.qty}`).join(" · ")}</span>)}
              <span className="nx-l2" style={{ display: "block" }}>{`Stays at Central: ${card.sizes.map((s) => `${s.size}×${Math.max(dist.remaining[s.size], 0)}`).join(" · ")}`}</span></span>}
            <span style={{ display: "flex", gap: 8 }}>
              <Button kind="tint" data-act="targets-only" disabled={!on("dq-targets") || busy} onClick={guarded("dq-targets", () => Q.saveTargets(card, { distribute: false }))}>Targets Only</Button>
              {card.isNew && <Button data-act="distribute" disabled={!on("dq-distribute") || busy || !dist?.perLoc.length} onClick={guarded("dq-distribute", () => Q.saveTargets(card, { distribute: true }))}>{busy ? "Working…" : "Save and Distribute"}</Button>}
            </span>
          </>}
          {mode === "transfer" && <>
            {card.sizes.map((s) => { const v = tq(s), set = (n) => Q.setEdits((e) => ({ ...e, [`${card.key}|t|${s.size}`]: n }));
              return <span key={s.size} style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="nx-t-fn" style={{ flex: 1 }}><b>{s.size}</b> {v} <span className="nx-l3">({s.qty} here)</span></span>
                <Stepper label={s.size} minusOff={busy || v <= 0} plusOff={busy || v >= s.qty} onMinus={() => set(v - 1)} onPlus={() => set(v + 1)} /></span>; })}
            <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{allLocsFor(card.loc, Q.canSee).filter((l) => l !== card.loc).map((d) => <Pill key={d} act={`dest-${d}`} on={(Q.destPick[card.key] || defaultDestFor(card.loc)) === d} onClick={() => Q.setDestPick((p) => ({ ...p, [card.key]: d }))}>To {locLabel(d)}</Pill>)}</span>
            <Button data-act="do-transfer" disabled={!on("dq-transfer") || busy} onClick={guarded("dq-transfer", () => Q.transfer(card))}>{busy ? "Transferring…" : "Transfer"}</Button>
          </>}
        </span>}
      </span>
    </div>
  );
}

export function Decisions() {
  const app = useRoot();
  const Q = useDecisionQueue({ products: app?.products });
  if (Q.loading) return <Page title="Decision Queue"><SkeletonRows n={5} photo={56} /></Page>;
  const more = Q.migratableCount > 0 ? `${Q.migratableCount} existing product${Q.migratableCount === 1 ? "" : "s"} wait for engine onboarding. Those are not decisions: use Introduce Existing on Inventory Health, one tap.` : null;
  return (
    <Page title="Decision Queue">
      {Q.cards.length > 0 && <CurrentAppRow screen="stock.health" may={jobsOf(Q).map((j) => mayWrite(j))} />}
      {Q.doneMsg && <Group><Row title={Q.doneMsg.name} sub={Q.doneMsg.text} red={Q.doneMsg.text.includes("failed")} data-testid="decision-done" /></Group>}
      {!Q.cards.length ? <State icon="check" title="Queue Clear" text={`Every product is introduced, excluded or deliberately postponed.${more ? ` ${more}` : ""}`} /> : <>
        {more && <p className="nx-t-sub nx-l2" style={{ margin: 0, padding: "0 var(--m-side) 12px" }}>{more}</p>}
        <div role="list">
          {Q.cards.map((card, i) => <React.Fragment key={card.key}>
            {card.isNew && i === 0 && <H>{`New Products at Central (${Q.newCount})`}</H>}
            {!card.isNew && (i === 0 || Q.cards[i - 1].isNew) && <H>Unconfigured Stock at Locations</H>}
            <Card Q={Q} card={card} />
          </React.Fragment>)}
        </div>
      </>}
    </Page>
  );
}
