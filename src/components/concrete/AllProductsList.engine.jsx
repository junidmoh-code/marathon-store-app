// ─── ENGINE of AllProductsList.jsx ───
// Moved out of AllProductsList.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useAllProductsEngine: All products: filters, selection, add to or remove from Concrete
import { useMemo, useState } from "react";
import { labelNumberFirst, productMatchesQuery } from "../../utils/productSearch";
import { topCategory, TOP_CATEGORIES, UNCATEGORIZED_TOP } from "../../utils/productCategory";
import { isOnConcrete } from "../../utils/concreteListing";
import { markProducts } from "./concreteStore";

/*@lift core1*/

export const PAGE = 60;

/** PURE: the filtered list, newest first. */
export function filterProducts(products, { q = "", category = "all", concrete = "all" } = {}) {
  const query = q.trim();
  return labelNumberFirst((products || [])
    .filter((p) => p && p.id)
    .filter((p) => category === "all" || topCategory(p) === category)
    .filter((p) => concrete === "all" || (concrete === "on" ? isOnConcrete(p) : !isOnConcrete(p)))
    .filter((p) => !query || productMatchesQuery(p, query))
    .sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)), query);
}/*@end core1*/

export function useAllProductsEngine({ products, ProductPhoto, canVerify, liveOnConcrete }) {/*@lift useAllProductsEngine*/
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [concrete, setConcrete] = useState("all");
  const [shown, setShown] = useState(PAGE);
  const [selected, setSelected] = useState(() => new Set());
  const [confirm, setConfirm] = useState(null); // { on, ids }
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const list = useMemo(() => filterProducts(products, { q, category, concrete }), [products, q, category, concrete]);
  const page = list.slice(0, shown);
  const cats = useMemo(() => ["all", ...TOP_CATEGORIES, UNCATEGORIZED_TOP], []);

  const toggleSel = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const run = async (ids, on) => {
    if (!canVerify) return;
    setBusy(true); setMsg(null);
    const r = await markProducts(ids, on, { verify: canVerify, liveOnConcrete });
    setBusy(false); setConfirm(null);
    if (r.ok) { setSelected(new Set()); setMsg({ ok: true, text: `${r.count} product${r.count === 1 ? "" : "s"} ${on ? "made Concrete-only" : "returned to Marathon"}.` }); }
    else setMsg({ ok: false, text: `${r.count ? `${r.count} saved, then: ` : ""}${r.message}` });
  };/*@end useAllProductsEngine*/
  return {
    q, setQ, category, setCategory, concrete, setConcrete, shown, setShown, selected, setSelected, confirm, setConfirm, busy, setBusy, msg, setMsg, list,
    page, cats, toggleSel, run,
  };
}
