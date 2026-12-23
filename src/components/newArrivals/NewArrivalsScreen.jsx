// ─── NEW ARRIVALS — the photo studio card ────────────────────────────────────
// Tap Generate → the photo appears beside the original → tap Approve → Done.
//
// THREE TABS (Junid, 19 Nov 2026): New (uploaded in the last 20 days, in
// stock, not approved — newest first, each card dated), Approved (approved,
// not yet posted; clothing and footwear in one list; Un-approve; "Post all
// approved") and Done (posted: where and when). New shows ONE group at a time
// — Sneakers or Clothing — flipped with the switcher bar.
//
// TWO ROUTES on New: Generate (one photo per tap, manual) or "Use current
// photo" (approve with the photo the app already has — no generation, no cost).
// The ONLY thing that blocks Approve / Use current photo is a missing stock
// price, said in plain words.
//
// GENERATE is live: the card calls the photo studio function and shows, in the
// photo's own place, what Gemini is doing — its drafts as they arrive and its
// thought summary — then the finished photo. Several items can be generating
// at once. Nothing is generated unless Junid taps.
//
// EVERY OTHER TAP IS INSTANT. Save price, Approve, Skip (with an 8-second
// Undo), Use this one, ❤ and the method choice change the screen at once and
// write in the background. If a write fails, that tap's change — and only
// that — is undone and a message says why. An answer that never arrives is
// never reported as a failure: the list is re-read instead. No tap reloads
// the list or locks the screen.
//
// EVERYTHING IS MANUAL: no checker text, no verdicts, no automatic moves.
// Approve is shown on every item with a photo; without a stock price it is
// disabled, with "add stock price first" by the price fields.
//
// PRICES are the product's REAL stock and retail price, saved through the
// admin price save (admin/productPriceSave.js). The stock price is what the
// WhatsApp groups are posted at; retail is for the shops and the website.
//
// THE LIST DOES NOT MOVE UNDER THE FINGER (Junid, 6 Dec 2026): a card acted on
// (Approve, Use current photo, Skip, Un-approve) stays in its place, greyed,
// with a short label ("Approved ✓", "Skipped ✓" — with Undo while the Skip's
// Undo is open) until the tab is left or Refresh is tapped. The minute's quiet
// refresh never reorders or inserts cards above: new ones wait behind the
// floating "N new, tap to show" bar (shared/useStableList.js).
//
// PAGED: 30 at a time through the indexed list callable ("Load more"). Reads
// and writes ONLY through `api` (newArrivalsApi.js), so this file has no
// Firebase import and renders in tests with a fake api.
import PriceFlag from "../admin/PriceFlag";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FONT, BG, GLASS, BLUE_L, GREEN, GRAY, AMBER, bGreen, bGray, bBlue, tabOn, tabOff } from "../stock/ui";
import { useStageAsk } from "../shared/StageAsk";
import FindBox, { UploadBox, hasBoxTools, boxKindOf } from "../shared/FindBox";
import { useStableList } from "../shared/useStableList";
import { StableRow, NewRowsBar } from "../shared/StableRow";
import { startLookFor, concreteCapable, lastHouseOf, concretePlateNeed } from "../../utils/genLook";
import { STAGE_SHORT } from "../../../functions/lib/photo-stages.mjs";
import {
  TABS, REJECT_CHIPS, priceText, sizesText, statusLine, destinationLines, actionsFor, whenText,
  shopifyNameLine, needsStockPrice, PRICE_TABS, priceField, changedPrices, UNDO_MS, generationsOf, costText, totalCostText, spentText, canPick, currentGenId, stockText,
  isGroupTab, groupLabel, stepGroup, rememberedGroup, rememberGroup, genCode, canLove, isLoved,
  normalizeTab, canHow, THOUGHTS_LABEL, HOW_NONE_TEXT, methodMadeText, METHOD_TABS, METHOD_CHOICES, effectiveChoice, choiceToSet, afterChoice, madeTag, howLabel,
  foldLive, liveStart, afterPick, afterPrices, afterLove, withoutItem, withItemBack, isGenerating, uploadedText, receiveText, planLine,
  revertPick, revertLove, revertPrices, revertMethod, afterGenerated, named, sourceUrlOf, stageStripOf, failedStagesOf, viewerPhotosOf,
} from "./newArrivalsView";
/*@engine*/
import {
  PAUSE_SWITCHES, deviceStorage, useNewArrivalsEngine,
} from "./NewArrivalsScreen.engine.jsx";
export {
  FAILED_RETRY_MS,
} from "./NewArrivalsScreen.engine.jsx";
/*@engine end*/
/*@lifted core1: REFRESH_MS, FAILED_RETRY_MS, BACK_REFRESH_MS, RELOAD_CHUNK, LONG_LIST_EVERY and 5 more (NewArrivalsScreen.engine.jsx)*/
const INK = "#dfe7ff";

// ── small pieces ─────────────────────────────────────────────────────────────
function GenCode({ gen, small = false }) {
  const code = genCode(gen);
  return code ? <span data-testid="gen-code" style={{ color: INK, fontSize: small ? 10 : 12, fontWeight: 700, letterSpacing: 0.3 }}>{code}</span> : null;
}

function Tile({ url, label, children = null, testid = null, onOpen = null }) {
  return (
    <figure data-testid={testid} style={{ margin: 0, flex: 1, minWidth: 0 }}>
      <div style={{ position: "relative", width: "100%", aspectRatio: "3 / 4", borderRadius: 14, overflow: "hidden", background: "#0b0d12" }}>
        {url
          ? <a href={url} target="_blank" rel="noreferrer" onClick={onOpen ? (e) => { e.preventDefault(); onOpen(); } : undefined}><img src={url} alt={label} loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /></a>
          : children || <div style={{ position: "absolute", inset: 0, color: GRAY, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12 }}>No photo yet</div>}
        {url && children}
      </div>
      <figcaption style={{ color: GRAY, fontSize: 11, marginTop: 4, textAlign: "center" }}>{label}</figcaption>
    </figure>
  );
}

// THE STAGE PIPELINE (Junid, 2 Dec 2026): every stage's photo of a chain, in order, as a small strip to swipe through
// — each labelled by its stage, so two orders can be compared. `photos`: [{ stage, url, final? }].
// THE FULL-SCREEN VIEWER (Junid, 3 Dec 2026): a tapped thumbnail opens here; ‹ › (or a swipe, or the arrow keys)
// go through every photo of that one generation — each stage's, then the final.
function PhotoViewer({ photos, start = 0, title = null, onClose }) {
  const [i, setI] = useState(Math.min(Math.max(0, start), photos.length - 1));
  const go = useCallback((d) => setI((x) => (x + d + photos.length) % photos.length), [photos.length]);
  const touch = useRef(null);
  const closeBtn = useRef(null);
  const box = useRef(null);
  // (The latest handlers, read by ONE effect that runs for the viewer's whole life: a re-render of the card behind
  // it — a photo being made — never re-runs it, so focus is never pulled back to Close.)
  const live = useRef({ go, onClose });
  live.current = { go, onClose };
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const key = (e) => {
      if (e.key === "Escape") live.current.onClose();
      else if (e.key === "ArrowLeft") live.current.go(-1);
      else if (e.key === "ArrowRight") live.current.go(1);
      else if (e.key === "Tab") {
        // A MODAL for the keyboard: Tab goes round the viewer's own buttons and never out to the page behind.
        const els = [...(box.current?.querySelectorAll("button") || [])];
        if (!els.length) return;
        e.preventDefault();
        const at = els.indexOf(document.activeElement);
        els[(at + (e.shiftKey ? -1 : 1) + els.length) % els.length].focus();
      }
    };
    document.addEventListener("keydown", key);
    // The page behind does not scroll while it is open, and focus comes back to where it was.
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtn.current?.focus?.();
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);
  const p = photos[i];
  if (!p) return null;
  const nav = { position: "absolute", top: "50%", transform: "translateY(-50%)", width: 48, height: 64, border: "none", borderRadius: 12, background: "rgba(0,0,0,.55)", color: "#fff", fontSize: 30, cursor: "pointer" };
  const view = (
    <div ref={box} data-testid="photo-viewer" role="dialog" aria-modal="true" aria-label={title || "Photo"} onClick={onClose}
      onTouchStart={(e) => { touch.current = e.touches[0]?.clientX ?? null; }}
      onTouchEnd={(e) => { const x0 = touch.current; touch.current = null; const x1 = e.changedTouches[0]?.clientX; if (x0 == null || x1 == null || photos.length < 2) return; if (x1 - x0 > 50) go(-1); else if (x0 - x1 > 50) go(1); }}
      style={{ position: "fixed", inset: 0, zIndex: 4000, background: "rgba(0,0,0,.96)", fontFamily: FONT, display: "flex", flexDirection: "column", paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", color: "#fff" }}>
        <div data-testid="photo-viewer-label" style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {[title, p.label, photos.length > 1 ? `${i + 1} of ${photos.length}` : null].filter(Boolean).join(" · ")}
        </div>
        <button type="button" ref={closeBtn} data-testid="photo-viewer-close" aria-label="Close" onClick={onClose} style={{ minWidth: 48, minHeight: 44, border: "none", borderRadius: 10, background: "rgba(255,255,255,.14)", color: "#fff", fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>Close</button>
      </div>
      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        <img data-testid="photo-viewer-image" src={p.url} alt={p.label || "Photo"} onClick={(e) => e.stopPropagation()} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }} />
        {photos.length > 1 && <button type="button" data-testid="photo-viewer-prev" aria-label="Previous photo" onClick={(e) => { e?.stopPropagation?.(); go(-1); }} style={{ ...nav, left: 8 }}>‹</button>}
        {photos.length > 1 && <button type="button" data-testid="photo-viewer-next" aria-label="Next photo" onClick={(e) => { e?.stopPropagation?.(); go(1); }} style={{ ...nav, right: 8 }}>›</button>}
      </div>
    </div>
  );
  // ON THE PAGE ITSELF, not inside the card: a card sits in a scrolling, transformed list, where "fixed" is the
  // list's box and the photo landed below the screen (seen live, 3 Dec 2026).
  return typeof document === "undefined" ? view : createPortal(view, document.body);
}
// A thumbnail that opens the viewer (a real button: tappable, focusable).
const thumbBtn = { display: "block", padding: 0, margin: 0, border: "none", background: "transparent", cursor: "pointer", font: "inherit", color: "inherit" };

function StageStrip({ photos, testid, caption = null, onOpen = null }) {
  if (!photos || !photos.length) return null;
  return (
    <div data-testid={testid} style={{ marginTop: 8 }}>
      {caption && <div style={{ color: GRAY, fontSize: 11, marginBottom: 4 }}>{caption}</div>}
      <div style={{ display: "flex", gap: 8, overflowX: "auto", scrollSnapType: "x mandatory", WebkitOverflowScrolling: "touch", paddingBottom: 2 }}>
        {photos.map((s, i) => (
          <a key={`${s.stage}-${i}`} data-stage={s.stage} href={s.url} target="_blank" rel="noreferrer" onClick={onOpen ? (e) => { e.preventDefault(); onOpen(i); } : undefined} style={{ flex: "0 0 84px", scrollSnapAlign: "start", textDecoration: "none" }}>
            <img src={s.url} alt={`After ${STAGE_SHORT[s.stage] || s.stage}`} loading="lazy" style={{ width: 84, height: 112, objectFit: "cover", borderRadius: 10, display: "block", background: "#111", border: s.final ? "2px solid #4A7FFF" : "2px solid transparent", boxSizing: "border-box" }} />
            <div style={{ color: s.final ? INK : GRAY, fontSize: 10.5, fontWeight: s.final ? 700 : 500, marginTop: 3, textAlign: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{i + 1}. {STAGE_SHORT[s.stage] || s.stage}{s.final ? " · final" : ""}</div>
          </a>
        ))}
      </div>
    </div>
  );
}

// Seconds since a generation started, ticking once a second.
function Elapsed({ since }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return <span data-testid="elapsed">{Math.max(0, Math.round((now - since) / 1000))}s</span>;
}

// The photo's own place while Gemini works: its latest draft (or a quiet
// placeholder), the step it is on and the seconds so far.
function LiveTile({ live }) {
  const draft = live.drafts[live.drafts.length - 1] || null;
  return (
    <Tile testid="live-tile" url={draft} label={draft ? `Draft ${live.drafts.length} — ${live.engine || "Gemini"} is still working` : "Generating…"}>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "18px 10px 8px", fontSize: 12, color: "#fff",
        background: draft ? "linear-gradient(transparent, rgba(0,0,0,.75))" : "none", display: "flex", justifyContent: "space-between", gap: 8 }}>
        <span data-testid="live-status">{live.status}</span><Elapsed since={live.startedAt} />
      </div>
      {!draft && <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: GRAY, fontSize: 12 }}>Working…</div>}
    </Tile>
  );
}

// Gemini's thought summary as it arrives (its own account — not proof).
function LiveThoughts({ live }) {
  const box = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [live.thoughts]);
  if (!live.thoughts) return null;
  return (
    <div data-testid="live-thoughts" style={{ marginTop: 8 }}>
      <div style={{ color: GRAY, fontSize: 11, marginBottom: 3 }}>{THOUGHTS_LABEL}</div>
      <div ref={box} style={{ whiteSpace: "pre-wrap", maxHeight: 132, overflowY: "auto", color: INK, fontSize: 12, lineHeight: 1.4, background: "rgba(255,255,255,.04)", borderRadius: 10, padding: 8 }}>{live.thoughts}</div>
    </div>
  );
}

// One generation's record, loaded ONCE when opened: the label first — it is
// Gemini's own account, not proof — then its summary verbatim, then its drafts.
function HowPanel({ pid, gen, loadHow }) {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    let on = true;
    loadHow(pid, gen.genId).then((data) => { if (on) setState({ data: data || { none: true }, error: null }); }, (e) => { if (on) setState({ data: null, error: e?.message || String(e) }); });
    return () => { on = false; };
  }, [pid, gen.genId, loadHow]);
  const { data, error } = state;
  const drafts = data && Array.isArray(data.drafts) ? data.drafts.filter((d) => d?.url) : [];
  return (
    <div data-testid="how-panel" style={{ background: "rgba(255,255,255,.04)", borderRadius: 12, padding: 10, marginTop: 8, fontSize: 12 }}>
      <div style={{ color: GRAY, fontSize: 11, marginBottom: 4 }}>{howLabel(gen)} · {genCode(gen)}</div>
      {!data && !error && <div style={{ color: GRAY }}>Loading…</div>}
      {error && <div style={{ color: INK }}>Couldn't load: {error}</div>}
      {data?.none && <div data-testid="how-none" style={{ color: GRAY }}>{HOW_NONE_TEXT}</div>}
      {data && !data.none && (
        <>
          <div data-testid="how-label" style={{ color: "#fff", fontWeight: 800, fontSize: 13, marginBottom: 6 }}>{data.thoughtsLabel || THOUGHTS_LABEL}</div>
          {data.thoughts
            ? <div data-testid="how-thoughts" style={{ whiteSpace: "pre-wrap", maxHeight: 240, overflowY: "auto", color: INK, lineHeight: 1.4 }}>{data.thoughts}</div>
            : <div style={{ color: GRAY }}>No summary was recorded.</div>}
          {drafts.length > 0 && (
            <div data-testid="how-drafts" style={{ display: "flex", gap: 6, overflowX: "auto", marginTop: 8 }}>
              {drafts.map((d, i) => (
                <a key={d.url} href={d.url} target="_blank" rel="noreferrer">
                  <img src={d.url} alt={`Draft ${i + 1}`} loading="lazy" style={{ width: 66, height: 88, objectFit: "cover", borderRadius: 8, display: "block", background: "#111" }} />
                </a>
              ))}
            </div>
          )}
          {(data.method || data.model) && <div style={{ color: GRAY, fontSize: 10, marginTop: 6 }}>{[methodMadeText(data), data.model].filter(Boolean).join(" · ")}</div>}
        </>
      )}
    </div>
  );
}

// Small buttons are still finger-sized: 40 px tall at least.
const mini = { ...bGray, padding: "0 10px", minHeight: 40, fontSize: 12, borderRadius: 10 };

function LoveButton({ item, gen, onLove, disabled = false }) {
  const loved = isLoved(gen);
  return (
    <button data-testid="love" aria-label={loved ? "Unlove" : "Love"} aria-pressed={loved} disabled={disabled} onClick={() => onLove(item, gen.genId, !loved)}
      style={{ ...mini, minWidth: 40, fontSize: 16, color: loved ? "#ff7a9c" : "#fff", borderColor: loved ? "rgba(255,122,156,.5)" : undefined, opacity: disabled ? 0.4 : 1 }}>{loved ? "❤" : "♡"}</button>
  );
}

// The two price fields, pre-filled with the product's prices, one Save. Only
// the fields changed are sent; the card shows the new price at once.
function PriceFields({ item, onSavePrices, needNote }) {
  const p = item.product || {};
  const [stock, setStock] = useState(priceField(p.stockPrice));
  const [retail, setRetail] = useState(priceField(p.retailPrice));
  useEffect(() => { setStock(priceField(p.stockPrice)); }, [p.stockPrice]);
  useEffect(() => { setRetail(priceField(p.retailPrice)); }, [p.retailPrice]);
  const drafts = changedPrices(p, stock, retail);
  const changed = Object.keys(drafts).length > 0;
  const field = { width: "100%", padding: "10px 10px", borderRadius: 11, border: "1px solid rgba(255,255,255,.16)", background: "rgba(255,255,255,.05)", color: "#fff", fontSize: 16, boxSizing: "border-box", marginTop: 3, fontFamily: FONT };
  return (
    <div data-testid="price-fields" style={{ marginTop: 12 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <label style={{ flex: 1, color: GRAY, fontSize: 11 }}>Stock price (R)
          <input aria-label="Stock price (R)" inputMode="decimal" value={stock} onChange={(e) => setStock(e.target.value)} style={field} /></label>
        <label style={{ flex: 1, color: GRAY, fontSize: 11 }}>Retail price (R)
          <input aria-label="Retail price (R)" inputMode="decimal" value={retail} onChange={(e) => setRetail(e.target.value)} style={field} /></label>
        <button disabled={!changed} onClick={() => onSavePrices(item, drafts)} style={{ ...bBlue, padding: "12px 16px", opacity: changed ? 1 : 0.4 }}>Save</button>
      </div>
      <div style={{ color: GRAY, fontSize: 10, marginTop: 4 }}>Stock price posts to the WhatsApp groups · retail is for the shops and the website</div>
      <PriceFlag pid={item.pid} categoryKey={p.categoryKey} stockPrice={stock} retailPrice={retail} />
      {needNote && <div data-testid="approve-note" style={{ color: INK, fontSize: 12, marginTop: 4 }}>add stock price first</div>}
    </div>
  );
}

// The original beside the current photo (or the live generation), then a strip
// of every earlier generation: its G-code, ❤, "Use this one", "How Gemini did it".
function Photos({ item, tab, stats, live, busy, h }) {
  // EVERY photo that was paid for is on the card (Junid, 3 Dec 2026) — one made on Photoroom's Trial key included,
  // among the others, usable like them.
  const all = generationsOf(item);
  const gens = all;
  // The full-screen viewer: { photos, start, title } | null.
  const [viewer, setViewer] = useState(null);
  const openGen = (g, start = null) => { const photos = viewerPhotosOf(g, (s) => STAGE_SHORT[s] || s); if (photos.length) setViewer({ photos, start: start == null ? photos.length - 1 : start, title: genCode(g) || whenText(g.at) }); };
  const [howOpen, setHowOpen] = useState(null);
  const toggleHow = (genId) => setHowOpen((cur) => (cur === genId ? null : genId));
  const mainId = currentGenId(item);
  const main = gens.find((g) => g.genId === mainId) || null;
  const mainUrl = tab !== "new" && item.useCurrentPhoto ? item.generatedUrl : main?.url || item.generatedUrl || (tab !== "new" ? item.product?.photoUrl : null);
  // While a new photo is being made its place shows Gemini at work, so the
  // current photo joins the strip — it stays in sight to compare.
  const strip = live ? gens : gens.filter((g) => g !== main);
  const howGen = howOpen ? gens.find((g) => g.genId === howOpen) : null;
  const total = totalCostText(item, stats);
  const failedStages = failedStagesOf(item);
  const how = (g, wide) => h.loadHow && canHow(g) && (
    <button data-testid="how-toggle" aria-expanded={howOpen === g.genId} onClick={() => toggleHow(g.genId)} style={{ ...mini, ...(wide ? { width: "100%", marginTop: 4, fontSize: 11 } : {}) }}>
      {howOpen === g.genId ? "Hide" : howLabel(g)}
    </button>
  );
  return (
    <>
      <div style={{ display: "flex", gap: 8 }}>
        {/* The product's CURRENT photo, as the server read it just now (sourceUrl) — never a copy kept on the item. */}
        <Tile testid="original-photo" url={sourceUrlOf(item)} label="Original" onOpen={sourceUrlOf(item) ? () => setViewer({ photos: [{ url: sourceUrlOf(item), label: "Original" }], start: 0, title: null }) : null} />
        {live ? <LiveTile live={live} /> : <Tile testid="main-photo" url={mainUrl} onOpen={main && mainUrl === main.url ? () => openGen(main) : mainUrl ? () => setViewer({ photos: [{ url: mainUrl, label: "Photo" }], start: 0, title: null }) : null} label={tab !== "new" ? (item.useCurrentPhoto ? "Approved — app photo" : "Approved photo") : main ? "Current photo" : mainUrl ? "Photo" : "No photo yet"} />}
      </div>
      {live && <LiveThoughts live={live} />}
      {/* A chain at work: the stages finished so far. */}
      {live && <StageStrip testid="live-stages" photos={live.stages} caption="Stages so far" onOpen={(i) => setViewer({ photos: (live.stages || []).map((x, k) => ({ url: x.url, label: `${k + 1}. ${STAGE_SHORT[x.stage] || x.stage}` })), start: i, title: "Stages so far" })} />}
      {/* The chain that made this photo: each stage's photo, the last one being the photo itself. */}
      {!live && main && <StageStrip testid="gen-stages" photos={stageStripOf(main)} caption={main.pipeline ? `Stages: ${main.pipeline}` : "Stages"} onOpen={(i) => openGen(main, i)} />}
      {/* A chain that failed half-way: what it had made, still there to look at. Never the item's photo. */}
      {!live && tab === "new" && failedStages && <StageStrip testid="failed-stages" photos={failedStages.photos} caption={`${failedStages.reason} — made before that:`} onOpen={(i) => setViewer({ photos: failedStages.photos.map((s, k) => ({ url: s.url, label: `${k + 1}. ${STAGE_SHORT[s.stage] || s.stage}` })), start: i, title: "Stopped half-way" })} />}
      {!live && main && (
        <div data-testid="main-meta" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
          <GenCode gen={main} />
          <span style={{ color: GRAY, fontSize: 11 }}>{[madeTag(main), costText(main, stats)].filter(Boolean).join(" · ")}</span>
          <span style={{ flex: 1 }} />
          {how(main, false)}
          {h.onLove && canLove(tab, main) && <LoveButton item={item} gen={main} onLove={h.onLove} disabled={busy} />}
        </div>
      )}
      {/* A note only (19 Nov 2026): it never disables anything. */}
      {!live && main && item.sourceChanged && tab === "new" && (
        <div data-testid="source-changed" style={{ color: GRAY, fontSize: 11, marginTop: 4 }}>made from the old product photo</div>
      )}
      {/* Footwear placed on the fixed backdrop by code: Gemini's own photo, before that, as a thumbnail. */}
      {!live && main?.uncorrected?.url && (
        <a data-testid="uncorrected" href={main.uncorrected.url} target="_blank" rel="noreferrer" style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, color: GRAY, fontSize: 11, textDecoration: "none" }}>
          <img src={main.uncorrected.url} alt="Before it was placed on your backdrop" loading="lazy" style={{ width: 54, height: 72, objectFit: "cover", borderRadius: 8, background: "#1c1c1e" }} />
          <span>Shoe and box placed on your fixed backdrop. This is {main.provider === "openai" ? "OpenAI" : "Gemini"}'s photo before that.</span>
        </a>
      )}
      {/* What Junid must know about this photo (e.g. Split could not place it): it stays on the card, not only in a passing message. */}
      {!live && main?.note && <div data-testid="gen-note" style={{ color: "#fff", fontSize: 12, marginTop: 6, padding: "8px 10px", borderRadius: 10, background: "rgba(255,255,255,.08)" }}>{main.note}</div>}
      {howGen && howGen === main && !live && <HowPanel pid={item.pid} gen={howGen} loadHow={h.loadHow} />}
      {strip.length > 0 && (
        <div data-testid="earlier-generations" style={{ display: "flex", gap: 10, overflowX: "auto", marginTop: 10, paddingBottom: 2 }}>
          {strip.map((g) => (
            <div key={g.genId} data-gen={g.genId} style={{ flex: "0 0 112px" }}>
              <button type="button" data-testid="gen-thumb" aria-label={`Open photo ${genCode(g) || whenText(g.at)} full screen`} onClick={() => openGen(g)} style={thumbBtn}>
                <img src={g.url} alt={`Earlier photo ${genCode(g) || whenText(g.at)}`} loading="lazy" style={{ width: 112, height: 149, objectFit: "cover", borderRadius: 10, display: "block", background: "#111" }} />
              </button>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 4, minHeight: 40 }}>
                <GenCode gen={g} small />
                {h.onLove && canLove(tab, g) && <LoveButton item={item} gen={g} onLove={h.onLove} disabled={busy} />}
              </div>
              {/* What it cost — on every photo, always (Junid, 3 Dec 2026). */}
              <div data-testid="gen-cost" style={{ color: GRAY, fontSize: 10.5 }}>{[g.pipeline || null, costText(g, stats)].filter(Boolean).join(" · ")}</div>
              {tab === "new" && (item.staleGens || []).includes(g.genId) && (
                <div data-testid="stale-gen" style={{ color: GRAY, fontSize: 10, marginTop: 2 }}>made from the old product photo</div>
              )}
              {tab === "new" && h.onPick && canPick(item, g) && (
                <button disabled={busy} onClick={() => h.onPick(item, g.genId)} style={{ ...bBlue, width: "100%", minHeight: 40, padding: "0 4px", fontSize: 12, marginTop: 4, opacity: busy ? 0.4 : 1 }}>Use this one</button>
              )}
              {how(g, true)}
            </div>
          ))}
        </div>
      )}
      {howGen && (howGen !== main || live) && <HowPanel pid={item.pid} gen={howGen} loadHow={h.loadHow} />}
      {/* Every earlier photo that was made by a chain: its stage-by-stage photos, each one tappable. */}
      {strip.filter((g) => stageStripOf(g, { single: true }).length > 0).map((g) => (
        <StageStrip key={g.genId} testid="earlier-stages" photos={stageStripOf(g, { single: true })} caption={`${genCode(g) || whenText(g.at)} — every stage${g.pipeline ? `: ${g.pipeline}` : ""}`} onOpen={(i) => openGen(g, i)} />
      ))}
      {viewer && <PhotoViewer photos={viewer.photos} start={viewer.start} title={viewer.title} onClose={() => setViewer(null)} />}
      {all.length > 1 && total && <div data-testid="gen-total" style={{ color: GRAY, fontSize: 11, marginTop: 6 }}>{all.length} photos · {total}</div>}
    </>
  );
}

function ItemCard({ item, tab, live, h, stats }) {
  const p = item.product || {};
  const acts = actionsFor(item);
  const [feedback, setFeedback] = useState(false);
  const big = { minHeight: 48, padding: "0 10px", fontSize: 15, flex: 1 };
  const hasPhotoNow = acts.approve;
  // A photo is being made for it but not from this screen (the page was
  // reloaded mid-way, or it was started on another device): said in words.
  const elsewhere = tab === "new" && !live && isGenerating(item);
  const working = !!live || elsewhere;
  // Approve is never held back by a photo being made (19 Nov 2026): only a missing stock price blocks it.
  const approveOn = acts.approveEnabled;
  const useCurrentOn = acts.useCurrentEnabled;
  const uploaded = uploadedText(item.uploadedAt);
  return (
    <div data-pid={item.pid} style={{ ...GLASS, padding: 12, marginBottom: 14 }}>
      {uploaded && <div data-testid="uploaded" style={{ color: INK, fontSize: 13, fontWeight: 700, marginBottom: item.receive ? 2 : 8 }}>{uploaded}</div>}
      {receiveText(item.receive) && <div data-testid="received" style={{ color: item.receive.restock ? AMBER : INK, fontSize: 13, fontWeight: 700, marginBottom: 8 }}>{receiveText(item.receive)}</div>}
      <Photos item={item} tab={tab} stats={stats} live={live} busy={working} h={h} />
      <div style={{ marginTop: 10, color: "#fff", fontWeight: 700, fontSize: 15 }}>{p.name || item.name}</div>
      {shopifyNameLine(item) && tab === "done" && <div style={{ color: BLUE_L, fontSize: 13, marginTop: 2 }}>{shopifyNameLine(item)}</div>}
      <div data-testid="stock" style={{ color: GRAY, fontSize: 12, marginTop: 3 }}>Sizes {sizesText(p.sizes)} · {stockText(item)}</div>
      {tab === "approved" && (
        <>
          <div data-testid="approved-price" style={{ color: "#fff", fontSize: 14, marginTop: 6 }}>{needsStockPrice(p) ? "No stock price" : `${priceText(p.stockPrice)} for the groups`}</div>
          {h.onUnapprove && (
            <button data-testid="unapprove" onClick={() => h.onUnapprove(item)} style={{ ...bGray, minHeight: 44, padding: "0 14px", marginTop: 10, fontSize: 13 }}>Un-approve — back to New</button>
          )}
        </>
      )}
      {tab === "done" && (
        <>
          <div data-testid="status" style={{ color: item.status === "done" ? GREEN : INK, fontSize: 12, marginTop: 6 }}>{statusLine(item)}</div>
          <div style={{ color: GRAY, fontSize: 12, marginTop: 3 }}>{needsStockPrice(p) ? "No stock price" : `${priceText(p.stockPrice)} for the groups`}</div>
          {destinationLines(item).map((l) => <div key={l} style={{ color: GRAY, fontSize: 12, marginTop: 3 }}>{l}</div>)}
        </>
      )}
      {elsewhere && <div data-testid="status" style={{ color: INK, fontSize: 12, marginTop: 6 }}>A photo is being made for this item — it will appear here in a minute.</div>}
      {tab === "new" && item.lastAttempt?.failed === true && !working && !hasPhotoNow && (
        <div data-testid="status" style={{ color: INK, fontSize: 12, marginTop: 6 }}>{statusLine(item)}</div>
      )}
      {PRICE_TABS.includes(tab) && h.onSavePrices && <PriceFields item={item} onSavePrices={h.onSavePrices} needNote={false} />}
      {tab === "new" && acts.approveWhy && <div data-testid="approve-note" style={{ color: INK, fontSize: 12, marginTop: 8 }}>{acts.approveWhy}</div>}
      {tab === "new" && (
        <div data-testid="actions" style={{ display: "flex", gap: 8, marginTop: 12, alignItems: "stretch", flexWrap: "wrap", minHeight: 48 }}>
          <button disabled={working || h.generationPaused} onClick={() => h.onGenerate(item)} style={{ ...bBlue, ...big, opacity: working || h.generationPaused ? 0.5 : 1 }}>{h.generationPaused ? "Generation paused" : working ? "Generating…" : hasPhotoNow ? "Regenerate" : "Generate"}</button>
          {hasPhotoNow && (
            <button disabled={!approveOn} onClick={() => h.onApprove(item)} style={{ ...bGreen, ...big, opacity: approveOn ? 1 : 0.4 }}>Approve</button>
          )}
          {acts.useCurrent && h.onUseCurrent && (
            <button data-testid="use-current" disabled={!useCurrentOn} onClick={() => h.onUseCurrent(item)} style={{ ...bGreen, ...big, background: "transparent", border: `1px solid ${GREEN}`, color: GREEN, opacity: useCurrentOn ? 1 : 0.4 }}>Use current photo</button>
          )}
          {/* Skip sits apart and smaller: it must never be hit for Approve. */}
          <button disabled={working} onClick={() => h.onSkip(item)} style={{ ...bGray, ...big, flex: "0 0 auto", marginLeft: 10, padding: "0 14px", fontSize: 13, fontWeight: 600, background: "transparent", opacity: working ? 0.5 : 1 }}>Skip</button>
        </div>
      )}
      {/* FIND BOX + UPLOAD BOX (S38-BOXFIX, 6 Dec 2026): the box this shoe's photo is made with — from the brand box
          library at once, else searched / drawn in the background, or a photo of the box taken here. "Use this box"
          keeps it for this product: the next Generate puts it in place of a plain or brown box. */}
      {/* EVERY PRODUCT THAT IS NOT CLOTHING, on every tab (Junid, 7 Dec 2026): its own kind of box (watch box, case …). */}
      {h.boxApi && hasBoxTools({ category: p.category, categoryKey: item.categoryKey || p.categoryKey, subcategory: p.subcategory, name: item.name || p.name }) && (
        <div data-testid={`boxtools-${item.pid}`} style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
          <FindBox r={{ pid: item.pid, name: item.name || p.name }} kind={boxKindOf({ category: p.category, categoryKey: item.categoryKey || p.categoryKey, subcategory: p.subcategory, name: item.name || p.name })} api={h.boxApi} disabled={working} style={{ ...bGray, padding: "6px 12px", fontSize: 13 }} />
          <UploadBox pid={item.pid} kind={boxKindOf({ category: p.category, categoryKey: item.categoryKey || p.categoryKey, subcategory: p.subcategory, name: item.name || p.name })} api={h.boxApi} disabled={working} style={{ ...bGray, padding: "6px 12px", fontSize: 13 }} />
        </div>
      )}
      {METHOD_TABS.includes(tab) && h.onMethod && (
        <div data-testid="method" style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 10, fontSize: 11, color: GRAY }}>
          {/* NEXT PHOTO: four explicit choices — engine and method together; the one in use is highlighted. */}
          <span role="radiogroup" aria-label="Next photo: engine and method" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, flex: "1 1 100%" }}>
            {METHOD_CHOICES.map((m) => {
              const on = effectiveChoice(item, h.defaultMethod) === m.key;
              return (
                <button key={m.key} role="radio" aria-checked={on} aria-disabled={working} onClick={() => { if (!working && !on) h.onMethod(item, m.key); }}
                  style={{ ...(on ? bBlue : bGray), minHeight: 40, padding: "0 8px", fontSize: 12, borderRadius: 999, opacity: working ? 0.5 : 1 }}>{m.label}</button>
              );
            })}
          </span>
          <span style={{ flex: 1 }} />
          {hasPhotoNow && !working && h.onReject && (
            <button data-testid="feedback-toggle" aria-expanded={feedback} onClick={() => setFeedback((v) => !v)} style={{ ...mini, borderRadius: 999 }}>Not right?</button>
          )}
        </div>
      )}
      {feedback && hasPhotoNow && !working && (
        <div data-testid="reject-chips" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          {REJECT_CHIPS.map((r) => <button key={r} onClick={() => { setFeedback(false); h.onReject(item, r); }} style={{ ...mini, borderRadius: 999, padding: "0 14px", fontSize: 13 }}>{r}</button>)}
        </div>
      )}
    </div>
  );
}

// The switcher bar: a full-width rounded pill, a circular ‹ on the left and ›
// on the right, the group's name and count centred. A swipe on the bar flips too.
const SWIPE_PX = 40;
function GroupSwitcher({ group, count, onStep }) {
  const startX = useRef(null);
  const canPrev = stepGroup(group, -1) !== null;
  const canNext = stepGroup(group, 1) !== null;
  const circle = (on) => ({
    width: 42, height: 42, flex: "0 0 42px", borderRadius: "50%", border: "1px solid rgba(255,255,255,.18)",
    background: "rgba(255,255,255,.08)", color: "#fff", fontSize: 22, lineHeight: "38px", padding: 0, fontFamily: FONT,
    cursor: on ? "pointer" : "default", opacity: on ? 1 : 0.25,
  });
  return (
    <div data-testid="group-switcher"
      onTouchStart={(e) => { startX.current = e.touches?.[0]?.clientX ?? null; }}
      onTouchEnd={(e) => {
        const x0 = startX.current; startX.current = null;
        const x1 = e.changedTouches?.[0]?.clientX;
        if (x0 == null || x1 == null) return;
        if (x1 - x0 <= -SWIPE_PX) onStep(1); else if (x1 - x0 >= SWIPE_PX) onStep(-1);
      }}
      style={{ ...GLASS, borderRadius: 999, display: "flex", alignItems: "center", gap: 8, width: "100%", boxSizing: "border-box",
        padding: 6, marginBottom: 14, touchAction: "pan-y", userSelect: "none" }}>
      <button aria-label="Previous group" disabled={!canPrev} onClick={() => onStep(-1)} style={circle(canPrev)}>‹</button>
      <div data-testid="group-name" aria-live="polite" style={{ flex: 1, textAlign: "center", color: "#fff", fontWeight: 800, fontSize: 16 }}>
        {`${groupLabel(group)} · ${Number.isFinite(count) ? count : "…"}`}
      </div>
      <button aria-label="Next group" disabled={!canNext} onClick={() => onStep(1)} style={circle(canNext)}>›</button>
    </div>
  );
}
/*@lifted core2: PAUSE_SWITCHES, EMPTY, deviceStorage, ask, DEFAULT_METHOD and 4 more (NewArrivalsScreen.engine.jsx)*/

export default function NewArrivalsScreen({ api, onExit, initialTab = "new", storage = deviceStorage() }) {/*@lifted useNewArrivalsEngine (NewArrivalsScreen.engine.jsx)*/
  const {
    tab, setTab, group, data, live, toasts, undo, list, lookSheet, onStepGroup, refreshing, refreshNow, loadingMore, loadMore, h, plan, planBusy,
    onPreview, onPostAll, onUndo, undoOne, pauseBusy, onPause, items, stats, floating,
  } = useNewArrivalsEngine({ api, onExit, initialTab, storage });/*@back*/
  return (
    // Room at the bottom for the messages: they never cover the last card's buttons. Always the same room, so a
    // message coming or going never changes the page's height (at the bottom that would move the cards).
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT, padding: "14px 14px 230px" }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
          <button onClick={onExit} style={{ ...bGray, minHeight: 40, padding: "0 12px" }} aria-label="Back">←</button>
          <div style={{ fontSize: 20, fontWeight: 800, flex: 1 }}>New Arrivals</div>
          <div data-testid="spent" style={{ color: GRAY, fontSize: 11 }}>{spentText(stats)}</div>
          <button data-testid="refresh" onClick={refreshNow} disabled={refreshing} style={{ ...bGray, minHeight: 40, padding: "0 12px", fontSize: 13, opacity: refreshing ? 0.5 : 1 }}>Refresh</button>
        </div>
        {/* THE PAUSE SWITCHES (Junid only): New Arrivals generation and WhatsApp posting. Paused = this card's Generate is
            refused on the server (newArrivalsStudio) and the Mac mini poster sends nothing. Marathon Social and the
            Shopify Publisher's AI Studio are NOT on this switch (12 Oct). Everyone else sees the state as a line. */}
        {data.pause && (
          <div data-testid="pause" style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
            {PAUSE_SWITCHES.map((sw) => {
              const paused = data.pause[sw.key] === true;
              return (
                <div key={sw.key} data-testid={`pause-${sw.key}`} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                  <span style={{ flex: 1 }}>{sw.label}: <b data-testid={`pause-${sw.key}-state`}>{paused ? "Paused" : "On"}</b></span>
                  {data.canPause && (
                    <button role="switch" aria-checked={!paused} aria-label={`${sw.label}: ${paused ? "resume" : "pause"}`} disabled={pauseBusy === sw.key}
                      onClick={() => onPause(sw.key, !paused)}
                      style={{ ...(paused ? bGray : bBlue), minHeight: 36, padding: "0 12px", borderRadius: 999, fontSize: 12, opacity: pauseBusy === sw.key ? 0.5 : 1 }}>
                      {paused ? "Switch on" : "Pause"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <div role="tablist" style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          {TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)} style={{ ...(tab === t.key ? tabOn : tabOff), flex: 1, minHeight: 40, padding: "0 14px" }}>
              {t.label}{Number.isFinite(data.tabCounts[t.key]) ? ` ${data.tabCounts[t.key]}` : ""}
            </button>
          ))}
        </div>
        {isGroupTab(tab) && (
          <GroupSwitcher group={group} onStep={onStepGroup} count={data.groupCounts ? data.groupCounts[group] : (data.items ? data.total : null)} />
        )}
        {tab === "new" && data.windowDays && (
          <div data-testid="window-line" style={{ color: GRAY, fontSize: 11, marginBottom: 10 }}>
            Uploaded in the last {data.windowDays} days{data.receiveWindowDays ? `, or received at Central in the last ${data.receiveWindowDays} days` : ""} (plus older items with a photo waiting for you), in stock, newest first{data.noStockPrice ? ` · ${data.noStockPrice[group] || 0} with no stock price` : ""}
          </div>
        )}
        {tab === "approved" && (
          <div data-testid="post-all" style={{ ...GLASS, padding: 12, marginBottom: 14 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <button data-testid="post-all-button" disabled={!!data.postAll?.block || planBusy || !data.canPause} onClick={onPostAll}
                style={{ ...bGreen, flex: 1, minHeight: 48, fontSize: 15, opacity: data.postAll?.block || planBusy || !data.canPause ? 0.45 : 1 }}>Post all approved</button>
              <button data-testid="post-preview" disabled={planBusy} onClick={onPreview} style={{ ...bGray, minHeight: 48, padding: "0 14px", fontSize: 13 }}>Preview posts</button>
            </div>
            {data.postAll?.block && <div data-testid="post-all-block" style={{ color: INK, fontSize: 12, marginTop: 8 }}>{data.postAll.block}</div>}
            {plan && (
              <div data-testid="post-plan" style={{ color: GRAY, fontSize: 12, marginTop: 8 }}>
                <div style={{ color: "#fff", marginBottom: 4 }}>{plan.dryRun ? "Preview — nothing sent:" : "Sent to the Mac mini:"} {plan.photos} photo(s) in {plan.posts?.length || 0} post(s). Footwear first, then clothing.</div>
                {(plan.posts || []).map((p, i) => <div key={i}>{planLine(p)}</div>)}
                {(plan.skipped || []).length > 0 && <div style={{ marginTop: 4 }}>Not in the plan: {plan.skipped.length} ({[...new Set(plan.skipped.map((x) => x.why))].join(", ")})</div>}
              </div>
            )}
          </div>
        )}
        {items === null && <div style={{ color: GRAY }}>Loading…</div>}
        {items && list.rows.length === 0 && <div data-testid="list-empty" style={{ color: GRAY }}>{data.loadFailed ? "Could not load the list. Trying again…" : "Nothing here."}</div>}
        {items && list.rows.map(({ item: it, ...row }) => (
          <StableRow key={it.pid} row={row} goneText="Moved on"
            undo={row.done === "Skipped ✓" && undo?.entries?.some((e) => e.item.pid === it.pid) ? { onClick: () => undoOne(it.pid) } : null}>
            <ItemCard item={it} tab={tab} live={live[it.pid] || null} h={h} stats={stats} />
          </StableRow>
        ))}
        {items && data.nextCursor && (
          <button disabled={loadingMore} onClick={loadMore} style={{ ...bGray, width: "100%", minHeight: 44, opacity: loadingMore ? 0.5 : 1 }}>
            {loadingMore ? "Loading…" : `Load more (${items.length} of ${data.total ?? "?"} shown)`}
          </button>
        )}
      </div>
      {/* At the bottom, above the messages: never over the header, never pushing a card. */}
      <NewRowsBar count={list.newCount} onShow={list.showNew} style={{ bottom: `calc(env(safe-area-inset-bottom, 0px) + ${floating ? 250 : 24}px)` }} />
      {floating && (
        <div style={{ position: "fixed", left: 14, right: 14, bottom: "calc(14px + env(safe-area-inset-bottom, 0px))", zIndex: 50, display: "flex", flexDirection: "column", gap: 8, alignItems: "center", pointerEvents: "none" }}>
          {toasts.map((t) => (
            <div key={t.id} data-testid="toast" role="status" style={{ ...GLASS, background: "#0a0e18", maxWidth: 532, width: "100%", boxSizing: "border-box", padding: "11px 12px", fontSize: 14, color: "#fff" }}>{t.text}</div>
          ))}
          {undo && (
            <div data-testid="undo-toast" role="status" style={{ ...GLASS, background: "#0a0e18", maxWidth: 532, width: "100%", boxSizing: "border-box", padding: "8px 12px", display: "flex", alignItems: "center", gap: 10, fontSize: 14, color: "#fff", pointerEvents: "auto" }}>
              <div style={{ flex: 1 }}>{undo.text}</div>
              <button onClick={onUndo} style={{ ...bBlue, minHeight: 44, padding: "0 18px" }}>Undo</button>
            </div>
          )}
        </div>
      )}
      {lookSheet}
    </div>
  );
}
