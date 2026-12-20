// What the assistant's phone grid says when it has no cards (Junid, 20 Dec 2026).
// "No products match your search." is for a person who typed or picked
// something. While the catalogue is still arriving it says so, and when the
// catalogue is slow it says it is trying again — never "no match" for an
// untouched screen.
import { useEffect, useState } from "react";

export const NOTE_LOADING = "Loading products…";
export const NOTE_RETRYING = "Still loading the products — the connection looks slow. Reconnecting…";
export const SLOW_AFTER_MS = 20000;

export function assistantEmptyText({ poolEmpty, slow, stockLoading, splitOn, searchTyped, wantsClothing }) {
  if (poolEmpty) return slow ? NOTE_RETRYING : NOTE_LOADING;
  if (stockLoading) return "Checking stock…";
  if (splitOn) return "No products match this search.";
  if (searchTyped) return "No products match your search.";
  return wantsClothing ? "No clothing products yet. Add one from Admin." : "No products to show for this store yet.";
}

export function AssistantEmptyNote({ poolEmpty, stockLoading, splitOn, searchTyped, wantsClothing }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!poolEmpty) { setSlow(false); return undefined; }
    const t = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [poolEmpty]);
  return assistantEmptyText({ poolEmpty, slow, stockLoading, splitOn, searchTyped, wantsClothing });
}
