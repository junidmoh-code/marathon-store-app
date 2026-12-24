// ── The publish reconciler: desiredState intent → Shopify reality ────────────
// The page writes INTENT only (the browser can never hold the client secret);
// this owner-run script is the ONLY thing that talks to Shopify. It reads
// /shopify_publish, finds every product whose desiredState ("on"|"off")
// differs from its confirmed state (state/liveState), and applies the
// difference:
//
//   turning ON  — ensure the product exists on Shopify (create it as the old
//                 publish-run did when there is no /shopify_sync map, else
//                 reconcile the mapped product's fields from the current
//                 record), JOIN THE STOREFRONT COLLECTION its category maps to,
//                 then re-run the FULL compliance validator against the
//                 CANONICAL Shopify object at that moment, re-sync inventory,
//                 and publish to the Online Store sales channel. ANY failure
//                 refuses and marks the node blocked — the apply-time validator
//                 is the only thing between a mis-click and a public listing.
//   turning OFF — unpublish from the Online Store sales channel and LEAVE every
//                 managed collection. Never archive, never delete, never touch
//                 the ID map: the product, its handle and its /shopify_sync
//                 entry all survive so the switch can go back on, and turning
//                 it on re-joins the collection from the map.
//
// COLLECTIONS. The category → collection map is repo data (collectionMap.mjs);
// the collection ids come from /shopify_sync/_collections and are never guessed.
// A product whose category has no mapping is a LOUD WARNING here, not a silent
// skip and not a refusal: it goes live in no collection and stays reachable
// through the New In smart collection and its own URL. Smart collections (New
// In / Sale / Under R500) are Shopify's — nothing here writes their membership.
// A collection built by hand in the admin is never emptied by this script.
//
// Confirmed state is written back (confirmLiveState) so the page's pending
// marker clears. Idempotent: desired == confirmed is skipped, so a re-run
// after a partial failure resumes exactly where it stopped.
//
//   node scripts/shopify/reconcile.mjs                     dry run (default) — a table of what it WOULD do
//   node scripts/shopify/reconcile.mjs --commit            apply (hard cap RECONCILE_MAX_APPLY/run, shared with the page)
//   node scripts/shopify/reconcile.mjs --commit --pids a,b only these records
//
// Boundaries (owner spec 2026-08-14):
//   • RTDB writes: /shopify_publish and /shopify_sync ONLY.
//   • Shopify products with no /shopify_sync entry are LEGACY — never listed,
//     never touched. This script only ever addresses gids from the ID map it
//     wrote itself (plus products it creates and maps in the same breath).
//   • Nodes still in pre-migration states (none/nominated/draft) are skipped
//     loudly — run migrate-live-state.mjs first.
import { PUBLISH_PATH, SYNC_PATH, storeNode, adminProductUrl, STORE, IS_MARATHON } from "./storeConfig.mjs";
import { needsBrandCheck, isConcreteProduct } from "../../src/utils/concreteListing.js";
import { enforceConcreteOnlyOnMarathon } from "./concreteOnly.mjs";
import { readPendingForeign } from "./stockFanoutCore.mjs";
import { createRequire } from "module";
import { graphql } from "./client.mjs";
import { encodeSizeKey, stockSizeKey, assertSafeSegment } from "../../src/utils/sizeKey.js";
import { isPriceRecord } from "../../src/utils/productCategory.js";
import { readPriceLooksWrong } from "../../functions/lib/price-sanity.mjs";
import { sortSizes, displaySizeName, findSizeCollisions } from "./sizeOrder.mjs";
import { cleanTitleFor, isTriggerFree, triggersInText } from "../../src/utils/shopifyTriggers.js";
import {
  VENDOR, CONDITIONS, buildDescriptionHtml, buildHandle, buildSeo, buildTags,
  validatePayload,
} from "./compliance.mjs";
import { buildMediaPlan, preflightPhotoUrls, attachMedia, mediaFingerprint } from "./media.mjs";
import { websitePhotoSource } from "../photoNumber/website.mjs";
// Photos AND videos, per item, in Junid's order — for every product whose node
// carries the media list (publishShared.js). Nodes without one keep the
// fingerprint path above, unchanged. See mediaSync.mjs.
import {
  hasMediaModel, syncProductMedia, needsLiveMediaSync, pushSigFor, desiredPushItems,
  MEDIA_PENDING_PATH, MEDIA_PRODUCTS_PER_TICK,
} from "./mediaSync.mjs";
import {
  networkTotals, requireSingleLocation, setAvailable, readLevels,
  TRACKED_VARIANT, untrackedVariants, enforceTracking, InventoryMovedError,
} from "./inventory.mjs";
import { buildMapping, writeIdMap, claimShopifyProduct, releaseClaim } from "./idMap.mjs";
import { adoptionVerdict, requestFreshName } from "./adopt.mjs";
import { readAllPublishNodes, confirmLiveState, markBlocked, serverNowMs, KEEP_EXISTING_OFF_REASON } from "./publishNode.mjs";
// Scoped reading — the worklist, the live set and the /stock location keys, all
// obtained WITHOUT a whole-node read. See reconcileScope.mjs for the watermark
// contract and its three backstops.
import {
  planScan, nextRetrySet, nextWatermark, fullScanIntervalMs, isMissingIndexError,
  removeMappingIfUnchanged, applyBudgetSpent, failedLast,
  readReconcileState, writeReconcileState,
  readChangedPublishNodes, readLivePids, makeStockLocationResolver,
} from "./reconcileScope.mjs";
// Storefront collections. The map is repo data (collectionMap.mjs); the gids
// are read from /shopify_sync/_collections and NEVER guessed — a product joins
// a collection that already exists or joins none. Nothing here creates a
// collection mid-publish; that is ensure-collections.mjs's job.
import {
  collectionGidsByKey, manualGidsFrom, planCollectionMembership,
  readProductCollections, applyCollectionMembership, requireOnlineStorePublication,
} from "./collections.mjs";
import { resolveCollection, COLLECTION_BY_KEY } from "./collectionMap.mjs";
// The storefront search index. Kept in step at the moment the reconciler
// CONFIRMS a state, so it tracks the storefront within one tick rather than
// waiting for a rebuild. Best-effort by design — see searchIndexWrite.mjs.
import { indexProductLive as indexProductLiveRaw, unindexProduct as unindexProductRaw, sweepSearchIndex as sweepSearchIndexRaw } from "./searchIndexWrite.mjs";
// The search index is the MARATHON storefront's. The Concrete process
// (SHOPIFY_STORE=concrete) must never add or remove a document there — turning
// a product off on Concrete would otherwise un-list it from Marathon's search.
const indexProductLive = (...a) => (IS_MARATHON ? indexProductLiveRaw(...a) : Promise.resolve("skipped — Concrete store"));
// The product's label number on a copy of each NEW website photo (Junid, 17 Dec 2026). Marathon's own shop only.
// One time limit for all of a product's photos (PRODUCT_BUDGET_MS): after it the rest go clean, so a run is never held.
const PHOTO_NUMBER_BUDGET_MS = 60_000;
const photoSourceFor = (pid) => {
  if (!IS_MARATHON) return null;
  const until = Date.now() + PHOTO_NUMBER_BUDGET_MS;
  return (url) => websitePhotoSource({ db, pid, url, until, log: (l) => console.log(l) });
};
const unindexProduct = (...a) => (IS_MARATHON ? unindexProductRaw(...a) : Promise.resolve(null));
const sweepSearchIndex = (...a) => (IS_MARATHON ? sweepSearchIndexRaw(...a) : Promise.resolve({ skipped: false, capped: false, missing: 0, orphans: 0 }));
// The continuous inventory push. reconcile.mjs writes a product's quantity to
// Shopify exactly once, when it goes live; this drains the dirty markers the
// shopifyInventoryDirty trigger writes, so a product that is ALREADY live keeps
// its storefront quantity in step with the shops. Without it the shop was
// offering 220 variants it had none of. See inventorySync.mjs.
import { sweepDirty as sweepInventoryDirty, sweepBacklog as sweepInventoryBacklog, syncProduct as syncInventoryProduct, isListedOnShopify, HEALTH_PATH, locationNames as inventoryLocationNames, reservedBySize, releasedBySize, onlineHoldAdjustment, withoutForeignHolds } from "./inventorySync.mjs";
import { pickableTree, routableFor, readCellHolds, readPickableRules, readPipeline, readUnverified, withoutUnverified } from "./pickableStock.mjs";
import { productIsFootwear } from "../../src/utils/footwearLine.js";
import { sweepMovements } from "./movementSync.mjs";
// PRICE. The app owns it; this module is the only place that decides the
// number Shopify shows (retail, never the trade price), drains the
// shopifyPriceDirty markers every tick, and runs the price backstop on its own
// cadence. See priceSync.mjs.
import {
  shopifyPriceFor, settleUplift, shopifyCompareAtFor, markPriceDirtyIfRrpMoved, sweepPriceDirty, sweepPriceBackstop, PRICE_BACKSTOP_INTERVAL_MS,
} from "./priceSync.mjs";
import { sweepReviewStock, REVIEW_DIRTY_PATH } from "./reviewStock.mjs";
import { metaReadyFirstPhoto } from "./metaReadyCreate.mjs";
import { drainAutoPublish } from "./autoPublish.mjs";
import { SEARCH_IDENTITY_PATH } from "../../src/utils/searchIdentity.js";
// The per-run cap is SHARED with the page's batch-selection cap — one place,
// so the UI can never promise a batch this script won't take in one run.
// Sizing rationale (measured against the live shop's rate limiter) lives on
// the constant.
import { RECONCILE_MAX_APPLY as MAX_APPLY, normalizePhotoList } from "../../src/components/shopify/publishShared.js";
const UPDATED_BY = "script:reconcile";
// relist-in-stock.mjs's one-shot flag is ignored once this old.
const RELIST_KEEP_TTL_MS = 24 * 60 * 60 * 1000;
const flags = process.argv.slice(2);
const COMMIT = flags.includes("--commit");
const pidIdx = flags.indexOf("--pids");
const pidArg = pidIdx !== -1 ? flags[pidIdx + 1] : null;
if (pidIdx !== -1 && (!pidArg || pidArg.startsWith("--"))) {
  console.error("--pids needs a comma-separated productId list");
  process.exit(2);
}
const ONLY = pidArg ? new Set(pidArg.split(",")) : null;
// Force a whole-node scan on a commit tick. The scheduler never passes it; it
// exists so a person can prove, in one command, that the incremental path is
// not hiding work from them — and so the before/after byte figures in the PR
// could be measured against the SAME code.
const FULL = flags.includes("--full");

const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
admin.initializeApp({
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app",
});
const db = admin.database();

// Confirmed = what the reconciler last verified against Shopify. A node that
// never reached state "live" is confirmed off — nothing is on the storefront.
const confirmedOn = (node) => node?.state === "live" && node?.liveState === "on";

// ── What this run cost, in bytes ─────────────────────────────────────────────
// Approximate (serialized JSON length, not wire bytes: RTDB REST does not gzip
// and the SDK framing is small, so it is within a few percent) and reported on
// every commit run. A loop that was 45–79% of the whole database's traffic gets
// to say out loud what it spends.
let rtdbBytes = 0;
const meter = (label, val) => {
  const n = val == null ? 4 : JSON.stringify(val).length;
  rtdbBytes += n;
  if (n >= 100_000) console.log(`  rtdb: ${label} — ${n.toLocaleString()} B`);
};

// Location keys for the inventory read, memoised for the life of the process.
const stockLocationKeys = makeStockLocationResolver(admin.app(), { meter });

// ── Worklist: every node whose intent differs from its confirmed state ───────
// A DRY RUN always reads everything: it is a person asking "what is outstanding
// across the whole shop?", and answering that from a narrow window would
// be a lie. Only the scheduled commit tick reads incrementally.
// THE SERVER'S CLOCK, NOT THIS MACHINE'S — and the whole saving depends on it.
// The watermark is compared against `updatedAt`, and every writer of that field
// stamps it with serverNowMs(): the page through src/utils/serverTime.js, the
// scripts through publishNode.mjs, whose own comment says why ("a skewed clock
// on the Mac mini writes a value the rule would have refused"). So the codebase
// already treats this machine's clock as untrustworthy — and an incremental
// window built from `Date.now()` was the one comparison that ignored the
// correction, putting the bound and the values in DIFFERENT CLOCK DOMAINS.
//
// A mini running more than WATERMARK_OVERLAP_MS ahead of the database would
// have produced an empty window on every tick: nothing older than the bound
// exists, so every publish and unpublish press would wait for the next FULL
// scan — 30 minutes by day, 3 hours overnight — instead of two minutes. Silent,
// because an empty window is indistinguishable from a quiet shop.
//
// The overlap covers what remains on the WRITING side — see
// WATERMARK_OVERLAP_MS, which is an hour and is a SKEW allowance, not the
// jitter allowance an earlier version of this paragraph described. It covers
// the gap between a browser's stamp and
// the write landing. It cannot cover a clock domain, and reading it as if it
// could was the mistake. planScan takes the same corrected clock, so the
// "watermark ahead of the clock" guard and the cadence compare like with like.
// One cached read of .info/serverTimeOffset per process; it degrades to
// Date.now() if that fails, which is exactly today's behaviour.
const runStartedAt = await serverNowMs(db);

// ── CONCRETE: AN UNMARKED PRODUCT COMES OFF THE CONCRETE STORE ──────────────
// Unmarking in Product Admin writes desiredState "off" for products the page
// KNEW were live; this is the backstop for any it did not (its live read
// refused before the rules were pasted, a script, a console edit). Every
// Concrete product live and wanted ON whose /products record is no longer
// listOnConcrete gets its intent set to off; the normal off path below
// unpublishes it. Marathon never runs this.
if (!IS_MARATHON && COMMIT) {
  try {
    const live = (await db.ref(PUBLISH_PATH).orderByChild("state").equalTo("live").get()).val() || {};
    for (const [pid, node] of Object.entries(live)) {
      if (node?.desiredState === "off") continue;
      const [cp, legacy] = await Promise.all([
        db.ref(`products/${pid}/concreteProduct`).get(),
        db.ref(`products/${pid}/listOnConcrete`).get(),
      ]);
      if (isConcreteProduct({ concreteProduct: cp.val() ?? undefined, listOnConcrete: legacy.val() })) continue;
      await db.ref(`${PUBLISH_PATH}/${pid}`).update({ desiredState: "off", updatedAt: await serverNowMs(db), updatedBy: UPDATED_BY });
      console.log(`  concrete: ${pid} is no longer marked for Concrete — switching its Concrete listing off`);
    }
  } catch (e) {
    console.error(`  ⚠ concrete: unmarked-product check failed (${String(e?.message || e)}) — next tick retries`);
  }
}
// ── MARATHON: A CONCRETE-ONLY PRODUCT COMES OFF MARATHON (Junid, 20 Nov) ────
// concreteProduct = sold on the Concrete website only. Any such product still
// live on marathonclub.co.za gets its Marathon intent set to off (with the
// "concrete_only" off record); the normal off path below unpublishes it in
// this same tick — the write bumps updatedAt, which the incremental scan reads.
// Found through the small /settings/concreteOnlyIndex, never a /products scan.
if (IS_MARATHON && COMMIT) {
  try {
    const r = await enforceConcreteOnlyOnMarathon(db, { nowMs: () => serverNowMs(db), actor: UPDATED_BY, commit: true, log: (m) => console.log(m) });
    for (const s of r.skipped) console.error(`  ⚠ concrete-only: ${s.pid} — ${s.why}`);
  } catch (e) {
    console.error(`  ⚠ marathon: concrete-only check failed (${String(e?.message || e)}) — next tick retries`);
  }
}
const scanState = COMMIT ? await readReconcileState(db, { meter }) : null;
const scan = COMMIT && !ONLY
  ? planScan({ state: scanState, nowMs: runStartedAt, force: FULL })
  : { mode: "full", since: null, why: ONLY ? "--pids" : "dry run" };
const retryPids = Object.keys(scanState?.retry || {});
const readWholeNode = async () => {
  const v = await readAllPublishNodes(db);
  meter(`${PUBLISH_PATH} (whole node)`, v);
  return v;
};
let scanMode = scan.mode;
let scanWhy = scan.why;
let all;
// Retry pids whose individual read failed this tick. They were NOT evaluated,
// so they must not be counted as attempted below — otherwise a transient blip
// would quietly drop a product from the retry set and it would never be tried
// again.
const unreadable = new Set();
if (scanMode === "incremental") {
  try {
    all = await readChangedPublishNodes(db, {
      since: scan.since, retryPids, meter,
      onUnreadable: (pid, e) => {
        unreadable.add(pid);
        console.error(`  ⚠ could not read retry pid ${pid} (${String(e?.message || e)}) — kept for the next tick`);
      },
    });
  } catch (e) {
    // The index is not optional to RTDB: an unindexed orderByChild is REFUSED,
    // not silently sorted. Falling back to the whole-node read keeps this tick
    // correct at exactly the price it used to pay — and says so, every tick,
    // until somebody pastes the index.
    if (!isMissingIndexError(e, "updatedAt")) throw e;
    console.error('  ⚠ /shopify_publish has no ".indexOn": "updatedAt" — this tick fell back to reading the WHOLE node ' +
      "(~2 MB, the old cost). Paste the index from docs/SHOPIFY-SYNC.md §9.1 to make it cheap; nothing else needs changing.");
    scanMode = "full";
    scanWhy = "no updatedAt index — fell back";
    all = await readWholeNode();
  }
} else {
  all = await readWholeNode();
}
if (COMMIT) {
  console.log(`scan: ${scanMode} (${scanWhy})` +
    (scanMode === "incremental" ? ` · ${Object.keys(all).length} node(s) in window, ${retryPids.length} retry` : ""));
}
const worklist = [];
const skippedLegacy = [];
for (const [pid, node] of Object.entries(all)) {
  if (ONLY && !ONLY.has(pid)) continue;
  if (["none", "nominated", "draft"].includes(node?.state)) {
    skippedLegacy.push({ pid, state: node.state });
    continue;
  }
  const want = node?.desiredState;
  if (want !== "on" && want !== "off") continue; // no intent expressed
  if ((want === "on") === confirmedOn(node)) continue; // already there
  worklist.push({ pid, node, want });
}
for (const s of skippedLegacy) {
  console.error(`  ⚠ ${s.pid}: pre-migration state "${s.state}" — run migrate-live-state.mjs first, skipped`);
}
console.log(`nodes with unapplied intent: ${worklist.length}`);
// A DRY RUN with nothing to do is genuinely nothing to do. A COMMIT run is not:
// the search-index sweep at the end of this file is what repairs a stale index,
// and an idle shop is exactly when drift accumulates unnoticed. Exiting here on
// a commit tick is how the index got 173 products behind in the first place.
if (!worklist.length && !COMMIT) { console.log("nothing to do."); process.exit(0); }

// ── Dry run: the table of what WOULD happen, from RTDB alone ─────────────────
// (No Shopify credentials touched: the action column needs only the ID map.)
if (!COMMIT) {
  // The recorded collection ids, so the table can distinguish "maps to X" from
  // "maps to X, which does not exist on the shop yet".
  const dryRunGids = await collectionGidsByKey(db);
  console.log("\npid              action            collection        title / note");
  for (const { pid, node, want } of worklist) {
    assertSafeSegment(pid, "productId");
    const mapNode = (await db.ref(`${SYNC_PATH}/${pid}`).get()).val();
    // The dry run is a PREVIEW, so it must say REFUSE where the commit run
    // would refuse. Showing "CREATE+PUBLISH" for a product the ON path rejects
    // outright would preview the opposite of what happens.
    const dryProduct = want === "on" ? (await db.ref(`products/${pid}`).get()).val() : null;
    let action;
    if (want === "off") action = "UNPUBLISH";
    else if (isPriceRecord(dryProduct)) action = "REFUSE (not merchandise)";
    else if (mapNode?.shopifyProductId && Number(node.relistKeep) > 0 && runStartedAt - Number(node.relistKeep) < RELIST_KEEP_TTL_MS &&
             node.relistGid === mapNode.shopifyProductId) action = "RELIST AS IT IS";
    else action = mapNode?.shopifyProductId ? "PUBLISH" : "CREATE+PUBLISH";
    const title = action === "RELIST AS IT IS" ? "(Shopify's own title, untouched)" : node.cleanName || "(lexicon at apply time)";
    // The collection is resolvable from RTDB alone, so the dry run shows it —
    // including the "none" answers, which are the ones worth seeing BEFORE a
    // publish rather than in the run log after it.
    // An UNPUBLISH also fires collection LEAVES on the commit run — the dry run
    // is meant to be a complete preview, so it says so instead of showing "—".
    let collection = want === "off" ? "leaves collections" : "—";
    if (want === "on") {
      const r = resolveCollection(dryProduct);
      // "mapped but no recorded id" is a NO-COLLECTION outcome too — the map
      // names a collection that has never been created. Showing its title here
      // would promise a home the publish cannot deliver, which is exactly the
      // answer the dry run exists to surface.
      if (r.status !== "mapped") collection = `⚠ ${r.status}`;
      else if (!dryRunGids[r.collectionKey]) collection = "⚠ no id yet";
      else collection = COLLECTION_BY_KEY.get(r.collectionKey).title;
    }
    console.log(`${pid.padEnd(16)} ${action.padEnd(17)} ${collection.padEnd(17)} "${title}"`);
  }
  console.log(`\ndry run — nothing written, Shopify untouched. Re-run with --commit to apply (cap ${MAX_APPLY}/run).`);
  process.exit(0);
}

// Answered per pid (one small read each), never from a whole-node read.
// LISTED, not merely on: see isListedOnShopify.
const listed = async (pid) => {
  assertSafeSegment(pid, "productId");
  return isListedOnShopify((await db.ref(`${PUBLISH_PATH}/${pid}`).get()).val());
};

// ── THE MOVEMENT LEDGER — every product that moved, every tick ──────────────
// movementSync.mjs: reads /stock_movements from a stored cursor (a ts range
// query — never the whole ledger) and pushes exactly the products that moved.
// It needs no Cloud Function to have fired, which is what makes it the path
// the watchdog measures: a pass with zero failures stamps
// /shopify_inventory_health/lastPassAt, and shopifyInventoryHealthScan
// (functions/index.js) emails Junid when that goes stale in trading hours.
// The cursor only moves past products that were pushed.
//
// It runs FIRST in the tick, before any publish is applied: a batch of
// publishes can take many minutes, and the watchdog's 15-minute clock must
// measure whether stock is reaching Shopify, not how long a publish took.
if (!ONLY) try {
  const passStartedAt = await serverNowMs(db);
  // Resolved on first use, so a tick on which nothing moved mints no Shopify
  // token and reads no /locations.
  let locIdForPass = null;
  let locNamesForPass = null;
  const mv = await sweepMovements(db, {
    commit: true,
    nowMs: passStartedAt,
    isListed: listed,
    push: async (pid) => {
      locIdForPass ??= await requireSingleLocation(graphql);
      locNamesForPass ??= await inventoryLocationNames(db);
      return syncInventoryProduct(db, graphql, pid, { commit: true, locationId: locIdForPass, locNames: locNamesForPass });
    },
    log: (line) => console.error(line),
    meter,
  });
  if (mv.products || mv.failed) {
    console.log(`\nmovements: ${mv.rows} row(s) in window · ${mv.products} product(s) moved · ${mv.pushed} corrected on Shopify` +
      (mv.notListed ? ` · ${mv.notListed} not listed` : "") +
      (mv.failed ? ` · ${mv.failed} FAILED (kept, the cursor waits for them)` : "") +
      (mv.deferred ? ` · ${mv.deferred} deferred to the next tick` : "") +
      (mv.permanent.length ? ` · ${mv.permanent.length} cannot be pushed (see ‼)` : ""));
    for (const r of mv.results) {
      if (r?.trackingFixed) console.log(`  ✓ ${r.pid}: inventory tracking switched ON for ${r.trackingFixed} variant(s) that Shopify was not limiting`);
    }
    for (const p of mv.permanent) console.error(`  ‼ inventory ${p.pid}: ${p.why} — not retried; the nightly sweep reports it`);
  }
  // The heartbeat: written by a pass with no RETRYABLE failure left holding
  // the cursor. Deferred work (past the per-tick cap) still stamps it — that
  // work is scheduled, not stuck — and so do permanent answers, which no tick
  // can change and which are reported above instead.
  if (!mv.failed) {
    await db.ref(HEALTH_PATH).update({
      lastPassAt: await serverNowMs(db),
      // `abandoned`: products that failed for 6 h and stopped holding the
      // cursor. The watchdog emails Junid about them — they are not reaching
      // Shopify, and only the nightly sweep is left to correct them.
      lastPass: { rows: mv.rows, products: mv.products, pushed: mv.pushed, deferred: mv.deferred, cursorMs: mv.cursorMs, abandoned: mv.abandoned.length ? mv.abandoned : null },
    });
  }
} catch (e) {
  console.error(`  ⚠ movement sync failed (${String(e?.message || e)}) — the cursor is unchanged, the next tick retries`);
}

// Does Shopify agree this product is gone? Asked ONLY to decide whether a
// userErrors refusal is a permanent "it was deleted" or a transient failure to
// be retried. A query that itself fails answers "not gone" — the safe answer,
// because it leaves the intent standing.
async function productIsAbsent(gid) {
  try {
    const q = await graphql(`query ($id: ID!) { product(id: $id) { id } }`, { id: gid });
    return q?.product == null;
  } catch {
    return false;
  }
}

// ── Commit path ──────────────────────────────────────────────────────────────
if (!worklist.length) console.log("no intents to apply — running the search-index sweep only.");
// Previously failed products go last, so a slow repeat failure cannot use up the
// time budget every tick and block the rest. Sorted in place, BEFORE the cap:
// the bookkeeping at the end reads `capped` as the front of `worklist`.
failedLast(worklist, retryPids);
let capped = worklist;
if (worklist.length > MAX_APPLY) {
  console.error(`⚠ ${worklist.length} intents — applying the first ${MAX_APPLY} only (hard cap; re-run for the rest)`);
  capped = worklist.slice(0, MAX_APPLY);
}

// The Online Store publication id — resolved once. Every publish/unpublish in
// this script addresses ONLY this sales channel.
// Matched on the stable `online_store` CHANNEL HANDLE (collections.mjs owns the
// one lookup): the catalog title is auto-generated and localisable, so a title
// match could silently resolve nothing and publish to no channel.
//
// STRICT, like the sweep. I first reasoned that a wrong publication here would
// "just fail to publish" — it would not. This script publishes to that id and
// then writes confirmLiveState "on", so a wrong guess records a product as LIVE
// while it sits on no channel, and the intent is consumed so the worklist never
// revisits it. Refusing to guess is much cheaper than a durable false "live".
// ONLY when there is something to apply. This tick may exist purely to run the
// search-index sweep, and the sweep touches neither the publication nor the
// collection map. Resolving them anyway would spend a Shopify API call and an
// RTDB read on every idle tick — 720 a day on the mini's two-minute schedule —
// for values nothing reads. (Review finding, 2026-08-17.)
let online;
let collectionGids = {};
let managedGids = [];
if (worklist.length) {
  try {
    online = { id: await requireOnlineStorePublication(graphql, { strict: true }) };
  } catch (e) {
    console.error(String(e?.message || e));
    process.exit(1);
  }

  // The collection gids, read ONCE. An empty map is not fatal: publishing must
  // still work on a shop where ensure-collections.mjs has never run — the
  // products just land in no collection, and the warning below says so on every
  // single product rather than once, because a storefront with no navigation is
  // exactly the failure this work exists to fix.
  collectionGids = await collectionGidsByKey(db);
  managedGids = manualGidsFrom(collectionGids);
  if (!managedGids.length) {
    console.error("  ⚠ no storefront collections recorded at /shopify_sync/_collections — run `node scripts/shopify/ensure-collections.mjs --commit` first, or every product published here lands in no collection");
  }
}

// ── ONE search-index document builder, shared by the hook and the sweep ──────
// Both must write byte-identical documents: two builders would drift, and a
// drifted index is one where a product's searchability depends on which code
// path last touched it. Returns null when the product cannot be indexed (no
// mapping, gone from the shop) — the caller counts that, it is not a throw.
const buildSearchDocFor = async (pid) => {
  const map = (await db.ref(`${SYNC_PATH}/${pid}`).get()).val();
  const gid = map?.shopifyProductId;
  if (!gid) return null;
  const rec = (await db.ref(`products/${pid}`).get()).val();
  if (!rec) return null;
  // NOT MERCHANDISE. Structurally unreachable — the ON path refuses a price
  // record long before it could be confirmed live — but the SWEEP builds from
  // whatever /shopify_publish claims is live, and a node written before that
  // refusal shipped (or by hand in the console) would walk straight past it.
  // An index is a second publication; it gets the same gate.
  if (isPriceRecord(rec)) return null;
  const idx = await graphql(
    `query ($id: ID!) {
      product(id: $id) {
        id handle title
        featuredMedia { preview { image { url(transform: { maxWidth: 600, maxHeight: 800 }) } } }
        priceRangeV2 { minVariantPrice { amount currencyCode } }
        variants(first: 100) { nodes { title availableForSale } }
      }
    }`,
    { id: gid }
  );
  if (!idx.product) return null;
  const r = resolveCollection(rec);
  return {
    product: rec,
    shopifyProduct: idx.product,
    collection: r.status === "mapped" ? COLLECTION_BY_KEY.get(r.collectionKey)?.handle ?? null : null,
    // The identity is read from its OWN node, never from rec.name — that is the
    // whole reason the node exists (src/utils/searchIdentity.js).
    identity: (await db.ref(`${SEARCH_IDENTITY_PATH}/${pid}`).get()).val(),
  };
};

const results = [];
// Best-effort channel unpublish for fail-safe paths: a refusal or cancel on a
// product that has somehow drifted to publicly-visible must take it down
// BEFORE the intent is consumed. Idempotent — unpublishing an unpublished
// product is a no-op. userErrors are the normal Shopify failure channel, so
// they warn just like a thrown error would.
// RETURNS WHETHER IT ACTUALLY WORKED. It used to swallow both exceptions and
// userErrors and tell the caller nothing — which was survivable while nothing
// depended on the answer, and stopped being survivable the moment markBlocked
// started recording `liveState: "off"` on the strength of it. A throttled or
// denied unpublish would then have the app stating, durably, that a product
// nobody can take down is off the shop. False is the honest answer, and the
// caller leaves the field alone.
const failSafeUnpublish = async (gid) => {
  if (!gid) return false;
  try {
    const res = await graphql(
      `mutation ($id: ID!, $input: [PublicationInput!]!) {
        publishableUnpublish(id: $id, input: $input) { userErrors { field message } }
      }`,
      { id: gid, input: [{ publicationId: online.id }] },
      { mutation: true }
    );
    const errs = res.publishableUnpublish.userErrors;
    if (errs?.length) {
      console.error(`  ⚠ fail-safe unpublish userErrors: ${JSON.stringify(errs)} — check ${gid} in admin`);
      return false;
    }
    console.log("  fail-safe: unpublished from the Online Store channel");
    return true;
  } catch (e) {
    console.error(`  ⚠ fail-safe unpublish failed (${String(e?.message || e)}) — check ${gid} in admin`);
    return false;
  }
};
// `tookDown` — this refusal ran failSafeUnpublish first, so it has PROVED the
// product is off the sales channel and markBlocked can record liveState "off".
// A refusal that never published leaves the field alone: it has learned nothing
// new about the channel and guessing would be a second lie beside the first.
// The exact owner of a handle, or null. Direct lookup by identifier — exact by
// construction and NOT behind the search index, so an orphan from a run that
// crashed seconds ago still shows. The search fallback is weaker (index lag)
// and is still filtered to the exact handle.
const probeHandleOwner = async (handle) => {
  try {
    const byId = await graphql(
      `query ($h: String!) { productByIdentifier(identifier: { handle: $h }) { id title handle } }`,
      { h: handle }
    );
    return byId.productByIdentifier || null;
  } catch {
    console.error("  ⚠ productByIdentifier unavailable — falling back to search-index handle probe");
    const hit = await graphql(
      `query ($q: String!) { products(first: 25, query: $q) { nodes { id title handle } } }`,
      { q: `handle:'${handle}'` }
    );
    return hit.products.nodes.find((n) => n.handle === handle) || null;
  }
};

const refuse = async (pid, why, { tookDown = false, blockedHandle = null } = {}) => {
  console.error(`  🛑 ${pid} REFUSED: ${why}`);
  await markBlocked(db, pid, why, UPDATED_BY, { wasTakenDown: tookDown, blockedHandle });
  // A refusal is a take-down: every refusal path either never published or
  // called failSafeUnpublish first. Whatever the reason, this product is not on
  // the storefront, so it must not be answering searches with a link to it.
  // No-ops when it was never indexed, which is the common case.
  await unindexProduct(db, pid, "blocked");
  // `blocked: true` marks this as a REFUSAL rather than a failure, and the
  // retry set must not carry it — markBlocked has already consumed
  // `desiredState`, so this record cannot re-enter the worklist and retrying it
  // every two minutes would achieve nothing. Worse, refusals share one
  // timestamp and the retry trim keeps the NEWEST, so a burst of them (the cap
  // is 25, the retry set holds 50) would evict standing failures that do need
  // the per-tick retry — the same eviction that was fixed for cap-deferred work
  // and left open here.
  results.push({ pid, ok: false, blocked: true, why: `blocked: ${why}` });
};

// Which storefront collection this record belongs in — and it SAYS SO, loudly,
// when the answer is "none". A category with no mapping is a warning in the run
// log, never a silent skip and never a refusal: the product still goes live and
// is still reachable through the New In smart collection and its own URL. It
// just has no heading in the navigation until collectionMap.mjs gains a row.
const desiredCollectionFor = (pid, product) => {
  const r = resolveCollection(product);
  if (r.status !== "mapped") {
    console.error(`  ⚠⚠ ${pid}: ${r.status.toUpperCase()} CATEGORY — ${r.reason}`);
    console.error(`     going live in NO collection; reachable via New In and its direct URL only`);
    return null;
  }
  const gid = collectionGids[r.collectionKey] ?? null;
  if (!gid) {
    console.error(`  ⚠⚠ ${pid}: category "${r.key}" maps to collection "${r.collectionKey}", but no id is recorded at /shopify_sync/_collections — run ensure-collections.mjs --commit; going live in NO collection`);
    return null;
  }
  console.log(`  collection: "${COLLECTION_BY_KEY.get(r.collectionKey).title}" (from ${r.key})`);
  return gid;
};

const applyStartedMs = Date.now();
for (const [done, { pid, want }] of capped.entries()) {
  // A `--pids` run is a person asking for exactly those products: no budget.
  if (!ONLY && applyBudgetSpent({ done, startedMs: applyStartedMs, nowMs: Date.now() })) {
    console.log(`\n⏱ publish time budget used after ${done} product(s) — ${capped.length - done} left for the next tick, so website orders are polled first`);
    // Everything downstream reads `capped` as "what this run attempted".
    capped = capped.slice(0, done);
    break;
  }
  assertSafeSegment(pid, "productId");
  console.log(`\n▶ ${pid} → ${want.toUpperCase()}`);
  // CONTAINMENT STATE FOR THE OUTER CATCH. `gid` is scoped inside the try, so
  // a throw AFTER publishablePublish succeeded — a network timeout on the
  // status update, an RTDB blip on the confirm — used to leave a product
  // publicly ACTIVE with nothing but a line in the report (Codex review,
  // 2026-08-28). These two carry the facts the catch needs.
  let publicGid = null;   // set only once the product is actually on the channel
  try {
    // Re-read at the last moment — the page may have flipped the switch back
    // (or a publish may have been cancelled) since the worklist was read.
    const fresh = (await db.ref(`${PUBLISH_PATH}/${pid}`).get()).val();
    if (fresh?.desiredState !== want || (want === "on") === confirmedOn(fresh)) {
      results.push({ pid, ok: true, note: "intent changed since the run started — skipped" });
      continue;
    }
    const mapNode = (await db.ref(`${SYNC_PATH}/${pid}`).get()).val();

    if (want === "off") {
      // Channel unpublish ONLY. Status, handle, media, ID map all survive.
      if (!mapNode?.shopifyProductId) {
        // Nothing of ours exists on Shopify — "off" is already the truth,
        // and any admin link from an earlier life points at nothing.
        console.log("  no /shopify_sync mapping — nothing on Shopify to unpublish");
        await confirmLiveState(db, pid, "off", UPDATED_BY, {
          clearAdminUrl: true,
          offReason: "no_shopify_product",
          offDetail: "confirmed off because there is no Shopify product mapped to this record",
        });
        await unindexProduct(db, pid, "off");
        results.push({ pid, ok: true, note: "confirmed off (no Shopify product)" });
        continue;
      }
      const res = await graphql(
        `mutation ($id: ID!, $input: [PublicationInput!]!) {
          publishableUnpublish(id: $id, input: $input) { userErrors { field message } }
        }`,
        { id: mapNode.shopifyProductId, input: [{ publicationId: online.id }] },
        { mutation: true }
      );
      const errs = res.publishableUnpublish.userErrors;
      if (errs?.length) {
        // ── THE PRODUCT MAY SIMPLY BE GONE ──────────────────────────────────
        // "Resource does not exist" against the product id means the listing
        // was deleted in the Shopify admin. Retrying that forever is what the
        // old code did: five records refused this way on 30 Aug 2026 and were
        // still being retried 1,367 ticks later — every two minutes, day and
        // night, five futile GraphQL mutations a tick, and every tick counted
        // as a working tick so nothing downstream could ever back off.
        //
        // "Off" is already the truth for a product that does not exist, so
        // confirm it — but only after ASKING SHOPIFY, never by pattern-matching
        // the error text alone. If the product really is absent the stale ID
        // map is removed too (with its claim), because a map pointing at a
        // deleted product makes the record impossible to publish again.
        const gone = await productIsAbsent(mapNode.shopifyProductId);
        if (!gone) {
          results.push({ pid, ok: false, why: `publishableUnpublish userErrors: ${JSON.stringify(errs)}` });
          continue;
        }
        console.log(`  ${mapNode.shopifyProductId} no longer exists on Shopify — clearing the stale ID map and confirming off`);
        // MAPPING FIRST, CLAIM SECOND, and the order is load-bearing.
        //
        // The claim index exists to guarantee one Shopify product is mapped by
        // at most one record. Freeing the claim before removing the mapping
        // opens a window — a `changed` verdict, a thrown error, a kill -9
        // between the two lines — in which the record still names the gid while
        // nothing protects it, so a second record can claim and map the same
        // product. That is the one invariant the index provides, given away for
        // nothing. The other order leaks at worst a claim with no mapping,
        // which blocks a gid that no longer exists and says so in the log.
        //
        // RE-READ BEFORE DELETING. `mapNode` was read earlier in this tick and
        // the Shopify round trip above takes time, so what is proved absent is
        // the product this record mapped THEN. If the record has since been
        // re-adopted onto a live product — round-trip.mjs and adopt.mjs both do
        // that by hand, outside this loop's single-flight lock — removing the
        // node here would delete a good, fresh mapping on the strength of a
        // deletion check performed against a different product.
        // ONE operation, whose verdict comes from the committed snapshot —
        // never from `committed` alone and never from a flag set inside a
        // callback RTDB may invoke more than once. See removeMappingIfUnchanged.
        const outcome = await removeMappingIfUnchanged(db, pid, mapNode.shopifyProductId);
        if (outcome !== "removed") {
          // Say WHICH of the three it was. They send a reader to three different
          // places, and an earlier version printed the "re-mapped" line for all
          // of them — which would have someone hunting for an adoption that
          // never happened.
          // EXHAUSTIVE, not defaulted. A `|| <contended text>` fallback would
          // silently label any future fifth verdict "the removal did not
          // commit" — a specific, wrong claim about the state of the database,
          // which is worse than admitting the verdict is unrecognised.
          const WHY = {
            changed: `no longer maps ${mapNode.shopifyProductId} — it was re-mapped while Shopify was being asked about it; nothing removed`,
            absent: `had its whole ID map cleared while Shopify was being asked about it — nothing removed, and NOT confirmed off: a record with no mapping is settled by the no-mapping branch on the next tick, which re-reads and so can see whether it has since been re-adopted`,
            contended: `still maps ${mapNode.shopifyProductId} but the removal did not commit — nothing removed, retrying next tick`,
          };
          const why = WHY[outcome] || `could not have its stale mapping removed (unrecognised verdict ${JSON.stringify(outcome)}) — nothing removed, and NOT confirmed off`;
          console.log(`  ${pid} ${why}`);
          results.push({ pid, ok: false, why: `${why} (will re-evaluate next tick)` });
          continue;
        }
        // Only now is the gid unreferenced, so the claim can go. Releases only
        // if the index still names THIS record; a drifted entry naming someone
        // else is left alone rather than freed under them. A release that does
        // not land leaves a claim on a gid whose Shopify product is deleted —
        // harmless to the storefront, but it would block a future re-use of
        // that gid, so it is named in the log rather than swallowed.
        // ONE warning, not two. releaseClaim no longer aborts, so a resolved
        // `committed: false` — the "contended" verdict — is unreachable by
        // construction: the SDK resolves that way only when the callback
        // returned `undefined`, and rejects on max-retry, permission and
        // disconnect instead. The REAL failure here is a throw. An earlier
        // shape guarded both and printed both messages for the single failure
        // that can actually happen.
        try {
          const released = await releaseClaim(db, pid, mapNode.shopifyProductId);
          if (released === "contended") throw new Error("the release did not commit");
        } catch (e) {
          console.error(`  ⚠ could not release the claim on ${mapNode.shopifyProductId} for ${pid} (${String(e?.message || e)}) — that claim key is stranded; clear it by hand if that gid is ever re-used`);
        }
        await confirmLiveState(db, pid, "off", UPDATED_BY, {
          clearAdminUrl: true,
          offReason: "no_shopify_product",
          offDetail: "the Shopify product this record mapped to no longer exists — confirmed off and the stale mapping removed",
        });
        await unindexProduct(db, pid, "off");
        results.push({ pid, ok: true, note: "confirmed off (the mapped Shopify product had been deleted)" });
        continue;
      }
      // Off the shelf means out of the aisles: the product LEAVES every managed
      // collection. It is not archived, not deleted, and its ID map survives —
      // switching it back on re-joins it from the map. A collection built by
      // hand in the admin is not ours and is left alone (planCollectionMembership).
      let leftNote = "";
      try {
        const { collections } = await readProductCollections(graphql, mapNode.shopifyProductId, online.id);
        const plan = planCollectionMembership(collections, null, managedGids);
        if (plan.leave.length) {
          await applyCollectionMembership(graphql, mapNode.shopifyProductId, plan);
          leftNote = `, left ${plan.leave.length} collection(s)`;
        }
      } catch (e) {
        // The unpublish already succeeded, so the product is invisible to
        // customers — a collection-membership failure must not turn a
        // successful take-down into a refusal. Warn and confirm off; the next
        // run re-plans from Shopify's current state.
        console.error(`  ⚠ ${pid}: unpublished, but leaving its collections failed (${String(e?.message || e)}) — re-run to clear the membership`);
        leftNote = ", collection membership NOT cleared (see the warning above)";
      }
      // The reason the PAGE recorded when the switch was flipped is already on
      // the node (lastOff, written by setDesiredState). This confirm must not
      // overwrite it with a duller one — an "off_to_rename" that becomes
      // "switched off" here is exactly the information loss this audit exists
      // to stop. So the page's record wins; only an intent with no record
      // (a script, a console edit) gets the generic one.
      await confirmLiveState(db, pid, "off", UPDATED_BY, {
        gid: mapNode.shopifyProductId,
        // KEEP the page's own record only while it is NEWER than the last time
        // this product went live. An August "off_to_rename" on a product that
        // has been republished since describes a DIFFERENT off; keeping it here
        // would date this week's take-down to August and hide whichever path
        // actually authored the intent (spec review, 2026-08-28).
        ...(fresh?.lastOff && Number(fresh.lastOff.at) >= (Number(fresh.liveAt) || 0)
          ? { offReason: KEEP_EXISTING_OFF_REASON }
          : { offReason: "switched_off",
              offDetail: "an off intent was applied — unpublished from the Online Store channel" }),
      });
      // Off the storefront means out of search. A result that leads to an
      // unpublished product is worse than no result, so the document is
      // REMOVED rather than flagged.
      await unindexProduct(db, pid, "off");
      results.push({ pid, ok: true, note: `unpublished from the Online Store channel${leftNote}` });
      continue;
    }

    // ── Turning ON ───────────────────────────────────────────────────────────
    const product = (await db.ref(`products/${pid}`).get()).val();
    if (!product) { await refuse(pid, "no /products record"); continue; }
    if (product.mergedInto) { await refuse(pid, `record merged into ${product.mergedInto} — publish the survivor`); continue; }
    // A price that looks wrong WAITS, it is not refused (a refusal needs a person to publish again): the intent stays,
    // the product is looked at again every tick and goes live by itself once the price is fixed.
    const wrongPrice = await readPriceLooksWrong(async (p) => (await db.ref(p).get()).val(), pid, product);
    if (wrongPrice) { console.error(`  ⏸ ${pid} WAITS: ${wrongPrice}`); results.push({ pid, ok: false, waiting: true, why: wrongPrice }); continue; }
    // CONCRETE: only a product Junid marked listOnConcrete may go on the
    // Concrete store. Checked here, at apply time, for the same reason as the
    // price-record refusal below — an intent written any other way must not
    // reach the storefront.
    if (!IS_MARATHON && !isConcreteProduct(product)) { await refuse(pid, "not marked Concrete — switch it on in the Concrete Products card"); continue; }
    // MARATHON: a Concrete-only product never goes on marathonclub.co.za
    // (Junid, 20 Nov 2026). It publishes through the Concrete tab only.
    if (IS_MARATHON && isConcreteProduct(product)) { await refuse(pid, "Concrete-only — it sells on the Concrete website only; publish it from the Concrete tab"); continue; }
    // …and brand-checked. A product marked from the upload form (staff) waits
    // in Product Admin → Brand Check; until Junid or an admin confirms it, it
    // cannot go on Concrete (PayFast branded-goods rule — a human looks first).
    if (!IS_MARATHON && needsBrandCheck(product, pid)) { await refuse(pid, "waiting for a brand check — tap Confirm on its row in the Concrete Products card (Junid/admin), then publish again"); continue; }
    // CONCRETE HOUSE STYLE: an APPROVED studio photo is the Concrete listing's
    // primary photo. Approving in the app writes it into this node's media
    // list when the node already exists; a product approved BEFORE its first
    // publish has no list yet, so the approved image is put first here, in
    // memory only, with the record's own photos after it. Never on Marathon.
    let houseStylePhotos = null;
    if (!IS_MARATHON && fresh && !fresh.photos && !fresh.media) {
      try {
        const hs = (await db.ref(`concrete_house_style/${pid}`).get()).val();
        if (hs?.status === "approved" && typeof hs.url === "string" && hs.url) {
          const recordPhotos = [product.photoUrl, ...(Array.isArray(product.gallery) ? product.gallery : [])].filter((u) => typeof u === "string" && u && u !== hs.url);
          fresh.photos = [hs.url, ...recordPhotos];
          houseStylePhotos = fresh.photos;
        }
      } catch (e) {
        console.error(`  ⚠ ${pid}: house-style photo unreadable (${String(e?.message || e)}) — publishing the record's photos`);
      }
    }
    // NOT MERCHANDISE. This is the enforcement point, not the UI: the page's
    // filter stops a price record being nominated, but an intent written
    // before that filter shipped — or by a script, or by hand in the console —
    // would otherwise sail straight through to the storefront. Deliberately
    // ahead of every other check so a price record can never reach a Shopify
    // call, and refuse() (not a silent skip) so it lands visibly in the run log
    // and on the node as blockedReason.
    //
    // NOTE THE POSITION: this sits inside the "turning ON" half, AFTER the
    // `want === "off"` branch has already `continue`d. That is on purpose and
    // is the recovery path — a price record somehow already live must still be
    // TAKE-DOWN-ABLE. Setting its intent to "off" runs the normal unpublish and
    // collection teardown; only going ON is refused. Refusing both would strand
    // a live one with no way down, which is the opposite of a safe gate.
    if (isPriceRecord(product)) {
      await refuse(pid, "internal price-carrier record, not merchandise — never publishable");
      continue;
    }
    if (!CONDITIONS.includes(fresh.condition)) { await refuse(pid, "condition unset — a product cannot go live without one"); continue; }

    // ── RELIST AS IT IS (relist-in-stock.mjs, Junid 25 Oct 2026) ─────────────
    // A product already on Shopify, switched off, put back on the Online Store
    // EXACTLY as it is there: no productUpdate of title, handle, description,
    // tags or SEO, and no media sync — "never change titles, descriptions or
    // variant IDs", and the catalogue's images stay frozen. Everything that
    // makes a listing SAFE still runs: the variant read-back (a size with no
    // variant refuses), tracking, the canonical compliance validator against
    // what Shopify holds, inventory from the current cells, collections, and
    // the publish itself. One-shot: confirmLiveState and markBlocked clear the
    // flag, so the next ordinary publish of this product is ordinary.
    // Honoured only for the Shopify product the relist was PLANNED against
    // (the census reads that gid; an adoption since re-pointed the map →
    // refuse rather than relist something nobody checked), and only for a
    // day: a flag nothing consumed must never shape a later ordinary publish.
    const relistAsIs = Number(fresh.relistKeep) > 0 && !!mapNode?.shopifyProductId &&
      runStartedAt - Number(fresh.relistKeep) < RELIST_KEEP_TTL_MS;
    if (relistAsIs) {
      if (fresh.relistGid !== mapNode.shopifyProductId) {
        await refuse(pid, `relist planned for ${fresh.relistGid || "no gid"} but the record now maps to ${mapNode.shopifyProductId} — re-run the relist census`);
        continue;
      }
      // The photo list must still be what Shopify holds. A change since the
      // census would be pushed by the live media phase the moment this goes
      // on, and the catalogue's images are frozen.
      if (hasMediaModel(fresh) && fresh.mediaSyncedSig !== pushSigFor(fresh, product)) {
        await refuse(pid, "its photo list changed in the app since the relist was planned — relisting would push new photos to Shopify");
        continue;
      }
      console.log("  relist as it is: title, description and photos on Shopify are left untouched");
    }

    // Title: the reviewed cleanName wins while still trigger-free; else lexicon.
    // A relist keeps Shopify's own title (read below), so neither is needed.
    let title;
    if (relistAsIs) {
      const cur = await graphql(`query ($id: ID!) { product(id: $id) { id title } }`, { id: mapNode.shopifyProductId });
      if (!cur.product) { await refuse(pid, `${mapNode.shopifyProductId} not found on the shop — it cannot be relisted as it is`); continue; }
      title = cur.product.title;
    } else if (fresh.cleanName && isTriggerFree(fresh.cleanName)) {
      title = String(fresh.cleanName).trim();
    } else if (fresh.cleanName) {
      await refuse(pid, `cleanName trips the lexicon now (${triggersInText(fresh.cleanName).join(", ")}) — re-name it`);
      continue;
    } else {
      const named = cleanTitleFor(product);
      if (named.needsAI) { await refuse(pid, `no cleanName and lexicon can't clean (${named.reason})`); continue; }
      title = named.title;
    }

    const problems = [];
    if (shopifyPriceFor(product) == null) problems.push("no retailPrice > 0");
    const sizes = Array.isArray(product.sizes) && product.sizes.length ? sortSizes(product.sizes) : null;
    if (!sizes) problems.push("no sizes array");
    if (sizes) problems.push(...findSizeCollisions(sizes));
    // The ID map keys variants by encodeSizeKey; inventory totals key by
    // stockSizeKey. For every token the catalogue actually uses they agree —
    // but a literal "Free Size" (folds to "_" in stock, not in the map) would
    // silently inventory the variant at 0. Refuse the mismatch outright.
    for (const sTok of sizes || []) {
      if (encodeSizeKey(sTok) !== stockSizeKey(sTok)) {
        problems.push(`size token ${JSON.stringify(sTok)} keys differently in stock ("${stockSizeKey(sTok)}") and the ID map ("${encodeSizeKey(sTok)}") — normalise the record first`);
      }
    }
    if (problems.length) { await refuse(pid, problems.join("; ")); continue; }

    // The reviewed publishing photo set (ordered, first = primary) wins over
    // the record's photoUrl/gallery; buildMediaPlan re-applies the HTTPS +
    // Storage-host guards to it, and preflight still 404-fails loudly.
    let mediaPlan = [];
    if (!relistAsIs) {
      try { mediaPlan = buildMediaPlan(product, title, normalizePhotoList(fresh.photos), { studio: IS_MARATHON, keepOriginal: fresh.keepOriginalPhoto === true }); }
      catch (e) { await refuse(pid, String(e?.message || e)); continue; }
    }

    const payload = {
      title,
      handle: buildHandle(title),
      vendor: VENDOR,
      productType: product.subcategory || product.category || "",
      tags: buildTags(product),
      descriptionHtml: buildDescriptionHtml(fresh.condition),
      seo: buildSeo(title, fresh.condition),
      media: mediaPlan,
      variants: product.sku ? sizes.map((s) => ({ sku: `${product.sku}-${encodeSizeKey(s)}` })) : [],
    };
    // A relist pushes none of this payload; the canonical validator below
    // judges what Shopify actually holds.
    const preVerdict = relistAsIs ? { ok: true, violations: [] } : validatePayload(payload);
    if (!preVerdict.ok) {
      await refuse(pid, preVerdict.violations.map((v) => `${v.field}: ${v.problem}`).join("; "));
      continue;
    }

    let gid = mapNode?.shopifyProductId ?? null;
    // ── SOMETHING ON SHOPIFY ALREADY OWNS THE HANDLE WE WANT ─────────────────
    // Handles are unique per shop and buildHandle is deterministic, so this is
    // the strong duplicate probe: a crashed earlier run (productSet applied,
    // claim never written), a legacy product, a twin. It runs BEFORE the create
    // so an adoption can fall through into the reconcile-in-place path below —
    // an adopted product is a mapped product, and mapped products are exactly
    // what that path is for.
    //
    // Until now this ALWAYS refused, and told the operator to run a script by
    // name. Refusing an orphan from our own crashed run is not caution, it is
    // a dead end: nothing else will ever clean it up, and the block outlives
    // the name that caused it. adoptionVerdict decides, and it fails CLOSED —
    // see adopt.mjs for what it will not touch and why.
    let adoptedNow = false;
    if (!gid) {
      const handleHit = await probeHandleOwner(payload.handle);
      if (handleHit) {
        const verdict = await adoptionVerdict(graphql, handleHit.id, online.id);
        if (verdict.ok) {
          try {
            // The atomic half: claimShopifyProduct scans /shopify_sync inside a
            // transaction and REFUSES if any other record already maps this
            // gid. That is the guarantee that matters — an adoption that
            // overwrote a real listing belonging to another product would be
            // the worst outcome this whole path can produce — and it is made
            // against the server's value, not the read above.
            await claimShopifyProduct(db, pid, handleHit.id);
            gid = handleHit.id;
            adoptedNow = true;
            console.log(`  adopted the orphan holding "${payload.handle}": ${handleHit.id} (${verdict.why})`);
          } catch (e) {
            await requestFreshName(db, pid, `the storefront address this name produces is taken by another listing`);
            await refuse(pid, `the web address this name would use ("${payload.handle}") is already taken by another listing on the shop ("${handleHit.title}"). A new name has been asked for automatically; it will appear under Suggested names when it is ready.`, { blockedHandle: payload.handle });
            continue;
          }
        } else {
          // Not ours to take. Say WHOSE it is — the operator's next question is
          // always "taken by what?" — and get a new name moving without anybody
          // having to ask for one.
          await requestFreshName(db, pid, verdict.why);
          await refuse(pid, `the web address this name would use ("${payload.handle}") already belongs to another listing on the shop: "${handleHit.title}" — ${verdict.why}. A new name has been asked for automatically; it will appear under Suggested names when it is ready.`, { blockedHandle: payload.handle });
          continue;
        }
      }
    }
    const createdNow = !gid;
    if (gid && relistAsIs) {
      console.log(`  /shopify_sync maps to ${gid} — relisting as it is (no field update)`);
    } else if (gid) {
      // RECONCILE the mapped product's pushed fields from the CURRENT record —
      // a rename or condition change made while the product sat OFF must land
      // before it becomes visible again.
      console.log(adoptedNow
        ? `  adopted ${gid} — updating it in place from the current record`
        : `  /shopify_sync maps to ${gid} — reconciling fields`);
      const upd = await graphql(
        `mutation ($input: ProductUpdateInput!) {
          productUpdate(product: $input) { product { id } userErrors { field message } }
        }`,
        { input: { id: gid, title: payload.title, handle: payload.handle, vendor: payload.vendor,
                   productType: payload.productType, tags: payload.tags,
                   descriptionHtml: payload.descriptionHtml, seo: payload.seo } },
        { mutation: true }
      );
      const uErrs = upd.productUpdate.userErrors;
      if (uErrs?.length) {
        // A MAPPED product can be publicly visible through drift — republished
        // by hand in the admin, or left up by a run that crashed between
        // publishablePublish and its confirm. Refusing consumes the intent, so
        // leaving it up strands non-compliant content on the storefront with
        // nothing left to take it down. Every sibling refusal already does
        // this; these were missed (architect + Codex review, 2026-08-28).
        const down = await failSafeUnpublish(gid);
        await refuse(pid, `reconcile productUpdate userErrors: ${JSON.stringify(uErrs)}`, { tookDown: down });
        continue;
      }
    } else {
      // CREATE — the old publish-run's draft pipeline, inline: photos answer
      // first, exact-title duplicate guard (a legacy or twin product must be
      // adopted deliberately, never claimed by accident), DRAFT create, atomic
      // gid claim, read-back → ID map, media attach.
      await preflightPhotoUrls(mediaPlan.map((m) => m.originalSource));
      // The handle probe already ran above (it can ADOPT, so it has to run
      // before the create branch is chosen). What is left here is the weaker
      // title guard.
      const dupe = await graphql(
        `query ($q: String!) { products(first: 25, query: $q) { nodes { id title } } }`,
        { q: `title:'${payload.title.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'` }
      );
      if (dupe.products.nodes.some((n) => n.title === payload.title)) {
        // NO SCRIPT NAME IN A MESSAGE A PERSON READS. The remedy is a new
        // name, and one is already on its way.
        await requestFreshName(db, pid, "another listing on the shop already carries this exact title");
        await refuse(pid, "another listing on the shop already carries this exact title. A new name has been asked for automatically; it will appear under Suggested names when it is ready.");
        continue;
      }
      const price = shopifyPriceFor(product, await settleUplift(db, pid, product, { commit: true }));
      // The struck-through RRP, derived from the same price (priceSync.mjs).
      const compareAtPrice = shopifyCompareAtFor(product, fresh);
      const created = await graphql(
        `mutation ($input: ProductSetInput!) {
          productSet(synchronous: true, input: $input) {
            product { id }
            userErrors { field message }
          }
        }`,
        {
          input: {
            title: payload.title,
            handle: payload.handle,
            vendor: payload.vendor,
            productType: payload.productType,
            tags: payload.tags,
            descriptionHtml: payload.descriptionHtml,
            seo: payload.seo,
            status: "DRAFT", // visible only after the canonical validation below passes
            productOptions: [{ name: "Size", position: 1, values: sizes.map((s) => ({ name: displaySizeName(s) })) }],
            variants: sizes.map((s) => ({
              optionValues: [{ optionName: "Size", name: displaySizeName(s) }],
              price,
              compareAtPrice,
              // Tracked + DENY at birth. Without this, productSet leaves
              // `tracked` at its FALSE default and Shopify ignores every
              // quantity setAvailable later writes — the storefront then shows
              // every size as available for ever. See inventory.mjs.
              ...TRACKED_VARIANT,
              ...(product.sku ? { sku: `${product.sku}-${encodeSizeKey(s)}` } : {}),
            })),
          },
        },
        { mutation: true }
      );
      const errs = created.productSet.userErrors;
      if (errs?.length) { await refuse(pid, `productSet userErrors: ${JSON.stringify(errs)}`); continue; }
      gid = created.productSet.product?.id;
      if (!gid) { await refuse(pid, "productSet returned no id"); continue; }
      console.log(`  created ${gid}`);
      await claimShopifyProduct(db, pid, gid); // durable pointer before anything else can fail
    }

    // Read back → verified ID map (merge semantics) + media idempotency.
    const back = await graphql(
      `query ($id: ID!) {
        product(id: $id) {
          id
          media(first: 250) { pageInfo { hasNextPage } nodes { id } }
          variants(first: 100) { pageInfo { hasNextPage } nodes {
            id title inventoryPolicy inventoryItem { id tracked }
          } }
        }
      }`,
      { id: gid }
    );
    const bp = back.product;
    // NO TAKE-DOWN HERE, and that is not an oversight: the read-back found no
    // product at all, so there is nothing on Shopify to unpublish and the
    // mutation would only fail. Its siblings below DO take down, because they
    // found a product and are refusing it.
    if (!bp) { await refuse(pid, "read-back returned no product — the ID map may point at a deleted product"); continue; }
    if (bp.variants.pageInfo.hasNextPage) { const down = await failSafeUnpublish(gid); await refuse(pid, ">100 variants unpaginated", { tookDown: down }); continue; }
    const sizeByDisplay = new Map(sizes.map((s) => [displaySizeName(s), s]));
    const rows = bp.variants.nodes
      .filter((v) => sizeByDisplay.has(v.title) && v.inventoryItem?.id)
      .map((v) => ({
        size: sizeByDisplay.get(v.title), variantId: v.id, inventoryItemId: v.inventoryItem.id,
        tracked: v.inventoryItem.tracked, inventoryPolicy: v.inventoryPolicy,
      }));
    if (!rows.length) { const down = await failSafeUnpublish(gid); await refuse(pid, "no read-back variant matches any catalogue size", { tookDown: down }); continue; }
    // Every catalogue size must have a Shopify variant — a size added while
    // the product sat OFF has none, and shipping without it would silently
    // sell an incomplete run. Structural change needs a human.
    const missingSizes = sizes.filter((sTok) => !rows.some((r) => r.size === sTok));
    if (missingSizes.length) {
      const down = await failSafeUnpublish(gid);
      await refuse(pid, `catalogue sizes with no Shopify variant: ${missingSizes.join(", ")} — the size set changed while off; fix the Shopify product (or the record) first`, { tookDown: down });
      continue;
    }
    await writeIdMap(db, pid, buildMapping(gid, rows));

    if (!createdNow) {
      // The create path prices every variant at creation; the mapped path must
      // push the CURRENT retailPrice too — a price correction made while the
      // product sat OFF would otherwise go live stale.
      const priceNow = shopifyPriceFor(product, await settleUplift(db, pid, product, { commit: true }));
      const compareAtNow = shopifyCompareAtFor(product, fresh);
      const priced = await graphql(
        `mutation ($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
          productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } }
        }`,
        { productId: gid, variants: rows.map((r) => ({ id: r.variantId, price: priceNow, compareAtPrice: compareAtNow })) },
        { mutation: true }
      );
      const priceErrs = priced.productVariantsBulkUpdate.userErrors;
      if (priceErrs?.length) { const down = await failSafeUnpublish(gid); await refuse(pid, `variant price update userErrors: ${JSON.stringify(priceErrs)}`, { tookDown: down }); continue; }
      console.log(`  variant prices set to ${priceNow} (RRP ${compareAtNow ?? "none"})`);
    }
    if (bp.media?.pageInfo?.hasNextPage) { const down = await failSafeUnpublish(gid); await refuse(pid, ">250 media unpaginated — cannot verify the photo set", { tookDown: down }); continue; }
    const mediaCount = bp.media?.nodes?.length ?? 0;
    // Shopify rehosts files, so what it holds can't be compared to the plan
    // by URL — the fingerprint recorded on /shopify_sync at attach time is
    // the only proof its media IS the reviewed set. Anything else (an edited
    // publishing set, a crashed half-attach, an admin upload, a legacy
    // pre-fingerprint push) is RE-SYNCED: delete what's there, re-attach the
    // reviewed plan. The page is the source of truth for publishing photos —
    // certifying an unverified count match would let a stale or wrong photo
    // ship "verified" forever (reviewer finding, 2026-08-14). This happens
    // while the product is off the sales channel, invisible to customers.
    const planFp = relistAsIs ? null : mediaFingerprint(mediaPlan);
    // THE MEDIA LIST PATH (photos AND videos). The product is off the channel
    // here, so this may create, reorder and remove freely; its photos are
    // READY before it returns ok, and its videos are queued for the media
    // phase at the end of the tick (never uploaded inside this batch).
    const mediaModel = !relistAsIs && hasMediaModel(fresh);
    if (relistAsIs) {
      // Shopify's media is what the listing had when it was switched off.
      // Left exactly as it is.
    } else if (mediaModel) {
      let res;
      try {
        await preflightPhotoUrls(desiredPushItems(fresh, product).filter((m) => m.type === "photo").map((m) => m.url));
        // A drift-visible product (published in the admin while confirmed off)
        // must not show a half-replaced set — off the channel first, as the
        // fingerprint path does. Idempotent; the ON path re-publishes at the end.
        if (mediaCount > 0) await failSafeUnpublish(gid);
        // A product created THIS run leads with its Meta-ready photo from
        // 28 Oct (metaReadyCreate.mjs); the reviewed list itself is unchanged.
        const firstPhotoSource = createdNow
          ? await metaReadyFirstPhoto({ db, nowMs: await serverNowMs(db), pid, firstUrl: desiredPushItems(fresh, product)[0]?.url, log: (l) => console.log(l) })
          : null;
        res = await syncProductMedia({ graphql, db, pid, gid, node: fresh, product, title, mode: "on", firstPhotoSource, photoSource: photoSourceFor(pid),
                                       log: (line) => console.log(line) });
      } catch (e) {
        res = { ok: false, error: String(e?.message || e) };
      }
      if (!res.ok) {
        const down = await failSafeUnpublish(gid);
        await refuse(pid, `media: ${res.error} — the next publish re-syncs the list`, { tookDown: down });
        continue;
      }
      for (const n of res.notes || []) console.log(`  media note: ${n}`);
    } else if (mediaCount > 0 && mapNode?.mediaFingerprint === planFp && mediaCount === mediaPlan.length) {
      // Verified: Shopify's media is exactly this plan, attached by us.
    } else {
      await preflightPhotoUrls(mediaPlan.map((m) => m.originalSource));
      if (mediaCount > 0) {
        // A drift-visible product (published in admin while confirmed off)
        // must not show a half-deleted photo set — take it off the channel
        // BEFORE touching media. Idempotent; the ON path re-publishes at the
        // end anyway.
        await failSafeUnpublish(gid);
        const del = await graphql(
          `mutation ($mediaIds: [ID!]!, $productId: ID!) {
            productDeleteMedia(mediaIds: $mediaIds, productId: $productId) { mediaUserErrors { field message } }
          }`,
          { mediaIds: bp.media.nodes.map((n) => n.id), productId: gid },
          { mutation: true }
        );
        const delErrs = del.productDeleteMedia.mediaUserErrors;
        if (delErrs?.length) { const down = await failSafeUnpublish(gid); await refuse(pid, `productDeleteMedia userErrors: ${JSON.stringify(delErrs)}`, { tookDown: down }); continue; }
        // Deletion is asynchronous on Shopify's side; attachMedia's READY
        // poll counts nodes, so lingering old media could satisfy it
        // spuriously. Wait for zero before attaching.
        let cleared = false;
        for (let i = 0; i < 10; i++) {
          const now = await graphql(
            `query ($id: ID!) { product(id: $id) { media(first: 50) { nodes { id } } } }`, { id: gid });
          if ((now.product?.media?.nodes?.length ?? 0) === 0) { cleared = true; break; }
          await new Promise((r) => setTimeout(r, 2000));
        }
        if (!cleared) { const down = await failSafeUnpublish(gid); await refuse(pid, "old media did not clear after productDeleteMedia — re-run to resume the re-sync", { tookDown: down }); continue; }
      }
      // attachMedia throws on userErrors/FAILED/poll-timeout. Letting that
      // land in the outer catch would leave a media-less product with its
      // intent still on and NO block recorded — worse after a re-sync, which
      // just deleted the old set. Same treatment as the sibling media
      // refusals: off the channel, blocked with the reason, resumable (the
      // next run sees 0/partial media and re-attaches the reviewed set).
      try {
        // A product created THIS run leads with its Meta-ready photo from
        // 28 Oct; the fingerprint below stays the reviewed set's own.
        const metaFirst = createdNow
          ? await metaReadyFirstPhoto({ db, nowMs: await serverNowMs(db), pid, firstUrl: mediaPlan[0]?.originalSource, log: (l) => console.log(l) })
          : null;
        const sent = metaFirst ? [{ ...mediaPlan[0], originalSource: metaFirst }, ...mediaPlan.slice(1)] : [...mediaPlan];
        // A copy with the product's number, on a FIRST attach only: a set re-attached after a change holds photos that
        // were on the shop already, and those stay as they were (Junid). The fingerprint stays the reviewed set's.
        const numbered = mediaCount === 0 ? photoSourceFor(pid) : null;
        if (numbered) for (let k = 0; k < sent.length; k++) sent[k] = { ...sent[k], originalSource: await numbered(sent[k].originalSource) };
        const { count } = await attachMedia(graphql, gid, sent);
        // The count rides beside the fingerprint so the media-list path can
        // later prove exactly which set this attached (mediaSync.mjs).
        await db.ref(`${SYNC_PATH}/${pid}`).update({ mediaFingerprint: planFp, mediaCount: mediaPlan.length });
        console.log(mediaCount > 0 ? `  media re-synced to the reviewed set: ${count}` : `  media READY: ${count}`);
      } catch (e) {
        const down = await failSafeUnpublish(gid);
        await refuse(pid, `media attach failed: ${String(e?.message || e)} — re-run re-attaches the reviewed set`, { tookDown: down });
        continue;
      }
    }

    // ── FAIL-CLOSED GATE: the FULL validator against the CANONICAL object ────
    // The product may have been edited in the Shopify admin since any earlier
    // push — what actually goes public is what Shopify holds NOW, so that is
    // what gets validated. A trigger anywhere refuses and marks blocked.
    const canon = await graphql(
      `query ($id: ID!) {
        product(id: $id) {
          id title handle vendor productType tags descriptionHtml
          seo { title description }
          options { name optionValues { name } }
          media(first: 250) { pageInfo { hasNextPage } nodes { alt } }
          variants(first: 100) { nodes { sku } }
        }
      }`,
      { id: gid }
    );
    const cp = canon.product;
    if (!cp) { await refuse(pid, `${gid} not found on the shop — deleted in admin mid-run?`); continue; }  // nothing there to take down
    if (cp.media.pageInfo?.hasNextPage) { const down = await failSafeUnpublish(gid); await refuse(pid, ">250 media unpaginated — the FULL validator cannot see them all", { tookDown: down }); continue; }
    const verdict = validatePayload({
      title: cp.title, handle: cp.handle, vendor: cp.vendor, productType: cp.productType,
      tags: cp.tags, descriptionHtml: cp.descriptionHtml, seo: cp.seo,
      media: cp.media.nodes.map((m) => ({ alt: m.alt })),
      variants: cp.variants.nodes.map((v) => ({ sku: v.sku })),
    });
    for (const o of cp.options ?? []) {
      for (const ov of o.optionValues ?? []) {
        if (!isTriggerFree(`${o.name} ${ov.name}`)) {
          verdict.ok = false;
          verdict.violations.push({ field: `option ${o.name}`, problem: `trigger in value "${ov.name}"` });
        }
      }
    }
    if (!cp.descriptionHtml.includes(fresh.condition)) {
      verdict.ok = false;
      verdict.violations.push({ field: "descriptionHtml", problem: `does not carry the reviewed condition ("${fresh.condition}")` });
    }
    if (!verdict.ok) {
      // FAIL-SAFE: if the product is somehow already visible (a crash between
      // an earlier run's publish and its confirm, or a manual publish in the
      // Shopify admin), refusing while leaving it up would strand
      // non-compliant content on the storefront with no remaining intent to
      // take it down — markBlocked consumes desiredState. Unpublish first;
      // on an unpublished product this is a no-op.
      const down = await failSafeUnpublish(gid);
      await refuse(pid, "canonical Shopify object fails compliance: " +
        verdict.violations.map((v) => `${v.field}: ${v.problem}`).join("; "), { tookDown: down });
      continue;
    }

    // Inventory at the moment it starts mattering to customers — from a FRESH
    // read of this product's cells (a sale mid-run must not be re-listed).
    const finalMap = (await db.ref(`${SYNC_PATH}/${pid}`).get()).val();
    // ── SHOPIFY'S SIDE FIRST, THEN /stock ─────────────────────────────────────
    // This baseline is the compare-and-set value for the write further down, and
    // it is read BEFORE the stock snapshot on purpose: that is what makes the
    // guard span the whole operation, so a sale landing while this product is
    // being published fails the write instead of being overwritten by a total
    // that predates it. See setAvailable in inventory.mjs for the bug this
    // ordering fixes.
    const invLocId = await requireSingleLocation(graphql);
    const { onHand: invBaseline, committed: invCommitted } = await readLevels(
      graphql, invLocId,
      Object.values(finalMap.variants).map((v) => v.shopifyInventoryItemId).filter(Boolean),
    );
    // Ten location keys, resolved ONCE per process from a SHALLOW read. This
    // line used to pull the whole of /stock — 6,204,009 measured bytes — for
    // every single product published.
    const locNames = await stockLocationKeys();
    const tree = {};
    for (const loc of locNames) {
      const cells = (await db.ref(`stock/${loc}/${pid}`).get()).val();
      if (cells) tree[loc] = { [pid]: cells };
    }
    // Website-order holds come off before the push, exactly as on every other
    // push path (onlineHoldAdjustment, inventorySync.mjs). Another store's
    // holds come off in full (withoutForeignHolds — one stock pool).
    const holdsNode = (await db.ref(`online_reservations/${pid}`).get()).val();
    // …and units another store has sold that the app has not pulled in yet
    // (/shopify_pending_sales) — the same subtraction every push path makes.
    // Unreadable is NOT empty: the publish is refused and retried rather than
    // pushing a unit another store already sold (CodeRabbit r2, #911).
    const pendingForeign = await readPendingForeign(async (p) => (await db.ref(p).get()).val(), pid, STORE.key, await serverNowMs(db));
    // …and pieces at a shelf that rejected a website pick and has not moved
    // since (pickableStock.mjs) — the same subtraction desiredFor makes.
    const pickGet = (p) => db.ref(p).get().then((x) => x.val());
    const pickRules = await readPickableRules(pickGet);
    const { tree: held } = pickableTree(tree, pid, await readCellHolds(pickGet, pid), pickRules, await serverNowMs(db), await readPipeline(pickGet, pid, pickRules));
    // …and shelves no website order can be routed to (pickableStock.mjs routableFor, 30 Nov 2026) — the same helper desiredFor uses.
    const { tree: routable } = await routableFor(pickGet, held, pid, pickRules, productIsFootwear);
    // …and unverified units (reversed reject write-offs, Junid 5 Dec 2026) — the same helper desiredFor uses. Unreadable
    // THROWS: the publish is refused and retried rather than offering units nobody has confirmed.
    const { tree: pickable } = withoutUnverified(routable, pid, await readUnverified(pickGet, pid));
    const totals = withoutForeignHolds(networkTotals(pickable, pid, sizes), holdsNode, pendingForeign);
    const heldBySize = reservedBySize(holdsNode);
    const releasedHeld = releasedBySize(holdsNode);
    for (const [sizeKey, v] of Object.entries(finalMap.variants)) {
      if (!(sizeKey in totals)) continue;
      totals[sizeKey] = Math.max(0, totals[sizeKey] - onlineHoldAdjustment(heldBySize[sizeKey], invCommitted.get(v.shopifyInventoryItemId), releasedHeld[sizeKey]));
    }
    // A relist exists to sell stock the app holds. Sold out since the census
    // → not relisted (it stays off; the next census picks it up again).
    // Not refuse(): that blocks the product and the census would never offer
    // it again. The intent is simply withdrawn — off, flag cleared — so it is
    // NOT re-applied next tick as an ordinary publish (which would push the
    // record's title and photos).
    if (relistAsIs && !Object.values(totals).some((q) => q > 0)) {
      await failSafeUnpublish(gid);
      await db.ref(`${PUBLISH_PATH}/${pid}`).update({ desiredState: "off", relistKeep: null, relistGid: null,
                                                     updatedAt: await serverNowMs(db), updatedBy: UPDATED_BY });
      results.push({ pid, ok: true, note: "relist withdrawn — no stock left online now; left off" });
      continue;
    }

    // ── TRACKING, ENFORCED ON EVERY RUN ──────────────────────────────────────
    // Not just at creation. This is the SELF-HEALING half: it re-checks the
    // read-back on both the create and the reconcile path, so a product created
    // before the create path carried TRACKED_VARIANT — or one whose tracking
    // was switched off by hand in the admin — is repaired the next time its
    // intent is applied, without anyone remembering to.
    //
    // Cost is zero for a correct product: untrackedVariants() returns nothing
    // and no mutation is sent. FAIL CLOSED — an untracked variant is a variant
    // that can oversell, so a failure here refuses and takes the product off
    // the channel rather than publishing something that can sell stock the
    // shop does not hold.
    // EVERY variant on the product, not just `rows`. `rows` is filtered to
    // variants whose title matches a catalogue size, so a variant added by hand
    // in the admin — or left over from a size the record dropped — never
    // entered it, was never tracked, and would go live infinitely sellable
    // under a product we published. It is on OUR product and about to be
    // public, so it gets the same lock as the rest. Tracked with whatever
    // quantity it holds (usually 0) fails towards unbuyable, which is the safe
    // direction; the alternative is a size nobody can fulfil taking orders.
    // (Spec review, 2026-08-16.)
    const allVariantRows = bp.variants.nodes.map((v) => ({
      variantId: v.id, tracked: v.inventoryItem?.tracked, inventoryPolicy: v.inventoryPolicy,
    }));
    const untracked = untrackedVariants(allVariantRows);
    if (untracked.length) {
      try {
        await enforceTracking(graphql, gid, untracked.map((r) => r.variantId));
        console.log(`  inventory tracking enabled on ${untracked.length} variant(s) (DENY)`);
      } catch (e) {
        const down = await failSafeUnpublish(gid);
        await refuse(pid, `could not enable inventory tracking (${String(e?.message || e)}) — refusing to list a product that would oversell`, { tookDown: down });
        continue;
      }
    }

    // An id the baseline does not carry is one Shopify could not resolve;
    // sending it would make inventorySetQuantities reject the whole mutation
    // and leave every other size on this product uncorrected. Dropped is not
    // done, so the ones left out are named in the log rather than vanishing.
    const unresolvedInv = Object.entries(finalMap.variants)
      .filter(([, v]) => !invBaseline.has(v.shopifyInventoryItemId))
      .map(([sizeKey]) => sizeKey);
    if (unresolvedInv.length) {
      console.error(`  ⚠ ${pid}: ${unresolvedInv.length} size(s) NOT priced — Shopify does not know their inventory items (${unresolvedInv.join(", ")}); id map stale`);
    }
    try {
      await setAvailable(
        graphql,
        invLocId,
        Object.entries(finalMap.variants)
          .filter(([, v]) => invBaseline.has(v.shopifyInventoryItemId))
          .map(([sizeKey, v]) => ({
            inventoryItemId: v.shopifyInventoryItemId,
            quantity: totals[sizeKey] ?? 0,
          })),
        invBaseline,
      );
    } catch (e) {
      // STOCK MOVED WHILE THIS PRODUCT WAS BEING PUBLISHED — something sold
      // between the baseline read and this write, so the quantity computed a
      // moment ago is stale and the compare-and-set refused it.
      //
      // SAID PLAINLY, THEN RETHROWN, and deliberately NOT refuse()d. refuse()
      // calls markBlocked, which CONSUMES desiredState — the product would sit
      // blocked until a human re-published it, which is a permanent answer to a
      // transient event. The catch further down already has the right policy
      // for exactly this shape ("a throw here is usually transient... blocking
      // would consume the intent, so the next tick would never retry"), plus
      // the fail-safe unpublish if this product had already reached the
      // channel. This rethrow hands it there with a message an operator can
      // read, instead of a wall of Shopify userErrors.
      if (e instanceof InventoryMovedError) {
        console.error(`  ↺ ${pid}: stock moved mid-publish (a sale landed) — quantities refused as stale; the next tick recomputes`);
      }
      throw e;
    }
    console.log(`  inventory set: ${JSON.stringify(totals)}`);

    // LAST-MOMENT INTENT CHECK, at the point of no return: the page's Cancel
    // button stays enabled the whole time this multi-step sequence runs, and a
    // cancel that lands mid-run must win. Everything above (create/reconcile,
    // ID map, media, inventory) is invisible to customers; publishablePublish
    // is what goes public — so the intent is re-read right before it. On a
    // cancel, the product stays created-but-unpublished, which IS the "off"
    // the operator asked for.
    const lastCheck = (await db.ref(`${PUBLISH_PATH}/${pid}`).get()).val();
    // The approved house-style photo was injected into `fresh` in memory; the
    // re-read node does not carry it, so give it the same list or the photo
    // check below would see a change that did not happen (CodeRabbit, #911).
    if (houseStylePhotos && lastCheck && !lastCheck.photos && !lastCheck.media) lastCheck.photos = houseStylePhotos;
    if (lastCheck?.desiredState !== "on") {
      // Fail-safe here too: if drift left this product visible, a cancel
      // confirming "off" without an unpublish would strand it up for good.
      await failSafeUnpublish(gid);
      await confirmLiveState(db, pid, "off", UPDATED_BY, {
        gid,
        offReason: "cancelled_mid_run",
        offDetail: "the publish was called back while the reconciler was applying it — created on Shopify but never published",
      });
      await unindexProduct(db, pid, "cancelled");
      results.push({ pid, ok: true, note: "cancelled mid-run — created/reconciled but NOT published, confirmed off" });
      continue;
    }
    // MARATHON, LAST MOMENT: a product marked Concrete-only while this run was
    // applying it never goes public on Marathon (CodeRabbit, PR #952). The
    // product is re-read here, before publishablePublish and the collection
    // join; a refusal takes down anything drift left visible.
    if (IS_MARATHON) {
      const lateProduct = (await db.ref(`products/${pid}`).get()).val();
      if (isConcreteProduct(lateProduct)) {
        const down = await failSafeUnpublish(gid);
        await refuse(pid, "Concrete-only — it sells on the Concrete website only; publish it from the Concrete tab", { tookDown: down });
        continue;
      }
    }
    // Photos are editable while a publish sits pending — a set saved after
    // this run built its media plan must not go live under the OLD plan.
    // Leave the intent unconsumed; the next run rebuilds the plan from the
    // new set (and re-syncs the media by fingerprint).
    let lastPlanFp = null;
    if (relistAsIs) {
      // No photo set is pushed, so none can be overtaken.
    } else if (mediaModel) {
      // The media list's own signature: any change to what Shopify should hold.
      lastPlanFp = hasMediaModel(lastCheck) && pushSigFor(lastCheck, product) === pushSigFor(fresh, product) ? planFp : null;
    } else {
      try { lastPlanFp = mediaFingerprint(buildMediaPlan(product, title, normalizePhotoList(lastCheck?.photos), { studio: IS_MARATHON, keepOriginal: lastCheck?.keepOriginalPhoto === true })); } catch { /* unbuildable ⇒ changed */ }
    }
    if (lastPlanFp !== planFp) {
      results.push({ pid, ok: true, note: "photo set changed mid-run — left for the next run to apply the new set" });
      continue;
    }

    // ── STOREFRONT COLLECTIONS ───────────────────────────────────────────────
    // Applied on BOTH paths (create and reconcile) and planned from Shopify's
    // CURRENT membership, so it is idempotent and self-healing: a product whose
    // record was re-categorised while it sat off leaves the old collection and
    // joins the new one here. Smart collections are never touched — Shopify
    // owns those.
    //
    // ORDER MATTERS, and this is deliberately the LAST thing before the product
    // becomes visible — after the canonical compliance gate, after the
    // last-moment cancel check, after the photo-set check. Every one of those
    // can abandon the run, and an earlier join would leave the product
    // blocked-or-cancelled but still a member of a collection. That is not
    // self-correcting: markBlocked consumes desiredState, so the reconciler's
    // worklist skips a blocked node forever, and the UI's Off button is
    // disabled on a product it already believes is off. Nothing a customer
    // could see (a collection only renders PUBLISHED products), but it would
    // quietly inflate the admin's collection counts with products that were
    // refused. Here, the only thing that can still fail is the publish itself —
    // and sync-collections.mjs sweeps that.
    //
    // A membership failure REFUSES: a product reaching the storefront filed
    // under the wrong heading is a worse outcome than one that stays down and
    // says why.
    const desiredCollectionGid = desiredCollectionFor(pid, product);
    try {
      const { collections } = await readProductCollections(graphql, gid, online.id);
      const plan = planCollectionMembership(collections, desiredCollectionGid, managedGids);
      if (plan.join.length || plan.leave.length) {
        await applyCollectionMembership(graphql, gid, plan);
        console.log(`  collections: joined ${plan.join.length}, left ${plan.leave.length}`);
      }
    } catch (e) {
      const down = await failSafeUnpublish(gid);
      await refuse(pid, `collection membership failed: ${String(e?.message || e)}`, { tookDown: down });
      continue;
    }

    // Publish to the Online Store channel, then make the product ACTIVE.
    const pubRes = await graphql(
      `mutation ($id: ID!, $input: [PublicationInput!]!) {
        publishablePublish(id: $id, input: $input) { userErrors { field message } }
      }`,
      { id: gid, input: [{ publicationId: online.id }] },
      { mutation: true }
    );
    const pubErrs = pubRes.publishablePublish.userErrors;
    // From here the product IS on the sales channel. Anything that throws
    // between here and the end of this iteration must take it down again.
    if (!pubErrs?.length) publicGid = gid;
    // A partial publish can still have made the product visible, and refuse()
    // consumes the intent — so take it down before recording the refusal.
    if (pubErrs?.length) { const down = await failSafeUnpublish(gid); await refuse(pid, `publishablePublish userErrors: ${JSON.stringify(pubErrs)}`, { tookDown: down }); continue; }
    const act = await graphql(
      `mutation ($input: ProductUpdateInput!) {
        productUpdate(product: $input) { product { id status } userErrors { field message } }
      }`,
      { input: { id: gid, status: "ACTIVE" } },
      { mutation: true }
    );
    // PRE-EXISTING HOLE, found in review of this PR and fixed here because it
    // is one line and the alternative is knowingly leaving it: publishablePublish
    // has ALREADY SUCCEEDED at this point, and a product that was live before
    // (switched off via a channel unpublish, so still status ACTIVE) is
    // publicly visible again the moment it lands. Refusing here without taking
    // it down left the app saying "blocked/off" while the storefront sold it,
    // permanently — markBlocked consumes desiredState, so the worklist never
    // revisits it. Every sibling refusal already unpublishes first; these two
    // were the only ones that did not.
    const actErrs = act.productUpdate.userErrors;
    if (actErrs?.length) { const down = await failSafeUnpublish(gid); await refuse(pid, `productUpdate userErrors: ${JSON.stringify(actErrs)} — NOT confirmed on`, { tookDown: down }); continue; }
    if (act.productUpdate.product?.status !== "ACTIVE") {
      const down = await failSafeUnpublish(gid);
      await refuse(pid, `productUpdate returned status ${act.productUpdate.product?.status} — NOT confirmed on`, { tookDown: down });
      continue;
    }
    await confirmLiveState(db, pid, "on", UPDATED_BY, { gid });
    // An RRP chip tap that landed mid-publish was skipped by shopifyRrpDirty
    // (not live yet) — catch it now so the next tick pushes the right RRP.
    try {
      if (await markPriceDirtyIfRrpMoved(db, pid, fresh, (n) => admin.database.ServerValue.increment(n))) {
        console.log("  RRP discount changed during the publish — price marked for the next tick");
      }
    } catch (e) {
      console.error(`  ⚠ ${pid}: RRP re-check failed (${String(e?.message || e)}) — the price backstop will correct it`);
    }
    // Now that it IS live, put it in the storefront search index — through
    // the SAME builder the sweep uses, so the two can never write different
    // documents for the same product.
    try {
      const doc = await buildSearchDocFor(pid);
      console.log(`  search index: ${doc ? await indexProductLive(db, pid, doc) : "skipped: nothing to build from"}`);
    } catch (e) {
      // NEVER turns a successful publish into a refusal. The product is live;
      // the worst case is that it is missing from search until the sweep at the
      // end of this run — or the next one — picks it up.
      console.error(`  ⚠ ${pid}: search index write failed (${String(e?.message || e)}) — the product IS live; the sweep will catch it`);
    }
    const numericId = gid.split("/").pop();
    results.push({
      pid, ok: true,
      note: `LIVE on the Online Store — "${title}" · ${adminProductUrl(numericId)}`,
    });
  } catch (e) {
    // DELIBERATELY NOT markBlocked. A throw here is usually transient (a
    // timeout, a throttle) and blocking would consume the intent, so the next
    // tick would never retry a publish that only needed retrying. But if the
    // product reached the channel before the throw, leaving it up is not an
    // option — take it down and let the intent stand for the next run.
    if (publicGid) {
      console.error(`  ⚠ ${pid}: threw AFTER going public — taking it back off the channel`);
      await failSafeUnpublish(publicGid);
    }
    results.push({ pid, ok: false, why: String(e?.message || e) });
  }
}

// ── SEARCH-INDEX SWEEP — the index cannot rot ────────────────────────────────
// The per-product hooks above only fire on a state CHANGE. That was not enough:
// on 2026-08-17 the index held 200 documents against 373 live products — 46% of
// the storefront unfindable, none of it for want of identity. Every commit run
// now reconciles the two sets. See searchIndexWrite.mjs for the cost argument.
// The sweep is DRIFT REPAIR, not the primary path: the per-product hooks above
// keep the index in step within one tick of any state change. Running it every
// two minutes bought nothing and cost a second whole-node read each time, so it
// now runs when this tick actually applied something, or on the same cadence
// the full scan uses (30 min by day, 3 h overnight).
// Its live set comes from `.indexOn: ["state"]`, which the live rules ALREADY
// carry — or, on a full-scan tick, from the map already in hand, for free.
const sweptRecently = Number(scanState?.lastSweepAt) || 0;
// APPLIED work, not merely results. The sweep repairs drift caused by a state
// CHANGE, and an apply that failed changed nothing — so `results.length > 0`
// made a persistently failing product re-trigger the 747 KB live-set read every
// two minutes, day and night, which is precisely the standing-failure shape
// this branch found already live (five records refused for 1,367 consecutive
// ticks). A failure keeps its place in the retry set; it does not earn a sweep.
const appliedSomething = results.some((r) => r.ok);
const sweepDue = scanMode === "full" ||
  appliedSomething ||
  runStartedAt - sweptRecently >= fullScanIntervalMs(runStartedAt);
let sweepRan = false;
// RAN BUT DID NOT FINISH — a different thing from "did not run". Leaving
// lastSweepAt at its previous value is NOT enough to make the next tick sweep,
// because the sweep does not only run when the cadence has elapsed: it also
// runs whenever the tick applied something. So a capped sweep triggered by an
// apply, with a recent lastSweepAt, would sit until the cadence caught up —
// 30 minutes, or 3 hours overnight — while its own log line promised the next
// tick. Unfinished CLEARS lastSweepAt instead, which makes the next tick due.
let sweepUnfinished = false;
// The inventory backstop's place in the live product list, carried in the same
// state record as the search-index cadence. `written` is a separate flag rather
// than a null check because null is a MEANINGFUL cursor value — it is what a
// completed full pass returns — and "the pass wrapped" must not be confused
// with "the backstop did not run this tick".
let inventoryCursor = null;
let inventoryCursorWritten = false;
// The marker sweep's rotation point. Separate from inventoryCursor: one walks
// the dirty node, the other walks the live product list, and they advance at
// different rates.
let markerCursor = null;
let markerCursorWritten = false;
// The price backstop's own cadence (PRICE_BACKSTOP_INTERVAL_MS). Stamped only
// when it ran to the end, so a failed run is retried on the next due sweep.
let priceSweptAt = null;
// The live set this tick read, hoisted so the inventory backstop can re-use it
// instead of paying 747 KB for its own copy. Null when the sweep did not run or
// could not read it — the backstop then simply does not run this tick.
let liveNow = null;
// A plain conditional, not a sentinel exception. "Not due" is a schedule, not a
// failure, and routing it through throw meant the catch below had to tell the
// two apart by comparing an error MESSAGE — which leaves the catch describing
// every genuine sweep error as something it must first prove is not the
// sentinel.
if (sweepDue) {
  try {
    liveNow = scanMode === "full"
      ? Object.entries(all).filter(([, n]) => n?.state === "live" && n?.liveState === "on").map(([p]) => p)
      : await readLivePids(db, { meter });
    const sweep = await sweepSearchIndex(db, admin.app(), {
      livePids: liveNow,
      buildDoc: (pid) => buildSearchDocFor(pid),
    });
    // Only a sweep that actually REPAIRED counts as having run. sweepSearchIndex
    // returns `skipped` without throwing on both its refusals — an empty live
    // set, and an index it could not list — and neither did any repair. Stamping
    // lastSweepAt on those would suppress the next attempt for 30 minutes, or 3
    // hours overnight, on the strength of a sweep that declined to do anything.
    // Before the cadence existed this retried every tick, so the refusal cost
    // two minutes; it must not now cost three hours.
    // A CAPPED sweep has not finished either. It says so in the line below —
    // "the next tick continues" — and before this branch added a cadence that
    // was simply true. Stamping lastSweepAt on a capped run makes the message a
    // lie: the remaining documents would wait 30 minutes, or 3 hours overnight,
    // rather than the next tick. Leave it unstamped and the promise holds.
    // `refused` is deliberately NOT in this list (reviewed and declined,
    // PR #551). A removal-ceiling refusal is not unfinished work that the next
    // tick would finish: the additions were all applied, and the removals will
    // refuse again on identical input. Re-sweeping every two minutes would buy
    // nothing and cost the 747 KB live-set read each time, to reprint the same
    // message. Its own text says what actually clears it — a human running
    // build-search-index.mjs — and the cadence is the right interval at which
    // to keep saying so. `capped` and `skipped` are different: those really do
    // get further on the next attempt.
    sweepRan = !sweep.skipped && !sweep.capped;
    sweepUnfinished = Boolean(sweep.skipped || sweep.capped);
    if (sweep.skipped) {
      // already warned
    } else if (sweep.missing || sweep.orphans) {
      console.log(
        `\nsearch index: ${liveNow.length} live · +${sweep.indexed} indexed, -${sweep.removed} removed` +
        (sweep.capped ? ` · ${sweep.missing - sweep.indexed} still missing (per-run cap; the next tick continues)` : "") +
        (sweep.failed ? ` · ${sweep.failed} failed` : "")
      );
    }
  } catch (e) {
    // A sweep that threw did not repair anything either, and before the cadence
    // it would have been retried in two minutes. Keep that.
    sweepUnfinished = true;
    console.error(`  ⚠ search-index sweep failed (${String(e?.message || e)}) — run build-search-index.mjs --commit`);
  }
}

// ── The inventory sweep — the thing that stops an oversell ───────────────────
// Runs on EVERY commit tick, including a tick with no intents to apply. That is
// the point: intent ticks are rare and stock moves all day, and the whole
// defect being closed here is that inventory was only ever written on an intent
// tick. A tick with no markers costs one small read of /shopify_inventory_dirty
// and does not mint a Shopify token.
//
// It is deliberately AFTER the applies and the search-index sweep: a product
// that just went live in this same tick had its inventory written by the apply
// path, so its marker (if any) finds no drift and costs one query.
//
// A failure here NEVER fails the tick. The markers of anything not pushed
// survive by design, so the next tick retries; turning a Shopify blip into a
// non-zero exit would banner the runner's log FAILED for work that is already
// scheduled to happen again in two minutes.
// ── A `--pids` RUN TOUCHES NOTHING BUT ITS PIDS ─────────────────────────────
// The scan state below is already gated on `!ONLY` — "a surgical human command
// must not tell the scheduler it is caught up". The same reasoning applies here
// and was missed: a scoped debug run against one product would still push up to
// 40 unrelated products' inventory to Shopify as a side effect, which is not
// what anyone typing --pids is asking for.
if (!ONLY) try {
  const inv = await sweepInventoryDirty(db, graphql, {
    commit: true,
    cursor: scanState?.markerCursor ?? null,
    // Answered per pid, not from a whole-node read: the sweep processes at most
    // MAX_PER_RUN products, so this is at most 40 small reads, against the
    // 747 KB the live-set query costs. On a quiet tick there are no markers and
    // this is never called at all.
    // LISTED, not merely on. A product switched off in the app comes off the
    // Online Store but keeps its Shopify listing — and 33 of them were still
    // published to Facebook & Instagram on 2026-10-11, selling at quantities
    // nothing corrected (docs/SHOPIFY-STOCK-TRUTH.md). A listing that exists
    // is kept true, whatever channel it is on.
    isLive: listed,
    log: (line) => console.error(line),
  });
  if (inv.seen) {
    console.log(
      `\ninventory: ${inv.seen} marker(s) · ${inv.pushed} product(s) pushed · ${inv.cleared} cleared` +
      (inv.kept ? ` · ${inv.kept} kept (not pushed — they retry)` : "") +
      (inv.remaining ? ` · ${inv.remaining} still marked` : "")
    );
    for (const r of inv.results) {
      if (r.skipped) console.error(`  ⚠ inventory ${r.pid}: ${r.skipped} — marker kept`);
      // A product DELETED from Shopify while the app still calls it live is the
      // opposite failure from an oversell, and reads very differently in a log —
      // so it is said differently.
      if (r.productGone) console.error(`  ‼ inventory ${r.pid}: ${r.why}`);
      else if (r.ok === false) console.error(`  ⚠ inventory ${r.pid}: ${r.why}`);
      else if (r.staleVariants?.length) console.error(`  ⚠ inventory ${r.pid}: ${r.staleVariants.length} variant(s) point at inventory items Shopify does not know — id map stale, the rest were corrected`);
    }
  }
} catch (e) {
  console.error(`  ⚠ inventory sweep failed (${String(e?.message || e)}) — markers kept, the next tick retries`);
}

// ── The price sweep — an app price edit reaches the website next tick ───────
// Same shape as the inventory sweep above, and for the same defect: the apply
// block above priced a product ONCE, when it went live, and a later edit in the
// app never reached Shopify (p1778140291773: R700 in the app, R450 online,
// 6 Nov 2026). The shopifyPriceDirty trigger marks the product when its
// retailPrice changes; this drains the marks. A quiet tick costs one read of
// an empty node. A failure never fails the tick — the markers survive.
if (!ONLY) try {
  const pr = await sweepPriceDirty(db, graphql, {
    commit: true,
    isLive: listed,
    now: () => runStartedAt,
    log: (line) => console.log(line),
  });
  if (pr.seen) {
    console.log(`\nprice: ${pr.seen} marker(s) · ${pr.pushed} product(s) re-priced on Shopify · ${pr.cleared} cleared` +
      (pr.kept ? ` · ${pr.kept} kept (they retry)` : ""));
    for (const r of pr.results) if (r.ok === false) console.error(`  ⚠ price ${r.pid}: ${r.why}`);
  }
} catch (e) {
  console.error(`  ⚠ price sweep failed (${String(e?.message || e)}) — markers kept, the next tick retries`);
}

// ── The review list's stock gate (docs/SHOPIFY-REVIEW-INSTOCK.md) ───────────
// Hides products with no sellable stock from the Publisher's review list, and
// shows them again when stock returns. It writes ONLY
// /config/shopifyReviewHidden and its own markers: never /shopify_publish, never
// Shopify. A quiet tick costs one read of an empty node. A failure never fails
// the tick, because the markers survive and the next tick retries.
if (!ONLY && IS_MARATHON) try {
  // Every product whose intent this tick applied is re-judged in this same
  // sweep, because a state change is not a stock event:
  //   · taken OFF → it re-enters the review list. With no sellable stock it
  //     must be hidden, and no /stock event would ever mark it.
  //   · put ON → any old hidden entry is removed ("show"). Otherwise stock
  //     that arrives while the product is live, which writes only the
  //     inventory marker, would leave it wrongly hidden the day it goes off
  //     again.
  // It is marked whatever the apply's outcome. The verdict reads the node as
  // it now is.
  for (const { pid } of capped) {
    await db.ref(`${REVIEW_DIRTY_PATH}/${pid}`).set(admin.database.ServerValue.increment(1));
  }
  const rv = await sweepReviewStock(db, {
    commit: true,
    timestamp: admin.database.ServerValue.TIMESTAMP,
    log: (line) => console.error(line),
  });
  if (rv.seen) {
    console.log(
      `\nreview stock: ${rv.seen} marker(s) · ${rv.hidden} hidden · ${rv.shown} back in review · ${rv.cleared} cleared` +
      (rv.kept ? ` · ${rv.kept} re-marked (next tick)` : "") +
      (rv.failed ? ` · ${rv.failed} failed (kept)` : "")
    );
  }
} catch (e) {
  console.error(`  ⚠ review-stock sweep failed (${String(e?.message || e)}) — markers kept, the next tick retries`);
}

// ── Auto-publish (owner instruction 2026-10-03: no human review step) ───────
// Products in the review list with stock (REVIEW_MIN_UNITS+): AI name applied, Excellent,
// publish INTENT written through the same mutators the buttons use. This run
// already built its worklist, so they go to Shopify on the NEXT tick, through
// every check the reconciler applies. Never touches a product that is on.
// Off switch: /config/shopifyAutoPublish/enabled (absent = off).
if (!ONLY && IS_MARATHON) try {
  const ap = await drainAutoPublish(db, { now: () => serverNowMs(db), log: (line) => console.error(line) });
  if (ap.queued && ap.enabled) {
    console.log(`\nauto-publish: ${ap.queued} queued · ${ap.published} sent to publish · ${ap.done} closed · ${ap.waiting} waiting` +
      (ap.failed ? ` · ${ap.failed} failed (kept)` : ""));
  } else if (!ap.enabled) {
    // The queue is not read while the switch is off (autoPublish.mjs), so there
    // is no count to print. It keeps filling; nothing is lost.
    console.log(`\nauto-publish: OFF (/config/shopifyAutoPublish/enabled) — queue not read`);
  }
} catch (e) {
  console.error(`  ⚠ auto-publish failed (${String(e?.message || e)}) — the queue is kept, the next tick retries`);
}

if (!ONLY && sweepDue && liveNow) {
    // ── THE INVENTORY BACKSTOP RIDES THIS TICK'S LIVE SET ────────────────────
    // The markers are the fast path; this is the one that does not depend on a
    // marker ever having been written. It runs on the search-index sweep's
    // CADENCE purely for the read: `liveNow` costs 747 KB and that sweep has
    // already paid for it this tick. It sits OUTSIDE that sweep's try/catch on
    // purpose — a Shopify blip in the backstop must not be mistaken for an
    // unfinished index sweep, which is what sharing the catch would do. A slice of MAX_PER_RUN products per due tick walks the whole shop
    // several times a day. Its cursor is a product id, so a product going live
    // or coming off never makes the pass skip or repeat one.
    //
    try {
      const back = await sweepInventoryBacklog(db, graphql, {
        livePids: liveNow,
        cursor: scanState?.inventoryCursor ?? null,
        commit: true,
        log: (line) => console.error(line),
      });
      inventoryCursor = back.nextCursor;
      inventoryCursorWritten = true;
      if (back.pushed || back.wrapped) {
        console.log(`inventory backstop: ${back.checked} checked · ${back.pushed} corrected` +
          (back.wrapped ? " · full pass complete, starting again next time" : ` · next from ${back.nextCursor}`));
      }
    } catch (e) {
      console.error(`  ⚠ inventory backstop failed (${String(e?.message || e)}) — the cursor is unchanged, the next sweep resumes there`);
    }
}

// ── THE PRICE BACKSTOP — Shopify's price for every live product, checked ────
// The markers are the fast path. This catches whatever they cannot: a marker
// lost to a failed trigger, a price typed in Shopify admin, an import. The app
// owns price, so a disagreement is always settled in the app's favour and
// logged (/shopify_sync/_priceLog/{pid}). Rides the live set the search-index
// sweep already paid for, on its own slower cadence: one Shopify bulk query and
// two tiny RTDB reads per live product.
if (!ONLY && liveNow && runStartedAt - (Number(scanState?.lastPriceSweepAt) || 0) >= PRICE_BACKSTOP_INTERVAL_MS) {
  try {
    const pb = await sweepPriceBackstop(db, graphql, {
      livePids: liveNow,
      commit: true,
      now: () => runStartedAt,
      log: (line) => console.log(line),
    });
    console.log(`price backstop: ${pb.checked} checked · ${pb.drifted} disagreed · ${pb.fixed} corrected` +
      (pb.failed ? ` · ${pb.failed} failed` : "") + (pb.refused ? " · REFUSED (over the cap — see above)" : ""));
    for (const r of pb.results) if (r.ok === false) console.error(`  ⚠ price ${r.pid}: ${r.why}`);
    // Stamped whenever the run COMPARED, even with failures or a refusal: a
    // standing failure is reported every 3 h, not re-paid every 30 minutes.
    // Only a run that threw before comparing leaves the stamp for a retry.
    priceSweptAt = runStartedAt;
  } catch (e) {
    console.error(`  ⚠ price backstop failed (${String(e?.message || e)}) — it runs again on the next sweep`);
  }
}

// ── LIVE MEDIA — photos and videos on products already on the shop ─────────
// Junid edits a live product's photos and videos in the app; this carries the
// change to Shopify on the next tick with no extra tap. Runs AFTER the intent
// batch and the sweeps, so a video transfer never holds up a publish.
//
// WHO IS LOOKED AT, WITHOUT A SHOPIFY CALL: products in this tick's changed
// set (`all` — a node edited in the app moves `updatedAt`) plus those carried
// forward on /shopify_sync/_mediaPending (videos queued, uploading or
// processing). For each, the node's own mediaSyncedSig is compared with its
// list first; equal and not pending = nothing to do, zero Shopify calls.
//
// Video BYTES are never sent here — media-video-runner.mjs (its own launchd
// job, one video at a time) sends them; this tick attaches what has arrived
// and polls. A failure never fails the tick: the product stays pending and
// the next tick resumes.
let mediaCursor = null;
if (COMMIT) try {
  const pendingNow = (await db.ref(MEDIA_PENDING_PATH).get()).val() || {};
  meter("media pending", pendingNow);
  // Products edited in this window first, then the carried-forward set from
  // a ROTATING start, so a long tail of videos still processing can never
  // starve a product behind it.
  const pendingKeys = Object.keys(pendingNow).sort();
  const rot = scanState?.mediaCursor ? pendingKeys.findIndex((p) => p > scanState.mediaCursor) : 0;
  const rotated = rot > 0 ? [...pendingKeys.slice(rot), ...pendingKeys.slice(0, rot)] : pendingKeys;
  const candidates = [...new Set([
    ...Object.entries(all).filter(([, n]) => hasMediaModel(n) && n?.state === "live").map(([p]) => p),
    ...rotated,
  ])].filter((p) => !ONLY || ONLY.has(p)).slice(0, MEDIA_PRODUCTS_PER_TICK);
  if (candidates.length) mediaCursor = candidates[candidates.length - 1];
  let touched = 0;
  for (const pid of candidates) {
    try {
      assertSafeSegment(pid, "productId");
      const node = (await db.ref(`${PUBLISH_PATH}/${pid}`).get()).val();
      const pending = !!pendingNow[pid];
      // A product off the shop (or with no list) waits for its next publish,
      // which re-plans everything — nothing is carried for it meanwhile.
      if (!needsLiveMediaSync(node, null, { pending })) {
        if (pending && !(node?.state === "live" && node?.liveState === "on" && hasMediaModel(node))) {
          await db.ref(`${MEDIA_PENDING_PATH}/${pid}`).remove();
        }
        continue;
      }
      const gid = (await db.ref(`${SYNC_PATH}/${pid}/shopifyProductId`).get()).val();
      if (!gid) { console.error(`  ⚠ media ${pid}: live but no Shopify mapping — left for the next publish`); continue; }
      const product = (await db.ref(`products/${pid}`).get()).val();
      // The ON path's title rule, exactly: the reviewed name while it is
      // trigger-free, else the lexicon's. Alt text is nothing else.
      let title = null;
      if (node.cleanName && isTriggerFree(node.cleanName)) title = String(node.cleanName).trim();
      else if (!node.cleanName && product) { const named = cleanTitleFor(product); if (!named.needsAI) title = named.title; }
      if (!title) { console.error(`  ⚠ media ${pid}: no valid listing name for the alt text — not pushed`); continue; }
      console.log(`\n▶ ${pid} media (live)`);
      touched += 1;
      const res = await syncProductMedia({ graphql, db, pid, gid, node, product, title, mode: "live", photoSource: photoSourceFor(pid),
                                           log: (line) => console.log(line) });
      for (const n of res.notes || []) console.log(`  media note: ${n}`);
      if (!res.ok && res.retryable === false) {
        // Retrying cannot help (no valid name, no photo first): say so once
        // and stop carrying it — the next edit of the list re-enters it.
        console.error(`  ⚠ media ${pid}: ${res.error} — not pushed; fix the list or the name`);
        await db.ref(`${MEDIA_PENDING_PATH}/${pid}`).remove();
      } else if (!res.ok) {
        console.error(`  ⚠ media ${pid}: ${res.error} — kept pending, the next tick retries`);
        await db.ref(`${MEDIA_PENDING_PATH}/${pid}`).set(true);
      } else {
        console.log(`  media ${pid}: ${res.pending ? "in progress (carried to the next tick)" : "in step with Shopify"}`);
      }
    } catch (e) {
      console.error(`  ⚠ media ${pid}: ${String(e?.message || e)} — kept pending, the next tick retries`);
      try { await db.ref(`${MEDIA_PENDING_PATH}/${pid}`).set(true); } catch { /* the next tick re-reads */ }
    }
  }
  if (touched) console.log(`\nmedia: ${touched} product(s) synced (video bytes are sent by com.marathon.shopifymediavideo)`);
} catch (e) {
  console.error(`  ⚠ media phase failed (${String(e?.message || e)}) — the next tick retries`);
}

// RTDB stores no empty object — writing `{}` deletes the key, which is exactly
// what an empty retry set should do, but the Admin SDK refuses `{}` in an
// update payload. Say `null` and mean it.
const emptyToNull = (o) => (o && Object.keys(o).length ? o : null);

// ── Persist the scan state ───────────────────────────────────────────────────
// Only a COMMIT run that scanned the whole shop (or scanned a window) may move
// the watermark, and it moves to the moment this run STARTED — never to "now",
// so an intent written while the run was in flight lands in the next window
// instead of being stepped over. `--pids` runs deliberately touch nothing: they
// are a surgical human command and must not tell the scheduler it is caught up.
if (COMMIT && !ONLY) {
  // Two kinds of unfinished work must survive to the next tick, and NEITHER
  // moved its node's `updatedAt`, so neither would reappear in the next window
  // on its own: a product whose apply FAILED, and a product the per-run CAP
  // never got to. They are carried by different mechanisms, on purpose.
  //
  //   · a failure rides the RETRY SET. Its `updatedAt` is stale by definition,
  //     so no window will ever find it again; it is read by id every tick.
  //   · cap-deferred work rides the WATERMARK, which simply does not advance
  //     past it. Putting it in the retry set instead — which this branch did at
  //     first — breaks twice over at scale: the retry set is capped, so a
  //     backlog bigger than the two caps together was dropped and left to the
  //     next full scan (3 hours, overnight); and since the trim keeps the
  //     newest and every deferred pid shares one timestamp, one bulk deferral
  //     evicted every standing failure at a stroke.
  const deferred = new Set(worklist.slice(capped.length).map((w) => w.pid));
  const carried = results.filter((r) => !r.ok && !r.blocked).map((r) => r.pid);
  // Retry pids are excluded: their `updatedAt` is stale, so one of them would
  // drag the watermark back and widen every window for as long as it failed.
  const unapplied = worklist.slice(capped.length)
    .filter((w) => !retryPids.includes(w.pid))
    .map((w) => w.node);
  // A retry pid is EVALUATED even when it never reaches the worklist. Its node
  // is read individually every tick, and that read can find the node deleted,
  // or find it already in the state it wants — in which case it produces no
  // worklist entry, so `capped` never names it. Counting only `capped` as
  // attempted would leave such a pid in the retry set for good: read every
  // tick forever, holding one of the bounded slots against a real failure that
  // needs it. Evaluated counts as attempted; only a pid the per-run cap
  // genuinely deferred is held back, and it is carried instead.
  const attempted = [...new Set([
    ...capped.map((w) => w.pid),
    ...retryPids.filter((pid) => !deferred.has(pid) && !unreadable.has(pid)),
  ])];
  // SAY SO WHEN THE WATERMARK DOES NOT ADVANCE. Two ways this loop can quietly
  // stop being incremental and nobody would know, because both LOOK like a
  // healthy full scan in the log:
  //   · a node in the backlog carries no usable `updatedAt`, so nextWatermark
  //     refuses to guess a bound and returns the previous one — correct, but if
  //     that previous one is null the next tick takes a full scan, and the tick
  //     after that, for as long as the node sits there;
  //   · a node stamped 0 (or negative) drags the watermark to -1, which
  //     planScan reads as "no watermark recorded" and answers with a full scan,
  //     for ever.
  // Neither is a correctness bug — both degrade to exactly the old behaviour —
  // but they are the failure this branch would never notice, so the tick names
  // the node responsible instead of silently paying the old price.
  const watermark = nextWatermark({ runStartedAt, unapplied, previousWatermark: scanState?.watermark ?? null });
  if (!(Number(watermark) > 0)) {
    const culprits = unapplied.filter((n) => !(Number(n?.updatedAt) > 0)).length;
    console.error(`  ⚠ the watermark did not advance (${JSON.stringify(watermark)})` +
      (culprits ? ` — ${culprits} node(s) in the backlog carry no usable updatedAt.` : ".") +
      " Every tick until this clears reads the WHOLE node, at the old price. A full scan will still apply the work;" +
      " what is lost is the cheap window, silently, so it is said out loud here.");
  }
  await writeReconcileState(db, {
    watermark,
    retry: emptyToNull(nextRetrySet({ previous: scanState?.retry, attempted, failedPids: carried, nowMs: runStartedAt })),
    ...(scanMode === "full" ? { lastFullScanAt: runStartedAt } : {}),
    // Three states, not two: finished (stamp it), ran-unfinished (CLEAR it, so
    // the next tick is due regardless of cadence), and never ran because it was
    // not due (leave it alone — clearing there would sweep every tick forever).
    ...(sweepRan ? { lastSweepAt: runStartedAt } : sweepUnfinished ? { lastSweepAt: null } : {}),
    ...(inventoryCursorWritten ? { inventoryCursor } : {}),
    ...(markerCursorWritten ? { markerCursor } : {}),
    ...(priceSweptAt ? { lastPriceSweepAt: priceSweptAt } : {}),
    ...(mediaCursor ? { mediaCursor } : {}),
    // What this reconciler understands. relist-in-stock.mjs refuses to write
    // a relistKeep intent unless a recent tick stamped this: an older
    // reconciler would ignore the flag and push the record's title and photos.
    features: { relistKeep: 1 },
    updatedAt: runStartedAt,
  });
}
console.log(`rtdb read this run: ~${rtdbBytes.toLocaleString()} B`);

// ── Report ───────────────────────────────────────────────────────────────────
console.log("\n══ RECONCILE REPORT ══");
for (const r of results) {
  console.log(r.ok ? `✓ ${r.pid}: ${r.note}` : `✗ ${r.pid}: ${r.why}`);
}
const failed = results.filter((r) => !r.ok && !r.waiting).length; // waiting on a price fix is not a failed tick
process.exit(failed ? 1 : 0);
