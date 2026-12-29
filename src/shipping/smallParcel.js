// ── THE SMALL PARCEL — what EVERY Courier Guy booking declares ──────────────
// Junid, 29 Dec 2026, STANDING RULE, replacing "declare the real box size" (21 Nov 2026): "every Courier Guy booking
// declares a SMALL parcel (the one-shoebox size and weight), whatever the item count. Courier Guy measures at collection
// and bills on what they collect. A booking must NEVER fail or wait because 'no standard box fits' or because of estimated
// size or weight. Still one parcel per order on the booking."
//
// The size and weight are /config/shipping/locker/parcel (34 × 23 × 13 cm, 1.5 kg). estimateParcel.js still works out how
// the goods really pack: the packing screen shows it and a booking keeps it beside the declaration (`estimated`), but it
// never decides what is declared, quoted or booked, and never stops a booking.
import { chooseLocker, estimateParcel } from "./estimateParcel.js";

const pos = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback);
const finiteOrNull = (n) => (n != null && Number.isFinite(Number(n)) ? Number(n) : null);
const round2 = (n) => Math.round(n * 100) / 100;

/** The one parcel every booking declares. Pure. */
export function oneShoe(cfg) {
  const p = cfg?.locker?.parcel ?? {};
  return { kind: "oneShoe", lengthCm: pos(p.lengthCm, 34), widthCm: pos(p.widthCm, 23), heightCm: pos(p.heightCm, 13), actualKg: pos(p.kg, 1.5) };
}

/**
 * The small parcel for an order's lines, in estimateParcel's shape, for the planners. Pure.
 * An order with no units still throws (nothing to ship). An estimate that cannot be worked out never does: it is only
 * kept as `estimated` (what the goods were worked out to be).
 * No ruleVersion ever goes with it: a fixed declaration must not teach the parcel table (reconcile.mjs).
 */
export function smallParcel(cfg, lines) {
  const units = (lines ?? []).reduce((t, l) => t + Math.max(0, Math.floor(Number(l?.qty ?? l?.quantity ?? 1)) || 0), 0);
  if (!units) throw new Error("smallParcel: the order has no units to ship");
  let estimate = null;
  try { estimate = estimateParcel(lines, cfg); } catch { /* the declaration does not depend on it */ }
  const shoe = oneShoe(cfg);
  const volumetricKg = round2((shoe.lengthCm * shoe.widthCm * shoe.heightCm) / pos(cfg?.volumetricDivisor, 4000));
  const chargeableKg = Math.max(shoe.actualKg, volumetricKg);
  const locker = chooseLocker([shoe.lengthCm, shoe.widthCm, shoe.heightCm], shoe.actualKg, cfg?.dropBox);
  return {
    declaredAs: "one_shoe",
    parcels: [{ ...shoe, volumetricKg, chargeableKg }],
    parcelCount: 1,
    actualKg: shoe.actualKg,
    chargeableKg,
    dropBoxEligible: !!locker,
    lockerSize: locker ? locker.size : null,
    estimated: (estimate?.parcels ?? []).map((p) => ({ kind: p.kind ?? null, lengthCm: finiteOrNull(p.lengthCm), widthCm: finiteOrNull(p.widthCm), heightCm: finiteOrNull(p.heightCm), actualKg: finiteOrNull(p.actualKg), pairs: Number(p.pairs) || 0 })),
  };
}
