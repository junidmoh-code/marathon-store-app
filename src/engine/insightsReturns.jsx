// ─── ENGINE: Insights report: Returns ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useMemo } from "react";
import { inferProductType } from "../utils/insights";
import {
  groupCount,
} from "./core";

export function useInsightReturnsEngine({ returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, category = "both" }) {/*@lift useInsightReturnsEngine*/
  const filtered = useMemo(() => {
    const catMatch = (r) => category === "both" || inferProductType(r) === category;
    return returnsLog.filter(r => (r.timestamp||"") >= filterStart && (r.timestamp||"") < filterEnd && catMatch(r));
  }, [returnsLog, filterStart, filterEnd, category]);
  const byProduct = useMemo(() => groupCount(filtered, r => r.productName || "Unknown"),  [filtered]);/*@end useInsightReturnsEngine*/
  return {
    filtered, byProduct,
  };
}
