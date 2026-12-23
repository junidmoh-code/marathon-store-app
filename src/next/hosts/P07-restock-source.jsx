// ─── RESTOCK: THE REST OF SOURCEVIEW, COPIED WORD FOR WORD (P07-restock) ─────
// useSourceEngine (src/engine/source.jsx, lifted) stops at `tab`. The rest of
// SourceView's logic (the request and sale-log logic: line split, badges, sale
// rows, answers, Undo) is not lifted, because the junid-approved guard watches
// it. Under Junid's yes on guarded files (23 Dec 2026) it is COPIED here word for
// word, with the App.jsx helpers it calls. Every piece between copy marks is
// App.jsx's own text, checked by P07-restock-copies.test.js; the same-writes jobs
// (scripts/diag/newapp/writes/P07-restock.mjs) check the writes on made-up data.
// Outside the marks: the imports (App.jsx's own, with paths from this folder),
// the two dynamic imports inside useInsightsLogRecentDays (the same files, with
// paths from this folder), the hook's name and arguments, and what it returns.
import { useState, useEffect, useMemo, useCallback } from "react";
import { ref, onValue, update, query, orderByKey, startAt } from "firebase/database";
import { database } from "../../firebase";
import { reactiveRefillHubs, isReactiveRefillHub } from "../../components/stock/reactiveRefillHubs";
import { encodeSizeKey, decodeSizeKey, assertSafeSegment } from "../../utils/sizeKey";
import { serverNowMs, serverNowIso, saDateString } from "../../utils/serverTime";
import { useMirroredPath, useMirrorLeg } from "../../offline/useMirroredPath";
import { recentDaysStartKey } from "../../insights/insightsLogRange";
import { usePermissions } from "../../components/PermissionsContext";
import { countsTowardSourceQueue } from "../../components/stock/firstBatchCore";
import { hubLineCounts as countHubLines, defaultHubLine } from "../../components/stock/hubLineCounts";
import { deviceStamp } from "../../device/deviceStamp";
import { earliestSaleTs, pendingSaleRows } from "../../components/stock/refillQueueCore";
import { transferTargets } from "../../components/stock/locations";
import { currentNetwork } from "../../utils/networkStore";
import { useLocations, useRefillRequests, useEngineConfig } from "../../components/stock/useStock";
import { policyKeepFor } from "../../components/stock/saleRowPolicyCap";
import { useExplicitTargetRows } from "../../components/stock/useExplicitTargetRows";
import { SALE_RAISED_REQUESTS } from "../../config/saleRaisedRequests";
import { computeRestockCounts, soldPairEntries, sourceResponsePath } from "../../utils/insights";
import { buildProductIdIndex, resolveProductId, buildPhotoIndex, photoForProduct } from "../../utils/productIdentity";
import { clearSourceResponseCells } from "../../components/stock/sourceResponseWrites";
import { isFootwearLine } from "../../utils/footwearLine";
import { fallbackHub } from "../../utils/sectionRouting";
import { STATUS, getSADateString, getSAPastDateString, useIsNarrow, useRestockLogRaw, tsMs, useAuthReady } from "../../engine/core";

/*<< App.jsx */
function useInsightsLogRecentDays(days) {
  const authReady = useAuthReady();
  const [log, setLog] = useState([]);
  // The range anchor is a function of TODAY, and a till is left open all day —
  // often across midnight. Without re-anchoring, a terminal opened on Monday
  // still asks for Monday's window on Tuesday, so the newest day silently falls
  // outside the query and the Source screen loses a day of history. Re-stamp the
  // SA day key on a slow tick (the same pattern useLiveOrders uses); setState
  // with an unchanged key is a no-op, so this costs nothing until the day flips.
  const [saDay, setSaDay] = useState(() => saDateString());
  useEffect(() => {
    const t = setInterval(() => setSaDay(saDateString()), 60_000);
    return () => clearInterval(t);
  }, []);
  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // The local copy answers the SAME key range, against the same push keys, so
  // the window is identical — and the caller still filters on `timestamp`
  // afterwards, as it always has. mirrorVersion re-reads when the feed brings
  // new entries; without it a screen left open would never see today's.
  // useMirrorLeg, NOT useMirroredPath: this reader wants a RANGE, and asking
  // for the whole node just to learn that it changed would rebuild 112,968
  // rows in memory every time the feed moved — which is the cost the ranged
  // local read exists to avoid, moved onto the device.
  const { serving: insightsServing, version: insightsVersion } = useMirrorLeg("insights", authReady);
  const liveInsights = !insightsServing;

  useEffect(() => {
    if (liveInsights) return undefined;
    let cancelled = false;
    (async () => {
      const { startKey } = recentDaysStartKey(days, serverNowMs());/*>>*/
      const { getMirrorDbHandle } = await import("../../offline/mirrorDbHandle");
      const { readInsightsFromKey } = await import("../../offline/localReads");/*<< App.jsx */
      try {
        const data = await readInsightsFromKey(await getMirrorDbHandle(), startKey);
        if (cancelled) return;
        setLog(!data ? [] : Object.values(data).filter(Boolean)
          .sort((a, b) => tsMs(b.timestamp) - tsMs(a.timestamp)));
      } catch (err) {
        // Not an empty window — a local read that failed. Leaving the last
        // rendered log in place is the honest thing; the next pass re-reads.
        console.warn("offline mirror: local /insights_log range failed:", err);
      }
    })();
    return () => { cancelled = true; };
  }, [liveInsights, insightsVersion, days, saDay]);

  useEffect(() => {
    if (!authReady || !liveInsights) return undefined;
    const { startKey } = recentDaysStartKey(days, serverNowMs());
    const q = query(ref(database, "insights_log"), orderByKey(), startAt(startKey));
    const unsub = onValue(q, snap => {
      const data = snap.val();
      if (!data) { setLog([]); return; }
      setLog(
        Object.values(data)
          .filter(Boolean)
          .sort((a, b) => tsMs(b.timestamp) - tsMs(a.timestamp))
      );
    });
    return () => unsub();
    // saDay is a DEPENDENCY, not decoration: when the SA date rolls over the
    // query re-anchors to the new day's window.
  }, [authReady, days, saDay, liveInsights]);
  return log;
}/*>>*/

/*<< App.jsx */
function normalizeSourceResponse(v) {
  if (v == null) return null;
  if (typeof v === "string") return { response: v, respondedOn: null };
  if (typeof v === "object" && typeof v.response === "string") {
    return { response: v.response, respondedOn: v.respondedOn || null };
  }
  return null;
}/*>>*/

/*<< App.jsx */
function useAllSourceResponses() {
  const authReady = useAuthReady();
  const [responses, setResponses] = useState({});
  const [progress, setProgress] = useState({});

  // ─── THE OFFLINE MIRROR ─────────────────────────────────────────────────
  // /restock_requests is 1.4 MB and carries base64 photos inline. Six screens
  // read it. The shaping below is the SAME function on both paths, so what
  // they render cannot depend on where the rows came from.
  const applySourceResponses = useCallback((data) => {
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
      setResponses(result);
      setProgress(prog);
  }, []);

  const mirrored = useMirroredPath("restock_requests", authReady);
  const live = mirrored.verdict === "fallback";

  useEffect(() => {
    if (live || !mirrored.settled) return;
    applySourceResponses(mirrored.value || {});
  }, [live, mirrored.settled, mirrored.value, applySourceResponses]);

  useEffect(() => {
    if (!authReady || !live) return undefined;
    const unsub = onValue(ref(database, "restock_requests"), snap => {
      applySourceResponses(snap.val() || {});
    });
    return () => unsub();
  }, [authReady, live, applySourceResponses]);

  return { responses, progress };
}/*>>*/

/*<< App.jsx */
function saveSourceResponse(date, productKey, size, response, extra) {
  update(ref(database, sourceResponsePath(date, productKey)), {
    [assertSafeSegment(encodeSizeKey(size), "size key")]: { response, respondedOn: serverNowIso(), ...(extra || {}), by: deviceStamp(`source-${response}`) }
  }).catch(err => console.warn("saveSourceResponse failed:", err));
}/*>>*/

/*<< App.jsx */
function saveSourceFulfilProgress(date, productKey, size, fulfilledQty, meta) {
  update(ref(database, sourceResponsePath(date, productKey)), {
    [assertSafeSegment(encodeSizeKey(size), "size key")]: { fulfilledQty, lastFulfilledAt: serverNowIso(), ...(meta || {}), by: deviceStamp("source-fulfil-part") }
  }).catch(err => console.warn("saveSourceFulfilProgress failed:", err));
}/*>>*/

/*<< App.jsx */
function clearSourceResponse(date, productKeys, size) {
  return clearSourceResponseCells({
    updatePaths: (path, patch) => update(ref(database, path), patch),
    date, productKeys, size,
  });
}/*>>*/

/*<< App.jsx */
function orderSaleDate(order) {
  const r = order.readyAt     ? new Date(order.readyAt).getTime()     : null;
  const c = order.collectedAt ? new Date(order.collectedAt).getTime() : null;
  const ts = (r && c) ? Math.min(r, c) : (r || c);
  if (!ts) return null;
  return new Date(ts + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
}/*>>*/

/*<< App.jsx */
function returnedOrderIdsOnSADate(returnsLog, saDate) {
  const set = new Set();
  (returnsLog || []).forEach(r => {
    if (!r.orderNumber || !r.timestamp) return;
    const d = new Date(new Date(r.timestamp).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (d === saDate) set.add(r.orderNumber);
  });
  return set;
}/*>>*/

/*<< App.jsx */
const SOURCE_TRANSFER_ROLES   = ["store", "warehouse", "admin"];/*>>*/
/*<< App.jsx */
const _warnedCatalogCollisions = new Set();/*>>*/
/*<< App.jsx */
const HISTORY_RETENTION_DAYS = 5;/*>>*/

/** SourceView after useSourceEngine: App.jsx's lines, unchanged. `S` is what useSourceEngine returns. */
export function useSourceRest({ orders, returnsLog, products }, { srcNet, sectionTabLoc, sectionShopLocs, tab }) {/*<< App.jsx */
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

  // Immutable insights_log — the durable source for PAST-day straggler cells.
  // Live /orders is keyed by the daily orderNumber (resets each morning), so
  // past-day requests read straight from /orders vanished. The log keeps every
  // ready transition forever, so past days survive.
  //
  // BOUNDED: this screen only ever looks back HISTORY_RETENTION_DAYS, so it
  // requests that range instead of the whole 18.73 MB node. The window is
  // derived from the constant the queue renders, so changing
  // HISTORY_RETENTION_DAYS moves the query with it.
  const insightsLog = useInsightsLogRecentDays(HISTORY_RETENTION_DAYS);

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
    [activeHub, activeCellFilter, completedSaleFor]);/*>>*/
  return {
    hub2Line, hub3Line, lineOf, setLineOf, actorRole, canTransfer, fulfilCtx, handleFulfilProgress, lineMatches, hubLineCounts,
    hubBadges, handleResponse, handleUndo, sectionReactiveHub, activeHub, activeSaleRows, activeCompletedSale,
  };
}
