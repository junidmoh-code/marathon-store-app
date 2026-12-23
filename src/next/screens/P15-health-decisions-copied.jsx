// ─── P15-health: the Decision Queue's logic, COPIED WORD FOR WORD from src/components/stock/NoTargetQueue.jsx ─
// NoTargetQueue.jsx is GUARDED and exports only its drawn component. Under Junid's answer of 23 Dec 22:53
// (~/brain/briefs/S145-REDESIGN-guarded-yes-1223-2305.md) its logic is copied here, marked with its lines, and
// nothing in it is changed: the same cards, the same postpone, targets, distribution, exclude and transfer writes.
// NoTargetQueue.jsx is unchanged. Only the function line around the copy and its `return` are ours. Left out:
// lines 100-105 (pill, a style), 261-267 (the loading drawing; `loading` is returned instead) and the drawing from
// 404 on, except line 416 (newCount). P15-health.test.jsx compares every block with NoTargetQueue.jsx.
// Every write here is pressed only when its button is switched on (mayWrite, src/next/writes.js; keys dq-* in P15-health.jsx).
import React, { useMemo, useState } from "react";
import { ref, update } from "firebase/database";
import { database } from "../../firebase";
import { useStockCells, useStockTargets, useTargetDecisions, useEngineConfig } from "../../components/stock/useStock";
import { usePermissions } from "../../components/PermissionsContext";
import { isDeactivated } from "../../utils/deactivation";
import { applyMovement } from "../../components/stock/applyMovement";
import { encodeSizeKey } from "../../utils/sizeKey";
import { computeUnintroduced, stockedStandardSizes, destsFrom, effectiveRun, isBufferLike } from "../../components/stock/introduceExistingCore";
import { currentNetwork } from "../../utils/networkStore";
import { sectionOf, wallAllows } from "../../utils/networkRegistry";
import { useMySections } from "../../utils/useMySections";
import { nameOf, storeIds, solveHubsOfSection, solveHubFor, centralId, isCentral } from "../../components/stock/sectionRouting";
import { categoryPolicyLocs } from "../../components/stock/solvePlan";
import { serverNowIso, serverNowMs } from "../../utils/serverTime";
import { sizeRank } from "../../components/stock/hubSizeRank";

// ── COPIED from src/components/stock/NoTargetQueue.jsx lines 55-98, word for word ──
const locLabel = (l) => nameOf(l);
function allLocsFor(loc, canSee) {
  const N = currentNetwork();
  const own = sectionOf(N, loc);
  const home = sectionOf(N, "hub2");
  const secs = own ? [own] : [1, 2].sort((a, b) => (a === home ? -1 : b === home ? 1 : a - b));
  const out = [];
  for (const sec of secs) out.push(...storeIds(N, { section: sec }), ...solveHubsOfSection(N, sec, null, null));
  return [...out.filter((l) => (typeof canSee === "function" ? canSee(l) : true)), centralId(N)];
}
// Where a card's stock goes by default: a shop's to its own hub, a buffer
// hub's back to Central, Central's to the first buffer hub (Hub 2).
function defaultDestFor(loc) {
  const N = currentNetwork();
  if (isCentral(loc, N)) return solveHubsOfSection(N, sectionOf(N, "hub2"), null, null)[0] || "hub2";
  if (isBufferLike(loc, N)) return centralId(N);
  return solveHubFor(N, loc, null, null) || "hub2";
}
// Approved standard run (owner policy 2026-07-13, reduced) — single source of
// truth is introduceExisting.js; this import keeps the wizard prefill aligned.
const STANDARD_RUN = { S: 1, M: 2, L: 2, XL: 1, XXL: 1, XXXL: 1 };
// Numeric-aware ordering via hubSizeRank (imported at top): letters keep their
// historical ranks; shoe/waist sizes sort numerically after them instead of
// tying at 99 and rendering in arbitrary map order (12/13 would land anywhere).

const isClothing = (p) =>
  p?.productType === "clothing" ||
  (!p?.productType && (p?.sizes || []).some((s) => /^(XS|S|M|L|XL|XXL|XXXL)$/i.test(String(s))));

// Documented copy of functions/lib/refill-engine.cjs stockFingerprint — MUST
// stay in lockstep (the engine compares this to decide when an "ignore until
// inventory changes" decision has expired).
function stockFingerprint(allStock, pid) {
  const parts = [];
  for (const loc of Object.keys(allStock || {}).sort()) {
    const bySize = allStock[loc]?.[pid];
    if (!bySize) continue;
    for (const size of Object.keys(bySize).sort()) {
      const q = Number(bySize[size]?.qty) || 0;
      if (q !== 0) parts.push(`${loc}:${encodeSizeKey(size)}:${q}`);
    }
  }
  return parts.join("|") || "empty";
}
// ── end of the copy of lines 55-98 ──

// NoTargetQueue's logic as a hook; its parameter is the component's own `products = []` (line 107).
export function useDecisionQueue({ products = [] }) {
// ── COPIED from src/components/stock/NoTargetQueue.jsx lines 108-259, word for word ──
  const allStock = useStockCells();
  const allTargetsRaw = useStockTargets();   // null until the listener answers
  const allTargets = allTargetsRaw || {};
  const decisions = useTargetDecisions() || {};
  const engineConfig = useEngineConfig();
  const dests = useMemo(() => destsFrom(engineConfig), [engineConfig]);
  // Which sections this viewer may see (the registry is read through the
  // same hook, so a change to /network re-renders the cards).
  const { canSee, registry: network } = useMySections();
  // Never classify against half-loaded data: with targets still null EVERY
  // product would render as a wrong card for a moment.
  const loading = allTargetsRaw == null || !allStock || !Object.keys(allStock).length;
  const { permRecord, isSuperAdmin } = usePermissions();
  const actorRole = isSuperAdmin ? "admin" : (permRecord?.stockRole || null);
  const isAdmin = actorRole === "admin";
  const canTransfer = ["store", "warehouse", "admin"].includes(actorRole);

  const [openKey, setOpenKey] = useState(null);
  const [action, setAction] = useState({});     // key → "wizard" | "targets" | "transfer" | "later"
  const [edits, setEdits] = useState({});       // `${key}|${size}` → value
  const [locsOn, setLocsOn] = useState({});     // `${key}|${loc}` → false (default true)
  const [destPick, setDestPick] = useState({});
  const [busyKey, setBusyKey] = useState(null);
  const [doneMsg, setDoneMsg] = useState(null);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const sumAt = (loc, pid) => Object.values(allStock?.[loc]?.[pid] || {}).reduce((t, c) => t + Math.max(Number(c?.qty) || 0, 0), 0);

  const decisionActive = (loc, pid) => {
    const d = decisions?.[loc]?.[pid];
    if (!d) return false;
    if (d.decision === "keep") return true;
    if (d.decision === "snooze") return Date.parse(d.until || 0) > serverNowMs();
    if (d.decision === "until_change") return d.fingerprint === stockFingerprint(allStock, pid);
    return false;
  };

  const cards = useMemo(() => {
    const out = [];
    if (loading) return out;
    // CATEGORY-MAPPED = ALREADY DECIDED (2026-08-13). The category policy
    // governs a product with no explicit row, and it survives the kill switch
    // — so a mapped product must never be offered as a manual decision here.
    // Mirrors the engine's managedHere fix (same review, PR #352): the moment
    // the 136 old-number rows fall through to the map, their products would
    // otherwise flood this queue as row-less "decisions". Per-size entries
    // decide every declared size; one-size entries decide the "_" cell (the
    // blind-spot loop below filters that size rather than the whole product,
    // because its letter cells genuinely stay the run's business).
    const policy = engineConfig?.categoryPolicy;
    const mappedAt = (pid, loc) => categoryPolicyLocs(policy, byId.get(pid)?.categoryKey).includes(loc);
    const mappedAnywhere = (pid) => categoryPolicyLocs(policy, byId.get(pid)?.categoryKey).length > 0;
    const mappedPerSize = (pid) => policy?.[byId.get(pid)?.categoryKey]?.perSize === true;
    // GENUINELY NEW at Central — no targets anywhere AND never circulated.
    // Circulation evidence is cell PRESENCE, not quantity (lockstep with the
    // engine): a sold-to-zero destination cell still proves the product was
    // out in the network, so it can never flip back to "NEW".
    for (const [pid, bySize] of Object.entries(allStock?.central || {})) {
      const p = byId.get(pid);
      if (!isClothing(p)) continue;
      if (isDeactivated(p)) continue;   // retired finished line — no decision is owed on it
      if (mappedAnywhere(pid)) continue;   // the category already decided
      if (dests.some((d) => allTargets?.[d]?.[pid])) continue;
      if (dests.some((d) => Object.keys(allStock?.[d]?.[pid] || {}).length)) continue;
      if (decisionActive("central", pid)) continue;
      const sizes = Object.entries(bySize || {})
        .map(([size, c]) => ({ size, qty: Math.max(Number(c?.qty) || 0, 0) }))
        .filter((s) => s.qty > 0).sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
      if (!sizes.length) continue;
      out.push({
        key: `central|${pid}`, loc: "central", pid, isNew: true,
        name: p?.name || pid, photo: p?.photoUrl, sizes,
        units: sizes.reduce((t, s) => t + s.qty, 0),
        network: allLocsFor("central", canSee).map((l) => ({ loc: l, units: sumAt(l, pid) })),
      });
    }
    // Remaining GENUINE decisions at managed locations: numeric-size products
    // (no approved standard quantities) and assortment leftovers (targets exist
    // elsewhere, none here). Standard-size circulating products are handled by
    // the Introduce Existing migration and are deliberately absent.
    for (const loc of dests) {
      for (const [pid, bySize] of Object.entries(allStock?.[loc] || {})) {
        const p = byId.get(pid);
        if (!isClothing(p)) continue;
        if (isDeactivated(p)) continue;   // retired finished line — no decision is owed on it
        if (mappedAt(pid, loc)) continue;   // the category already decided here
        if (allTargets?.[loc]?.[pid]) continue;
        const introducedElsewhere = dests.some((d) => allTargets?.[d]?.[pid]);
        if (!introducedElsewhere && stockedStandardSizes(allStock, pid).length) continue; // → migration
        if (decisionActive(loc, pid)) continue;
        const sizes = Object.entries(bySize || {})
          .map(([size, c]) => ({ size, qty: Math.max(Number(c?.qty) || 0, 0) }))
          .filter((s) => s.qty > 0).sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
        if (!sizes.length) continue;
        out.push({
          key: `${loc}|${pid}`, loc, pid, isNew: false, noStandard: !introducedElsewhere,
          name: p?.name || pid, photo: p?.photoUrl, sizes,
          units: sizes.reduce((t, s) => t + s.qty, 0),
          network: allLocsFor(loc, canSee).map((l) => ({ loc: l, units: sumAt(l, pid) })),
        });
      }
    }
    // SIZE-SCOPED blind spot (lockstep with the engine's guard; WIDENED
    // 2026-07-13): EVERY stocked size lacking a target under a managed product
    // surfaces — numeric sizes AND standard sizes that arrived after the
    // product was introduced (a new "S" of a product migrated on M/L would
    // otherwise never generate a refill, silently, forever). Hub 2 cards also
    // pick up new sizes stocked at Central with no target anywhere — new sizes
    // land upstream first and must surface at the buffer to start flowing.
    for (const loc of dests) {
      for (const [pid, byTarget] of Object.entries(allTargets?.[loc] || {})) {
        const p = byId.get(pid);
        if (!isClothing(p)) continue;
        if (isDeactivated(p)) continue;   // retired finished line — no decision is owed on it
        if (mappedAt(pid, loc) && mappedPerSize(pid)) continue;   // every declared size decided
        if (decisionActive(loc, pid)) continue;
        const sizes = Object.entries(allStock?.[loc]?.[pid] || {})
          .map(([size, c]) => ({ size, qty: Math.max(Number(c?.qty) || 0, 0) }))
          .filter((s) => s.qty > 0 && !byTarget[encodeSizeKey(s.size)])
          // a one-size map entry decides the "_" cell — its letter cells stay
          // the run's business exactly as before.
          .filter((s) => !(mappedAt(pid, loc) && encodeSizeKey(s.size) === "_"));
        // A BUFFER hub (Hub 2; Hub 3 for Section 1) also owns the sizes
        // Central holds that no location on ITS side of the wall targets.
        if (isBufferLike(loc)) {
          const seen = new Set(sizes.map((s) => encodeSizeKey(s.size)));
          for (const [size, c] of Object.entries(allStock?.central?.[pid] || {})) {
            const sk = encodeSizeKey(size);
            if (seen.has(sk) || byTarget[sk]) continue;
            if ((Number(c?.qty) || 0) > 0 && !dests.some((d) => wallAllows(currentNetwork(), loc, d) && allTargets?.[d]?.[pid]?.[sk])) {
              sizes.push({ size, qty: Math.max(Number(c?.qty) || 0, 0), atCentral: true });
            }
          }
        }
        sizes.sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
        if (!sizes.length) continue;
        out.push({
          key: `${loc}|${pid}|sizes`, loc, pid, isNew: false, noStandard: true,
          name: p?.name || pid, photo: p?.photoUrl, sizes,
          units: sizes.reduce((t, s) => t + s.qty, 0),
          network: allLocsFor(loc, canSee).map((l) => ({ loc: l, units: sumAt(l, pid) })),
        });
      }
    }
    return out.sort((a, b) => (a.isNew === b.isNew ? b.units - a.units : a.isNew ? -1 : 1));
  }, [loading, allStock, allTargets, decisions, byId, dests, engineConfig, canSee, network]);

  // Pointer only — migration lives on the Health screen, not in this queue.
  const migratableCount = useMemo(
    () => (loading ? 0 : computeUnintroduced(allStock, allTargets, byId, dests, engineConfig?.categoryPolicy).filter((i) => i.migratable).length),
    [loading, allStock, allTargets, byId, dests, engineConfig],
  );
// ── end of the copy of lines 108-259 ──
// (lines 261-267 draw the loading state: left out, `loading` is returned)
// ── COPIED from src/components/stock/NoTargetQueue.jsx lines 269-402, word for word ──
  // ── shared decision writers ──────────────────────────────────────────────────
  const finish = (card, text) => { setDoneMsg({ name: card.name, text }); setBusyKey(null); };

  const postpone = async (card, days) => {
    if (busyKey) return;
    setBusyKey(card.key);
    const d = days
      ? { decision: "snooze", until: new Date(serverNowMs() + days * 864e5).toISOString(), decidedAt: serverNowIso() }
      : { decision: "until_change", fingerprint: stockFingerprint(allStock, card.pid), decidedAt: serverNowIso() };
    try {
      await update(ref(database), { [`stock_targets_decisions/${card.loc}/${card.pid}`]: d });
      finish(card, days ? `snoozed — returns in ${days} days` : "ignored until its stock moves again");
    } catch (e) { finish(card, `write failed — ${String(e?.message || e)}`); }
  };

  // The wizard's steppers define the SHOP quantities. Hub 2 — when ticked on a
  // NEW-product introduction — always receives its own deeper BUFFER run
  // (effectiveRun), never the shop numbers: the buffer supplies both stores.
  // Editing a stepper therefore never under-fills Hub 2.
  const targetOf = (card, size) => Math.max(0, Number(edits[`${card.key}|${size}`] ?? (STANDARD_RUN[size] ?? 1)) || 0);
  const targetFor = (card, size, loc) =>
    (card.isNew && isBufferLike(loc))
      ? Math.max(0, Number(effectiveRun(engineConfig, loc)[String(size).toUpperCase()] ?? 1) || 0)
      : targetOf(card, size);
  const locEnabled = (card, loc) => locsOn[`${card.key}|${loc}`] !== false;

  // Suggested initial distribution: deal each enabled location its target from
  // Central's pool, in order, never exceeding what Central actually has.
  const distributionOf = (card) => {
    const remaining = Object.fromEntries(card.sizes.map((s) => [s.size, s.qty]));
    const perLoc = [];
    for (const loc of dests) {
      if (!locEnabled(card, loc)) continue;
      const lines = [];
      for (const s of card.sizes) {
        const want = targetFor(card, s.size, loc);
        const give = Math.max(0, Math.min(want, remaining[s.size]));
        if (give > 0) lines.push({ size: s.size, qty: give });
        remaining[s.size] -= give;
      }
      if (lines.length) perLoc.push({ loc, lines });
    }
    return { perLoc, remaining };
  };

  const saveTargets = async (card, { distribute }) => {
    if (busyKey || !isAdmin) return;
    setBusyKey(card.key);
    const now = serverNowIso();
    const upd = {};
    const locs = card.isNew ? dests.filter((l) => locEnabled(card, l)) : [card.loc];
    for (const loc of locs) {
      for (const s of card.sizes) {
        const t = targetFor(card, s.size, loc);
        upd[`stock_targets/${loc}/${card.pid}/${encodeSizeKey(s.size)}`] = {
          target: t, minQty: Math.ceil(t / 2), source: "manual",
          batchId: "decision-queue", approvedBy: "decision-queue", approvedAt: now,
        };
      }
    }
    try {
      await update(ref(database), upd);
    } catch (e) { return finish(card, `target write failed — ${String(e?.message || e)}`); }

    if (!distribute) return finish(card, `targets set for ${locs.map((l) => locLabel(l)).join(", ")} — engine takes over`);

    // Initial distribution: generate every Central→location transfer.
    const { perLoc } = distributionOf(card);
    const batch = `intro_${serverNowMs().toString(36)}`;
    let moved = 0; const failed = [];
    for (const { loc, lines } of perLoc) {
      for (const { size, qty } of lines) {
        let res;
        try {
          res = await applyMovement({
            type: "transfer_out", productId: card.pid, size, qty,
            from: "central", to: loc, actorRole,
            reason: "initial_distribution",
            movementId: `${batch}_${loc}_${card.pid}_${encodeSizeKey(size)}`,
            link: { transferId: batch },
          });
        } catch (e) { res = { ok: false, reason: String(e?.message || e) }; }
        if (res.ok) moved += qty; else failed.push(`${locLabel(loc)} ${size}: ${res.reason}`);
      }
    }
    finish(card, failed.length
      ? `targets saved · ${moved} units distributed · failed: ${failed.join(" · ")}`
      : `introduced — targets saved, ${moved} units distributed, engine takes over`);
  };

  const excludeHere = async (card) => {
    if (busyKey || !isAdmin) return;
    setBusyKey(card.key);
    const now = serverNowIso();
    const upd = {};
    const locs = card.isNew ? dests.filter((l) => locEnabled(card, l)) : [card.loc];
    for (const loc of locs) {
      for (const s of card.sizes) {
        upd[`stock_targets/${loc}/${card.pid}/${encodeSizeKey(s.size)}`] = {
          target: 0, minQty: 0, source: "excluded", batchId: "decision-queue", approvedBy: "decision-queue", approvedAt: now,
        };
      }
    }
    try {
      await update(ref(database), upd);
      finish(card, `excluded from ${locs.map((l) => locLabel(l)).join(", ")} — surplus flows to Excess`);
    } catch (e) { finish(card, `write failed — ${String(e?.message || e)}`); }
  };

  const transfer = async (card) => {
    if (busyKey || !canTransfer) return;
    const dest = destPick[card.key] || defaultDestFor(card.loc);
    const lines = card.sizes
      .map((s) => ({ s, qty: Math.max(0, Math.min(Number(edits[`${card.key}|t|${s.size}`] ?? s.qty) || 0, s.qty)) }))
      .filter((l) => l.qty > 0);
    if (!lines.length) return;
    setBusyKey(card.key);
    const batch = `ntq_${serverNowMs().toString(36)}`;
    let moved = 0; const failed = [];
    for (const { s, qty } of lines) {
      let res;
      try {
        res = await applyMovement({
          type: "transfer_out", productId: card.pid, size: s.size, qty,
          from: card.loc, to: dest, actorRole,
          reason: "network_rebalance",
          movementId: `${batch}_${card.pid}_${encodeSizeKey(s.size)}`,
          link: { transferId: batch },
        });
      } catch (e) { res = { ok: false, reason: String(e?.message || e) }; }
      if (res.ok) moved += qty; else failed.push(`${s.size}: ${res.reason}`);
    }
    finish(card, failed.length ? `${moved} moved · failed: ${failed.join(" · ")}` : `${moved} units → ${locLabel(dest)} ✓`);
  };
// ── end of the copy of lines 269-402 ──
// ── COPIED from src/components/stock/NoTargetQueue.jsx lines 416-416, word for word ──
  const newCount = cards.filter((c) => c.isNew).length;
// ── end of the copy of lines 416-416 ──
  return {
    allStock, dests, canSee, loading, actorRole, isAdmin, canTransfer, openKey, setOpenKey, action, setAction, edits, setEdits,
    locsOn, setLocsOn, destPick, setDestPick, busyKey, doneMsg, byId, cards, migratableCount, newCount,
    postpone, targetOf, targetFor, locEnabled, distributionOf, saveTargets, excludeHere, transfer,
  };
}
export { locLabel, allLocsFor, defaultDestFor };
