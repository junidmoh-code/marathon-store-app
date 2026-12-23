// ─── EXCESS TO CENTRAL (stock.excess.central: C052, C053) ────────────────────
// Today: Inventory Health, Excess Inventory (src/components/stock/ExcessHubToCentral.jsx, a GUARDED file), open
// to everyone who opens Health. Its hubs, cards, clamp, moves and undo run through hosts/P10-moves-excess-central
// .jsx: its own words, copied letter for letter (Junid, 23 Dec 2026). This file only draws: one card open at a
// time, a stepper per size starting at the full excess, one Transfer that names where the stock goes, Undo.
import React, { useEffect } from "react";
import { Group, Page, Row, Segmented, SkeletonRows, State, Stepper, showToast } from "../kit";
import { CurrentAppRow } from "../parts";
import { useExcessCentral } from "../hosts/P10-moves.jsx";
import { writeSwitch } from "../writes";

// The one write switch (src/next/writes.js): a key goes true here only with its passed same-writes job and review.
const PASSED = {};
const mayWrite = writeSwitch(PASSED);
const NotTested = ({ k }) => (mayWrite(k) ? null : <span className="nx-t-fn nx-l2" data-untested={k}>Not tested yet</span>);
import { ProductPic, useGrow } from "./shared";

function Card({ E, c, products }) {
  const open = c.key === E.openKey, busy = E.busyKey === c.key, locked = !!E.busyKey, chosen = E.chosenTotal(c);
  const leaving = E.leavingKeys.has(c.key);
  return (
    <div data-card={c.key} style={{ opacity: leaving ? 0 : 1, transition: `opacity ${E.EXIT_MS - 20}ms ease`, pointerEvents: leaving ? "none" : undefined }}>
      <Group inset={72}>
        <button type="button" className="nx-row nx-row--2" aria-expanded={open} data-act="card" onClick={() => E.setOpenKey(open ? null : c.key)}>
          <ProductPic product={products[c.pid]} size={44} />
          <span className="nx-row__t"><span className="nx-clip">{c.name}</span><span className="nx-t-fn nx-l2">{c.sizes.length} size{c.sizes.length === 1 ? "" : "s"} · {c.excessTotal} over target</span></span>
          <span className="nx-num nx-t-h nx-green">{c.excessTotal}</span>
        </button>
        {open && c.sizes.map((s) => {
          const q = E.qtyFor(c, s);
          // The old chip's onChange (ExcessHubToCentral.jsx, the Card's onQty) with SizeStepperChip's own bounds.
          const set = (v) => E.setEdits((prev) => ({ ...prev, [`${c.loc}|${c.pid}|${s.size}`]: Math.max(0, Math.min(s.excess, v)) }));
          return <Row key={s.size} title={`Size ${s.size}`} sub={`of ${s.excess}`}
            right={<><b className="nx-num nx-t-h" style={{ minWidth: "2ch", textAlign: "right" }}>{q}</b>
              <Stepper label={`size ${s.size}`} minusOff={busy || q <= 0} plusOff={busy || q >= s.excess} onMinus={() => set(q - 1)} onPlus={() => set(q + 1)} /></>} />;
        })}
        {open && <Row button data-act="transfer" sub={<NotTested k="excess-central-send" />} disabled={busy || locked || chosen <= 0 || !mayWrite("excess-central-send")} onClick={() => { if (!mayWrite("excess-central-send")) return; E.transfer(c); }}
          title={busy ? `Transferring ${chosen} to ${E.DEST_LABEL}…` : `Transfer ${chosen} ${chosen === 1 ? "unit" : "units"}: ${E.hubLabel(c.loc)} to ${E.DEST_LABEL}`} />}
      </Group>
    </div>
  );
}

export function ExcessCentralScreen() {
  const E = useExcessCentral();
  const [n, end] = useGrow(E?.cards.length || 0, E?.hub, 20);
  // The old bar at the bottom, "Sent 4 to Central  Undo", for as long as the old screen keeps it (UNDO_MS).
  useEffect(() => { if (E?.undo) showToast({ icon: "check", text: `Sent ${E.undo.total} to ${E.DEST_LABEL}`, action: mayWrite("excess-central-undo") ? { text: "Undo", onClick: () => { if (!mayWrite("excess-central-undo")) return; E.undoNow(); } } : undefined }, E.UNDO_MS); }, [E?.undo]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!E) return <Page title="Excess to Central"><SkeletonRows n={6} photo={44} /></Page>;
  const hubs = E.hubs.length > 1 ? <Segmented label="Hub" value={E.hub} onChange={(h) => { E.setHub(h); E.setOpenKey(null); }} options={E.hubs.map((h) => [h, E.hubLabel(h)])} /> : null;
  return (
    <Page title="Excess to Central" under={hubs} stick={hubs ? 1 : 0}>
      {E.cards.length > 0 && <CurrentAppRow screen="stock.health" may={[mayWrite("excess-central-send"), mayWrite("excess-central-undo")]} />}
      <Group footer="Send fewer than the excess if you like, never more: the shop's Keep number is protected.">
        <Row title={`${E.hubLabel(E.hub)} → ${E.DEST_LABEL}`} value={`${E.cards.length} product${E.cards.length === 1 ? "" : "s"} · ${E.unitTotal} unit${E.unitTotal === 1 ? "" : "s"}`} />
      </Group>
      {!E.cards.length ? <State icon="check" title="Nothing Over Target" text={`${E.hubLabel(E.hub)} holds nothing above target.`} />
        : <>{E.cards.slice(0, n).map((c) => <Card key={c.key} E={E} c={c} products={E.productsById} />)}{end}</>}
    </Page>
  );
}
