// What an empty list says (S89, 17 Dec 2026): its own words only when the copy
// behind it is current. "No orders" on a copy that is hours behind, or could
// not be brought up to date, is what sent Junid to refresh again and again.
import { useEffect, useState } from "react";
import { MIRROR_LEGS } from "./nodes";
import { isLegServing } from "./serving";
import { currentEmptyListState, subscribeFreshness } from "./resumeFreshness";

const anyLegServing = () => MIRROR_LEGS.some((l) => isLegServing(l.name));
export const EMPTY_LOADING = "Loading the latest…";
export const EMPTY_FAILED = "Could not load the latest. Trying again…";

/** `loading` / `failed`: what a LIVE read behind this list knows about itself. */
export function EmptyListText({ children, loading = false, failed = false }) {
  const [state, setState] = useState(() => currentEmptyListState(anyLegServing));
  useEffect(() => {
    const again = () => setState(currentEmptyListState(anyLegServing));
    const off = subscribeFreshness(again);
    const t = setInterval(again, 5000);
    again();
    return () => { off(); clearInterval(t); };
  }, []);
  if (failed || state === "failed") return EMPTY_FAILED;
  if (loading || state === "loading") return EMPTY_LOADING;
  return children;
}
