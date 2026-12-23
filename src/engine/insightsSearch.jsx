// ─── ENGINE: Insights report: Product Search ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useMemo } from "react";
import { formatSize } from "../utils/sizeLabel";
import { inferProductType } from "../utils/insights";
import {
  groupCount,
} from "./core";

export function useInsightSearchEngine({ log, productPhotoMap, filterStart, filterEnd, category = "both" }) {/*@lift useInsightSearchEngine*/
  const [query,  setQuery]  = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const catMatch = (e) => category === "both" || inferProductType(e) === category;
    return log.filter(e =>
      e.timestamp >= filterStart && e.timestamp < filterEnd &&
      catMatch(e) &&
      (q==="" || (e.productName||"").toLowerCase().includes(q))
    );
  }, [log, query, filterStart, filterEnd, category]);

  const placedFiltered  = useMemo(() => filtered.filter(e=>e.action==="placed"), [filtered]);
  const productCounts   = useMemo(() => groupCount(placedFiltered, e=>e.productName), [placedFiltered]);
  const sizeCounts      = useMemo(() => groupCount(placedFiltered, e=>`Size ${formatSize(e.size)}`), [placedFiltered]);/*@end useInsightSearchEngine*/
  return {
    query, setQuery, filtered, placedFiltered, productCounts, sizeCounts,
  };
}
