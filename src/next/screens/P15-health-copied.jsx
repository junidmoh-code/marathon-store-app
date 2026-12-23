// ─── P15-health: logic COPIED WORD FOR WORD from src/components/stock/HealthView.jsx (GUARDED) ─
// Junid's answer of 23 Dec 22:53 (~/brain/briefs/S145-REDESIGN-guarded-yes-1223-2305.md): where logic is locked
// inside a guarded screen file, an exact copy in our own file, marked with its lines, and a same-writes test.
// HealthView.jsx is unchanged. Every block below is between "COPIED ... lines a-b" and "end of the copy"; only the
// function line around each block and its `return` are ours, because the original is a drawn component.
// P15-health.test.jsx compares each block with HealthView.jsx, so a change there fails until this is taken again.
// Each write here (Fix to 0, Recounted) is pressed only when its button is switched on (see P15-health.jsx).
import { useMemo, useState } from "react";
import { ref, set } from "firebase/database";
import { database } from "../../firebase";
import { applyMovement } from "../../components/stock/applyMovement";
import { decodeSizeKey, encodeSizeKey } from "../../utils/sizeKey";
import { sizeRank } from "../../components/stock/hubSizeRank";
import { bufferDest, feederOf, locLabel } from "../hosts/P15-health.jsx";

// The Auto Refills summary's rows. Parameters as AutoRefillSummary's (line 86).
export function useAutoRefillRows({ shadow, openIndex }) {
// ── COPIED from src/components/stock/HealthView.jsx lines 87-116, word for word ──
  const [destFilter, setDestFilter] = useState("all");

  const rows = useMemo(() => {
    const byCard = new Map();
    const add = (dest, pid, sizeKey, qty, kind, extra) => {
      const key = `${dest}|${pid}|${kind}`;
      if (!byCard.has(key)) byCard.set(key, { key, dest, pid, kind, sizes: [], ...extra });
      byCard.get(key).sizes.push({ size: decodeSizeKey(sizeKey), qty });
    };
    for (const [dest, byPid] of Object.entries(shadow || {})) {
      for (const [pid, bySize] of Object.entries(byPid || {})) {
        for (const [sizeKey, s] of Object.entries(bySize || {})) add(dest, pid, sizeKey, s.qty, "shadow");
      }
    }
    for (const [dest, byPid] of Object.entries(openIndex || {})) {
      for (const [pid, bySize] of Object.entries(byPid || {})) {
        for (const [sizeKey, e] of Object.entries(bySize || {})) {
          if (e) add(dest, pid, sizeKey, e.qty || 1, "live", { orderId: e.orderId });
        }
      }
    }
    const out = [...byCard.values()];
    out.forEach((c) => c.sizes.sort((a, b) => sizeRank(a.size) - sizeRank(b.size)));
    return out;
  }, [shadow, openIndex]);

  const dests = [...new Set(rows.map((r) => r.dest))].sort();
  const shown = destFilter === "all" ? rows : rows.filter((r) => r.dest === destFilter);
  const storeRows = shown.filter((r) => !bufferDest(r.dest));
  const hubRows = shown.filter((r) => bufferDest(r.dest));
// ── end of the copy of lines 87-116 ──
  return { destFilter, setDestFilter, rows, dests, shown, storeRows, hubRows };
}

// The route and the queue a summary card names. `c` is one row, as in summaryCard (line 125).
export function autoRefillRoute(c) {
// ── COPIED from src/components/stock/HealthView.jsx lines 127-128, word for word ──
    const route = bufferDest(c.dest) ? `Central → ${locLabel(c.dest)}` : `${locLabel(feederOf(c.dest))} → ${locLabel(c.dest)}`;
    const queue = bufferDest(c.dest) ? `Source → ${locLabel(c.dest)} Refill` : "Warehouse → Clothing";
// ── end of the copy of lines 127-128 ──
  return { route, queue };
}

// Negative Inventory: the admin's one-tap fix to 0. Parameters as NegativeFixChip's (line 180).
export function useNegativeFix({ row, actorRole }) {
// ── COPIED from src/components/stock/HealthView.jsx lines 181-196, word for word ──
  const [state, setState] = useState(null); // null | "busy" | "failed"
  const fix = async () => {
    if (state || actorRole !== "admin") return;
    setState("busy");
    let res;
    try {
      res = await applyMovement({
        type: "adjustment", productId: row.pid, size: row.size, qty: Math.abs(row.qty),
        to: row.loc, actorRole,
        reason: "health_negative_zero_fix",
        movementId: `negfix_${row.loc}_${row.pid}_${encodeSizeKey(row.size)}_${row.qty}`,
      });
    } catch (e) { res = { ok: false }; }
    // On success the live stock subscription removes this chip on its own.
    setState(res.ok ? null : "failed");
  };
// ── end of the copy of lines 181-196 ──
  return { state, fix };
}

// Recount Needed: "Recounted, ask again". Parameters as RecountChip's (line 218).
export function useRecount({ row, actorRole }) {
// ── COPIED from src/components/stock/HealthView.jsx lines 219-237, word for word ──
  const [state, setState] = useState(null); // null | "busy" | "failed" | "cleared"
  const canClear = actorRole === "admin" || actorRole === "warehouse";
  const clear = async () => {
    if (state === "busy" || !canClear) return;
    setState("busy");
    try {
      await set(ref(database, `refill_engine/rejectStreak/${row.loc}/${row.pid}/${encodeSizeKey(row.size)}`), null);
      setState("cleared");   // exception list refreshes on the next scan (≤1 h)
    } catch { setState("failed"); }
  };
  // PASS-THROUGH (2026-09-23): while the shop's need is being routed round
  // the disputed count — or after it was — the row says so, so nobody reads
  // "the shop is stuck" when Central is already sending. The count is still
  // the thing to fix, which is why the row stays.
  const routed = row.passThrough === "raised" || row.passThrough === "in_flight"
    ? `Central is sending ${locLabel(row.source)} this shop's ${row.deficit} — the shop asks again when it lands`
    : row.countDisputed
      ? `Stock was routed round this count — recount ${locLabel(row.source)} (a Count or Adjust clears this)`
      : null;
// ── end of the copy of lines 219-237 ──
  return { state, canClear, clear, routed };
}

// The Retry Queue's rows (inside case "retryQueue", line 468).
export function retryRowsOf(retryState) {
// ── COPIED from src/components/stock/HealthView.jsx lines 469-476, word for word ──
        const rows = [];
        for (const [dest, byPid] of Object.entries(retryState || {})) {
          for (const [pid, bySize] of Object.entries(byPid || {})) {
            for (const [sizeKey, r] of Object.entries(bySize || {})) {
              rows.push({ dest, pid, sizeKey, ...r });
            }
          }
        }
// ── end of the copy of lines 469-476 ──
  return rows;
}

// The Retry Queue card's number: the value of its StatCard on line 921, the expression only.
export const retryCountOf = (retryState) => (
// ── COPIED from src/components/stock/HealthView.jsx line 921, the value={...} expression, word for word ──
Object.values(retryState || {}).reduce((t, byPid) => t + Object.values(byPid || {}).reduce((t2, bySize) => t2 + Object.keys(bySize || {}).length, 0), 0)
// ── end of the copy of line 921 ──
);
export { decodeSizeKey };

// The words for the reasons the scan writes, as HealthView's drill-ins say them. Each is a local `const REASON`
// there; here each sits in its own function so the three can live side by side.
export const SNR_REASON = (() => {
// ── COPIED from src/components/stock/HealthView.jsx lines 618-626, word for word ──
        const REASON = {
          recount: "Hub said “not there” repeatedly while its count shows stock, and Central could not be asked instead (it has none, has refused, or its units are promised) — recount the hub",
          confirmed_out: "Refused at both the hub and Central in the last 14 days — the shelves beat the count",
          upstream_blocked: "Central recently refused the hub's restock — the engine asks again after the cooldown",
          cooldown: "Refused recently — the engine asks again on its own after the retry window",
          awaiting_upstream: "Hub is empty and its own restock is not open yet",
          hub_no_target: "The hub keeps none of this size (a deliberate 0) or Central's units are already promised",
          throttled: "Raised on the next scan — this scan hit its request cap",
        };
// ── end of the copy of lines 618-626 ──
  return REASON; })();
export const UNARMED_REASON = (() => {
// ── COPIED from src/components/stock/HealthView.jsx lines 655-660, word for word ──
        const REASON = {
          no_category_key: "no category on the record — assign one",
          no_policy: "category not armed at this hub — arm it in Engine Policy, or move the units",
          size_not_declared: "size is stocked but not on the record — declare it",
          size_outside_run: "size is not in the hub's per-size policy — widen the run",
        };
// ── end of the copy of lines 655-660 ──
  return REASON; })();
export const DIVISION_REASON = (() => {
// ── COPIED from src/components/stock/HealthView.jsx lines 704-711, word for word ──
        const REASON = {
          missing: "policy keeps it — nothing arms it",
          unexpected: "policy keeps nothing — something arms it",
          explicit_row: "an explicit row overrides the policy",
          wrong_number: "armed with the wrong numbers",
          unrouted: "policy keeps it — no live source serves this size",
        };
        const keep = (t) => (t ? `keep ${t.target}${t.reorderPoint != null ? `, ask at ${t.reorderPoint}` : ""}` : "no keep");
// ── end of the copy of lines 704-711 ──
  return { REASON, keep }; })();
