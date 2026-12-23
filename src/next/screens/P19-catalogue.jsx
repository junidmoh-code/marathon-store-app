// ─── ALL PRODUCTS (P19-catalogue, products.list) ─────────────────────────────
// Today's Admin > Products list (AdminView): one category at a time, a search over
// name, code and photo number, a row per product that opens it. The search, the
// category buckets, their counts and the no-code figure are the engine's
// (engine/admin.jsx, run once by hosts/P19-catalogue.jsx); this file only draws them.
// Adding a product is P20's screen (products.add); the other Admin sections are
// other packages' screens, linked from the "..." menu when they exist.
import React, { useMemo, useState } from "react";
import { HUB_LABELS, getProductHubs } from "../../engine/core";
import { useSavingProducts } from "../../createProduct/outboxBrowser";
import { useRoot } from "../engine";
import { ActionSheet, Alert, Icon, IconButton, Menu, NavRow, Group, Page, Search, SkeletonRows, State } from "../kit";
import { LongList } from "../parts";
import { useNav } from "../nav";
import { SCREENS } from "../registry";
import { useAdmin } from "../hosts/P19-catalogue.jsx";
import { ProductPic } from "./shared";

/** "Sneaker · Hub 1, Hub 2 · 12 sizes": the line today's row (AdminProductRow) puts under the name. */
export function rowMeta(product) {
  const isClothing = (product.productType || "sneaker") === "clothing";
  const hubs = getProductHubs(product);
  const hubLabel = hubs.length ? hubs.map((h) => HUB_LABELS[h] || h).join(", ") : "—";
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];
  const n = sizes.length || (isClothing && product.stock ? Object.keys(product.stock).length : 0);
  return `${isClothing ? "Clothing" : "Sneaker"} · ${hubLabel} · ${n} size${n === 1 ? "" : "s"}`;
}

function ProductRow({ product, meta, rowKey, on }) {
  return (
    <div className="nx-item" style={{ "--nx-ph": "56px" }} data-product={rowKey}>
      <button type="button" className="nx-item__tap" aria-label={product.name} data-act="open-product" onClick={() => on.open(rowKey)} />
      <ProductPic product={product} size={56} />
      <span className="nx-row__t"><span className="nx-clip2">{product.name}</span><span className="nx-t-fn nx-l2 nx-clip">{meta}</span></span>
      <Icon name="chevron" size={15} className="nx-row__c" />
    </div>
  );
}

const plural = (n, w) => `${n.toLocaleString("en-ZA")} ${w}${n === 1 ? "" : "s"}`;

export function ProductList() {
  const app = useRoot(), nav = useNav(), A = useAdmin();
  const [pick, setPick] = useState(false), [why, setWhy] = useState(false);
  const saving = useSavingProducts();
  const can = (k) => !!SCREENS[k] && !!app?.access.canOpen(k);
  const tabs = A?.categoryTabs || [];
  const current = tabs.find(([v]) => v === A?.typeFilter);

  // The other Admin sections of today (A030-A032), each now a screen of its own package. Counts as on today's desktop rail.
  const more = useMemo(() => {
    if (!A) return [];
    const n = (x) => (x > 0 ? ` (${x})` : "");
    const go = (k, count = 0) => can(k) && { key: k, text: `${SCREENS[k].title}${n(count)}`, onClick: () => nav.push(k) };
    return [
      go("products.concrete.all"),
      A.showBrandCheck && go("products.concrete", A.brandCheckCount),
      go("products.categories", A.pendingCategoryCount),
      go("products.prices", A.missingPriceCount),
      go("products.pricing"),
      go("products.specials"),
      go("products.settings.taxonomy"),
      app?.isSuperAdmin && go("products.names"),
    ].filter(Boolean);
  }, [A, app, nav]);   // eslint-disable-line react-hooks/exhaustive-deps

  const trail = <>
    {can("products.add") && <IconButton icon="plus" label="Add Product" data-act="add-product" onClick={() => nav.push("products.add")} />}
    <Menu label="Other product lists" items={more} />
  </>;
  const context = A && current
    ? <button type="button" className="nx-context" data-act="category" onClick={() => setPick(true)} aria-label={`Showing ${current[1]}. Change category`}>{current[1]}<Icon name="down" size={15} /></button>
    : null;
  const under = <Search value={A?.productSearch || ""} onChange={(t) => A?.setProductSearch(t)} placeholder="Name, code or photo number" />;

  if (!A) return <Page title="All Products" trail={trail} under={under}><SkeletonRows n={8} photo={56} /></Page>;
  const list = A.filteredProducts, stats = A.styleCodeStats, total = (app?.products || []).length;
  const reasons = Object.entries(stats.exemptByReason || {}).map(([r, k]) => `${r}: ${k}`).join("\n");
  return (
    <>
      <Page title="All Products" context={context} trail={trail} under={under}>
        <div className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 6px", display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }} data-testid="product-count">
          <span className="nx-num">{plural(total, "product")}</span>
          {stats.exempt > 0 && <button type="button" className={stats.exemptPct >= 10 ? "nx-yellow nx-num" : "nx-l2 nx-num"} style={{ minHeight: 44, font: "inherit", background: "none", border: 0, padding: 0, cursor: "pointer" }} data-act="no-code" onClick={() => setWhy(true)}>· {stats.exempt} no-code ({stats.exemptPct}%)</button>}
        </div>
        {can("products.add.saving") && saving.length > 0 && <Group inset={58}><NavRow to="products.add.saving" icon="clock" count={saving.length} /></Group>}
        {list.length === 0
          ? <State icon={A.productSearch.trim() ? "search" : "tag"} title={A.productSearch.trim() ? "No Results" : "No Products Here Yet"}
            text={A.productSearch.trim() ? "No products match your search." : `No ${A.typeFilter} products yet.`}
            action={A.productSearch.trim() ? { text: "Clear Search", onClick: () => A.setProductSearch("") } : can("products.add") ? { text: "Add Product", onClick: () => nav.push("products.add") } : null} />
          : <LongList id="products.list" label="Products" items={list} keyOf={(p) => p.id} estimate={84} reset={`${A.typeFilter}|${A.productSearch}`}
            Row={ProductRow} props={(p) => ({ product: p, meta: rowMeta(p) })} on={{ open: (id) => nav.push("products.detail", { productId: id }) }} />}
      </Page>
      <ActionSheet open={pick} onClose={() => setPick(false)} title="Which products?"
        items={tabs.map(([v, label, count]) => ({ key: v, text: `${label}  ${count.toLocaleString("en-ZA")}`, check: v === A.typeFilter, onClick: () => A.setTypeFilter(v) }))} />
      <Alert open={why} title={`${stats.exempt} products have no style code`} message={reasons || undefined} buttons={[{ text: "OK", bold: true, onClick: () => setWhy(false) }]} />
    </>
  );
}
