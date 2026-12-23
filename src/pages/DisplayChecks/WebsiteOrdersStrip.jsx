// ─── DISPLAY CHECKS — "Website orders" strip ─────────────────────────────────
// Clothing (and perfume) a website order routed to THIS store's floor: pull it
// and hand it to the packer. The rows are the store's own display-check records
// of kind "online_pick" (written by the Mac mini's poller), so the same gate and
// the same server-side locks apply — the verdict goes through the same
// completeDisplayCheck callable the confirm sheet uses (stale-check,
// already-completed, wrong-kind are all refused there).
//
//   Handed over → the order line becomes "handed" (one tap)
//   Not found   → the line becomes "not_found", the order needs attention and
//                 Junid is emailed (two taps — it is not undone by the next tap)
//
//   Put back    → a RETURN row (kind "online_return"): the website customer
//                 swapped the item after it was handed over; it goes back on
//                 the floor. One tap closes it (the order's return record).
//
// UNMISSABLE (Junid, 24 Nov 2026): the strip sits at the top of the screen, red
// and bold, apart from walk-in and refill work, and every row says how long it
// has been waiting. The order's code is each row's headline, large and pink (the one website-code style, shared
// with a hub's order card; Junid, 24 Nov 2026, 21:05), with the wait beside it. The same strip is shown inside Source for the lines that
// reach CENTRAL, the last stop of every chain (`central`): there the buttons
// read Found / Not found and a found piece goes on the next morning stock run.
//
// NO STOCK MOVES HERE. PE or Trophy stock deducts once, at the POS Pack, from
// whichever store the line was routed to. Hidden when there is nothing waiting.
import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { getDatabase, ref, get } from "firebase/database";
import { functions } from "../../firebase";
import { FONT, MONO, INK, PANEL, META } from "./tokens";
import { ONLINE_ORDERS_CONFIG_PATH } from "../../utils/onlineOrders";
import { CheckProperlyBanner } from "./CheckCard";
import { isOnlineReturn } from "./feedModel";
import { PrimaryPhoto } from "../../components/shared/PrimaryPhoto.jsx";
import { WebWaitChip, WebOrderCode, useNowTick } from "../../components/online/WebOrderBadge.jsx";
/*@engine*/
import {
  useWebsiteOrderRowEngine, useWebsiteOrdersEngine,
} from "./WebsiteOrdersStrip.engine.jsx";
export {
  CENTRAL_HANDOVER_TEXT, DEFAULT_HANDOVER_TEXT, useHandoverText, rowCode,
} from "./WebsiteOrdersStrip.engine.jsx";
/*@engine end*/
/*@lifted core1: CENTRAL_HANDOVER_TEXT, DEFAULT_HANDOVER_TEXT (WebsiteOrdersStrip.engine.jsx)*/
const RED = "#FF453A";
const GREEN = "#4ACA7A";
/*@lifted core2: completeDisplayCheck, useHandoverText, rowCode (WebsiteOrdersStrip.engine.jsx)*/

function Row({ store, row, handover, now, central = false, onDone = null }) {/*@lifted useWebsiteOrderRowEngine (WebsiteOrdersStrip.engine.jsx)*/
  const {
    busy, confirmNotFound, setConfirmNotFound, error, size, isReturn, complete, btn, code, note,
  } = useWebsiteOrderRowEngine({ store, row, handover, now, central, onDone });/*@back*/
  return (
    <div data-testid="web-row" style={{ padding: "10px 0", borderTop: "1px solid rgba(255,255,255,.06)" }}>
    {/* The headline spans the whole row, so a long code never wraps or is cut beside the photo and buttons. */}
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
      <WebOrderCode code={code} size={26} />
      {note && <span data-testid="web-code-note" style={{ fontFamily: FONT, fontSize: 12, fontWeight: 700, color: "rgba(233,238,255,.75)", whiteSpace: "nowrap" }}>{note}</span>}
      {!isReturn && <WebWaitChip since={row.createdAt || row.activatedAt} now={now} />}
    </div>
    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
      {row.photoUrl
        ? <PrimaryPhoto product={{ id: row.productId, photoUrl: row.photoUrl }} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 10, flex: "0 0 56px" }} />
        : <div style={{ width: 56, height: 56, borderRadius: 10, background: "rgba(255,255,255,.05)", flex: "0 0 56px" }} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: FONT, fontSize: 17, fontWeight: 800, color: INK, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.productName || "Item"}</div>
        <div style={{ fontFamily: MONO, fontSize: 13, fontWeight: 700, color: "rgba(233,238,255,.85)", marginTop: 3 }}>
          {size ? `SIZE ${size} · ` : ""}QTY {row.qty || 1}
        </div>
        {/* Moved here by the system from another place (Junid, 26 Nov 2026). */}
        {row.movedNote && <div data-testid="web-moved-note" style={{ fontFamily: FONT, display: "inline-block", marginTop: 6, padding: "3px 9px", borderRadius: 8, fontSize: 12, fontWeight: 800, color: "#FBBF24", background: "rgba(251,191,36,.12)", border: "1px solid rgba(251,191,36,.35)" }}>{row.movedNote}</div>}
        {/* Escalation round 2: this shop answered Not found once already. */}
        {row.checkProperly === true && <div role="alert" data-testid="web-check-properly" style={{ marginTop: 6 }}><CheckProperlyBanner /></div>}
        <div style={{ fontFamily: FONT, fontSize: 13, color: isReturn ? GREEN : INK, fontWeight: isReturn ? 700 : 400, marginTop: 4 }} data-testid={isReturn ? "web-return-text" : undefined}>
          {isReturn ? "RETURN TO SHELF — the customer swapped it. Put it back on the floor." : `Pull and ${handover.charAt(0).toLowerCase()}${handover.slice(1)}`}
        </div>
        {error && <div style={{ fontFamily: FONT, fontSize: 12, color: RED, marginTop: 4 }}>{error}</div>}
      </div>
      {isReturn ? (
        <button type="button" disabled={busy} onClick={() => complete("put_back")} data-testid="web-put-back"
                style={{ ...btn, background: GREEN, color: "#04140a", fontSize: 15, padding: "12px 16px", minHeight: 44, flex: "0 0 auto" }}>
          Put back
        </button>
      ) : (
      <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "stretch", flex: "0 0 auto" }}>
        <button type="button" disabled={busy} onClick={() => complete("handed")} data-testid="web-handed"
                style={{ ...btn, background: GREEN, color: "#04140a", fontSize: 15, padding: "12px 16px", minHeight: 44 }}>
          {central ? "Found" : "Handed over"}
        </button>
        <button type="button" disabled={busy} data-testid="web-notfound"
                onClick={() => (confirmNotFound ? complete("not_found") : setConfirmNotFound(true))}
                style={{ ...btn, background: "rgba(255,255,255,.06)", color: confirmNotFound ? RED : "rgba(233,238,255,.7)", fontSize: 12, padding: "6px 10px" }}>
          {confirmNotFound ? "Tap again: not found" : "Not found"}
        </button>
      </div>
      )}
    </div>
    </div>
  );
}

export default function WebsiteOrdersStrip({ store, rows, central = false, onDone = null }) {/*@lifted useWebsiteOrdersEngine (WebsiteOrdersStrip.engine.jsx)*/
  const engine_ = useWebsiteOrdersEngine({ store, rows, central, onDone });
  if (engine_?.engineReady !== true) return engine_;   // the piece drew something itself and stopped, as it did here
  const {
    now, handover, ordered,
  } = engine_;/*@back*/
  return (
    <div data-testid="web-strip" style={{ ...PANEL, padding: 0, marginBottom: 18, border: `2px solid ${RED}`, background: "rgba(255,69,58,.07)", overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: RED }}>
        <div style={{ ...META, fontSize: 14, fontWeight: 900, color: "#fff", letterSpacing: "0.1em" }}>Website orders</div>
        <span data-testid="web-count" style={{ marginLeft: "auto", background: "#fff", color: RED, fontFamily: MONO, fontWeight: 900, fontSize: 14, borderRadius: 999, padding: "2px 10px" }}>{rows.length}</span>
      </div>
      <div style={{ padding: "2px 16px 8px" }}>
        {ordered.map((r) => <Row key={r.key} store={store} row={r} handover={handover} now={now} central={central} onDone={onDone} />)}
      </div>
    </div>
  );
}
