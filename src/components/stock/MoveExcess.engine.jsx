// ─── ENGINE of MoveExcess.jsx ───
// Moved out of MoveExcess.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useMoveExcessEngine: moving excess stock to a hub or to Central
import { useEffect, useMemo, useState } from "react";
import { ref, get } from "firebase/database";
import { database } from "../../firebase";
import { useStockCells, useStockTargets, useRefillRequests, useEngineConfig, useStockHeld } from "./useStock";
import { applyMovement } from "./applyMovement";
import { encodeSizeKey } from "../../utils/sizeKey";
import { BLUE_L, FONT } from "./ui";
import { openPickList } from "../../print/pickList";
import { serverNowMs } from "../../utils/serverTime";
import { setUpdateBusy } from "../../update/updateChecker";
import { useMySections } from "../../utils/useMySections";
import { computeMoveExcessCards, excessSources, isBufferHub } from "./moveExcessCore";
import { nameOf, centralId } from "./sectionRouting";
import { isLive } from "../../utils/networkRegistry";
import { numberRank } from "../../utils/productSearch";

/*@lift core1*/

const STORE_EXCESS_MIN = 2;   // keep in sync with config.storeExcessMinUnits
// Numeric-aware ordering via hubSizeRank (imported at top): letters keep their
// historical ranks; shoe/waist sizes sort numerically after them instead of
// tying at 99 and rendering in arbitrary map order (12/13 would land anywhere).

// Shelf-order categories (owner request 2026-07-13): staff work one physical
// section at a time — all tracksuits together, all tees together — instead of
// hopping shelf-to-shelf product by product. Name-based, first match wins.
const GARMENT_TYPES = [
  ["Tracksuits", /track\s*suit|tracksuit/i],
  ["Hoodies & Sweats", /hoodie|sweatshirt|sweater|crewneck|fleece(?!.*track)/i],
  ["Jackets & Puffers", /jacket|puffer|windbreaker|coat|varsity/i],
  ["T-Shirts & Polos", /t[- ]?shirt|\btee\b|polo/i],
  ["Jerseys", /jersey|\bkit\b/i],
  ["Jeans & Pants", /jean|denim|cargo|pant|trouser|chino/i],
  ["Shorts", /short/i],
];
const garmentType = (name) => (GARMENT_TYPES.find(([, re]) => re.test(String(name || ""))) || ["Other"])[0];
const GARMENT_ORDER = [...GARMENT_TYPES.map(([g]) => g), "Other"];/*@end core1*/

export {
  STORE_EXCESS_MIN, GARMENT_TYPES, garmentType, GARMENT_ORDER,
};

export function useMoveExcessEngine({ products = [], actorRole }) {/*@lift useMoveExcessEngine*/
  const allStock = useStockCells();          // { loc: { pid: { rawSize: cell } } }
  const allTargets = useStockTargets();      // { loc: { pid: { encodedSize: {target} } } }
  // Open engine requests already bringing stock toward a deficit — WITHOUT
  // netting these, a store card would route excess to a Hub 2 need that a
  // Central fulfilment is about to cover (over-delivery → ping-pong hop back).
  const openRequests = useRefillRequests("open");
  // Held central→hub credits (count-integrity hold lane): a fulfilled-but-
  // unreleased box is inbound to its hub exactly like an open request — the
  // netting must not route store excess at a need a parked box already covers.
  const heldLines = useStockHeld();
  const engineConfig = useEngineConfig();
  // WHICH LOCATIONS, AND WHERE EACH ONE'S ROUTE LEADS (moveExcessCore.js): the
  // engine's configured routes exactly as before, plus the registry's stores
  // and hubs the config does not name yet — a location that is not live is
  // listed so its excess can be sent back to Central by hand. A viewer sees
  // only their own sections' additions.
  const { registry: network, canSee } = useMySections();
  const { sources, routes: routesCfg } = useMemo(
    () => excessSources(network, engineConfig?.routes, { canSee }),
    [network, engineConfig, canSee],
  );
  const CENTRAL = centralId(network);
  const label = (l) => nameOf(l, network);
  // A buffer hub (Hub 2; Hub 3 for Section 1) only ever sends to Central.
  const bufferHub = (loc) => isBufferHub(loc, sources, routesCfg);
  // The hub a store's excess goes back to — its OWN route, never a default.
  const hubDestOf = (loc) => routesCfg[loc] || CENTRAL;
  const storeMin = Number(engineConfig?.storeExcessMinUnits) || STORE_EXCESS_MIN;
  const [edits, setEdits] = useState({});    // `${loc}|${pid}|${size}` → qty
  const [busy, setBusy] = useState(false);   // card key being transferred | false
  const [lastResult, setLastResult] = useState(null);
  const [movedTotal, setMovedTotal] = useState(0);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  // The cards (moveExcessCore.js): the deficit pool is PER SECTION — a surplus
  // covers needs only in its own section, the rest goes back to Central.
  const cards = useMemo(() => computeMoveExcessCards({
    allStock, allTargets, byId, openRequests, heldLines, sources, routes: routesCfg, storeMin, network,
  }), [allStock, allTargets, byId, openRequests, heldLines, sources, routesCfg, storeMin, network]);

  // Typed quantities on a card still in the list, or a move going through,
  // are a job in hand — see Transfer.jsx's transfer-basket. Only edits for
  // cards still SHOWN count, so a card retired by a live stock update cannot
  // leave the device busy for as long as the screen is open.
  useEffect(() => {
    const live = (cards || []).map((c) => `${c.key}|`);
    const typed = Object.keys(edits).some((k) => live.some((pre) => k.startsWith(pre)));
    setUpdateBusy("move-excess", typed || busy !== false);
    return () => setUpdateBusy("move-excess", false);
  }, [cards, edits, busy]);

  const [locFilter, setLocFilter] = useState("all");
  const [search, setSearch] = useState("");
  // DESTINATION-FIRST batching (owner UX 2026-07-13): the warehouse does ALL
  // Hub 2 transfers in one run, then ALL Central transfers — so the screen is
  // split by destination, not by product. Each view lists only the cards with
  // a recommendation for that destination.
  const [destView, setDestView] = useState("hub");   // "hub" | "central"
  // The hub tab is named after the hub when there is only one to send to
  // ("Hub 2", as it always read); with more than one it is simply "Hubs".
  // (Live hubs only: a hub that is not live yet has no need to send toward.)
  const hubDests = [...new Set(sources.filter((l) => !bufferHub(l)).map(hubDestOf).filter((d) => d !== CENTRAL && isLive(network, d)))];
  const hubViewLabel = hubDests.length === 1 ? label(hubDests[0]) : "Hubs";
  const hubSum = (c) => c.sizes.reduce((t, s) => t + (s.toHub || 0), 0);
  const centralSum = (c) => c.sizes.reduce((t, s) => t + (s.toCentral || 0), 0);
  // ── PDF pick lists (owner spec 2026-07-14) ─────────────────────────────────
  // One printable job sheet per transfer route, so supervisors can hand each
  // to a different staff member and the work runs in parallel on paper.
  // Printing NEVER moves stock — staff confirm here afterwards, with all the
  // usual live validation.
  const routes = useMemo(() => {
    const defs = [];
    for (const from of sources.filter((l) => !bufferHub(l))) {
      const hubD = hubDestOf(from);
      defs.push({ from, to: hubD, pick: (s) => s.toHub || 0 });
      defs.push({ from, to: CENTRAL, pick: (s) => s.toCentral || 0 });
    }
    for (const from of sources.filter((l) => bufferHub(l))) defs.push({ from, to: CENTRAL, pick: (s) => s.toCentral || 0 });
    return defs.map((d) => {
      const groups = cards
        .filter((c) => c.loc === d.from)
        .map((c) => ({
          name: c.name, photoUrl: c.photo,
          lines: c.sizes.filter((s) => d.pick(s) > 0).map((s) => ({ label: s.size, qty: d.pick(s) })),
        }))
        .filter((g) => g.lines.length);
      return { ...d, groups, units: groups.reduce((t, g) => t + g.lines.reduce((u, l) => u + l.qty, 0), 0) };
    });
  }, [cards, sources, routesCfg]);

  const printRoute = (r) => {
    const ok = openPickList({
      title: "Move Excess Pick List",
      route: `${label(r.from)} → ${label(r.to)}`,
      generatedBy: actorRole || "warehouse",
      groups: r.groups,
    });
    if (!ok) setLastResult({ name: "Pick list", dest: r.to, moved: 0, failed: ["popup blocked — allow popups for this site and retry"] });
  };

  const destTotals = useMemo(() => ({
    hub: cards.reduce((t, c) => t + hubSum(c), 0),
    central: cards.reduce((t, c) => t + centralSum(c), 0),
  }), [cards]);
  const shownRaw = (locFilter === "all" ? cards : cards.filter((c) => c.loc === locFilter))
    .filter((c) => (destView === "hub" ? !bufferHub(c.loc) && hubSum(c) > 0 : centralSum(c) > 0))
    .filter((c) => !search.trim() || c.name.toLowerCase().includes(search.trim().toLowerCase()) || numberRank(byId.get(c.pid), search) > 0);
  // The number on a posted photo: its product first.
  const shown = [...shownRaw.filter((c) => numberRank(byId.get(c.pid), search) > 0), ...shownRaw.filter((c) => !(numberRank(byId.get(c.pid), search) > 0))];
  const locCount = (loc) => cards.filter((c) => c.loc === loc &&
    (destView === "hub" ? !bufferHub(c.loc) && hubSum(c) > 0 : centralSum(c) > 0)).length;
  // Shelf-order grouping: one category section at a time.
  const groups = useMemo(() => {
    const byType = new Map();
    for (const c of shown) {
      const g = garmentType(c.name);
      (byType.get(g) || byType.set(g, []).get(g)).push(c);
    }
    return GARMENT_ORDER.filter((g) => byType.has(g))
      .map((g) => ({ label: g, items: byType.get(g), units: byType.get(g).reduce((t, c) => t + (destView === "hub" ? hubSum(c) : centralSum(c)), 0) }));
  }, [shown, destView]);

  // ── MANUAL PER-DESTINATION EXECUTION (owner UX directive 2026-07-13) ────────
  // The engine CALCULATES and RECOMMENDS (the per-size split prefills the
  // steppers); the WAREHOUSE decides and executes — one Transfer button per
  // destination, quantities editable within valid limits, either destination
  // skippable. Nothing fires automatically. All tap-time validation (live
  // source clamp, live destination-need cap for the hub leg) is unchanged.
  //   hub-leg limit:     the destination's recommended need (pushing more
  //                      belongs to Central — that is what the second leg is for)
  //   central-leg limit: the full movable overage (the warehouse may override
  //                      the recommendation and send everything to Central;
  //                      hub2 cards stay capped at NET excess — Cortez holds)
  const hubQtyOf = (c, s) => {
    const v = edits[`${c.key}|${s.size}|hub`];
    return Math.max(0, Math.min(v == null ? (s.toHub || 0) : v, s.toHub || 0));
  };
  const centralQtyOf = (c, s) => {
    const v = edits[`${c.key}|${s.size}|central`];
    const ceil = bufferHub(c.loc) ? s.excess : Math.max(s.have - s.target, 0);
    return Math.max(0, Math.min(v == null ? (s.toCentral || 0) : v, ceil));
  };

  const transferTo = async (c, which) => {   // which: "hub" | "central"
    if (busy) return;
    const hubDest = hubDestOf(c.loc);
    const dest = which === "hub" ? hubDest : CENTRAL;
    if (dest === c.loc) return;
    const lines = c.sizes
      .map((s) => ({ s, qty: which === "hub" ? hubQtyOf(c, s) : centralQtyOf(c, s) }))
      .filter((l) => l.qty > 0);
    if (!lines.length) return;
    setBusy(c.key);
    const batchId = `exc_${serverNowMs().toString(36)}`;
    let moved = 0; const failed = [];
    for (const { s, qty } of lines) {
      // TAP-TIME CLAMP: a sale between render and tap can shrink the true
      // overage — never move the shop below target.
      let q = qty;
      try {
        const live = (await get(ref(database, `stock/${c.loc}/${c.pid}/${encodeSizeKey(s.size)}/qty`))).val();
        if (typeof live === "number") q = Math.max(0, Math.min(q, live - s.target));
      } catch { /* offline read — proceed with entered qty */ }
      // DESTINATION-SIDE tap check (hub leg only): never dump on a buffer
      // another fulfilment just filled.
      if (which === "hub" && q > 0) {
        try {
          const hLive = (await get(ref(database, `stock/${dest}/${c.pid}/${encodeSizeKey(s.size)}/qty`))).val();
          const hTarget = Number(allTargets?.[dest]?.[c.pid]?.[encodeSizeKey(s.size)]?.target);
          if (typeof hLive === "number" && Number.isFinite(hTarget)) q = Math.max(0, Math.min(q, hTarget - Math.max(hLive, 0)));
        } catch { /* offline read — keep entered qty */ }
      }
      if (q <= 0) continue;
      let res;
      try {
        res = await applyMovement({
          type: "transfer_out", productId: c.pid, size: s.size, qty: q,
          from: c.loc, to: dest, actorRole,
          reason: "excess_rebalance",
          movementId: `${batchId}_${c.pid}_${encodeSizeKey(s.size)}_${dest}`,
          link: { transferId: batchId },
        });
      } catch (e) { res = { ok: false, reason: String(e?.message || e) }; }
      if (res.ok) moved += q; else failed.push(`${s.size}→${dest}: ${res.reason}`);
    }
    setMovedTotal((t) => t + moved);
    setLastResult({ name: c.name, dest, moved, failed });
    // Clear this card's edits: quantities must recompute from the moved-down
    // live stock, never linger from the pre-transfer render.
    setEdits((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next)) if (k.startsWith(`${c.key}|`)) delete next[k];
      return next;
    });
    setBusy(false);
  };

  const pill = (on) => ({
    padding: "7px 14px", borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: FONT,
    border: on ? "1px solid rgba(60,110,255,.5)" : "1px solid rgba(255,255,255,.1)",
    background: on ? "rgba(60,110,255,.14)" : "rgba(255,255,255,.03)",
    color: on ? BLUE_L : "rgba(255,255,255,.45)",
  });/*@end useMoveExcessEngine*/
  return {
    allStock, allTargets, openRequests, heldLines, engineConfig, network, canSee, sources, routesCfg, CENTRAL, label, bufferHub, hubDestOf, storeMin,
    edits, setEdits, busy, setBusy, lastResult, setLastResult, movedTotal, setMovedTotal, byId, cards, locFilter, setLocFilter, search, setSearch,
    destView, setDestView, hubDests, hubViewLabel, hubSum, centralSum, routes, printRoute, destTotals, shownRaw, shown, locCount, groups, hubQtyOf,
    centralQtyOf, transferTo, pill,
  };
}
