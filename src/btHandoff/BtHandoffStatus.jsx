import { useEffect, useState } from "react";
import { btHandoff } from "./handoff.js";
import { sg } from "../theme/tokens";

// Says something ONLY when the Bluetooth hand-off to Till 1 keeps failing. A
// healthy hand-off is invisible: staff never think about it. Renders nothing
// on a tablet that was never paired.
export default function BtHandoffStatus() {
  const [s, setS] = useState(null);
  useEffect(() => {
    const h = btHandoff();
    const off = h.subscribe(setS);
    // Resume anything left in the queue from before the app was closed.
    h.flush().catch(() => {});
    return off;
  }, []);
  if (!s?.enabled || !s.failing) return null;

  const text = s.needsRepair
    ? `${s.till} refuses this tablet's pairing code — scan the pairing QR on the till again.`
    : s.needsGesture
      ? `${s.pending} order${s.pending === 1 ? "" : "s"} not yet on ${s.till}. Tap below and pick the till.`
      : `${s.pending} order${s.pending === 1 ? "" : "s"} not yet on ${s.till} — still trying (${s.lastError || "no answer"}). Online sales are not affected.`;

  return (
    <div role="status" style={{ ...sg.warn, fontWeight: 600, margin: "8px 16px", padding: "12px 14px", borderRadius: 14, fontSize: 13, lineHeight: 1.4 }}>
      {text}
      {s.needsGesture && !s.needsRepair && (
        <button
          onClick={() => btHandoff().prepareFromGesture()}
          style={{ ...sg.warn, display: "block", marginTop: 8, minHeight: 44, padding: "0 16px", borderRadius: 12, fontFamily: "inherit", fontSize: 13, cursor: "pointer" }}>
          Connect to {s.till}
        </button>
      )}
    </div>
  );
}
