// S115-RESERVED: the size sheet nets reservations, not only checkout.
//
// A unit held for a website order (online_reservations) or another shop
// customer order (customer_order_holds) can never fill a new order. Checkout
// already refuses it (orderSubmitGuard); this module lets the GRID see the same
// units so a fully reserved size reads ✕ instead of failing at "Place order".
//
// ONE ARITHMETIC: reservedUnitsAt (orderSubmitGuard) counts the units per hub;
// the merge below applies the same rule as findSubmitShortfall —
//   spoken-for = held + max(promised, readyHeld)   (never held + promised + readyHeld)
// so a ready store order that is both a hold row and a ready promise counts once.
import { reservedUnitsAt, reservedHoldersPhrase } from "./orderSubmitGuard";
import { promisedKey } from "./availabilityCore";

// cells: { "{pid}/{sizeKey}": { web, store } } as read per size cell.
// Returns { [loc]: { [promisedKey(pid,sizeKey)]: { held, readyHeld, holders } } }
// holding only locs/sizes with at least one reserved unit.
export function reservedByHubFromCells(cells) {
  const out = {};
  for (const [path, cell] of Object.entries(cells || {})) {
    const i = path.indexOf("/");
    if (i < 1) continue;
    const pid = path.slice(0, i), sk = path.slice(i + 1);
    const locs = new Set();
    for (const part of [cell?.web, cell?.store]) {
      for (const row of Object.values(part || {})) {
        for (const l of Object.keys(row?.locs || {})) locs.add(l);
      }
    }
    for (const loc of locs) {
      const r = reservedUnitsAt(cell?.web, cell?.store, loc);
      if (r.held + r.readyHeld <= 0) continue;
      (out[loc] ||= {})[promisedKey(pid, sk)] = r;
    }
  }
  return out;
}

// Base promised map + one hub's reserved map -> a NEW merged map. With nothing
// reserved the base map itself is returned (identity stays stable).
export function mergeReservedPromised(base, reservedForHub) {
  const keys = reservedForHub ? Object.keys(reservedForHub) : [];
  if (!keys.length) return base;
  const merged = { ...(base || {}) };
  for (const k of keys) {
    const r = reservedForHub[k];
    const promised = Math.max(Number(base?.[k]) || 0, 0);
    merged[k] = (Number(r.held) || 0) + Math.max(promised, Number(r.readyHeld) || 0);
  }
  return merged;
}

// The note/caption facts for one hub cell: null when nothing is reserved there.
// `booked` is the cell's on-hand quantity; `allHeld` = every unit is reserved.
export function reservedCellInfo(reservedForHub, pid, size, booked = 0) {
  const r = reservedForHub?.[promisedKey(pid, size)];
  if (!r) return null;
  const units = (Number(r.held) || 0) + (Number(r.readyHeld) || 0);
  if (units <= 0) return null;
  const b = Math.max(Number(booked) || 0, 0);
  return { units, holders: r.holders || [], allHeld: b > 0 && units >= b };
}

// "Size 4 at Hub 1 is reserved for website order #3678 since 18 Dec 07:31 — it can't be used for a new order."
export function reservedSizeNote(sizeLabel, hubLabel, holders) {
  const who = reservedHoldersPhrase(holders);
  return `Size ${sizeLabel} at ${hubLabel} is reserved for ${who || "another customer order"} — it can't be used for a new order.`;
}
