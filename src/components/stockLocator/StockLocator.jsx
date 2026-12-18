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
import { FONT, BLUE } from "../stock/ui";
import { SizeTag } from "../SizeTag";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { retailPriceOf } from "../../utils/retailPrice";
import { brandInfo } from "../../utils/brands";
import OnScreenKeyboard, { isTouchOnlyDevice } from "../OnScreenKeyboard";
import { locatorSearch } from "./locatorSearch";
import { locatorView, labelNumberOf, locationKind, READ_LOCATION_IDS } from "./locatorCore";
import { useLocatorStock, useOnline } from "./useLocatorStock";
import { STOCK_LOCATOR_NAME } from "./locatorName";
import { LOCATOR_CSS } from "./locatorStyles";
import { ChevronLeft, ChevronRight, SearchIcon, CloseIcon, LocationIcon } from "./locatorIcons";

const order = (id) => READ_LOCATION_IDS.indexOf(id);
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

function Thumb({ product, size = 52, className = "sl-thumb" }) {
  const url = primaryPhotoUrl(product);
  const box = className === "sl-thumb" ? { width: size, height: size } : undefined;
  if (url) return <PrimaryPhoto product={product} alt="" className={className} style={box} onError={(e) => { e.currentTarget.style.display = "none"; }} />;
  return <div className={className} style={box} />;
}

const brandOf = (p) => {
  if (typeof p?.brand === "string" && p.brand.trim()) return p.brand.trim();
  return brandInfo(p?.name || "").brand || null;
};

function ProductRow({ product, onOpen }) {
  const num = labelNumberOf(product);
  return (
    <button type="button" className="sl-hit sl-glass" onClick={() => onOpen(product.id)}>
      <Thumb product={product} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="sl-rname">{product.name}</div>
        <div className="sl-rmeta">{num ? `#${num} · ` : ""}{priceText(product)}</div>
      </div>
      <span style={{ color: "rgba(255,255,255,.55)", display: "flex" }}><ChevronRight /></span>
    </button>
  );
}

function ProductResult({ product, registry, online, onRetry }) {
  const { cellsByLoc, settled, settledIds, errorIds } = useLocatorStock(product.id);
  const view = useMemo(() => locatorView(product, cellsByLoc, registry), [product, cellsByLoc, registry]);
  const [sel, setSel] = useState(null); // selected size key — pure UI state
  const num = labelNumberOf(product);
  const meta = [num ? `#${num}` : null, product.sku ? String(product.sku) : null, priceText(product)].filter(Boolean).join(" · ");
  const brand = brandOf(product);
  const failed = new Set(errorIds);
  const nothingAnswered = settledIds.size === 0;
  const list = settled ? view.rows : [...view.rows].sort((a, b) => order(a.id) - order(b.id));

  return (
    <div>
      <div className="sl-card sl-glass">
        <Thumb product={product} className="sl-photo" />
        <div className="sl-mid">
          {brand && <div className="sl-brand">{brand}</div>}
          <div className="sl-name">{product.name}</div>
          <div className="sl-meta">{meta}</div>
        </div>
        <div className="sl-total">
          <b>{!settled ? "…" : errorIds.length ? `${view.total}+` : view.total}</b>
          <div className="a">in stock</div>
          {settled && <div className={`b${errorIds.length ? " warn" : ""}`}>{errorIds.length ? "incomplete" : `at ${view.inStockCount} location${view.inStockCount === 1 ? "" : "s"}`}</div>}
        </div>
      </div>

      {errorIds.length > 0 && (
        <div className="sl-banner">
          <span>Couldn't reach {errorIds.length} location{errorIds.length === 1 ? "" : "s"}. </span>
          <button type="button" className="sl-btn sl-glass" onClick={onRetry}>Retry</button>
        </div>
      )}
      {!online && nothingAnswered && (
        <div className="sl-note">No connection — stock can't be checked right now. It will load when you're back online.</div>
      )}
      {!online && !nothingAnswered && (
        <div className="sl-note">Offline — showing the copy on this phone.</div>
      )}

      {settled && view.bySize.length > 0 && (
        <div className="sl-sizes">
          {view.bySize.map((s) => (
            <button key={s.key} type="button" aria-pressed={sel === s.key} className={`sl-pill${sel === s.key ? " on" : ""}`}
                    onClick={() => setSel((cur) => (cur === s.key ? null : s.key))}>
              {s.label == null ? "One size" : <SizeTag size={s.label} item={product} />} · {s.qty}
            </button>
          ))}
        </div>
      )}

      <div className="sl-rows">
        {/* Fixed location order until every location has answered, so rows do
            not jump as the reads land; then in-stock first. */}
        {list.map((r, idx) => {
          const answered = settledIds.has(r.id);
          const bad = failed.has(r.id);
          const zero = answered && !bad && r.total <= 0;
          const top = settled && idx === 0 && r.total > 0;
          const lacks = sel != null && answered && !bad && !r.sizes.some((s) => s.key === sel);
          const cls = ["sl-row", "sl-glass", top && "sl-top", zero && "sl-zero", lacks && !zero && "sl-nosize"].filter(Boolean).join(" ");
          return (
            <div key={r.id} className={cls}>
              <div className="sl-loc">
                <span className="sl-ico"><LocationIcon id={r.id} /></span>
                <div style={{ minWidth: 0 }}>
                  <div className="sl-locname">{r.label}</div>
                  <div className="sl-locsub">{locationKind(r.id)}</div>
                </div>
              </div>
              <div className="sl-chips">
                {!answered && !bad ? <div className="sl-skel" />
                  : bad ? <span className="sl-warn">Couldn't load</span>
                  : zero ? <span className="sl-none">None</span>
                  : r.sizes.map((s) => (
                    <span key={s.key} className={`sl-chip${sel != null ? (s.key === sel ? " hi" : " dim") : ""}`}>
                      {s.label == null ? "One size" : <SizeTag size={s.label} item={product} />}<small>×{s.qty}</small>
                    </span>
                  ))}
              </div>
              {answered && !bad && !zero && <span className="sl-div" />}
              <div className="sl-qty">{answered && !bad ? r.total : bad ? "–" : ""}</div>
            </div>
          );
        })}
      </div>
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
    <div className="sl-page" style={{ fontFamily: FONT, paddingBottom: showOsk ? oskH + 16 : 24 }}>
      <style>{LOCATOR_CSS}</style>
      <div className="sl-wave" aria-hidden="true">
        <i className="w1" /><i className="w2" /><i className="w3" />
        <svg viewBox="0 0 430 380" preserveAspectRatio="none"><path d="M120 0C170 70 215 130 330 150C390 160 430 120 430 120V0Z" fill="rgba(150,165,205,.07)" /><path d="M0 210C90 170 180 200 260 150" fill="none" stroke="rgba(190,205,240,.10)" strokeWidth="1.5" /></svg>
      </div>
      <div className="sl-header">
        <div className="sl-inner">
          <div className="sl-top">
            <div className="sl-slot">
              <button type="button" aria-label="Back" className="sl-back sl-glass" onClick={() => { if (openId) setOpenId(null); else onExit?.(); }}><ChevronLeft /></button>
            </div>
            <div className="sl-title">
              <b>{STOCK_LOCATOR_NAME}</b>
              <span>Find and track stock across all locations</span>
            </div>
            <div className="sl-slot r">
              <div className={`sl-live${online ? "" : " off"}`}><i />{online ? "Live" : "Offline"}</div>
            </div>
          </div>
          <form className="sl-search" onSubmit={(e) => { e.preventDefault(); openFirst(); }}>
            <span className="ic"><SearchIcon /></span>
            <input ref={inputRef} value={query} onChange={(e) => change(e.target.value)}
                   className="sl-input sl-glass"
                   onFocus={() => { if (osk && openId) setOpenId(null); }}
                   autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                   enterKeyHint="search" inputMode={osk ? "none" : undefined}
                   placeholder="Name, brand or code" />
            {query && (
              <button type="button" aria-label="Clear" className="sl-clear" onClick={() => { change(""); inputRef.current?.focus?.(); }}><span><CloseIcon /></span></button>
            )}
          </form>
        </div>
      </div>

      <div className="sl-inner sl-body">
        {product ? (
          <ProductResult key={`${product.id}:${nonce}`} product={product} registry={registry} online={online} onRetry={() => setNonce((n) => n + 1)} />
        ) : search.kind === "empty" ? (
          <div>
            <div className="sl-hint">Type a product name, a brand, or a code.</div>
            {recentProducts.length > 0 && (
              <div>
                <div className="sl-h">Recent</div>
                <div className="sl-list">
                  {recentProducts.map((p) => <ProductRow key={p.id} product={p} onOpen={open} />)}
                </div>
              </div>
            )}
          </div>
        ) : search.kind === "none" ? (
          <div className="sl-hint">Nothing matches “{q}”. Check the spelling or try the code on the label.</div>
        ) : (
          <div>
            {search.kind === "suggest" && <div className="sl-hint">No exact match for “{q}”. Did you mean:</div>}
            <div className="sl-list">
              {search.items.map((p) => <ProductRow key={p.id} product={p} onOpen={open} />)}
            </div>
            {search.total > search.items.length && (
              <div className="sl-hint" style={{ fontSize: 12.5 }}>Showing {search.items.length} of {search.total} — keep typing to narrow</div>
            )}
          </div>
        )}
      </div>

      {showOsk && (
        <div ref={oskRef} className="sl-osk">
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
