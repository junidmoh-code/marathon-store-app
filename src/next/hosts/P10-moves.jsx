// P10-moves hosts: each runs one lifted engine, word for word today's, only while its screen is open.
import React, { useEffect, useState } from "react";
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
// Opening the list is a write (S145-REDESIGN: webShelfList also drops out-of-date checks on the server), under the
// one switch's key "shelfChecksOpen". Decided once per mount, so the hooks never change order: while it is off
// the engine is not mounted at all, so there is no webShelfList call and no timer.
const shelfPASSED = {};
export const mayOpenShelf = () => writeSwitch(shelfPASSED)("shelfChecksOpen");
const shelfOn = createHost(() => {
  const v = useShelfChecksEngine(SHELF_PROPS);
  return v?.engineReady === true ? v : { engineReady: false };
});
const shelfOff = createHost(() => OFF);
const OFF = { engineReady: false, gated: true };
export function ShelfHost(props) {
  const [on] = useState(mayOpenShelf);
  return on ? <shelfOn.Host {...props} /> : <shelfOff.Host {...props} />;
}
export const useShelf = () => { const a = shelfOn.use(), b = shelfOff.use(); return a ?? b ?? null; };
