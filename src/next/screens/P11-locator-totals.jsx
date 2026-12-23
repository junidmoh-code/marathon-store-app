// ─── TOTAL STOCK (S145-REDESIGN, package P11-locator) ────────────────────────
// Today's screen: src/components/stock/NetworkTotals.jsx (line C131). Read-only, end to end.
// All logic is today's, lifted word for word into NetworkTotals.engine.jsx and run by the host
// while Total Stock is in the Stock tab in front: /locations, the counted locations, the search,
// the page of 25, the one-shot totals reads for the rows on screen (today's store and cache),
// Retry and Refresh. The one row's total and online figure: useTotalsRowEngine. Here: drawing,
// and the observer that asks for the next page as the list nears its end (the lifter leaves it
// in the old drawing, NetworkTotals.jsx 138-148; here its root is this screen's scroller).
import React, { useEffect } from "react";
import { PAGE, useTotalsRowEngine } from "../../components/stock/NetworkTotals.engine.jsx";
import { useTotals } from "../hosts/P11-locator.jsx";
import { Page, Search, Segmented, SkeletonRows, State, cx } from "../kit";
import { ProductPic } from "./shared";

export function TotalStock() {
  const T = useTotals();
  const more = T?.more, loading = T?.loading, pageSize = T?.pageSize, query = T?.query, hasObserver = T?.hasObserver;
  useEffect(() => {
    if (!T || !hasObserver || !more || loading) return undefined;
    const node = T.sentinel.current;
    if (!node) return undefined;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) T.setPageSize((n) => n + PAGE); }, { root: node.closest(".nx-scroll"), rootMargin: "600px 0px" });
    io.observe(node);
    return () => io.disconnect();
  }, [hasObserver, more, loading, pageSize, query, !!T]);   // eslint-disable-line react-hooks/exhaustive-deps

  const under = <>
    <Search value={T?.query ?? ""} onChange={(v) => { if (T) { T.setQuery(v); T.setPageSize(PAGE); } }} placeholder="Search a product" />
    <Segmented label="Order" value={T?.direction ?? "desc"} onChange={(v) => T?.setDirection(v)} options={[["desc", "Most First"], ["asc", "Least First"]]} />
  </>;
  const trail = <button type="button" className="nx-back" data-act="refresh" disabled={!T || T.loading} onClick={() => T.refresh()} style={{ paddingRight: 12 }}>Refresh</button>;
  if (!T) return <Page title="Total Stock" trail={trail} under={under}><SkeletonRows n={8} photo={56} /></Page>;
  const { rows, readAt, counted, shown, pool } = T;
  return (
    <Page title="Total Stock" trail={trail} under={under}>
      {/* The scope of the number, never absent (NetworkTotals.jsx 170-175). */}
      <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 8px" }} data-testid="totals-scope">
        All sizes at {counted}. Online is what the website may sell: the exact number sent to Shopify, the sizes the product lists, never In Transit.
        <span className="nx-num" style={{ visibility: readAt && !loading ? "visible" : "hidden" }}> Counted at {readAt ? readAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "00:00"}.</span>
      </p>
      {rows.length === 0 ? <State icon="search" title={query.trim() ? "No Results" : "No Products"} text={query.trim() ? "No products match." : undefined} />
        : <div role="list">{rows.map((r) => <TotalRow key={r.id} row={r} onRetry={T.retry} />)}</div>}
      {more && <div ref={T.sentinel} style={{ padding: "12px var(--m-side) 24px", textAlign: "center" }}>
        {hasObserver ? <span className="nx-t-fn nx-l2 nx-num">{shown.length} of {pool}</span>
          : <button type="button" className="nx-btn" onClick={() => T.setPageSize((n) => n + PAGE)}>Show More, {shown.length} of {pool}</button>}
      </div>}
    </Page>
  );
}

function TotalRow({ row, onRetry }) {
  const { total, online } = useTotalsRowEngine({ row, onRetry });
  return (
    <div role="listitem" className="nx-item" style={{ "--nx-ph": "56px", minHeight: 72 }} data-product={row.id}>
      <ProductPic product={row.product} size={56} />
      <span className="nx-row__t"><span className="nx-clip2">{row.name}</span></span>
      <span className="nx-live" style={{ display: "grid", justifyItems: "end", minWidth: 64, textAlign: "right" }}>
        {/* A read that failed is never shown as 0. */}
        {row.failed && total == null
          ? <button type="button" className="nx-cap nx-cap--grey" data-act="retry" onClick={() => onRetry(row.id)}>Try Again</button>
          : total == null ? <span className="nx-skel" style={{ width: 36, height: 26 }} role="status" aria-label="Counting" />
          : <span className={cx("nx-t-t2 nx-num", total === 0 && "nx-l3")} style={{ fontWeight: 700 }} data-total>{total}</span>}
        {online != null && <span className={cx("nx-t-c1 nx-num", online === 0 ? "nx-l3" : "nx-l2")} data-online>Online {online}</span>}
      </span>
    </div>
  );
}
