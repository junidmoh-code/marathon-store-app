// ─── STOCK LOCATOR ────────────────────────────────────────────────────────────
// A home-screen card: type a name, a brand or a code, and see where that product
// sits in every location, size by size. It replaces the old "locator" tab of the
// Stock screen, which subscribed to the WHOLE /stock node (5.4 MB) and showed
// "Not stocked anywhere" until it landed.
//
// READ-ONLY, END TO END. This file imports no writer (no set / update / push /
// remove / runTransaction, no applyMovement). The only thing it ever stores is
// the short "recent products" list in localStorage. Enforced by
// stockLocatorReadOnly.test.js.
//
// WHAT IT READS: stock/{loc}/{productId} — one product at nine locations, only
// for the product on screen (useLocatorStock.js). Never a whole location.
import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathState } from "../stock/useStock";
import { labelFor } from "../stock/locations";
import { FONT, BG, BLUE, BLUE_L, GRAY, GREEN, AMBER, BORDER, GLASS, bGray } from "../stock/ui";
import { SizeTag } from "../SizeTag";
import ProductDisplayHistory from "../stock/ProductDisplayHistory";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { retailPriceOf } from "../../utils/retailPrice";
import OnScreenKeyboard, { isTouchOnlyDevice } from "../OnScreenKeyboard";
import { locatorSearch } from "./locatorSearch";
import { locatorView, labelNumberOf, locationKind, READ_LOCATION_IDS } from "./locatorCore";

const order = (id) => READ_LOCATION_IDS.indexOf(id);
import { useLocatorStock, useOnline } from "./useLocatorStock";

const RECENT_KEY = "marathon.stockLocator.recent";
const readRecent = () => {
  try { const v = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
  catch { return []; }
};
const pushRecent = (id) => {
  try {
    const next = [id, ...readRecent().filter((x) => x !== id)].slice(0, 12);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* storage unavailable — the recent list is a convenience only */ }
};

const priceText = (p) => { const n = retailPriceOf(p); return n == null ? "No price" : `R${n.toLocaleString("en-ZA")}`; };

function Thumb({ product, size = 48 }) {
  const url = primaryPhotoUrl(product);
  if (url) return <PrimaryPhoto product={product} alt="" style={{ width: size, height: size, objectFit: "cover", borderRadius: 10, flexShrink: 0 }} onError={(e) => { e.currentTarget.style.display = "none"; }} />;
  return <div style={{ width: size, height: size, borderRadius: 10, background: "rgba(120,150,255,.08)", flexShrink: 0 }} />;
}

function ProductRow({ product, onOpen }) {
  const num = labelNumberOf(product);
  return (
    <button type="button" className="sl-hit" onClick={() => onOpen(product.id)}
            style={{ ...GLASS, borderRadius: 13, padding: 8, minHeight: 64, display: "flex", alignItems: "center", gap: 11, cursor: "pointer", width: "100%", textAlign: "left", color: "#fff", fontFamily: FONT, boxSizing: "border-box" }}>
      <Thumb product={product} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, fontWeight: 600, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{product.name}</div>
        <div style={{ fontSize: 12.5, color: GRAY, marginTop: 2 }}>{num ? `#${num} · ` : ""}{priceText(product)}</div>
      </div>
      <span style={{ color: BLUE_L }}>›</span>
    </button>
  );
}

function ProductResult({ product, registry, online, onRetry }) {
  const { cellsByLoc, settled, settledIds, errorIds } = useLocatorStock(product.id);
  const view = useMemo(() => locatorView(product, cellsByLoc, registry), [product, cellsByLoc, registry]);
  const num = labelNumberOf(product);
  const meta = [num ? `#${num}` : null, product.sku ? String(product.sku) : null, priceText(product)].filter(Boolean).join(" · ");
  const failed = new Set(errorIds);
  const nothingAnswered = settledIds.size === 0;

  return (
    <div>
      <div style={{ ...GLASS, padding: 14, display: "flex", alignItems: "center", gap: 13, marginBottom: 12 }}>
        <Thumb product={product} size={76} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: -.2, wordBreak: "break-word" }}>{product.name}</div>
          <div style={{ fontSize: 12.5, color: GRAY, marginTop: 3 }}>{meta}</div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontSize: 32, fontWeight: 800, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{!settled ? "…" : errorIds.length ? `${view.total}+` : view.total}</div>
          <div style={{ fontSize: 11, color: GRAY, marginTop: 4 }}>in stock</div>
          {settled && <div style={{ fontSize: 11, color: errorIds.length ? AMBER : GRAY }}>{errorIds.length ? "incomplete — see below" : `at ${view.inStockCount} location${view.inStockCount === 1 ? "" : "s"}`}</div>}
        </div>
      </div>

      {errorIds.length > 0 && (
        <div style={{ background: "rgba(251,191,36,.1)", border: "1px solid rgba(251,191,36,.35)", color: AMBER, borderRadius: 11, padding: "9px 12px", fontSize: 13, marginBottom: 10, display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ flex: 1 }}>Couldn't reach {errorIds.length} location{errorIds.length === 1 ? "" : "s"}. </span>
          <button type="button" onClick={onRetry} style={{ ...bGray, padding: "6px 12px" }}>Retry</button>
        </div>
      )}
      {!online && nothingAnswered && (
        <div style={{ color: AMBER, fontSize: 13, marginBottom: 10 }}>No connection — stock can't be checked right now. It will load when you're back online.</div>
      )}
      {!online && !nothingAnswered && (
        <div style={{ color: AMBER, fontSize: 12.5, marginBottom: 10 }}>Offline — showing the copy on this phone.</div>
      )}

      {settled && view.bySize.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 12 }}>
          {view.bySize.map((s) => (
            <span key={s.key} style={{ fontSize: 13, fontWeight: 700, padding: "4px 9px", borderRadius: 8, fontVariantNumeric: "tabular-nums", background: "rgba(74,222,128,.10)", border: "1px solid rgba(74,222,128,.3)", color: GREEN }}>
              {s.label == null ? "One size" : <SizeTag size={s.label} item={product} />} · {s.qty}
            </span>
          ))}
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {/* Fixed location order until every location has answered, so rows do
            not jump as the reads land; then in-stock first. */}
        {(settled ? view.rows : [...view.rows].sort((a, b) => order(a.id) - order(b.id))).map((r) => {
          const answered = settledIds.has(r.id);
          const bad = failed.has(r.id);
          const zero = answered && !bad && r.total <= 0;
          return (
            <div key={r.id} className="sl-row" style={{ ...GLASS, borderRadius: 13, padding: "11px 13px", display: "flex", alignItems: "center", gap: 10, opacity: zero ? 0.38 : 1 }}>
              <div style={{ width: 104, flexShrink: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>{r.label}</div>
                <div style={{ fontSize: 11, color: GRAY }}>{locationKind(r.id)}</div>
              </div>
              <div style={{ flex: 1, display: "flex", flexWrap: "wrap", gap: 5, minWidth: 0 }}>
                {!answered && !bad ? <div className="sl-skel" style={{ height: 22, width: 110, borderRadius: 7 }} />
                  : bad ? <span style={{ color: AMBER, fontSize: 13 }}>Couldn't load</span>
                  : zero ? <span style={{ color: GRAY, fontSize: 13 }}>None</span>
                  : r.sizes.map((s) => (
                    <span key={s.key} style={{ fontSize: 13, fontWeight: 700, padding: "3px 8px", borderRadius: 7, fontVariantNumeric: "tabular-nums", background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.12)" }}>
                      {s.label == null ? "One size" : <SizeTag size={s.label} item={product} />} ×{s.qty}
                    </span>
                  ))}
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, fontVariantNumeric: "tabular-nums", minWidth: 28, textAlign: "right" }}>{answered && !bad ? r.total : bad ? "–" : ""}</div>
            </div>
          );
        })}
      </div>

      <ProductDisplayHistory productId={product.id} registry={registry} />
    </div>
  );
}

export default function StockLocator({ products = [], onExit }) {
  // Read through usePathState (not a bare null) so a denied /locations read just
  // falls back to the seed labels instead of blocking the screen.
  const locs = usePathState("locations");
  const registry = locs.value && Object.keys(locs.value).length ? locs.value : undefined;
  const online = useOnline();

  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState(null);
  const [nonce, setNonce] = useState(0);
  const [recent, setRecent] = useState(readRecent);
  const [osk] = useState(isTouchOnlyDevice);
  const inputRef = useRef(null);
  const oskRef = useRef(null);
  const [oskH, setOskH] = useState(280);

  useEffect(() => { inputRef.current?.focus?.(); }, []);

  const deferred = useDeferredValue(query);
  const search = useMemo(() => locatorSearch(products, deferred), [products, deferred]);
  const byId = useMemo(() => new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p])), [products]);

  const shownId = openId || search.exact?.id || null;
  const product = shownId ? byId.get(shownId) || (search.exact?.id === shownId ? search.exact : null) : null;
  const showOsk = osk && !openId;

  useLayoutEffect(() => {
    if (showOsk && oskRef.current?.offsetHeight) setOskH(oskRef.current.offsetHeight);
  }, [showOsk, query]);

  const open = (id) => { setOpenId(id); pushRecent(id); setRecent(readRecent()); };
  // An exact code shows its product at once, with no tap. It is NOT added to
  // Recent here: a longer code typed digit by digit passes through other
  // products' exact numbers on the way, and those were never looked at.

  const change = (v) => { setQuery(v); setOpenId(null); };
  const openFirst = () => { if (search.exact) open(search.exact.id); else if (search.items.length) open(search.items[0].id); };
  const recentProducts = recent.map((id) => byId.get(id)).filter(Boolean).slice(0, 6);
  const q = query.replace(/\s+/g, " ").trim();

  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT, paddingBottom: showOsk ? oskH + 16 : 24 }}>
      <style>{`
        .sl-hit{transition:border-color .15s,background .15s}
        .sl-hit:hover{border-color:rgba(74,127,255,.5)}
        @keyframes sl-shimmer{0%{opacity:.35}50%{opacity:.8}100%{opacity:.35}}
        .sl-skel{background:rgba(255,255,255,.08);animation:sl-shimmer 1.2s ease-in-out infinite}
      `}</style>
      <div style={{ position: "sticky", top: 0, zIndex: 10, background: BG, padding: "10px 14px 8px" }}>
        <div style={{ maxWidth: 640, margin: "0 auto" }}>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
            <button type="button" onClick={onExit} style={{ background: "transparent", border: BORDER, color: BLUE_L, borderRadius: 9, padding: "8px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>← Exit</button>
            <div style={{ flex: 1, textAlign: "center", fontSize: 16, fontWeight: 800 }}>Stock Locator</div>
            <div style={{ minWidth: 64, display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6, fontSize: 12, color: online ? GREEN : AMBER }}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: online ? GREEN : AMBER }} />{online ? "Live" : "Offline"}
            </div>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); openFirst(); }} style={{ position: "relative" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ position: "absolute", left: 15, top: "50%", transform: "translateY(-50%)", opacity: .45, pointerEvents: "none" }}><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.3-4.3" /></svg>
            <input ref={inputRef} value={query} onChange={(e) => change(e.target.value)}
                   onFocus={() => { if (osk && openId) setOpenId(null); }}
                   autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                   enterKeyHint="search" inputMode={osk ? "none" : undefined}
                   placeholder="Name, brand or code"
                   style={{ width: "100%", boxSizing: "border-box", background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.14)", borderRadius: 14, color: "#fff", fontSize: 17, padding: "15px 44px", outline: "none", fontFamily: FONT }} />
            {query && (
              <button type="button" aria-label="Clear" onClick={() => { change(""); inputRef.current?.focus?.(); }}
                      style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", width: 32, height: 32, borderRadius: 16, border: "none", background: "rgba(255,255,255,.1)", color: "#fff", fontSize: 18, cursor: "pointer" }}>×</button>
            )}
          </form>
        </div>
      </div>

      <div style={{ maxWidth: 640, margin: "0 auto", padding: "6px 14px" }}>
        {openId && (
          <button type="button" onClick={() => setOpenId(null)} style={{ background: "transparent", border: "none", color: BLUE_L, fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "6px 0 10px", fontFamily: FONT }}>← Back to results</button>
        )}

        {product ? (
          <ProductResult key={`${product.id}:${nonce}`} product={product} registry={registry} online={online} onRetry={() => setNonce((n) => n + 1)} />
        ) : search.kind === "empty" ? (
          <div>
            <div style={{ color: GRAY, fontSize: 14, margin: "10px 0 14px" }}>Type a product name, a brand, or a code.</div>
            {recentProducts.length > 0 && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: GRAY, letterSpacing: .6, textTransform: "uppercase", marginBottom: 8 }}>Recent</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {recentProducts.map((p) => <ProductRow key={p.id} product={p} onOpen={open} />)}
                </div>
              </div>
            )}
          </div>
        ) : search.kind === "none" ? (
          <div style={{ color: GRAY, fontSize: 14, margin: "14px 0" }}>Nothing matches “{q}”. Check the spelling or try the code on the label.</div>
        ) : (
          <div>
            {search.kind === "suggest" && <div style={{ color: GRAY, fontSize: 14, margin: "8px 0 10px" }}>No exact match for “{q}”. Did you mean:</div>}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {search.items.map((p) => <ProductRow key={p.id} product={p} onOpen={open} />)}
            </div>
            {search.total > search.items.length && (
              <div style={{ color: GRAY, fontSize: 12.5, margin: "12px 0" }}>Showing {search.items.length} of {search.total} — keep typing to narrow</div>
            )}
          </div>
        )}
      </div>

      {showOsk && (
        <div ref={oskRef} style={{ position: "fixed", bottom: 0, left: 0, right: 0, background: BG, zIndex: 20 }}>
          <OnScreenKeyboard layout="text"
                            onKey={(ch) => change(query + ch)}
                            onBackspace={() => change(query.slice(0, -1))}
                            onSubmit={openFirst}
                            submitLabel="Open" canSubmit={search.items.length > 0} accent={BLUE} />
        </div>
      )}
    </div>
  );
}
