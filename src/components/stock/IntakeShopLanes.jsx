// ─── S66: NEW STOCK STRAIGHT TO MARATHON PE / TROPHY (Junid, 10 Dec 2026 22:29) ──
// Junid removed the Marathon and Trophy tabs from Central's Source on 5 Dec
// (S27-HUBMOVE): everyday clothing reaches those shops through Hub 2. On 10 Dec
// he changed that for NEW STOCK AT INTAKE: "Marathon or Trophy gets its full
// policy straight from Central", then Concrete or Pine, then Hub 2 takes what
// is left. Those rows (raised by the intake auto-solve, createdFrom.intake)
// need a place on Central's pick list, so this strip shows them above the
// tabs — and ONLY while one is open. No tab comes back; with no intake row
// open nothing renders at all. Each lane is the ordinary RefillQueue for that
// shop (same Fulfil / Out of Stock), limited to the intake rows by RefillQueue requestFilter.
import { useMemo } from "react";
import RefillQueue from "./RefillQueue";
import { useRefillRequests } from "./useStock";
import { sourceQueueLists } from "./firstBatchCore";

export const INTAKE_SHOP_LANES = Object.freeze([
  { loc: "marathon-pe", label: "New stock → Marathon PE" },
  { loc: "trophy", label: "New stock → Trophy" },
]);
const LANE_LOCS = new Set(INTAKE_SHOP_LANES.map((l) => l.loc));

/** An open intake row for one of the two shops, that Source would list. */
export const isIntakeShopRow = (r) => !!r && r.createdFrom?.intake === true && r.createdFrom?.firstBatch === true
  && LANE_LOCS.has(r.requestingLocation) && sourceQueueLists(r, LANE_LOCS);

// `canSee` (useMySections): a lane for a shop outside the viewer's sections is
// never drawn — the same rule as Source's tabs. No predicate → every lane.
export default function IntakeShopLanes({ products, fulfilCtx, canSee = null }) {
  const all = useRefillRequests();
  const counts = useMemo(() => {
    const c = {};
    for (const r of all || []) if (isIntakeShopRow(r)) c[r.requestingLocation] = (c[r.requestingLocation] || 0) + 1;
    return c;
  }, [all]);
  const lanes = INTAKE_SHOP_LANES.filter((l) => counts[l.loc] > 0 && (typeof canSee !== "function" || canSee(l.loc)));
  if (!lanes.length) return null;
  return (
    <div data-intake-shop-lanes style={{ marginBottom: 14 }}>
      {lanes.map((l) => (
        <div key={l.loc} style={{ border: "2px solid rgba(61,220,132,.55)", borderRadius: 16, padding: "10px 10px 2px", marginBottom: 10, background: "rgba(61,220,132,.06)" }}>
          <div style={{ fontWeight: 900, fontSize: 16, color: "#3ddc84", marginBottom: 6 }}>
            {l.label} · {counts[l.loc]}
            <div style={{ fontWeight: 600, fontSize: 12, color: "rgba(255,255,255,.6)" }}>Just saved at Central — send straight to the shop, not via Hub 2.</div>
          </div>
          <RefillQueue products={products} dest={l.loc} listKey="intake" fulfilCtx={fulfilCtx}
            requestFilter={isIntakeShopRow} />
        </div>
      ))}
    </div>
  );
}
