// ─── ENGINE: which refill lists of Source this person sees, and which one is open (stops before the sale log, which the junid-approved guard watches) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useMemo } from "react";
import { useMySections } from "../utils/useMySections";
import { sourceTabsFor } from "../utils/sectionRouting";
import {
  usePersistedTab,
} from "./core";

export function useSourceEngine({ onExit, orders, returnsLog, products }) {/*@lift useSourceEngine*/
  const [rawTab, setTab] = usePersistedTab("source", "hub1refill");
  // A device may carry a persisted tab key that no longer exists (today /
  // history / onhold, removed 2026-08-08) — normalise it once so both layouts
  // and the content switch agree instead of rendering an empty pane.
  // SECTIONS. Central supplies both sections, so Source gets a lane for every
  // hub and shop in the network registry — the four tabs above for Section 2,
  // unchanged, then Section 1's (Hub 3, Concrete Stockroom, Pine, Concrete) —
  // limited to the sections this viewer may work in. `sectionTabs` are the
  // registry-added ones, keyed "loc:{id}": each mounts the same RefillQueue
  // with dest = that location and no sale rows. Nothing AUTOMATIC fills them
  // while the location is not live; a person can still work a row by hand.
  const { canSee: canSeeSrc, registry: srcNet } = useMySections();
  const sourceTabs = useMemo(() => sourceTabsFor(srcNet, canSeeSrc), [srcNet, canSeeSrc]);
  const viewTabs = useMemo(() => sourceTabs.map((t) => [t.key, t.label]), [sourceTabs]);
  const sectionTabLoc = useMemo(
    () => Object.fromEntries(sourceTabs.filter((t) => t.key.startsWith("loc:")).map((t) => [t.key, t.loc])), [sourceTabs]);
  const sectionShopLocs = useMemo(
    () => new Set(sourceTabs.filter((t) => t.key.startsWith("loc:") && t.kind === "shop").map((t) => t.loc)), [sourceTabs]);
  const tab = viewTabs.some(([k]) => k === rawTab) ? rawTab : viewTabs[0][0];/*@end useSourceEngine*/
  return {
    rawTab, setTab, canSeeSrc, srcNet, sourceTabs, viewTabs, sectionTabLoc, sectionShopLocs, tab,
  };
}
