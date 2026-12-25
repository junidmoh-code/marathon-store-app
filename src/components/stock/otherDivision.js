// "AVAILABLE AT CONCRETE / MARATHON" (Junid, 25 Dec 2026). When a size is out where the person
// is standing, does the OTHER division hold that same product in that same size?
//
// DISPLAY ONLY. It orders, transfers, reserves and requests nothing, and no gate reads it.
// The divisions, and which shops and hubs belong to each, come from the network registry
// (sections 1 and 2). Central belongs to neither division, so it is never counted.
// On hand is the same number the size tiles show for a location: the /stock cell, floored at 0.
//
// COST: one small cell per location (three or four), read once with get(). No listener.
// Pure module: the reader is handed in, so it tests without firebase.
import { sectionOf, sectionName, listLocations } from "../../utils/networkRegistry";
import { stockCellPath } from "../../utils/sizeKey";
import { availableUnits } from "./availabilityCore";

/** The other division as this shop sees it, or null when the shop has no division. */
export function otherDivisionOf(network, shop) {
  const mine = sectionOf(network, shop);
  if (mine !== 1 && mine !== 2) return null;
  const n = mine === 1 ? 2 : 1;
  const locations = listLocations(network, { section: n }).filter((l) => l.type === "store" || l.type === "hub");
  return { n, name: sectionName(network, n), locations: locations.map((l) => ({ id: l.id, name: l.name })) };
}

/** { total, places: [{ id, name, qty }] } for one product and size. `readCell(path)` answers the
 *  cell's value. One location failing drops that location only: it is never shown as a guess. */
export async function readOtherDivision(division, productId, size, readCell) {
  if (!division || !productId || !size) return { total: 0, places: [] };
  const got = await Promise.all(division.locations.map(async (l) => {
    try {
      const cell = await readCell(stockCellPath(l.id, productId, size));
      return { ...l, qty: availableUnits(cell?.qty) };
    } catch { return { ...l, qty: 0 }; }
  }));
  const places = got.filter((l) => l.qty > 0);
  return { total: places.reduce((n, l) => n + l.qty, 0), places };
}
