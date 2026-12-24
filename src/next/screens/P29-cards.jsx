// ─── CARD MACHINES (P29-cards) ───────────────────────────────────────────────
// Today's screen: src/components/cardrecon/CardReconScreen.jsx (lines C223-C226).
// One row per till of this account's sections, a tick when today's report is in.
// A tap on a camera till opens the chooser (photograph, gallery, and for the owner
// "Type the Total"); the pick IS the send, as today. A typed-total till opens one
// box, for the owner only.
//
// Nothing here reads, decides or sends: every read, state and call comes from
// useCardReconEngine (in the host), today's code lifted word for word. The photo
// pickers are <label>s around their own inputs, for the reason the old file gives
// at its top. This file only draws.
import React, { useEffect } from "react";
import { dayLabel } from "../../components/cardrecon/CardReconScreen.engine.jsx";
import { captureableCards, takesPhoto, typesTotal } from "../../components/cardrecon/terminalRegistry";
import { locationOf } from "../../utils/networkRegistry.js";
import { NotTested, mayWrite, useCards } from "../hosts/P29-cards.jsx";
import { Button, Group, Icon, IconButton, Page, Row, Sheet, SkeletonRows, State, Warn } from "../kit";
import { useNav, useScreen } from "../nav";
import { CurrentAppRow, Field } from "../parts";

// A phone browser opens a file input only when its label can see it: the input
// stays drawn (as today), just not visible.
const HIDDEN_INPUT = { position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" };
const PAD = { padding: "0 var(--m-side)" };

/** A row that opens the camera or the photo library: a <label> around its input, never ref.click(). */
export function PickRow({ icon, title, act, inputProps, disabled }) {
  return (
    <label className="nx-row nx-row--button" data-press="" data-act={act} aria-disabled={disabled || undefined} style={{ cursor: disabled ? "default" : "pointer" }}>
      {icon && <span className="nx-row__ic"><Icon name={icon} size={18} /></span>}
      <span className="nx-row__t"><span>{title}</span></span>
      <input type="file" accept="image/*" style={HIDDEN_INPUT} disabled={disabled} {...inputProps} />
    </label>
  );
}

/** The pick is the send: the engine's own onPick, behind the write switch. */
const pick = (C, tid) => (e) => { if (!mayWrite("capture-photo")) return; return C.onPick(tid)(e); };

/** A till with its shop, so two shops' "Till 1" never read the same. The shop is the registry's own name for the till's store; a label that already names it is kept as it is. */
const nameOf = (t, registry) => {
  const shop = locationOf(registry, t.storeId)?.name;
  const till = t.label || (shop ? t.tillId : `${t.storeId} · ${t.tillId}`);
  return shop && !String(till).toLowerCase().includes(shop.toLowerCase()) ? `${shop} · ${till}` : till;
};

/** The lines under a till, as today: no card sales, Received, the refusal, the mailbox's refusal. */
function statusOf(C, t) {
  const state = C.work[t.tid] || {};
  const busy = state.phase === "busy", done = C.arrived.has(t.tid);
  const noCard = C.summary.byTid.get(t.tid) === "no-card";
  const lines = [];
  if (noCard && !busy && state.phase !== "failed") lines.push(<span key="nc">No card sales in POS today — its report still counts (R0 is fine).</span>);
  if (state.phase === "received") lines.push(<span key="rc" className="nx-green" role="status">Received</span>);
  if (state.phase === "failed") lines.push(<span key="f" className="nx-red" role="alert" data-testid={`card-failed-${t.tid}`}>{state.reason}</span>);
  if (state.phase !== "failed" && !done && C.refused.has(t.tid)) lines.push(<span key="rf" className="nx-red">Its emailed report arrived today and was not recorded. {C.refused.get(t.tid)}</span>);
  return lines.length ? <span style={{ display: "grid", gap: 2 }}>{lines}</span> : null;
}

/** "Replace the earlier capture" / "Replace today's typed total": only after the server's own duplicate refusal. */
function ReplaceRow({ C, t }) {
  const state = C.work[t.tid] || {};
  if (state.phase !== "failed" || !state.canReplace) return null;
  if (!typesTotal(t) && C.lastPhoto.current[t.tid]) {
    return <Row button title="Replace the Earlier Capture" data-act="replace-capture" disabled={!mayWrite("replace-capture")} sub={mayWrite("replace-capture") ? null : <NotTested />}
      onClick={() => { if (!mayWrite("replace-capture")) return; C.send(t.tid, C.lastPhoto.current[t.tid], true, C.lastTyped.current[t.tid]); }} />;
  }
  if (typesTotal(t) && C.lastTyped.current[t.tid]) {
    return <Row button title="Replace Today's Typed Total" data-act="replace-typed" disabled={!mayWrite("replace-typed")} sub={mayWrite("replace-typed") ? null : <NotTested />}
      onClick={() => { if (!mayWrite("replace-typed")) return; C.submitTypedOnly(t.tid, true); }} />;
  }
  return null;
}

function TillRow({ C, t }) {
  const state = C.work[t.tid] || {};
  const busy = state.phase === "busy", done = C.arrived.has(t.tid);
  const camera = takesPhoto(t), typedOnly = typesTotal(t);
  const right = busy ? <span className="nx-l2 nx-t-sub" role="status">{state.sending ? "Sending…" : "Reading…"}</span>
    : done ? <span role="img" aria-label={C.received.has(t.tid) ? "today's slip is received" : "today's report is in"}><Icon name="check" size={22} className="nx-green" /></span>
    : camera ? <span className="nx-l3"><Icon name="camera" size={22} /></span>
    : typedOnly ? <span className="nx-l3 nx-t-fn" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{C.isOwner ? "Type total" : "Junid enters this"}</span> : null;
  const sub = statusOf(C, t);
  const common = { title: nameOf(t, C.registry), sub, right, "data-tid": t.tid };
  if (camera) {
    return <Row {...common} disabled={busy} aria-expanded={C.chooserFor === t.tid} data-act="till"
      onClick={() => { C.setTyped(null); C.setChooserFor(C.chooserFor === t.tid ? null : t.tid); }} />;
  }
  if (typedOnly && C.isOwner) {
    return <Row {...common} disabled={busy} aria-expanded={!!C.typed && C.typed.tid === t.tid} data-act="till"
      onClick={() => { C.setChooserFor(null); C.setTyped((prev) => (prev && prev.tid === t.tid ? null : { tid: t.tid, photo: null, text: "" })); }} />;
  }
  return <Row {...common} />;
}

/** The chooser: under one till at a time, as today. */
function Chooser({ C }) {
  const t = C.chooserFor ? C.terminalList.find((x) => x.tid === C.chooserFor) : null;
  const busy = t ? (C.work[t.tid] || {}).phase === "busy" : false;
  const open = !!t && takesPhoto(t) && !busy;
  return (
    <Sheet open={open} onClose={() => C.setChooserFor(null)} title={t ? nameOf(t, C.registry) : " "} detent="fit" label="Capture">
      {t && (
        <div data-testid="capture-chooser">
          {/* The pick IS the send, so these two are off until tested ("capture-photo" in the host file). */}
          <Group footer={mayWrite("capture-photo") ? null : <NotTested />}>
            <PickRow icon="camera" title="Photograph the Slip" act="photograph" disabled={!mayWrite("capture-photo")} inputProps={{ capture: "environment", onChange: pick(C, t.tid) }} />
            <PickRow icon="photos" title="Choose from Gallery / File" act="gallery" disabled={!mayWrite("capture-photo")} inputProps={{ onChange: pick(C, t.tid) }} />
            {/* The owner only, as today; the server refuses anyone else regardless. */}
            {C.isOwner && <Row button icon="card" title="Type the Total" data-act="type-total" onClick={() => { C.setChooserFor(null); C.setTyped({ tid: t.tid, photo: null, text: "" }); }} />}
          </Group>
        </div>
      )}
    </Sheet>
  );
}

/** The failure and its way out, inside the open typed sheet. */
function SheetTrouble({ C, t }) {
  const state = C.work[t.tid] || {};
  if (state.phase !== "failed") return null;
  return <>
    <div role="alert" style={{ marginTop: 8 }}><Warn text={state.reason} /></div>
    <Group><ReplaceRow C={C} t={t} /></Group>
  </>;
}

/** The owner's typed total: a photo of the slip, then the figure, then one Submit (camera tills). */
function TypedTotalSheet({ C, t }) {
  const typed = C.typed, busy = (C.work[t.tid] || {}).phase === "busy";
  const hasText = !!typed.text.trim();
  const waiting = !busy && !C.attaching && (!typed.photo || !hasText)
    ? (!typed.photo && !hasText ? "Add the slip photo and type the total to submit."
      : !typed.photo ? "Add the slip photo (step 1) to submit." : "Type the total (step 2) to submit.") : "";
  return (
    <div data-testid="typed-total">
      <Group header="1 · Photo of the Slip">
        {typed.photo ? <>
          <Row icon="check" title={<span className="nx-green">Photo attached</span>} data-testid="typed-attached" />
          <PickRow icon="photos" title="Replace" act="typed-replace" disabled={busy} inputProps={{ onChange: C.onTypedPhoto(t.tid) }} />
        </> : C.attaching ? (
          <Row title="Attaching…" right={<span className="nx-spin" aria-hidden="true" />} role="status" />
        ) : <>
          <PickRow icon="camera" title="Take Photo" act="typed-take" inputProps={{ capture: "environment", onChange: C.onTypedPhoto(t.tid) }} />
          <PickRow icon="photos" title="Choose File" act="typed-choose" inputProps={{ onChange: C.onTypedPhoto(t.tid) }} />
        </>}
      </Group>
      <Group header="2 · Total" footer="Recorded as typed by you. The report marks this batch as declared by hand.">
        <Field label="Total" inputMode="decimal" autoComplete="off" placeholder="e.g. 12,345.67" value={typed.text} disabled={busy}
          aria-label={`Total for ${t.label || t.tid}, typed by hand`} data-act="typed-text"
          onChange={(v) => C.setTyped((prev) => (prev ? { ...prev, text: v } : prev))} />
      </Group>
      <div style={{ ...PAD, display: "grid", gap: 8, marginBottom: 16 }}>
        <Button busy={busy} disabled={!mayWrite("capture-typed") || !typed.photo || !hasText || C.attaching} data-act="typed-submit"
          onClick={() => { if (!mayWrite("capture-typed")) return; C.submitTyped(); }}>Submit</Button>
        {!mayWrite("capture-typed") && <NotTested />}
        {busy && <span className="nx-sr" role="status">Sending…</span>}
        <div className="nx-t-fn nx-yellow" role="status" style={{ minHeight: 18, textAlign: "center" }}>{waiting}</div>
      </div>
      <SheetTrouble C={C} t={t} />
    </div>
  );
}

/** A typed-total machine: one box, one Submit, no photo step (the owner only). */
function TypedOnlySheet({ C, t }) {
  const typed = C.typed, busy = (C.work[t.tid] || {}).phase === "busy";
  const hasText = !!typed.text.trim();
  return (
    <div data-testid="typed-only">
      <Group header="Total on the Machine" footer="This machine has no slip to photograph, so the figure is the whole record. It is kept against your name, and the period it covers runs from the last time this machine was captured until now.">
        <Field label="Total" inputMode="decimal" autoComplete="off" placeholder="e.g. 2,250.00" value={typed.text} disabled={busy}
          aria-label={`Total for ${t.label || t.tid}, typed by hand`} data-act="typed-text"
          onChange={(v) => C.setTyped((prev) => (prev ? { ...prev, text: v } : prev))} />
      </Group>
      <div style={{ ...PAD, display: "grid", gap: 8, marginBottom: 16 }}>
        <Button busy={busy} disabled={!mayWrite("typed-only") || !hasText} data-act="typed-submit"
          onClick={() => { if (!mayWrite("typed-only")) return; C.submitTypedOnly(t.tid); }}>Submit</Button>
        {!mayWrite("typed-only") && <NotTested />}
        {busy && <span className="nx-sr" role="status">Sending…</span>}
        <div className="nx-t-fn nx-yellow" role="status" style={{ minHeight: 18, textAlign: "center" }}>{!busy && !hasText ? "Type the total to submit." : ""}</div>
      </div>
      <SheetTrouble C={C} t={t} />
    </div>
  );
}

function TypedSheet({ C }) {
  const t = C.isOwner && C.typed ? C.terminalList.find((x) => x.tid === C.typed.tid) : null;
  const camera = t && takesPhoto(t), only = t && typesTotal(t);
  const open = !!t && (camera || only);
  const busy = t ? (C.work[t.tid] || {}).phase === "busy" : false;
  // Cancel is off while it sends, as today.
  const close = () => { if (!busy) C.setTyped(null); };
  return (
    <Sheet open={open} onClose={close} title={t ? nameOf(t, C.registry) : " "} detent="content" scrimCloses={!busy} label="Type the Total">
      {open && (camera ? <TypedTotalSheet C={C} t={t} /> : <TypedOnlySheet C={C} t={t} />)}
    </Sheet>
  );
}

export function CardMachines() {
  const C = useCards(), nav = useNav(), { top } = useScreen();

  // The POS's "Assign" link opens today's screen with the settings open on that TID:
  // here it opens Card Terminals, once, for the owner (the engine took the request).
  const wantsSettings = !!C && C.isOwner && C.settingsOpen;
  useEffect(() => {
    if (!wantsSettings || !top) return;
    C.setSettingsOpen(false);
    nav.push("you.cards.terminals");
  }, [wantsSettings, top]);   // eslint-disable-line react-hooks/exhaustive-deps

  const gear = C && C.isOwner
    ? <IconButton icon="gear" label="Terminal settings" data-act="settings" onClick={() => nav.push("you.cards.terminals")} />
    : null;
  const day = <div className="nx-t-sub nx-l2" style={{ minHeight: 20 }}>{C ? dayLabel(C.nowMs) : ""}</div>;

  let body;
  if (!C || C.terminals === null) body = <SkeletonRows n={4} photo={29} />;
  else if (C.terminalList.length === 0) {
    body = captureableCards(C.terminals).length === 0
      ? <State icon="card" title="No Card Machines Yet" text="No card machines are registered yet. An admin links each machine to its till in Card Machines settings before slips can be captured." />
      // Machines exist, none in this viewer's section: a different sentence, as today.
      : <State icon="card" title="None in Your Section" text="There are no card machines in your section yet. Junid adds them in Card machines → settings." />;
  } else {
    body = C.cardGroups.map((g) => (
      <Group key={String(g.section)} header={C.cardGroups.length > 1 && g.name ? <span data-section-heading={g.section}>{g.name}</span> : undefined}>
        {g.cards.map((t) => <React.Fragment key={t.tid}><TillRow C={C} t={t} /><ReplaceRow C={C} t={t} /></React.Fragment>)}
      </Group>
    ));
  }

  return (
    <Page title="Card Machines" context={day} trail={gear}>
      <CurrentAppRow screen="you.cards" may={["capture-photo", "replace-capture", "capture-typed", "typed-only", "replace-typed"].map(mayWrite)} />
      {C && C.summary.line && (
        <div className={`nx-t-sub ${C.summary.waiting === 0 ? "nx-green" : "nx-l2"}`} aria-live="polite" style={{ ...PAD, fontWeight: 600, margin: "0 0 12px" }} data-testid="card-summary">{C.summary.line}</div>
      )}
      {body}
      {/* A read that was DENIED is not an empty feed, and must never look like one. */}
      {C && C.intake === null && (
        <div style={{ ...PAD, margin: "8px 0 24px" }} data-testid="intake-unreadable">
          <Warn text="What has arrived by email cannot be read right now. So those ticks may be missing." />
        </div>
      )}
      {C && <Chooser C={C} />}
      {C && <TypedSheet C={C} />}
    </Page>
  );
}
