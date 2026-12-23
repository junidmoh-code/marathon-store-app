// ─── DUPLICATES HOME — the route wrapper for the Duplicates card ─────────────
// [S127-DUPLICATES] Rendered by App at ROLES.HUB_SNEAKER_COUNT in place of
// <HubCleanup/>. Two segments: "Duplicates" (the list to merge) and
// "Hub count & displays" (the existing HubCleanup, props passed through
// untouched — nothing was removed). Which one opens first is what the home card
// asked for (duplicatesScreenStore).

import React, { useState } from "react";
import HubCleanup from "./HubCleanup";
import DuplicatesReview from "./DuplicatesReview";
import { requestedScreen } from "./duplicatesScreenStore";
import { T } from "../../theme/tokens";
import { FONT, tabOn, tabOff } from "./ui";

export default function DuplicatesHome(props) {
  const [screen, setScreen] = useState(() => requestedScreen());
  const seg = (id, label) => (
    <button key={id} type="button" onClick={() => setScreen(id)}
            style={{ ...(screen === id ? tabOn : tabOff), flex: 1, minHeight: 46, borderRadius: 13, padding: "7px 8px", fontSize: "0.86rem" }}>
      {label}
    </button>
  );
  // HubCleanup is a fixed full-screen layer. The wrapper's transform makes it the
  // containing block for that layer, so HubCleanup fills the area UNDER the
  // segment bar and renders exactly as before, while the bar stays reachable.
  return (
    <div className="sg-cover" style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", flexDirection: "column", fontFamily: FONT }}>
      <div style={{ display: "flex", gap: 8, padding: "calc(env(safe-area-inset-top, 0px) + 10px) 12px 8px", flexShrink: 0 }}>
        {seg("duplicates", "Duplicates")}
        {seg("hub", "Hub count & displays")}
      </div>
      {screen === "hub"
        ? (
          // OUTER: containing block for HubCleanup's own fixed Panel / CameraScanner
          // (transform), clipped so they stay under the bar. INNER: the scroller —
          // HubCleanup's main screens are normal-flow minHeight:100vh divs.
          <div data-testid="dup-hub-wrap" style={{ flex: 1, position: "relative", transform: "translateZ(0)", overflow: "hidden", minHeight: 0 }}>
            <div data-testid="dup-hub-scroll" style={{ height: "100%", overflowY: "auto", WebkitOverflowScrolling: "touch" }}>
              <HubCleanup {...props} />
            </div>
          </div>
        )
        : (
          <div style={{ flex: 1, overflowY: "auto", padding: "4px 12px 28px", minHeight: 0 }}>
            <div onClick={() => props.onExit && props.onExit()} className="sg-press" style={{ cursor: "pointer", color: T.label2, fontSize: 14, fontWeight: 700, padding: "12px 0", minHeight: 20, width: "fit-content", paddingRight: 24 }}>← Back</div>
            <DuplicatesReview products={props.products} />
          </div>
        )}
    </div>
  );
}
