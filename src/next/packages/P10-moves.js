// P10-moves: In Transit, Excess Stock, Shipment Release, Movement History, Shelf Checks (S145C-STOCKMOVE).
// Every read and write is today's: the lifted engines (InTransit, MoveExcess, MovementHistory, ShelfChecksPanel
// .engine.jsx) and the exported stock-hold store. Hosts keep the listeners alive only while the screen is open.
import { screen } from "../lazy";

export default {
  screens: {
    "stock.transit": screen(() => import("../screens/P10-moves-transit.jsx"), "InTransitScreen"),
    "stock.excess": screen(() => import("../screens/P10-moves-excess.jsx"), "ExcessScreen"),
    "stock.shipment": screen(() => import("../screens/P10-moves-shipment.jsx"), "ShipmentScreen"),
    "stock.movements": screen(() => import("../screens/P10-moves-movements.jsx"), "MovementsScreen"),
    "stock.shelfchecks": screen(() => import("../screens/P10-moves.jsx"), "ShelfChecksScreen"),
  },
  more: {
    "stock.shelfchecks": { title: "Shelf Checks", job: "Look on the shelf for website orders.", card: "source", role: "source" },
  },
  hosts: [
    { for: /^stock\.transit$/, Host: screen(() => import("../hosts/P10-moves.jsx"), "TransitHost") },
    { for: /^stock\.excess$/, Host: screen(() => import("../hosts/P10-moves.jsx"), "ExcessHost") },
    { for: /^stock\.movements$/, Host: screen(() => import("../hosts/P10-moves.jsx"), "MovementsHost") },
    // Central's website-orders list. The row P07 puts at the top of Restock runs its own copy only while it is
    // the screen in front (screens/P10-moves.jsx ShelfChecksRow), so P07's own host is not shared.
    { for: /^stock\.shelfchecks$/, Host: screen(() => import("../hosts/P10-moves.jsx"), "ShelfHost") },
  ],
};
