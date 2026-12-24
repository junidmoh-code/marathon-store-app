// ─── THREE THINGS OF TODAY'S STOCK SCREENS, ON THE STOCK TAB (S145-REDESIGN, newapp/lead-frame) ───
// How many shipments wait (components/stock/StockHoldCard.jsx), Adjust (StockView.jsx) and the line about
// sales still going up from this device (StockView.jsx, useSyncStatus). Reads only what those read.
import React, { createContext, useContext, useEffect, useState } from "react";
import { useSyncStatus } from "../../components/stock/offlineQueue";
import { groupShipments, oldestPendingMs } from "../../components/stock/stockHoldCore";
import { loadHeld } from "../../components/stock/stockHoldStore";
import { formatDuration } from "../../utils/duration";
import { serverNowMs } from "../../utils/serverTime";
import { useRoot } from "../engine";
import { NavRow, Row } from "../kit";
import { useNav, useScreen } from "../nav";
import { oldAppPath, tabKey } from "../registry";
import { CART_FIRST, mayLeave, useLeave } from "./lead-exits";

/** The held shipments, read once each time the Stock tab's first screen comes to the front, as today's home card does.
 *  Kept by that screen (StockHome), so a search that takes the rows away and brings them back does not read again. */
const Held = createContext(null);
export function ShipmentCount({ children }) {
  const front = useScreen().active, may = !!useRoot()?.access.canOpen("stock.shipment"), [s, setS] = useState(null);
  useEffect(() => {
    if (!front || !may) return undefined; let on = true;
    loadHeld().then((held) => { if (!on) return; const now = serverNowMs(), list = groupShipments(held, now); setS({ n: list.length, units: list.reduce((t, x) => t + x.units, 0), late: oldestPendingMs(list, now) }); }).catch(() => { if (on) setS(null); });
    return () => { on = false; };
  }, [front, may]);
  return <Held.Provider value={s}>{children}</Held.Provider>;
}
export function ShipmentRow() {
  const s = useContext(Held);
  // The line under the title is always there, so the rows below never move when the answer comes.
  const sub = !s ? "Boxes land when you confirm them" : !s.n ? "Nothing waiting" : <span className={s.late > 24 * 3600e3 ? "nx-red" : s.late > 0 ? "nx-yellow" : undefined}>{s.units} unit{s.units === 1 ? "" : "s"}{s.late > 0 ? `, oldest ${formatDuration(s.late)} past its window` : ""}</span>;
  return <NavRow to="stock.shipment" icon="truck" title="Shipment Release" sub={sub} {...{ [s?.late > 0 ? "badge" : "count"]: s?.n || undefined }} />;
}

// Adjust is the second half of the Set Quantity screen (package P08-transfer): the half travels in the screen's params.
const P08 = import.meta.glob("../hosts/P08-transfer.jsx");
export async function openAdjust(nav, files = P08) {
  const { SCREEN_COMPONENTS } = await import("./index");   // asked for on the tap: the list of screens itself imports this file
  const load = SCREEN_COMPONENTS["stock.setqty"] && Object.values(files)[0];
  if (load) { if (typeof document === "undefined" || document.querySelector(".nx-tabpane[data-on] .nx-screen[data-pos=\"top\"] [data-act=adjust]")) nav.push("stock.setqty", { half: "adjust" }); return; }   // the half in the params; only while Stock home is still the screen in front (a second quick tap pushes nothing)
  if (!mayLeave()) return;   // the cart is only in this app: asked again now, after the wait above
  try { localStorage.setItem("marathon_role", "stock"); localStorage.setItem(tabKey("stock"), "adjust"); } catch { /* no storage: it opens on its home */ }
  window.location.assign(oldAppPath());
}
export function AdjustRow() {
  const nav = useNav(), leaves = !useRoot()?.drawn?.("stock.setqty"), held = useLeave().held && leaves;
  // The line under it is there in both states, so the rows below stay where they are.
  return <Row icon="swap" title="Adjust" sub={!leaves ? undefined : held ? CART_FIRST : "Opens in the current app"} chevron disabled={held} data-act="adjust" onClick={() => openAdjust(nav)} />;
}

/** Today's words, for whoever has today's Stock screen; asked only while this screen is in front. */
export function SyncLine() {
  const app = useRoot(), front = useScreen().active; if (!app?.access.canOpen("stock.transfer")) return null;
  return <p className="nx-t-fn nx-l3" role="status" style={{ textAlign: "center", minHeight: "1.125rem", margin: "0 0 12px" }}>{front && <Sync />}</p>;
}
function Sync() { const { pending, syncing } = useSyncStatus(); return syncing ? <span className="nx-yellow">Syncing {pending}…</span> : "All synced"; }
