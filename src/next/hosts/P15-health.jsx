// ─── P15-health: the reads and sums behind Inventory Health and Attention (S145-REDESIGN) ─
// Unseen components that run the logic of today's screens, so a list and its detail share one set of
// listeners, and the reads stop when the job is closed (BUILDING.md step 5).
//
// INVENTORY HEALTH. src/components/stock/HealthView.jsx is a GUARDED file. Its first part (reads, sums, the
// counts on its cards) is locked inside the component and not exported. Under Junid's answer of 23 Dec 22:53
// (~/brain/briefs/S145-REDESIGN-guarded-yes-1223-2305.md) it is COPIED HERE WORD FOR WORD, marked with the
// source lines, and nothing in it is changed. HealthView.jsx itself is unchanged. If HealthView changes, this
// copy must be taken again from it: the test P15-health.test.jsx compares the copied text with the file.
//
// ATTENTION. AttentionView.jsx is not guarded: its first part is lifted (AttentionView.engine.jsx) and imported.
import { useEffect, useMemo, useState } from "react";
import {
  useStockExceptions, useStrandedTransit, useEngineShadow, useEngineOpen, useEngineRuns,
  useEngineConfig, useRefillRequests, useStockCells,
  useStockTargetsState,
  useTransfers, useRetryState,
  useRefusalWriteoffs, useRefusalWriteoffDigestStatus,
} from "../../components/stock/useStock";
import { writeoffRows, digestStatusLine } from "../../components/stock/refusalWriteoffsCore";
import { STALE_TRANSIT_HOURS } from "../../components/stock/transitLanes";
import { computeUnintroduced, destsFrom, isBufferLike } from "../../components/stock/introduceExistingCore";
import { usePermissions } from "../../components/PermissionsContext";
import { GRAY, GREEN, RED, AMBER } from "../../components/stock/ui";
import { nameOf, isStore, solveHubFor } from "../../components/stock/sectionRouting";
import { isLive } from "../../utils/networkRegistry";
import { currentNetwork } from "../../utils/networkStore";
import { serverNowMs } from "../../utils/serverTime";
import { useAttentionEngine } from "../../components/stock/AttentionView.engine.jsx";
import { createHost } from "../engine";

// ── COPIED from src/components/stock/HealthView.jsx lines 53-77, word for word ──
const LOC_LABEL = { "marathon-pe": "Marathon PE", trophy: "Trophy", hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3", "marathon-pine": "Pine", central: "Central" };
// A location this map does not name (Concrete, the Concrete Stockroom, any
// location added later) is named by the network registry.
const locLabel = (l) => LOC_LABEL[l] || nameOf(l);
// A BUFFER hub is Hub 2 or a hub declared to be like it (Hub 3, the Concrete
// Stockroom): Central restocks it and it feeds its section's shops. Hub 1 is
// not one — it has always been counted with the shop legs here. LIVE only: a
// hub that has not been counted in gets nothing automatic, so until it is
// live its rows (if a person raised any) stay where they always were.
const bufferDest = (d) => isBufferLike(d) && isLive(currentNetwork(), d);
// The hub a shop's leg comes from: its own back-stock hub.
const feederOf = (d) => (isStore(d) ? (solveHubFor(undefined, d, null, null) || "hub2") : "hub2");
const MODE_COLOR = { off: GRAY, shadow: AMBER, live: GREEN };
// Numeric-aware ordering via hubSizeRank (imported at top): letters keep their
// historical ranks; shoe/waist sizes sort numerically after them instead of
// tying at 99 and rendering in arbitrary map order (12/13 would land anywhere).

function fmtTs(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const today = new Date(serverNowMs()).toDateString() === d.toDateString();
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return today ? hm : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${hm}`;
}
// ── end of the copy of lines 53-77 ──

// ── COPIED from src/components/stock/HealthView.jsx lines 260-269, word for word ──
// Group flat exception items into per-product cards.
function groupByProduct(items, keyFields) {
  const byPid = new Map();
  for (const it of items || []) {
    const pid = it.pid;
    if (!byPid.has(pid)) byPid.set(pid, []);
    byPid.get(pid).push(it);
  }
  return [...byPid.entries()];
}
// ── end of the copy of lines 260-269 ──

// HealthView's first part, as a hook. Its parameter is HealthView's own `products = []`; `screen` (line 272) is
// which drill-in is open, drawing, and stays with the screens.
function useHealthViewCopy({ products = [] }) {
// ── COPIED from src/components/stock/HealthView.jsx lines 273-407, word for word ──
  const exceptions = useStockExceptions();
  // Units the hold lane parked in stock/in_transit that the hourly sweep could
  // NOT land by itself (a deleted product, a phantom line) — the one place
  // those refusals are read (FULFIL-CREDIT-GAP.md; Fable-vs-spec review, PR #602).
  const strandedState = useStrandedTransit();
  const strandedTransit = strandedState.value;
  const strandedKnown = strandedState.settled && !strandedState.error && !!strandedTransit;
  const strandedRows = useMemo(() => [
    ...((strandedTransit?.refusals) || []).map((r) => ({ ...r, kind: "refused" })),
    ...((strandedTransit?.failures) || []).map((r) => ({ ...r, kind: "failed" })),
    ...((strandedTransit?.pending) || []).map((r) => ({ ...r, kind: "pending" })),
  ], [strandedTransit]);
  const strandedNeedsHuman = strandedRows.filter((r) => r.kind !== "pending").length;
  const shadow = useEngineShadow();
  const openEngine = useEngineOpen();
  const runs = useEngineRuns(8);
  const config = useEngineConfig();
  const openRequests = useRefillRequests("open");
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const allStock = useStockCells();   // live — drives Negative Inventory truthfully
  // Value AND load/error state: NetworkTransfer gates Solve on the targets read,
  // so it needs to tell "not answered yet" from "answered with nothing" from
  // "could not read" — three states a bare null conflates. `allTargetsRaw` keeps
  // its exact previous meaning for everything below.
  const targetsState = useStockTargetsState();
  const allTargetsRaw = targetsState.value;   // null until the listener answers
  const allTargets = allTargetsRaw || {};
  // Live count of existing products awaiting the one-tap engine migration
  // (v8) — live like Negative Inventory, so the card clears the moment the
  // migration lands instead of lagging a scan cycle. Until stock AND targets
  // have both loaded, fall back to the scan snapshot count (never classify
  // against half-loaded data — with targets null EVERYTHING looks unintroduced).
  const stockReady = allTargetsRaw != null && allStock && Object.keys(allStock).length > 0;
  const migratableLive = useMemo(
    () => (stockReady ? computeUnintroduced(allStock, allTargets, byId, destsFrom(config), config?.categoryPolicy).filter((i) => i.migratable).length : null),
    [stockReady, allStock, allTargets, byId, config],
  );

  // Live negative clothing cells across the whole network (never the snapshot:
  // the scan exceptions lag up to an hour, which made fixed cells look unfixed).
  const liveNegatives = useMemo(() => {
    if (!allStock || !Object.keys(allStock).length) return null; // still loading
    const isClothingP = (p) => p?.productType === "clothing" ||
      (!p?.productType && (p?.sizes || []).some((s) => /^(XS|S|M|L|XL|XXL|XXXL)$/i.test(String(s))));
    const out = [];
    for (const [loc, byPid] of Object.entries(allStock)) {
      for (const [pid, bySize] of Object.entries(byPid || {})) {
        if (!isClothingP(byId.get(pid))) continue;
        for (const [size, cell] of Object.entries(bySize || {})) {
          const qty = Number(cell?.qty) || 0;
          if (qty < 0) out.push({ loc, pid, size, qty });
        }
      }
    }
    return out;
  }, [allStock, byId]);
  const { permRecord, isSuperAdmin } = usePermissions();
  const actorRole = isSuperAdmin ? "admin" : (permRecord?.stockRole || null);
  // WRITTEN OFF AFTER REFUSAL (2026-09-23) — Junid only. The read is never
  // opened for anyone else; staff see nothing new on this screen.
  const writeoffState = useRefusalWriteoffs(isSuperAdmin);
  const digestStatus = useRefusalWriteoffDigestStatus(isSuperAdmin);
  // A minute tick, so a tab left open still turns red when the digest goes
  // stale or a check never finishes — with no database change to re-render it
  // (CodeRabbit, #644). Super admin only, like the card.
  const [digestNowMs, setDigestNowMs] = useState(() => serverNowMs());
  useEffect(() => {
    if (!isSuperAdmin) return undefined;
    const id = setInterval(() => setDigestNowMs(serverNowMs()), 60_000);
    return () => clearInterval(id);
  }, [isSuperAdmin]);
  const digestLine = digestStatus.settled
    ? (digestStatus.error ? { tone: "fail", text: "Could not read how the daily email went." } : digestStatusLine(digestStatus.value, digestNowMs))
    : null;
  const writeoffList = useMemo(() => writeoffRows(writeoffState.value), [writeoffState.value]);
  const nameOf = (pid) => byId.get(pid)?.name || pid || "—";

  const ex = exceptions || {};
  const items = (k) => ex[k]?.items || [];
  const count = (k) => ex[k]?.count || 0;
  const lastRun = runs[0];
  const heldForReceive = Number(lastRun?.counts?.receiveHold?.intents) || 0;

  const managed = ex.stats?.managedCells || 0;
  const score = managed ? Math.max(0, Math.round(100 * (1 - count("belowTarget") / managed))) : null;
  const scoreTone = score == null ? GRAY : score >= 80 ? GREEN : score >= 50 ? AMBER : RED;

  const shadowCards = useMemo(() => {
    let n = 0;
    for (const byPid of Object.values(shadow || {})) for (const bySize of Object.values(byPid || {})) n += Object.keys(bySize || {}).length;
    return n;
  }, [shadow]);
  const openCount = useMemo(() => {
    let n = 0;
    for (const byPid of Object.values(openEngine || {})) for (const bySize of Object.values(byPid || {})) n += Object.keys(bySize || {}).length;
    return n;
  }, [openEngine]);
  // Store-leg pipeline (shadow previews + live open intents, hub2 excluded) —
  // these are the requests sitting in Warehouse → Clothing.
  const storeWaiting = useMemo(() => {
    let n = 0;
    for (const node of [shadow, openEngine]) {
      for (const [dest, byPid] of Object.entries(node || {})) {
        if (bufferDest(dest)) continue;
        for (const bySize of Object.values(byPid || {})) n += Object.keys(bySize || {}).length;
      }
    }
    return n;
  }, [shadow, openEngine]);
  const centralQueue = openRequests.filter((r) => bufferDest(r.requestingLocation)).length;
  // Transit lanes (2026-07-19): cross-building sends parked in the in_transit
  // holding. Stale = unreceived past the threshold, or short-received awaiting
  // an admin resolution — either way someone should chase a physical box.
  const allTransfers = useTransfers();
  const retryState = useRetryState();
  const transitOpen = useMemo(() => allTransfers.filter((t) => t.status && t.status !== "received"), [allTransfers]);
  const transitStale = useMemo(() => transitOpen.filter((t) => {
    if (t.status === "discrepancy") return true;
    const at = Date.parse(t.createdAt || "");
    return Number.isFinite(at) && serverNowMs() - at > STALE_TRANSIT_HOURS * 3600e3;
  }).length, [transitOpen]);
  // ("Needs Review" was removed 2026-07-12 v3 — the confidence signal still
  // feeds /stock_confidence for future use, but every dashboard card must lead
  // to an action, and a score without a workflow didn't.)

  const modeSummary = (() => {
    const modes = Object.values(config?.mode || {});
    if (!config) return "…";
    if (!config.enabled) return "OFF";
    if (modes.every((m) => m === "live")) return "LIVE";
    if (modes.some((m) => m === "live")) return "PARTIAL";
    if (modes.some((m) => m === "shadow")) return "SHADOW";
    return "OFF";
  })();
  const modeTone = modeSummary === "LIVE" ? GREEN : modeSummary === "OFF" ? RED : AMBER;
// ── end of the copy of lines 273-407 ──
  return {
    exceptions, strandedState, strandedTransit, strandedKnown, strandedRows, strandedNeedsHuman, shadow, openEngine, runs, config,
    openRequests, byId, allStock, targetsState, migratableLive, liveNegatives, permRecord, isSuperAdmin, actorRole, writeoffState,
    digestStatus, digestNowMs, digestLine, writeoffList, nameOf, ex, items, count, lastRun, heldForReceive, managed, score, scoreTone,
    shadowCards, openCount, storeWaiting, centralQueue, allTransfers, retryState, transitOpen, transitStale, modeSummary, modeTone,
  };
}
// What the screens use from the module level of HealthView, from the same copy.
export { LOC_LABEL, locLabel, bufferDest, feederOf, MODE_COLOR, fmtTs, groupByProduct };

const health = createHost(({ app }) => useHealthViewCopy({ products: app?.products }));
export const HealthHost = health.Host, useHealth = health.use;

// Attention: AttentionView's own first part, lifted word for word (AttentionView.engine.jsx): the same reads, the
// same filter state, the same rows, totals and paging, the same movement read for Dead Stock and its Refresh.
const attention = createHost(({ app, onExit }) => useAttentionEngine({ products: app?.products, onExit }));
export const AttentionHost = attention.Host, useAttention = attention.use;
