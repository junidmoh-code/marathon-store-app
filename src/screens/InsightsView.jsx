// InsightsView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { SheetBack } from "../components/sky/innerBack.js";
import { useKept } from "../components/sky/wayBack.js";
import { useOpenAtTop } from "../components/sky/openAtTop.js";
import { useState, useRef, useMemo, useCallback, useDeferredValue, memo } from "react";
import { serverNowMs } from "../utils/serverTime";
import NearRows from "../components/shared/NearRows.jsx";
import { useInsightsWindow } from "../insights/useInsightsWindow";
import { formatSize } from "../utils/sizeLabel";
import { SizeTag } from "../components/SizeTag";
import ChipTabs from "../components/shared/ChipTabs.jsx";
import { useMySections } from "../utils/useMySections";
import { warehouseHubGroups, TRIAL_HUB, insightsStoreOptions, insightsBucketKey, insightsStoreMatcher } from "../utils/sectionRouting";
import { isSharedSequenceOrderKey } from "../utils/orderNumbering";
import { inferProductType, dedupeByOrderNumber, oosEventsForPeriod, readyEventsForPeriod, clothingRefillEventsForPeriod } from "../utils/insights";
import { compareSizes } from "../utils/sizeRuns";
import { PHOTO_MAP_BY_ID, ProductThumb, sourceDisplaySize, BLUE_L, inputStyle, usePersistedTab, HUB_LABELS, SHOP_LABELS, useSaDayTick, useIsNarrow, InsightReorderTab } from "./shared.jsx";
import { ProductIcon, STATUS, FONT, BLUE, RADIUS, useAuthReady, useProducts, useOrders, getSADateString, useReturnsLog } from "./base.jsx";

// Parses "YYYY-MM-DD" as a local-time Date (avoids UTC-parse gotcha).
function dateStrToLocal(s) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function groupCount(arr, keyFn) {
  const map = {};
  arr.forEach(item => { const k = keyFn(item); map[k] = (map[k]||0)+1; });
  return Object.entries(map).map(([label,value])=>({label,value})).sort((a,b)=>b.value-a.value);
}

const INSIGHT_ACTION = {
  placed:       { label:"Placed",       color:"#4ADE80", bg:"rgba(74,222,128,.15)" },
  ready:        { label:"Ready",        color:"#4A7FFF", bg:"rgba(60,110,255,.15)" },
  out_of_stock: { label:"Out of Stock", color:"#F87171", bg:"rgba(248,113,113,.15)" },
  tomorrow:     { label:"Tomorrow",     color:BLUE_L,   bg:"rgba(74,130,255,.15)" },
};

// One bar per product can be hundreds: only the bars near the screen are built,
// and an unchanged chart is not drawn again while a letter is typed.
const barKey = (i) => i.label;
const InsightBarChart = memo(function InsightBarChart({ items, color=BLUE, emptyMsg="No data yet", photoMap }) {
  const max = useMemo(() => items.reduce((m, i) => Math.max(m, i.value), 1), [items]);
  const last = items.length - 1;
  const widest = useMemo(() => [...items].sort((a, b) => b.label.length - a.label.length).slice(0, 24), [items]);
  const bar = useCallback(({ label, value }, idx) => {
        const lookupName = label.includes(" — Size ") ? label.split(" — Size ")[0] : label;
        return (
          <div style={{ marginBottom: idx === last ? 0 : 12 }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6, gap:8 }}>
              <div style={{ display:"flex", alignItems:"center", gap:9, flex:1, minWidth:0 }}>
                <span style={{ fontSize:11, color:"rgba(233,238,255,.6)", fontVariantNumeric:"tabular-nums", width:16, flexShrink:0 }}>{idx+1}</span>
                {photoMap && <ProductThumb name={lookupName} photoMap={photoMap} size={28} />}
                <span style={{ color:"#e7ecff", fontSize:12.5, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{label}</span>
              </div>
              <span style={{ fontWeight:800, color:"#fff", fontSize:12.5, flexShrink:0, fontVariantNumeric:"tabular-nums" }}>{value}</span>
            </div>
            <div style={{ background:"rgba(255,255,255,.05)", borderRadius:5, height:8 }}>
              <div style={{ background: color === BLUE ? "var(--id-bar-peak-x)" : `linear-gradient(90deg, ${color}, ${color}cc)`, borderRadius:5, height:8, width:`${Math.max(3,(value/max)*100)}%`, transition:"width .5s cubic-bezier(.2,.7,.2,1)" }} />
            </div>
          </div>
        );
  }, [max, last, color, photoMap]);
  if (!items.length) return <div style={{ color:"rgba(233,238,255,.3)", textAlign:"center", padding:"2rem", fontSize:"0.9rem" }}>{emptyMsg}</div>;
  // On a phone the chart is as wide as its longest name. The longest ones always stand in a line with no height,
  // so the width is right from the start and does not change as bars are built.
  return (
    <div>
      <div aria-hidden="true" style={{ height:0, overflow:"hidden", visibility:"hidden" }}>
        {widest.map(({ label, value }) => (
          <div key={label} style={{ display:"flex", gap:8, fontSize:12.5 }}>
            <div style={{ display:"flex", gap:9, flex:1, minWidth:0 }}>
              <span style={{ width:16, flexShrink:0 }} />
              {photoMap && <span style={{ width:28, flexShrink:0 }} />}
              <span style={{ fontWeight:600, overflow:"hidden", whiteSpace:"nowrap" }}>{label}</span>
            </div>
            <span style={{ fontWeight:800, flexShrink:0, fontVariantNumeric:"tabular-nums" }}>{value}</span>
          </div>
        ))}
      </div>
      <NearRows items={items} keyOf={barKey} estimate={photoMap ? 54 : 41} render={bar} />
    </div>
  );
});

// ─── GLOBAL INSIGHTS DATE PICKER ─────────────────────────────────────────────
// ─── INSIGHTS: GLOBAL DATE PICKER ────────────────────────────────────────────
// Three modes: Day (date input + arrows), Week (Mon–Sun + arrows), Month (+ arrows).
// Sits between the tab bar and tab content; state lives in InsightsView.
const _MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

function InsightsDatePicker({ mode, setMode, dateStr, setDateStr }) {
  const navigate = (delta) => {
    const base = dateStrToLocal(dateStr);
    if (mode === "day")   base.setDate(base.getDate() + delta);
    if (mode === "week")  base.setDate(base.getDate() + delta * 7);
    if (mode === "month") base.setMonth(base.getMonth() + delta);
    if (mode === "year")  base.setFullYear(base.getFullYear() + delta);
    const y  = base.getFullYear();
    const mo = String(base.getMonth() + 1).padStart(2, "0");
    const d  = String(base.getDate()).padStart(2, "0");
    setDateStr(`${y}-${mo}-${d}`);
  };

  const base = dateStrToLocal(dateStr);
  let displayLabel = "";
  if (mode === "week") {
    const dow    = (base.getDay() + 6) % 7;
    const monday = new Date(base); monday.setDate(base.getDate() - dow);
    const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);
    const fmt    = (d) => `${d.getDate()} ${_MONTHS[d.getMonth()].slice(0,3)}`;
    displayLabel = `${fmt(monday)} – ${fmt(sunday)} ${sunday.getFullYear()}`;
  } else if (mode === "month") {
    displayLabel = `${_MONTHS[base.getMonth()]} ${base.getFullYear()}`;
  } else if (mode === "year") {
    displayLabel = `${base.getFullYear()}`;
  }

  return (
    <div style={{ padding:"10px var(--id-edge) 12px" }}>
      {/* Mode toggle */}
      <div className="id-join id-join--fill" role="group" aria-label="Period" style={{ marginBottom:10 }}>
        {[["day","Day"],["week","Week"],["month","Month"],["year","Year"],["all","All Time"]].map(([k, label]) => (
          <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}>
            {label}
          </button>
        ))}
      </div>
      {/* Navigator — hidden in All Time mode (no period to advance/anchor). */}
      {mode === "all" ? (
        <div className="id-quiet" style={{ textAlign:"center", minHeight:46, display:"grid", placeItems:"center" }}>All Time</div>
      ) : (
        <div className="id-join id-datejoin">
          <button type="button" className="id-join__end" aria-label="Earlier" onClick={() => navigate(-1)}>‹</button>
          {mode === "day" ? (
            <input type="date" aria-label="Day" value={dateStr} onChange={e => e.target.value && setDateStr(e.target.value)} />
          ) : (
            <span className="id-join__v">{displayLabel}</span>
          )}
          <button type="button" className="id-join__end" aria-label="Later" onClick={() => navigate(1)}>›</button>
        </div>
      )}
    </div>
  );
}

// ─── INSIGHTS: OVERVIEW TAB ───────────────────────────────────────────────────
// Trend chart — 1–2 aligned series (area for the first, line for the rest),
// recessive grid, a legend, and a hover crosshair whose tooltip lists every
// series. One y-axis (both series are the same unit: order counts).
function InsightTrendChart({ labels, series, height = 180 }) {
  const [hi, setHi] = useState(null);
  if (!labels || labels.length === 0) return <div style={{ color: "rgba(233,238,255,.3)", textAlign: "center", padding: "2.5rem 1rem", fontSize: 13 }}>No sales in this period.</div>;
  const W = 620, H = 150, PL = 6, PR = 6, PT = 10, PB = 8;
  const iw = W - PL - PR, ih = H - PT - PB;
  const n = labels.length;
  const max = Math.max(1, ...series.flatMap(s => s.data));
  const X = i => (n === 1 ? PL + iw / 2 : PL + (i / (n - 1)) * iw);
  const Y = v => PT + ih - (v / max) * ih;
  const built = series.map(s => {
    const pts = s.data.map((v, i) => [X(i), Y(v)]);
    const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    const area = s.fill ? `M ${pts[0][0].toFixed(1)} ${(PT + ih).toFixed(1)} ` + pts.map(p => `L ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ") + ` L ${pts[n - 1][0].toFixed(1)} ${(PT + ih).toFixed(1)} Z` : null;
    return { ...s, pts, line, area };
  });
  const labelIdx = n <= 7 ? labels.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
  return (
    <div>
      {series.length > 1 && (
        <div style={{ display: "flex", gap: 14, marginBottom: 10 }}>
          {series.map(s => <span key={s.name} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, color: "rgba(233,238,255,.6)" }}><span style={{ width: 9, height: 9, borderRadius: 3, background: s.color }} />{s.name}</span>)}
        </div>
      )}
      <div style={{ position: "relative" }}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={height} preserveAspectRatio="none" style={{ display: "block", overflow: "visible" }}>
          <defs>{built.map((s, si) => s.area && <linearGradient key={si} id={`itg${si}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={s.color} stopOpacity="0.3" /><stop offset="100%" stopColor={s.color} stopOpacity="0" /></linearGradient>)}</defs>
          {[0.5, 1].map((f, i) => <line key={i} x1={PL} x2={W - PR} y1={PT + ih - f * ih} y2={PT + ih - f * ih} stroke="rgba(255,255,255,.06)" strokeWidth="1" />)}
          {built.map((s, si) => s.area && <path key={si} d={s.area} fill={`url(#itg${si})`} />)}
          {built.map((s, si) => <path key={si} d={s.line} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" opacity={s.fill ? 1 : 0.85} />)}
          {hi !== null && <line x1={X(hi)} x2={X(hi)} y1={PT} y2={PT + ih} stroke="rgba(255,255,255,.2)" strokeWidth="1" />}
          {hi !== null && built.map((s, si) => <circle key={si} cx={s.pts[hi][0]} cy={s.pts[hi][1]} r="4" fill="#fff" stroke={s.color} strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
          {labels.map((d, i) => { const bw = iw / Math.max(1, n); return <rect key={i} x={X(i) - bw / 2} y={PT} width={bw} height={ih} fill="transparent" onMouseEnter={() => setHi(i)} onMouseLeave={() => setHi(null)} style={{ cursor: "crosshair" }} />; })}
        </svg>
        <div style={{ position: "relative", height: 14, marginTop: 4 }}>
          {labelIdx.map(i => <span key={i} style={{ position: "absolute", left: `${(X(i) / W) * 100}%`, transform: "translateX(-50%)", fontSize: 9.5, color: "rgba(233,238,255,.35)", whiteSpace: "nowrap" }}>{labels[i]}</span>)}
        </div>
        {hi !== null && (
          <div style={{ position: "absolute", top: -6, left: `${(X(hi) / W) * 100}%`, transform: "translate(-50%,-100%)", pointerEvents: "none", background: "var(--r3-box, rgba(10,14,24,.96))", border: "1px solid rgba(255,255,255,.14)", borderRadius: 8, padding: "6px 10px", whiteSpace: "nowrap", fontSize: 11, boxShadow: "0 8px 20px rgba(0,0,0,.5)", minWidth: 120 }}>
            <div style={{ color: "rgba(233,238,255,.5)", marginBottom: 4 }}>{labels[hi]}</div>
            {series.map(s => <div key={s.name} style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 2 }}><span style={{ width: 7, height: 7, borderRadius: 2, background: s.color }} /><span style={{ color: "rgba(233,238,255,.6)" }}>{s.name}</span><b style={{ color: "#fff", marginLeft: "auto", paddingLeft: 14, fontVariantNumeric: "tabular-nums" }}>{s.data[hi]}</b></div>)}
          </div>
        )}
      </div>
    </div>
  );
}

function InsightOverviewTab({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, orders, filterMode, filterDate, category = "both" }) {
  // Phase 12D: every reads-from-log path also filters by category. Live-order
  // paths (today's day-mode branch) filter by category at point-of-use below.
  const catMatch = (entry) => category === "both" || inferProductType(entry) === category;
  const periodLog = useMemo(
    () => log.filter(e => e.timestamp >= filterStart && e.timestamp < filterEnd && catMatch(e)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [log, filterStart, filterEnd, category]
  );
  const filteredReturns = useMemo(
    () => returnsLog.filter(r => (r.timestamp||"") >= filterStart && (r.timestamp||"") < filterEnd && catMatch(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [returnsLog, filterStart, filterEnd, category]
  );
  const isToday = filterMode === "day" && filterDate === getSADateString();

  // Net Sales + OOS both read insights_log for EVERY period (incl. today) via the
  // shared helpers, so today reconciles with the historical days. The former
  // live-orders "today" paths drifted: OOS undercounted (auto-collect drained
  // status===OUT_OF_STOCK) and Net Sales OVER-counted (an auto-collected OOS
  // order flips to COLLECTED and was wrongly counted as a sale). "ready" /
  // "out_of_stock" log events are immutable and never cross over.
  const netSales = useMemo(
    () => readyEventsForPeriod({ log, returnsLog, filterStart, filterEnd, category }),
    [log, returnsLog, filterStart, filterEnd, category]
  );
  const oosLog = useMemo(
    () => oosEventsForPeriod({ log, returnsLog, filterStart, filterEnd, category }),
    [log, returnsLog, filterStart, filterEnd, category]
  );
  const topProd  = useMemo(() => groupCount(netSales, e => e.productName)[0], [netSales]);
  const hourData = useMemo(() => {
    const counts = {};
    netSales.forEach(e => { const h=new Date(e.timestamp).getHours(); counts[h]=(counts[h]||0)+1; });
    return Array.from({length:24},(_,h)=>({ label:`${h%12||12}${h<12?"am":"pm"}`, value:counts[h]||0 })).filter(c=>c.value>0);
  }, [netSales]);
  const topHour = hourData.reduce((b,c)=>c.value>(b?.value||0)?c:b, null);
  const topProducts = useMemo(() => groupCount(netSales, e => e.productName).slice(0, 7), [netSales]);
  // Aligned net-sales vs out-of-stock over time (hourly today, daily otherwise) —
  // one x-axis, one unit (order counts), so it's a legit two-series overlay.
  const series = useMemo(() => {
    const saDay = ts => new Date(new Date(ts).getTime() + 7200000).toISOString().slice(0, 10);
    const keyOf = ts => isToday ? new Date(ts).getHours() : saDay(ts);
    const labelOf = k => isToday ? `${k % 12 || 12}${k < 12 ? "a" : "p"}` : String(k).slice(5).replace("-", "/");
    const cs = {}, co = {}, set = new Set();
    netSales.forEach(e => { const k = keyOf(e.timestamp); set.add(k); cs[k] = (cs[k] || 0) + 1; });
    oosLog.forEach(e => { const k = keyOf(e.timestamp); set.add(k); co[k] = (co[k] || 0) + 1; });
    let keys = [...set];
    if (!keys.length) return { labels: [], sales: [], oos: [] };
    if (isToday) { const nums = keys.map(Number); const lo = Math.min(8, ...nums), hi = Math.max(18, ...nums); keys = []; for (let h = lo; h <= hi; h++) keys.push(h); }
    else { keys.sort(); const end = new Date(keys[keys.length - 1] + "T00:00:00Z"); const minStart = new Date(end); minStart.setUTCDate(minStart.getUTCDate() - 91); let d = new Date(keys[0] + "T00:00:00Z"); if (d < minStart) d = minStart; /* cap daily bars at the most RECENT ~92 days (anchored to end) — a long Year/All-Time window shows current activity instead of silently truncating to the oldest 92 days */ const out = []; while (d <= end) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); } keys = out; }
    return { labels: keys.map(labelOf), sales: keys.map(k => cs[k] || 0), oos: keys.map(k => co[k] || 0) };
  }, [netSales, oosLog, isToday]);
  // Period-over-period deltas vs the previous equal-length window.
  const deltas = useMemo(() => {
    const a = new Date(filterStart).getTime(), b = new Date(filterEnd).getTime();
    if (!(b > a)) return null;
    const pStart = new Date(a - (b - a)).toISOString(), pEnd = filterStart;
    const cm = e => category === "both" || inferProductType(e) === category;
    return {
      net: readyEventsForPeriod({ log, returnsLog, filterStart: pStart, filterEnd: pEnd, category }).length,
      oos: oosEventsForPeriod({ log, returnsLog, filterStart: pStart, filterEnd: pEnd, category }).length,
      ret: returnsLog.filter(r => (r.timestamp || "") >= pStart && (r.timestamp || "") < pEnd && cm(r)).length,
    };
  }, [log, returnsLog, filterStart, filterEnd, category]);
  const pct = (cur, prev) => prev > 0 ? Math.round((cur - prev) / prev * 100) : null;
  const lostPct = (netSales.length + oosLog.length) > 0 ? Math.round(oosLog.length / (netSales.length + oosLog.length) * 100) : 0;
  const maxHour = Math.max(1, ...hourData.map(h => h.value));
  const GLASS_STOCK = { background: "rgba(255,255,255,.022)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 16 };

  const kpi = (color, glyph, value, label, sub, dv, goodUp) => {
    const show = deltas && dv !== null && dv !== 0;
    const good = (dv > 0) === goodUp;
    return (
      <div style={{ ...GLASS_STOCK, padding: "15px 16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 9 }}>
          <span style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 11, display: "grid", placeItems: "center", background: `${color}22`, border: `1px solid ${color}55`, color, overflow: "hidden" }}>{glyph}</span>
          <div style={{ fontSize: 30, fontWeight: 800, color: "#fff", letterSpacing: "-.02em", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{value}</div>
          {show && <span style={{ marginLeft: "auto", fontSize: 11.5, fontWeight: 800, color: good ? "#4ADE80" : "#F87171", fontVariantNumeric: "tabular-nums" }}>{dv > 0 ? "▲" : "▼"} {Math.abs(dv)}%</span>}
        </div>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: "#fff" }}>{label}</div>
        <div style={{ fontSize: 10.5, color: "rgba(233,238,255,.4)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}{deltas ? " · vs prev" : ""}</div>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* KPI tiles */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(158px, 1fr))", gap: 12 }}>
        {kpi("#4ADE80", <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2L3 6v14a2 2 0 002 2h14a2 2 0 002-2V6l-3-4z" /><line x1="3" y1="6" x2="21" y2="6" /><path d="M16 10a4 4 0 01-8 0" /></svg>, netSales.length, "Net Sales", "Ready − Returns", pct(netSales.length, deltas?.net), true)}
        {kpi("#F87171", <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></svg>, oosLog.length, "Out of Stock", filterLabel, pct(oosLog.length, deltas?.oos), false)}
        {kpi("#4A7FFF", <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 102.13-9.36L1 10" /></svg>, filteredReturns.length, "Returns", filterLabel, pct(filteredReturns.length, deltas?.ret), false)}
        <div style={{ ...GLASS_STOCK, padding: "15px 16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 11, marginBottom: 9 }}>
            <span style={{ width: 40, height: 40, flexShrink: 0, borderRadius: 11, display: "grid", placeItems: "center", background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.12)", overflow: "hidden" }}>
              {topProd ? <ProductThumb name={topProd.label} photoMap={productPhotoMap} size={40} /> : <ProductIcon size={20} />}
            </span>
            <div style={{ fontSize: 30, fontWeight: 800, color: "#fff", letterSpacing: "-.02em", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{topProd?.value || "—"}</div>
          </div>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: "#fff" }}>Top Product</div>
          <div style={{ fontSize: 10.5, color: "rgba(233,238,255,.4)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{topProd?.label || "No orders yet"}</div>
        </div>
      </div>

      {/* Insight strip — demand lost to out-of-stock. */}
      {oosLog.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 13, padding: "13px 16px", borderRadius: 14, background: "linear-gradient(90deg, rgba(248,113,113,.12), rgba(255,255,255,.02))", border: "1px solid rgba(248,113,113,.3)" }}>
          <span style={{ width: 34, height: 34, flexShrink: 0, borderRadius: 10, display: "grid", placeItems: "center", background: "rgba(248,113,113,.16)", border: "1px solid rgba(248,113,113,.4)", color: "#F87171" }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#fff" }}>Lost to out-of-stock</div>
            <div className="sky-small" style={{ fontSize: 11.5, color: "rgba(233,238,255,.55)" }}><b style={{ color: "#F87171" }}>{oosLog.length}</b> orders couldn't be filled — that's <b style={{ color: "#fff" }}>{lostPct}%</b> of demand this period.</div>
          </div>
        </div>
      )}

      {/* Sales vs OOS trend (hero) */}
      <div style={{ ...GLASS_STOCK, padding: "16px 17px 12px" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 12 }}>
          <div style={{ fontSize: 13.5, fontWeight: 750, color: "#fff" }}>Sales vs out-of-stock <span style={{ color: "rgba(233,238,255,.4)", fontWeight: 600 }}>· {filterLabel}</span></div>
          <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.5)" }}>{netSales.length} sold{topHour ? ` · peak ${topHour.label.toUpperCase()}` : ""}</div>
        </div>
        <InsightTrendChart labels={series.labels} series={[
          { name: "Net sales", color: "var(--id-spark)", data: series.sales, fill: true },
          { name: "Out of stock", color: "#F87171", data: series.oos },
        ]} />
      </div>

      {/* Top products + busiest hours */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14 }}>
        <div style={{ ...GLASS_STOCK, padding: "16px 17px" }}>
          <div style={{ fontSize: 13.5, fontWeight: 750, color: "#fff", marginBottom: 12 }}>Top products</div>
          <InsightBarChart items={topProducts} color={BLUE} emptyMsg="No sales yet" photoMap={productPhotoMap} />
        </div>
        <div style={{ ...GLASS_STOCK, padding: "16px 17px" }}>
          <div style={{ fontSize: 13.5, fontWeight: 750, color: "#fff", marginBottom: 14 }}>Busiest hours</div>
          {hourData.length === 0 ? <div style={{ color: "rgba(233,238,255,.3)", textAlign: "center", padding: "1.5rem", fontSize: 13 }}>No sales yet.</div> : (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 5, height: 120 }}>
              {hourData.map((h, i) => {
                const peak = topHour && h.label === topHour.label;
                return (
                  <div key={i} title={`${h.label} · ${h.value}`} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 5, minWidth: 0 }}>
                    <div style={{ fontSize: 9, color: peak ? "#9DBCFF" : "rgba(233,238,255,.35)", fontWeight: 700 }}>{h.value}</div>
                    <div style={{ width: "100%", height: `${Math.max(4, (h.value / maxHour) * 92)}px`, borderRadius: "4px 4px 2px 2px", background: peak ? "var(--id-bar-peak)" : "rgba(74,127,255,.35)" }} />
                    <div style={{ fontSize: 8.5, color: "rgba(233,238,255,.3)", whiteSpace: "nowrap" }}>{h.label}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent activity */}
      <div className="prow" style={{ ...GLASS_STOCK, padding: "16px 17px" }}>
        <div style={{ fontSize: 13.5, fontWeight: 750, color: "#fff", marginBottom: 10 }}>Recent activity <span style={{ color: "rgba(233,238,255,.35)", fontWeight: 600 }}>· {filterLabel}</span></div>
        {periodLog.length === 0
          ? <div style={{ color: "rgba(233,238,255,.3)", textAlign: "center", padding: "1.5rem", fontSize: 13 }}>No activity in this period.</div>
          : periodLog.slice(0, 30).map((e, i) => {
              const ac = INSIGHT_ACTION[e.action] || { color: "#888", bg: "rgba(255,255,255,.06)", label: e.action };
              return (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderTop: i ? "1px solid rgba(255,255,255,.06)" : "none" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <ProductThumb name={e.productName} productId={e.productId} photoMap={productPhotoMap} size={34} />
                    <div style={{ minWidth: 0 }}>
                      <span style={{ fontWeight: 600, color: "#fff", fontSize: "0.88rem" }}>{e.productName}</span>
                      <span style={{ color: "rgba(233,238,255,.35)", marginLeft: "0.4rem", fontSize: "0.78rem" }}>Sz {e.size}</span>
                      <span style={{ marginLeft: "0.4rem", background: ac.bg, color: ac.color, borderRadius: "999px", padding: "1px 8px", fontSize: "0.7rem", fontWeight: 700 }}>{ac.label}</span>
                    </div>
                  </div>
                  <div style={{ color: "rgba(233,238,255,.35)", fontSize: "0.72rem", whiteSpace: "nowrap", flexShrink: 0 }}>
                    #{e.orderNumber} · {new Date(e.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              );
            })}
      </div>
    </div>
  );
}

// ─── INSIGHTS: PRODUCT SEARCH TAB ────────────────────────────────────────────
// Log events carry no id of their own: each object keeps the number it was first given.
const _eventKeys = new WeakMap(); let _eventSeq = 0;
const eventKey = (e) => { let k = _eventKeys.get(e); if (!k) { k = ++_eventSeq; _eventKeys.set(e, k); } return k; };

function InsightProductSearchTab({ log, productPhotoMap, filterStart, filterEnd, category = "both" }) {
  const [query,  setQuery]  = useKept("InsightProductSearchTab.query", "");

  // The period's events once, with the name ready to compare; a letter then only
  // compares names, and the results follow the typing.
  const dq = useDeferredValue(query);
  const inPeriod = useMemo(() => log
    .filter(e => e.timestamp >= filterStart && e.timestamp < filterEnd && (category === "both" || inferProductType(e) === category))
    .map(e => ({ e, name: (e.productName||"").toLowerCase() })), [log, filterStart, filterEnd, category]);
  const filtered = useMemo(() => {
    const q = dq.trim().toLowerCase();
    return (q === "" ? inPeriod : inPeriod.filter(x => x.name.includes(q))).map(x => x.e);
  }, [inPeriod, dq]);

  const placedFiltered  = useMemo(() => filtered.filter(e=>e.action==="placed"), [filtered]);
  const productCounts   = useMemo(() => groupCount(placedFiltered, e=>e.productName), [placedFiltered]);
  const sizeCounts      = useMemo(() => groupCount(placedFiltered, e=>`Size ${formatSize(e.size)}`), [placedFiltered]);
  // Kept the same between letters, so rows already on screen are not drawn again.
  const historyRow = useCallback((e) => {
    const ac=INSIGHT_ACTION[e.action]||{color:"#666",bg:"#333",label:e.action};
    return (
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"0.5rem 0", borderBottom:"1px solid rgba(60,110,255,.08)" }}>
        <div style={{ display:"flex", alignItems:"center", gap:"0.6rem", minWidth:0 }}>
          <ProductThumb name={e.productName} productId={e.productId} photoMap={productPhotoMap} size={32} />
          <div>
            <span style={{ display:"block", fontWeight:"600", color:"#fff", fontSize:"0.85rem" }}>{e.productName}</span>
            <span style={{ color:"#555", fontSize:"0.78rem", whiteSpace:"nowrap" }}>Sz {e.size}</span>
            <span style={{ marginLeft:"0.4rem", background:ac.bg, color:ac.color, borderRadius:"999px", padding:"1px 7px", fontSize:"0.7rem", fontWeight:"600" }}>{ac.label}</span>
          </div>
        </div>
        <div style={{ textAlign:"right", flexShrink:0, marginLeft:10 }}>
          <div style={{ color:"#888", fontSize:"0.75rem" }}>{e.customerName}</div>
          <div style={{ color:"#555", fontSize:"0.7rem", whiteSpace:"nowrap" }}>{new Date(e.timestamp).toLocaleString([],{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})}</div>
        </div>
      </div>
    );
  }, [productPhotoMap]);

  return (
    <div>
      <div style={{ display:"flex", gap:"0.75rem", marginBottom:"1rem", flexWrap:"wrap" }}>
        <input placeholder="Search product name…" value={query} onChange={e=>setQuery(e.target.value)}
          style={{ ...inputStyle, flex:1, minWidth:"180px" }} />
      </div>
      {dq.trim() && (
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"1rem", marginBottom:"1rem" }}>
          <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"1.25rem" }}>
            <div style={{ fontWeight:"700", marginBottom:"0.75rem", color:"#fff", fontSize:"0.9rem" }}>Orders by Product</div>
            <InsightBarChart items={productCounts} color={BLUE} emptyMsg="No orders found" photoMap={productPhotoMap} />
          </div>
          <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"1.25rem" }}>
            <div style={{ fontWeight:"700", marginBottom:"0.75rem", color:"#fff", fontSize:"0.9rem" }}>Size Breakdown</div>
            <InsightBarChart items={sizeCounts} color="#4A7FFF" emptyMsg="No orders found" />
          </div>
        </div>
      )}
      <div className="prow" style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"1.25rem" }}>
        <div style={{ fontWeight:"700", marginBottom:"0.75rem", color:"#fff", fontSize:"0.9rem" }}>
          Order History {query?`· "${query}"`:""}
          <span style={{ color:"#555", marginLeft:"0.5rem", fontWeight:"400", fontSize:"0.8rem" }}>{filtered.length} entries</span>
        </div>
        {filtered.length===0
          ? <div style={{ color:"#444", textAlign:"center", padding:"2rem", fontSize:"0.9rem" }}>No orders found</div>
          : <div style={{ maxHeight:"420px", overflowY:"auto" }}>
              <NearRows items={filtered} keyOf={eventKey} estimate={52} render={historyRow} />
            </div>
        }
      </div>
    </div>
  );
}

// ─── INSIGHTS: OOS TRACKER TAB ────────────────────────────────────────────────
function InsightOOSTrackerTab({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, category = "both" }) {
  // OOS count for EVERY period (incl. today) reads the immutable insights_log
  // (action==="out_of_stock") within [filterStart, filterEnd).
  //
  // This replaces a former today-only branch that derived from LIVE orders
  // filtered by *current* status===OUT_OF_STOCK. That undercounted today: the
  // 8-min TV auto-collect sweep flips OOS→collected, so most of the day's OOS
  // orders had already left OUT_OF_STOCK and dropped out of the count (e.g. 60
  // events → 1 shown). insights_log records every OOS transition (sneaker AND
  // clothing — clothing OOS is logged with action "out_of_stock" by
  // setClothingRefillStatus), so today now matches the historical days exactly.
  // dedupe-by-orderNumber (a flapped order counts once) + exclude returned
  // orderNumbers (if ultimately returned, its OOS transitions don't count —
  // same rule as Net Sales).
  const oosLog = useMemo(
    () => oosEventsForPeriod({ log, returnsLog, filterStart, filterEnd, category }),
    [log, returnsLog, filterStart, filterEnd, category]
  );
  const [openProduct, setOpenProduct] = useKept("InsightOOSTrackerTab.openProduct", null);

  // Group OOS events by product, then by size
  const byProductData = useMemo(() => {
    const map = {};
    oosLog.forEach(e => {
      const name = e.productName || "Unknown";
      if (!map[name]) map[name] = { name, total: 0, sizes: {} };
      map[name].total += 1;
      const sz = e.size || "—";
      map[name].sizes[sz] = (map[name].sizes[sz] || 0) + 1;
    });
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [oosLog]);

  const totalOOS = oosLog.length;

  if (oosLog.length === 0) {
    return (
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
        <ProductIcon size={32} opacity={0.4}/>
        <div style={{ marginTop:12 }}>No out-of-stock events in this period</div>
      </div>
    );
  }

  return (
    <div>
      {/* SUMMARY BOX */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"16px 18px", marginBottom:12, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 24px -12px rgba(0,0,0,.55)" }}>
        <div style={{ fontWeight:800, fontSize:42, color:"#4A7FFF", lineHeight:1, letterSpacing:"-1.5px" }}>{totalOOS}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Total Out of Stock</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{byProductData.length} product{byProductData.length !== 1 ? "s" : ""} affected · {filterLabel}</div>
        </div>
      </div>

      {/* PRODUCT LIST — collapsible rows */}
      <NearRows items={byProductData} keyOf={(p) => p.name} estimate={70} render={(p) => {
          const isOpen = openProduct === p.name;
          const sizes = Object.entries(p.sizes).sort((a, b) => b[1] - a[1]);
          return (
            <div className="prow" style={{ marginBottom:8, background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:12, overflow:"hidden", transition:"all 0.2s" }}>
              <div onClick={() => setOpenProduct(isOpen ? null : p.name)}
                   style={{ display:"flex", alignItems:"center", padding:"12px 14px", cursor:"pointer", gap:12 }}>
                <ProductThumb name={p.name} photoMap={productPhotoMap} size={36}/>
                <div style={{ flex:1, minWidth:0 }}>
                  <div className="sg-nm" style={{ fontWeight:700, fontSize:14, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</div>
                  <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{Object.keys(p.sizes).length} size{Object.keys(p.sizes).length !== 1 ? "s" : ""} affected</div>
                </div>
                <div style={{ background:"rgba(60,110,255,.15)", color:"#4A7FFF", border:"1px solid rgba(255,255,255,.08)", borderRadius:999, padding:"4px 12px", fontSize:13, fontWeight:700 }}>{p.total}</div>
                <span style={{ color:"#4A7FFF", fontSize:14, transition:"transform 0.2s", display:"inline-block", transform: isOpen ? "rotate(90deg)" : "rotate(0deg)" }}>›</span>
              </div>
              {isOpen && (
                <div style={{ borderTop:"1px solid rgba(60,110,255,.1)", padding:"10px 14px 14px", display:"flex", flexWrap:"wrap", gap:6 }}>
                  {sizes.map(([size, count]) => (
                    <div key={size} style={{ background:"rgba(60,110,255,.08)", border:"1px solid rgba(255,255,255,.08)", borderRadius:8, padding:"6px 10px", display:"flex", alignItems:"center", gap:6 }}>
                      <span style={{ fontSize:12, fontWeight:700, color:"#fff" }}>Size <SizeTag size={size} item={p} /></span>
                      <span style={{ background:"rgba(60,110,255,.2)", color:"#4A7FFF", borderRadius:999, padding:"2px 7px", fontSize:10, fontWeight:700 }}>×{count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        }} />
    </div>
  );
}

// ─── INSIGHTS: SIZE POPULARITY TAB ───────────────────────────────────────────
// Phase 12D correction: respects the global Sneaker/Clothing/Both toggle and
// drops entries with no size (Display / Display Partner orders are
// legitimately size-less but used to show up as a "Size undefined" bucket).
// In "Both" mode, sneaker and clothing sizes render as two separate charts
// with their own normalization — the two size systems (numeric 3..11 and
// letters S..XXXL) don't share a meaningful axis.
function InsightSizePopularityTab({ log, filterStart, filterEnd, filterLabel, category = "both" }) {
  const [catFilter, setCat] = useKept("InsightSizePopularityTab.catFilter", "all");
  const catMatch = (e) => category === "both" || inferProductType(e) === category;

  // Demand histogram, NOT fulfilment. Counts `action === "placed"` events
  // (one per cart line at checkout). A subsequent return doesn't erase the
  // customer's expressed intent, so we deliberately do not exclude returned
  // orderNumbers here — but we DO dedupe by orderNumber so a duplicate
  // `placed` write (rare but possible) doesn't inflate the histogram.
  const placed = useMemo(
    () => {
      const raw = log.filter(e => e.action === "placed" && e.timestamp >= filterStart && e.timestamp < filterEnd && e.size && catMatch(e));
      return dedupeByOrderNumber(raw);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [log, filterStart, filterEnd, category]
  );
  const cats   = useMemo(() => ["all", ...new Set(placed.map(e => e.productCategory).filter(Boolean))], [placed]);
  const subset = useMemo(() => catFilter === "all" ? placed : placed.filter(e => e.productCategory === catFilter), [placed, catFilter]);

  // Split by productType so each chart bucketizes only its own size system.
  const sneakerSizes = useMemo(() => {
    const grouped = groupCount(subset.filter(e => inferProductType(e) === "sneaker"), e => e.size);
    return grouped.sort((a, b) => parseFloat(a.label) - parseFloat(b.label));
  }, [subset]);
  const clothingSizes = useMemo(() => {
    const grouped = groupCount(subset.filter(e => inferProductType(e) === "clothing"), e => e.size);
    // compareSizes, not CLOTHING_SIZES.indexOf: a size added later in the
    // Taxonomy tab (5XL, …) sorts into place instead of jumping to the front
    // on indexOf's -1.
    return grouped.sort((a, b) => compareSizes(a.label, b.label));
  }, [subset]);

  const showSneaker  = (category === "sneaker"  || category === "both") && sneakerSizes.length > 0;
  const showClothing = (category === "clothing" || category === "both") && clothingSizes.length > 0;

  // One bar chart panel — shared by both sneaker and clothing renders. Each
  // panel normalizes to its own max so a small clothing group doesn't appear
  // dwarfed by a busy sneaker group when both are shown side-by-side.
  const Panel = ({ heading, sizes }) => {
    const max = sizes.length ? Math.max(...sizes.map(s => s.value)) : 1;
    return (
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:18 }}>
        <div style={{ marginBottom:14 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>{heading}</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{catFilter === "all" ? "All categories" : catFilter} · {sizes.reduce((n, s) => n + s.value, 0)} order{sizes.reduce((n, s) => n + s.value, 0) !== 1 ? "s" : ""} placed</div>
        </div>
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
          {sizes.map(({ label, value }) => {
            const isPeak = value === max;
            const pct = (value / max) * 100;
            return (
              <div key={label} style={{ display:"flex", alignItems:"center", gap:12 }}>
                <div style={{ width:64, color: isPeak ? "#fff" : "rgba(255,255,255,.7)", fontSize:13, fontWeight: isPeak ? 700 : 500 }}>
                  Size <SizeTag size={label} />
                </div>
                <div style={{ flex:1, position:"relative", height:24, background:"rgba(60,110,255,.05)", borderRadius:6, overflow:"hidden" }}>
                  <div style={{
                    width:`${Math.max(2, pct)}%`,
                    height:"100%",
                    background: isPeak
                      ? "var(--id-bar-peak-x)"
                      : "var(--id-bar-x)",
                    boxShadow: isPeak ? "var(--id-peak-glow)" : "none",
                    borderRadius:6,
                    transition:"width 0.4s",
                  }}/>
                </div>
                <div style={{ width:36, textAlign:"right", color: isPeak ? "#4A7FFF" : "rgba(255,255,255,.7)", fontSize:14, fontWeight: isPeak ? 800 : 600 }}>{value}</div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div>
      {/* productCategory free-text pills (existing) — orthogonal to the
          global productType toggle and cascade after it. */}
      <div style={{ marginBottom:14 }}>
        <ChipTabs label="Category" value={catFilter} onChange={setCat} items={cats.map((cat) => ({ id:cat, label: cat === "all" ? "All" : cat }))} />
      </div>

      {/* No data in either group → single empty state. */}
      {!showSneaker && !showClothing && (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
          No orders in this period
        </div>
      )}

      {/* Demand-vs-fulfilment clarification — this tab counts cart checkouts
          (action === "placed"), NOT ready / collected sales. The label makes
          the distinction explicit so the totals here aren't mis-read against
          the Sales Summary / Overview · Net Sales totals. */}
      <div style={{ background:"rgba(60,110,255,.05)", border:"1px solid rgba(60,110,255,.18)", borderRadius:10, padding:"8px 12px", marginBottom:12, color:"rgba(255,255,255,.55)", fontSize:11, lineHeight:1.45 }}>
        Counts orders <strong style={{ color:"#fff" }}>placed at checkout</strong> (demand) — not ready / collected sales. A return doesn't erase the original demand, so totals here will differ from Net Sales.
      </div>

      {/* Two panels in Both mode; one panel in single-category mode. Heading
          carries the "(by demand)" suffix so the metric is unambiguous even
          when the user lands on this tab without reading the intro card. */}
      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
        {showSneaker && (
          <Panel heading={category === "both" ? "Sneaker Sizes (by demand)" : "Size Popularity (by demand)"} sizes={sneakerSizes} />
        )}
        {showClothing && (
          <Panel heading={category === "both" ? "Clothing Sizes (by demand)" : "Size Popularity (by demand)"} sizes={clothingSizes} />
        )}
      </div>
    </div>
  );
}

// ─── INSIGHTS: BUSIEST TIMES TAB ─────────────────────────────────────────────
function InsightBusiestTimesTab({ log, filterStart, filterEnd, filterLabel, category = "both" }) {
  // Same dedupe rule as Size Popularity — one placed event per orderNumber,
  // so a double-fire checkout doesn't bias the hour/day histograms.
  const placed = useMemo(() => {
    const catMatch = (e) => category === "both" || inferProductType(e) === category;
    const raw = log.filter(e => e.action === "placed" && e.timestamp >= filterStart && e.timestamp < filterEnd && catMatch(e));
    return dedupeByOrderNumber(raw);
  }, [log, filterStart, filterEnd, category]);

  // Build all 24 hours (8am-8pm shown), use full hour granularity
  const hourData = useMemo(() => {
    const counts = {};
    placed.forEach(e => { const h=new Date(e.timestamp).getHours(); counts[h]=(counts[h]||0)+1; });
    return Array.from({length:24},(_,h)=>({
      hour: h,
      label: `${h%12||12}${h<12?"a":"p"}`,
      value: counts[h] || 0,
    }));
  }, [placed]);
  const hourMax = Math.max(...hourData.map(d => d.value), 1);
  const peakHour = hourData.reduce((b, c) => c.value > (b?.value || 0) ? c : b, null);

  const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const dayData = useMemo(() =>
    DAYS.map((label,d)=>({ label, value:placed.filter(e=>new Date(e.timestamp).getDay()===d).length })),
  [placed]);
  const dayMax = Math.max(...dayData.map(d => d.value), 1);
  const peakDay = dayData.reduce((b, c) => c.value > (b?.value || 0) ? c : b, null);

  return (
    <div>
      {/* BUSIEST HOURS — vertical bar chart */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:18, marginBottom:12 }}>
        <div style={{ marginBottom:14 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Busiest Hours</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>
            {placed.length === 0
              ? "No orders in this period"
              : <>Peak hour: <span style={{ color:"#4A7FFF", fontWeight:700 }}>{peakHour ? `${peakHour.hour % 12 || 12}${peakHour.hour < 12 ? "AM" : "PM"}` : "—"}</span> · {placed.length} order{placed.length !== 1 ? "s" : ""} total</>}
          </div>
        </div>
        {placed.length > 0 && (
          <div>
            <div style={{ display:"flex", alignItems:"flex-end", gap:3, height:140, padding:"0 4px" }}>
              {hourData.map(d => {
                const isPeak = d.value === hourMax && d.value > 0;
                const pct = d.value === 0 ? 0 : Math.max(6, (d.value / hourMax) * 100);
                return (
                  <div key={d.hour} title={`${d.label} — ${d.value} order${d.value !== 1 ? "s" : ""}`}
                       style={{ flex:1, height:"100%", display:"flex", flexDirection:"column", justifyContent:"flex-end", alignItems:"center" }}>
                    <div style={{
                      width:"100%",
                      height:`${pct}%`,
                      background: d.value === 0 ? "rgba(60,110,255,.04)" : isPeak ? "var(--id-bar-peak)" : "var(--id-bar)",
                      borderRadius:"4px 4px 0 0",
                      boxShadow: isPeak ? "var(--id-peak-glow)" : "none",
                      transition:"height 0.4s",
                    }}/>
                  </div>
                );
              })}
            </div>
            <div style={{ display:"flex", gap:3, marginTop:6, padding:"0 4px" }}>
              {hourData.map(d => (
                <div key={d.hour} style={{ flex:1, textAlign:"center", color: d.value === hourMax && d.value > 0 ? "#4A7FFF" : "rgba(255,255,255,.3)", fontSize:9, fontWeight: d.value === hourMax && d.value > 0 ? 700 : 500 }}>
                  {d.hour % 3 === 0 ? d.label : ""}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* BUSIEST DAYS */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:18 }}>
        <div style={{ marginBottom:14 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Busiest Days</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>
            {placed.length === 0
              ? "No orders in this period"
              : <>Peak day: <span style={{ color:"#4A7FFF", fontWeight:700 }}>{peakDay?.value > 0 ? peakDay.label : "—"}</span></>}
          </div>
        </div>
        <div style={{ display:"flex", alignItems:"flex-end", gap:8, height:120 }}>
          {dayData.map(d => {
            const isPeak = d.value === dayMax && d.value > 0;
            const pct = d.value === 0 ? 0 : Math.max(8, (d.value / dayMax) * 100);
            return (
              <div key={d.label} style={{ flex:1, height:"100%", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"flex-end" }}>
                <div style={{ color: isPeak ? "#4A7FFF" : "rgba(255,255,255,.5)", fontSize:11, fontWeight: isPeak ? 700 : 500, marginBottom:4 }}>{d.value}</div>
                <div style={{
                  width:"100%",
                  height:`${pct}%`,
                  background: d.value === 0 ? "rgba(60,110,255,.04)" : isPeak ? "var(--id-bar-peak)" : "var(--id-bar)",
                  borderRadius:"6px 6px 0 0",
                  boxShadow: isPeak ? "var(--id-peak-glow)" : "none",
                  transition:"height 0.4s",
                }}/>
                <div style={{ color: isPeak ? "#4A7FFF" : "rgba(255,255,255,.4)", fontSize:11, fontWeight: isPeak ? 700 : 500, marginTop:6 }}>{d.label}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── INSIGHTS: RETURNS TAB ───────────────────────────────────────────────────
function InsightReturnsTab({ returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, category = "both" }) {
  const filtered = useMemo(() => {
    const catMatch = (r) => category === "both" || inferProductType(r) === category;
    return returnsLog.filter(r => (r.timestamp||"") >= filterStart && (r.timestamp||"") < filterEnd && catMatch(r));
  }, [returnsLog, filterStart, filterEnd, category]);
  const byProduct = useMemo(() => groupCount(filtered, r => r.productName || "Unknown"),  [filtered]);

  return (
    <div>
      {filtered.length === 0 ? (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
          <ProductIcon size={32} opacity={0.4}/>
          <div style={{ marginTop:12 }}>No returns in this period</div>
        </div>
      ) : (
        <>
          {/* Summary card */}
          <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"16px 18px", marginBottom:12, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 24px -12px rgba(0,0,0,.55)" }}>
            <div style={{ fontWeight:800, fontSize:42, color:"#4A7FFF", lineHeight:1, letterSpacing:"-1.5px" }}>{filtered.length}</div>
            <div style={{ flex:1 }}>
              <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Total Returns</div>
              <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>Items logged via Returns view · {filterLabel}</div>
            </div>
          </div>

          {/* Most returned products bar chart */}
          <div className="prow sg-calm" style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:16, marginBottom:12 }}>
            <div style={{ fontWeight:700, marginBottom:12, color:"#fff", fontSize:13 }}>Most Returned Products</div>
            <InsightBarChart items={byProduct} color={BLUE} photoMap={productPhotoMap} />
          </div>

          {/* Return Log */}
          <div className="prow" style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:16 }}>
            <div style={{ fontWeight:700, marginBottom:10, color:"#fff", fontSize:13 }}>Return Log <span style={{ color:"rgba(255,255,255,.4)", fontWeight:400, fontSize:11 }}>· {filtered.length} entries</span></div>
            <div style={{ maxHeight:"380px", overflowY:"auto" }}>
              {filtered.slice(0, 50).map((r, i) => (
                <div key={i} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"8px 0", borderBottom:"1px solid rgba(60,110,255,.08)" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                    <ProductThumb name={r.productName} photoMap={productPhotoMap} size={32} />
                    <div>
                      <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                        <span style={{ fontWeight:800, fontSize:14, color:"#6A9FFF", letterSpacing:"0.5px" }}>#{r.orderNumber}</span>
                        <span style={{ color:"#ccc", fontWeight:600, fontSize:13 }}>{r.productName}</span>
                      </div>
                      <span style={{ color:"rgba(255,255,255,.4)", fontSize:11 }}>Size <SizeTag size={r.size} item={r} /></span>
                    </div>
                  </div>
                  <div style={{ textAlign:"right", flexShrink:0 }}>
                    <div style={{ color:"rgba(255,255,255,.5)", fontSize:11 }}>{r.customerName}</div>
                    <div style={{ color:"rgba(255,255,255,.3)", fontSize:10 }}>{new Date(r.timestamp).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── INSIGHTS: CLOTHING REFILLS TAB (Phase 12D) ───────────────────────────────
// Demand-signal view of every clothing refill request placed in the active
// date window. Filters orders by productType==="clothing" and createdAt
// inside [filterStart, filterEnd). Read-only. Filters by createdAt only —
// immutable — so historical periods aren't affected by later resolutions or
// undos. Aggregates by (productId, productName); each row shows total units
// requested, per-size breakdown, and last-requested timestamp.
function InsightClothingRefillsTab({ orders, log, productPhotoMap, filterStart, filterEnd, filterLabel, filterMode, filterDate }) {
  // TODAY reads live /orders (real-time, qty present); past windows read
  // insights_log "placed" clothing events — /orders rolls over daily, so the old
  // all-live-orders path undercounted closed windows. Both branches normalise to
  // { productName, size, qty, timestamp } via the shared helper.
  const isToday = filterMode === "day" && filterDate === getSADateString();
  const refillEvents = useMemo(
    () => clothingRefillEventsForPeriod({ isToday, orders, log, filterStart, filterEnd }),
    [isToday, orders, log, filterStart, filterEnd]
  );

  const rows = useMemo(() => {
    const map = {};
    refillEvents.forEach(e => {
      const key = e.productName || "Unknown";
      if (!map[key]) map[key] = { productName: key, total: 0, sizes: {}, lastAt: "" };
      map[key].total += e.qty;
      const sz = e.size || "—";
      map[key].sizes[sz] = (map[key].sizes[sz] || 0) + e.qty;
      if ((e.timestamp || "") > map[key].lastAt) map[key].lastAt = e.timestamp || "";
    });
    return Object.values(map).sort((a, b) => b.total - a.total || b.lastAt.localeCompare(a.lastAt));
  }, [refillEvents]);

  const totalUnits     = rows.reduce((n, r) => n + r.total, 0);
  const totalRequests  = refillEvents.length;
  const distinctProducts = rows.length;

  const fmtAgo = (iso) => {
    if (!iso) return "—";
    const mins = Math.floor((serverNowMs() - new Date(iso).getTime()) / 60000);
    if (mins < 1)    return "just now";
    if (mins < 60)   return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24)    return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30)   return `${days}d ago`;
    const months = Math.floor(days / 30);
    return `${months}mo ago`;
  };

  return (
    <div>
      {/* SUMMARY CARD — mirrors OOS Tracker visual */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"16px 18px", marginBottom:12, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 24px -12px rgba(0,0,0,.55)" }}>
        <div style={{ fontWeight:800, fontSize:42, color:"#4A7FFF", lineHeight:1, letterSpacing:"-1.5px" }}>{totalUnits}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Clothing Units Requested</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{totalRequests} request{totalRequests !== 1 ? "s" : ""} · {distinctProducts} product{distinctProducts !== 1 ? "s" : ""} · {filterLabel}</div>
        </div>
      </div>

      {rows.length === 0 ? (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
          <ProductIcon size={32} opacity={0.4}/>
          <div style={{ marginTop:12 }}>No clothing refill requests in this period</div>
        </div>
      ) : (
        <NearRows items={rows} keyOf={(r) => r.productName} estimate={108} render={(r) => {
            const sizeEntries = Object.entries(r.sizes).sort((a, b) => b[1] - a[1]);
            return (
              <div className="prow" style={{ marginBottom:8, background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:12, padding:"12px 14px" }}>
                <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                  <ProductThumb name={r.productName} photoMap={productPhotoMap} size={40}/>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontWeight:700, fontSize:13, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{r.productName}</div>
                    <div style={{ color:"rgba(255,255,255,.4)", fontSize:10, marginTop:2 }}>last {fmtAgo(r.lastAt)}</div>
                  </div>
                  <div style={{ background:"rgba(60,110,255,.15)", color:"#4A7FFF", border:"1px solid rgba(60,110,255,.35)", borderRadius:999, padding:"4px 12px", fontSize:13, fontWeight:700 }}>×{r.total}</div>
                </div>
                {sizeEntries.length > 0 && (
                  <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:10 }}>
                    {sizeEntries.map(([sz, count]) => (
                      <span key={sz} style={{ display:"inline-flex", alignItems:"center", gap:5, background:"rgba(60,110,255,.08)", border:"1px solid rgba(60,110,255,.22)", borderRadius:7, padding:"3px 9px", fontSize:11, fontWeight:600, color:"#fff" }}>
                        <span><SizeTag size={sz} item={r} /></span>
                        <span style={{ background:"rgba(60,110,255,.2)", color:BLUE_L, borderRadius:999, padding:"0 6px", fontSize:10, fontWeight:700 }}>{count}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          }} />
      )}
    </div>
  );
}

// ─── INSIGHTS: STOCK DEPLETED TAB (Phase 11) ──────────────────────────────────
// Reads partner-order refill tasks resolved as 'stockDepleted' from live orders
// (no separate Firebase log — Phase 9.5 wrote the depletion event onto the
// order itself, so Undo is a single field clear and there's nothing to keep in
// sync). Aggregates by (productName, size) so restock planning sees the most
// frequently depleted SKUs at the top. Sort: count desc, tiebreak by most
// recent depletion desc. Local filters: hub pills + product-name search.
function InsightStockDepletedTab({ orders, log, productPhotoMap, filterStart, filterEnd, filterLabel, filterMode, filterDate }) {
  const [hubFilter, setHubFilter] = useKept("InsightStockDepletedTab.hubFilter", "all");
  const [searchTerm, setSearchTerm] = useKept("InsightStockDepletedTab.searchTerm", "");

  // Day-mode + today uses live orders (no log lag); every other window pulls
  // from insights_log filtered to action="stock_depleted" so past days survive
  // the daily orderNumber reset that overwrites /orders/{id}. Same pattern as
  // InsightOOSTrackerTab. dedupeByOrderNumber handles re-fires from undo-redo.
  const events = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    let raw;
    if (filterMode === "day" && filterDate === getSADateString()) {
      raw = (orders || [])
        .filter(o => o.displayRefillStatus === "stockDepleted")
        .filter(o => {
          const ts = o.displayRefillStockDepletedAt;
          return ts && ts >= filterStart && ts < filterEnd;
        })
        .map(o => ({
          orderNumber:  o.id,
          productName:  o.productName || "Unknown",
          size:         sourceDisplaySize(o) || "—",
          hub:          o.displayRefilledBy || o.displayRefillHub || "—",
          timestamp:    o.displayRefillStockDepletedAt,
        }));
    } else {
      raw = (log || [])
        .filter(e => e.action === "stock_depleted" && e.timestamp >= filterStart && e.timestamp < filterEnd)
        .map(e => ({
          orderNumber:  e.orderNumber,
          productName:  e.productName || "Unknown",
          size:         e.size || "—",
          hub:          e.displayRefilledBy || e.placedAtHub || "—",
          timestamp:    e.timestamp,
        }));
    }
    return dedupeByOrderNumber(raw)
      .filter(e => hubFilter === "all" || e.hub === hubFilter)
      .filter(e => !q || (e.productName || "").toLowerCase().includes(q));
  }, [orders, log, filterStart, filterEnd, filterMode, filterDate, hubFilter, searchTerm]);

  // Group by (product, size), keep total + lastTimestamp + hub set.
  const rows = useMemo(() => {
    const map = {};
    events.forEach(e => {
      const k = `${e.productName}__${e.size}`;
      if (!map[k]) map[k] = { productName: e.productName, size: e.size, count: 0, lastAt: "", hubs: new Set() };
      map[k].count += 1;
      if (e.timestamp > map[k].lastAt) map[k].lastAt = e.timestamp;
      if (e.hub && e.hub !== "—") map[k].hubs.add(e.hub);
    });
    return Object.values(map)
      .map(r => ({ ...r, hubs: [...r.hubs] }))
      .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));
  }, [events]);

  // "X ago" using the same nowTick-free approach as the other Insights tabs —
  // good-enough relative time, recomputed on each render (parent re-renders on
  // filter changes; absolute precision isn't needed).
  const fmtAgo = (iso) => {
    if (!iso) return "—";
    const mins = Math.floor((serverNowMs() - new Date(iso).getTime()) / 60000);
    if (mins < 1)    return "just now";
    if (mins < 60)   return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24)    return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30)   return `${days}d ago`;
    const months = Math.floor(days / 30);
    return `${months}mo ago`;
  };

  const hubLabel = (h) => HUB_LABELS[h] || h;
  // Sections: the hub pills are the registry's hubs in this viewer's sections
  // (Hub 1, Hub 2 for a Section 2 account, as before).
  const { canSee: canSeeDepleted, registry: depletedNet } = useMySections();
  const depletedHubOpts = [["all", "All"], ...warehouseHubGroups(depletedNet, canSeeDepleted)
    .flatMap((g) => g.items).filter((h) => h.id !== TRIAL_HUB).map((h) => [h.id, h.label])];
  const totalEvents = events.length;
  const distinctSkus = rows.length;

  return (
    <div>
      {/* SUMMARY BOX — mirrors InsightOOSTrackerTab layout */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(248,113,113,.6)", borderRadius:14, padding:"16px 18px", marginBottom:12, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 24px -12px rgba(0,0,0,.55)" }}>
        <div style={{ fontWeight:800, fontSize:42, color:"#F87171", lineHeight:1, letterSpacing:"-1.5px" }}>{totalEvents}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Stock Depleted Events</div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:2 }}>{distinctSkus} product–size combo{distinctSkus !== 1 ? "s" : ""} · {filterLabel}</div>
        </div>
      </div>

      {/* HUB FILTER + SEARCH */}
      <div style={{ display:"flex", gap:6, marginBottom:10, flexWrap:"wrap" }}>
        {depletedHubOpts.map(([val, label]) => {
          const on = hubFilter === val;
          return (
            <button key={val} onClick={() => setHubFilter(val)}
                    style={{ padding:"7px 14px", borderRadius:999, fontSize:12, fontWeight:600, cursor:"pointer",
                             background: on ? "var(--sky-fill)" : "rgba(255,255,255,.03)",
                             border: "1px solid " + (on ? "rgba(60,110,255,.5)" : "rgba(255,255,255,.08)"),
                             color: on ? BLUE_L : "rgba(255,255,255,.55)" }}>
              {label}
            </button>
          );
        })}
      </div>
      <div style={{ marginBottom:12 }}>
        <input type="search" placeholder="Search product name…"
               value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
               style={{ width:"100%", boxSizing:"border-box", padding:"9px 12px", borderRadius:10, fontSize:13,
                        background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.1)", color:"#fff",
                        outline:"none" }}/>
      </div>

      {/* EMPTY STATE / LIST */}
      {rows.length === 0 ? (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"3rem", textAlign:"center", color:"rgba(255,255,255,.4)", fontSize:14 }}>
          <ProductIcon size={32} opacity={0.4}/>
          <div style={{ marginTop:12 }}>No display stock depletions in this period{searchTerm || hubFilter !== "all" ? " for the current filters" : ""}.</div>
        </div>
      ) : (
        <NearRows items={rows} keyOf={(r) => `${r.productName}__${r.size}`} estimate={74} render={(r, i) => (
            <div className="prow" style={{ marginBottom:8, background:"rgba(255,255,255,.024)", border:"1px solid rgba(248,113,113,.3)", borderLeft:"3px solid rgba(248,113,113,.6)", borderRadius:12, padding:"12px 14px", display:"flex", alignItems:"center", gap:12 }}>
              <ProductThumb name={r.productName} photoMap={productPhotoMap} size={36}/>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontWeight:700, fontSize:13, color:"#fff", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{r.productName}</div>
                <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:4, flexWrap:"wrap" }}>
                  <span style={{ background:"rgba(60,110,255,.1)", border:"1px solid rgba(255,255,255,.08)", color:"#fff", borderRadius:8, padding:"2px 8px", fontSize:11, fontWeight:600 }}>Size <SizeTag size={r.size} item={r} /></span>
                  {r.hubs.map(h => (
                    <span key={h} style={{ background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", color:"rgba(255,255,255,.6)", borderRadius:8, padding:"2px 8px", fontSize:10, fontWeight:600 }}>{hubLabel(h)}</span>
                  ))}
                  <span style={{ color:"rgba(255,255,255,.4)", fontSize:10 }}>· last {fmtAgo(r.lastAt)}</span>
                </div>
              </div>
              <div style={{ background:"rgba(248,113,113,.15)", color:"#F87171", border:"1px solid rgba(248,113,113,.4)", borderRadius:999, padding:"4px 12px", fontSize:13, fontWeight:700 }}>×{r.count}</div>
            </div>
          )} />
      )}
    </div>
  );
}

// ─── INSIGHTS: SALES SUMMARY TAB ─────────────────────────────────────────────
// Counts orders marked "ready" (not placed), deducts returns for the same
// period, then ranks products by net units sold. Cards are tappable to reveal
// a size breakdown for that product.
function InsightSalesSummaryTab({ log, returnsLog, productPhotoMap, filterStart, filterEnd, filterLabel, orders, filterMode, filterDate, category = "both" }) {
  const [expanded, setExpanded] = useKept("InsightSalesSummaryTab.expanded", new Set());

  // Today (day mode anchored on today's date): derive from live orders so the
  // headline matches Source's "Today's Request" in real time. Historical
  // days + week/month/year/all-time read from insights_log (immutable). Both
  // branches → dedupe by orderNumber + exclude returned orderNumbers so this
  // tab's totals reconcile exactly with Overview · Net Sales.
  // Net entries = "ready" log events for the period (incl. today), deduped by
  // orderNumber with returns excluded — shared with Overview · Net Sales via
  // readyEventsForPeriod, so the two reconcile exactly. The former live-orders
  // "today" path over-counted auto-collected OOS orders (OUT_OF_STOCK→COLLECTED)
  // as sales; "ready" log events never include those.
  const readyLog = useMemo(
    () => readyEventsForPeriod({ log, returnsLog, filterStart, filterEnd, category }),
    [log, returnsLog, filterStart, filterEnd, category]
  );

  const netByProduct = useMemo(() => {
    const map = {};
    readyLog.forEach(e => {
      const name = e.productName || "Unknown";
      map[name] = (map[name] || 0) + 1;
    });
    return map;
  }, [readyLog]);

  const sizesByProduct = useMemo(() => {
    const map = {};
    readyLog.forEach(e => {
      const name = e.productName || "Unknown";
      const sz   = String(e.size || "?");
      if (!map[name]) map[name] = {};
      map[name][sz] = (map[name][sz] || 0) + 1;
    });
    return map;
  }, [readyLog]);

  const ranked = useMemo(() =>
    Object.entries(netByProduct)
      .map(([name, net]) => ({ name, net }))
      .filter(p => p.net > 0)
      .sort((a, b) => b.net - a.net),
    [netByProduct]
  );

  const totalNet   = useMemo(() => ranked.reduce((s, p) => s + p.net, 0), [ranked]);
  const maxNet     = ranked[0]?.net || 1;

  const toggleCard = (name) => {
    setExpanded(prev => {
      const next = new Set(prev);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });
  };

  return (
    <div>
      {/* ── Headline ── */}
      <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:14, padding:"16px 18px", marginBottom:14, display:"flex", alignItems:"center", gap:14, boxShadow:"0 10px 24px -12px rgba(0,0,0,.55)" }}>
        <div style={{ fontWeight:800, fontSize:42, color:BLUE, lineHeight:1, flexShrink:0, letterSpacing:"-1.5px" }}>{totalNet}</div>
        <div style={{ flex:1 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:14 }}>Net Sales · {filterLabel}</div>
          <div style={{ color:"rgba(255,255,255,.5)", fontSize:11, marginTop:3, lineHeight:1.4 }}>Same as Net Sales total above, broken down by product. Ready orders minus returns. {ranked.length} product{ranked.length!==1?"s":""}.</div>
        </div>
      </div>

      {/* ── Ranked product list ── */}
      {ranked.length === 0 ? (
        <div style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"3rem", textAlign:"center", color:"#444", fontSize:"0.9rem" }}>
          No sales recorded in this period
        </div>
      ) : (
        <div className="prow" style={{ background:"rgba(255,255,255,.024)", border:"1px solid rgba(255,255,255,.08)", borderRadius:RADIUS, padding:"1.5rem", display:"flex", flexDirection:"column", gap:"0" }}>
          <NearRows items={ranked} keyOf={(r) => r.name} estimate={74} render={({ name, net }, idx) => {
            const isOpen  = expanded.has(name);
            const sizes   = sizesByProduct[name] || {};
            const sizeRows = Object.entries(sizes)
              .sort((a, b) => parseFloat(a[0]) - parseFloat(b[0]));
            const isLast  = idx === ranked.length - 1;

            return (
              <div
                style={{ borderBottom: isLast ? "none" : "1px solid var(--id-line, #1e1e1e)", paddingTop: idx===0?"0":"0.85rem", paddingBottom:"0.85rem", cursor:"pointer" }}
                onClick={() => toggleCard(name)}>

                {/* ── Card header row ── */}
                <div style={{ display:"flex", alignItems:"center", gap:"0.75rem" }}>
                  {/* Rank */}
                  <span style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", letterSpacing:"0.04em", fontSize:"1rem", color:"#444", width:"1.4rem", textAlign:"right", flexShrink:0 }}>
                    {idx + 1}
                  </span>
                  {/* Thumbnail */}
                  <ProductThumb name={name} photoMap={productPhotoMap} size={44} />
                  {/* Name + count + arrow */}
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"0.35rem" }}>
                      <span className="sg-nm" style={{ fontWeight:"500", color:"#fff", fontSize:"0.9rem", lineHeight:1.25, overflow:"hidden", display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical" }}>{name}</span>
                      <div style={{ display:"flex", alignItems:"center", gap:"0.45rem", flexShrink:0, marginLeft:"0.5rem" }}>
                        <span style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"1.15rem", color: idx===0 ? BLUE : "#ccc", letterSpacing:"0.03em" }}>
                          {net} sold
                        </span>
                        <span className="sg-chev sg-chev--r" style={{ fontSize:"0.65rem", color:"#555", transition:"transform 0.2s", display:"inline-block", transform: isOpen?"rotate(90deg)":"rotate(0deg)" }}>▶</span>
                      </div>
                    </div>
                    <div style={{ background:"rgba(60,110,255,.08)", borderRadius:"4px", height:"8px" }}>
                      <div style={{
                        background: idx === 0 ? "var(--id-bar-peak-x, #3c6eff)" : "var(--id-bar-x, rgba(60,110,255,.4))",
                        borderRadius:"4px",
                        height:"8px",
                        width:`${Math.max(2, (net / maxNet) * 100)}%`,
                        transition:"width 0.4s",
                      }} />
                    </div>
                  </div>
                </div>

                {/* ── Expanded size breakdown ── */}
                {isOpen && (
                  <div style={{ marginTop:"0.75rem", marginLeft:"calc(1.4rem + 44px + 1.5rem)", background:"#0f0f0f", borderRadius:"10px", padding:"0.6rem 0.9rem" }}>
                    {sizeRows.length === 0 ? (
                      <div style={{ color:"#444", fontSize:"0.82rem" }}>No size data</div>
                    ) : sizeRows.map(([sz, count]) => (
                      <div key={sz} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"0.25rem 0", borderBottom:"1px solid rgba(60,110,255,.08)" }}>
                        <span style={{ color:"#888", fontSize:"0.82rem" }}>Size <SizeTag size={sz} /></span>
                        <span style={{ color:BLUE_L, fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"1rem", letterSpacing:"0.03em" }}>{count} sold</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          }} />
        </div>
      )}
    </div>
  );
}

// ─── INSIGHTS VIEW ────────────────────────────────────────────────────────────
// Sidebar icons for the desktop Insights workspace (one per report).
const INSIGHT_TAB_ICON = {
  overview:         <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  sales:            <><path d="M3 17l6-6 4 4 8-8" /><path d="M17 7h4v4" /></>,
  search:           <><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></>,
  oos:              <><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></>,
  sizes:            <><path d="M2 12h20M6 12V8M10 12V6M14 12V6M18 12V8" /></>,
  times:            <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  returns:          <><polyline points="9 14 4 9 9 4" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" /></>,
  "clothing-refills": <path d="M16 4l-4 4-4-4M4 8v12a1 1 0 001 1h14a1 1 0 001-1V8" />,
  depleted:         <><path d="M21 8v13H3V8M1 3h22v5H1z" /><path d="M9 12h6" /></>,
  reorder:          <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15l-1.9-4.1L5.5 9l4.6-1.4L12 3z" />,
};

export function InsightsView({ onExit, ordersHeld = false }) {
  const isDesktop = !useIsNarrow(1024);
  const [tab,        setTab]        = usePersistedTab("insights", "overview");
  const [filterMode, setFilterMode] = useKept("InsightsView.filterMode", "day");
  const [filterDate, setFilterDate] = useKept("InsightsView.filterDate", () => getSADateString());
  // Phase 12D: product-type filter ("sneaker" | "clothing" | "both"). Applied
  // in 6 of 9 tabs; hidden on tabs where it doesn't make sense (sizes,
  // depleted, clothing-refills).
  const category = "both";   // category toggle removed — reports show all types
  // Phase 14C: top-level store filter — slices every Insights tab to a
  // subset of events tagged with placedAtHub. "all" is current behavior,
  // "central" keeps hub1/hub2 events, "pine" keeps hub3 events. Events
  // missing placedAtHub (pre-14B history) are excluded by Central/Pine
  // until the backfill stamps them.
  const [storeFilter, setStoreFilter] = useKept("InsightsView.storeFilter", "all");
  const [auditOpen,  setAuditOpen]  = useState(false);
useOpenAtTop(`${storeFilter}|${filterMode}|${filterDate}`);
  const touchStartX = useRef(null);
  const returnsLog = useReturnsLog();
  const products   = useProducts();
  // Unscoped read: held like the main feed while the record cannot vouch for
  // "no shop pin" (a saved copy without destShop — CodeRabbit, #1027).
  const orders     = useOrders(null, !ordersHeld);

  // Compute filterStart / filterEnd (exclusive) / filterLabel from mode + anchor date.
  const { filterStart, filterEnd, filterLabel } = useMemo(() => {
    // All Time short-circuit — sentinel ISO strings that pass every
    // existing `iso >= filterStart && iso < filterEnd` comparison in tabs.
    // Day-mode special branches naturally skip because filterMode !== "day".
    if (filterMode === "all") {
      return {
        filterStart: "0000-01-01T00:00:00.000Z",
        filterEnd:   "9999-12-31T23:59:59.999Z",
        filterLabel: "All Time",
      };
    }
    const base = dateStrToLocal(filterDate);
    let start, end, label;
    if (filterMode === "day") {
      start = new Date(base); start.setHours(0,0,0,0);
      end   = new Date(base); end.setDate(end.getDate()+1); end.setHours(0,0,0,0);
      label = filterDate === getSADateString() ? "today"
        : base.toLocaleDateString([], { day:"numeric", month:"short", year:"numeric" });
    } else if (filterMode === "week") {
      const dow = (base.getDay()+6)%7;
      start = new Date(base); start.setDate(base.getDate()-dow); start.setHours(0,0,0,0);
      end   = new Date(start); end.setDate(start.getDate()+7);
      const sunday = new Date(end.getTime()-1);
      const fmt = d => `${d.getDate()} ${_MONTHS[d.getMonth()].slice(0,3)}`;
      label = `${fmt(start)} – ${fmt(sunday)}`;
    } else if (filterMode === "month") {
      start = new Date(base.getFullYear(), base.getMonth(), 1);
      end   = new Date(base.getFullYear(), base.getMonth()+1, 1);
      label = `${_MONTHS[base.getMonth()]} ${base.getFullYear()}`;
    } else {
      // year
      start = new Date(base.getFullYear(), 0, 1);
      end   = new Date(base.getFullYear()+1, 0, 1);
      label = `${base.getFullYear()}`;
    }
    return { filterStart: start.toISOString(), filterEnd: end.toISOString(), filterLabel: label };
  }, [filterMode, filterDate]);

  // ─── THE LOG, WINDOWED ────────────────────────────────────────────────────
  // This used to be `useInsightsLog()` — all 35.99 MB of /insights_log, on
  // every mount, whichever period was selected. It now reads the window that
  // is actually on screen: rollup nodes for the finished days, a bounded live
  // read for today and for a partial day at an edge. Same events, same order,
  // same numbers (src/insights/rollupWindow.test.js proves that against a real
  // trading day); the selectors below are untouched.
  //
  // saDay, not a clock: this is an effect dependency, and a till is left open
  // across midnight, so the day boundary has to move without the read re-running
  // on every render. Same helper the other two all-time screens use.
  const insightsSaDay = useSaDayTick();
  const insightsAuthReady = useAuthReady();
  // ── THE WINDOW IS WIDER THAN THE ONE ON SCREEN, ON PURPOSE ───────────────
  // The Overview KPIs carry a "vs previous" figure, and it is computed by
  // running the same selectors over the PREVIOUS equal-length window
  // (InsightOverviewTab's `deltas`). With an array holding only the selected
  // period those chips read zero and vanish — a rendered figure quietly
  // changing, which is the one thing this work is not allowed to do. So the
  // read covers the period AND the period before it, and every selector still
  // filters to its own bounds exactly as before. (Fable-vs-spec review.)
  const logStart = useMemo(() => {
    const a = Date.parse(filterStart);
    const b = Date.parse(filterEnd);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return filterStart;
    const prev = a - (b - a);
    // The All Time sentinel is already before everything; doubling it just
    // overflows into an unusable date.
    if (!Number.isFinite(prev) || prev < 0) return filterStart;
    return new Date(prev).toISOString();
  }, [filterStart, filterEnd]);
  const { log, totals: logTotals } = useInsightsWindow({
    startIso: logStart,
    endIso: filterEnd,
    allTime: filterMode === "all",
    enabled: insightsAuthReady,
    saDay: insightsSaDay,
  });

  // Pre-filter the three event streams by storeFilter so every downstream
  // tab/audit consumes an already-narrowed slice. dedupeByOrderNumber and
  // excludeReturnedOrderNumbers continue to operate on whatever passes through.
  // Central treats missing placedAtHub as Central — historical events
  // pre-date Phase 14B and were all placed in the central universe, so the
  // filter is self-healing without a backfill. Pine stays strict.
  // Stores are now three: Marathon PE, Trophy, Pine. Events tag placedAtHub
  // (hub1/hub2 = the central pair, hub3 = Pine) and newer ones a destShop. Pine =
  // hub3. Trophy = events explicitly tagged trophy. Marathon PE = the main store:
  // its own destShop OR the untagged central history (so nothing goes missing).
  // Sections: the SHOP decides now, not the hub — Hub 3 serves Pine and
  // Concrete. The predicate is the day rollup's own storeBucketOf (through
  // insightsStoreMatcher), so this filter and the stored per-store counts are
  // one definition. Untagged history still reads: hub3 → Pine, the rest →
  // Marathon PE.
  const matchesStore = useMemo(() => insightsStoreMatcher(storeFilter), [storeFilter]);
  const { canSee: canSeeIns, registry: insNet } = useMySections();
  const filteredLog        = useMemo(() => log.filter(matchesStore),         [log, matchesStore]);
  // ─── "N EVENTS IN VIEW" IS NOT THE WINDOW'S COUNT ────────────────────────
  // It never was: it counted every event this store has ever logged, sliced by
  // the store filter, whatever period was selected. The log array no longer
  // holds all of history, so the number comes from the counter the rollup
  // sweep keeps over its own walk — the same arithmetic over the same events,
  // and a few hundred bytes instead of 35.99 MB.
  //
  // THE FALLBACK COUNTS THE PERIOD, NOT THE ARRAY. Before the rollup is
  // readable there is no all-time figure to show, so this counts what is
  // loaded — and what is loaded is the selected period PLUS the previous one,
  // because the Overview deltas need it. Counting `filteredLog` would show
  // close to double. It is still not the all-time number the label promises;
  // it is the closest honest thing available until the rule is pasted, and the
  // rollup doc says so. (Sonnet architect re-review.)
  const allTimeEventCount = useMemo(() => {
    if (logTotals) {
      if (storeFilter === "all") return logTotals.n;
      const key = insightsBucketKey(storeFilter);
      return Number(logTotals[key]) || 0;
    }
    return filteredLog.filter(
      (e) => e && e.timestamp >= filterStart && e.timestamp < filterEnd,
    ).length;
  }, [logTotals, storeFilter, filteredLog, filterStart, filterEnd]);
  const filteredReturnsLog = useMemo(() => returnsLog.filter(matchesStore),  [returnsLog, matchesStore]);
  const filteredOrders     = useMemo(() => orders.filter(matchesStore),      [orders, matchesStore]);

  // ── ORDER AUDIT — runs in-memory, renders to a modal ─────────────────────
  // Phase 14C: respects the storeFilter via filteredOrders / filteredReturnsLog,
  // so the audit reflects the same slice the user is viewing.
  const audit = useMemo(() => {
    const today = getSADateString();
    // "display_request" = a wall-walk display refill task (displayRequestCore.js):
    // a known state with no customer half, not a corrupt status.
    const KNOWN = new Set(["ready","collected","out_of_stock","tomorrow","on_hold","incoming","coming_tomorrow","display_request"]);
    const onTodayCreated = filteredOrders.filter(o => o.createdAt && o.createdAt.slice(0,10) === today);

    // Status distributions
    const byStatusAll = {};
    const byStatusToday = {};
    filteredOrders.forEach(o => {
      const s = o.status === undefined ? "(undefined)" : (o.status || "(empty)");
      byStatusAll[s] = (byStatusAll[s] || 0) + 1;
    });
    onTodayCreated.forEach(o => {
      const s = o.status === undefined ? "(undefined)" : (o.status || "(empty)");
      byStatusToday[s] = (byStatusToday[s] || 0) + 1;
    });

    // Order number gaps + duplicates. Sneaker orders only — clothing "Shop
    // Refill" ids are R{n}-{i} (their own counter), which would digit-strip to
    // bogus numbers (R001-1 → 11) and fake duplicates/gaps in this sneaker audit.
    const todayNums = onTodayCreated
      .filter(o => o.customerName !== "Shop Refill")
      // The SHARED 001–999 sequence only. A store with its own sequence keys
      // its orders "P001": digit-stripped that is 1, a fake duplicate of "001".
      .filter(o => isSharedSequenceOrderKey(o.id))
      .map(o => parseInt(String(o.id).replace(/[^0-9]/g, ""), 10))
      .filter(n => !isNaN(n));
    const minNum = todayNums.length ? Math.min(...todayNums) : null;
    const maxNum = todayNums.length ? Math.max(...todayNums) : null;
    const present = new Set(todayNums);
    const gaps = [];
    if (minNum !== null && maxNum !== null) {
      for (let i = minNum; i <= maxNum; i++) if (!present.has(i)) gaps.push(i);
    }
    const dupCount = {};
    todayNums.forEach(n => { dupCount[n] = (dupCount[n] || 0) + 1; });
    const dups = Object.entries(dupCount).filter(([, c]) => c > 1).map(([n, c]) => ({ orderNumber: n, count: c }));

    const ordersNoStatus = onTodayCreated.filter(o => !o.status || String(o.status).trim() === "");
    const ordersUnknownStatus = onTodayCreated.filter(o => o.status && !KNOWN.has(o.status));
    const softDeleted = onTodayCreated.filter(o => o.deleted === true || o.removed === true || o.archived === true);
    const multiStamp = onTodayCreated.filter(o => {
      const stamps = [o.readyAt, o.outOfStockAt, o.comingTomorrowAt].filter(Boolean);
      return stamps.length > 1;
    });

    const ready     = onTodayCreated.filter(o => o.status === STATUS.READY).length;
    const collected = onTodayCreated.filter(o => o.status === STATUS.COLLECTED).length;
    const oos       = onTodayCreated.filter(o => o.status === STATUS.OUT_OF_STOCK).length;
    const tomorrow  = onTodayCreated.filter(o => o.status === STATUS.COMING_TOMORROW).length;
    const incoming  = onTodayCreated.filter(o => o.status === STATUS.INCOMING).length;
    const sumByStatus = ready + collected + oos + tomorrow + incoming;

    const accounted = new Set([STATUS.READY, STATUS.COLLECTED, STATUS.OUT_OF_STOCK, STATUS.COMING_TOMORROW, STATUS.INCOMING, "display_request"]);
    const unaccounted = onTodayCreated.filter(o => !accounted.has(o.status));

    const returnsToday = filteredReturnsLog.filter(r => (r.timestamp||"").slice(0,10) === today).length;

    return {
      today,
      totalAll: filteredOrders.length,
      totalToday: onTodayCreated.length,
      byStatusAll, byStatusToday,
      minNum, maxNum, gaps, dups,
      ordersNoStatus, ordersUnknownStatus, softDeleted, multiStamp, unaccounted,
      ready, collected, oos, tomorrow, incoming, sumByStatus,
      diff: onTodayCreated.length - sumByStatus,
      returnsToday,
      netSales: (ready + collected) - returnsToday,
    };
  }, [filteredOrders, filteredReturnsLog]);


  // Build name → { photoUrl, photo } lookup for thumbnail display in every tab.
  // Also indexes by normalized name (lowercase, collapsed spaces, no spaces around
  // hyphens) so old order names that drifted from the catalog still resolve.
  const productPhotoMap = useMemo(() => {
    const normKey = s => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\s*-\s*/g, '-');
    const map = {}, byId = {};
    products.forEach(p => {
      if (!p.name) return;
      const entry = { id: p.id, photoUrl: p.photoUrl || null, photo: p.photo || "", photoUpdatedAt: p.photoUpdatedAt, thumbAt: p.thumbAt };
      map[p.name] = entry;
      map[normKey(p.name)] = entry;
      if (p.id) byId[p.id] = entry;
    });
    map[PHOTO_MAP_BY_ID] = byId;
    return map;
  }, [products]);

  // Password gate removed — access is governed by the Insights role permission.
  const handleExit = () => { onExit(); };

  const TABS = [
    { key:"overview",         label:"Overview" },
    { key:"sales",            label:"Sales Summary" },
    { key:"search",           label:"Product Search" },
    { key:"oos",              label:"Out of Stock" },
    { key:"sizes",            label:"Size Popularity" },
    { key:"times",            label:"Busiest Times" },
    { key:"returns",          label:"Returns" },
    { key:"clothing-refills", label:"Clothing Refills" },
    { key:"depleted",         label:"Stock Depleted" },
    { key:"reorder",          label:"AI Reorder" },
  ];
  const tabKeys = TABS.map(t => t.key);

  const handleSwipe = (e) => {
    if (touchStartX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(dx) < 50) return;
    const idx = tabKeys.indexOf(tab);
    if (dx < 0 && idx < tabKeys.length - 1) setTab(tabKeys[idx + 1]); // left → next
    if (dx > 0 && idx > 0)                  setTab(tabKeys[idx - 1]); // right → prev
  };

  // Shared tab content — rendered by both the desktop workspace and mobile.
  const content = (
    <>
      {tab==="overview"         && <InsightOverviewTab        log={filteredLog} returnsLog={filteredReturnsLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} orders={filteredOrders} filterMode={filterMode} filterDate={filterDate} category={category} />}
      {tab==="sales"            && <InsightSalesSummaryTab    log={filteredLog} returnsLog={filteredReturnsLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} orders={filteredOrders} filterMode={filterMode} filterDate={filterDate} category={category} />}
      {tab==="search"           && <InsightProductSearchTab   log={filteredLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} category={category} />}
      {tab==="oos"              && <InsightOOSTrackerTab      log={filteredLog} returnsLog={filteredReturnsLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} category={category} />}
      {tab==="sizes"            && <InsightSizePopularityTab  log={filteredLog} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} category={category} />}
      {tab==="times"            && <InsightBusiestTimesTab    log={filteredLog} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} category={category} />}
      {tab==="returns"          && <InsightReturnsTab         returnsLog={filteredReturnsLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} category={category} />}
      {tab==="clothing-refills" && <InsightClothingRefillsTab orders={filteredOrders} log={filteredLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} filterMode={filterMode} filterDate={filterDate} />}
      {tab==="depleted"         && <InsightStockDepletedTab   orders={filteredOrders} log={filteredLog} productPhotoMap={productPhotoMap} filterStart={filterStart} filterEnd={filterEnd} filterLabel={filterLabel} filterMode={filterMode} filterDate={filterDate} />}
      {tab==="reorder"          && <InsightReorderTab          productPhotoMap={productPhotoMap} />}
    </>
  );

  // Segmented control — one grouped track, active segment lit. Cleaner than a
  // row of separate pills, and reused for store + category.
  const STORE_OPTS = insightsStoreOptions(insNet, canSeeIns, (s) => SHOP_LABELS[s] || s);
  const seg = (options, val, setVal) => (
    <div style={{ display: "inline-flex", background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12, padding: 3, gap: 2 }}>
      {options.map(([v, l]) => {
        const on = val === v;
        return (
          <button key={v} onClick={() => setVal(v)}
            style={{ border: 0, background: on ? "var(--sky-fill)" : "transparent", color: on ? "#fff" : "rgba(233,238,255,.5)",
                     fontSize: 12, fontWeight: 700, padding: "7px 14px", borderRadius: 9, cursor: "pointer", fontFamily: FONT,
                     boxShadow: on ? "0 0 8px rgba(60,110,255,.3)" : "none", whiteSpace: "nowrap" }}>{l}</button>
        );
      })}
    </div>
  );
  const storePills = () => (tab === "reorder" ? null : seg(STORE_OPTS, storeFilter, setStoreFilter));
  const auditBtn = (
    <button onClick={() => setAuditOpen(true)}
      style={{ background: audit.diff !== 0 ? "rgba(248,113,113,.12)" : "rgba(74,127,255,.08)",
               border: audit.diff !== 0 ? "1px solid rgba(248,113,113,.4)" : "1px solid rgba(74,127,255,.3)",
               color: audit.diff !== 0 ? "#F87171" : "#9DBCFF", borderRadius:11, padding:"9px 14px", fontSize:12.5, fontWeight:700, cursor:"pointer",
               display:"flex", alignItems:"center", justifyContent:"center", gap:8, whiteSpace:"nowrap", fontFamily:FONT }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 9v2m0 4h.01M5 19h14a2 2 0 002-2v-1a8 8 0 10-16 0v1a2 2 0 002 2z"/></svg>
      Run Order Audit{audit.diff !== 0 && <span style={{ fontWeight:800 }}>· {audit.diff}</span>}
    </button>
  );

  // ── DESKTOP INSIGHTS WORKSPACE (≥1024px) — sidebar of views + a filter toolbar
  //    over the active report. Mobile keeps the tab strip below. ──
  if (isDesktop) {
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"236px minmax(0,1fr)", overflow:"hidden" }}>
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 13px 16px", display:"flex", flexDirection:"column", gap:3, overflow:"auto" }}>
          <div data-legacy-header="" style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 9px 6px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button className="one-back" onClick={handleExit} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.6)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT, marginBottom:8 }}>← Exit</button>
          <div style={{ fontSize:9, letterSpacing:".2em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", padding:"10px 9px 6px", fontWeight:700 }}>Reports</div>
          {TABS.map(t => {
            const on = tab === t.key;
            return (
              <button key={t.key} onClick={() => setTab(t.key)}
                style={{ display:"flex", alignItems:"center", gap:11, width:"100%", textAlign:"left", cursor:"pointer", fontFamily:FONT, fontSize:13, fontWeight:600, borderRadius:10, padding:"9px 11px",
                         background: on ? "var(--sky-fill)" : "transparent", border: on ? "1px solid rgba(74,127,255,.42)" : "1px solid transparent",
                         color: on ? "#9DBCFF" : "rgba(233,238,255,.55)" }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink:0, opacity:.9 }}>{INSIGHT_TAB_ICON[t.key] || <path d="M4 20V10M10 20V4M16 20v-7" />}</svg>
                <span style={{ flex:1 }}>{t.label}</span>
              </button>
            );
          })}
          <div style={{ flex:1 }} />
          <div style={{ padding:"9px 11px", borderRadius:11, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", fontSize:11, color:"rgba(233,238,255,.5)" }}>
            <span style={{ color:"#9DBCFF", fontWeight:800, fontVariantNumeric:"tabular-nums" }}>{allTimeEventCount.toLocaleString()}</span> events in view
          </div>
        </aside>

        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 28px 14px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4 }}>{(TABS.find(t=>t.key===tab)||{}).label || "Insights"}</div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.5)", marginTop:3 }}>Internal insights · {filterLabel}</div>
            <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap", marginTop:14 }}>
              {storePills()}
              <div style={{ flex:1 }} />
              {auditBtn}
            </div>
            {tab !== "reorder" && (
              <div style={{ marginTop:12 }}>
                <InsightsDatePicker mode={filterMode} setMode={setFilterMode} dateStr={filterDate} setDateStr={setFilterDate} />
              </div>
            )}
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"18px 28px 48px" }}>
            <div style={{ maxWidth:1080, margin:"0 auto" }}>{content}</div>
          </div>
        </div>
        {auditOpen && <AuditModal audit={audit} onClose={() => setAuditOpen(false)} />}
      </div>
    );
  }

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:430, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
      {/* The header above carries Back and the title now; the old "← Exit · TITLE" bar said both again (S161). */}
      <div style={{ padding:"8px var(--id-edge) 0" }}>
        <ChipTabs sections label="Insights sections" value={tab} onChange={setTab} items={TABS.map((t) => ({ id:t.key, name:t.label, label:t.label.replace(/ Summary$/, "").replace(/^Product Search$/, "Search") }))} />
        {/* Store filter. Hidden on the AI Reorder tab (global analysis, not store-sliced). */}
        <div className="id-join id-join--fill" role="group" aria-label="Store" style={{ marginTop:8, display: tab === "reorder" ? "none" : undefined }}>
          {STORE_OPTS.map(([val, label]) => <button key={val} type="button" aria-pressed={storeFilter === val} onClick={() => setStoreFilter(val)}>{label}</button>)}
        </div>
      </div>
      {/* Date picker is hidden on the reorder tab — InsightReorderTab does not
          consume filterMode/filterDate, so showing it would imply a filter that
          is actually a no-op. CR finding (outside-diff). */}
      {tab !== "reorder" && (
        <InsightsDatePicker mode={filterMode} setMode={setFilterMode} dateStr={filterDate} setDateStr={setFilterDate} />
      )}

      {/* Order Audit button — admin-protected (Insights password gate already passed) */}
      <div style={{ padding:`${tab === "reorder" ? 12 : 0}px var(--id-edge) 12px`, display:"flex", alignItems:"center", justifyContent:"space-between", gap:12 }}>
        <span className="id-quiet">{allTimeEventCount} entries</span>
        <button type="button" className="id-btn" onClick={() => setAuditOpen(true)} style={{ display:"inline-flex", alignItems:"center", gap:8, color: audit.diff !== 0 ? "var(--sky-bad)" : undefined }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 9v2m0 4h.01M5 19h14a2 2 0 002-2v-1a8 8 0 10-16 0v1a2 2 0 002 2z"/></svg>
          Run Order Audit
          {audit.diff !== 0 && <span style={{ marginLeft:4, fontSize:11, fontWeight:700 }}>· {audit.diff} unaccounted</span>}
        </button>
      </div>

      <div style={{ padding:"0 var(--id-edge) 16px" }}
        onTouchStart={e => { touchStartX.current = e.touches[0].clientX; }}
        onTouchEnd={handleSwipe}>
        {content}
      </div>

      {/* AUDIT MODAL */}
      {auditOpen && <AuditModal audit={audit} onClose={() => setAuditOpen(false)} />}
    </div>
  );
}
export default InsightsView;

// ─── AUDIT MODAL ──────────────────────────────────────────────────────────────
function AuditModal({ audit, onClose }) {
  const Section = ({ title, children, count, danger }) => (
    <div style={{ marginBottom:16, background:"rgba(4,5,10,1)", border: danger ? "1px solid rgba(248,113,113,.4)" : "1px solid rgba(60,110,255,.2)", borderRadius:10, padding:14 }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
        <div style={{ fontSize:12, fontWeight:700, color: danger ? "#F87171" : "#4A7FFF", textTransform:"uppercase", letterSpacing:"0.8px" }}>{title}</div>
        {count != null && <div style={{ fontSize:11, fontWeight:700, color:"#fff", background: danger ? "rgba(248,113,113,.2)" : "rgba(60,110,255,.2)", padding:"2px 9px", borderRadius:999 }}>{count}</div>}
      </div>
      {children}
    </div>
  );
  const Row = ({ label, value, highlight }) => (
    <div style={{ display:"flex", justifyContent:"space-between", padding:"4px 0", borderBottom:"1px solid rgba(255,255,255,.05)" }}>
      <span style={{ color:"rgba(255,255,255,.6)", fontSize:12 }}>{label}</span>
      <span style={{ color: highlight ? "#F87171" : "#fff", fontSize:12, fontWeight:600 }}>{value}</span>
    </div>
  );
  const fmt = (s) => s ? String(s).slice(0, 19).replace("T", " ") : "—";

  const OrderTable = ({ orders }) => {
    if (!orders.length) return <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, padding:"4px 0" }}>None.</div>;
    return (
      <div style={{ overflowX:"auto", marginTop:6 }}>
        <table style={{ width:"100%", fontSize:10, borderCollapse:"collapse", color:"#ddd" }}>
          <thead>
            <tr style={{ color:"rgba(255,255,255,.5)" }}>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>#</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>status</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>customer</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>product</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>created</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>readyAt</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>collectedAt</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>oosAt</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>tomorrowAt</th>
              <th style={{ textAlign:"left", padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.1)" }}>flags</th>
            </tr>
          </thead>
          <tbody>
            {orders.map(o => (
              <tr key={o.id}>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)", color:"#6A9FFF", fontWeight:700 }}>{o.id}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)", color: o.status ? "#fff" : "#F87171" }}>{o.status === undefined ? "(undefined)" : (o.status || "(empty)")}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{o.customerName || "—"}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{(o.productName || "—") + (o.size ? ` Sz${formatSize(o.size, o)}` : "")}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.createdAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.readyAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.collectedAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.outOfStockAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)" }}>{fmt(o.comingTomorrowAt)}</td>
                <td style={{ padding:"4px 6px", borderBottom:"1px solid rgba(255,255,255,.04)", fontSize:9, color:"#F87171" }}>
                  {[o.deleted&&"deleted", o.removed&&"removed", o.archived&&"archived"].filter(Boolean).join(",") || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:9999, display:"flex", alignItems:"flex-start", justifyContent:"center", padding:"calc(20px + env(safe-area-inset-top, 0px)) 8px calc(20px + env(safe-area-inset-bottom, 0px))", overflowY:"auto" }}
         onClick={onClose}><SheetBack onClose={onClose} />
      <div onClick={e => e.stopPropagation()}
           style={{ width:"100%", maxWidth:560, background:"#000", border:"1px solid rgba(60,110,255,.4)", borderRadius:14, padding:16, color:"#fff", fontFamily:FONT, boxShadow:"0 0 24px rgba(60,110,255,.2)" }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:12, paddingBottom:10, borderBottom:"1px solid rgba(60,110,255,.2)" }}>
          <div>
            <div style={{ fontSize:14, fontWeight:800, color:"#fff" }}>Order Audit</div>
            <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", marginTop:2 }}>{audit.today} · live snapshot</div>
          </div>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)", color:"#fff", borderRadius:8, padding:"6px 12px", fontSize:12, cursor:"pointer" }}>Close</button>
        </div>

        {/* Reconciliation */}
        <Section title="Reconciliation (today)" danger={audit.diff !== 0} count={audit.diff !== 0 ? `Δ ${audit.diff}` : "OK"}>
          <Row label="Total orders in Firebase (all dates)" value={audit.totalAll} />
          <Row label="Orders created today (createdAt)" value={audit.totalToday} />
          <Row label="READY" value={audit.ready} />
          <Row label="COLLECTED" value={audit.collected} />
          <Row label="OUT_OF_STOCK" value={audit.oos} />
          <Row label="COMING_TOMORROW" value={audit.tomorrow} />
          <Row label="INCOMING" value={audit.incoming} />
          <Row label="Sum of all 5 statuses" value={audit.sumByStatus} />
          <Row label="Diff (unaccounted)" value={audit.diff} highlight={audit.diff !== 0} />
          <Row label="Returns logged today" value={audit.returnsToday} />
          <Row label="Net Sales (READY+COLLECTED − returns)" value={audit.netSales} />
        </Section>

        {/* Status distribution */}
        <Section title="Status distribution — today" count={audit.totalToday}>
          {Object.entries(audit.byStatusToday).sort((a,b) => b[1] - a[1]).map(([s, c]) => (
            <Row key={s} label={s} value={c} />
          ))}
        </Section>

        <Section title="Status distribution — all orders" count={audit.totalAll}>
          {Object.entries(audit.byStatusAll).sort((a,b) => b[1] - a[1]).map(([s, c]) => (
            <Row key={s} label={s} value={c} />
          ))}
        </Section>

        {/* Order number gaps + dups */}
        <Section title="Order number gaps (today)" count={audit.gaps.length} danger={audit.gaps.length > 0}>
          <Row label="Range" value={audit.minNum != null ? `#${audit.minNum} → #${audit.maxNum}` : "—"} />
          <Row label="Span" value={audit.minNum != null ? (audit.maxNum - audit.minNum + 1) : 0} />
          <Row label="Found" value={audit.totalToday} />
          <Row label="Missing" value={audit.gaps.length} highlight={audit.gaps.length > 0} />
          {audit.gaps.length > 0 && (
            <div style={{ marginTop:8, padding:8, background:"rgba(248,113,113,.06)", border:"1px solid rgba(248,113,113,.2)", borderRadius:6, color:"#F87171", fontSize:11, wordBreak:"break-all" }}>
              {audit.gaps.map(n => `#${n.toString().padStart(3,"0")}`).join("  ")}
            </div>
          )}
        </Section>

        <Section title="Duplicate order numbers" count={audit.dups.length} danger={audit.dups.length > 0}>
          {audit.dups.length === 0 ? <div style={{ color:"rgba(255,255,255,.4)", fontSize:11 }}>None.</div> :
            audit.dups.map(d => <Row key={d.orderNumber} label={`#${d.orderNumber}`} value={`${d.count}×`} highlight />)}
        </Section>

        {/* Anomaly tables */}
        <Section title="Orders with NO status" count={audit.ordersNoStatus.length} danger={audit.ordersNoStatus.length > 0}>
          <OrderTable orders={audit.ordersNoStatus} />
        </Section>

        <Section title="Orders with UNKNOWN/legacy status" count={audit.ordersUnknownStatus.length} danger={audit.ordersUnknownStatus.length > 0}>
          <OrderTable orders={audit.ordersUnknownStatus} />
        </Section>

        <Section title="Soft-deleted orders" count={audit.softDeleted.length} danger={audit.softDeleted.length > 0}>
          <OrderTable orders={audit.softDeleted} />
        </Section>

        <Section title="Multi-timestamp orders (changed mind)" count={audit.multiStamp.length}>
          <OrderTable orders={audit.multiStamp} />
        </Section>

        <Section title="UNACCOUNTED orders (the ghosts)" count={audit.unaccounted.length} danger={audit.unaccounted.length > 0}>
          {audit.unaccounted.length === 0
            ? <div style={{ color:"rgba(74,222,128,.7)", fontSize:11 }}>All today's orders fall into a known status. ✓</div>
            : <OrderTable orders={audit.unaccounted} />}
        </Section>

        <div style={{ textAlign:"center", paddingTop:8, color:"rgba(255,255,255,.3)", fontSize:10 }}>
          Tap outside or Close to dismiss · screenshot to share
        </div>
      </div>
    </div>
  );
}
