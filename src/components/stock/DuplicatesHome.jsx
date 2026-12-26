// ─── DUPLICATES HOME — the route wrapper for the Duplicates card ─────────────
// [S127-DUPLICATES] Rendered by App at ROLES.HUB_SNEAKER_COUNT in place of
// <HubCleanup/>. Two segments: "Duplicates" (the list to merge) and
// "Hub count & displays" (the existing HubCleanup, props passed through
// untouched — nothing was removed). Which one opens first is what the home card
// asked for (duplicatesScreenStore).

import { goHome, cameFrom, useKept } from "../sky/wayBack.js";
import { placeName } from "../sky/skyNav.js";
import { useOpenAtTop } from "../sky/openAtTop.js";
import { SkyShellHeader } from "../sky/Sky";
import React from "react";
import HubCleanup from "./HubCleanup";
import DuplicatesReview from "./DuplicatesReview";
import { requestedScreen } from "./duplicatesScreenStore";
import { FONT } from "./ui";

export default function DuplicatesHome(props) {
  const [screen, setScreen] = useKept("DuplicatesHome.screen", () => requestedScreen());
  useOpenAtTop(screen);
  const seg = (id, label) => (
    <button key={id} type="button" aria-pressed={screen === id} onClick={() => setScreen(id)}>
      {label}
    </button>
  );
  // HubCleanup is a fixed full-screen layer. The wrapper's transform makes it the
  // containing block for that layer, so HubCleanup fills the area UNDER the
  // segment bar and renders exactly as before, while the bar stays reachable.
  return (
    <div className="sky-stock-cover" style={{ position: "fixed", inset: 0, zIndex: 60, background: "#05070C", display: "flex", flexDirection: "column", fontFamily: FONT }}>
      <div className="sky-bg" aria-hidden="true" style={{ position: "absolute" }} />
      <SkyShellHeader tag="Hub count" onHome={goHome} onBack={() => (props.onBack || props.onExit)?.()} onUser={props.onUser} backLabel={placeName(cameFrom())} sticky={false} />
      <div style={{ display: "flex", padding: "0 16px 8px", flexShrink: 0 }}>
        <div className="id-join" role="group" aria-label="Section">
          {seg("duplicates", "Duplicates")}
          {seg("hub", "Hub count & displays")}
        </div>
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
          <div style={{ flex: 1, overflowY: "auto", padding: "4px 18px 28px", minHeight: 0 }}>
            <div className="id-chip id-chip--icon b2-dup" role="button" tabIndex={0} aria-label="Back" onClick={() => props.onExit && props.onExit()} onKeyDown={(e) => { if (e.key === "Enter") props.onExit && props.onExit(); }} style={{ cursor: "pointer" }}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></div>
            <DuplicatesReview products={props.products} />
          </div>
        )}
    </div>
  );
}
