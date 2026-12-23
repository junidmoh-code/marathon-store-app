// ─── SEARCH ON EVERY AREA'S FIRST SCREEN (S145-REDESIGN) ─────────────────────
// Searches what the app already holds (the catalogue, the orders feed) and the
// names of the area's own jobs. It reads nothing and writes nothing.
import React, { useMemo, useState } from "react";
import { STATUS, productPhotos } from "../../engine/core";
import { locatorSearch } from "../../components/stockLocator/locatorSearch";
import { searchProducts } from "../../utils/productSearch";
import { retailPriceOf } from "../../utils/retailPrice";
import { useRoot } from "../engine";
import { Button, Group, NavRow, RootSearch, Row, Sheet, Shelf, State } from "../kit";
import { useNav } from "../nav";
import { SCREENS, areaOf } from "../registry";
import { OrderPic, Photos, ProductPic, clock } from "./shared";

const PLACEHOLDER = { orders: "Order number, name or phone", stock: "Search stock and jobs", products: "Search products and jobs" };
const digits = (s) => String(s || "").replace(/\D/g, "");
const price = (p) => { const n = retailPriceOf(p); return n == null ? "No price set" : `R${n.toLocaleString("en-ZA")}`; };
export const seesPrices = (app) => ["shop.browse", "stock.locator", "products.list"].some(app.access.canOpen);

/** { field, results }: field goes under the title; results replaces the screen's rows while something is typed. */
export function useFind(area, orders, hubOf) {
  const [q, setQ] = useState(""); const text = q.trim();
  const app = useRoot(); const [product, setProduct] = useState(null), [order, setOrder] = useState(null);
  const field = <RootSearch value={q} onChange={setQ} placeholder={PLACEHOLDER[area]} />;
  const sheets = <><ProductSheet product={product} onClose={() => setProduct(null)} /><OrderSheet order={order} hubOf={hubOf} onClose={() => setOrder(null)} /></>;
  return { field, sheets, openProduct: setProduct, results: text ? <Results area={area} q={text} app={app} orders={orders} onProduct={setProduct} onOrder={setOrder} /> : null };
}

function Results({ area, q, app, orders, onProduct, onOrder }) {
  const low = q.toLowerCase();
  const jobs = Object.keys(SCREENS).filter((k) => areaOf(k) === area && SCREENS[k].card && !/^orders\.(hub|queue|detail|refills\.detail|layby\.scan)$/.test(k) && app.access.canOpen(k) && (app.isSuperAdmin === true || !/^products\.settings\.(stylekit|spend)$/.test(k)) && SCREENS[k].title.toLowerCase().includes(low));
  const found = useMemo(() => {
    if (area === "orders") {
      const n = digits(q); const byName = /[a-z]/i.test(q);
      return (orders || []).filter((o) => String(o.id).toLowerCase().includes(low) || (byName ? String(o.customerName || "").toLowerCase().includes(low) : n.length >= 3 && digits(o.customerPhone).includes(n))).slice(0, 40);
    }
    return (area === "stock" ? locatorSearch(app.products || [], q, { limit: 30 }).items : searchProducts(app.products || [], q, { limit: 30 })) || [];
  }, [area, q, low, orders, app.products]);
  if (!jobs.length && !found.length) return <State icon="search" title="No Results" text={`Nothing here matches “${q}”.`} />;
  return (
    <>
      {jobs.length > 0 && <Group header="Jobs">{jobs.map((k) => <NavRow key={k} to={k} />)}</Group>}
      {jobs.length > 0 && found.length > 0 && <div className="nx-group__h nx-t-fn" style={{ paddingLeft: 32 }}>{area === "orders" ? "Orders" : "Products"}</div>}
      {found.map((x) => area === "orders"
        ? <div key={`${x.id}|${x.createdAt}`} className="nx-item" style={{ "--nx-ph": "56px" }}><button type="button" className="nx-item__tap" aria-label={`Order ${x.id}`} onClick={() => onOrder(x)} /><OrderPic order={x} product={null} size={56} /><span className="nx-row__t"><span className="nx-clip"><b className="nx-num">{x.id}</b> <span className="nx-t-fn nx-l2">{clock(x.createdAt)} · {x.customerName}</span></span><span className="nx-t-sub nx-l2 nx-clip">{x.productName}</span></span></div>
        : <div key={x.id} className="nx-item" style={{ "--nx-ph": "56px" }}><button type="button" className="nx-item__tap" aria-label={x.name} onClick={() => onProduct(x)} /><ProductPic product={x} size={56} /><span className="nx-row__t"><span className="nx-clip2">{x.name}</span>{seesPrices(app) && <span className="nx-t-sub nx-l2 nx-num">{price(x)}</span>}</span></div>)}
    </>
  );
}

/** What the catalogue holds about one product, and the way to its stock. */
export function ProductSheet({ product: p, onClose }) {
  const app = useRoot(), nav = useNav(); const [photos, setPhotos] = useState(null); const all = p ? productPhotos(p) : [];
  return (
    <>
      <Sheet open={!!p} onClose={onClose} detent="content" title="Product" footer={p && app?.access.canOpen("stock.locator") && <Button onClick={() => { onClose(); nav.push("stock.locator", { productId: p.id }); }}>Find in Every Location</Button>}>
        {p && <>
          {all.length > 0 && <Shelf size={104} items={all.map((u, i) => ({ key: u + i, label: `Photo ${i + 1}`, node: <img src={u} alt="" width="104" height="104" loading="lazy" />, onClick: () => setPhotos(all) }))} bleed />}
          <div className="nx-t-t3" style={{ padding: "12px 0 14px" }}>{p.name}</div>
          <Group>
            {app && seesPrices(app) && <Row title="Price" value={price(p)} />}
            {p.sku && <Row title="Code" value={String(p.sku)} />}
            {p.category && <Row title="Category" value={String(p.category)} />}
          </Group>
        </>}
      </Sheet>
      <Photos photos={photos} onClose={() => setPhotos(null)} />
    </>
  );
}
const WORD = { [STATUS.INCOMING]: "Waiting", [STATUS.READY]: "Sent", [STATUS.OUT_OF_STOCK]: "Out of Stock", [STATUS.COLLECTED]: "Collected", [STATUS.COMING_TOMORROW]: "Coming Tomorrow" };
export function OrderSheet({ order: o, hubOf, onClose }) {
  const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : `${d.toLocaleDateString("en-ZA", { day: "numeric", month: "short" })}, ${clock(iso)}`; };
  return (
    <Sheet open={!!o} onClose={onClose} detent="content" title={o ? `Order ${o.id}` : "Order"}>
      {o && <>
        <div style={{ display: "flex", gap: 12, alignItems: "center", padding: "4px 0 18px" }}><OrderPic order={o} product={null} size={72} /><span className="nx-row__t"><span className="nx-t-h nx-clip2">{o.productName}</span><span className="nx-t-sub nx-l2">{[o.size && `Size ${o.size}`, o.qty > 1 && `${o.qty} pairs`].filter(Boolean).join(" · ")}</span></span></div>
        <Group><Row title="Now" value={WORD[o.status] || String(o.status || "")} />{hubOf?.(o) && <Row title="Hub" value={hubOf(o)} />}<Row title="Placed" value={when(o.createdAt)} /></Group>
        <Group header="Customer"><Row title="Name" value={o.customerName || "None"} />{o.customerPhone && <Row title="Phone" value={o.customerPhone} />}</Group>
      </>}
    </Sheet>
  );
}
