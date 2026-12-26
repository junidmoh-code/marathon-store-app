// SourceView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { useState, useEffect, useMemo, useCallback } from "react";
import { ref, update } from "firebase/database";
import { database } from "../firebase";
import { reactiveRefillHubs, isReactiveRefillHub } from "../components/stock/reactiveRefillHubs";
import { encodeSizeKey, decodeSizeKey, assertSafeSegment } from "../utils/sizeKey";
import { serverNowIso } from "../utils/serverTime";
import { useMirroredPath } from "../offline/useMirroredPath";
import { useHeldValue } from "../utils/useHeldValue.js";
import KeepAlivePanes from "../components/shared/KeepAlivePanes.jsx";
import { KeepHeight } from "../components/shared/StableRow.jsx";
import ShelfChecksPanel from "../components/online/ShelfChecksPanel.jsx";
import { subscribeLivePath } from "../utils/sharedLiveRead";
import { usePermissions } from "../components/PermissionsContext";
import RefillQueue from "../components/stock/RefillQueue";
import { countsTowardSourceQueue } from "../components/stock/firstBatchCore";
import { hubLineCounts as countHubLines, defaultHubLine } from "../components/stock/hubLineCounts";
import { deviceStamp } from "../device/deviceStamp";
import { earliestSaleTs, pendingSaleRows } from "../components/stock/refillQueueCore";
import RefillHistory from "../components/stock/RefillHistory";
import ChipTabs from "../components/shared/ChipTabs.jsx";
import { transferTargets } from "../components/stock/locations";
import { currentNetwork } from "../utils/networkStore";
import { useMySections } from "../utils/useMySections";
import { fallbackHub, sourceTabsFor } from "../utils/sectionRouting";
import { useLocations, useRefillRequests, useEngineConfig } from "../components/stock/useStock";
import { policyKeepFor } from "../components/stock/saleRowPolicyCap";
import { useExplicitTargetRows } from "../components/stock/useExplicitTargetRows";
import { SALE_RAISED_REQUESTS } from "../config/saleRaisedRequests";
import { computeRestockCounts, soldPairEntries, sourceResponsePath } from "../utils/insights";
import { buildProductIdIndex, resolveProductId, buildPhotoIndex, photoForProduct } from "../utils/productIdentity";
import { clearSourceResponseCells } from "../components/stock/sourceResponseWrites";
import { isFootwearLine } from "../utils/footwearLine";
import { usePersistedTab, orderSaleDate, useIsNarrow, getSAPastDateString } from "./shared.jsx";
import { STATUS, useAuthReady, getSADateString, useRestockLogRaw } from "./base.jsx";

// Normalizes a Source response leaf to { response, respondedOn } | null.
// Legacy entries are bare strings ("available"/"out_of_stock"); new entries
// are objects { response, respondedOn }. Always read via this shim.
function normalizeSourceResponse(v) {
  if (v == null) return null;
  if (typeof v === "string") return { response: v, respondedOn: null };
  if (typeof v === "object" && typeof v.response === "string") {
    return { response: v.response, respondedOn: v.respondedOn || null };
  }
  return null;
}

// Live listener for all Source responses.
// Returns { responses, progress }:
//   responses — { "YYYY-MM-DD": { productKey: { size: { response, respondedOn } } } }
//   progress  — { "YYYY-MM-DD": { productKey: { size: { fulfilledQty } } } }
// A progress leaf is a PARTIAL Transfer & Fulfil: some units already moved but the
// cell is still open. It deliberately has NO `response` field, so normalize
// returns null and every completed/badge check keeps treating the cell as
// pending — partials stay visible until the last unit ships.
// Old compiled nodes (with createdAt/date/products keys) are filtered out gracefully.
const NO_SOURCE_ANSWERS = Object.freeze({ responses: Object.freeze({}), progress: Object.freeze({}) });
export function useAllSourceResponses() {
  const authReady = useAuthReady();

  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // /restock_requests is 1.4 MB and carries base64 photos inline. Six screens
  // read it. The shaping below is the SAME function on both paths, so what
  // they render cannot depend on where the rows came from.
  const shapeSourceResponses = useCallback((data) => {
      const result = {};
      const prog = {};
      Object.entries(data).forEach(([date, dateNode]) => {
        if (!dateNode || typeof dateNode !== "object") return;
        result[date] = {};
        Object.entries(dateNode).forEach(([key, val]) => {
          // Skip old compiled-format artifact keys
          if (key === "createdAt" || key === "date" || key === "products") return;
          if (typeof val !== "object" || val === null) return;
          const sizes = {};
          Object.entries(val).forEach(([sizeKey, raw]) => {
            // Stored keys are RTDB-encoded ("5_5"); in-memory maps use the raw
            // catalogue size ("5.5") so every lookup site compares like with
            // like. Legacy raw whole/letter keys decode to themselves.
            const size = decodeSizeKey(sizeKey);
            const norm = normalizeSourceResponse(raw);
            if (norm) sizes[size] = norm;
            else if (raw && typeof raw === "object" && Number(raw.fulfilledQty) > 0) {
              if (!prog[date]) prog[date] = {};
              if (!prog[date][key]) prog[date][key] = {};
              prog[date][key][size] = { fulfilledQty: Number(raw.fulfilledQty) };
            }
          });
          if (Object.keys(sizes).length) result[date][key] = sizes;
        });
      });
      return { responses: result, progress: prog };
  }, []);

  const mirrored = useMirroredPath("restock_requests", authReady);
  const live = mirrored.verdict === "fallback";
  const held = useHeldValue();
  const [answers, setAnswers] = useState(() => held.first({ key: "restock_requests", on: authReady, live, mirrored }, (v) => shapeSourceResponses(v || {}), NO_SOURCE_ANSWERS));

  useEffect(() => {
    if (live || !mirrored.settled || held.drawn(mirrored.value)) return;
    setAnswers(shapeSourceResponses(mirrored.value || {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, mirrored.settled, mirrored.value, shapeSourceResponses]);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    // Shared and kept across a screen switch (utils/sharedLiveRead.js): 1.4 MB that every visit to Source used to
    // download again.
    held.check("restock_requests", () => setAnswers(NO_SOURCE_ANSWERS));
    const unsub = subscribeLivePath("restock_requests", snap => {
      if (!held.drawn(snap)) setAnswers(shapeSourceResponses(snap.val() || {}));
    }, () => {});
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, live, shapeSourceResponses]);

  return answers;
}

// Saves Source's Available / OOS response for a product size on a given date.
// Path: restock_requests/{date}/{productKey}/{size}
// `date` is the request's ORIGINAL day (today for Today's Request, day-N for
// History stragglers). `respondedOn` is always now — that field is the
// "stamp with today's date" the warehouse-response model needs.
// `extra` (optional) rides along for the audit trail — e.g. fulfilledQty +
// transferred flags from Transfer & Fulfil. Readers only consume
// response/respondedOn, so extras are DB-only forensics.
// SIZE KEYS ARE ENCODED (half-size fix 2026-08-08). A raw "5.5" used as an
// update key throws SYNCHRONOUSLY inside Firebase's key validation — before the
// promise exists — so the .catch below never saw it and the error escaped to
// the operator AFTER the stock transfer had already applied: stock moved, the
// cell never closed. Every write below goes through encodeSizeKey ("5.5"→"5_5",
// whole/letter sizes unchanged), every read through useAllSourceResponses
// decodes back, so in-memory code keeps comparing raw catalogue sizes. Existing
// leaves are raw whole/letter sizes, which encode to themselves — no migration.
export function saveSourceResponse(date, productKey, size, response, extra) {
  update(ref(database, sourceResponsePath(date, productKey)), {
    [assertSafeSegment(encodeSizeKey(size), "size key")]: { response, respondedOn: serverNowIso(), ...(extra || {}), by: deviceStamp(`source-${response}`) }
  }).catch(err => console.warn("saveSourceResponse failed:", err));
}

// Records PARTIAL Transfer & Fulfil progress on a still-open cell. No `response`
// field on purpose (see useAllSourceResponses) — the cell stays pending with a
// "n of m sent" badge until the remainder ships and saveSourceResponse closes it.
export function saveSourceFulfilProgress(date, productKey, size, fulfilledQty, meta) {
  update(ref(database, sourceResponsePath(date, productKey)), {
    [assertSafeSegment(encodeSizeKey(size), "size key")]: { fulfilledQty, lastFulfilledAt: serverNowIso(), ...(meta || {}), by: deviceStamp("source-fulfil-part") }
  }).catch(err => console.warn("saveSourceFulfilProgress failed:", err));
}

// Reverses a Source response — clears the (size) leaf under EVERY key the cell
// can live under, so it returns to the active pending list. Used by Undo on a
// completed card.
//
// During the pid-key cutover a cell has TWO homes: its productId key and the
// legacy name key a pre-cutover response was written under. They MUST clear
// together, in ONE multi-path update rooted at the shared date node. Two
// independent removes could half-apply — and the failure would be invisible,
// because the dual-read (the queue's sale rows / hubBadges) finds
// the surviving leaf and keeps rendering the card as completed. The user would
// see Undo do nothing, with only a console line to explain it.
//
// Errors REJECT rather than being swallowed: the caller surfaces them. A silent
// catch here is what let the half-apply hide in the first place.
//
// The patch-building and single-update behaviour live in
// components/stock/sourceResponseWrites so they can be exercised with an
// injected transport — a regression to two calls fails a test instead of
// quietly returning.
function clearSourceResponse(date, productKeys, size) {
  return clearSourceResponseCells({
    updatePaths: (path, patch) => update(ref(database, path), patch),
    date, productKeys, size,
  });
}

// (orderOOSDate removed — its only callers were the live-orders "today" OOS
// branches in the Overview card + OOS Tracker, now replaced by oosEventsForPeriod
// which counts from insights_log. orderSaleDate above stays — Net Sales uses it.)

// Set of orderNumbers returned on a specific SA day. Used by Source to net
// out returns from its restock pull list, mirroring the same-period
// returnedNums Set the Insights Net Sales card builds inline.
function returnedOrderIdsOnSADate(returnsLog, saDate) {
  const set = new Set();
  (returnsLog || []).forEach(r => {
    if (!r.orderNumber || !r.timestamp) return;
    const d = new Date(new Date(r.timestamp).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (d === saDate) set.add(r.orderNumber);
  });
  return set;
}

// ─── SOURCE: TRANSFER & FULFIL ───────────────────────────────────────────────
// The fulfil mechanics (supply chips, counted transfer_out with allowNegative,
// uncounted received, movement-id idempotency with the twin-safe legacy dedupe)
// moved to components/stock/RefillQueue.jsx — every request row, whatever
// raised it, fulfils through the ONE shared panel there (owner spec
// 2026-08-08: one list, one design).
const SOURCE_TRANSFER_ROLES   = ["store", "warehouse", "admin"];
// Catalog collisions already warned about this session. Module-level, matching
// _warnedNameCollisions in utils/insights.js: the identity index rebuilds on
// every /products snapshot, and the live catalog holds 177 duplicate-name
// groups — re-printing all of them per rebuild would bury every other console
// signal, including the per-fulfil legacy-movement warning below.
const _warnedCatalogCollisions = new Set();

const HISTORY_RETENTION_DAYS = 5;

// Per-tab nav glyphs for the Source desktop workspace rail.
const SOURCE_TAB_ICON = {
  clothing: <path d="M16 4l-4 4-4-4M3 7l5-3h8l5 3M3 7v13a1 1 0 001 1h16a1 1 0 001-1V7M3 7l4 4M21 7l-4 4"/>,
  // Hub 1 lane — a shoe, since this lane exists for sneakers. (CodeRabbit #291:
  // a missing entry renders an empty <svg> rather than falling back.)
  hub1refill: <><path d="M2 17h20v2a1 1 0 01-1 1H3a1 1 0 01-1-1v-2z"/><path d="M2 17l1.5-5A2 2 0 015.4 10.6L9 10l3 3h6a4 4 0 014 4"/></>,
  // Refill history — a calendar, since this lane is chosen by DATE RANGE. The
  // "history" glyph above is already taken by the customer-request history.
  refillhistory: <><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></>,
};
// ── THE SOURCE CONSOLIDATION (owner directive 2026-08-08) ────────────────────
// Three tabs, down from six. Today's Request, History and On Hold are GONE as
// tabs — their content did not disappear, it folded into the two hub tabs:
//   • Hub 1 Refill — the refill queue + today's sold cells + 5-day stragglers
//     + held cards, everything routed hub1. Sneakers by construction (hub1
//     holds only footwear buffer).
//   • Hub 2 Refill — the same four sections routed hub2, split by a SNEAKERS /
//     CLOTHING toggle on the footwear classifier (utils/footwearLine.js).
//   • Refill History — unchanged home, redone screen.
// New holds raise a real refill request against their hub (onHoldRefill.js)
// and appear in the queue; held cards remain only for legacy holds and
// fail-closed ones (unroutable hub / no product id / write refused).
// NO MARATHON / TROPHY TABS (Junid, 5 Dec 2026, S27-HUBMOVE). From 17 Sep the
// Marathon and Trophy tabs listed those shops' first-batch requests from
// Central. Since 5 Dec Marathon PE and Trophy refill only from Hub 2
// (firstBatchOffStores) and Hub 2 refills from Central, so Central's tabs are
// Hub 1, Hub 2, Hub 3, Pine and Concrete (sectionRouting.js sourceTabsFor
// drops the two shops). Website orders are unaffected: they never listed on
// those tabs, and they show in the "Website orders" strip above every tab
// (ShelfChecksPanel stripOnly below).

// ─── SOURCE, SKY (Junid 5 Nov mock-up) ───────────────────────────────────────
// Scoped to .srcsky (the desktop Source shell). The rows are RefillQueue's own
// markup, unchanged: a product card is the div holding [data-row] size lines;
// its first child is the photo/name/age header. One-size cards put the size
// line beside the header, as in the mock-up; more sizes stack under it on the
// right; an open Fulfil panel takes the full card width.
// Registry tabs (Hub 3, Pine, Concrete) have no SOURCE_TAB_ICON entry; the
// sky rail draws one so every row has an icon, as in the mock-up.
const SOURCE_SKY_FALLBACK_ICON = (label) => /pine/i.test(label)
  ? <path d="M12 4l9 16H3z M8.5 20l3.5-6 3.5 6"/>
  : /concrete/i.test(label)
    ? <><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></>
    : <><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 01-6 0 3 3 0 01-6 0 3 3 0 01-6 0z"/><path d="M5 13v7h14v-7"/><path d="M10 20v-4h4v4"/></>;
const SOURCE_SKY_CSS = `
.srcsky{display:grid;grid-template-columns:264px minmax(0,1fr);gap:0 54px;align-items:start;padding:22px 48px 48px;font-family:var(--sky-font);color:var(--sky-ink-deep);box-sizing:border-box}
.srcsky *{box-sizing:border-box}
.srcsky__glass{border-radius:26px;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .34));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .8));box-shadow:inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * .9)),0 12px 24px rgba(10,60,140,.16);
}
.srcsky__side{position:sticky;top:16px;display:flex;flex-direction:column;gap:40px}
.srcsky__rail{padding:18px 16px 22px;display:flex;flex-direction:column;gap:4px}
html[data-sky="on"] #root .srcsky button.srcsky__exit{display:flex;align-items:center;gap:12px;width:100%;height:46px;padding:0 18px;margin-bottom:14px;border:0!important;border-bottom:1px solid rgb(var(--sky-i) / .18)!important;border-radius:0;background:none!important;color:var(--sky-ink-deep)!important;font:500 17px/1 var(--sky-font);cursor:pointer}
.srcsky__lab{padding:14px 18px 10px;font-size:13px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--sky-ink-deep)}
html[data-sky="on"] #root .srcsky button.srcsky__nav{display:flex;align-items:center;gap:14px;width:100%;min-height:46px;padding:6px 8px 6px 16px;border-radius:14px;border:1px solid transparent!important;background:none!important;color:var(--sky-ink-deep)!important;font:500 16px/1.2 var(--sky-font);text-align:left;cursor:pointer;transition:background .14s}
html[data-sky="on"] #root .srcsky button.srcsky__nav:hover{background:rgb(var(--sky-h) / calc(var(--sky-h1) * .3))!important}
html[data-sky="on"] #root .srcsky button.srcsky__nav[data-on="1"]{background:rgb(var(--sky-p) / calc(var(--sky-p1) * .55))!important;border-color:rgb(var(--sky-r) / calc(var(--sky-r1) * .9))!important;font-weight:600}
.srcsky__navl{flex:1;min-width:0}
.srcsky__bd{flex:0 0 auto;min-width:40px;height:32px;padding:0 9px;border-radius:999px;display:grid;place-items:center;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .7));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));color:var(--sky-ink-deep);font-size:14.5px;font-weight:600;font-variant-numeric:tabular-nums}
.srcsky__tot{display:flex;align-items:center;gap:20px;padding:20px 32px;color:var(--sky-ink-deep)}
.srcsky__tot b{display:block;font-size:28px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums}
.srcsky__tot span{display:block;margin-top:5px;font-size:13px;font-weight:500;letter-spacing:.03em;text-transform:uppercase}
.srcsky__main{min-width:0;padding-top:6px}
.srcsky__h1{margin:0;font-size:44px;font-weight:800;letter-spacing:-.02em;line-height:1.1;color:#fff;text-shadow:var(--sky-text-shadow)}
.srcsky__sub{margin-top:6px;font-size:19px;font-weight:500;color:#fff;text-shadow:var(--sky-text-shadow)}
/* The rows are the shared identity cards (identity.css); here only their grid. */
.srcsky__list{margin-top:22px;max-width:1080px}
.srcsky__list .id-bento{max-width:460px}
.srcsky__list .id-rq__list{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));align-items:start}
.srcsky__glass{background:var(--id-card);border-color:var(--id-line);box-shadow:var(--id-shadow);}
.srcsky__lab{font-size:13px;font-weight:500;letter-spacing:0;text-transform:none;color:var(--id-quiet)}
.srcsky__h1{font-size:36px;font-weight:500;color:var(--sky-ink-deep);text-shadow:none}
.srcsky__sub{font-size:15px;font-weight:400;color:var(--id-quiet);text-shadow:none}
.srcsky__bd{min-width:32px;height:26px;font-size:13.5px;font-weight:500;background:var(--id-ctl-bg);border-color:var(--id-line)}
.srcsky__tot b{font-size:34px;font-weight:300}.srcsky__tot span{font-weight:400;text-transform:none;letter-spacing:0;color:var(--id-quiet)}
html[data-sky="on"] #root .srcsky button.srcsky__nav{border-radius:999px;font-weight:500}
html[data-sky="on"] #root .srcsky button.srcsky__nav[data-on="1"]{background:var(--sky-fill)!important;color:var(--sky-on-fill)!important;border-color:transparent!important;font-weight:500}
@media (max-width:1279px){.srcsky{grid-template-columns:236px minmax(0,1fr);gap:0 28px;padding:18px 24px 40px}}
@media (prefers-reduced-motion:reduce){.srcsky *{transition:none!important}}
`;

export function SourceView({ onExit, orders, returnsLog, products }) {
  const [rawTab, setTab] = usePersistedTab("source", "hub1refill");
  // A device may carry a persisted tab key that no longer exists (today /
  // history / onhold, removed 2026-08-08) — normalise it once so both layouts
  // and the content switch agree instead of rendering an empty pane.
  // SECTIONS. Central supplies both sections, so Source gets a lane for every
  // hub and shop in the network registry — the four tabs above for Section 2,
  // unchanged, then Section 1's (Hub 3, Concrete Stockroom, Pine, Concrete) —
  // limited to the sections this viewer may work in. `sectionTabs` are the
  // registry-added ones, keyed "loc:{id}": each mounts the same RefillQueue
  // with dest = that location and no sale rows. Nothing AUTOMATIC fills them
  // while the location is not live; a person can still work a row by hand.
  const { canSee: canSeeSrc, registry: srcNet } = useMySections();
  const sourceTabs = useMemo(() => sourceTabsFor(srcNet, canSeeSrc), [srcNet, canSeeSrc]);
  const viewTabs = useMemo(() => sourceTabs.map((t) => [t.key, t.label]), [sourceTabs]);
  const sectionTabLoc = useMemo(
    () => Object.fromEntries(sourceTabs.filter((t) => t.key.startsWith("loc:")).map((t) => [t.key, t.loc])), [sourceTabs]);
  const sectionShopLocs = useMemo(
    () => new Set(sourceTabs.filter((t) => t.key.startsWith("loc:") && t.kind === "shop").map((t) => t.loc)), [sourceTabs]);
  const tab = viewTabs.some(([k]) => k === rawTab) ? rawTab : viewTabs[0][0];
  // Hub 2's SNEAKERS / CLOTHING toggle. "Clothing" = everything that is not
  // footwear per the isFootwearLine classifier — never a category-name match.
  // null = nobody has tapped the toggle: it opens on the half that HAS requests
  // (20 Dec 2026: Hub 3 opened on an empty Sneakers half — "Nothing to pick" —
  // while its 18 pickable lines sat behind Clothing, and staff read it as no
  // work). Once someone taps, their choice stands.
  const [hub2Line, setHub2Line] = useState(null);
  // Hub 3's own SNEAKERS / CLOTHING toggle (Junid, 10 Nov 2026): Hub 3 gets
  // Hub 2's refill screen with the location passed in. Its own state, so the
  // Hub 2 screen is exactly what it was.
  const [hub3Line, setHub3Line] = useState(null);
  const lineOf = (h) => {
    if (h !== "hub2" && h !== "hub3") return null;
    const chosen = h === "hub2" ? hub2Line : hub3Line;
    return chosen || defaultHubLine(hubLineCounts[h]);
  };
  const setLineOf = (h) => (h === "hub3" ? setHub3Line : setHub2Line);
  const todayDate   = getSADateString();
  // Desktop workspace gate (>=1024px). Mobile keeps the single-column layout.
  const isWide = !useIsNarrow(1024);

  // ── Transfer & Fulfil context (shared by all three tabs) ────────────────────
  // Same access gate as every other stock-writing surface (RefillQueue):
  // a stockRole is required to move inventory. Users without one keep the
  // original Available / Sent buttons — the tab never breaks for them.
  const { permRecord, isSuperAdmin } = usePermissions();
  const actorRole = isSuperAdmin ? "admin" : (permRecord?.stockRole || null);
  const canTransfer = SOURCE_TRANSFER_ROLES.includes(actorRole);
  const locationsReg = useLocations();
  // Fallback productId resolution by (normalized) product name — ONLY for cells
  // rebuilt from log events or orders that predate the productId field. The
  // index REFUSES duplicated names (returns null) instead of guessing between
  // twins — a wrong guess here became a wrong /stock deduction (see
  // _twin-name-collision-forensic-report.md). A refused card simply keeps its
  // plain Available/Sent buttons (canFulfil goes false), which is always safe.
  const productIdIndex = useMemo(() => buildProductIdIndex(products), [products]);
  // The old collision warning compared names, so byte-identical twins never
  // tripped it. Warn from the catalog index instead — once per name per build.
  // BOTH collision kinds are reported: a name that only collides once
  // normalized ("Air Max 90" / "air  max 90") refuses to resolve exactly like an
  // exact duplicate does, so leaving it unwarned means a card silently loses
  // Fulfil with nothing in the console to explain why.
  useEffect(() => {
    // Warn once per distinct collision, not once per index rebuild.
    const once = (kind, name, ids, msg) => {
      const sig = `${kind}::${name}::${ids.slice().sort().join("|")}`;
      if (_warnedCatalogCollisions.has(sig)) return;
      _warnedCatalogCollisions.add(sig);
      console.warn(msg);
    };
    productIdIndex.duplicates.forEach(({ name, ids }) => {
      once("exact", name, ids,
        `[Source] ${ids.length} products share the exact name "${name}" (${ids.join(", ")}). ` +
        "Cards stay separate by id, but rename them — pid-less legacy cards for this name can never fulfil, and name-based analytics merge them.");
    });
    productIdIndex.normalizedDuplicates.forEach(({ name, ids }) => {
      once("norm", name, ids,
        `[Source] ${ids.length} products have names differing only in spacing/case ("${name}" once normalized: ${ids.join(", ")}). ` +
        "A pid-less card for any of them cannot fulfil — rename them apart.");
    });
  }, [productIdIndex]);
  const fulfilCtx = useMemo(() => ({
    canTransfer, actorRole, locationsReg,
    // A transfer destination must be a REGISTERED stock location — On Hold
    // items can carry hubC (clothing-customer routing), which has no /stock
    // presence; those cards keep the plain Sent button instead.
    knownLoc: (id) => !!id && transferTargets(locationsReg).some(l => l.id === id),
    resolveId: (product) => resolveProductId(product, productIdIndex),
  }), [canTransfer, actorRole, locationsReg, productIdIndex]);
  // Partial complete → progress leaf (cell stays open); final units → the exact
  // same response record the old Available button wrote, plus audit extras.
  const handleFulfilProgress = useCallback((date, key, size, newQty, complete, meta) => {
    if (complete) saveSourceResponse(date, key, size, "available", { fulfilledQty: newQty, transferred: true, ...(meta || {}) });
    else saveSourceFulfilProgress(date, key, size, newQty, meta);
  }, []);

  // (The five days of /insights_log this screen used to download are gone, S161 round three: past days come from
  // /restock_log since 24 Oct 2026 and nothing here read them any more.)

  // Photo lookup for log-reconstructed cards (the log carries no photo).
  // Joined BY PRODUCT ID first — the old name-keyed map (last duplicate wins)
  // put one twin's photo on all identically-named cards, which is how a correct
  // deduction could LOOK like the wrong product. Name join survives only as the
  // fallback for pid-less legacy records.
  const photoIndex = useMemo(() => buildPhotoIndex(products), [products]);
  const photoFor = useCallback((product) => photoForProduct(photoIndex, product), [photoIndex]);

  // Open refill requests — the hub tab badges count them next to the sale
  // cells, since both are rows in the ONE queue now. Same path the mounted
  // queue already subscribes to — the SDK shares one server subscription per
  // path, so this adds no second download.
  const allRefillRequests = useRefillRequests();

  // Returned-today orderIds: same-period subtraction the Insights Net Sales
  // card applies. Returned items are physically back in the warehouse, so
  // they generate no restock work — drop them from the pull list and the
  // headline / per-product / X-products counts that derive from it.
  const returnedTodayIds = useMemo(
    () => returnedOrderIdsOnSADate(returnsLog, todayDate),
    [returnsLog, todayDate]
  );

  // ── Restock data filter rules ─────────────────────────────────────────────
  // Source has 3 tabs, each with a strict status filter.
  // Today's Request: READY + COLLECTED today           (sold/sent today)
  // On Hold:         COMING_TOMORROW                   (committed for tomorrow)
  // History:         READY + COLLECTED past dates      (historical sales)
  // EVERY tab + the home-page badge MUST exclude OUT_OF_STOCK.
  // OOS items have been confirmed gone by the warehouse — they generate
  // zero restock work for Source.
  // All three tabs are then sliced by the active hub (hub1/hub2). Orders
  // without an explicit hub field default to "hub1", matching the rest of
  // the app.

  // (The old order-derived lists that lived here — todayRestockOrdersAll and its
  // per-hub slice, built from status READY|COLLECTED — are GONE. Every consumer
  // now reads the sale-driven feed below: the list, the hub tab badges and the
  // home-screen badge. Deleted rather than left dangling so nobody re-wires a
  // Ready-triggered count back in.)
  // ── SOURCE IS NOW SALE-DRIVEN (2026-07-30, owner) ─────────────────────────
  // It used to count ORDERS at status READY|COLLECTED. That meant a shoe entered
  // the restock list the moment the warehouse marked it Ready — before any
  // customer had touched it — so a pair that was fetched, shown and refused was
  // already a restock request. The only way one ever left the list was
  // `!returnedTodayIds.has(o.id)`, populated solely by the Return card. With
  // returns gone (nothing goes back to a hub any more) that escape hatch went
  // with it, and every fetched pair would have become a permanent phantom
  // request.
  //
  // The honest trigger is a SALE, and it already exists: the POS writes
  // restock_log/{SA-date} on every collected order (logOrderCollection.js,
  // source:"pos") carrying productName, size, hub and orderNumber — the same
  // shape computeRestockCounts already expects. Both helpers were in the file,
  // written and unused. So Source now counts what actually SOLD.
  //
  // A refused pair simply never generates an entry, which is why no reversal is
  // needed: there is nothing to undo, rather than something to remember to undo.
  const restockLogToday = useRestockLogRaw(todayDate);
  // ── PAST DAYS COUNT SALES TOO (Junid, 24 Oct 2026) ─────────────────────────
  // The note above made TODAY sale-driven on 30 Jul (#288). The past-day
  // stragglers were left counting insights_log "ready" events (#183), and
  // became pickable queue lines on 8 Aug (#337) — so every cell still open at
  // midnight was re-counted by readies. On 23 Oct one 16-pair order placed and
  // readied three times asked ×3 of every size against one POS sale. Past days
  // now read the SAME /restock_log the POS writes for today, one SA day each
  // (mirrored; HISTORY_RETENTION_DAYS = 5, so five fixed hooks).
  const restockLogPast1 = useRestockLogRaw(getSAPastDateString(1));
  const restockLogPast2 = useRestockLogRaw(getSAPastDateString(2));
  const restockLogPast3 = useRestockLogRaw(getSAPastDateString(3));
  const restockLogPast4 = useRestockLogRaw(getSAPastDateString(4));
  const restockLogPast5 = useRestockLogRaw(getSAPastDateString(5));
  const restockLogPast = useMemo(() => ({
    [getSAPastDateString(1)]: restockLogPast1, [getSAPastDateString(2)]: restockLogPast2,
    [getSAPastDateString(3)]: restockLogPast3, [getSAPastDateString(4)]: restockLogPast4,
    [getSAPastDateString(5)]: restockLogPast5,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [todayDate, restockLogPast1, restockLogPast2, restockLogPast3, restockLogPast4, restockLogPast5]);
  // One SA day's sold pairs at one hub: the POS rows filed under that hub,
  // one per pair (soldPairEntries), minus pairs whose order came back.
  const soldEntriesFor = useCallback((entries, h, returnedIds = null) =>
    soldPairEntries((entries || []).filter((e) => e
      && (e.hub || e.placedAtHub || fallbackHub(currentNetwork(), e.destShop, "hub1")) === h
      && !(returnedIds && e.orderNumber != null && returnedIds.has(e.orderNumber)))), []);
  // WHICH HUBS REACT is asked of the network registry (reactiveRefillHubs): the
  // LIVE hub behind each live shop's everyday stock. On the registry as it
  // stands that is ["hub2"] — the constant this name used to be imported as
  // (pinned equal in reactiveRefillHubs' own tests) — so Hub 2's rows and
  // badges are what they were. Hub 3 joins on the day it and a shop it serves
  // are made live, and not before: a sale row is a request the screen raises
  // by itself, and nothing automatic is raised for a location not yet live.
  const REACTIVE_REFILL_HUBS = useMemo(() => reactiveRefillHubs(srcNet), [srcNet]);
  // Per-hub sold-today counts — each hub tab renders its own slice directly
  // (the shared Hub 1/Hub 2 selector died with the standalone Today tab).
  const rawCountsByHub = useMemo(() => {
    const out = {};
    // REACTIVE hubs only (owner order 2026-08-25): hub1 is engine-only, so its
    // sale events never become queue rows or badge counts. Unlabelled legacy
    // entries used to default INTO hub1 (`|| "hub1"`) — they now surface
    // nowhere, which is the ordered behaviour: nothing reactive at hub1.
    REACTIVE_REFILL_HUBS.forEach((h) => {
      out[h] = computeRestockCounts(soldEntriesFor(restockLogToday, h));
    });
    return out;
  }, [restockLogToday, REACTIVE_REFILL_HUBS, soldEntriesFor]);

  // ── The SNEAKERS / CLOTHING line split (Hub 2 toggle) ──────────────────────
  // Classified by isFootwearLine on the CATALOGUE record + the line's size —
  // the same cross-app rule dispatch and the POS deduct on. A product the
  // catalogue can't resolve classifies as not-footwear, so it lands on the
  // CLOTHING side (deterministic, and the safe direction: nothing footwear-
  // routed on a guess).
  const productsById = useMemo(() => new Map((products || []).map((p) => [p.id, p])), [products]);
  // A footwear cell under Junid's policy is the hourly scan's (RefillQueue
  // scanOnly): its sale rows are never work, so the badge must not count them.
  // Explicit /stock_targets rows come from the SAME reader the queue uses, so
  // the badge and the list agree cell for cell (Sonnet architect, #784). Only
  // Hub 2 is reactive today; the reader is keyed to one destination.
  const badgeEngineConfig = useEngineConfig();
  const badgeHub = REACTIVE_REFILL_HUBS[0] || null;
  const badgePids = useMemo(() => {
    const out = new Set();
    for (const e of [...(restockLogToday || []), ...Object.values(restockLogPast).flat()]) if (e?.productId) out.add(e.productId);
    return [...out].sort();
  }, [restockLogToday, restockLogPast]);
  const badgeExplicitRows = useExplicitTargetRows(badgeHub, badgePids);
  // Sale-raised requests OFF (config/saleRaisedRequests.js): no sale cell is
  // work, so none counts on the badge.
  const scanOwnsCell = useCallback((h, pid, size) => !SALE_RAISED_REQUESTS || (!!pid
    && policyKeepFor({ config: badgeEngineConfig || {}, productsById, destCells: {},
      explicitRows: h === badgeHub ? badgeExplicitRows : null }, h, pid, size) != null),
  [badgeEngineConfig, productsById, badgeHub, badgeExplicitRows]);
  const productForKey = useCallback((key, cellProduct) => {
    const direct = productsById.get(key);
    if (direct) return direct;
    // pid-less legacy cell — resolve by (refusing-on-twins) name index.
    const rid = resolveProductId({ productName: cellProduct?.productName }, productIdIndex);
    return rid ? productsById.get(rid) : undefined;
  }, [productsById, productIdIndex]);
  const lineMatches = useCallback((product, size, mode) =>
    mode === "sneakers" ? isFootwearLine(product, size) : !isFootwearLine(product, size),
  []);
  // How many open requests sit behind each half of Hub 2's / Hub 3's toggle
  // (Junid, 24 Nov 2026: the tab opens on Sneakers, and 519 Hub 2 clothing
  // requests waited behind "Clothing" with nothing on the button to say so).
  // Same count as the tab badge (countsTowardSourceQueue), split by the
  // toggle's own classifier. Data the screen already holds — no read.
  const hubLineCounts = useMemo(
    () => countHubLines(allRefillRequests, (pid) => productsById.get(pid)),
    [allRefillRequests, productsById]);
  // All Source responses: { date: { productKey: { size: { response, respondedOn } } } }
  // History tab derives its straggler list from this + live orders (5-day window).
  // fulfilProgress carries the partial Transfer & Fulfil leaves (same node).
  const { responses: allResponses, progress: fulfilProgress } = useAllSourceResponses();

  // ── SALE-DRIVEN ROWS — "today's requests" + the past-day stragglers ────────
  // Sold cells are ordinary request lines in the ONE queue now (owner spec
  // 2026-08-08): same layout, same Fulfil / Out of Stock actions as every
  // /refill_requests row, and the same release windows. Today's cells are
  // dated by their EARLIEST sale (see earliestSaleTs) so the windows batch
  // them exactly like engine/manual/former-hold requests; a cell with no
  // parseable sale time is dated at the SA day start, which behaves released
  // for the whole trading day. Past-day stragglers predate every window and
  // are always released.
  const saDayStart = (dateStr) => Date.parse(`${dateStr}T00:00:00.000Z`) - 2 * 60 * 60 * 1000;
  const pastDates = useMemo(
    () => Array.from({ length: HISTORY_RETENTION_DAYS }, (_, i) => getSAPastDateString(i + 1)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [todayDate]);
  const saleRowsFor = useCallback((h, cellFilter) => {
    const hubEntries = soldEntriesFor(restockLogToday, h);
    const rows = pendingSaleRows({
      counts: rawCountsByHub[h],
      responses: allResponses[todayDate] || {},
      progress: fulfilProgress[todayDate] || {},
      date: todayDate,
      tsBySize: earliestSaleTs(hubEntries),
      fallbackMs: saDayStart(todayDate),
      cellFilter,
    });
    pastDates.forEach((dateStr) => {
      const returned = returnedOrderIdsOnSADate(returnsLog, dateStr);
      const counts = computeRestockCounts(soldEntriesFor(restockLogPast[dateStr], h, returned));
      // The log carries no photo — join it from the catalog BY PRODUCT ID
      // (name join only for pid-less legacy records, twins refuse to guess).
      const withPhotos = {};
      Object.entries(counts).forEach(([key, product]) => {
        const ph = photoFor(product);
        // The catalogue's photo first; a /restock_log row carries its own, so a
        // pid-less or twin row the catalogue cannot place keeps it.
        withPhotos[key] = { ...product, photoUrl: ph.photoUrl ?? product.photoUrl ?? null, photo: ph.photo || product.photo || "" };
      });
      rows.push(...pendingSaleRows({
        counts: withPhotos,
        responses: allResponses[dateStr] || {},
        progress: fulfilProgress[dateStr] || {},
        date: dateStr,
        tsBySize: null,
        fallbackMs: saDayStart(dateStr),
        cellFilter,
      }));
    });
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restockLogToday, restockLogPast, soldEntriesFor, rawCountsByHub, allResponses, fulfilProgress, todayDate, pastDates, returnsLog, photoFor]);

  // Today's answered cells — the quiet "Completed today" list with Undo.
  const completedSaleFor = useCallback((h, cellFilter) => {
    const out = [];
    const todayResponses = allResponses[todayDate] || {};
    Object.entries(rawCountsByHub[h] || {}).forEach(([key, product]) => {
      const legacyKey = product.nameKey && product.nameKey !== key ? product.nameKey : null;
      Object.entries(product.sizes || {}).forEach(([size, count]) => {
        const resp = todayResponses[key]?.[size]?.response
                  || (legacyKey ? todayResponses[legacyKey]?.[size]?.response : undefined);
        if (!resp) return;
        if (cellFilter && !cellFilter(key, product, size)) return;
        out.push({ date: todayDate, key, legacyKey, size: String(size),
                   qty: typeof count === "number" ? count : 1,
                   productName: product.productName, photo: product.photo || "",
                   photoUrl: product.photoUrl || null, response: resp });
      });
    });
    return out;
  }, [rawCountsByHub, allResponses, todayDate]);

  // Per-hub badge for the Hub 1 / Hub 2 tabs: pending sale cells (today +
  // stragglers) plus open refill requests — everything the one queue lists.
  const hubBadges = useMemo(() => {
    const counts = { hub1: 0, hub2: 0 };
    const todayResponses = allResponses[todayDate] || {};

    REACTIVE_REFILL_HUBS.forEach(h => {
      const counts2 = computeRestockCounts(soldEntriesFor(restockLogToday, h));
      Object.entries(counts2).forEach(([key, product]) => {
        const legacyKey = product.nameKey && product.nameKey !== key ? product.nameKey : null;
        Object.entries(product.sizes || {}).forEach(([size, count]) => {
          // Same dual-read (pid key, then legacy name key) as the queue rows —
          // the badge must never promise work the list doesn't show.
          if (todayResponses[key]?.[size] || (legacyKey && todayResponses[legacyKey]?.[size])) return;
          if (scanOwnsCell(h, product.productId, size)) return;
          counts[h] = (counts[h] || 0) + (typeof count === "number" ? count : 1);
        });
      });
    });

    for (let daysAgo = 1; daysAgo <= HISTORY_RETENTION_DAYS; daysAgo++) {
      const dateStr  = getSAPastDateString(daysAgo);
      const returned = returnedOrderIdsOnSADate(returnsLog, dateStr);
      const dayResponses = allResponses[dateStr] || {};
      REACTIVE_REFILL_HUBS.forEach(h => {
        const counts2 = computeRestockCounts(soldEntriesFor(restockLogPast[dateStr], h, returned));
        Object.entries(counts2).forEach(([key, product]) => {
          const legacyKey = product.nameKey && product.nameKey !== key ? product.nameKey : null;
          Object.entries(product.sizes || {}).forEach(([size, count]) => {
            if (dayResponses[key]?.[size] || (legacyKey && dayResponses[legacyKey]?.[size])) return;
            if (scanOwnsCell(h, product.productId, size)) return;
            counts[h] = (counts[h] || 0) + (typeof count === "number" ? count : 1);
          });
        });
      });
    }

    // Open refill requests — rows in the same queue (holds included: they are
    // ordinary requests now, so they count here and nowhere else).
    // Hub 1 and Hub 2 only: Marathon PE and Trophy have no tab on Central
    // (Junid, 5 Dec 2026), so nothing of theirs is counted here.
    allRefillRequests.forEach((r) => {
      if (Object.prototype.hasOwnProperty.call(counts, r.requestingLocation) && countsTowardSourceQueue(r))
        counts[r.requestingLocation] += 1;
    });
    // The registry-added lanes (Section 1), by the same one predicate: a shop
    // counts its first-batch legs only, a hub its open requests.
    const sectionLocs = new Set(Object.values(sectionTabLoc));
    allRefillRequests.forEach((r) => {
      if (sectionLocs.has(r.requestingLocation) && countsTowardSourceQueue(r, sectionShopLocs))
        counts[r.requestingLocation] = (counts[r.requestingLocation] || 0) + 1;
    });

    return counts;
  }, [restockLogToday, restockLogPast, soldEntriesFor, scanOwnsCell, allResponses, todayDate, returnsLog, allRefillRequests, sectionTabLoc, sectionShopLocs, REACTIVE_REFILL_HUBS]);

  // DEBUG — paste in browser console to inspect counted vs leaked orders.
  // Removed once you've verified the math is right. Lives in useEffect so it
  // doesn't get reassigned every render.
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.__sourceDebug = () => {
      const candidates = orders.filter(o =>
        (o.status === STATUS.READY || o.status === STATUS.COLLECTED) &&
        o.status !== STATUS.OUT_OF_STOCK
      );
      const today = todayDate;
      const counted = candidates.filter(o => orderSaleDate(o) === today && !returnedTodayIds.has(o.id));
      const noReadyAt = candidates.filter(o => !o.readyAt && !o.collectedAt);
      const otherDays = candidates.filter(o => orderSaleDate(o) && orderSaleDate(o) !== today);
      const returnedOut = candidates.filter(o => orderSaleDate(o) === today && returnedTodayIds.has(o.id));
      const onHold = orders.filter(o => o.status === STATUS.COMING_TOMORROW);
      console.log("=== SOURCE DEBUG ===");
      console.log("Today:", today, "Active tab:", tab);
      console.log("Counted in TODAY's request (all hubs):", counted.length, counted.map(o => ({id:o.id, hub:o.hub || "hub1", status:o.status, readyAt:o.readyAt, collectedAt:o.collectedAt})));
      console.log("Hub badges (pending):", hubBadges);
      console.log("Excluded — no readyAt:", noReadyAt.length);
      console.log("Excluded — readyAt on other day:", otherDays.length);
      console.log("Excluded — returned today:", returnedOut.length);
      console.log("On Hold (Tomorrow, all hubs):", onHold.length);
      console.log("By status:", {
        READY:     candidates.filter(o => o.status === STATUS.READY).length,
        COLLECTED: candidates.filter(o => o.status === STATUS.COLLECTED).length,
        OOS:       orders.filter(o => o.status === STATUS.OUT_OF_STOCK).length,
        TOMORROW:  onHold.length,
        INCOMING:  orders.filter(o => o.status === STATUS.INCOMING).length,
      });
    };
  }, [orders, todayDate, returnedTodayIds, tab, hubBadges]);

  const handleResponse = (date, productKey, size, response) => {
    saveSourceResponse(date, productKey, size, response);
  };
  // Both leaves (pid key + any legacy name key) clear atomically — see
  // clearSourceResponse. A failure is shown to the user rather than logged,
  // because a half-applied or failed undo leaves the card looking completed and
  // there is nothing else on screen to say otherwise.
  // (For a twin-shared legacy cell this can resurrect the twin's card too; that
  // record was ambiguous to begin with and ages out of the 5-day window.)
  const handleUndo = (date, productKey, size, legacyKey) => {
    clearSourceResponse(date, [productKey, legacyKey], size)
      .catch(err => alert(`Undo failed: ${err?.message || err}\n\nThe card may still show as completed. Retry, and if it keeps failing check your connection.`));
  };

  // One hub tab = ONE list (owner spec 2026-08-08). Engine/manual/former-hold
  // requests and the sale-driven cells all render as identical rows inside
  // RefillQueue — same layout, same Fulfil / Out of Stock actions, all batched
  // by the release windows, one quiet status line. The old separate sections
  // (queue / sold today / earlier days / on hold) are gone.
  //
  // The sale rows are memoised for the ACTIVE tab: the 5-day straggler rebuild
  // (restockCountsFromLog × HISTORY_RETENTION_DAYS + the photo join) is not
  // free, and calling it inline re-ran it on every unrelated SourceView render
  // (Sonnet architect, PR #337). Only the active hub's rows are ever needed.
  // A registry-added hub tab ("loc:hub3") carries sale rows too once that hub
  // is a reactive one — i.e. live. Until then it is null here and the tab
  // lists request rows only, as it has since it was added.
  const sectionReactiveHub = sectionTabLoc[tab] && REACTIVE_REFILL_HUBS.includes(sectionTabLoc[tab]) ? sectionTabLoc[tab] : null;
  const activeHub = tab === "hub1refill" ? "hub1" : tab === "clothing" ? "hub2" : sectionReactiveHub;
  const activeMode = lineOf(activeHub);   // hub1 is footwear by construction
  const activeCellFilter = useMemo(
    () => activeMode ? (key, product, size) => lineMatches(productForKey(key, product), size, activeMode) : null,
    [activeMode, lineMatches, productForKey]);
  // hub1 is engine-only: no sale-driven rows, no completed-sale list — the
  // Hub 1 tab shows /refill_requests rows (engine + in-flight legacy) alone.
  const activeSaleRows = useMemo(
    () => activeHub && isReactiveRefillHub(activeHub) ? saleRowsFor(activeHub, activeCellFilter) : [],
    [activeHub, activeCellFilter, saleRowsFor]);
  const activeCompletedSale = useMemo(
    () => activeHub && isReactiveRefillHub(activeHub) ? completedSaleFor(activeHub, activeCellFilter) : [],
    [activeHub, activeCellFilter, completedSaleFor]);
  // ONE hub refill screen: Hub 1 (footwear only), and Hub 2 / Hub 3 split by
  // the SNEAKERS / CLOTHING toggle. Sale-driven rows only for a reactive hub
  // (activeSaleRows is empty for any other — Hub 3 lists request rows).
  const hubTabContent = (h) => {
    const mode = lineOf(h);
    const lineFilter = mode ? (product, size) => lineMatches(product, size, mode) : null;
    return (
      <>
        {mode && (
          <div className="id-src__line">
            <div className="id-join">
              {[["sneakers", "Sneakers"], ["clothing", "Clothing"]].map(([val, label]) => (
                <button key={val} type="button" onClick={() => setLineOf(h)(val)} aria-pressed={mode === val} data-hub-line={val}>
                  {label}{hubLineCounts[h]?.[val] ? <small>{hubLineCounts[h][val]}</small> : null}
                </button>
              ))}
            </div>
          </div>
        )}
        <RefillQueue products={products} dest={h} lineFilter={lineFilter} listKey={mode || "all"}
          saleRows={activeSaleRows}
          completedSale={activeCompletedSale}
          onSaleResponse={(row, resp) => handleResponse(row.date, row.key, row.size, resp)}
          onSaleProgress={(row, newSent, complete, meta) => handleFulfilProgress(row.date, row.key, row.size, newSent, complete, meta)}
          onSaleUndo={(c) => handleUndo(c.date, c.key, c.size, c.legacyKey)}
          fulfilCtx={fulfilCtx} />
      </>
    );
  };
  const content = (
    <>
        {/* WEBSITE ORDERS THAT REACHED CENTRAL (Junid, 24 Nov 2026): Central is the last stop of every
            website line's chain. The same strip as a shop's Display Checks — pull the piece, tap Found or
            Not found; a found piece goes on the next morning stock run. Shown above every tab. */}
        {/* The SHELF CHECK card stays removed (Junid, 26 Nov 2026) — stripOnly draws the website strip and
            nothing else. Removing the whole panel on 26 Nov took Central's website orders off Source; the
            pin in src/sourceCentralWebsiteStrip.pin.test.js keeps this mount (3 Dec 2026). */}
        {/* KEPT SPACE (Junid, 6 Dec 2026): the strip refreshes every minute; once it has been shown, its box never
            gets shorter while Source is open, so a row handled or gone never pulls the refill list up under the finger. */}
        <KeepHeight testid="source-web-strip-space">
        <ShelfChecksPanel loc="central" stripOnly />
        </KeepHeight>
        {/* S68 (Junid, 11 Dec 2026): the S66 "New stock → Marathon PE / Trophy" strip is gone. New stock is
            moved on the spot at intake (functions/lib/intake-autosolve.cjs) and never comes to Source. */}
        {/* EVERY SECTION VISITED STAYS MOUNTED, HIDDEN (Junid, 1 Dec 2026 — "go to the Hub 1 section, come
            back: it loads again from scratch"). The lines inside are unchanged; KeepAlivePanes keeps the
            section you leave, with its open cards, its line toggle and its scroll, and shows it again at
            once (components/shared/KeepAlivePanes.jsx). */}
        <KeepAlivePanes activeKey={tab}>
        {tab==="hub1refill" && hubTabContent("hub1")}
        {tab==="clothing" && hubTabContent("hub2")}
        {/* Section tabs from the registry (Hub 3, Pine, Concrete) — request rows only. */}
        {sectionTabLoc[tab] && (sectionReactiveHub
          ? hubTabContent(sectionReactiveHub)
          : sectionTabLoc[tab] === "hub3"
            ? hubTabContent("hub3")
            : <RefillQueue products={products} dest={sectionTabLoc[tab]} fulfilCtx={fulfilCtx} />)}
        {/* Refill History (2026-08-07, redone 2026-08-08). Every outcome, both
            hubs and the shops, over a chosen date range. */}
        {tab==="refillhistory" && <RefillHistory products={products} />}
        </KeepAlivePanes>
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px) — left rail of restock queues + main pane. ──
  if (isWide) {
    const activeTab = tab;                       // already normalised above
    const activeLabel = (viewTabs.find(([k]) => k === activeTab) || [null, "Hub 1 Refill"])[1];
    const totalPending = Object.values(hubBadges).reduce((t, n) => t + (n || 0), 0);
    const navItem = ([key, label]) => {
      const on = activeTab === key;
      // Per-hub pending work (sold cells + stragglers + open requests) on its hub tab.
      const badge = key === "hub1refill" ? (hubBadges.hub1 || 0) : key === "clothing" ? (hubBadges.hub2 || 0) : sectionTabLoc[key] ? (hubBadges[sectionTabLoc[key]] || 0) : 0;
      return (
        <button key={key} type="button" className="srcsky__nav" data-on={on ? "1" : undefined} aria-current={on ? "page" : undefined} onClick={() => setTab(key)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{SOURCE_TAB_ICON[key] || SOURCE_SKY_FALLBACK_ICON(label)}</svg>
          <span className="srcsky__navl">{label}</span>
          {badge > 0 && <span className="srcsky__bd">{badge}</span>}
        </button>
      );
    };
    // Sky shell (Junid 5 Nov mock-up, "this is the exact one I want for
    // Source"): a glass rail (Exit, RESTOCK, the tabs with white count pills)
    // and a glass "TO RESTOCK" total under it; the white heading on the sky
    // and the SAME content (RefillQueue / RefillHistory, untouched) as glass
    // rows. Presentation only: SOURCE_SKY_CSS restyles the rows by the data
    // attributes RefillQueue already renders.
    return (
      <div className="srcsky">
        <style>{SOURCE_SKY_CSS}</style>
        <aside className="srcsky__side">
          <nav className="srcsky__rail srcsky__glass" aria-label="Restock">
            <button type="button" className="srcsky__exit one-back" onClick={onExit}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>
              Exit
            </button>
            <div className="srcsky__lab">Restock</div>
            {viewTabs.map(navItem)}
          </nav>
          <div className="srcsky__tot srcsky__glass">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>
            <div><b>{totalPending}</b><span>To restock</span></div>
          </div>
        </aside>
        <main className="srcsky__main">
          <h1 className="srcsky__h1" data-contrast-exempt="">{activeLabel}</h1>
          <div className="srcsky__sub" data-contrast-exempt="">What sold &mdash; and what to restock.</div>
          <div className="srcsky__list">{content}</div>
        </main>
      </div>
    );
  }

  // Phone (S161, Junid 24 Dec): the header has the back button and the title, so
  // the old "← Exit · SOURCE" bar is gone (hold back = Home, as Exit did).
  // The chips come from viewTabs, the SAME list the desktop rail uses. Never
  // re-inline this list (CodeRabbit, PR #291).
  return (
    <div style={{ minHeight:"100vh", overflowX:"clip" }}>
      <div className="id-page">
        <ChipTabs sections className="id-src__tabs" label="Source sections" value={tab} onChange={setTab}
                  items={viewTabs.map(([key, label]) => {
                    const badge = key === "hub1refill" ? (hubBadges.hub1 || 0) : key === "clothing" ? (hubBadges.hub2 || 0) : sectionTabLoc[key] ? (hubBadges[sectionTabLoc[key]] || 0) : 0;
                    return { id: key, name: label, label: key === "refillhistory" ? "History" : label.replace(/ Refill$/, ""), count: badge > 0 ? badge : undefined };
                  })} />
        {content}
      </div>
    </div>
  );
}
export default SourceView;
