// P10-moves: In Transit, Excess Stock, Shipment Release, Movement History, Shelf Checks (S145C-STOCKMOVE).
// Every read and write is today's: the lifted engines (InTransit, MoveExcess, MovementHistory, ShelfChecksPanel
// .engine.jsx) and the exported stock-hold store. Hosts keep the listeners alive only while the screen is open.
import { screen } from "../lazy";

export default {
  screens: {
    "stock.transit": screen(() => import("../screens/P10-moves-transit.jsx"), "InTransitScreen"),
    "stock.excess": screen(() => import("../screens/P10-moves-excess.jsx"), "ExcessScreen"),
    "stock.excess.central": screen(() => import("../screens/P10-moves-excess-central.jsx"), "ExcessCentralScreen"),
    "stock.shipment": screen(() => import("../screens/P10-moves-shipment.jsx"), "ShipmentScreen"),
    "stock.movements": screen(() => import("../screens/P10-moves-movements.jsx"), "MovementsScreen"),
    "stock.shelfchecks": screen(() => import("../screens/P10-moves.jsx"), "ShelfChecksScreen"),
  },
  more: {
    "stock.shelfchecks": { title: "Shelf Checks", job: "Look on the shelf for website orders.", card: "source", role: "source" },
    // Not in PACKAGES.md: Excess to Central is opened from Inventory Health today, by everyone who opens Health
    // (HealthView.jsx 932), not only by stock admins, so it cannot live inside stock.excess (card stock_admin).
    // tab "excess": a saved tabState:health of "excess" opens it straight (links.js screenForRole); HealthView keeps
    // no saved tab, so the old app is not changed by it. The writes jobs open both apps this way.
    "stock.excess.central": { title: "Excess to Central", job: "Send hub stock above target back to Central.", card: "health", role: "health", tab: "excess" },
  },
  hosts: [
    { for: /^stock\.transit$/, Host: screen(() => import("../hosts/P10-moves.jsx"), "TransitHost") },
    { for: /^stock\.excess$/, Host: screen(() => import("../hosts/P10-moves.jsx"), "ExcessHost") },
    { for: /^stock\.excess\.central$/, Host: screen(() => import("../hosts/P10-moves.jsx"), "ExcessCentralHost") },
    { for: /^stock\.movements$/, Host: screen(() => import("../hosts/P10-moves.jsx"), "MovementsHost") },
    // Central's website-orders list. The row P07 puts at the top of Restock runs its own copy only while it is
    // the screen in front (screens/P10-moves.jsx ShelfChecksRow), so P07's own host is not shared.
    { for: /^stock\.shelfchecks$/, Host: screen(() => import("../hosts/P10-moves.jsx"), "ShelfHost") },
  ],
};
