// ─── BARCODE CATALOG ──────────────────────────────────────────────────────────
// Browse-and-batch-print barcodes across the whole catalog (the standalone card to
// complement the on-save sheet in Set Qty / New Product). Search products, expand a
// product to see its sizes with current on-hand (summed across all locations),
// select sizes across one or many products, set copies per size, and print them all
// in one batch. Reuses the #73 value model + transport exactly:
//   • ensureBarcode (generate-if-missing / reuse-if-present / never regenerate) —
//     called ONLY at print time, so merely browsing never reserves codes.
//   • printLabels / TRANSPORTS (Phomemo / Xprinter) as-is.
// Admin-only. Read-only against /stock (display of on-hand); the only write is the
// barcode reservation at print, via the shared barcodeStore.

import { SheetBack } from "../sky/innerBack.js";
import { useKept } from "../sky/wayBack.js";
import { useOpenAtTop } from "../sky/openAtTop.js";
import React, { useState, useMemo, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ref, set } from "firebase/database";
import { database } from "../../firebase";
import { useStockCells, useLocations } from "./useStock";
import { transferTargets, labelFor } from "./locations";
import FilterPicker from "./FilterPicker";
import SkyOverlay from "../sky/SkyOverlay.jsx";
import TopFade from "../sky/TopFade.jsx";
import { ensureBarcode, getBarcode } from "./barcodeStore";
import { code128Modules } from "./barcode";
import { TRANSPORTS, printLabels, printTest, connectTransport, getXprinterDiag, defaultTransportId, rememberTransport } from "./printers";
import PrinterStatus from "./PrinterStatus";
import { Toast, Empty } from "./widgets";
import { searchProducts } from "../../utils/productSearch";
import { isDeactivated } from "../../utils/deactivation";
import { formatSize } from "../../utils/sizeLabel";
import { SizeTag } from "../SizeTag";
import { serverNowIso, serverNowMs } from "../../utils/serverTime";
import { scopedLocationIds, withinScope } from "../../utils/shopScope";
import "../../styles/sky-barcode.css";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";

const keyOf = (pid, size) => `${pid}|${size}`;

// Laptop breakpoint — switches Barcodes into the centered workspace layout.
function useWide(px = 1024) {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(`(min-width:${px}px)`).matches);
  useEffect(() => {
    const m = window.matchMedia(`(min-width:${px}px)`);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [px]);
  return wide;
}

// Product thumbnail — same pattern as Transfer/Locator (product.photoUrl). Tap to open full.
function Thumb({ product, size = 40, onOpen }) {
  const url = primaryPhotoUrl(product);
  if (url) return <PrimaryPhoto product={product} alt="" onClick={onOpen ? (e) => { e.stopPropagation(); onOpen(); } : undefined}
    style={{ width: size, height: size, objectFit: "cover", borderRadius: 9, flexShrink: 0, cursor: onOpen ? "zoom-in" : "default" }}
    onError={(e) => { e.currentTarget.style.display = "none"; }} />;
  return <div style={{ width: size, height: size, borderRadius: 9, background: "rgba(120,150,255,.08)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.5, flexShrink: 0 }}>👟</div>;
}

// ─── THE PRODUCT CARD (sky redesign, Junid 5 Nov: "complete redesign, make it
// proper") ───────────────────────────────────────────────────────────────────
// One glass card for both layouts. Presentation only: the same handlers as the
// old row — tap the head to open/close (setOpenId), tap a size to pick it
// (toggle + setLastKey, exactly what the checkbox did), the stepper and the
// copies field write the same count, the photo opens the same lightbox.
export const BCS_CSS = `
.bcs2{border-radius:22px;color:var(--sky-ink);font-family:var(--sky-font);overflow:hidden;
  background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .42));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .8));box-shadow:inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * .9)),0 10px 24px rgba(10,60,140,.16);
transition:box-shadow .18s,background .18s}
.bcs2:hover{background:rgb(var(--sky-h) / calc(var(--sky-h1) * .52))}
.bcs2[data-open="1"]{background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .6));box-shadow:inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * 1)),0 12px 24px rgba(10,60,140,.22)}
.bcs2[data-picked="1"]{box-shadow:inset 0 0 0 2px var(--sky-navy),0 10px 24px rgba(10,60,140,.16)}
.bcs2__head{display:flex;align-items:center;gap:14px;width:100%;min-height:72px;padding:9px 16px 9px 10px;background:none;border:0;cursor:pointer;text-align:left;color:inherit;font:inherit}
.bcs2__ph{flex:0 0 auto;width:54px;height:54px;border-radius:13px;overflow:hidden;background:var(--sky-solid);box-shadow:0 3px 10px rgba(10,60,140,.16);display:grid;place-items:center;font-size:24px}
.bcs2__ph img{width:100%;height:100%;object-fit:cover;display:block;cursor:zoom-in}
.bcs2__tx{flex:1;min-width:0;display:flex;flex-direction:column}
.bcs2__nm{font-size:16px;font-weight:800;line-height:1.25;letter-spacing:-.01em;color:var(--sky-ink-deep);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bcs2__meta{margin-top:3px;font-size:14px;font-weight:600;color:var(--sky-ink)}
.bcs2__sel{flex:0 0 auto;font-size:12px;font-weight:800;color:var(--sky-on-fill);background:var(--sky-fill);border-radius:999px;padding:4px 10px;font-variant-numeric:tabular-nums}
.bcs2__chev{flex:0 0 auto;width:22px;height:22px;display:grid;place-items:center;color:var(--sky-ink-deep);transition:transform .18s}
.bcs2[data-open="1"] .bcs2__chev{transform:rotate(90deg)}
.bcs2__sizes{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px;padding:12px 12px 14px;border-top:1px solid rgb(var(--sky-i) / .08)}
.bcs2__sz{display:flex;flex-direction:column;align-items:stretch;gap:6px;border-radius:14px;padding:9px 8px 8px;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .66));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));color:var(--sky-ink)}
.bcs2__szb{display:flex;flex-direction:column;align-items:center;gap:3px;background:none;border:0;padding:0;cursor:pointer;color:inherit;font:inherit}
.bcs2__szv{font-size:18px;font-weight:800;font-variant-numeric:tabular-nums;line-height:1.1}
.bcs2__oh{font-size:11px;font-weight:700;color:var(--sky-ink-2)}
.bcs2__oh b{font-weight:900}
.bcs2__sz[data-picked="1"]{background:var(--sky-fill);border-color:var(--sky-fill);color:var(--sky-on-fill);box-shadow:0 10px 22px -10px rgba(0,40,170,.9)}
.bcs2__sz[data-picked="1"] .bcs2__oh,.bcs2__sz[data-picked="1"] .bcs2__oh b{color:rgba(255,255,255,.92)}
.bcs2__stp{display:flex;align-items:center;height:30px;border-radius:999px;background:var(--sky-solid);overflow:hidden}
.bcs2__stp button{flex:0 0 28px;height:30px;border:0;background:none;color:var(--sky-navy);font:800 16px/1 var(--sky-font);cursor:pointer}
.bcs2__stp input{flex:1;min-width:0;width:100%;height:30px;border:0;background:none;text-align:center;color:var(--sky-ink);font:800 13px/1 var(--sky-font);outline:none;-moz-appearance:textfield}
.bcs2__stp input::-webkit-outer-spin-button,.bcs2__stp input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.bcs2 :focus-visible{outline:2px solid var(--sky-navy);outline-offset:2px}
@media (prefers-reduced-motion:reduce){.bcs2,.bcs2__chev{transition:none}}
`;

// ─── THE DESKTOP PAGE (Junid 5 Nov: "this is exactly what I want" — his
// Blue Sky Barcode Studio mock-up) ────────────────────────────────────────────
// Three columns on the bare room: a glass sidebar (wordmark, Home, Location,
// Category, Printer), the white "Barcode Studio" heading + search + count +
// a two-up grid of compact cards, and two glass cards on the right (Print
// tray, Label preview). White text sits on the sky / thin glass with the sky
// text shadow, as in the mock-up.
export const BCS_PAGE_CSS = `
/* FIXED FRAME (Junid 5 Nov): only the product list scrolls. While this page
   is mounted the document never scrolls; the frame fills the viewport under
   the header (its top is measured: --bcsp-top), three columns, one row.
   Not position:fixed — WebKit will not wheel-scroll a list inside one. */
html,body{overflow:hidden!important;overscroll-behavior:none}
.bcsp{position:relative;height:calc(100vh - var(--bcsp-top,140px));height:calc(100dvh - var(--bcsp-top,140px));display:grid;grid-template-columns:212px minmax(0,1fr) 296px;grid-template-rows:minmax(0,1fr);gap:0 26px;padding:8px 30px 0;color:#fff;font-family:var(--sky-font);box-sizing:border-box;overflow:hidden}
.bcsp *{box-sizing:border-box}
.bcsp__glass{border-radius:var(--id-r-card);background:var(--id-card);border:1px solid var(--id-line);box-shadow:var(--id-shadow);}
.bcsp__w{text-shadow:var(--sky-text-shadow)}
.bcsp__side{align-self:stretch;margin-bottom:24px;overflow-y:auto;scrollbar-width:none;padding:24px 16px 18px;display:flex;flex-direction:column}
.bcsp__side::-webkit-scrollbar{display:none}
.bcsp__mark{display:flex;align-items:baseline;gap:9px;padding:0 8px 22px;color:#fff;text-shadow:var(--sky-text-shadow)}
.bcsp__mark b{font-size:25px;font-weight:900;font-style:italic;letter-spacing:-.04em}
.bcsp__mark span{font-size:11px;font-weight:800;font-style:italic;letter-spacing:.5em}
html[data-sky="on"] #root .bcsp .bcsp__home{display:flex;align-items:center;gap:8px;width:100%;height:46px;padding:0 16px;border-radius:15px;background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .88))!important;border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1))!important;color:var(--sky-ink-deep)!important;font:700 16px/1 var(--sky-font);cursor:pointer;box-shadow:0 6px 16px rgba(10,60,140,.12)}
.bcsp__lab{font-size:12px;font-weight:800;letter-spacing:.22em;text-transform:uppercase;color:#fff;text-shadow:var(--sky-text-shadow);padding:26px 8px 10px}
.bcsp__selw{position:relative}
.bcsp__selw svg{position:absolute;right:15px;top:50%;transform:translateY(-50%);pointer-events:none;color:var(--sky-ink-deep)}
html[data-sky="on"] #root .bcsp select.bcsp__sel{-webkit-appearance:none;appearance:none;width:100%;height:48px;padding:0 40px 0 16px;border-radius:15px;background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .88))!important;border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1))!important;color:var(--sky-ink-deep)!important;font:700 16px/1 var(--sky-font);cursor:pointer}
html[data-sky="on"] #root .bcsp .bcsp__pr{display:flex;align-items:center;gap:9px;width:100%;margin-bottom:6px;height:42px;padding:0 14px;border-radius:13px;text-align:left;font:600 14px/1 var(--sky-font);cursor:pointer;background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .4))!important;border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .75))!important;color:var(--sky-ink)!important}
html[data-sky="on"] #root .bcsp .bcsp__pr[data-on="1"]{background:rgb(var(--sky-p) / calc(var(--sky-p1) * .86))!important;border-color:rgb(var(--sky-r) / calc(var(--sky-r1) * 1))!important;color:var(--sky-ink-deep)!important;font-weight:800}
html[data-sky="on"] #root .bcsp .bcsp__pr:disabled{cursor:not-allowed;opacity:.55}
.bcsp__dot{flex:0 0 auto;width:8px;height:8px;border-radius:50%;background:var(--sky-good);box-shadow:0 0 0 3px var(--sky-good-rim)}
.bcsp__diag{margin-top:8px;padding:10px 11px;border-radius:12px;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .8));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));color:var(--sky-ink-deep);font:600 11px/1.4 ui-monospace,monospace;word-break:break-word;display:flex;gap:6px}
html[data-sky="on"] #root .bcsp .bcsp__x{background:none!important;border:0!important;padding:0;color:var(--sky-ink)!important;cursor:pointer;font-size:13px}
.bcsp__queued{margin-top:16px;padding:14px;border-radius:16px;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .72));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));color:var(--sky-ink-deep)}
.bcsp__queued b{display:block;font-size:26px;font-weight:900;line-height:1;color:var(--sky-navy);font-variant-numeric:tabular-nums}
.bcsp__queued span{display:block;margin-top:4px;font-size:12px;font-weight:600}
.bcsp__main{min-width:0;min-height:0;height:100%;display:flex;flex-direction:column;padding-top:8px}
.bcsp__head{flex:0 0 auto}
.bcsp__h1{margin:0;font-size:34px;font-weight:800;letter-spacing:-.025em;line-height:1.1;color:#fff;text-shadow:var(--sky-text-shadow)}
.bcsp__sub{margin-top:8px;font-size:18px;font-weight:500;color:#fff;text-shadow:var(--sky-text-shadow)}
.bcsp__srch{position:relative;margin:14px 0 18px}
.bcsp__srch svg{position:absolute;z-index:1;left:18px;top:50%;transform:translateY(-50%);color:#fff;pointer-events:none}
html[data-sky="on"] #root .bcsp input.bcsp__in:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]){width:100%;height:42px;padding:0 18px 0 50px;border-radius:999px;background:var(--id-ctl-bg)!important;border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .75))!important;color:#fff!important;caret-color:#fff;font:600 17px/1 var(--sky-font);outline:none;text-shadow:0 1px 6px rgba(0,40,110,.35);
}
html[data-sky="on"] #root .bcsp input.bcsp__in:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"])::placeholder{color:rgba(255,255,255,.92)!important}
.bcsp__n{margin:34px 4px 16px;font-size:17px;font-weight:800;color:#fff;text-shadow:var(--sky-text-shadow);font-variant-numeric:tabular-nums}
.bcsp__list{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;scrollbar-width:none;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:6px 4px 48px;margin:0 -4px}
.bcsp__list::-webkit-scrollbar{display:none}
.bcsp__fade{height:12px;margin:0 -4px -12px;z-index:1}
.bcsp__grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px 20px;align-items:start}
/* The cards: the look's own surface; an outline by night only (tabs/look.css). */
.bcsp .bcs2{background:var(--id-card);border-color:var(--row-line)}
.bcsp .bcs2:hover{background:rgb(var(--sky-h) / calc(var(--sky-h1) * .74))}
.bcsp .bcs2[data-open="1"]{background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .78))}
.bcsp__right{min-height:0;height:100%;overflow-y:auto;scrollbar-width:none;display:flex;flex-direction:column;gap:26px;padding-bottom:24px}
.bcsp__right::-webkit-scrollbar{display:none}
.bcsp__tray{display:flex;flex-direction:column;min-height:240px;max-height:62%;flex:0 1 auto}
.bcsp__lp{flex:0 0 auto}
.bcsp__th{display:flex;align-items:center;gap:12px;padding:18px 18px 16px;border-bottom:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .35))}
.bcsp__th h2{margin:0;font-size:22px;font-weight:800;letter-spacing:-.015em;color:#fff;text-shadow:var(--sky-text-shadow)}
.bcsp__badge{min-width:44px;height:30px;padding:0 12px;border-radius:999px;display:grid;place-items:center;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .85));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));color:var(--sky-ink-deep);font-size:16px;font-weight:900;font-variant-numeric:tabular-nums}
html[data-sky="on"] #root .bcsp .bcsp__clear{margin-left:auto;background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .72))!important;border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1))!important;color:var(--sky-ink-deep)!important;border-radius:999px;padding:6px 12px;font:700 13px/1 var(--sky-font);cursor:pointer}
.bcsp__empty{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:34px 16px;font-size:16px;font-weight:600;color:#fff;text-shadow:var(--sky-text-shadow);text-align:center}
.bcsp__empty svg{color:#fff;filter:drop-shadow(0 2px 8px rgba(0,40,110,.4))}
.bcsp__items{padding:10px 12px;display:flex;flex-direction:column;gap:6px;min-height:0;overflow-y:auto;scrollbar-width:none}
.bcsp__items::-webkit-scrollbar{display:none}
.bcsp__it{display:flex;align-items:center;gap:10px;padding:9px 10px 9px 12px;border-radius:14px;background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .72));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));color:var(--sky-ink-deep);cursor:pointer}
.bcsp__it[data-last="1"]{background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .92));box-shadow:inset 0 0 0 2px var(--sky-navy)}
.bcsp__itn{font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bcsp__its{font-size:12px;font-weight:600;color:var(--sky-ink-2)}
.bcsp__foot{padding:4px 14px 16px}
html[data-sky="on"] #root .bcsp .bcsp__print{width:100%;height:50px;border-radius:999px;display:flex;align-items:center;justify-content:center;gap:9px;background:var(--sky-fill)!important;border:0!important;color:var(--sky-on-fill)!important;font:800 15px/1 var(--sky-font);cursor:pointer;box-shadow:var(--id-shadow)}
html[data-sky="on"] #root .bcsp .bcsp__print:disabled{cursor:not-allowed;opacity:.55;box-shadow:none}
.bcsp__lp{padding:18px 18px 20px}
.bcsp__lp h2{margin:0 0 6px;font-size:22px;font-weight:800;letter-spacing:-.015em;color:#fff;text-shadow:var(--sky-text-shadow)}
.bcsp__lpe{display:flex;flex-direction:column;align-items:center;gap:16px;padding:22px 6px 6px;font-size:16px;font-weight:500;color:#fff;text-shadow:var(--sky-text-shadow);text-align:center}
.bcsp__lpi{width:62px;height:62px;border-radius:16px;display:grid;place-items:center;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .9));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));color:var(--sky-ink-deep);box-shadow:0 8px 20px rgba(10,60,140,.16)}
.bcsp__label{margin-top:10px;background:#f7f7f2;color:#0a0a0a;border-radius:10px;padding:12px 14px 10px;box-shadow:0 12px 24px -6px rgba(0,30,90,.5);font-family:'SF Mono',ui-monospace,monospace}
/* Scale of design/barcode-studio.png (Junid 12 Nov), measured by overlay at
   1440 wide: a wider side panel and tray column, the big title, taller cards
   with the larger name, size count and photo, taller Home and dropdowns. */
.bcsp{grid-template-columns:238px minmax(0,1fr) 330px;gap:0 22px;padding:4px 24px 0}
.bcsp__h1{font-size:44px;letter-spacing:-.03em}
.bcsp__srch{margin:12px 0 16px}
html[data-sky="on"] #root .bcsp input.bcsp__in:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]){height:46px;font-size:19px}
html[data-sky="on"] #root .bcsp .bcsp__home{height:52px;font-size:19px;border-radius:18px}
html[data-sky="on"] #root .bcsp select.bcsp__sel{height:54px;font-size:19px;border-radius:18px}
.bcsp__lab{font-size:14px;padding:28px 10px 10px}
.bcsp__grid{gap:14px 20px}
.bcsp .bcs2__head{min-height:84px;gap:16px;padding:9px 18px 9px 14px}
.bcsp .bcs2__ph{width:66px;height:66px;border-radius:14px}
.bcsp .bcs2__nm{font-size:19px;letter-spacing:-.02em}
.bcsp .bcs2__meta{font-size:17px;font-weight:500;color:var(--sky-ink-deep)}
.bcsp .bcs2__chev svg{width:22px;height:22px}
.bcsp__th h2,.bcsp__lp h2{font-size:26px;letter-spacing:-.02em}
.bcsp__empty,.bcsp__lpe{font-size:17px}
/* 1280-wide laptops: the same page a step smaller, so names still fit. */
@media (max-width:1439px){.bcsp{grid-template-columns:210px minmax(0,1fr) 288px;gap:0 18px;padding:4px 20px 0}
  .bcsp .bcs2__head{min-height:78px;gap:13px;padding:9px 14px 9px 11px}.bcsp .bcs2__ph{width:58px;height:58px}
  .bcsp .bcs2__nm{font-size:17px}.bcsp .bcs2__meta{font-size:15px}.bcsp__h1{font-size:40px}}
@media (max-width:1279px){.bcsp{grid-template-columns:196px minmax(0,1fr) 264px;gap:0 18px;padding:8px 18px 0}.bcsp__grid{grid-template-columns:minmax(0,1fr)}.bcsp__h1{font-size:34px}}
/* THE IDENTITY (S161, Junid 24 Dec): white glass and navy by day, dark glass by
   night; light type; compact pills. Skin tokens only. */
.bcsp,.bcsp__h1,.bcsp__sub,.bcsp__lab,.bcsp__th h2,.bcsp__lp h2,.bcsp__empty,.bcsp__empty svg,.bcsp__lpe,.bcsp__srch svg{color:var(--sky-ink-deep);text-shadow:none;filter:none}
.bcsp__h1{font-weight:500;font-size:36px;letter-spacing:-.02em}
.bcsp__th h2,.bcsp__lp h2{font-size:20px;font-weight:500;letter-spacing:-.01em}
.bcsp__th{border-bottom-color:var(--id-line)}
.bcsp__lab{font-size:13px;font-weight:500;letter-spacing:0;text-transform:none;color:var(--id-quiet);padding:18px 10px 7px}
html[data-sky="on"] #root .bcsp :is(.bcsp__home,select.bcsp__sel){height:44px;font:500 15.5px/1 var(--sky-font);border-radius:999px;background:var(--id-ctl-bg)!important;border:1px solid var(--id-line)!important;box-shadow:none}
html[data-sky="on"] #root .bcsp .bcsp__home{width:auto;align-self:flex-start}
html[data-sky="on"] #root .bcsp input.bcsp__in:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]){height:46px;font:400 16.5px/1 var(--sky-font);background:var(--id-ctl-bg)!important;border:1px solid var(--id-line)!important;color:var(--sky-ink-deep)!important;caret-color:currentColor;text-shadow:none}
html[data-sky="on"] #root .bcsp input.bcsp__in:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"])::placeholder{color:var(--id-quiet)!important}
.bcsp .bcs2,.bcsp .bcs2:hover,.bcsp .bcs2[data-open="1"]{border-radius:22px;background:var(--id-card);border-color:var(--id-line);box-shadow:var(--id-shadow)}
.bcsp .bcs2__nm{font-size:16px;font-weight:500;letter-spacing:0}.bcsp .bcs2__meta{font-size:13.5px;font-weight:400;color:var(--id-quiet)}
.bcsp .bcs2__ph{border-radius:16px}
.bcsp__empty,.bcsp__lpe{font-size:15px;font-weight:400}
.bcsp__badge{min-width:32px;height:28px;font-size:14px;font-weight:500;background:var(--id-ctl-bg);border-color:var(--id-line)}
.bcsp__queued,.bcsp__it{background:var(--id-ctl-bg);border-color:var(--id-line)}
.bcsp__queued b{font-size:32px;font-weight:300}.bcsp__itn{font-weight:500}.bcsp__its{font-weight:400;color:var(--id-quiet)}
.bcsp__it[data-last="1"]{background:var(--id-ctl-bg);box-shadow:inset 0 0 0 1.5px var(--sky-fill)}
.bcsp__lpi{background:var(--id-ctl-bg);border-color:var(--id-line);box-shadow:none}
.bcsp__foot{display:flex;justify-content:center;padding:8px 14px 18px}
html[data-sky="on"] #root .bcsp .bcsp__print{width:auto;min-width:200px;height:46px;padding:0 24px;font-weight:500;box-shadow:none;transition:transform .13s ease-out,opacity .13s ease-out}
html[data-sky="on"] #root .bcsp .bcsp__print:active:not(:disabled){transform:scale(.96);opacity:.85}
html[data-sky="on"] #root .bcsp .bcsp__clear{background:var(--id-ctl-bg)!important;border-color:var(--id-line)!important;font-weight:500;padding:8px 14px}
@media (prefers-reduced-motion:reduce){.bcsp *{transition:none!important}}
`;

const IcoChevDown = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>;
const IcoClose = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;
const IcoPrinter = ({ s = 16 }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2.5" /><rect x="7" y="14" width="10" height="7" rx="1" /></svg>;

// Presentation of the desktop Barcode Studio. Every value and handler comes
// from BarcodeCatalog unchanged (the dev harness mounts it with fixtures).
export function BarcodeStudioDesktop(v) {
  const { onExit, loc, setLoc, locOptions, categories, cat, setCat, transport, setTransport, diagText, setDiagText,
          totalCopies, canMint, search, setSearch, filtered, openId, setOpenId, sel, onHand, toggle, setCount,
          lastKey, setLastKey, lastItem, lastP, previewCode, selList, clearSel, busy, doPrint, doTest, onPhoto } = v;
  // The frame starts where the header ends; measured, not guessed, and
  // re-measured on resize. Wheel over the title/search/count scrolls the list.
  const frameRef = useRef(null);
  const listRef = useRef(null);
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el) return undefined;
    // The page cannot scroll while this frame is up, so the frame's own top
    // is exactly the height of everything above it (the header).
    const measure = () => {
      const top = Math.round(el.getBoundingClientRect().top);
      el.style.setProperty("--bcsp-top", `${Math.max(0, top)}px`);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  const forwardWheel = (e) => {
    const list = listRef.current;
    if (list && !list.contains(e.target)) list.scrollTop += e.deltaY;
  };
  return (
    <div className="bcsp" data-testid="barcode-studio" ref={frameRef}>
      <style>{BCS_CSS}</style>
      <style>{BCS_PAGE_CSS}</style>

      <aside className="bcsp__side bcsp__glass">
        <div className="bcsp__mark" data-contrast-exempt="" data-legacy-header=""><b>marathon</b><span>CLUB</span></div>
        <button type="button" className="bcsp__home one-back" onClick={onExit}>← Home</button>

        <div className="bcsp__lab">Location</div>
        <div className="bcsp__selw">
          <select className="bcsp__sel" value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="Location">
            {locOptions.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
          <IcoChevDown />
        </div>
        {categories.length > 1 && <>
          <div className="bcsp__lab">Category</div>
          <div className="bcsp__selw">
            <select className="bcsp__sel" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
              <option value="all">All</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <IcoChevDown />
          </div>
        </>}

        {/* The printer choice stays, as in today's app: one joined row, the live printer line under it. */}
        <div className="bcsp__lab">Printer</div>
        <div className="id-join bcsp__printer" role="group" aria-label="Printer">
          {TRANSPORTS.map((t) => (
            <button key={t.id} type="button" aria-pressed={transport === t.id} disabled={!t.supported()} title={t.label} onClick={() => t.supported() && setTransport(t.id)}>
              {t.label.replace(/\s*\((?:bluetooth|usb|ble)\)\s*$/i, "")}
            </button>
          ))}
        </div>
        {transport === "phomemo" && <button type="button" className="id-chip" style={{ marginTop: 10 }} onClick={doTest} disabled={busy} aria-busy={busy || undefined}>Test print</button>}
        {transport === "xprinter" && <PrinterStatus style={{ marginTop: 10 }} />}
        {diagText && (
          <div className="bcsp__diag">
            <span style={{ flex: 1 }}>{diagText}</span>
            <button type="button" className="bcsp__x" aria-label="Dismiss" onClick={() => setDiagText(null)}>✕</button>
          </div>
        )}
        <div style={{ flex: 1 }} />
        {totalCopies > 0 && (
          <div className="bcsp__queued">
            <b>{totalCopies}</b>
            <span>label{totalCopies !== 1 ? "s" : ""} queued · {selList.length} size{selList.length !== 1 ? "s" : ""}</span>
          </div>
        )}
      </aside>

      <main className="bcsp__main" onWheel={forwardWheel}>
        <div className="bcsp__head" data-testid="bcsp-head">
        <h1 className="bcsp__h1" data-contrast-exempt="">Barcode Studio</h1>
        {/* Junid 5 Nov: no subtitle, no product count — the list gets the room.
            The reprint-only note stays for accounts that cannot create codes. */}
        {!canMint && <div className="bcsp__sub" data-contrast-exempt="">Re-print existing labels — new codes are created by warehouse/admin.</div>}
        <div className="bcsp__srch">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7.5" /><path d="M20.5 20.5l-4.2-4.2" /></svg>
          <input className="bcsp__in" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products..." aria-label="Search products" />
        </div>
        </div>
        <TopFade className="bcsp__fade" />
        <div className="bcsp__list" ref={listRef} data-testid="bcsp-list">
        {filtered.length === 0 ? <Empty>No products match.</Empty> : (
          <div className="bcsp__grid">
            {filtered.map((p) => (
              <BcsCard key={p.id} p={p} expanded={openId === p.id} sel={sel} onHand={onHand}
                       onToggleOpen={() => setOpenId(openId === p.id ? null : p.id)}
                       onPick={(sz, k) => { toggle(p, sz); setLastKey(k); }}
                       onCount={(k, val) => { setCount(k, val); setLastKey(k); }}
                       onPhoto={p.photoUrl ? () => onPhoto(p.photoUrl) : undefined} />
            ))}
          </div>
        )}
        </div>
      </main>

      <aside className="bcsp__right">
        <section className="bcsp__tray bcsp__glass" aria-label="Print tray">
          <div className="bcsp__th">
            <h2>Print tray</h2>
            <span className="bcsp__badge">{selList.length}</span>
            {selList.length > 0 && <button type="button" className="bcsp__clear" onClick={clearSel}>Clear</button>}
          </div>
          {selList.length === 0 ? (
            <div className="bcsp__empty"><IcoPrinter s={44} /><span>Tray is empty.</span></div>
          ) : <>
            <div className="bcsp__items">
              {selList.map(([k, it]) => (
                <div key={k} className="bcsp__it" data-last={lastKey === k ? "1" : undefined} onClick={() => setLastKey(k)}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="bcsp__itn">{it.productName}</div>
                    <div className="bcsp__its">Size {formatSize(it.size)} · ×{it.count}</div>
                  </div>
                  <button type="button" className="bcsp__x" aria-label="Remove" onClick={(e) => { e.stopPropagation(); toggle({ id: it.productId }, it.size); if (lastKey === k) setLastKey(null); }}>✕</button>
                </div>
              ))}
            </div>
            <div className="bcsp__foot">
              <button type="button" className="bcsp__print" onClick={doPrint} disabled={busy || !totalCopies}>
                <IcoPrinter />
                {busy ? "Printing…" : `Print ${totalCopies} label${totalCopies !== 1 ? "s" : ""}`}
              </button>
            </div>
          </>}
        </section>

        <section className="bcsp__lp bcsp__glass" aria-label="Label preview">
          <h2>Label preview</h2>
          {lastP && lastItem ? (
            <div className="bcsp__label">
              <div style={{ fontSize: 11, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", letterSpacing: -.2 }}>{lastP.name}</div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 2 }}>
                <span style={{ fontSize: 22, fontWeight: 800, letterSpacing: -.5 }}>{formatSize(lastItem.size)}</span>
                {typeof lastP.retailPrice === "number" && lastP.retailPrice > 0 && <span style={{ fontSize: 14, fontWeight: 800 }}>R{lastP.retailPrice.toLocaleString("en-ZA")}</span>}
              </div>
              {previewCode ? <>
                <div style={{ display: "flex", alignItems: "stretch", height: 44, marginTop: 9 }}>
                  {code128Modules(previewCode).map((m, i) => <span key={i} style={{ width: m.width * 1.5, background: m.bar ? "#0a0a0a" : "transparent" }} />)}
                </div>
                <div style={{ textAlign: "center", fontSize: 10, letterSpacing: 3, marginTop: 3, fontWeight: 700 }}>{previewCode}</div>
              </> : (
                <div style={{ fontSize: 10.5, color: "#555", textAlign: "center", padding: "16px 0 8px" }}>{canMint ? "Barcode assigned when you print." : "No code yet — a warehouse/admin must create it."}</div>
              )}
            </div>
          ) : (
            <div className="bcsp__lpe">
              <span className="bcsp__lpi"><svg width="30" height="26" viewBox="0 0 30 26" fill="currentColor"><rect x="2" y="2" width="3" height="22" rx="1.5" /><rect x="8" y="2" width="3" height="22" rx="1.5" /><rect x="14" y="2" width="3" height="22" rx="1.5" /><rect x="20" y="2" width="3" height="22" rx="1.5" /><rect x="26" y="2" width="3" height="22" rx="1.5" /></svg></span>
              <span>Select a size to preview its label.</span>
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}

// On-hand ink that reads on glass (the old red/amber/green were for black).
const ohInk = (n) => (n === 0 ? "var(--sky-bad)" : n <= 2 ? "var(--id-amber)" : "var(--sky-good)");

export function BcsCard({ p, expanded, sel, onToggleOpen, onPick, onCount, onHand, onPhoto }) {
  const selCount = p.sizes.filter((s) => sel[keyOf(p.id, s)]).length;
  const url = primaryPhotoUrl(p);
  return (
    <div className="bcs2" data-open={expanded ? "1" : undefined} data-picked={selCount ? "1" : undefined} data-testid="bcs-card">
      <button type="button" className="bcs2__head" aria-expanded={expanded} onClick={onToggleOpen}>
        <span className="bcs2__ph">
          {url
            ? <PrimaryPhoto product={p} alt="" onClick={onPhoto ? (e) => { e.stopPropagation(); onPhoto(); } : undefined}
                            onError={(e) => { e.currentTarget.style.display = "none"; }} />
            : "👟"}
        </span>
        <span className="bcs2__tx">
          <span className="bcs2__nm" title={p.name}>{p.name}</span>
          <span className="bcs2__meta">{p.sizes.length} size{p.sizes.length === 1 ? "" : "s"}</span>
        </span>
        {selCount > 0 && <span className="bcs2__sel">{selCount} picked</span>}
        <span className="bcs2__chev" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
        </span>
      </button>
      {expanded && (
        <div className="bcs2__sizes">
          {p.sizes.map((s) => {
            const k = keyOf(p.id, s); const picked = !!sel[k]; const oh = onHand(p.id, s);
            const cur = picked ? (parseInt(sel[k].count, 10) || 0) : 0;
            return (
              <div key={s} className="bcs2__sz" data-picked={picked ? "1" : undefined}>
                <button type="button" className="bcs2__szb" role="checkbox" aria-checked={picked}
                        aria-label={`Size ${formatSize(s, p)}, ${oh} on hand`} onClick={() => onPick(s, k)}>
                  <span className="bcs2__szv"><SizeTag size={s} item={p} /></span>
                  <span className="bcs2__oh">on hand <b style={picked ? undefined : { color: ohInk(oh) }}>{oh}</b></span>
                </button>
                {picked && (
                  <div className="bcs2__stp">
                    <button type="button" aria-label="One fewer copy" onClick={() => onCount(k, String(Math.max(0, cur - 1)))}>−</button>
                    <input type="number" inputMode="numeric" min="0" aria-label="Copies" value={sel[k].count} onChange={(e) => onCount(k, e.target.value)} />
                    <button type="button" aria-label="One more copy" onClick={() => onCount(k, String(cur + 1))}>+</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// myShop: the viewer's destShop. A one-shop account sees its own shop and its
// back-stock hubs only — in the location chips and in every on-hand figure.
export default function BarcodeCatalog({ products, canMint, onExit, myShop = null }) {
  const wide = useWide();
  const [search, setSearch] = useKept("BarcodeCatalog.search", "");
  const [openId, setOpenId] = useKept("BarcodeCatalog.openId", null);
  const [sel, setSel] = useState({});   // { "pid|size": { productId, productName, size, count } }
  const [transport, setTransportState] = useState(defaultTransportId);
  const setTransport = (id) => { rememberTransport(id); setTransportState(id); };
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [diagText, setDiagText] = useState(null);   // persistent printer diagnostic (manual dismiss)
  const [lightbox, setLightbox] = useState(null);   // full-screen product photo url
  const [loc, setLoc] = useKept("BarcodeCatalog.loc", "all");            // location filter — "see what's here"
  const [cat, setCat] = useKept("BarcodeCatalog.cat", "all");            // category filter
  useOpenAtTop(`${loc}|${cat}`);
  const [lastKey, setLastKey] = useState(null);     // last-touched size → live label preview
  const [previewCode, setPreviewCode] = useState(null);
  useEffect(() => {
    let alive = true;
    setPreviewCode(null);   // never the last size's bars under this size's name
    if (!lastKey) return;
    const i = lastKey.indexOf("|");
    const pid = lastKey.slice(0, i), size = lastKey.slice(i + 1);
    getBarcode(pid, size).then(c => alive && setPreviewCode(c || null)).catch(() => alive && setPreviewCode(null));
    return () => { alive = false; };
  }, [lastKey]);
  const allCells = useStockCells();     // { loc: { pid: { size: cell } } } — all locations
  const registry = useLocations();
  const scope = useMemo(() => scopedLocationIds(myShop), [myShop]);
  const cells = useMemo(() => (scope ? Object.fromEntries(Object.entries(allCells || {}).filter(([l]) => scope.includes(l))) : allCells), [allCells, scope]);
  const locations = useMemo(() => withinScope(transferTargets(registry), myShop), [registry, myShop]);
  const flash = (kind, text) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3400); };

  // Diagnostic test print: connect (inside this tap's gesture) and send a canvas-free
  // pattern (solid + stripes). If THIS prints but real labels don't, the issue is the
  // label content; if it also fails, it's protocol/BLE delivery. The result line is
  // shown in a PERSISTENT box so it can be read/screenshotted (service/char/props/bytes).
  const doTest = async () => {
    setBusy(true); setDiagText("Connecting…");
    let conn;
    try { conn = await connectTransport(transport); }
    catch (e) { setBusy(false); return setDiagText(`Connect failed: ${String(e?.message || e)}`); }
    const res = await printTest({ transport, conn });
    setBusy(false);
    setDiagText(`${res.ok ? "Test sent ✓" : "Test FAILED ✗"} — ${res.diag || res.error || "no info"}`);
    // Write the full GATT dump to RTDB so it can be read server-side (the operator
    // doesn't have to transcribe anything). Best-effort — never blocks the UI.
    try {
      await set(ref(database, "printer_diag/latest"), {
        at: serverNowIso(),
        ok: !!res.ok,
        diag: res.diag || null,
        error: res.error || null,
        dump: res.dump || null,
      });
    } catch (e) { /* diagnostic only */ }
  };

  // On-hand for a product+size. When a location is picked, show THAT location's qty
  // ("see what's there"); otherwise the total summed across every location.
  const onHand = (pid, size) => {
    if (loc !== "all") { const c = cells?.[loc]?.[pid]?.[size]; return c && typeof c.qty === "number" ? c.qty : 0; }
    let n = 0;
    for (const l of Object.keys(cells || {})) { const c = cells[l]?.[pid]?.[size]; if (c && typeof c.qty === "number") n += c.qty; }
    return n;
  };
  // Total at the picked location (for the "only what's here" filter).
  const locTotal = (pid) => Object.values(cells?.[loc]?.[pid] || {}).reduce((s, c) => s + (typeof c?.qty === "number" ? c.qty : 0), 0);

  // Category chips — data-driven from the sized catalogue.
  const categories = useMemo(() => {
    const set = new Set();
    for (const p of products || []) if (p?.category && Array.isArray(p.sizes) && p.sizes.length) set.add(String(p.category));
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [products]);

  // Forgiving search (fuzzy name + barcode/sku/per-size codes; code hits first).
  // Empty query lists products NEWEST-FIRST — a product id is "p" + serverNowMs()
  // at creation (App.jsx), so the id encodes the upload time; just-added
  // products sit at the top ready to select and print, instead of being buried
  // alphabetically. Ties/legacy ids fall back to name order. Location +
  // category pre-filter both; a typed search keeps its relevance ranking.
  const createdMs = (p) => { const m = /^p(\d{13})$/.exec(p?.id || ""); return m ? Number(m[1]) : 0; };
  const filtered = useMemo(() => {
    // A DEACTIVATED product is off every staff list (owner spec 2026-09-05,
    // BUG 1). Barcodes is open to EVERY signed-in staff member — not the
    // stockRole-gated admin section — so a retired line must not be printable
    // or findable here. It stays in full in the Stock section, where its cells
    // are adjusted and its history read, and one tap in Leftovers puts it back.
    const predicate = (p) =>
      !isDeactivated(p) &&
      Array.isArray(p.sizes) && p.sizes.length &&
      (cat === "all" || p.category === cat) &&
      (loc === "all" || (cells?.[loc]?.[p.id] && locTotal(p.id) > 0));
    if (!search.trim()) {
      return [...(products || [])]
        .filter(p => p && p.id && p.name && predicate(p))
        .sort((a, b) => (createdMs(b) - createdMs(a)) || a.name.localeCompare(b.name));
    }
    return searchProducts(products, search, { limit: 500, predicate });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, search, cat, loc, cells]);

  const toggle = (p, size) => setSel(s => {
    const k = keyOf(p.id, size); const next = { ...s };
    if (next[k]) delete next[k];
    else next[k] = { productId: p.id, productName: p.name, size, count: String(Math.max(1, onHand(p.id, size))) };
    return next;
  });
  const setCount = (k, v) => setSel(s => (s[k] ? { ...s, [k]: { ...s[k], count: v } } : s));
  const selList = Object.entries(sel);

  const doPrint = async () => {
    if (!selList.length) return flash("err", "Select at least one size to print.");
    setBusy(true);
    // Connect FIRST — the printer picker needs the user-tap activation, which the
    // async barcode reservations below would otherwise consume (Android Chrome).
    // Best-effort: persist the USB printer's identity (VID/PID + iface/endpoints, or
    // every failed attempt) to RTDB so it can be read server-side. The on-screen
    // status line under the printer buttons carries the same detail.
    const recordXprinterDiag = async (error) => {
      if (transport !== "xprinter") return;
      const d = getXprinterDiag();
      if (error) setDiagText(error);
      try { await set(ref(database, "printer_diag/xprinter"), { ...(d || {}), error: error || null }); }
      catch { /* diagnostic only */ }
    };
    let conn;
    try { conn = await connectTransport(transport); }
    catch (e) {
      setBusy(false);
      await recordXprinterDiag(String(e?.message || e));
      return flash("err", `Couldn't connect to the printer: ${String(e?.message || e)}`);
    }
    await recordXprinterDiag(null);
    const items = []; let failReserve = 0, noCode = 0;
    for (const [, it] of selList) {
      try {
        // canMint (stockRole): reserve-if-missing / reuse. Otherwise reprint-only:
        // read the existing code, never mint (which would hit the stockRole-gated
        // /barcodes write). Sizes with no code yet are skipped with a message.
        const code = canMint ? (await ensureBarcode(it.productId, it.size)).code : await getBarcode(it.productId, it.size);
        const c = parseInt(it.count, 10) || 0;
        if (!code) { noCode++; continue; }
        if (c > 0) items.push({ code, productName: it.productName, size: it.size, count: c });
      } catch { failReserve++; }
    }
    if (!items.length) {
      setBusy(false);
      return flash("err", noCode ? `No printable labels — ${noCode} size(s) have no barcode yet (a warehouse/admin user must create them first).`
                                 : `Nothing to print${failReserve ? ` (${failReserve} failed)` : " (all counts 0)"}.`);
    }
    const res = await printLabels({ items, transport, conn });
    setBusy(false);
    const skipped = [];
    if (noCode) skipped.push(`${noCode} had no code`);
    if (failReserve) skipped.push(`${failReserve} failed`);
    const extra = skipped.length ? ` · ${skipped.join(", ")}` : "";
    const diag = res.diag ? ` [${res.diag}]` : "";
    if (res.ok) flash("ok", `Sent ${res.printed} label(s) to ${res.routeLabel || TRANSPORTS.find(t => t.id === transport)?.label}${extra}.${diag}`);
    else flash("err", `Print failed: ${res.error} — codes are saved; retry.${diag}`);
  };

  // ── DESKTOP BARCODE STUDIO (≥1024px) — sidebar (filters + printer) · product
  //    grid · live print tray with a real Code128 label preview. Mobile below. ──
  if (wide) {
    const totalCopies = selList.reduce((s, [, it]) => s + (parseInt(it.count, 10) || 0), 0);
    const lastItem = lastKey ? sel[lastKey] : null;
    const lastP = lastItem ? products.find(p => p.id === lastItem.productId) : null;
    const locOptions = [{ id: "all", label: "All locations" }, ...locations.map(l => ({ id: l.id, label: labelFor(l.id, registry) }))];
    return (
      <>
        <BarcodeStudioDesktop onExit={onExit} loc={loc} setLoc={setLoc} locOptions={locOptions} categories={categories} cat={cat} setCat={setCat}
          transport={transport} setTransport={setTransport} diagText={diagText} setDiagText={setDiagText} totalCopies={totalCopies} canMint={canMint} doTest={doTest}
          search={search} setSearch={setSearch} filtered={filtered} openId={openId} setOpenId={setOpenId} sel={sel} onHand={onHand}
          toggle={toggle} setCount={setCount} lastKey={lastKey} setLastKey={setLastKey} lastItem={lastItem} lastP={lastP} previewCode={previewCode}
          selList={selList} clearSel={() => { setSel({}); setLastKey(null); }} busy={busy} doPrint={doPrint} onPhoto={setLightbox} />
        {lightbox && (
          <div onClick={() => setLightbox(null)} style={{ position: "fixed", inset: 0, zIndex: 9995, background: "rgba(0,0,0,.85)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, cursor: "zoom-out" }}><SheetBack onClose={() => setLightbox(null)} />
            <img src={lightbox} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 10 }} />
          </div>
        )}
        <Toast msg={toast} />
      </>
    );
  }

  // ── PHONE / TABLET (S161, Junid 24 Dec: compact chips, tiles, one Print pill) ──
  // The same state and handlers as before; only the arrangement is new. A tile
  // opens its sizes in a sheet, so the list never moves under the finger.
  const copies = selList.reduce((n, [, it]) => n + (parseInt(it.count, 10) || 0), 0);
  const openP = openId ? (products || []).find((p) => p.id === openId) : null;
  const printer = TRANSPORTS.find((t) => t.id === transport);
  return (
    <div style={{ minHeight: "100vh" }}>
      <div className="id-page" data-dock={selList.length ? "" : undefined} data-testid="barcodes-phone">
        <div className="id-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7.5" /><path d="M20.5 20.5l-4.2-4.2" /></svg>
          <input className="id-search__in" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search products" aria-label="Search products" />
        </div>

        <div className="id-row id-row--scroll id-row--tight" data-five={(categories.length > 1 ? 2 : 1) + TRANSPORTS.length + (transport === "phomemo" ? 1 : 0) >= 5 ? "" : undefined} style={{ marginTop: 12 }}>
          <FilterPicker chip label="Location" restLabel="Location" value={loc} onChange={setLoc}
            options={[{ id: "all", label: "All locations" }, ...locations.map(l => ({ id: l.id, label: labelFor(l.id, registry) }))]} />
          {categories.length > 1 && (
            <FilterPicker chip label="Category" restLabel="Category" value={cat} onChange={setCat}
              options={[{ id: "all", label: "All" }, ...categories.map(c => ({ id: c, label: c }))]} />
          )}
          {TRANSPORTS.map(t => {
            const supported = t.supported();
            return (
              <button key={t.id} type="button" className="id-chip id-chip--icon" aria-pressed={transport === t.id} disabled={!supported} title={t.label}
                      aria-label={`Printer: ${t.label}${supported ? "" : " (not available on this device)"}`} onClick={() => supported && setTransport(t.id)}>
                {t.id === "phomemo"
                  ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7 7.5l10 9L12 21V3l5 4.5-10 9" /></svg>
                  : <IcoPrinter s={19} />}
              </button>
            );
          })}
          {transport === "phomemo" && (
            <button type="button" className="id-chip id-chip--icon" onClick={doTest} disabled={busy} aria-busy={busy || undefined} aria-label="Test print" title="Test print">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.1L3.5 17.2a1.8 1.8 0 0 0 0 2.6l.7.7a1.8 1.8 0 0 0 2.6 0l5.8-5.8a4 4 0 0 0 5.1-5.4l-2.6 2.6-2.5-.5-.5-2.5z" /></svg>
            </button>
          )}
        </div>

        <div className="id-quiet" style={{ margin: "12px 2px 14px" }}>
          {filtered.length} product{filtered.length === 1 ? "" : "s"}{printer ? ` · prints on ${printer.label}` : ""}
          {!canMint && <div>Re-print existing labels. New barcodes are created by warehouse/admin.</div>}
        </div>
        {transport === "xprinter" && <PrinterStatus style={{ marginBottom: 14 }} />}

        {diagText && (
          <div className="id-card" style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 14 }}>
            <span style={{ flex: 1, minWidth: 0, fontFamily: "monospace", fontSize: 12, wordBreak: "break-word" }}>{diagText}</span>
            <button type="button" className="id-chip id-chip--icon id-chip--sm" aria-label="Close" onClick={() => setDiagText(null)}><IcoClose /></button>
          </div>
        )}

        {filtered.length === 0 ? <Empty>No products match.</Empty> : (
          <div className="id-bento" data-long={filtered.length > 12 ? "" : undefined}>
            {filtered.map(p => {
              const url = primaryPhotoUrl(p); const picked = p.sizes.filter((s) => sel[keyOf(p.id, s)]).length;
              return (
                <button key={p.id} type="button" className="id-tile id-bc__tile" data-testid="bcs-card" aria-haspopup="dialog" aria-expanded={openId === p.id}
                        onClick={() => setOpenId(openId === p.id ? null : p.id)}>
                  <span className="id-bc__ph">
                    {url && <PrimaryPhoto product={p} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
                    {picked > 0 && <span className="id-bc__pick" aria-label={`${picked} picked`}>{picked}</span>}
                  </span>
                  <span className="id-bc__tx">
                    <span className="id-bc__nm">{p.name}</span>
                    <span className="id-bc__mt">{p.sizes.length} size{p.sizes.length === 1 ? "" : "s"}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <SkyOverlay open={!!openP} onClose={() => setOpenId(null)} variant="sheet" label={openP?.name || "Sizes"} role="dialog" className="id-sheet">
        {openP && <>
          <div className="id-bc__sheet">
            <button type="button" className="id-bc__zoom" aria-label="Open the photo" disabled={!openP.photoUrl} onClick={() => setLightbox(openP.photoUrl)}>
              {primaryPhotoUrl(openP) && <PrimaryPhoto product={openP} alt="" />}
            </button>
            <div style={{ minWidth: 0 }}>
              <div style={{ font: "500 19px/1.25 var(--sky-font)" }}>{openP.name}</div>
              <div className="id-quiet" style={{ marginTop: 3 }}>Tap the sizes to print. Copies start at what is on hand.</div>
            </div>
          </div>
          <div className="id-bc__sizes">
            {openP.sizes.map((s) => {
              const k = keyOf(openP.id, s); const picked = !!sel[k]; const oh = onHand(openP.id, s);
              const cur = picked ? (parseInt(sel[k].count, 10) || 0) : 0;
              return (
                <div key={s} className="id-bc__sz" data-picked={picked ? "" : undefined}>
                  <button type="button" role="checkbox" aria-checked={picked} aria-label={`Size ${formatSize(s, openP)}, ${oh} on hand`} onClick={() => toggle(openP, s)}>
                    <b><SizeTag size={s} item={openP} /></b>
                    <span className="id-bc__oh">{oh} on hand</span>
                  </button>
                  {picked && (
                    <div className="id-bc__stp">
                      <button type="button" aria-label="One fewer copy" onClick={() => setCount(k, String(Math.max(0, cur - 1)))}>−</button>
                      <input type="number" inputMode="numeric" min="0" aria-label="Copies" value={sel[k].count} onChange={(e) => setCount(k, e.target.value)} />
                      <button type="button" aria-label="One more copy" onClick={() => setCount(k, String(cur + 1))}>+</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="id-sheet__foot"><button type="button" className="id-main" onClick={() => setOpenId(null)}>Done</button></div>
        </>}
      </SkyOverlay>

      {selList.length > 0 && (
        <div className="id-dock">
          <div className="id-dock__in">
            <span className="id-dock__v">{selList.length} size{selList.length > 1 ? "s" : ""}</span>
            <button type="button" className="id-main" onClick={doPrint} disabled={busy} aria-busy={busy || undefined}>
              {busy ? "Printing…" : `Print ${copies} label${copies === 1 ? "" : "s"}`}
            </button>
            <button type="button" className="id-chip id-chip--icon" style={{ borderRadius: 999 }} aria-label="Clear" title="Clear" onClick={() => setSel({})}><IcoClose /></button>
          </div>
        </div>
      )}
      {/* On the page itself, like the size sheet it opens from: inside #root (z-index 1) it lay behind that sheet. */}
      {lightbox && createPortal(
        <div data-testid="bcs-photo" onClick={() => setLightbox(null)}
          style={{ position: "fixed", inset: 0, zIndex: 9995, background: "rgba(0,0,0,.85)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, cursor: "zoom-out" }}><SheetBack onClose={() => setLightbox(null)} />
          <img src={lightbox} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 10 }} />
        </div>,
        document.body,
      )}
      <Toast msg={toast} />
    </div>
  );
}
