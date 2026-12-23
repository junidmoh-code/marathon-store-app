// ─── THE INTAKE POP-UP, NEW DRAWING (P09-intake, S145C-STOCKMOVE) ───────────
// Same props as today's IntakeRefillSheet (none): src/next/App.jsx swaps <IntakeRefillSheet /> for
// <IntakeSheet />. Everything it reads, decides and saves is useIntakeEngine, lifted word for word from
// IntakeRefillSheet.jsx: the same listeners, the same callables (intakeAutoSolveChoose, -Confirm,
// -Cancel) and the same record writes. This file only draws.
//
// It covers the whole screen and has no Close, as today: it leaves by itself once the last size is
// confirmed. The kit's Cover always has a Close, so this one is made from the kit's classes.
//
// Two states keep today's drawing or today's app, because what they save is not reachable from here:
//   - the put-back notice ("Size 8: only 1 moved"): the lifted piece stops early with today's drawing
//     (IntakeRefillSheet.jsx lines 182-195), and its OK lives inside that drawing;
//   - the "nothing to move" notice: its OK (ackNotice, lines 293-295) is declared inside the drawing,
//     after the furthest point the lifter can move. The notice is drawn here; OK opens today's app,
//     where the same pop-up shows it.
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { canCancelStep } from "../../components/stock/IntakeRefillSheet.jsx";
import { HUB_NAME, HUBS, SHOPS, needsBatch, noticeWaiting, sizesDone, useIntakeEngine } from "../../components/stock/IntakeRefillSheet.engine.jsx";
import { divisionNeverKeeps } from "../../components/stock/concreteDivision";
import { Alert, Button, Group, Icon, IconButton, Photo, Row, Warn } from "../kit";
import { useOverlay } from "../overlays";
import { openOldApp } from "../registry";

const placeName = (loc) => HUB_NAME[loc] || loc;

/** A full-screen cover with no Close, in the covers layer, made from the kit's classes. */
function Fixed({ title, lead, trail, children, footer }) {
  const [live, setLive] = useState(false);
  useEffect(() => { const a = requestAnimationFrame(() => setLive(true)); return () => cancelAnimationFrame(a); }, []);
  useOverlay(true, () => {});   // the phone's Back does not close it, as today
  const layer = document.getElementById("nx-covers");
  if (!layer) return null;
  return createPortal(
    <div className="nx-hold" data-open={live ? "" : undefined} role="dialog" aria-modal="true" aria-label={title} data-intake-sheet="">
      <div className="nx-cover">
        <header className="nx-nav" data-inline="" style={{ flex: "none" }}>
          <div className="nx-nav__lead" style={{ paddingLeft: 16 }}>{lead}</div>
          <div className="nx-nav__title nx-clip">{title}</div>
          <div className="nx-nav__trail">{trail}</div>
        </header>
        <div className="nx-sheet__b" style={{ paddingInline: 0 }}>{children}</div>
        {footer && <div className="nx-sheet__f">{footer}</div>}
      </div>
    </div>,
    layer,
  );
}

function Head({ rec, title, text, notice }) {
  return (
    <>
      <div className="nx-hero" style={{ height: "min(260px, 30vh)" }}><Photo src={rec.photo || null} size="100%" radius={0} /></div>
      <div style={{ padding: "14px var(--m-side) 10px", display: "grid", gap: 4 }}>
        <span className="nx-t-sub nx-l2 nx-clip">{rec.name}</span>
        <span className="nx-t-t2" data-step-title="">{title}</span>
        {text && <span className="nx-t-fn nx-l2">{text}</span>}
        {notice && <span className="nx-t-fn nx-yellow" data-intake-notice="">{notice}</span>}
      </div>
    </>
  );
}

export function IntakeSheet() {
  const E = useIntakeEngine();
  if (E == null) return null;   // nothing waiting on this device
  if (E.engineReady !== true) return E;   // the put-back notice: today's drawing, from the lifted piece (see the top)
  const { busy, err, stuck, armed, askCancel, setAskCancel, pid, rec, steps, askHub, current, choose, chooseHub, confirm, doCancel, leave } = E;
  const errLine = err ? <Warn text={err} /> : null;   // today's own words, as the server or the tap gave them
  const leaveButton = stuck ? <Button kind="red" onClick={leave}>Can't Finish, Leave It for the Owner</Button> : null;

  if (noticeWaiting(rec)) {
    return (
      <Fixed title="Nothing to Move" footer={<Button onClick={() => openOldApp("")}>OK in the Current App</Button>}>
        <Head rec={rec} title={rec.notice} text="Nothing to move now. The stock stays at Central." />
      </Fixed>
    );
  }

  if (rec.status === "ask") {
    return (
      <Fixed title="Which Store" footer={leaveButton}>
        <Head rec={rec} title={rec.flow === "division" ? "Marathon or Trophy?" : "Which store does this product belong to?"} text="Not sure? Take a screenshot and ask the owner, then tap the answer. Tap a store twice to choose it." />
        <Group footer={errLine}>
          {SHOPS.map((sh) => (
            <Row key={sh.id} data-shop={sh.id} disabled={!!busy} onClick={() => choose(sh.id)} check={armed === sh.id && busy !== sh.id}
              title={armed === sh.id ? `Tap Again: ${sh.label}` : sh.label}
              sub={`then ${divisionNeverKeeps(sh.sideId, { categoryKey: rec.categoryKey }) ? "Hub 2" : sh.side}`}
              right={busy === sh.id ? <span className="nx-spin" role="status" aria-label="Saving" /> : null} />
          ))}
        </Group>
      </Fixed>
    );
  }

  if (askHub) {
    return (
      <Fixed title="Which Hub" footer={leaveButton}>
        <Head rec={rec} title="Hub 1 or Hub 2?" text="Choose the hub for this sneaker. Hub 3 comes after. Tap a hub twice to choose it." />
        <Group footer={errLine}>
          {HUBS.map((h) => (
            <Row key={h.id} data-hub={h.id} disabled={!!busy} onClick={() => chooseHub(h.id)} check={armed === h.id && busy !== h.id}
              title={armed === h.id ? `Tap Again: ${h.label}` : h.label}
              right={busy === h.id ? <span className="nx-spin" role="status" aria-label="Saving" /> : null} />
          ))}
        </Group>
      </Fixed>
    );
  }

  const stepNo = steps.indexOf(current) + 1;
  const units = current.lines.reduce((t, l) => t + l.qty, 0);
  const unitWord = rec.kind === "clothing" ? (units === 1 ? "piece" : "pieces") : (units === 1 ? "pair" : "pairs");
  const place = placeName(current.loc);
  const cancelable = canCancelStep(current);
  const finish = sizesDone(current) && needsBatch(current);
  return (
    <Fixed title={`Step ${stepNo} of ${steps.length}`}
      trail={cancelable ? <IconButton icon="close" label={`Cancel ${place}`} data-cancel-x={current.loc} onClick={() => setAskCancel(`${pid}/${current.id}`)} /> : null}
      footer={finish || leaveButton ? <>{finish && <Button data-finish="" busy={!!busy} onClick={() => confirm(current.lines[0])}>Finish {place}</Button>}{leaveButton}</> : null}>
      <Head rec={rec} title={current.title} text={`${rec.reason ? `${rec.reason}. ` : ""}${units} ${unitWord}. Take each size there now, then confirm it.`} notice={rec.notice} />
      <Group footer={errLine}>
        {current.lines.map((l) => {
          const ok = l.done && !l.done.claiming;
          const sent = ok ? Number(l.done.qty) || 0 : l.qty;
          const word = ok ? (l.done.cancelled ? "Cancelled" : "Moved") : "Take now";
          return (
            <Row key={l.key} data-size-row={l.size} title={`Size ${l.size}`}
              sub={<>{word}: {sent}
                {ok && l.done.none ? <span className="nx-yellow" style={{ display: "block" }}>{l.done.none}</span> : null}
                {ok && !l.done.cancelled && sent < l.qty ? <span className="nx-red" data-put-back={l.size} style={{ display: "block" }}>Only {sent} moved. Put {l.qty - sent} back at Central.</span> : null}</>}
              right={ok
                ? <span className="nx-green" style={{ display: "flex", alignItems: "center", gap: 4 }}><Icon name="check" size={18} />Done</span>
                : <button type="button" className="nx-cap" data-confirm={l.size} disabled={!!busy} onClick={() => confirm(l)} style={{ minWidth: 88 }}>{busy === l.key ? <span className="nx-spin" role="status" aria-label="Saving" /> : "Taken"}</button>} />
          );
        })}
      </Group>
      <Alert open={askCancel === `${pid}/${current.id}` && cancelable} title={`Cancel ${place}?`} message={`Are you sure you want to cancel ${place}?`}
        buttons={[{ text: "Back", onClick: () => setAskCancel(null) }, { text: `Yes, Cancel ${place}`, red: true, onClick: () => doCancel(current) }]} />
    </Fixed>
  );
}
