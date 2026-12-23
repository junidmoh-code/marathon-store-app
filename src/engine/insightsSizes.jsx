// ─── ENGINE: Insights report: Size Popularity ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useMemo } from "react";
import { inferProductType, dedupeByOrderNumber } from "../utils/insights";
import { compareSizes } from "../utils/sizeRuns";
import {
  groupCount,
} from "./core";

export function useInsightSizesEngine({ log, filterStart, filterEnd, filterLabel, category = "both" }) {/*@lift useInsightSizesEngine*/
  const [catFilter, setCat] = useState("all");
  const catMatch = (e) => category === "both" || inferProductType(e) === category;

  // Demand histogram, NOT fulfilment. Counts `action === "placed"` events
  // (one per cart line at checkout). A subsequent return doesn't erase the
  // customer's expressed intent, so we deliberately do not exclude returned
  // orderNumbers here — but we DO dedupe by orderNumber so a duplicate
  // `placed` write (rare but possible) doesn't inflate the histogram.
  const placed = useMemo(
    () => {
      const raw = log.filter(e => e.action === "placed" && e.timestamp >= filterStart && e.timestamp < filterEnd && e.size && catMatch(e));
      return dedupeByOrderNumber(raw);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [log, filterStart, filterEnd, category]
  );
  const cats   = useMemo(() => ["all", ...new Set(placed.map(e => e.productCategory).filter(Boolean))], [placed]);
  const subset = useMemo(() => catFilter === "all" ? placed : placed.filter(e => e.productCategory === catFilter), [placed, catFilter]);

  // Split by productType so each chart bucketizes only its own size system.
  const sneakerSizes = useMemo(() => {
    const grouped = groupCount(subset.filter(e => inferProductType(e) === "sneaker"), e => e.size);
    return grouped.sort((a, b) => parseFloat(a.label) - parseFloat(b.label));
  }, [subset]);
  const clothingSizes = useMemo(() => {
    const grouped = groupCount(subset.filter(e => inferProductType(e) === "clothing"), e => e.size);
    // compareSizes, not CLOTHING_SIZES.indexOf: a size added later in the
    // Taxonomy tab (5XL, …) sorts into place instead of jumping to the front
    // on indexOf's -1.
    return grouped.sort((a, b) => compareSizes(a.label, b.label));
  }, [subset]);

  const showSneaker  = (category === "sneaker"  || category === "both") && sneakerSizes.length > 0;
  const showClothing = (category === "clothing" || category === "both") && clothingSizes.length > 0;/*@end useInsightSizesEngine*/
  return {
    catFilter, setCat, catMatch, placed, cats, subset, sneakerSizes, clothingSizes, showSneaker, showClothing,
  };
}
