// S100-FILTER (Junid, 17 Dec 2026) — the filter button, its panel and the chips.
// One component for the phone/tablet search bar and the desktop top bar; the
// decisions live in productFilterCore.js, these only draw.
import { PRICE_RANGES, priceBounds, activeCount, toggleBrand, toggleSize, setRange, setPriceBox, clearPrice, emptyFilter } from "./productFilterCore";

const BLUE = "#9DBCFF";
const chipBase = { borderRadius: 999, fontSize: 12.5, fontWeight: 600, padding: "6px 12px", cursor: "pointer", fontFamily: "inherit", minHeight: 32, whiteSpace: "nowrap" };
const chip = (on) => ({ ...chipBase, border: `1px solid ${on ? "rgba(74,127,255,.9)" : "rgba(255,255,255,.18)"}`, background: on ? "rgba(74,127,255,.25)" : "rgba(255,255,255,.04)", color: on ? "#fff" : "rgba(233,238,255,.8)" });
const label = { fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", color: "rgba(233,238,255,.5)", margin: "14px 0 7px", fontWeight: 700 };
const box = { width: 92, background: "rgba(0,0,0,.3)", border: "1px solid rgba(255,255,255,.18)", color: "#fff", borderRadius: 10, padding: "8px 10px", fontSize: 14, fontFamily: "inherit", outline: "none" };

/** The search bar's button. Shows how many options are active. */
export function FilterButton({ filter, onClick, style }) {
  const n = activeCount(filter);
  return (
    <button type="button" data-testid="filter-button" onClick={onClick} title="Filter by brand, price and size" aria-label={n ? `Filter, ${n} active` : "Filter"}
      style={{ background: n ? "rgba(74,127,255,.3)" : "rgba(74,127,255,.12)", border: "1px solid rgba(74,127,255,.45)", color: n ? "#fff" : BLUE,
               borderRadius: 12, minWidth: 40, minHeight: 34, fontSize: 13, fontWeight: 700, cursor: "pointer", flexShrink: 0, position: "relative", padding: "0 10px", ...style }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ verticalAlign: "middle", position: "static", opacity: 1, transform: "none", left: "auto", top: "auto" }}><path d="M3 5h18l-7 8v6l-4-2v-4z" /></svg>
      {n > 0 ? <span data-testid="filter-badge" style={{ marginLeft: 5, verticalAlign: "middle" }}>{n}</span> : null}
    </button>
  );
}

/** The panel. `placement`: "sheet" (phone/tablet, from the bottom) or "popover" (desktop, under the bar). */
export function FilterPanel({ open, onClose, filter, setFilter, brands, sizes, count, loading, noun = "shoe", onLabelFind, placement = "sheet" }) {
  if (!open) return null;
  const f = filter || emptyFilter();
  const shell = placement === "popover"
    ? { position: "absolute", top: "calc(100% + 8px)", right: 0, width: 420, maxWidth: "92vw", maxHeight: "70vh", zIndex: 3000, borderRadius: 14 }
    : { position: "fixed", left: 0, right: 0, bottom: 0, maxHeight: "82vh", zIndex: 4000, borderRadius: "18px 18px 0 0", paddingBottom: "calc(14px + env(safe-area-inset-bottom, 0px))" };
  return (
    <>
      {placement === "sheet" && <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 3999 }} />}
      {placement === "popover" && <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 2999 }} />}
      <div role="dialog" aria-label="Filter" data-testid="filter-panel"
        style={{ ...shell, background: "#141a2b", border: "1px solid rgba(74,127,255,.35)", boxShadow: "0 12px 40px rgba(0,0,0,.55)", color: "#fff", padding: "14px 16px", overflowY: "auto", boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ fontWeight: 800, fontSize: 16 }}>Filter</div>
          <div data-testid="filter-count" style={{ fontSize: 13, color: loading ? "#FBBF24" : BLUE, fontWeight: 700 }}>
            {loading ? "Checking stock…" : `${count} ${noun}${count === 1 ? "" : "s"}`}
          </div>
          <button type="button" onClick={onClose} aria-label="Close filter" data-testid="filter-close"
            style={{ background: "none", border: "none", color: "rgba(255,255,255,.6)", fontSize: 22, cursor: "pointer", minWidth: 32, minHeight: 32 }}>×</button>
        </div>

        {brands.length > 0 && (<>
          <div style={label}>Brand</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
            {brands.map(([b, n]) => (
              <button key={b} type="button" data-testid={`filter-brand-${b}`} aria-pressed={f.brands.includes(b)} onClick={() => setFilter(toggleBrand(f, b))} style={chip(f.brands.includes(b))}>{b} <span style={{ opacity: .55 }}>{n}</span></button>
            ))}
          </div>
        </>)}

        <div style={label}>Price</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
          {PRICE_RANGES.map((r) => (
            <button key={r.id} type="button" data-testid={`filter-range-${r.id}`} aria-pressed={f.price.range === r.id} onClick={() => setFilter(setRange(f, r.id))} style={chip(f.price.range === r.id)}>{r.label}</button>
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 9, flexWrap: "wrap" }}>
          <input data-testid="filter-from" inputMode="decimal" placeholder="From R" value={f.price.from} onChange={(e) => setFilter(setPriceBox(f, "from", e.target.value))} style={box} aria-label="Price from" />
          <span style={{ color: "rgba(255,255,255,.4)" }}>to</span>
          <input data-testid="filter-to" inputMode="decimal" placeholder="To R" value={f.price.to} onChange={(e) => setFilter(setPriceBox(f, "to", e.target.value))} style={box} aria-label="Price to" />
          {priceBounds(f.price) && <button type="button" onClick={() => setFilter(clearPrice(f))} style={{ ...chip(false), minHeight: 30 }}>Clear price</button>}
        </div>
        <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.45)", marginTop: 6 }}>One box filled means that exact price (450 finds R450).</div>

        {sizes.length > 0 && (<>
          <div style={label}>Size</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
            {sizes.map(({ label: s }) => (
              <button key={s} type="button" data-testid={`filter-size-${s}`} aria-pressed={f.sizes.includes(s)} onClick={() => setFilter(toggleSize(f, s))} style={chip(f.sizes.includes(s))}>{s}</button>
            ))}
          </div>
          <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.45)", marginTop: 6 }}>A size that is out but on display still shows, with the display sign.</div>
        </>)}

        {onLabelFind && (
          <button type="button" data-testid="filter-label-find" onClick={() => { onClose(); onLabelFind(); }}
            style={{ ...chip(false), width: "100%", marginTop: 16, borderRadius: 12, minHeight: 40, textAlign: "left" }}>
            📷 Find by the tongue label
          </button>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button type="button" data-testid="filter-clear-all-panel" onClick={() => setFilter(emptyFilter())} disabled={!activeCount(f)}
            style={{ ...chip(false), flex: 1, borderRadius: 12, minHeight: 42, opacity: activeCount(f) ? 1 : .4 }}>Clear all</button>
          <button type="button" data-testid="filter-done" onClick={onClose}
            style={{ ...chip(true), flex: 2, borderRadius: 12, minHeight: 42, fontSize: 14 }}>
            {loading ? "Show results" : `Show ${count} ${noun}${count === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </>
  );
}

/** The chosen options as small chips under the search bar, each with an X, and Clear all. */
export function FilterChips({ filter, setFilter, style }) {
  const f = filter || emptyFilter();
  const bounds = priceBounds(f.price);
  if (!activeCount(f)) return null;
  const x = (text, onX, key) => (
    <span key={key} data-testid={`filter-chip-${key}`} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: "rgba(74,127,255,.18)", border: "1px solid rgba(74,127,255,.45)", color: "#fff", borderRadius: 999, padding: "3px 4px 3px 10px", fontSize: 12, fontWeight: 600 }}>
      {text}
      <button type="button" aria-label={`Remove ${text}`} onClick={onX} style={{ background: "none", border: "none", color: "rgba(255,255,255,.75)", cursor: "pointer", fontSize: 15, lineHeight: 1, minWidth: 22, minHeight: 22 }}>×</button>
    </span>
  );
  return (
    <div data-testid="filter-chips" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", ...style }}>
      {f.brands.map((b) => x(b, () => setFilter(toggleBrand(f, b)), `brand-${b}`))}
      {bounds ? x(bounds.label, () => setFilter(clearPrice(f)), "price") : null}
      {f.sizes.map((s) => x(`Size ${s}`, () => setFilter(toggleSize(f, s)), `size-${s}`))}
      <button type="button" data-testid="filter-clear-all" onClick={() => setFilter(emptyFilter())}
        style={{ background: "none", border: "none", color: BLUE, fontSize: 12.5, fontWeight: 700, cursor: "pointer", textDecoration: "underline", padding: "4px 6px" }}>Clear all</button>
    </div>
  );
}

/** On a result that matched ONLY through a display pair: the last pair, so say so. */
export function DisplayOnlyBadge({ style }) {
  return (
    <span data-testid="card-display-only" title="Only the display pair has this size — tell the customer"
      style={{ position: "absolute", zIndex: 3, display: "inline-flex", alignItems: "center", gap: 4, background: "rgba(20,26,43,.88)", border: "1px solid rgba(157,188,255,.55)", color: "#9DBCFF", fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 8, ...style }}>
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="rgba(157,188,255,.9)" strokeWidth="3" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2" /><line x1="12" y1="17" x2="12" y2="21" /><line x1="8" y1="21" x2="16" y2="21" /></svg>
      Display pair only
    </span>
  );
}
