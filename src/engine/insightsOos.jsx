// ─── ENGINE: Insights report: Out of Stock ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useMemo } from "react";
import { oosEventsForPeriod } from "../utils/insights";

export function useInsightOosEngine({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, category = "both" }) {/*@lift useInsightOosEngine*/
  // OOS count for EVERY period (incl. today) reads the immutable insights_log
  // (action==="out_of_stock") within [filterStart, filterEnd).
  //
  // This replaces a former today-only branch that derived from LIVE orders
  // filtered by *current* status===OUT_OF_STOCK. That undercounted today: the
  // 8-min TV auto-collect sweep flips OOS→collected, so most of the day's OOS
  // orders had already left OUT_OF_STOCK and dropped out of the count (e.g. 60
  // events → 1 shown). insights_log records every OOS transition (sneaker AND
  // clothing — clothing OOS is logged with action "out_of_stock" by
  // setClothingRefillStatus), so today now matches the historical days exactly.
  // dedupe-by-orderNumber (a flapped order counts once) + exclude returned
  // orderNumbers (if ultimately returned, its OOS transitions don't count —
  // same rule as Net Sales).
  const oosLog = useMemo(
    () => oosEventsForPeriod({ log, returnsLog, filterStart, filterEnd, category }),
    [log, returnsLog, filterStart, filterEnd, category]
  );
  const [openProduct, setOpenProduct] = useState(null);

  // Group OOS events by product, then by size
  const byProductData = useMemo(() => {
    const map = {};
    oosLog.forEach(e => {
      const name = e.productName || "Unknown";
      if (!map[name]) map[name] = { name, total: 0, sizes: {} };
      map[name].total += 1;
      const sz = e.size || "—";
      map[name].sizes[sz] = (map[name].sizes[sz] || 0) + 1;
    });
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [oosLog]);

  const totalOOS = oosLog.length;/*@end useInsightOosEngine*/
  return {
    oosLog, openProduct, setOpenProduct, byProductData, totalOOS,
  };
}
