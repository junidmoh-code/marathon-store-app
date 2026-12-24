// ─── BRAND, SORT AND COUNT ON A COMPUTER (S145-REDESIGN, A048) ───────────────
// Today these live inside AssistantDesktop (src/App.jsx: brandOpts, shown), which stays unchanged. The same rules stand
// here; shop-wide.test.jsx reads today's lines and fails when they change there.
import React, { useEffect, useMemo, useState } from "react";
import { unavailableLast } from "../../components/assistant/divisionAvailability";
import { retailPriceOf } from "../../utils/retailPrice";
import { Icon, Menu } from "../kit";
import { isWide, onWall } from "./shop-wide";

export const SORTS = [["feat", "Featured"], ["ph", "Price, High First"], ["pl", "Price, Low First"], ["az", "Name, A to Z"]];
const brandless = (p) => (p.brandFlag === "unrecognised" ? "Needs brand" : "Other");

/** [[brand, how many]]: all, then the brands with most products first, then the ones without a brand. */
export function brandsOf(catalog) {
  const m = new Map(), none = { "Needs brand": 0, Other: 0 };
  for (const p of catalog) { const b = p.brand || brandless(p); if (b in none) none[b]++; else m.set(b, (m.get(b) || 0) + 1); }
  return [["All", catalog.length], ...[...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), ...Object.entries(none).filter(([, n]) => n)];
}
/** The list for one brand in the chosen order. What has no stock stands last, except where the price search decides the order. */
export function arrange(list, { brand, sort, out, priceOrder }) {
  let l = brand === "All" ? list : list.filter((p) => (p.brand || brandless(p)) === brand);
  const price = (p) => retailPriceOf(p) || 0;
  if (sort === "ph") l = [...l].sort((a, b) => price(b) - price(a));
  else if (sort === "pl") l = [...l].sort((a, b) => price(a) - price(b));
  else if (sort === "az") l = [...l].sort((a, b) => a.name.localeCompare(b.name));
  return priceOrder && sort === "feat" ? l : unavailableLast(l, out);
}
/** list: the order the screen holds (shoplist.js). The photo wall has neither control, as today. */
export function useWideList(S, list, answered) {
  const on = isWide(S) && !onWall(S); const [brand, setBrand] = useState("All"), [sort, setSort] = useState("feat");
  useEffect(() => { setBrand("All"); if (S.wallPreview && S.mode === "sneaker") setSort("feat"); }, [S.mode, S.wallPreview]);
  const brands = useMemo(() => (on ? brandsOf(S.browse || []) : []), [on, S.browse]);
  const plain = !on || (brand === "All" && sort === "feat");
  // What ran out counts as it was when the order was chosen, so nothing moves under the pointer; the row itself shows it at once.
  const out = useMemo(() => S.unavailableIds, [brand, sort, answered, S.deferredSearch, S.mode, S.effectiveShop, S.lastOrders]);   // eslint-disable-line react-hooks/exhaustive-deps
  const priceOrder = S.splitShown.priceOrder;
  const shown = useMemo(() => (plain ? list : arrange(list, { brand, sort, out, priceOrder })), [plain, list, brand, sort, out, priceOrder]);
  return { on, list: shown, brand, setBrand, sort, setSort, brands };
}
const Pick = ({ label, text, items, ...p }) => <Menu label={`${label}: ${text}`} className="nx-wpick" items={items} {...p}><span className="nx-clip">{text}</span><Icon name="down" size={13} /></Menu>;
export const BrandAndSort = ({ w }) => (
  <>
    <Pick label="Brand" text={w.brand === "All" ? "All Brands" : w.brand} items={w.brands.map(([b, n]) => ({ key: b, text: `${b === "All" ? "All Brands" : b} (${n})`, icon: b === w.brand ? "check" : undefined, onClick: () => w.setBrand(b) }))} />
    <Pick label="Sort" text={SORTS.find(([k]) => k === w.sort)[1]} items={SORTS.map(([k, text]) => ({ key: k, text, icon: k === w.sort ? "check" : undefined, onClick: () => w.setSort(k) }))} />
  </>
);
