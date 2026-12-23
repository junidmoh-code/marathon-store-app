// ─── ENGINE of TodayView.jsx ───
// Moved out of TodayView.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useTodayViewEngine: the Today feed split into its sections, and the open check
import { useMemo, useState } from "react";
import { deriveFeed, isOnlinePick } from "./feedModel";
import { styleCodeProgressForFootwear } from "../../utils/styleCodeCapture";


export function useTodayViewEngine({ store, active, activeItems, completedItems, ready, error, products }) {/*@lift useTodayViewEngine*/
  const feed = useMemo(() => deriveFeed(activeItems, completedItems), [activeItems, completedItems]);
  // Website rows live in their own strip at the top; the grid is display checks only.
  const websiteRows = useMemo(() => feed.outstanding.filter(isOnlinePick), [feed]);
  const gridRows = useMemo(() => feed.outstanding.filter((c) => !isOnlinePick(c)), [feed]);
  // The check whose confirm sheet is open (PR 7). Null = no sheet.
  const [sheetCheck, setSheetCheck] = useState(null);
  // Backfill progress, shown where the work happens so it has a finish line
  // rather than being an open-ended chore. Memoised off the products array the
  // module is already given — this adds no read.
  const codeProgress = useMemo(() => styleCodeProgressForFootwear(products), [products]);/*@end useTodayViewEngine*/
  return {
    feed, websiteRows, gridRows, sheetCheck, setSheetCheck, codeProgress,
  };
}
