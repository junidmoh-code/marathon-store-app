// ─── P14-displays: the three engines, each only while its screen is open (S145-REDESIGN) ───
// Each hook is the old screen's own logic, lifted word for word (scripts/diag/newapp/lift/P14-displays.json).
// It reads and writes exactly as the old screen does, so it runs only while that screen is what the person sees:
//  - the wall: only while stock.displays is on top. Today the Labels page REPLACES the wall (DisplayRegistrationView
//    draws LabelPrintView instead of the wall), so the wall's reads stop while labels are open, and the wall starts
//    afresh when the person comes back. The same here.
//  - Display Records: only for actorRole "admin" (StockView.jsx line 128: the tab is drawn only for isAdmin).
//  - the label queue: kept while a batch is printing, so the answer is not lost.
import React, { useEffect } from "react";
import { useDisplayWallEngine } from "../../components/stock/DisplayRegistrationView.engine.jsx";
import { useDisplayRecordsEngine } from "../../components/stock/DisplayRecordsTab.engine.jsx";
import { useLabelPrintEngine } from "../../components/LabelPrintView.engine.jsx";
import { createHost } from "../engine";
import { useNav } from "../nav";
import { mayWrite } from "../packages/P14-displays.js";

const topKey = (nav) => { const s = nav.stacks[nav.tab] || []; return s[s.length - 1]?.key || ""; };

// The same four props App.jsx gives the old screen: products, orders, ordersScope={myShop}, myShop (line 17364).
// The order list is what stops a second request for the same display.
const wall = createHost(({ app, onExit }) => useDisplayWallEngine({ products: app.products, orders: app.orders, ordersScope: app.myShop, onExit, onOpenLabels: undefined }));
// Opening the wall SENDS the device outbox (engine lines 321-327: setOutboxSender kicks any unsent register/close).
// That send sits inside the lifted hook, so while "outboxSend" has not passed, the wall engine is not mounted at all.
export function WallHost(props) { const nav = useNav(); return topKey(nav) === "stock.displays" && mayWrite("outboxSend") ? <wall.Host {...props} /> : null; }
export const useWall = wall.use;

// StockView.jsx: actorRole = isSuperAdmin ? "admin" : permRecord.stockRole, which is app.stockRole (engine/root.jsx line 63).
const records = createHost(({ app }) => useDisplayRecordsEngine({ products: app.products, isAdmin: app.stockRole === "admin", mode: "records" }));
export function RecordsHost(props) { return props.app?.stockRole === "admin" ? <records.Host {...props} /> : null; }
export const useRecords = records.use;

const labels = createHost(({ app, onExit, onHeld }) => {
  const v = useLabelPrintEngine({ products: app.products, onExit, myShop: app.myShop });
  useEffect(() => { onHeld(!!v.busy); }, [v.busy, onHeld]);
  return v;
});
export const LabelsHost = labels.Host, useLabels = labels.use;
