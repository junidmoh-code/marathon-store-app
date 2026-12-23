// ─── EXCESS TO CENTRAL: THE ENGINE (P10-moves, S145C-STOCKMOVE) ──────────────
// src/components/stock/ExcessHubToCentral.jsx is a GUARDED file and keeps its state, its clamp and its moves
// inside the component. Junid said yes on 23 Dec 2026, 22:53 (docs/newapp/BUILDING.md "Guarded files"): the
// text between each "@copy" and "@end" below is copied WORD FOR WORD from that file and must stay so.
//   src/next/hosts/P10-moves-copies.test.js proves each block is found unchanged in the old file;
//   scripts/diag/newapp/writes/P10-moves.mjs proves the same writes as the old screen on made-up data.
// Only the hook's own first line and its return are new. The windowing and drawing (old lines 263-454) stay out.
import { useMemo, useState, useEffect, useCallback } from "react";
import { useStockCells, useStockTargets, useEngineConfig, useRefillRequests } from "../../components/stock/useStock";
import {
  computeHubSneakerExcess,
  computeHubClothingExcess,
  reservedByHubFromOpenRequests,
  excessHubLocations,
} from "../../components/stock/excessComputation";
import { useMySections } from "../../utils/useMySections";
import { nameOf, centralId } from "../../components/stock/sectionRouting";
import { applyMovement } from "../../components/stock/applyMovement";
import { encodeSizeKey } from "../../utils/sizeKey";
import { serverNowMs } from "../../utils/serverTime";
import { sizeRank } from "../../components/stock/hubSizeRank";

/*@copy ExcessHubToCentral.jsx*/
const UNDO_MS = 5000;
const EXIT_MS = 220;      // must match the card's CSS transition below
/*@end*/

/** The old component's props, the old component's state and actions. */
export function useExcessToCentralEngine({ products = [], actorRole }) {
/*@copy ExcessHubToCentral.jsx*/
  const allStock = useStockCells();
  const allTargets = useStockTargets();
  const config = useEngineConfig();
  const openRequests = useRefillRequests("open");

  const productsById = useMemo(() => {
    const out = {};
    for (const p of products) if (p?.id) out[p.id] = p;
    return out;
  }, [products]);

  // config.routes is the engine's third fallback for "which hub fulfils this
  // request" — see reservedByHubFromOpenRequests.
  const reserved = useMemo(
    () => reservedByHubFromOpenRequests(openRequests, config?.routes),
    [openRequests, config],
  );

  // THE HUBS COME FROM THE REGISTRY (excessComputation.excessHubLocations):
  // the live hubs first — Hub 1, Hub 2, as this picker always read — then any
  // hub that is not live yet, whose excess is still shown and can be sent back
  // to Central by hand. Every move on this screen is hub → Central, which the
  // section wall always allows. A viewer sees their own sections' hubs.
  const { registry: network, canSee } = useMySections();
  const hubs = useMemo(() => excessHubLocations(network).filter((h) => canSee(h)), [network, canSee]);
  const DEST_KEY = centralId(network);          // the /stock location key
  const DEST_LABEL = nameOf(DEST_KEY, network); // what the operator is shown
  const hubLabel = (h) => nameOf(h, network);
  const [hubPick, setHub] = useState(null);
  const hub = hubPick && hubs.includes(hubPick) ? hubPick : (hubs[0] || "hub1");
  const [openKey, setOpenKey] = useState(null);          // the one expanded card
  const [edits, setEdits] = useState({});                // `${loc}|${pid}|${size}` -> qty
  const [movedKeys, setMovedKeys] = useState(() => new Set());
  const [leavingKeys, setLeavingKeys] = useState(() => new Set());
  const [busyKey, setBusyKey] = useState(null);
  const [undo, setUndo] = useState(null);

  const ctx = useMemo(
    () => ({ products: productsById, stock: allStock, targets: allTargets, config }),
    [productsById, allStock, allTargets, config],
  );

  // Sneakers always; clothing only while the flag is on (returns [] otherwise).
  const rows = useMemo(() => [
    ...computeHubSneakerExcess(ctx, reserved, { locations: [hub] }),
    ...computeHubClothingExcess(ctx, reserved, { locations: [hub] }),
  ], [ctx, reserved, hub]);

  const cards = useMemo(() => {
    const byPid = new Map();
    for (const r of rows) {
      const key = `${r.loc}|${r.pid}`;
      if (movedKeys.has(key)) continue;
      let c = byPid.get(r.pid);
      if (!c) {
        const p = productsById[r.pid];
        c = { key, loc: r.loc, pid: r.pid, name: p?.name || r.pid, photo: p?.photoUrl || null, sizes: [], excessTotal: 0 };
        byPid.set(r.pid, c);
      }
      c.sizes.push({ size: r.size, excess: r.excess });
      c.excessTotal += r.excess;
    }
    const out = Array.from(byPid.values());
    for (const c of out) c.sizes.sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
    out.sort((a, b) => b.excessTotal - a.excessTotal || a.name.localeCompare(b.name));
    return out;
  }, [rows, productsById, movedKeys]);

  // A size's chosen quantity: the operator's edit if there is one, otherwise
  // the full excess. Always re-clamped to [0, excess] on read, so a stale edit
  // left over from a larger excess can never exceed today's.
  const qtyFor = useCallback(
    (card, s) => {
      const e = edits[`${card.loc}|${card.pid}|${s.size}`];
      return Math.max(0, Math.min(s.excess, e == null ? s.excess : e));
    },
    [edits],
  );
  const chosenTotal = useCallback(
    (card) => card.sizes.reduce((t, s) => t + qtyFor(card, s), 0),
    [qtyFor],
  );

  const unitTotal = cards.reduce((t, c) => t + c.excessTotal, 0);

  // Once live stock catches up the row is gone on its own merit and the
  // optimistic entry must be dropped — otherwise a product that legitimately
  // goes back above target later would stay invisible for the whole session.
  const liveKeys = useMemo(() => new Set(rows.map((r) => `${r.loc}|${r.pid}`)), [rows]);
  useEffect(() => {
    setMovedKeys((prev) => {
      if (!prev.size) return prev;
      let changed = false;
      const next = new Set(prev);
      for (const k of prev) if (!liveKeys.has(k)) { next.delete(k); changed = true; }
      return changed ? next : prev;
    });
  }, [liveKeys]);

  // ── movement ─────────────────────────────────────────────────────────────
  // Returns the lines that ACTUALLY moved. applyMovement resolves {ok, reason}
  // on a rejected write instead of throwing, so ok is checked explicitly.
  const doMove = useCallback(async (pid, lines, from, to) => {
    const batchId = `exchc_${serverNowMs().toString(36)}`;
    const moved = [];
    for (const s of lines) {
      if (!(s.qty > 0)) continue;
      let res;
      try {
        res = await applyMovement({
          type: "transfer_out", productId: pid, size: s.size, qty: s.qty,
          from, to, actorRole, reason: "excess_rebalance",
          movementId: `${batchId}_${pid}_${encodeSizeKey(s.size)}_${from}_${to}`,
          link: { transferId: batchId },
        });
      } catch (e) { res = { ok: false, reason: String(e?.message || e) }; }
      if (res?.ok) moved.push(s);
    }
    return moved;
  }, [actorRole]);

  const transfer = useCallback((card) => {
    if (busyKey || movedKeys.has(card.key) || leavingKeys.has(card.key)) return;
    // Re-clamped here as well as in the stepper: nothing above a size's excess
    // may reach applyMovement, or the cell would end below Keep.
    const lines = card.sizes
      .map((s) => ({ size: s.size, qty: Math.max(0, Math.min(s.excess, qtyFor(card, s))) }))
      .filter((s) => s.qty > 0);
    if (!lines.length) return;

    const sentAll = lines.length === card.sizes.length
      && lines.every((l, i) => l.qty === card.sizes[i].excess);

    setBusyKey(card.key);
    setLeavingKeys((prev) => new Set(prev).add(card.key));
    const animated = new Promise((resolve) => setTimeout(resolve, EXIT_MS));

    Promise.all([doMove(card.pid, lines, card.loc, DEST_KEY), animated]).then(([moved]) => {
      setBusyKey(null);
      setLeavingKeys((prev) => { const n = new Set(prev); n.delete(card.key); return n; });
      if (!moved.length) return;   // nothing moved — the card stays exactly as it was

      // A card is retired only when everything it SENT landed AND it sent its
      // whole excess. A partial send, or a partly-failed one, leaves the card
      // up so the live recompute can redraw whatever is still over target —
      // the optimistic hide is keyed by product, so retiring it early would
      // hide the remainder for the rest of the session.
      if (moved.length === lines.length && sentAll) {
        setMovedKeys((prev) => new Set(prev).add(card.key));
        setOpenKey((k) => (k === card.key ? null : k));
      }
      // Edits are cleared either way: quantities must recompute from the
      // moved-down live stock, never linger from the pre-transfer render.
      setEdits((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) if (k.startsWith(`${card.loc}|${card.pid}|`)) delete next[k];
        return next;
      });

      const total = moved.reduce((t, s) => t + s.qty, 0);
      setUndo((prev) => {
        if (prev) clearTimeout(prev.timer);
        const timer = setTimeout(() => setUndo((u) => (u && u.key === card.key ? null : u)), UNDO_MS);
        return { key: card.key, hub: card.loc, pid: card.pid, name: card.name, lines: moved, total, timer };
      });
    });
  }, [busyKey, movedKeys, leavingKeys, doMove, qtyFor, DEST_KEY]);

  const undoNow = useCallback(() => {
    if (!undo) return;
    clearTimeout(undo.timer);
    const u = undo;
    setUndo(null);
    // movedKeys is cleared whatever the reversal returns, deliberately. Once
    // the key is gone the card is a pure function of live stock again, so a
    // reversal that only partly landed redraws as whatever is ACTUALLY on the
    // shelf. Holding the card back would hide real units behind a stale flag.
    doMove(u.pid, u.lines, DEST_KEY, u.hub).then(() => {
      setMovedKeys((prev) => { const n = new Set(prev); n.delete(u.key); return n; });
    });
  }, [undo, doMove, DEST_KEY]);

  useEffect(() => () => { if (undo) clearTimeout(undo.timer); }, [undo]);
/*@end*/
  return {
    productsById, hubs, hub, setHub, hubLabel, DEST_KEY, DEST_LABEL, openKey, setOpenKey, edits, setEdits, movedKeys, leavingKeys, busyKey,
    undo, cards, qtyFor, chosenTotal, unitTotal, transfer, undoNow, EXIT_MS, UNDO_MS,
  };
}
