// ─── THE ONE TYPED ORDER, READ LIVE (S130; shop-pinned accounts S148) ────────
// An account pinned to a shop (users/{uid}/destShop) is refused
// `orders/{key}` by the /orders rule. It IS allowed its own shop's query, and
// bounding that query to one key on both ends answers with that row only, and
// only when the row's destShop is this shop (rtdbAdapter.js
// scopedRowConstraints, already used by the orders gap reader). No rule or index
// change. An account with no shop keeps the direct single-key read.
import { ref, get, query } from "firebase/database";
import { scopedRowConstraints } from "../offline/rtdbAdapter.js";

/** The order under `key`, or null. A refused or failed read rejects. */
export function readTypedOrder(database, key, shop = null) {
  if (!shop) return get(ref(database, `orders/${key}`)).then((snap) => snap.val());
  return get(query(ref(database, "orders"), ...scopedRowConstraints("destShop", shop, key)))
    .then((snap) => {
      const row = snap.child(key).val();
      return row && row.destShop === shop ? row : null;
    });
}

/** Records read live that this screen may show: a shop's screen, its own only. */
export function liveReadForShop(live, shop = null) {
  if (!shop || !live?.size) return live;
  return new Map([...live].filter(([, o]) => o?.destShop === shop));
}
