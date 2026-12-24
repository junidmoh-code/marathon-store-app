// ─── ENGINE of MovementHistory.jsx ───
// Moved out of MovementHistory.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useMovementHistoryEngine: one product's movement ledger, with who did each
import { useState, useMemo, useEffect } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../../firebase";
import { useMovements } from "./useStock";
import { searchProducts } from "../../utils/productSearch";

/*@lift core1*/

// uid → display name map from /users, so the ledger shows WHO did each entry
// (not a raw uid). Admin-readable; small node, read once and kept live.
function useUserNames() {
  const [map, setMap] = useState({});
  useEffect(() => {
    const off = onValue(ref(database, "users"), (snap) => {
      const v = snap.val() || {}, m = {};
      for (const uid of Object.keys(v)) {
        const u = v[uid] || {};
        m[uid] = u.displayName || u.username || u.name || uid.slice(0, 6);   // no email — avoid PII in the ledger
      }
      setMap(m);
    }, () => {});
    return () => off();
  }, []);
  return map;
}/*@end core1*/

export {
  useUserNames,
};

export function useMovementHistoryEngine({ products, registry }) {/*@lift useMovementHistoryEngine*/
  const [productId, setProductId] = useState("");
  const [q, setQ] = useState("");
  const movements = useMovements(productId || undefined);
  const product = useMemo(() => products.find(p => p.id === productId), [products, productId]);
  const userNames = useUserNames();
  const actorOf = (m) => {
    const name = m.actor ? userNames[m.actor] : null;
    return name || m.actorRole || (m.actor ? m.actor.slice(0, 6) : "—");
  };

  // Forgiving search: fuzzy name + barcode/sku/per-size codes (see productSearch.js).
  const matches = useMemo(() => searchProducts(products, q, { limit: 40 }), [products, q]);/*@end useMovementHistoryEngine*/
  return {
    productId, setProductId, q, setQ, movements, product, userNames, actorOf, matches,
  };
}
