// A message that floats at the bottom of its screen, above the screen's fixed buttons (S145-REDESIGN).
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./parts.css";
import { Icon, IconButton } from "../kit";
import { useScreen } from "../nav";
import { useLift } from "./lift";

/** Shown while `text` is given and its screen is in front; one at a time. bad: red, and read out at once. action: { text, onClick }. */
export function Message({ text, icon, bad, action, onClose }) {
  const scr = useScreen(), on = !!text && scr.active, y = useLift(on); const [, late] = useState(0); useEffect(() => late(1), []); const el = useRef(null);
  // Lists make room for as high as it really stands, however long its words are.
  useLayoutEffect(() => {
    const n = el.current, app = n?.closest(".nx-app"); if (!app) return undefined;
    const room = () => app.style.setProperty("--nx-msg", `${y + n.offsetHeight + 10}px`); room(); const ro = new ResizeObserver(room); ro.observe(n); return () => ro.disconnect();
  });
  const layer = on ? document.getElementById("nx-float") : null; if (!layer) return null;
  return createPortal(
    <div ref={el} className="nx-msg" role={bad ? "alert" : "status"} style={{ "--y": `${y}px` }}>
      <Icon name={bad ? "warning" : icon || "check"} size={20} className={bad ? "nx-red" : "nx-green"} /><span className="nx-msg__t">{text}</span>
      {action && <button type="button" className="nx-toast__a" onClick={action.onClick}>{action.text}</button>}{onClose && <IconButton icon="close" size={16} label="Dismiss" style={{ color: "var(--m-l2)" }} onClick={onClose} />}
    </div>, layer);
}
