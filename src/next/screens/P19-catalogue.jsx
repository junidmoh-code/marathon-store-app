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
import { Alert, Icon, IconButton, Menu, NavRow, Group, Page, Row, Search, SkeletonRows, State } from "../kit";
import { LongList } from "../parts";
import { useNav } from "../nav";
import { SCREENS } from "../registry";
import { writeSwitch } from "../writes";
import { useAdmin, useSaveIssues } from "../hosts/P19-catalogue.jsx";
import { issueText } from "../../createProduct/SaveIssuesList.jsx";
import { ProductPic } from "./shared";
import { Chips } from "./P19-catalogue-chips.jsx";
import { LIST_SEARCH, ListContext } from "./P19-catalogue-more.jsx";

// SAME-WRITES GATE (Junid, 23 Dec 22:55): on the preview (live data) a control that writes stays off and says
// "Not tested yet" until its same-writes job (scripts/diag/newapp/writes/P19-catalogue.mjs) AND its review have
// passed; then its key goes in here. Keys: photo, box-photo, name.save, type, sizes, receive, prices, shoebox,
// printed-barcode, hubs, delete, names-decide, names-bulk, names-run, issues.open.
export const PASSED = {};   // "delete": true only with a named passed same-writes job AND review
export const tested = writeSwitch(PASSED);   // the one switch (../writes.js): on in the made-up-data build only
/** A handler that does nothing while its write is switched off (the button is off too). */
export const guard = (k, fn) => (...a) => { if (!tested(k)) return undefined; return fn?.(...a); };
export const NOT_TESTED = "Not tested yet";
// Waits for a shared helper the lead lifts out of App.jsx (setProductNameCall, productBoxApi).
export const NOT_READY = "Not ready yet";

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
    <div className="nx-item" data-product={rowKey}>
      <button type="button" className="nx-item__tap" aria-label={product.name} data-act="open-product" onClick={() => on.open(rowKey)} />
      <ProductPic product={product} size={56} />
      <span className="nx-row__t"><span className="nx-clip2">{product.name}</span><span className="nx-t-fn nx-l2 nx-clip">{meta}</span></span>
      <Icon name="chevron" size={15} className="nx-row__c" />
    </div>
  );
}

// Same as SaveIssuesList.jsx (not exported there).
const hhmm = (ms) => { try { return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };

/** Today's NEEDS A PERSON block (SaveIssuesList, drawn on the list by AdminView): products saved with the instant
 *  Save whose background steps are still missing 30 minutes later, in today's words. The list is read once, by the
 *  host (useSaveIssues). "Open" stays off ("Not tested yet", key issues.open) until its job and review pass. */
export function NeedsPerson({ issues, onOpen }) {
  const list = Array.isArray(issues) ? issues : [];
  if (!list.length) return null;
  const off = !tested("issues.open");
  return (
    <Group header={`Needs a Person · ${list.length}`}>
      {list.map((x) => (
        <React.Fragment key={x.productId}>
          <Row data-save-issue={x.productId} title={<span className="nx-clip">{x.name}</span>}
            sub={<>{x.sku ? `SKU ${x.sku} · ` : ""}saved {hhmm(x.savedAt)}<br /><span className="nx-yellow">Saved, but {issueText(x.missing)}.</span></>} />
          <Row button data-act="issue-open" data-product={x.productId} title="Open" sub={off ? NOT_TESTED : undefined}
            disabled={off} onClick={guard("issues.open", () => onOpen(x.productId))} />
        </React.Fragment>
      ))}
    </Group>
  );
}

const plural = (n, w) => `${n.toLocaleString("en-ZA")} ${w}${n === 1 ? "" : "s"}`;

export function ProductList() {
  const app = useRoot(), nav = useNav(), A = useAdmin();
  const [why, setWhy] = useState(false);
  const saving = useSavingProducts();
  const issues = useSaveIssues();
  const can = (k) => !!SCREENS[k] && !!app?.access.canOpen(k);
  const tabs = A?.categoryTabs || [];

  // The other Admin sections of today (A030-A032), each now a screen of its own package. Counts as on today's desktop rail.
  const more = useMemo(() => {
    if (!A) return [];
    const n = (x) => (x > 0 ? ` (${x})` : "");
    const go = (k, count = 0) => can(k) && { key: k, text: `${SCREENS[k].title}${n(count)}`, onClick: () => nav.push(k) };
    return [
      go("products.concrete.all"),
      A.showBrandCheck && go("products.concrete", A.brandCheckCount),
      go("products.categories", A.pendingCategoryCount),
      // Today's "Assign" section (the new-category backlog) is P21's same screen; the same people (product_admin).
      can("products.categories") && { key: "assign", text: `Assign Categories${n(A.assignCategoryCount)}`, onClick: () => nav.push("products.categories") },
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
  // The category, one tap as today (the old pills with their counts), wrapping at 320 px.
  const under = <>
    <Search value={A?.productSearch || ""} onChange={(t) => A?.setProductSearch(t)} placeholder={LIST_SEARCH} />
    {A && tabs.length > 0 && <Chips label="Which products" value={A.typeFilter} onChange={A.setTypeFilter} options={tabs.map(([v, label, count]) => [v, `${label} (${count.toLocaleString("en-ZA")})`])} />}
  </>;

  if (!A) return <Page title="All Products" context={<ListContext />} trail={trail} under={under}><SkeletonRows n={8} photo={56} /></Page>;
  const list = A.filteredProducts, stats = A.styleCodeStats, total = (app?.products || []).length;
  const reasons = Object.entries(stats.exemptByReason || {}).map(([r, k]) => `${r}: ${k}`).join("\n");
  return (
    <>
      <Page title="All Products" context={<ListContext />} trail={trail} under={under}>
        <Group>
          <Row title="Products" value={<span className="nx-num" data-testid="product-count">{plural(total, "product")}</span>} />
          {stats.exempt > 0 && <Row title="No Style Code" data-act="no-code" onClick={() => setWhy(true)} chevron
            value={<span className={stats.exemptPct >= 10 ? "nx-yellow nx-num" : "nx-num"}>{stats.exempt} no-code ({stats.exemptPct}%)</span>} />}
          {/* Today the list shows the products on their way (SavingProductsList, nothing when none): here a link to
              P20's Still Saving, shown only while one is on its way. */}
          {saving.length > 0 && can("products.add.saving") && <NavRow to="products.add.saving" icon="clock" count={saving.length} sub="On the way" />}
        </Group>
        <NeedsPerson issues={issues} onOpen={(id) => nav.push("products.detail", { productId: id })} />
        {list.length === 0
          ? <State icon={A.productSearch.trim() ? "search" : "tag"} title={A.productSearch.trim() ? "No Results" : "No Products Here Yet"}
            text={A.productSearch.trim() ? "No products match your search." : `No ${A.typeFilter} products yet.`}
            action={A.productSearch.trim() ? { text: "Clear Search", onClick: () => A.setProductSearch("") } : can("products.add") ? { text: "Add Product", onClick: () => nav.push("products.add") } : null} />
          : <LongList id="products.list" label="Products" items={list} keyOf={(p) => p.id} estimate={84} reset={`${A.typeFilter}|${A.productSearch}`}
            Row={ProductRow} props={(p) => ({ product: p, meta: rowMeta(p) })} on={{ open: (id) => nav.push("products.detail", { productId: id }) }} />}
      </Page>
      <Alert open={why} title={`${stats.exempt} products have no style code`} message={reasons || undefined} buttons={[{ text: "OK", bold: true, onClick: () => setWhy(false) }]} />
    </>
  );
}
