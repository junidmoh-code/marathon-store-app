// ─── ENGINE of ConcreteProductsCard.jsx ───
// Moved out of ConcreteProductsCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useConcreteProductsEngine: Concrete Products: filters, the Concrete switch, Undo, brand confirm
import { useEffect, useMemo, useRef, useState } from "react";
import { labelNumberFirst, productMatchesQuery } from "../../utils/productSearch";
import { topCategory, isPriceRecord } from "../../utils/productCategory";
import { effectiveCategoryKey, labelForKey, TAXONOMY_SEED } from "../../utils/productTaxonomy";
import { productIsFootwear } from "../../utils/footwearLine";
import { isConcreteProduct } from "../../utils/concreteListing";
import { inFootwearGroup, isPerfume } from "../stock/missingProductsCore";
import { markConcreteProduct, confirmBrand } from "./concreteStore";

/*@lift core1*/

export const CARD_PAGE = 50;
export const UNDO_MS = 6000;
const NO_SUB = "Unassigned";

/** PURE: is this a clothing product for the card? */
export function isCardClothing(p) {
  if (!p || !p.id || p.mergedInto) return false;
  if (isPriceRecord(p) || isPerfume(p)) return false;
  if (inFootwearGroup(p) || productIsFootwear(p)) return false;
  return true;
}

/** PURE: the subcategory label a row is filtered by. */
export function subcategoryOf(p, registry = TAXONOMY_SEED) {
  const key = effectiveCategoryKey(p);
  if (key) return labelForKey(registry, key) || key;
  return (typeof p?.subcategory === "string" && p.subcategory.trim()) || NO_SUB;
}

/**
 * PURE: the card's list, newest first. `overrides` = { pid: boolean } — the
 * optimistic state of switches tapped but not yet echoed back.
 */
export function cardList(products, { q = "", category = "all", sub = "all", mode = "all", overrides = {}, registry = TAXONOMY_SEED } = {}) {
  const query = q.trim();
  const on = (p) => (p.id in overrides ? overrides[p.id] : isConcreteProduct(p));
  return labelNumberFirst((products || [])
    .filter(isCardClothing)
    .filter((p) => category === "all" || topCategory(p) === category)
    .filter((p) => sub === "all" || subcategoryOf(p, registry) === sub)
    .filter((p) => mode === "all" || (mode === "on" ? on(p) : !on(p)))
    .filter((p) => !query || productMatchesQuery(p, query))
    .sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)), query);
}/*@end core1*/

export {
  NO_SUB,
};

export function useConcreteProductsEngine({ products = [], ProductPhoto = null, registry = TAXONOMY_SEED, liveOnConcrete = null, onExit }) {/*@lift useConcreteProductsEngine*/
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [sub, setSub] = useState("all");
  const [mode, setMode] = useState("all");
  const [shown, setShown] = useState(CARD_PAGE);
  const [overrides, setOverrides] = useState({});   // pid → on (optimistic, until the echo)
  const [busy, setBusy] = useState({});             // pid → true while saving
  const [err, setErr] = useState(null);
  const [toast, setToast] = useState(null);         // { pid, name, on }
  const toastTimer = useRef(null);
  const sentinel = useRef(null);

  const clothing = useMemo(() => (products || []).filter(isCardClothing), [products]);
  const cats = useMemo(() => ["all", ...[...new Set(clothing.map(topCategory))].sort()], [clothing]);
  const subs = useMemo(() => {
    const pool = category === "all" ? clothing : clothing.filter((p) => topCategory(p) === category);
    return ["all", ...[...new Set(pool.map((p) => subcategoryOf(p, registry)))].sort()];
  }, [clothing, category, registry]);
  const list = useMemo(() => cardList(clothing, { q, category, sub, mode, overrides, registry }), [clothing, q, category, sub, mode, overrides, registry]);
  const page = list.slice(0, shown);
  const onCount = useMemo(() => clothing.filter((p) => (p.id in overrides ? overrides[p.id] : isConcreteProduct(p))).length, [clothing, overrides]);

  // Drop an override once the subscription echoes the same value back.
  useEffect(() => {
    setOverrides((o) => {
      let changed = false;
      const n = { ...o };
      for (const p of products || []) if (p?.id in n && isConcreteProduct(p) === n[p.id]) { delete n[p.id]; changed = true; }
      return changed ? n : o;
    });
  }, [products]);

  // Paged loading: the next page mounts as the sentinel scrolls into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setShown((n) => n + CARD_PAGE); }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [list.length, shown]);

  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const resetPage = () => setShown(CARD_PAGE);

  const flip = async (p, next, { fromUndo = false } = {}) => {
    if (busy[p.id]) return;
    setErr(null);
    setOverrides((o) => ({ ...o, [p.id]: next }));
    setBusy((b) => ({ ...b, [p.id]: true }));
    const r = await markConcreteProduct(p.id, next, { liveOnConcrete });
    setBusy((b) => { const n = { ...b }; delete n[p.id]; return n; });
    if (!r.ok) {
      setOverrides((o) => { const n = { ...o }; delete n[p.id]; return n; });
      setErr(`${p.name || p.id}: not saved — ${r.message}`);
      return;
    }
    if (r.warning) setErr(`${p.name || p.id}: ${r.warning}`);
    clearTimeout(toastTimer.current);
    if (fromUndo) {
      setToast(null);
      return;
    }
    setToast({ pid: p.id, name: p.name || p.id, on: next, product: p });
    toastTimer.current = setTimeout(() => setToast(null), UNDO_MS);
  };
  const confirm = async (p) => {
    setBusy((b) => ({ ...b, [p.id]: true }));
    const r = await confirmBrand(p, true, { liveOnConcrete });
    setBusy((b) => { const n = { ...b }; delete n[p.id]; return n; });
    if (!r.ok) setErr(`${p.name || p.id}: brand not confirmed — ${r.message}`);
  };/*@end useConcreteProductsEngine*/
  return {
    q, setQ, category, setCategory, sub, setSub, mode, setMode, shown, setShown, overrides, setOverrides, busy, setBusy, err, setErr, toast, setToast,
    toastTimer, sentinel, clothing, cats, subs, list, page, onCount, resetPage, flip, confirm,
  };
}
