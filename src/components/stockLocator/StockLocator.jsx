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
import { useInnerBack } from "../sky/innerBack.js";
import PinnedPhoto from "../sky/PinnedPhoto.jsx";
import { useKept } from "../sky/wayBack.js";
import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathState } from "../stock/useStock";
import { FONT } from "../stock/ui";
import { SizeTag } from "../SizeTag";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { retailPriceOf } from "../../utils/retailPrice";
import { brandInfo } from "../../utils/brands";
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

const priceText = (p) => { const n = retailPriceOf(p); return n == null ? "No price" : <span className="sky-money">{`R${n.toLocaleString("en-ZA")}`}</span>; };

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
  const [selRaw, setSel] = useKept(`ProductResult.${product.id}.size`, null); // selected size key — pure UI state
  // A selected size that sells out while on screen drops out of the strip: forget it then.
  const sel = selRaw != null && view.bySize.some((s) => s.key === selRaw) ? selRaw : null;
  useEffect(() => { if (settled && selRaw != null && sel == null) setSel(null); }, [settled, selRaw, sel]); // not while the stock is still arriving: after Back the chosen size waits for it
  const num = labelNumberOf(product);
  const meta = [num ? `#${num}` : null, product.sku ? String(product.sku) : null].filter(Boolean).map((t) => `${t} · `).join("");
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
          <div className="sl-meta">{meta}{priceText(product)}</div>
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

// The part of the screen the user can actually see: it shrinks when the phone's
// own keyboard opens (iPhone Safari and Android Chrome shrink the VISUAL viewport,
// not the layout one). Null where unsupported — CSS then falls back to 100dvh.
function useVisibleViewport(active) {
  const [vp, setVp] = useState(null);
  useEffect(() => {
    const v = typeof window !== "undefined" ? window.visualViewport : null;
    if (!active || !v) { setVp(null); return undefined; }
    const on = () => setVp({ h: Math.round(v.height), top: Math.round(v.offsetTop) });
    on();
    v.addEventListener("resize", on);
    v.addEventListener("scroll", on);
    return () => { v.removeEventListener("resize", on); v.removeEventListener("scroll", on); };
  }, [active]);
  return vp;
}

export default function StockLocator({ products = [], onExit }) {
  // Read through usePathState (not a bare null) so a denied /locations read just
  // falls back to the seed labels instead of blocking the screen.
  const locs = usePathState("locations");
  const registry = locs.value && Object.keys(locs.value).length ? locs.value : undefined;
  const online = useOnline();

  const [query, setQuery] = useKept("StockLocator.query", "");
  const [openId, setOpenId] = useKept("StockLocator.openId", null);
  const [nonce, setNonce] = useState(0);
  const [recent, setRecent] = useState(readRecent);
  const inputRef = useRef(null);
  const bodyRef = useRef(null);
  const nearBottom = useRef(true);
  const [typing, setTyping] = useState(false); // the phone keyboard is up (input focused)

  useEffect(() => { inputRef.current?.focus?.(); }, []);

  const deferred = useDeferredValue(query);
  const search = useMemo(() => locatorSearch(products, deferred), [products, deferred]);
  const byId = useMemo(() => new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p])), [products]);

  const shownId = openId || search.exact?.id || null;
  const product = shownId ? byId.get(shownId) || (search.exact?.id === shownId ? search.exact : null) : null;
  // The search step fills the VISIBLE screen (above the phone's own keyboard)
  // and stacks its list from the bottom. The product screen scrolls as before.
  const fit = !product;
  const vp = useVisibleViewport(fit);

  // Keep the best match (the lowest row) in view as the list changes.
  const pin = () => { const el = bodyRef.current; if (el) el.scrollTop = el.scrollHeight; };
  useLayoutEffect(() => { if (fit) { nearBottom.current = true; pin(); } }, [fit, search, recent]);
  // The keyboard opening or closing re-pins only if the user had not scrolled up.
  useLayoutEffect(() => { if (fit && nearBottom.current) pin(); }, [fit, vp?.h]);
  const onBodyScroll = (e) => { const el = e.currentTarget; nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };

  const open = (id) => { inputRef.current?.blur?.(); setOpenId(id); pushRecent(id); setRecent(readRecent()); };
  // An exact code shows its product at once, with no tap. It is NOT added to
  // Recent here: a longer code typed digit by digit passes through other
  // products' exact numbers on the way, and those were never looked at.

  const change = (v) => { setQuery(v); setOpenId(null); };
  // Back: a product opened from the list → back to the list. A product shown
  // because its exact code was typed → back to an empty search. Otherwise leave.
  const goBack = () => {
    if (openId && openId !== search.exact?.id) setOpenId(null);
    else if (product) { change(""); inputRef.current?.focus?.(); }
    else onExit?.();
  };
  useInnerBack(product ? goBack : null, STOCK_LOCATOR_NAME); // the edge swipe and Android's Back do the same
  const openFirst = () => { if (search.exact) open(search.exact.id); else if (search.items.length) open(search.items[0].id); };
  const recentProducts = recent.map((id) => byId.get(id)).filter(Boolean).slice(0, 6);
  const q = query.replace(/\s+/g, " ").trim();

  return (
    <div className={`sl-page${fit ? " sl-fit" : ""}`}
         style={{ fontFamily: FONT, ...(fit && vp ? { top: vp.top, height: vp.h } : null) }}>
      <style>{LOCATOR_CSS}</style>
      <div className="sl-wave" aria-hidden="true">
        <i className="w1" /><i className="w2" /><i className="w3" />
        <svg viewBox="0 0 430 380" preserveAspectRatio="none">
          <defs>
            <linearGradient id="sl-g1" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgb(150,170,220)" stopOpacity=".24" /><stop offset="1" stopColor="rgb(150,170,220)" stopOpacity="0" /></linearGradient>
            <linearGradient id="sl-g2" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="rgb(170,185,235)" stopOpacity=".18" /><stop offset="1" stopColor="rgb(170,185,235)" stopOpacity="0" /></linearGradient>
            <filter id="sl-bl" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9" /></filter>
          </defs>
          <g filter="url(#sl-bl)">
            <path d="M150 -10C185 70 235 135 330 168C385 186 430 160 450 140V-10Z" fill="url(#sl-g1)" />
            <path d="M270 -10C290 50 330 95 400 112C425 118 440 114 450 108V-10Z" fill="url(#sl-g2)" />
          </g>
          <path d="M150 -10C185 70 235 135 330 168C385 186 430 160 450 140" fill="none" stroke="rgba(200,215,250,.12)" strokeWidth="1" />
        </svg>
      </div>
      <div className="sl-header">
        <PinnedPhoto />
        <div className="sl-inner">
          <div className="sl-top">
            {/* The header above goes back (the same goBack, then out); this one is for a page without that header. */}
            <div className="sl-slot one-back">
              <button type="button" aria-label="Back" className="sl-back sl-glass" onClick={goBack}><ChevronLeft /></button>
            </div>
            <div className="sl-title">
              <b className="sl-name-own">{STOCK_LOCATOR_NAME}</b>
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
                   type="search" autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                   onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
                   enterKeyHint="search"
                   placeholder="Name, brand or code" />
            {query && (
              <button type="button" aria-label="Clear" className="sl-clear" onClick={() => { change(""); inputRef.current?.focus?.(); }}><span><CloseIcon /></span></button>
            )}
          </form>
        </div>
      </div>

      <div ref={bodyRef} onScroll={onBodyScroll} className="sl-inner sl-body"
           style={!fit && typing ? { paddingBottom: 360 } : undefined}>
        {product ? (
          <ProductResult key={`${product.id}:${nonce}`} product={product} registry={registry} online={online} onRetry={() => setNonce((n) => n + 1)} />
        ) : search.kind === "empty" ? (
          <div className="sl-stack">
            <div className="sl-hint">Type a product name, a brand, or a code.</div>
            {recentProducts.length > 0 && (
              <div>
                <div className="sl-h">Recent</div>
                {/* most recent LOWEST, nearest the thumb */}
                <div className="sl-list">
                  {[...recentProducts].reverse().map((p) => <ProductRow key={p.id} product={p} onOpen={open} />)}
                </div>
              </div>
            )}
          </div>
        ) : search.kind === "none" ? (
          <div className="sl-stack"><div className="sl-hint">Nothing matches “{q}”. Check the spelling or try the code on the label.</div></div>
        ) : (
          <div className="sl-stack">
            {search.total > search.items.length && (
              <div className="sl-hint" style={{ fontSize: 12.5 }}>Showing {search.items.length} of {search.total} — keep typing to narrow</div>
            )}
            {search.kind === "suggest" && <div className="sl-hint">No exact match for “{q}”. Did you mean:</div>}
            {/* best match LOWEST (nearest the thumb), the rest stacked above it */}
            <div className="sl-list">
              {[...search.items].reverse().map((p) => <ProductRow key={p.id} product={p} onOpen={open} />)}
            </div>
          </div>
        )}
      </div>

    </div>
  );
}
