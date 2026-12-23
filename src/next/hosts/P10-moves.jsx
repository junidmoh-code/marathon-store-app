// P10-moves hosts: each runs one lifted engine, word for word today's, only while its screen is open.
import React, { useEffect } from "react";
import { useInTransitEngine } from "../../components/stock/InTransit.engine.jsx";
import { useMoveExcessEngine } from "../../components/stock/MoveExcess.engine.jsx";
import { useMovementHistoryEngine } from "../../components/stock/MovementHistory.engine.jsx";
import { useShelfChecksEngine } from "../../components/online/ShelfChecksPanel.engine.jsx";
import { useLocations } from "../../components/stock/useStock";
import { writeSwitch } from "../writes";
import { useExcessToCentralEngine } from "./P10-moves-excess-central.jsx";
import { createHost } from "../engine";

const NONE = [];
/** Today's stock role for these screens, as StockView works it out: the owner acts as admin. */
export const stockActorRole = (app) => (app?.isSuperAdmin ? "admin" : (app?.permRecord?.stockRole || null));

// In Transit. StockView passes products, registry and actorRole; with none given the engine works out the same
// two itself (its own useLocations and usePermissions run either way), as when Health opens it.
const transit = createHost(({ app, onHeld }) => {
  const v = useInTransitEngine({ products: app.products || NONE });
  const busy = v.busyId != null || v.switching;
  useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return v;
});
export const TransitHost = transit.Host, useTransit = transit.use;

// Move Excess: StockView mounts it only for actorRole "admin", and so does this.
const excess = createHost(({ app, onHeld }) => {
  const v = useMoveExcessEngine({ products: app.products || NONE, actorRole: stockActorRole(app) });
  const busy = v.busy !== false;
  useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return v;
});
export function ExcessHost(props) { return stockActorRole(props.app) === "admin" ? <excess.Host {...props} /> : null; }
export const useExcess = excess.use;

// Excess to Central: HealthView mounts it with products and the same actorRole (HealthView.jsx 330, 429).
// Its engine is a word-for-word copy of the guarded component (hosts/P10-moves-excess-central.jsx).
const excessCentral = createHost(({ app, onHeld }) => {
  const v = useExcessToCentralEngine({ products: app.products || NONE, actorRole: stockActorRole(app) });
  const busy = !!v.busyKey || !!v.undo;
  useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return v;
});
export const ExcessCentralHost = excessCentral.Host, useExcessCentral = excessCentral.use;

// Movement History: StockView hands it the same registry (useLocations).
const movements = createHost(({ app }) => {
  const registry = useLocations();
  const v = useMovementHistoryEngine({ products: app.products || NONE, registry });
  return { ...v, registry };
});
export const MovementsHost = movements.Host, useMovementsEngine = movements.use;

// Central's website orders: Source mounts <ShelfChecksPanel loc="central" stripOnly /> today.
// The engine stops early (null) until the first list arrives, and when this account may not call it.
export const SHELF_PROPS = { loc: "central", stripOnly: true };
// READY, NOT ON: if S145 decides that opening the list counts as a write (webShelfList also drops out-of-date
// checks on the server), set SHELF_LIST_GATED true. Then no webShelfList call is made, here or in the Restock
// row, until the "shelf-list" key passes; the screen says "Not tested yet". Decided once, when the file loads.
export const SHELF_LIST_GATED = false;
const shelfPASSED = {};
export const shelfListOff = SHELF_LIST_GATED && !writeSwitch(shelfPASSED)("shelf-list");
const shelf = createHost(shelfListOff ? () => ({ engineReady: false, gated: true }) : () => {
  const v = useShelfChecksEngine(SHELF_PROPS);
  return v?.engineReady === true ? v : { engineReady: false };
});
export const ShelfHost = shelf.Host, useShelf = shelf.use;
