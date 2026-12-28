// The privacy policy from inside the app: on the sign-in screen and at the end of Settings. Both stores ask for it there.
// It opens over the screen, so nothing is left or loaded again; Back closes it. The page itself is fetched when it is opened.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { lazyScreen } from "../utils/lazyScreen.jsx";
import { useSheetBack } from "./sky/innerBack.js";

export const PrivacyPage = lazyScreen(() => import("../screens/PrivacyPage.jsx"), "PrivacyPage");

function Over({ onClose }) {
  useSheetBack(onClose);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Privacy policy" style={{ position: "fixed", inset: 0, zIndex: 9000, overflowY: "auto", WebkitOverflowScrolling: "touch", paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      <div className="sky-bg" aria-hidden="true" />
      <div style={{ position: "relative", zIndex: 1 }}><PrivacyPage /></div>
      <button type="button" className="sky-round sky-glass" aria-label="Close" onClick={onClose} style={{ position: "fixed", background: "var(--sky-glass-solid)", zIndex: 2, right: 14, top: "calc(env(safe-area-inset-top, 0px) + 10px)" }}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>, document.getElementById("root"));
}

/** Signed out, nobody listens for Back yet (wayBack.js starts with the app): the page is its own step in the history, and
 *  every way out of it, the cross too, is that one step back. */
function OverSignIn({ onClose }) {
  const close = useRef(onClose), going = useRef(false); close.current = onClose;
  useEffect(() => {
    const gone = () => close.current();
    window.history.pushState(null, "", window.location.href);
    window.addEventListener("popstate", gone);
    return () => window.removeEventListener("popstate", gone);
  }, []);
  return <Over onClose={() => { if (!going.current) { going.current = true; window.history.back(); } }} />;
}

export function PrivacyLink({ style }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" onClick={() => setOpen(true)} style={{ background: "none", border: 0, padding: "10px 12px", font: "inherit", cursor: "pointer", ...style }}>Privacy policy</button>{open && <OverSignIn onClose={() => setOpen(false)} />}</>;
}

export function PrivacyRow() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="id-set__row" onClick={() => setOpen(true)}>
        <span className="id-set__ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-2.9 8.2-7 10-4.1-1.8-7-5.4-7-10V6zM9 12l2 2 4-4" /></svg></span>
        <span className="id-set__tx"><span className="id-set__nm">Privacy policy</span></span>
      </button>
      {open && <Over onClose={() => setOpen(false)} />}
    </>
  );
}
