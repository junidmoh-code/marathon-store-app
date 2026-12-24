// ─── CARD SLIP (P03-cardslip) ────────────────────────────────────────────────
// Today's screen: src/components/cardrecon/CardSlipScreen.jsx (lines C227, C228).
// One section per till this account sends the slip for: a photo of the slip (or
// of a Standard Bank end-of-day report, up to six photos), the card total where
// the till asks for it, and Submit. "Sent" only on the server's receipt.
//
// Nothing here reads, decides or sends: the tills come from useCardSlipEngine (in
// the host), and each till's photos, total and send from useTillSlipEngine. Both
// are today's code, lifted word for word; the photo goes through the same
// preparePhoto / payloadRefusal intake, and the send is the same cardBatchCapture
// "slip" call. This file only draws.
import React from "react";
import { SB_MAX_PHOTOS, clockOf, dayLabel, useTillSlipEngine } from "../../components/cardrecon/CardSlipScreen.engine.jsx";
import { useCardSlip } from "../hosts/P03-cardslip.jsx";
import { Button, Group, Icon, Page, Row, SkeletonRows, State, Warn } from "../kit";
import { CurrentAppRow, Field } from "../parts";
import { writeSwitch } from "../writes";

// A phone browser opens a file input only when its label can see it: the input
// stays drawn (as today), just not visible.
const HIDDEN_INPUT = { position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" };

/** A row that opens the camera or the photo library. */
function PickRow({ icon, title, act, inputProps, disabled }) {
  return (
    <label className="nx-row nx-row--button" data-press="" data-act={act} aria-disabled={disabled || undefined} style={{ cursor: disabled ? "default" : "pointer" }}>
      <span className="nx-row__ic"><Icon name={icon} size={18} /></span>
      <span className="nx-row__t"><span>{title}</span></span>
      <input type="file" accept="image/*" style={HIDDEN_INPUT} disabled={disabled} {...inputProps} />
    </label>
  );
}

// ── Buttons that write: src/next/writes.js, the one switch for the whole new app ──
// One key per write job. A job goes in PASSED only with its same-writes test AND its review passed, both named beside it.
// The button is off while mayWrite(job) is false, and the handler asks again (only), so Enter, a scan or a double tap cannot get round it.
// Here there is one: "slip", Submit (cardBatchCapture "slip").
const PASSED = {
  slip: true, // jobs: P03-cardslip-s/card slip: sent, and today's slip is in | P03-cardslip-s/card slip: sent, then Send It Again with another photo | P03-cardslip-t/card slip: not kept, then submitted again | P03-cardslip-t/card slip: typed-total till, the photo alone | P03-cardslip/card slip: photo only, then submit | P03-cardslip/card slip: choose from the library, retake, then submit (the second photo is sent) | P03-cardslip/card slip: typed-total till, photo and total | P03-cardslip/card slip: Standard Bank report in two photos, total 0 | P03-cardslip/card slip: Standard Bank report, start again from the library | P03-cardslip/card slip: SimplyBLU till, optional backup slip with a total; run 51461979195; review S145A review-keys.md PASS 00961aee
};
const mayWrite = writeSwitch(PASSED);
const only = (job, fn) => (...a) => (mayWrite(job) ? fn(...a) : undefined);

const PAD = { padding: "0 16px" };   // the same side margin as a Group
/** The till's name, over its groups. */
const TillName = ({ children }) => <h2 className="nx-t-t3 nx-clip2" style={{ margin: "8px 32px 12px" }}>{children}</h2>;

function TillSlip({ till, live, sent, onSent }) {
  const T = useTillSlipEngine({ till, live, sent, onSent });
  const { photoFirst, portal, photos, photo, phase, busy, error, receipt, canSend, needsFigure, figure, offersFigure } = T;

  if (portal && !T.backup) {
    return (
      <section aria-label={`Card slip for ${till.label}`}>
        <TillName>{till.label}</TillName><Group>
          <Row icon="check" title="Nothing to send" sub="This till's card total comes automatically from SimplyBLU." role="status" data-testid="slip-portal" />
          <Row button title="Add a Slip Anyway (Optional Backup)" data-testid="slip-backup" data-act="backup" onClick={() => T.setBackup(true)} />
        </Group>
      </section>
    );
  }

  // Today's status keeps its row from the start, so nothing below it moves. While it is not known (no answer yet, a
  // failed ask, an answer for another day, or a till the answer leaves out) today's screen says nothing, and the
  // answer may never come: so the row stays empty then, never a "Checking…" that can stay for ever.
  const today = !portal && phase !== "sent" && (sent === undefined ? <Row title={<span aria-hidden="true">{"\u00a0"}</span>} data-testid="slip-today-unknown" />
    : <Row icon={sent ? "check" : "clock"} title={sent ? <span className="nx-green">Today's slip is in</span> : "No slip sent yet today"}
      value={sent ? `Sent at ${clockOf(sent.at)}` : null} role="status" data-testid="slip-today" />
  );

  if (phase === "sent" && receipt) {
    return (
      <section aria-label={`Card slip for ${till.label}`}>
        <TillName>{till.label}</TillName><Group>
          <Row icon="check" title={<span className="nx-green">Sent — thank you</span>} sub={`Received at ${clockOf(receipt.at)}`} role="status" data-testid="slip-sent" />
          <Row button title="Send It Again" data-act="again" onClick={() => T.setPhase("form")} />
        </Group>
      </section>
    );
  }

  const step1 = photoFirst ? "1 · Photograph the end-of-day report" : "1 · Photo of the slip";
  const step2 = photoFirst ? "2 · Today's card total on the terminal (R)" : portal ? "2 · Card total on the slip (R) — optional" : "2 · Card total on the slip (R)";
  const hint2 = photoFirst ? "Type 0 if there were no card sales. It is today's figure until tonight's report is read." : portal ? "Not needed — SimplyBLU's figure is the record." : "Type 0 if there were no card sales.";
  const waiting = !busy && !canSend
    ? (!photo && needsFigure && figure === "" ? "Add the slip photo and type the card total to submit."
      : !photo ? (needsFigure ? "Add the slip photo (step 1) to submit." : photoFirst ? "Photograph the end-of-day report to submit." : "Add the slip photo to submit.")
      : needsFigure && figure === "" ? "Type the card total (step 2) to submit."
      : "Checking your till… one moment.")
    : "";

  return (
    <section aria-label={`Card slip for ${till.label}`} data-testid="slip-form">
      <TillName>{till.label}</TillName>
      {today && <Group>{today}</Group>}
      {/* Always three rows (what is attached, then two ways to pick) and the same footer, so attaching never moves Submit. */}
      <Group header={step1} footer={photoFirst ? "Print the machine's end-of-day report and photograph all of it. A long report can be several photos." : null}>
        {phase === "attaching" ? <Row title="Attaching…" right={<span className="nx-spin" aria-hidden="true" />} role="status" />
          : photo ? <Row icon="check" title={photoFirst && photos.length > 1 ? `${photos.length} photos attached` : "Photo attached"} data-testid="slip-attached" />
          : <Row title={<span className="nx-l2">No photo yet</span>} />}
        {photo && photoFirst ? <>
          <PickRow icon="camera" title="Add Photo" act="add-photo" disabled={busy || photos.length >= SB_MAX_PHOTOS} inputProps={{ capture: "environment", onChange: (e) => T.onPhoto(e, { add: true }) }} />
          <PickRow icon="photos" title="Start Again" act="start-again" disabled={busy} inputProps={{ multiple: true, onChange: T.onPhoto }} />
        </> : photo ? <>
          <PickRow icon="camera" title="Retake" act="retake" disabled={busy} inputProps={{ capture: "environment", onChange: T.onPhoto }} />
          <PickRow icon="photos" title="Choose Another Photo" act="choose-another" disabled={busy} inputProps={{ onChange: T.onPhoto }} />
        </> : <>
          <PickRow icon="camera" title="Take Photo" act="take-photo" disabled={busy} inputProps={{ capture: "environment", onChange: T.onPhoto }} />
          <PickRow icon="photos" title={photoFirst ? "Choose Photos" : "Choose Photo"} act="choose-photo" disabled={busy} inputProps={{ multiple: photoFirst, onChange: T.onPhoto }} />
        </>}
      </Group>
      {offersFigure && (
        <Group header={step2} footer={hint2}>
          <Field label="Total" prefix="R" id={`slip-total-${till.tid}`} inputMode="decimal" autoComplete="off" placeholder="0.00"
            value={T.text} onChange={T.setText} disabled={phase === "sending"} data-act="total" />
        </Group>
      )}
      <div style={{ ...PAD, display: "grid", gap: 8, marginBottom: 24 }}>
        <Button busy={phase === "sending"} disabled={!canSend || !mayWrite("slip")} onClick={only("slip", () => T.submit())} data-act="submit">Submit</Button>
        {!mayWrite("slip") && <div className="nx-t-fn nx-yellow" data-testid="not-tested" style={{ textAlign: "center" }}>Not tested yet: sending is switched off on this preview.</div>}
        {phase === "sending" && <span className="nx-sr" role="status">Sending…</span>}
        <div className="nx-t-fn nx-l2" role="status" style={{ minHeight: 18, textAlign: "center" }}>{waiting}</div>
        {error && (
          <div role="alert" data-testid="slip-not-sent">
            <Warn text={`Not sent — try again. ${error}`} />
          </div>
        )}
      </div>
    </section>
  );
}

export function CardSlip() {
  const E = useCardSlip();
  const tills = E ? E.tills : null;
  return (
    <Page title="Card Slip" context={<div className="nx-t-sub nx-l2" style={{ minHeight: 20 }}>{E ? dayLabel(E.day) : ""}</div>}>
      {tills === null ? <SkeletonRows n={3} photo={29} />
        : tills.length === 0 ? <State icon="card" title="Not Set Up Yet" text="Your till's card machine isn't set up here yet. Tell Junid." />
        : <><CurrentAppRow screen="shop.cardslip" may={[mayWrite("slip")]} />{tills.map((t) => <TillSlip key={t.tid} till={t} live={E.confirmed} sent={E.sentByTid[t.tid]} onSent={E.recheck} />)}</>}
    </Page>
  );
}
