// ─── THE INTAKE POP-UP, NEW DRAWING (P09-intake, S145C-STOCKMOVE) ───────────
// Same props as today's IntakeRefillSheet (none): src/next/App.jsx swaps <IntakeRefillSheet /> for
// <IntakeSheet />. Everything it reads, decides and saves is useIntakeEngine, lifted word for word from
// IntakeRefillSheet.jsx: the same listeners, the same callables (intakeAutoSolveChoose, -Confirm,
// -Cancel) and the same record writes. This file only draws.
//
// It covers the whole screen and has no Close, as today: it leaves by itself once the last size is
// confirmed. The kit's Cover always has a Close, so this one is made from the kit's classes.
//
// Two states are special, because the lifter cannot move their handler out of the drawing:
//   - the put-back notice ("Size 8: only 1 moved"): the lifted piece stops early and returns today's
//     drawing (IntakeRefillSheet.jsx lines 182-195). Its words and its OK handler (ackPutBack, the very
//     function) are read from that returned drawing and shown with the kit's parts; nothing is copied.
//   - the "nothing to move" notice: its OK (ackNotice, IntakeRefillSheet.jsx lines 293-295) is declared
//     inside the drawing, after the furthest point the lifter can move (leaveButton, line 291). The
//     notice is drawn here; OK opens today's app, where the same pop-up shows it and writes noticeAck.
//     Asked of the lead in the hand-in.
import React, { Children, isValidElement, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { canCancelStep } from "../../components/stock/IntakeRefillSheet.jsx";
import { HUB_NAME, HUBS, SHOPS, needsBatch, noticeWaiting, sizesDone, useIntakeEngine } from "../../components/stock/IntakeRefillSheet.engine.jsx";
import { divisionNeverKeeps } from "../../components/stock/concreteDivision";
import { Alert, Button, Group, Icon, IconButton, Photo, Row, Warn } from "../kit";
import { useOverlay } from "../overlays";
import { openOldApp } from "../registry";
import { mayWrite } from "./P09-intake-tested";

/** A write job behind the one write switch: the handler does nothing while its key is off. */
const gate = (key, fn) => (...a) => { if (!mayWrite(key)) return undefined; return fn(...a); };
/** "Not tested yet" beside a button whose write job is still off. */
const Off = ({ k }) => (mayWrite(k) ? null : <span className="nx-t-fn nx-l2" data-not-tested={k}>Not tested yet</span>);

const placeName = (loc) => HUB_NAME[loc] || loc;

function Inner({ title, lead, trail, footer, children }) {
  return (
    <>
      <header className="nx-nav" data-inline="" style={{ flex: "none" }}>
        <div className="nx-nav__lead" style={{ paddingLeft: 16 }}>{lead}</div>
        <div className="nx-nav__title nx-clip">{title}</div>
        <div className="nx-nav__trail">{trail}</div>
      </header>
      <div className="nx-sheet__b" style={{ paddingInline: 0 }}>{children}</div>
      {footer && <div className="nx-sheet__f">{footer}</div>}
    </>
  );
}

/** A full-screen cover with no Close, in the covers layer, made from the kit's classes. */
function Fixed({ title, lead, trail, children, footer }) {
  const [live, setLive] = useState(false);
  useEffect(() => { const a = requestAnimationFrame(() => setLive(true)); return () => cancelAnimationFrame(a); }, []);
  useOverlay(true, () => {});   // the phone's Back does not close it, as today
  const inner = <Inner title={title} lead={lead} trail={trail} footer={footer}>{children}</Inner>;
  const layer = document.getElementById("nx-covers");
  // Today's pop-up shows on every page. Without the frame's covers layer (the owner's sign-in page) it goes on the page itself.
  if (!layer) return createPortal(<div role="dialog" aria-modal="true" aria-label={title} data-intake-sheet="" style={{ position: "fixed", inset: 0 }}><div className="nx-cover" style={{ transform: "none" }}>{inner}</div></div>, document.body);
  return createPortal(
    <div className="nx-hold" data-open={live ? "" : undefined} role="dialog" aria-modal="true" aria-label={title} data-intake-sheet="">
      <div className="nx-cover">{inner}</div>
    </div>,
    layer,
  );
}

/** The words of a drawn element, and the element that carries `attr`. Reads; changes nothing. */
const wordsOf = (node) => (node == null || typeof node === "boolean" ? "" : typeof node !== "object" ? String(node) : Array.isArray(node) ? node.map(wordsOf).join("") : wordsOf(node.props?.children));
function partsOf(node, out = { lines: [], ok: null }) {
  if (!isValidElement(node)) return out;
  if (node.props["data-put-back-ok"] !== undefined) { out.ok = node; return out; }
  const kids = Children.toArray(node.props.children);
  if (kids.every((k) => !isValidElement(k))) { const w = wordsOf(kids).trim(); if (w) out.lines.push(w); return out; }
  kids.forEach((k) => partsOf(k, out));
  return out;
}

/** "Size 8: only 1 moved. Put 1 back at Central." Today's words and today's OK, drawn with the kit. */
function PutBack({ drawing }) {
  const { lines: [name, head, put], ok } = partsOf(drawing);
  if (!ok) return drawing;   // not the notice this was written for: today's drawing, rather than nothing
  return (
    <Fixed title="Put Back at Central" footer={<><Button kind="red" data-put-back-ok="" disabled={!mayWrite("putback-ok")} onClick={gate("putback-ok", ok.props.onClick)}>{wordsOf(ok.props.children).replace(" — ", ", ").trim()}</Button><Off k="putback-ok" /></>}>
      <div style={{ padding: "20px var(--m-side)", display: "grid", gap: 6 }} data-put-back-notice="">
        <span className="nx-t-sub nx-l2">{name}</span>
        <span className="nx-t-t2 nx-red">{head}</span>
        <span className="nx-t-t3">{put}</span>
      </div>
    </Fixed>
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
  if (E.engineReady !== true) return <PutBack drawing={E} />;   // the put-back notice (see the top)
  const { busy, err, stuck, armed, askCancel, setAskCancel, pid, rec, steps, askHub, current, choose, chooseHub, confirm, doCancel, leave } = E;
  const errLine = err ? <Warn text={err} /> : null;   // today's own words, as the server or the tap gave them
  const leaveButton = stuck ? <><Button kind="red" disabled={!mayWrite("leave")} onClick={gate("leave", leave)}>Can't Finish, Leave It for the Owner</Button><Off k="leave" /></> : null;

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
        <Group footer={<>{errLine}<Off k="choose" /></>}>
          {SHOPS.map((sh) => (
            <Row key={sh.id} data-shop={sh.id} disabled={!!busy || !mayWrite("choose")} onClick={gate("choose", () => choose(sh.id))} check={armed === sh.id && busy !== sh.id}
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
        <Group footer={<>{errLine}<Off k="choose" /></>}>
          {HUBS.map((h) => (
            <Row key={h.id} data-hub={h.id} disabled={!!busy || !mayWrite("choose")} onClick={gate("choose", () => chooseHub(h.id))} check={armed === h.id && busy !== h.id}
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
      footer={finish || leaveButton ? <>{finish && <><Button data-finish="" busy={!!busy} disabled={!mayWrite("confirm")} onClick={gate("confirm", () => confirm(current.lines[0]))}>Finish {place}</Button><Off k="confirm" /></>}{leaveButton}</> : null}>
      <Head rec={rec} title={current.title} text={`${rec.reason ? `${rec.reason}. ` : ""}${units} ${unitWord}. Take each size there now, then confirm it.`} notice={rec.notice} />
      <Group footer={<>{errLine}<Off k="confirm" />{cancelable && !mayWrite("cancel") ? <span className="nx-t-fn nx-l2" style={{ display: "block" }}>Cancelling a step: not tested yet</span> : null}</>}>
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
                : <button type="button" className="nx-cap" data-confirm={l.size} disabled={!!busy || !mayWrite("confirm")} onClick={gate("confirm", () => confirm(l))} style={{ minWidth: 88 }}>{busy === l.key ? <span className="nx-spin" role="status" aria-label="Saving" /> : "Taken"}</button>} />
          );
        })}
      </Group>
      <Alert open={askCancel === `${pid}/${current.id}` && cancelable} title={`Cancel ${place}?`} message={`Are you sure you want to cancel ${place}?`}
        buttons={[{ text: "Back", onClick: () => setAskCancel(null) }, { text: `Yes, Cancel ${place}`, red: true, disabled: !mayWrite("cancel"), onClick: gate("cancel", () => doCancel(current)) }]} />
    </Fixed>
  );
}
