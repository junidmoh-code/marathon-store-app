// ─── Pack health: the pure decisions (S42-PACKFIX, 7 Dec 2026) ──────────────────────────────────────────────────────
// On 6–7 Dec no website order with reserved units could be packed for ~26 hours and nothing said so: the Pack's
// claim landed, the stock-release callable refused the packer (403) and the tablet showed "the pack claim did not
// answer". The fingerprints, all visible from the Mac mini without the tablet:
//   STUCK CLAIM   an open order holding a pack claim for > STUCK_CLAIM_MS with no pack and no sale behind it
//                 (the claim lands first; a pack that gets past it writes the sale and `pack` in one update);
//   CALLABLE      the pack-path callable does not answer, or answers 5xx, to an unsigned probe (it must say
//                 "unauthenticated" — that proves it is deployed, reachable and running its own code);
//   ORPHAN SALE   a claim whose sale landed but the order has no `pack` (the sale and `pack` are one update, so this
//                 should never exist; a re-pack of such an order would be the double-sale hazard) — alert only;
//   FAST-SHIP     a packed order waiting for its waybill > STUCK_SHIP_MS (alert only: a courier refusal or a held
//                 address is not fixed by a restart), or fast-ship's hourly "alive" line older than
//                 FASTSHIP_SILENT_MS — then fast-ship (the Mac mini service that books the Courier Guy) is restarted,
//                 at most once per RESTART_GAP_MS. No log at all is its own alert, never a restart.
// Nothing here writes to the database.

export const STUCK_CLAIM_MS = 10 * 60e3;
export const STUCK_SHIP_MS = 15 * 60e3;
export const FASTSHIP_SILENT_MS = 75 * 60e3;
export const RESTART_GAP_MS = 30 * 60e3;
export const HOLDING_STATUSES = Object.freeze(["new", "picking", "ready", "needs_attention"]);

/** Orders claimed for a pack long ago and still not packed. `orphanSale`: the claim's sale exists (see ORPHAN SALE). */
export function stuckClaims(ordersById, saleExists, nowMs) {
  const out = [];
  for (const [id, o] of Object.entries(ordersById || {})) {
    if (!o || typeof o !== "object" || id.startsWith("exchange-")) continue;
    const c = o.packClaim;
    if (!c || typeof c !== "object" || o.pack) continue;
    if (!HOLDING_STATUSES.includes(o.status)) continue;
    if (!(Number(c.at) > 0) || nowMs - Number(c.at) < STUCK_CLAIM_MS) continue;
    const landed = !!c.saleId && saleExists(c.saleId);
    out.push({ id, orderNumber: o.orderNumber ?? null, at: Number(c.at), reserved: !!o.reserveOut, orphanSale: landed });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** A packed order still waiting for its waybill (fulfilState pending feed). */
export function stuckShips(pendingById, nowMs) {
  const out = [];
  for (const [id, o] of Object.entries(pendingById || {})) {
    if (!o || typeof o !== "object" || !o.pack) continue;
    if (o.shipping?.waybill) continue;
    const at = Number(o.pack.at || o.pack.packedAt || 0);
    if (at > 0 && nowMs - at >= STUCK_SHIP_MS) out.push({ id, orderNumber: o.orderNumber ?? null, at });
  }
  return out;
}

/** The unsigned probe's answer → null (healthy) or what is wrong. */
export function judgeCallableProbe({ status, body, ms, error }) {
  if (error) return `no answer (${String(error).slice(0, 80)})`;
  if (status >= 500) return `HTTP ${status}`;
  if (status === 401 && /UNAUTHENTICATED/.test(String(body || ""))) return null;
  if (status === 403) return "HTTP 403 before the function ran (Cloud Run invoker missing?)";
  return `unexpected HTTP ${status}${ms > 8000 ? ` after ${ms} ms` : ""}`;
}

/** fast-ship's last "alive"/activity line time from its log tail, or null. Lines start "YYYY/MM/DD, HH:MM:SS". */
export function lastFastShipLineMs(logTail) {
  const lines = String(logTail || "").trim().split("\n").reverse();
  for (const l of lines) {
    const m = l.match(/^(\d{4})\/(\d{2})\/(\d{2}),\s+(\d{2}):(\d{2}):(\d{2})/);
    if (!m) continue;
    const ms = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+02:00`); // the log is SAST
    if (Number.isFinite(ms)) return ms; // anything unparseable is skipped, never returned as NaN
  }
  return null;
}

/** Should fast-ship be restarted now? Only a SILENT fast-ship is restarted; a missing log is reported, never restarted. */
export function fastShipRestartDue({ logReadable, lastLineMs, lastRestartMs, nowMs }) {
  if (!logReadable) return { due: false, condition: "fast-ship log missing or unreadable" };
  if (lastLineMs != null && nowMs - lastLineMs <= FASTSHIP_SILENT_MS) return { due: false, condition: null };
  const condition = "fast-ship log silent";
  if (lastRestartMs && nowMs - lastRestartMs < RESTART_GAP_MS) return { due: false, condition };
  return { due: true, condition };
}
