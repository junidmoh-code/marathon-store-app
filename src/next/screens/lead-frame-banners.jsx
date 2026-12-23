// ─── WHAT CAN APPEAR OVER ANY SCREEN (S145-REDESIGN, newapp/lead-frame) ───────
// Update ready, an alert while the app is open, a wrong device clock, working in
// another shop, the question before switching shop, and the Bluetooth hand-off to
// the till. When each one shows and what its button calls is today's: the same
// stores and functions, only the drawing is new. The notes float above the tab bar
// and push nothing; the shop strip and the clock warning have a place at the top.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { btHandoff } from "../../btHandoff/handoff.js";
import { storeName } from "../../components/ActiveStoreLayer";
import { clockWarningText, formatSaDate, shouldWarn } from "../../components/ClockWarningBanner";
import { applyUpdate, isTvScreen, isUpdateBannerHosted, onUpdateAvailable, onUpdateBannerHosted } from "../../update/updateChecker.js";
import { backToHome, cancelSwitch, confirmSwitch, isAwayFromHome, useActiveStore } from "../../utils/activeStore";
import { onServerTimeOffsetChange, serverNowMs } from "../../utils/serverTime";
import { Button, Icon, IconButton, Sheet } from "../kit";
import { useScreen } from "../nav";
import { overChanged } from "./lead-frame-over";
import { readTillWaiting } from "./lead-frame-till";
import { writeSwitch } from "../writes";

// What writes or sends here: switchStore and backHome (a line in the shop-switch log), and btSend (orders to the till,
// by its button and by the note being opened). Each stays off until it is in PASSED, with a named passed same-writes
// test and review. For the first two, today's banner (mounted by AuthGate, not from here) stays on screen until then.
const PASSED = {};
const mayWrite = writeSwitch(PASSED);

/** A banner that has only just appeared does not take the tap that was meant for what is under it. */
export const SETTLE_MS = 600;
function useSettled(key) {
  const since = useRef(0); useLayoutEffect(() => { since.current = Date.now(); }, [key]);
  return (fn) => () => { if (Date.now() - since.current >= SETTLE_MS) fn(); };
}

// The frame's own floating layer while there is a frame (not at the sign-in, not after a crash).
let layer = null; const layerSubs = new Set(); const setLayer = (el) => { layer = el; layerSubs.forEach((f) => f()); };
const useFloatLayer = () => useSyncExternalStore((f) => { layerSubs.add(f); return () => layerSubs.delete(f); }, () => layer);
function Float({ children }) { const el = useFloatLayer(); return el ? createPortal(children, el) : null; }

// ── Update ready (update/UpdateBanner.jsx) ──
// Mounted outside the sign-in, as today, so it is also there when nobody is signed in or the app has crashed.
export function UpdateBanner() {
  const [show, setShow] = useState(false), [hosted, setHosted] = useState(isUpdateBannerHosted); const el = useFloatLayer();
  useEffect(() => onUpdateAvailable(setShow), []);
  useEffect(() => onUpdateBannerHosted(setHosted), []);
  if (!show || hosted || isTvScreen()) return null;
  return el ? createPortal(<UpdatePill />, el) : <div className="nx-updout"><UpdatePill /></div>;
}
function UpdatePill() {
  const settled = useSettled("update");
  return <button type="button" className="nx-upd" aria-live="polite" data-act="update" onClick={settled(applyUpdate)}><Icon name="restock" size={20} className="nx-amber" /><span><b>Update Ready</b><small className="nx-l2">Refreshes by itself when idle, or tap</small></span></button>;
}

// ── An alert while the app is open (push/PushBanner.jsx) ──
export function PushBanner({ banner, onOpen, onDismiss }) {
  const settled = useSettled(banner);
  if (!banner) return null;
  return (
    <div className="nx-push" role="status" aria-live="polite" data-testid="push-banner">
      <button type="button" className="nx-push__b" data-act="push-open" onClick={settled(onOpen)}><Icon name="bell" size={22} className="nx-amber" /><span className="nx-push__t"><b className="nx-clip">{banner.title}</b><span className="nx-t-sub nx-clip2">{banner.body}</span><small className="nx-l2">Tap to open</small></span></button>
      <IconButton icon="close" size={16} label="Dismiss" onClick={onDismiss} style={{ color: "var(--m-l2)" }} />
    </div>
  );
}

// ── This device's clock is wrong (components/ClockWarningBanner.jsx): stays until it is right, cannot be closed ──
// Above the whole app, so no sheet or keyboard hides it, and it hides nothing itself (lead-frame-over.js).
export function ClockWarningBanner() {
  const [offset, setOffset] = useState(0), [tick, setTick] = useState(0);
  useEffect(() => onServerTimeOffsetChange(setOffset), []);
  const wrong = shouldWarn(offset);
  useEffect(() => { if (!wrong) return undefined; const t = setInterval(() => setTick((n) => n + 1), 60 * 1000); return () => clearInterval(t); }, [wrong]);
  const today = useMemo(() => formatSaDate(serverNowMs()), [offset, tick]);   // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (!wrong) return undefined; overChanged(); return overChanged; }, [wrong]);
  if (!wrong) return null;
  return createPortal(<div className="nx-clock" data-nx-clock="" role="alert" aria-live="assertive" data-testid="clock-warning"><Icon name="warning" size={20} className="nx-red" /><span><b>{clockWarningText(offset)}</b> <span className="nx-l2">Today is {today}.</span></span></div>, document.body);
}

// ── Working in another shop, and the question before switching (components/ActiveStoreLayer.jsx) ──
// AuthGate mounts today's layer: it keeps the midnight check, and its two drawings are hidden by next.css only while
// `data-nx-own` names them, so they come back by themselves if this one is not there.
export function StoreNotes() {
  const s = useActiveStore(); const back = mayWrite("backHome"), ask = mayWrite("switchStore");
  useLayoutEffect(() => { setLayer(document.getElementById("nx-float")); return () => setLayer(null); }, []);
  return (
    <>
      <i hidden data-nx-own={[back && "back", ask && "ask"].filter(Boolean).join(" ")} />
      {back && isAwayFromHome(s) && <AwayStrip s={s} />}
      {ask && <SwitchQuestion from={s.activeShop} to={s.pending} />}
    </>
  );
}
function AwayStrip({ s }) {
  const home = storeName(s.homeShop);
  return <div className="nx-away" role="status" data-testid="nx-away"><span><b className="nx-clip">Working in {storeName(s.activeShop)}</b><small className="nx-clip">Your store: {home}</small></span><button type="button" className="nx-away__b" data-act="back-home" onClick={() => { if (mayWrite("backHome")) backToHome(); }}>Back to {home}</button></div>;
}
/** While the answered question slides away (kit.jsx, 480 ms) the page takes no taps: the second tap of a hurried double tap on
 *  Yes fell through the closing window and opened the product behind it, already in the other shop. */
export const AWAY_MS = 480;
let stopDeaf = null;
function deafWhileClosing() {
  stopDeaf?.();
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  const t = setTimeout(() => stopDeaf?.(), AWAY_MS);
  stopDeaf = () => { clearTimeout(t); window.removeEventListener("click", stop, true); stopDeaf = null; };
  window.addEventListener("click", stop, true);
}
function SwitchQuestion({ from, to }) {
  // Layout effect: in place before the next tap can arrive, also when the switch itself draws the frame anew.
  useLayoutEffect(() => (to ? deafWhileClosing : undefined), [to]);
  useEffect(() => { if (!to) return undefined; const on = (e) => { if (e.key === "Escape") { e.preventDefault(); cancelSwitch(); } }; window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on); }, [to]);
  const a = storeName(from), b = storeName(to);
  return (
    <Sheet open={!!to} onClose={cancelSwitch} detent="fit" title="Switching Store" footer={<><Button data-act="switch-yes" onClick={() => { if (mayWrite("switchStore")) confirmSwitch(); }}>{`Yes, switch to ${b}`}</Button><Button kind="grey" data-act="switch-no" onClick={cancelSwitch}>Cancel</Button></>}>
      <div className="nx-ask" data-testid="nx-store-switch">
        <Icon name="warning" size={44} className="nx-yellow" />
        <p className="nx-t-t3">You are leaving {a} and working in <span className="nx-amber">{b}</span>.</p>
        <p className="nx-l2">Everything you pick, check, hand over or order will count for {b}.</p>
      </div>
    </Sheet>
  );
}

// ── Orders not yet on the till (btHandoff/BtHandoffStatus.jsx) ──
// Today's note also starts sending what was left in the queue as it opens. That is a send, so it is behind the switch;
// while it is off the note still says what is waiting (listening to the state sends nothing).
// App.jsx shows it while btTill (till.js) is off: a tablet paired in today's app still hands its new orders to the till
// from in here, so it must be told when one did not arrive. Once btTill is on, shop.jsx draws today's own note instead.
export const LOOK_MS = 15000;
export function BtHandoffStatus() {
  const [s, setS] = useState(null); const front = useScreen().active, may = mayWrite("btSend");
  useEffect(() => {
    const h = btHandoff(), off = h.subscribe(setS);
    if (mayWrite("btSend")) { h.flush().catch(() => {}); return off; }
    // Nothing is sending what an earlier start left behind, so no news comes by itself when it has waited too long: look.
    const t = setInterval(() => setS(h.status()), LOOK_MS);
    return () => { clearInterval(t); off(); };
  }, []);
  if (!s?.enabled || !front) return null;
  const { n: count, show } = may ? { n: s.pending, show: s.failing } : readTillWaiting(s);
  if (!show) return null;
  const n = `${count} order${count === 1 ? "" : "s"} not yet on ${s.till}`, tap = s.needsGesture && !s.needsRepair;
  const text = s.needsRepair ? `${s.till} refuses this tablet's pairing code. Scan the pairing QR on the till again${may ? "" : ", in the current app"}.`
    : !may ? `${n}.` : s.needsGesture ? `${n}. Tap Connect and pick the till.` : `${n}, still trying (${s.lastError || "no answer"}). Online sales are not affected.`;
  // Today's app sends what is waiting the moment its order screen opens (its own note does it).
  return <Float><div className="nx-fnote" role="status" data-testid="bt-note"><Icon name="warning" size={20} className="nx-yellow" /><span>{text}{!may && <small className="nx-yellow" style={{ display: "block" }}>Not tested yet here.{!s.needsRepair && " To send them, open Store Assistant in the current app."}</small>}</span>{tap && <button type="button" className="nx-cap" data-act="bt-connect" aria-label={`Connect to ${s.till}`} disabled={!may} onClick={() => { if (!mayWrite("btSend")) return; btHandoff().prepareFromGesture(); }}>Connect</button>}</div></Float>;
}
