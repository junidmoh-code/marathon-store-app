// ─── ENGINE of BfSaleStoreList.jsx ───
// Moved out of BfSaleStoreList.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useBfSaleStoreListEngine: the sale re-tag list of each shop
import { useEffect, useState } from "react";

/*@lift core1*/

const price = (p) => (Number.isInteger(Number(p)) ? `R${Number(p)}` : `R${Number(p).toFixed(2)}`);/*@end core1*/

export {
  price,
};

export function useBfSaleStoreListEngine({ api, store = null, onExit }) {/*@lift useBfSaleStoreListEngine*/
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [at, setAt] = useState(store);
  // An alert for another store, tapped while this list is open, moves the list to that store.
  useEffect(() => { setAt(store); }, [store]);
  useEffect(() => {
    let live = true;
    api.storeList().then((d) => { if (live) setData(d); }).catch((e) => { if (live) setError(String((e && e.message) || e)); });
    return () => { live = false; };
  }, [api]);
  const stores = (data && data.stores) || [];
  const shown = stores.find((s) => s.loc === at) || stores[0] || null;/*@end useBfSaleStoreListEngine*/
  return {
    data, setData, error, setError, at, setAt, stores, shown,
  };
}
