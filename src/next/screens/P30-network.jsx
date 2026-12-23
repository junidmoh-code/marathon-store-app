// ─── NETWORK (P30-network: you.network) ──────────────────────────────────────
// Today's screen: src/components/admin/NetworkSettingsCard.jsx, #admin/network (lines A149, C202).
// Owner only: the card's own check is in its hook (the host); a refused viewer reads nothing.
//
// Every write is one of the card's own builders (networkSettingsCore.js) sent through the card's own
// `send` (lifted word for word: useNetworkSettingsEngine). What a control sends is exactly the call the
// old button makes, with the same arguments. The Solve and Auto-refill switches ask first, with the
// card's own question (switchQuestion), as today.
import React from "react";
import { switchQuestion } from "../../components/admin/NetworkSettingsCard.jsx";
import {
  solveUpdate, autoRefillUpdate, AUTO_REFILL_LABELS, creditScopeUpdate, seedUpdate,
  sectionNameUpdate, SECTION_NAME_MAX, POS_FLAGS, posFlagUpdate, recyclerTillUpdate,
} from "../../components/admin/networkSettingsCore";
import { listLocations, sectionName, sectionsInOrder } from "../../utils/networkRegistry";
import { serverNowMs } from "../../utils/serverTime";
import { useNetworkSettings } from "../hosts/P30-network.jsx";
import { Alert, Button, Group, Page, Row, Segmented, Sheet, SwitchRow, Warn } from "../kit";
import { CurrentAppRow, Field } from "../parts";
import { mayWrite, only, Stopped, useAllAnswered, useMsgToast, Waiting, withNote, writeGate } from "./P30-network-bits.jsx";

const TITLE = "Network";
const now = serverNowMs;   // the card's own `now` (its default)
// The three answers, short enough for one line at 320 wide. The question that follows names them in full.
const MODE_WORDS = { off: "Off", solved: "Solved Only", all: "All" };

export function NetworkSettings() {
  const E = useNetworkSettings();
  useMsgToast(E?.engineReady ? E.msg : null);
  // Drawn once /network and /locations have both answered: "First-Time Setup" (known only then) would otherwise push every division down.
  const answered = useAllAnswered(E?.engineReady === true && !!E.settled && !!E.stockLocs?.settled);
  if (E?.engineReady !== true) return <Stopped title={TITLE} v={E} />;
  if (!answered) return <Waiting title={TITLE} />;
  const { registry, raw, stockLocs, send, uid, needsSeed, pos, confirmSwitch, naming } = E;
  // One switch per write (P30-network-bits.jsx): each stays off, with "Not tested yet", until its own same-writes job and review pass.
  const G = { seed: writeGate("network.seed"), rename: writeGate("network.rename"), solve: writeGate("network.solve"), refill: writeGate("network.autoRefill"),
    pos: writeGate("network.pos"), recycler: writeGate("network.recycler"), credit: writeGate("network.credit") };
  const busy = E.busy;

  const confirm = () => {
    if (!mayWrite(confirmSwitch?.kind === "solve" ? "network.solve" : "network.autoRefill")) return;
    const c = confirmSwitch; E.setConfirmSwitch(null);
    const built = c.kind === "solve" ? solveUpdate(registry, c.id, c.to, now(), uid) : autoRefillUpdate(registry, c.id, c.to, now(), uid);
    send(built, c.kind === "solve" ? `${c.name}: Solve ${c.to ? "on" : "off"}.` : `${c.name}: Auto-refill ${AUTO_REFILL_LABELS[c.to].toLowerCase()}.`);
  };
  const saveName = () => { if (!mayWrite("network.rename")) return; const nm = naming.text; send(sectionNameUpdate(naming.section, nm, now(), uid), `Division named ${nm.trim()}.`); E.setNaming(null); };

  return (
    <Page title={TITLE}>
      <CurrentAppRow screen="you.network" may={["rename", "solve", "autoRefill", "pos", "recycler", "credit", ...(needsSeed ? ["seed"] : [])].map((j) => mayWrite(`network.${j}`))} />
      {E.error && <Group footer={<Warn text="The network settings could not be read. Nothing here can be changed until the database rule for /network is in place." />}><Row title="Not Read" /></Group>}

      {needsSeed && (
        <Group header="First-Time Setup" footer="Something the apps need is not registered yet (Concrete, or the two division names). This adds only what is missing, new locations switched off, and changes nothing for Marathon PE, Trophy, Hub 1 or Hub 2.">
          <Row button title="Set Up the Network" value={G.seed.note} disabled={busy || G.seed.off} data-act="seed"
            onClick={only("network.seed", () => send(seedUpdate(raw, stockLocs.value, now(), uid), "Network registered."))} />
        </Group>
      )}

      {sectionsInOrder(registry).map((section) => (
        <React.Fragment key={section}>
          <Group header={`Division ${section}`}>
            <Row title={sectionName(registry, section)} button={false} data-section={section}
              right={<button type="button" className="nx-cap nx-cap--grey" disabled={busy || G.rename.off} title={G.rename.note || undefined} data-act="rename" aria-label={`Rename ${sectionName(registry, section)}`}
                onClick={only("network.rename", () => E.setNaming({ section, text: sectionName(registry, section) }))}>Rename</button>} />
          </Group>
          {listLocations(registry, { section }).map((l) => (
            <Group key={l.id} header={`${l.name} · ${l.type === "store" ? `store · ${l.tills.length} till${l.tills.length === 1 ? "" : "s"}` : "hub"}`}>
              <SwitchRow title="Solve" sub={G.solve.note} on={l.solve} disabled={busy || G.solve.off}
                onChange={only("network.solve", () => E.setConfirmSwitch({ id: l.id, name: l.name, kind: "solve", to: !l.solve }))} />
              {/* .nx-row is flex !important: a column, so the three answers get the whole width (at 320 "Solved Only" was cut) */}
              <div className="nx-row nx-row--2" data-loc={l.id} data-auto-refill={l.autoRefill} style={{ flexDirection: "column", alignItems: "stretch", gap: 2, paddingBlock: 8 }}>
                <span className="nx-t-fn nx-l2">Auto-refill: {withNote(AUTO_REFILL_LABELS[l.autoRefill], G.refill.note)}</span>
                <Segmented label={`Auto-refill for ${l.name}`} value={l.autoRefill}
                  options={["off", "solved", "all"].map((m) => [m, MODE_WORDS[m]])}
                  onChange={only("network.autoRefill", (m) => { if (!busy && m !== l.autoRefill) E.setConfirmSwitch({ id: l.id, name: l.name, kind: "autoRefill", to: m }); })} />
              </div>
            </Group>
          ))}
        </React.Fragment>
      ))}

      <Group header="Concrete: At the Till" footer="Concrete starts with all of these off: card-only, manager-only price edits, no recycler. A till picks a change up without a restart.">
        {POS_FLAGS.map((f) => (
          <SwitchRow key={f.key} title={f.label} sub={G.pos.note} on={pos.flags[f.key]} disabled={busy || G.pos.off}
            onChange={only("network.pos", (v) => send(posFlagUpdate(registry, f.key, v, now(), uid), `${f.label}: ${v ? "on" : "off"}.`))} />
        ))}
      </Group>
      <Group header="Cash Recycler Till">
        {[{ value: null, label: "None" }, ...pos.tills.map((t) => ({ value: t.tillId, label: t.name }))].map((o) => (
          <Row key={String(o.value)} title={o.label} check={pos.recyclerTill === o.value} value={G.recycler.note} disabled={busy || G.recycler.off} data-act="recycler"
            onClick={only("network.recycler", () => { if (pos.recyclerTill !== o.value) send(recyclerTillUpdate(registry, o.value, now(), uid), o.value ? "Recycler till set." : "No recycler till."); })} />
        ))}
      </Group>

      <Group header="Store Credit, Laybys and Owed Money: Where Can Credit Be Spent?" footer="Credit issued before sections existed carries no section and stays spendable everywhere.">
        {[{ value: "shared", label: "Any store" }, { value: "section", label: "Its own section only" }].map((o) => (
          <Row key={o.value} title={o.label} check={registry.creditScope === o.value} value={G.credit.note} disabled={busy || G.credit.off} data-act="credit-scope"
            onClick={only("network.credit", () => { if (registry.creditScope !== o.value) send(creditScopeUpdate(o.value, now(), uid, raw?.creditScopeSince > 0 ? registry.creditScope : null), o.value === "shared" ? "Credit is spendable at any store." : "Credit is spendable only in the section that issued it."); })} />
        ))}
      </Group>

      <Alert open={!!confirmSwitch} title="Change It?" message={confirmSwitch ? switchQuestion(confirmSwitch) : ""}
        buttons={[{ text: "Cancel", onClick: () => E.setConfirmSwitch(null) }, { text: "Yes, Change It", bold: true, disabled: busy || (confirmSwitch?.kind === "solve" ? G.solve : G.refill).off, onClick: confirm }]} />
      <Sheet open={!!naming} onClose={() => E.setNaming(null)} title="Division Name" detent="fit"
        footer={<Button disabled={busy || G.rename.off || !naming?.text.trim()} onClick={saveName} data-act="save-name">Save</Button>}>
        {naming && (
          <Group>
            <Field label="Name" value={naming.text} maxLength={SECTION_NAME_MAX} autoFocus aria-label={`Name of division ${naming.section}`}
              onChange={(t) => E.setNaming({ section: naming.section, text: t })} onEnter={() => { if (!busy && !G.rename.off && naming.text.trim()) saveName(); }} />
          </Group>
        )}
      </Sheet>
    </Page>
  );
}
