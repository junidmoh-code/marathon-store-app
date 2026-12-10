import { useEffect, useState } from "react";
import { ref, get } from "firebase/database";
import { database } from "../../firebase";

export const POPULAR_PATH = "insights_rollup/popularSneakers";

/** ONE small read (about 1.5 KB) per opening of the screen, no listener: the
 *  list changes once a week. A failed read just means no row. */
export function usePopularSneakers() {
  const [items, setItems] = useState(null);
  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => get(ref(database, `${POPULAR_PATH}/items`)))
      .then((snap) => { if (alive && snap?.exists()) setItems(snap.val()); })
      .catch((err) => console.warn("popular sneakers not loaded:", err?.message || err));
    return () => { alive = false; };
  }, []);
  return items;
}
