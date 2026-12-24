// ─── CARD TERMINALS (P29-cards) ──────────────────────────────────────────────
// Today: the settings inside Card machines, src/components/cardrecon/TerminalSettings.jsx
// (lines C229-C231). The owner only, as today. Every terminal, with Edit, Moved,
// Replace TID, Retire (asked first) or Reinstate; Add a Terminal; the SimplyBLU
// terminals nobody has assigned. The forms open as sheets.
//
// The reads, the form state and the one call (cardTerminalAdmin) are today's code,
// lifted word for word: useTerminalSettingsEngine (in the host), useTerminalFormEngine,
// useMoveFormEngine. What is written here and was inline in today's drawing, word for
// word, is named in the hand-in: the payload of each call (onSubmit, Retire,
// Reinstate), the move form's submit, the store change that clears the till, the TID
// and MID clean-up while typing, and the "Assign" link's effect.
import React, { useEffect } from "react";
import {
  BANK_LABEL, CAPTURE_LABEL, placementEntries, placementsOf, sastWhen, storeName, tillName,
  useMoveFormEngine, useTerminalFormEngine,
} from "../../components/cardrecon/TerminalSettings.engine.jsx";
import { captureMode, isPhotoPrimary, isPortalRecordTerminal, isRetiredTerminal, terminalBank } from "../../components/cardrecon/terminalRegistry";
import { tillNow } from "../../components/cardrecon/slipScope";
import { NotTested, mayWrite, useCards, useTerminals } from "../hosts/P29-cards.jsx";
import { Alert, Button, Group, Page, Row, Segmented, Sheet, SkeletonRows, State, Warn } from "../kit";
import { CurrentAppRow, DateField, Field, PickerRow } from "../parts";

const PAD = { padding: "0 var(--m-side)" };
const SEG = { padding: "8px 12px" };

/** Add, edit or replace one terminal. */
function TerminalForm({ mode, base, prefill, stores, groups, today, busy, onSubmit }) {
  const F = useTerminalFormEngine({ mode, base, prefill, stores, groups, today, busy, onSubmit, onCancel: () => {} });
  const storeOptions = groups.flatMap((g) => g.stores.map((s) => ({ value: s.storeId, label: s.label, sub: g.name })));
  const tillOptions = F.tills.map((t) => ({ value: t.tillId, label: t.name }));
  const { setStoreId, setTillId } = F;
  // Its job in the write switch (host file): an add opened by Assign is its own job.
  const job = mode === "add" ? (prefill ? "assign" : "terminal-add") : mode === "edit" ? "terminal-edit" : "replace-tid";
  return (
    <form id="ts-form" onSubmit={(e) => { if (!mayWrite(job)) { e.preventDefault(); return; } F.submit(e); }} data-testid={`ts-form-${mode}`}>
      <Group>
        {mode !== "edit" ? (
          <Field label={mode === "replace" ? "New TID" : "TID"} value={F.tid} autoCapitalize="characters" autoComplete="off" spellCheck={false}
            inputMode="text" maxLength={16} placeholder="As printed after TID: on the slip" data-act="ts-tid"
            clean={(v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "")} onChange={F.setTid}
            error={F.tid && !F.tidOk ? "4 to 16 letters and digits." : null} />
        ) : <Row title="TID" value={base.tid} />}
        {mode === "add" ? (
          <PickerRow label="Store" title="Store" placeholder="Pick the store…" options={storeOptions} value={F.storeId || null}
            onChange={(v) => { const e = { target: { value: v || "" } };   // the picker gives the value (null for none); today's select gave an event
              /* today's onChange, word for word: */ { setStoreId(e.target.value); setTillId(""); } }} />
        ) : <Row title="Store" value={storeName(stores, F.storeId)} />}
        {mode === "replace" ? <Row title="Till" value={tillName(stores, F.storeId, F.tillId)} /> : (
          <PickerRow label="Till" title="Till" placeholder={F.store ? "Pick the till…" : "Pick the store first"} options={tillOptions}
            value={F.tillId || null} disabled={!F.store} onChange={(v) => F.setTillId(v || "")}
            hint={mode === "edit" && base.tillId && F.tillId && F.tillId !== base.tillId ? "Moving tills is recorded, and the one batch that spans the move is flagged on its record." : undefined} />
        )}
        {mode === "add" && (
          <DateField label="In use from" value={F.fromDate || today} max={today} onChange={F.setFromDate}
            hint={F.fromDate && F.fromDate !== today
              ? "This machine counts as in use from the start of that day — pick the day it began trading."
              : "Today. If this machine was already trading before now, pick the day it started."} />
        )}
        <Field label="Label" value={F.label} maxLength={40} placeholder="e.g. Trophy Till 2" onChange={F.setLabel} data-act="ts-label" />
        <Field label="MID (optional)" value={F.mid} inputMode="numeric" autoComplete="off" maxLength={24}
          clean={(v) => v.replace(/[^\d ]/g, "")} onChange={F.setMid} data-act="ts-mid" />
      </Group>
      {mode === "edit" && <div className="nx-t-fn nx-l2" style={{ ...PAD, margin: "-8px 0 16px" }}>A terminal never changes store — its batches are filed under this one. Moving shop is retire here, add there.</div>}
      <Group header="Bank">
        <div style={SEG}><Segmented label="Bank" options={["fnb", "standard-bank"].map((b) => [b, BANK_LABEL[b]])} value={F.bank} onChange={F.setBank} /></div>
      </Group>
      <Group header="Capture" footer={F.capture === "email" ? "The card shows its tick when the report arrives by email — no camera."
        : F.capture === "photo" ? "The card opens the camera; this machine does not email."
        : F.capture === "typed" ? "The card opens one box for the total — no camera and no email. For a machine that cannot send its report and does not print its total, where there is nothing to photograph. The figure is the whole record, so nothing can be checked against paper afterwards: set this only where a readable slip genuinely does not exist."
        : "Ticks by email, and the camera is there when the email does not come."}>
        <div style={SEG}><Segmented label="Capture" options={["email", "photo", "typed", "both"].map((m) => [m, CAPTURE_LABEL[m]])} value={F.capture} onChange={F.setCapture} /></div>
      </Group>
      <div style={{ ...PAD, marginBottom: 24 }}>
        <Button type="submit" busy={busy} disabled={!mayWrite(job) || !F.ready} data-act="ts-submit">{mode === "add" ? "Add Terminal" : mode === "edit" ? "Save" : "Replace the Machine"}</Button>
        {!mayWrite(job) && <NotTested />}
        {busy && <span className="nx-sr" role="status">Saving…</span>}
      </div>
    </form>
  );
}

/** Moved: the machine itself went to another till. */
function MoveForm({ base, stores, busy, onSubmit }) {
  const M = useMoveFormEngine({ base, stores, busy, onSubmit, onCancel: () => {} });
  const { storeId, tillId, label, atMs, ready, labelTyped, setStoreId, setTillId, setLabel } = M;
  // Today's submit, word for word (it sits in the old drawing), behind the write switch.
  const submit = (e) => { e.preventDefault(); if (!mayWrite("move")) return; if (ready && !busy) onSubmit({ tid: base.tid, storeId, tillId, label: label.trim(), effectiveFrom: atMs }); };
  return (
    <form id="ts-move" onSubmit={submit} data-testid="ts-form-move">
      <Group footer="The machine itself went to another till. Its batches stay filed where they are; card recon puts each transaction on the till it was on at that moment.">
        <PickerRow label="Now in store" title="Now in Store" placeholder="Pick the store…" options={stores.map((s) => ({ value: s.storeId, label: s.label }))}
          value={storeId || null} onChange={(v) => { const e = { target: { value: v || "" } };   // as above: the picker gives the value
            /* today's onChange, word for word: */ { setStoreId(e.target.value); setTillId(""); if (!labelTyped) setLabel(""); } }} />
        <PickerRow label="Now on till" title="Now on Till" placeholder={M.store ? "Pick the till…" : "Pick the store first"} options={M.tills.map((t) => ({ value: t.tillId, label: t.name }))}
          value={M.tillId || null} disabled={!M.store} onChange={(v) => M.pickTill(v || "")} />
        <DateField label="Moved at (SAST)" type="datetime-local" value={M.when} onChange={M.setWhen} />
        <Field label="Label from then" value={M.label} maxLength={40} placeholder="e.g. Trophy Till 1" data-act="ts-label"
          onChange={(v) => { M.setLabel(v); M.setLabelTyped(true); }} />
      </Group>
      <div style={{ ...PAD, marginBottom: 24 }}>
        <Button type="submit" busy={busy} disabled={!mayWrite("move") || !M.ready} data-act="ts-submit">Save the Move</Button>
        {!mayWrite("move") && <NotTested />}
        {busy && <span className="nx-sr" role="status">Saving…</span>}
      </div>
    </form>
  );
}

/** One terminal's line, as today: where it stands NOW, then its filing key only when different. */
function metaOf(r, stores, nowMs) {
  const retired = isRetiredTerminal(r);
  const here = tillNow(r, nowMs);
  const filedElsewhere = here.storeId !== r.storeId || here.tillId !== r.tillId;
  return `${r.tid} · on ${storeName(stores, here.storeId)} · ${tillName(stores, here.storeId, here.tillId)} · ${isPortalRecordTerminal(r) ? "SimplyBLU portal (automatic)" : isPhotoPrimary(r) ? "Photo of the end-of-day report" : CAPTURE_LABEL[captureMode(r)]}${terminalBank(r) === "fnb" ? "" : ` · ${BANK_LABEL[terminalBank(r)]}`}`
    + (filedElsewhere ? ` · batches filed under ${storeName(stores, r.storeId)} · ${tillName(stores, r.storeId, r.tillId)}` : "")
    + (r.mid ? ` · MID ${r.mid}` : "")
    + (retired ? ` · retired${r.replacedBy ? `, replaced by ${r.replacedBy}` : ""}` : "");
}

export function CardTerminals() {
  const C = useCards(), S = useTerminals();
  const assignTid = C ? C.assignTid : null;
  const { stores, loadErr, form, setForm, confirmRetire, setConfirmRetire, busy, msg, setMsg, rows, call, base, open, assign, groups, today, nowMs,
    assignDone, setAssignDone } = S || {};

  // Opened from the POS's "Assign" (#card-assign=<TID>): once the tills are in. Today's
  // effect, word for word (it sits after the lifted piece in the old file), once the engine is there.
  useEffect(() => {
    if (!S) return;
    if (!assignTid || assignDone || !stores) return;
    setAssignDone(true);
    const u = open.find((x) => x.tid === assignTid);
    setForm({ mode: "add", prefill: { tid: assignTid, bank: "standard-bank", mid: u?.merchantNo || "" } });
  }, [assignTid, assignDone, stores, open]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (C && !C.isOwner) {
    return <Page title="Card Terminals"><State icon="card" title="For the Owner Only" text="Junid changes the card terminals." /></Page>;
  }
  if (!C || !S) return <Page title="Card Terminals"><SkeletonRows n={5} photo={29} /></Page>;

  const retiring = confirmRetire ? rows.find((r) => r.tid === confirmRetire) : null;
  const showForm = !!stores && !!form && (form.mode !== "move" || !!base);
  const closeForm = () => { if (!busy) setForm(null); };
  const formTitle = !form ? " " : form.mode === "move" && base ? `Moved ${base.label || base.tid} (${base.tid})`
    : form.mode === "add" ? "Add a Terminal" : form.mode === "edit" && base ? `Edit ${base.label || base.tid}` : base ? `Replace ${base.label || base.tid} (${base.tid})` : " ";

  return (
    <Page title="Card Terminals">
      <CurrentAppRow screen="you.cards" may={["terminal-add", "assign", "terminal-edit", "replace-tid", "move", "retire", "reinstate"].map(mayWrite)} />
      {loadErr && <div style={{ ...PAD, marginBottom: 16 }} role="alert"><Warn text={`The POS till list could not be loaded, so terminals cannot be changed right now. ${loadErr}`} /></div>}
      {!loadErr && stores === null && <SkeletonRows n={5} photo={29} />}
      {msg && (msg.ok
        ? <Group><Row icon="check" title={<span className="nx-green">{msg.text}</span>} role="status" data-testid="ts-msg" /></Group>
        : <div style={{ ...PAD, marginBottom: 16 }} role="alert" data-testid="ts-msg"><Warn text={msg.text} /></div>)}

      {stores && !form && (
        <Group><Row button icon="plus" title="Add a Terminal" data-act="add-terminal" onClick={() => { setMsg(null); setForm({ mode: "add" }); }} /></Group>
      )}

      {stores && !form && open.length > 0 && (
        <Group header="In the SimplyBLU portal, not assigned to a till">
          {open.map((u) => (
            <Row key={u.key} title={u.tid} data-testid={`ts-unassigned-${u.tid}`}
              sub={`${u.merchantNo ? `merchant ${u.merchantNo}` : ""}${u.lastDay ? `${u.merchantNo ? " · " : ""}${u.lastDay}: ${u.lastDayTxns ?? 0} card payment${u.lastDayTxns === 1 ? "" : "s"}${Number.isInteger(u.lastDayCents) ? `, R${(u.lastDayCents / 100).toFixed(2)}` : ""}` : ""}` || null}
              right={<button type="button" className="nx-cap nx-cap--tint" disabled={busy} data-act="assign" onClick={() => assign(u)}>Assign</button>} />
          ))}
        </Group>
      )}

      {stores && rows.map((r) => {
        const retired = isRetiredTerminal(r);
        return (
          <Group key={r.tid}>
            <Row title={<span className={retired ? "nx-l3" : undefined}>{r.label || r.tid}</span>}
              sub={<span style={{ display: "grid", gap: 2, wordBreak: "break-word" }}>
                <span data-testid={`ts-meta-${r.tid}`}>{metaOf(r, stores, nowMs)}</span>
                {placementsOf(r).length > 1 && placementEntries(r).slice(1).map((p) => (
                  <span key={p.key}>Moved {sastWhen(Number(p.effectiveFrom))} SAST → {storeName(stores, p.storeId)} · {tillName(stores, p.storeId, p.tillId)}</span>
                ))}
              </span>} />
            {!form && !retired && <>
              <Row button title="Edit" disabled={busy} data-act="ts-edit" onClick={() => { setMsg(null); setForm({ mode: "edit", tid: r.tid }); }} />
              <Row button title="Moved" disabled={busy} data-act="ts-moved" onClick={() => { setMsg(null); setForm({ mode: "move", tid: r.tid }); }} />
              <Row button title="Replace the Machine (new TID)" disabled={busy} data-act="ts-replace" onClick={() => { setMsg(null); setForm({ mode: "replace", tid: r.tid }); }} />
              <Row red title="Retire" disabled={busy} data-act="ts-retire" onClick={() => setConfirmRetire(r.tid)} />
            </>}
            {!form && retired && !r.replacedBy && (
              <Row button title="Reinstate" disabled={busy || !mayWrite("reinstate")} sub={mayWrite("reinstate") ? null : <NotTested />} data-act="ts-reinstate"
                onClick={() => { if (!mayWrite("reinstate")) return; call({ action: "reinstate", terminal: { tid: r.tid } }, `${r.tid} reinstated.`); }} />
            )}
          </Group>
        );
      })}

      {/* Retire asks first, as today: Keep It, or Yes. */}
      <Alert open={!!retiring && !form} title={retiring ? `Retire ${retiring.label || retiring.tid}?` : ""}
        message={msg && !msg.ok ? msg.text : mayWrite("retire") ? undefined : "Not tested yet"}
        buttons={[
          { text: "Keep It", disabled: busy, onClick: () => setConfirmRetire(null) },
          { text: busy ? "Retiring…" : `Yes, Retire ${retiring ? retiring.tid : ""}`, red: true, bold: true, disabled: busy || !mayWrite("retire"),
            onClick: () => { if (!mayWrite("retire")) return; call({ action: "retire", terminal: { tid: retiring.tid } }, `${retiring.tid} retired. Its history stays.`); } },
        ]} />

      <Sheet open={showForm} onClose={closeForm} title={formTitle} detent="large" scrimCloses={false} label="Terminal">
        {showForm && form.mode === "move" && (
          <MoveForm key={`move:${form.tid}`} base={base} stores={stores} busy={busy}
            onSubmit={(t) => call({ action: "move", terminal: t },
              `${t.tid} is on ${storeName(stores, t.storeId)} ${tillName(stores, t.storeId, t.tillId)} from ${sastWhen(t.effectiveFrom)} SAST.`)} />
        )}
        {showForm && form.mode !== "move" && (
          <TerminalForm key={`${form.mode}:${form.tid || ""}`} mode={form.mode} base={base} prefill={form.prefill || null}
            stores={stores} groups={groups} today={today} busy={busy}
            onSubmit={(t) => {
              if (form.mode === "replace") {
                call({ action: "replace", oldTid: form.tid, terminal: { tid: t.tid, label: t.label, mid: t.mid, capture: t.capture, ...(t.bank ? { bank: t.bank } : {}) } },
                  `${form.tid} is retired and ${t.tid} now takes its till.`);
              } else {
                call({ action: form.mode, terminal: t }, form.mode === "add" ? `${t.tid} added.` : `${t.tid} saved.`);
              }
            }} />
        )}
      </Sheet>
    </Page>
  );
}
