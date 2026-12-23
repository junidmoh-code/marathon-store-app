// The app's own keyboard for screens without one: tills and wall tablets (S145-REDESIGN).
// The keys are src/components/OnScreenKeyboard.jsx, as on the sign-in screen. It is made for
// user names, so the space bar and the decimal point are added under it here.
// On: a touch-only device of tablet size. localStorage "nx.osk" = "1" or "0" decides for one device.
import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import OnScreenKeyboard, { isTouchOnlyDevice } from "../../components/OnScreenKeyboard";

export function oskWanted() {
  try { const v = localStorage.getItem("nx.osk"); if (v === "1") return true; if (v === "0") return false; } catch { /* not set */ }
  return isTouchOnlyDevice() && Math.min(window.innerWidth, window.innerHeight) >= 600;
}
/** Put text where the caret is, as the phone's keyboard does, so the field's own onChange sees it. */
function typeInto(el, text) {
  if (!el) return; let a = el.selectionStart ?? el.value.length; const b = el.selectionEnd ?? a;
  if (text === null) { if (a === b) { if (!a) return; a -= 1; } text = ""; }
  el.setRangeText(text, a, b, "end"); el.dispatchEvent(new Event("input", { bubbles: true }));
}
function Dock({ target, layout, extra, onDone }) {
  const box = useRef(null);
  useLayoutEffect(() => {
    const app = document.querySelector(".nx-app"); if (!app) return undefined; const h = box.current.offsetHeight;
    app.toggleAttribute("data-kb", true); app.style.bottom = `${h}px`; app.style.setProperty("--m-bot", "0px"); target.current?.scrollIntoView({ block: "nearest" });
    return () => { app.toggleAttribute("data-kb", false); app.style.bottom = ""; app.style.setProperty("--m-bot", ""); };
  }, [target, layout]);
  const hold = (e) => e.preventDefault();                 // a key never takes the focus from the field
  return createPortal(
    <div ref={box} className="nx-osk" onPointerDown={hold} onMouseDown={hold}>
      <OnScreenKeyboard layout={layout} accent="#E8730A" submitLabel="Done" onKey={(ch) => typeInto(target.current, ch)} onBackspace={() => typeInto(target.current, null)} onSubmit={onDone} />
      {extra && <button type="button" className="nx-osk__x" data-wide={extra === " " ? "" : undefined} aria-label={extra === " " ? "Space" : extra === "\n" ? "New line" : "Point"} onClick={() => typeInto(target.current, extra)}>{extra === " " ? "space" : extra}</button>}
    </div>, document.body);
}
/** For a field: spread `props` on the input and draw `node` after it. */
export function useOsk(target, { layout = "text", extra = layout === "text" ? " " : null, inputMode } = {}) {
  const [on] = useState(oskWanted), [open, setOpen] = useState(false);
  const done = () => { const el = target.current; const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }); if (el?.tagName !== "TEXTAREA") el?.dispatchEvent(e); el?.blur(); };
  return { props: { inputMode: on ? "none" : inputMode }, focus: () => on && setOpen(true), blur: () => setOpen(false), node: open ? <Dock target={target} layout={layout} extra={extra} onDone={done} /> : null };
}
