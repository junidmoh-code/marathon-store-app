// ─── INSIGHTS, DRAWN (P26-insights) ──────────────────────────────────────────
// Only drawing. Every number, list and action comes in as `R` (what a lifted
// report hook returned, src/engine/insights*.jsx) or `E` (useInsightsEngine,
// shared by the three screens through hosts/P26-insights.jsx). Nothing here
// reads, writes or works anything out that the old screen does not: it only
// puts the old values into the new parts. That keeps this file testable on
// made-up values without the engine (P26-insights.test.jsx).
import React, { useState } from "react";
import { formatSize } from "../../utils/sizeLabel";
import { Button, Group, Icon, IconButton, Row, Search, Segmented, SkeletonRows, SplitBar, State, Warn, cx } from "../kit";
import { DateField, PickerRow } from "../parts";
import { useGrow } from "./shared";

// ── small pieces ──
const sz = (size, item) => (size == null || size === "" ? "" : String(formatSize(size, item)));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const time = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); };

/** A bar of value against the largest one, as the old bar charts drew it (the 4px bar of the kit). */
export const Bar = ({ value, max }) => <SplitBar thin parts={[[value, "amber", "value"], [Math.max(0, (max || 1) - value), undefined, "rest"]]} />;

/** A heading over rows that are not in a block. */
export const Head = ({ children, note }) => <div style={{ padding: "18px var(--m-side) 2px", display: "grid", gap: 2 }}><span className="nx-t-h">{children}</span>{note && <span className="nx-t-fn nx-l2">{note}</span>}</div>;

/** One row with a product photo. onClick: the whole row opens or closes something (aria-expanded). */
export function Item({ pic, title, sub, end, size = 44, onClick, open, children, label, ...p }) {
  return (
    <div className="nx-item" style={{ "--nx-ph": `${size}px`, minHeight: Math.max(56, size + 20) }} {...p}>
      {onClick && <button type="button" className="nx-item__tap" aria-label={label || title} aria-expanded={open} onClick={onClick} />}
      {pic}
      <span className="nx-row__t" style={{ minWidth: 0, flex: 1 }}>
        <span className="nx-clip">{title}</span>
        {sub && <span className="nx-t-fn nx-l2">{sub}</span>}
        {children}
      </span>
      {end != null && <span className="nx-num" style={{ flex: "none", textAlign: "right" }}>{end}</span>}
      {onClick && <Icon name={open ? "down" : "chevron"} size={15} className="nx-row__c" />}
    </div>
  );
}
/** Sizes with a count each, as chips. list: [[size, count]] */
export const SizeChips = ({ list, item, times }) => <span style={{ display: "flex", flexWrap: "wrap", gap: 6, paddingTop: 4 }}>{list.map(([s, n]) => <span key={s} className="nx-tag">{sz(s, item) || s} {times ? `×${n}` : n}</span>)}</span>;

/** Pick one of a few: segments up to four, else a row that opens the list. options: [[value, label]] */
export function OneOf({ label, options, value, onChange }) {
  if (options.length <= 4) return <Segmented label={label} options={options} value={value} onChange={onChange} />;
  return <Group><PickerRow label={label} value={value} onChange={onChange} options={options.map(([v, l]) => ({ value: v, label: l }))} /></Group>;
}

// ── the period and the store (A111; the store segments of A122 / A123) ──
export const MODES = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["all", "All"]];   // five, as today (kit says 2-4: the lead's yes is asked)
/** What the old period picker said in the middle: its week line has the year, the period label has not. */
export const periodText = (E) => (E.filterMode === "week" ? `${E.filterLabel} ${new Date(Date.parse(E.filterEnd) - 1).getFullYear()}` : E.filterLabel);
/** The store, with the old labels as they are (SHOP_LABELS has no short form, and none is made up here).
 *  Segments (one tap, as today's pills) only where every label fits a 320-wide phone: up to three stores' worth,
 *  or four short labels. Otherwise a row that opens the list, so "Marathon PE" is never cut off. */
export const storeFits = (options) => options.length <= 3 || (options.length === 4 && options.every(([, l]) => String(l).length <= 8));
export function StoreChoice({ options, value, onChange }) {
  if (storeFits(options)) return <Segmented label="Store" options={options} value={value} onChange={onChange} />;
  return <Group><PickerRow label="Store" value={value} onChange={onChange} options={options.map(([v, l]) => ({ value: v, label: l }))} /></Group>;
}
/** Under the title: store, then Day / Week / Month / Year / All. */
export function Controls({ E, storeOptions }) {
  return (
    <>
      {storeOptions.length > 1 && <StoreChoice options={storeOptions} value={E.storeFilter} onChange={E.setStoreFilter} />}
      <Segmented label="Period" options={MODES} value={E.filterMode} onChange={E.setFilterMode} />
    </>
  );
}
/** The step back / forward, and the day itself in day mode. navigate is the old picker's own (useInsightsDateEngine). */
export function PeriodStep({ E, navigate }) {
  if (E.filterMode === "all") return <Group><Row title="All Time" /></Group>;
  const unit = { day: "Day", week: "Week", month: "Month", year: "Year" }[E.filterMode];
  return (
    <section className="nx-group"><div className="nx-group__b"><div style={{ display: "flex", alignItems: "center" }} data-testid="period">
      <IconButton icon="back" label={`Previous ${unit}`} data-act="period-back" onClick={() => navigate(-1)} />
      <div style={{ flex: 1, minWidth: 0 }}>{E.filterMode === "day"
        ? <DateField label="Day" value={E.filterDate} onChange={(v) => v && E.setFilterDate(v)} />
        : <div className="nx-t-h nx-clip" style={{ textAlign: "center", padding: "11px 0" }}>{periodText(E)}</div>}</div>
      <IconButton icon="chevron" label={`Next ${unit}`} data-act="period-next" onClick={() => navigate(1)} />
    </div></div></section>
  );
}

// ── a small chart: two lines over the same days or hours (A110, the trend chart) ──
/** series: [{ name, tone: "amber" | "red", data, fill }]. A tap on a point says its numbers below (the old one did it on hover). */
export function TrendChart({ labels, series }) {
  const [hi, setHi] = useState(null);
  if (!labels || labels.length === 0) return <div className="nx-t-sub nx-l2" style={{ textAlign: "center", padding: "28px 16px" }}>No sales in this period.</div>;
  const W = 320, H = 120, P = 6, n = labels.length, max = Math.max(1, ...series.flatMap((s) => s.data));
  const X = (i) => (n === 1 ? W / 2 : P + (i / (n - 1)) * (W - 2 * P)), Y = (v) => P + (H - 2 * P) - (v / max) * (H - 2 * P);
  const colour = (t) => (t === "red" ? "var(--m-red)" : "var(--m-accent)");
  const at = hi != null && hi < n ? hi : null;
  const pick = (e) => { const r = e.currentTarget.getBoundingClientRect(); const x = ((e.clientX - r.left) / Math.max(1, r.width)) * W; const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((x - P) / (W - 2 * P)) * (n - 1)))); setHi(i === at ? null : i); };
  const ends = n <= 7 ? labels.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
  return (
    <div style={{ padding: "8px var(--m-side) 10px" }}>
      <div className="nx-t-fn nx-l2" style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>{series.map((s) => <span key={s.name} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: 3, background: colour(s.tone) }} />{s.name}</span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" style={{ display: "block", marginTop: 8, cursor: "crosshair" }} onClick={pick} role="img" aria-label={series.map((s) => `${s.name}: ${s.data.reduce((a, b) => a + b, 0)}`).join(", ")}>
        <line x1={0} x2={W} y1={H - P} y2={H - P} stroke="var(--m-sep)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {series.map((s) => { const pts = s.data.map((v, i) => [X(i), Y(v)]); const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
          return <g key={s.name}>{s.fill && <path d={`${d} L${X(n - 1).toFixed(1)} ${H - P} L${X(0).toFixed(1)} ${H - P} Z`} fill={colour(s.tone)} opacity=".18" />}<path d={d} fill="none" stroke={colour(s.tone)} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></g>; })}
        {at != null && <line x1={X(at)} x2={X(at)} y1={P} y2={H - P} stroke="var(--m-l3)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="nx-t-c1 nx-l3" style={{ position: "relative", height: 16 }}>{ends.map((i) => <span key={i} style={{ position: "absolute", left: `${(X(i) / W) * 100}%`, transform: `translateX(${i === 0 ? "0" : i === n - 1 ? "-100%" : "-50%"})`, whiteSpace: "nowrap" }}>{labels[i]}</span>)}</div>
      <div className="nx-t-fn nx-num" style={{ minHeight: 18 }} aria-live="polite">{at != null ? `${labels[at]}: ${series.map((s) => `${s.name} ${s.data[at]}`).join(", ")}` : <span className="nx-l3">Tap the chart to see its numbers.</span>}</div>
    </div>
  );
}

/** Bars with a name and a number (the old InsightBarChart), the first three ranked as it did. items: [{ label, value }].
 *  header: the heading; an empty list is one "empty" row in a block under it. */
export function Bars({ items, ui, photos, empty = "No data yet", header, note }) {
  if (!items.length) return <Group header={header}><Row title={<span className="nx-l2">{empty}</span>} /></Group>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <>
      {header && <Head note={note}>{header}</Head>}
      {items.map(({ label, value }, idx) => { const name = label.includes(" — Size ") ? label.split(" — Size ")[0] : label;
        const title = idx < 3 ? <><b className="nx-num nx-l3" data-rank={idx + 1} style={{ display: "inline-block", minWidth: 16 }}>{idx + 1}</b>{label}</> : label;
        return <Item key={label} size={photos ? 40 : 0} pic={photos ? ui.pic(name, null, 40) : null} title={title} label={label} end={value}><Bar value={value} max={max} /></Item>; })}
    </>
  );
}
/** A number per hour or day, with the biggest one marked. */
/** peak: the label the old chart lit; byMax: it lit every bar as high as the highest (Busiest Times). */
const Counts = ({ rows, max, peak, byMax }) => rows.map((r) => { const lit = byMax ? r.value > 0 && r.value === max : r.label === peak;
  return <Row key={r.label} title={<span className={lit ? "nx-amber" : undefined} style={{ display: "grid", gap: 6 }}>{r.label}<Bar value={r.value} max={max} /></span>} value={<span className={cx("nx-num", lit && "nx-amber")}>{r.value}</span>} />; });

// ── the reports ──
const delta = (dv, goodUp, show) => (!show || dv === null || dv === 0 ? null : <span className={cx("nx-t-fn nx-num", (dv > 0) === goodUp ? "nx-green" : "nx-red")} style={{ fontWeight: 700 }}>{dv > 0 ? "▲" : "▼"} {Math.abs(dv)}%</span>);

export function OverviewView({ R, E, ui }) {
  const vs = R.deltas ? " · vs previous" : "";
  return (
    <>
      <Group header={`This Period · ${E.filterLabel}`}>
        <Row title="Net Sales" sub={`Ready − Returns${vs}`} value={<span className="nx-num">{R.netSales.length}</span>} right={delta(R.pct(R.netSales.length, R.deltas?.net), true, !!R.deltas)} />
        <Row title="Out of Stock" sub={`${E.filterLabel}${vs}`} value={<span className="nx-num">{R.oosLog.length}</span>} right={delta(R.pct(R.oosLog.length, R.deltas?.oos), false, !!R.deltas)} />
        <Row title="Returns" sub={`${E.filterLabel}${vs}`} value={<span className="nx-num">{R.filteredReturns.length}</span>} right={delta(R.pct(R.filteredReturns.length, R.deltas?.ret), false, !!R.deltas)} />
      </Group>
      <Head>Top Product</Head>
      <Item pic={R.topProd ? ui.pic(R.topProd.label, null, 44) : ui.blank(44)} title={R.topProd?.label || "No orders yet"} end={R.topProd?.value || "—"} />
      {R.oosLog.length > 0 && <Group footer={<Warn text={`Lost to out of stock. ${R.oosLog.length} ${R.oosLog.length === 1 ? "order" : "orders"} could not be filled, ${R.lostPct}% of demand this period.`} />}><Row title="Lost to Out of Stock" value={<span className="nx-num nx-red">{R.oosLog.length}</span>} /></Group>}
      <Head note={`${R.netSales.length} sold${R.topHour ? ` · peak ${R.topHour.label.toUpperCase()}` : ""}`}>Sales vs Out of Stock · {E.filterLabel}</Head>
      <TrendChart labels={R.series.labels} series={[{ name: "Net sales", tone: "amber", data: R.series.sales, fill: true }, { name: "Out of stock", tone: "red", data: R.series.oos }]} />
      <Bars header="Top Products" items={R.topProducts} ui={ui} photos empty="No sales yet" />
      <Group header="Busiest Hours">{R.hourData.length === 0 ? <Row title={<span className="nx-l2">No sales yet.</span>} /> : <Counts rows={R.hourData} max={R.maxHour} peak={R.topHour?.label} />}</Group>
      {R.periodLog.length === 0 ? <Group header={`Recent Activity · ${E.filterLabel}`}><Row title={<span className="nx-l2">No activity in this period.</span>} /></Group>
        : <Head>Recent Activity · {E.filterLabel}</Head>}
      {R.periodLog.length > 0 && R.periodLog.slice(0, 30).map((e, i) => <Item key={i} size={40} pic={ui.pic(e.productName, e.productId, 40)} title={e.productName} sub={`Size ${sz(e.size, e)} · ${ui.actionLabel(e.action)}`} end={<span className="nx-t-fn nx-l2">#{e.orderNumber} · {time(e.timestamp)}</span>} />)}
    </>
  );
}

export function SalesView({ R, E, ui }) {
  return (
    <>
      <Group footer={`Same as Net Sales on the Overview, by product. Ready orders minus returns. ${plural(R.ranked.length, "product")}.`}>
        <Row title={`Net Sales · ${E.filterLabel}`} value={<span className="nx-num nx-amber">{R.totalNet}</span>} />
      </Group>
      {R.ranked.length === 0 ? <State icon="chart" title="No Sales" text="No sales recorded in this period." />
        : R.ranked.map(({ name, net }, idx) => { const open = R.expanded.has(name); const sizes = Object.entries(R.sizesByProduct[name] || {}).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]));
          return (
            <Item key={name} data-report-row={name} size={44} pic={ui.pic(name, null, 44)} title={`${idx + 1}. ${name}`} end={<span className={idx === 0 ? "nx-amber" : undefined}>{net} sold</span>} open={open} onClick={() => R.toggleCard(name)} label={`${name}, ${net} sold. Sizes`}>
              <Bar value={net} max={R.maxNet} />
              {open && (sizes.length === 0 ? <span className="nx-t-fn nx-l2">No size data</span> : <span className="nx-t-fn" style={{ display: "grid", gap: 2, paddingTop: 4 }}>{sizes.map(([s, c]) => <span key={s} style={{ display: "flex", justifyContent: "space-between" }}><span className="nx-l2">Size {sz(s)}</span><b className="nx-num">{c} sold</b></span>)}</span>)}
            </Item>
          ); })}
    </>
  );
}

export function SearchView({ R, ui }) {
  const [n, end] = useGrow(R.filtered.length, R.query);
  const q = R.query.trim();
  return (
    <>
      <div className="nx-under"><Search value={R.query} onChange={R.setQuery} placeholder="Search product name" /></div>
      {q && <><Bars header="Orders by Product" items={R.productCounts} ui={ui} photos empty="No orders found" /><Bars header="Size Breakdown" items={R.sizeCounts} ui={ui} empty="No orders found" /></>}
      <Head note={plural(R.filtered.length, "entry", "entries")}>Order History{R.query ? ` · "${R.query}"` : ""}</Head>
      {R.filtered.length === 0 ? <State icon="search" title="No Orders Found" text={q ? `Nothing in this period is called "${q}".` : "Nothing in this period."} />
        : <>{R.filtered.slice(0, n).map((e, i) => <Item key={i} size={40} pic={ui.pic(e.productName, e.productId, 40)} title={e.productName} sub={`Size ${sz(e.size, e)} · ${ui.actionLabel(e.action)}`} end={<span className="nx-t-fn nx-l2" style={{ display: "grid" }}><span>{e.customerName}</span><span>{when(e.timestamp)}</span></span>} />)}{end}</>}
    </>
  );
}

export function OosView({ R, E, ui }) {
  if (R.oosLog.length === 0) return <State icon="box" title="No Out of Stock" text="No out-of-stock events in this period." />;
  return (
    <>
      <Group><Row title="Total Out of Stock" sub={`${plural(R.byProductData.length, "product")} affected · ${E.filterLabel}`} value={<span className="nx-num nx-amber">{R.totalOOS}</span>} /></Group>
      {R.byProductData.map((p) => { const open = R.openProduct === p.name; const sizes = Object.entries(p.sizes).sort((a, b) => b[1] - a[1]);
        return (
          <Item key={p.name} size={44} pic={ui.pic(p.name, null, 44)} title={p.name} sub={`${plural(Object.keys(p.sizes).length, "size")} affected`} end={p.total} open={open} onClick={() => R.setOpenProduct(open ? null : p.name)} label={`${p.name}, ${p.total} out of stock. Sizes`}>
            {open && <SizeChips list={sizes} item={p} times />}
          </Item>
        ); })}
    </>
  );
}

export function SizesView({ R, E }) {
  const both = E.category === "both";
  const cats = R.cats.map((c) => [c, c === "all" ? "All" : c.charAt(0).toUpperCase() + c.slice(1)]);
  const panel = (heading, sizes) => { const max = sizes.length ? Math.max(...sizes.map((s) => s.value)) : 1; const total = sizes.reduce((a, s) => a + s.value, 0);
    return <Group key={heading} header={heading} footer={`${R.catFilter === "all" ? "All categories" : R.catFilter} · ${total} ${total === 1 ? "order" : "orders"} placed`}>{sizes.map(({ label, value }) => <Row key={label} title={<span className={value === max ? "nx-amber" : undefined} style={{ display: "grid", gap: 6 }}>Size {sz(label)}<Bar value={value} max={max} /></span>} value={<span className={cx("nx-num", value === max && "nx-amber")}>{value}</span>} />)}</Group>; };
  return (
    <>
      {cats.length > 1 && <div className="nx-under"><OneOf label="Category" options={cats} value={R.catFilter} onChange={R.setCat} /></div>}
      {!R.showSneaker && !R.showClothing && <State icon="shoe" title="No Orders" text="No orders in this period." />}
      <p className="nx-t-fn nx-l2" style={{ padding: "4px var(--m-side) 0", margin: 0 }}>Counts orders <b>placed at checkout</b> (demand), not ready or collected sales. A return does not erase the original demand, so totals here differ from Net Sales.</p>
      {R.showSneaker && panel(both ? "Sneaker Sizes (by demand)" : "Size Popularity (by demand)", R.sneakerSizes)}
      {R.showClothing && panel(both ? "Clothing Sizes (by demand)" : "Size Popularity (by demand)", R.clothingSizes)}
    </>
  );
}

export function TimesView({ R }) {
  const none = R.placed.length === 0;
  const hours = R.hourData.filter((d) => d.value > 0);
  const peakHour = R.peakHour ? `${R.peakHour.hour % 12 || 12}${R.peakHour.hour < 12 ? "AM" : "PM"}` : "—";
  return (
    <>
      <Group header="Busiest Hours" footer={none ? undefined : `Peak hour: ${peakHour} · ${plural(R.placed.length, "order")} total`}>
        {none ? <Row title={<span className="nx-l2">No orders in this period</span>} /> : <Counts rows={hours} max={R.hourMax} byMax />}
      </Group>
      <Group header="Busiest Days" footer={none ? undefined : `Peak day: ${R.peakDay?.value > 0 ? R.peakDay.label : "—"}`}>
        {none ? <Row title={<span className="nx-l2">No orders in this period</span>} /> : <Counts rows={R.dayData} max={R.dayMax} byMax />}
      </Group>
    </>
  );
}

export function ReturnsView({ R, E, ui }) {
  if (R.filtered.length === 0) return <State icon="returns" title="No Returns" text="No returns in this period." />;
  return (
    <>
      <Group><Row title="Total Returns" sub={`Items logged via Returns view · ${E.filterLabel}`} value={<span className="nx-num nx-amber">{R.filtered.length}</span>} /></Group>
      <Bars header="Most Returned Products" items={R.byProduct} ui={ui} photos />
      <Head note={plural(R.filtered.length, "entry", "entries")}>Return Log</Head>
      {R.filtered.slice(0, 50).map((r, i) => <Item key={i} size={40} pic={ui.pic(r.productName, null, 40)} title={<><b className="nx-num nx-amber">#{r.orderNumber}</b> {r.productName}</>} sub={`Size ${sz(r.size, r)}`} end={<span className="nx-t-fn nx-l2" style={{ display: "grid" }}><span>{r.customerName}</span><span>{time(r.timestamp)}</span></span>} />)}
    </>
  );
}

export function ClothingView({ R, E, ui }) {
  return (
    <>
      <Group><Row title="Clothing Units Requested" sub={`${plural(R.totalRequests, "request")} · ${plural(R.distinctProducts, "product")} · ${E.filterLabel}`} value={<span className="nx-num nx-amber">{R.totalUnits}</span>} /></Group>
      {R.rows.length === 0 ? <State icon="shirt" title="No Clothing Refills" text="No clothing refill requests in this period." />
        : R.rows.map((r) => { const sizes = Object.entries(r.sizes).sort((a, b) => b[1] - a[1]);
          return <Item key={r.productName} size={44} pic={ui.pic(r.productName, null, 44)} title={r.productName} sub={`last ${R.fmtAgo(r.lastAt)}`} end={`×${r.total}`}>{sizes.length > 0 && <SizeChips list={sizes} item={r} />}</Item>; })}
    </>
  );
}

export function DepletedView({ R, E, ui }) {
  const filtered = R.searchTerm || R.hubFilter !== "all";
  return (
    <>
      <Group><Row title="Stock Depleted Events" sub={`${R.distinctSkus} product–size ${R.distinctSkus === 1 ? "combo" : "combos"} · ${E.filterLabel}`} value={<span className="nx-num nx-red">{R.totalEvents}</span>} /></Group>
      <div className="nx-under">
        {R.depletedHubOpts.length > 1 && <OneOf label="Hub" options={R.depletedHubOpts} value={R.hubFilter} onChange={R.setHubFilter} />}
        <Search value={R.searchTerm} onChange={R.setSearchTerm} placeholder="Search product name" />
      </div>
      {R.rows.length === 0 ? <State icon="box" title={filtered ? "No Results" : "No Depletions"} text={`No display stock depletions in this period${filtered ? " for the current filters" : ""}.`} />
        : R.rows.map((r) => <Item key={`${r.productName}__${r.size}`} size={44} pic={ui.pic(r.productName, null, 44)} title={r.productName} sub={[`Size ${sz(r.size, r) || r.size}`, ...r.hubs.map(R.hubLabel), `last ${R.fmtAgo(r.lastAt)}`].join(" · ")} end={<span className="nx-red">×{r.count}</span>} />)}
    </>
  );
}

/** The owner's Run / Run Again / Retry (the PAID analyzeReorderNeeds) ship switched off. Only the lead turns this to
 *  false, after the same-writes test and the review. */
export const RUN_OFF = true;
/** AI Reorder (A121, and A029 in AI Studio). R.runAnalysis is the PAID call: only a button the owner presses calls it. */
export function ReorderView({ R, ui }) {
  if (!R.allLoaded) return <SkeletonRows n={4} photo={44} />;
  const errorRow = R.triggerError ? <Group><Row red title={R.triggerError} right={<IconButton icon="close" size={18} label="Dismiss" data-act="dismiss-error" onClick={() => R.setTriggerError(null)} />} /></Group> : null;
  // Switched off until its same-writes test and review have passed (Junid, 22:55): shown, never hidden, with
  // "Not tested yet" beside it, and no onClick at all while off, so the paid call cannot be reached.
  const run = (force, word, busyWord) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
      <Button kind="tint" data-act={force ? "retry" : "run"} disabled={RUN_OFF || !R.canRun} onClick={RUN_OFF ? undefined : () => R.runAnalysis(force)}>{R.triggering ? busyWord : word}</Button>
      {RUN_OFF && <span className="nx-t-fn nx-l2" data-testid="not-tested">Not tested yet</span>}
    </span>
  );
  if (!R.hasPlan && !R.running && !R.errored) {
    return (
      <>
        {errorRow}
        <State icon="sparkle" title="No Reorder Analysis Yet" text="Run a fresh analysis to see what to reorder for the next cycle and which products have gone quiet." />
        <div className="nx-under">{R.isSuperAdmin ? run(false, "Run Analysis", "Starting…") : <p className="nx-t-fn nx-l2" style={{ textAlign: "center", margin: 0 }}>Only the owner can start a fresh analysis.</p>}</div>
      </>
    );
  }
  const plan = R.latest?.plan, meta = R.latest?.meta;
  const topSellers = Array.isArray(plan?.topSellers) ? plan.topSellers : [], sleepers = Array.isArray(plan?.sleepers) ? plan.sleepers : [], notes = Array.isArray(plan?.dataQualityNotes) ? plan.dataQualityNotes : [];
  return (
    <>
      {errorRow}
      {R.running && <Group><Row title="Analysis in Progress…" sub={`Started ${R.fmtDate(R.status?.startedAt)} · typically 4–5 minutes`} right={<span className="nx-spin" role="status" aria-label="Working" />} /></Group>}
      {R.errored && <Group footer={R.isSuperAdmin ? run(true, "Retry", "Retrying…") : undefined}><Row red title="Last Analysis Failed" sub={`${R.status?.errorMessage || "Unknown error."} · Failed ${R.fmtDate(R.status?.erroredAt)}`} /></Group>}
      {R.hasPlan && (
        <div style={{ opacity: R.running || R.errored ? 0.55 : 1 }} data-testid="plan">
          <Group header="Plan Summary" footer={`Generated ${R.fmtDate(R.latest.generatedAt)}`}>
            <div className="nx-t-sub" style={{ padding: "12px var(--m-side)" }}>{plan?.summary || "No summary provided."}</div>
          </Group>
          {R.isSuperAdmin && !R.running && <div className="nx-under">{run(false, "Run Again", "Starting…")}</div>}
          {meta && (
            <Group header="Run Details">
              <Row title="Cycle" value={`${meta.cycleDays ?? "?"} days`} />
              <Row title="Active products" value={`${meta.activeProductsTotal ?? 0}${meta.paginatedActive ? " (top 200)" : ""}`} />
              <Row title="Dormant products" value={`${meta.dormantProductsTotal ?? 0}${meta.paginatedDormant ? " (top 200)" : ""}`} />
              <Row title="Analysed" value={`${meta.productsAnalyzed ?? 0} / ${meta.catalogTotal ?? 0}`} />
              <Row title="Duration" value={R.fmtDuration(R.latest.durationMs ?? meta.durationMs)} />
              <Row title="Cost (USD)" value={meta.estimatedCostUSD != null ? `$${meta.estimatedCostUSD.toFixed(4)}` : "—"} />
            </Group>
          )}
          {notes.length > 0 && <Group header="Data Quality Notes">{notes.map((t, i) => <Row key={i} title={<span className="nx-t-sub" style={{ whiteSpace: "normal" }}>{t}</span>} />)}</Group>}
          {R.ACTION_ORDER.map((action) => { const list = R.groupedRecs[action] || []; if (!list.length) return null; const label = R.ACTION_STYLE[action].label;
            return (
              <React.Fragment key={action}>
                <Head note={plural(list.length, "product")}>{label}</Head>
                {list.map((rec) => { const sizes = rec.suggestedQuantity && typeof rec.suggestedQuantity === "object" ? Object.entries(rec.suggestedQuantity).filter(([, q]) => q > 0) : [];
                  const units = action === "reorder" && rec.totalSuggested != null;
                  return (
                    <Item key={rec.productId || rec.productName} size={44} pic={ui.pic(rec.productName, rec.productId, 44)} title={rec.productName || "(no name)"} end={units ? `×${rec.totalSuggested}` : null}
                      sub={[rec.priority && rec.priority.charAt(0).toUpperCase() + rec.priority.slice(1) + " priority", units && `${rec.totalSuggested} units`].filter(Boolean).join(" · ") || undefined}>
                      {sizes.length > 0 && <SizeChips list={sizes} item={rec} />}
                      {rec.reasoning && <span className="nx-t-fn nx-l2" style={{ whiteSpace: "normal", paddingTop: 4 }}>{rec.reasoning}</span>}
                    </Item>
                  ); })}
              </React.Fragment>
            ); })}
          {topSellers.length > 0 && <Group header="Top Sellers">{topSellers.map((t, i) => <Row key={i} title={t.productName} value={<span className="nx-num">{t.totalSales}</span>} />)}</Group>}
          {sleepers.length > 0 && <Group header="Sleepers">{sleepers.map((s, i) => <Row key={i} title={s.productName} sub={[`last ${s.lastSaleDate || "—"} · ${s.totalSales ?? 0} sales`, s.note].filter(Boolean).join(" · ")} />)}</Group>}
        </div>
      )}
    </>
  );
}

// ── Order Audit (A124): the same sections as the old pop-up, as grouped rows ──
const fmt = (s) => (s ? String(s).slice(0, 19).replace("T", " ") : "—");
/** A stored status in plain words: "out_of_stock" reads "Out of Stock". Only the words shown change. */
const SMALL = new Set(["of", "and", "or"]);
const plainStatus = (s) => (s === "(undefined)" ? "(no status at all)" : s === "(empty)" ? "(empty status)" : String(s).split(/[_\s]+/).filter(Boolean).map((w, i) => { const l = w.toLowerCase(); return i > 0 && SMALL.has(l) ? l : l.charAt(0).toUpperCase() + l.slice(1); }).join(" "));
const statusText = (o) => (o.status === undefined ? "(no status at all)" : (o.status ? plainStatus(o.status) : "(empty status)"));
function Orders({ orders }) {
  if (!orders.length) return <Row title={<span className="nx-l2">None.</span>} />;
  return orders.map((o) => {
    const flags = [o.deleted && "deleted", o.removed && "removed", o.archived && "archived"].filter(Boolean).join(", ") || "—";
    return (
      <div key={o.id} className="nx-row nx-row--2" style={{ alignItems: "start", paddingBlock: 8 }} data-audit-order={o.id}>
        <span className="nx-row__t" style={{ minWidth: 0 }}>
          <span><b className="nx-num nx-amber">{o.id}</b> <span className={o.status ? undefined : "nx-red"}>{statusText(o)}</span></span>
          <span className="nx-t-fn">{o.customerName || "—"} · {(o.productName || "—") + (o.size ? ` · Size ${formatSize(o.size, o)}` : "")}</span>
          <span className="nx-t-fn nx-l2 nx-num" style={{ whiteSpace: "normal" }}>Placed {fmt(o.createdAt)} · Ready {fmt(o.readyAt)} · Collected {fmt(o.collectedAt)} · Out of stock {fmt(o.outOfStockAt)} · Coming tomorrow {fmt(o.comingTomorrowAt)}</span>
          <span className={cx("nx-t-fn", flags !== "—" ? "nx-red" : "nx-l2")}>Marked {flags}</span>
        </span>
      </div>
    );
  });
}
/** A count per status, most first; "None." when there are none, so the block always shows. */
function Statuses({ by }) {
  const list = Object.entries(by || {}).sort((x, y) => y[1] - x[1]);
  if (!list.length) return <Row title={<span className="nx-l2">None.</span>} />;
  return list.map(([s, c]) => <Row key={s} title={plainStatus(s)} value={<Num v={c} />} />);
}
const Num = ({ v, red }) => <span className={cx("nx-num", red && "nx-red")}>{v}</span>;
const Sec = ({ title, count, danger, children, footer }) => <Group header={<span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span className={danger ? "nx-red" : undefined}>{title}</span>{count != null && <span className={cx("nx-num", danger && "nx-red")}>{count}</span>}</span>} footer={footer}>{children}</Group>;

export function AuditView({ audit: a }) {
  return (
    <>
      <Sec title="Reconciliation (today)" danger={a.diff !== 0} count={a.diff !== 0 ? `Δ ${a.diff}` : "OK"}>
        <Row title="All orders on record (any date)" value={<Num v={a.totalAll} />} />
        <Row title="Orders placed today" value={<Num v={a.totalToday} />} />
        <Row title="Ready" value={<Num v={a.ready} />} />
        <Row title="Collected" value={<Num v={a.collected} />} />
        <Row title="Out of Stock" value={<Num v={a.oos} />} />
        <Row title="Coming Tomorrow" value={<Num v={a.tomorrow} />} />
        <Row title="Incoming" value={<Num v={a.incoming} />} />
        <Row title="The 5 statuses added up" value={<Num v={a.sumByStatus} />} />
        <Row title="Difference (not accounted for)" value={<Num v={a.diff} red={a.diff !== 0} />} />
        <Row title="Returns logged today" value={<Num v={a.returnsToday} />} />
        <Row title="Net Sales (Ready + Collected − returns)" value={<Num v={a.netSales} />} />
      </Sec>
      <Sec title="Status distribution — today" count={a.totalToday}><Statuses by={a.byStatusToday} /></Sec>
      <Sec title="Status distribution — all orders" count={a.totalAll}><Statuses by={a.byStatusAll} /></Sec>
      <Sec title="Order number gaps (today)" count={a.gaps.length} danger={a.gaps.length > 0} footer={a.gaps.length > 0 ? <span className="nx-red nx-num" style={{ wordBreak: "break-all" }}>{a.gaps.map((n) => `#${n.toString().padStart(3, "0")}`).join("  ")}</span> : undefined}>
        <Row title="Range" value={a.minNum != null ? `#${a.minNum} → #${a.maxNum}` : "—"} />
        <Row title="Span" value={<Num v={a.minNum != null ? (a.maxNum - a.minNum + 1) : 0} />} />
        <Row title="Found" value={<Num v={a.totalToday} />} />
        <Row title="Missing" value={<Num v={a.gaps.length} red={a.gaps.length > 0} />} />
      </Sec>
      <Sec title="Duplicate order numbers" count={a.dups.length} danger={a.dups.length > 0}>
        {a.dups.length === 0 ? <Row title={<span className="nx-l2">None.</span>} /> : a.dups.map((d) => <Row key={d.orderNumber} title={`#${d.orderNumber}`} value={<Num v={`${d.count}×`} red />} />)}
      </Sec>
      <Sec title="Orders with no status" count={a.ordersNoStatus.length} danger={a.ordersNoStatus.length > 0}><Orders orders={a.ordersNoStatus} /></Sec>
      <Sec title="Orders with an unknown or old status" count={a.ordersUnknownStatus.length} danger={a.ordersUnknownStatus.length > 0}><Orders orders={a.ordersUnknownStatus} /></Sec>
      <Sec title="Orders marked deleted but kept" count={a.softDeleted.length} danger={a.softDeleted.length > 0}><Orders orders={a.softDeleted} /></Sec>
      <Sec title="Orders stamped with more than one status (changed mind)" count={a.multiStamp.length}><Orders orders={a.multiStamp} /></Sec>
      <Sec title="Orders not accounted for" count={a.unaccounted.length} danger={a.unaccounted.length > 0}>
        {a.unaccounted.length === 0 ? <Row title={<span className="nx-green">All today's orders fall into a known status.</span>} /> : <Orders orders={a.unaccounted} />}
      </Sec>
      <p className="nx-t-fn nx-l3" style={{ textAlign: "center", padding: "4px var(--m-side) 24px", margin: 0 }}>Back to close · screenshot to share</p>
    </>
  );
}
