// ─── ENGINE: the clothing refill list: open and history, the shop filter, the list that does not move under the finger ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useMemo } from "react";
import { usePaneShown } from "../components/shared/KeepAlivePanes.jsx";
import { useStableList } from "../components/shared/useStableList";

export function useClothingRefillsEngine({ activeBatches, completedBatches, onFulfill, onUndo, hubCells, hubLabel, canFulfil, onViewPhoto, products, focusOrderKey = null, shops = ["marathon-pe", "trophy"] }) {/*@lift useClothingRefillsEngine*/
  // Accordion — one request expanded at a time so the whole queue stays scannable.
  const [openKey, setOpenKey] = useState(null);
  // Open = the working queue (only unresolved requests); History = resolved ones
  // (24h window upstream). Resolved requests LEAVE the main page entirely.
  const [view, setView] = useState("open");
  // Store filter — PE and Trophy requests are separate cards (grouping key
  // includes destShop) and this filter lets staff work ONE store's pile at a
  // time, so pickers always know exactly which store they're fulfilling.
  const [storeFilter, setStoreFilter] = useState("all");
  const forStore = (arr) => storeFilter === "all" ? arr : arr.filter(b => (b.destShop || "") === storeFilter);
  const storeCount = (arr, s) => arr.filter(b => (b.destShop || "") === s).length;
  const shownActive = forStore(activeBatches);
  const shownCompleted = forStore(completedBatches);
  // THE OPEN LIST DOES NOT MOVE UNDER THE FINGER (Junid, 6 Dec 2026). The order is frozen while the list is
  // open; a card that leaves it (Send, Reject — or resolved elsewhere) stays in its place, greyed, with what
  // happened ("Sent ✓", "Out of stock ✓") and the History card's own Undo, until the tab, the store or the
  // Open/History switch is changed, or Refresh is tapped. A card that would land ABOVE the ones shown waits
  // behind the floating "N new, tap to show" bar (shared/useStableList.js). Presentation only.
  // (Recomputed from the props it is built from — shownActive is a new array every render.)
  const sortedActive = useMemo(
    () => [...(storeFilter === "all" ? activeBatches : activeBatches.filter(b => (b.destShop || "") === storeFilter))]
      .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || ""))),
    [activeBatches, storeFilter]);
  // Shown in a kept-alive pane and then hidden (KeepAlivePanes) = he left: the frozen order starts again.
  const crPaneShown = usePaneShown();
  const crList = useStableList(view === "open" ? sortedActive : [], { getKey: (b) => b.batchKey, resetKey: `${hubLabel}|${storeFilter}|${view}|${crPaneShown ? "shown" : "hidden"}` });
  // A line's History record, by the line's own order id + request date (order ids are a daily counter).
  const resolvedByLine = useMemo(() => {
    const m = new Map();
    for (const b of completedBatches || []) for (const it of b.items || []) m.set(`${it.orderId}|${it.createdAt || b.createdAt}`, b);
    return m;
  }, [completedBatches]);
  const leftAs = (batch) => {
    const recs = [...new Set((batch.items || []).map((it) => resolvedByLine.get(`${it.orderId}|${it.createdAt || batch.createdAt}`)).filter(Boolean))];
    if (!recs.length) return { label: null, recs };
    const sts = new Set(recs.map((r) => r.status));
    const label = sts.size === 1 && sts.has("available") ? "Sent ✓" : sts.size === 1 && sts.has("rejected") ? "Out of stock ✓" : "Part sent ✓";
    return { label, recs };
  };
  const fmtTime = (iso) => {
    if (!iso) return "—";
    return new Date(iso).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" });
  };/*@end useClothingRefillsEngine*/
  return {
    openKey, setOpenKey, view, setView, storeFilter, setStoreFilter, forStore, storeCount, shownActive, shownCompleted, sortedActive, crPaneShown,
    crList, resolvedByLine, leftAs, fmtTime,
  };
}
