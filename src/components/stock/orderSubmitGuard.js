// ─── THE SUBMIT-TIME STOCK GUARD (2026-10-03) ────────────────────────────────
//
// THE DEFECT. Order #148 (Diesel slide black, size 10) was placed for Marathon
// PE against Hub 1 while size 10 read 0 at Hub 1 AND Hub 2, and the warehouse
// marked it Out of Stock seventeen minutes later. The grid's ✕ is the only
// thing that ever stood between a size and an order, and it is deliberately
// OPEN while the hub subtree has not settled (a still-loading screen must not
// blank a grid), on a device whose offline copy is mid-download, and — before
// this change — for every Pine shoe. `placeOrders` itself checked nothing.
//
// THE RULE. Before anything is written, every stock-drawing line re-reads the
// ONE cell it will draw from — stock/{hub}/{pid}/{sizeKey}, never the hub
// subtree — and the whole checkout is refused, cart intact, unless that cell
// holds at least as many units as the cart is about to take from it. One
// shortfall refuses the lot: the lines are written one by one, and placing
// half a customer's order while the sheet reports a refusal is the confusing
// outcome, not the safe one.
//
//   • Zero, a missing cell, a negative cell and a cleared ("uncounted") cell
//     all hold nothing — clamped quantity, the same arithmetic as the grid
//     (availableUnits; negatives are count artefacts).
//   • An UNREADABLE cell refuses too. "Could not check" is not "in stock", and
//     the whole point of this guard is that it never silently accepts.
//   • The cart is counted PER CELL: two lines of size 8 against a cell of 1
//     is a shortfall even though each line alone would pass.
//
// PROMISES ARE NETTED, the same way the grid nets them (CodeRabbit, #671): the
// caller passes `promisedFor(hub, pid, size)` from the very maps the ✕ reads
// (ready-but-uncollected footwear orders, plus Hub 1's display-pull claims), so
// a pair promised after the grid last rendered is not sold twice at submit.
// One definition of "available" — availableUnits(cell, promised).
//
// A FLOOR, NOT AN ORACLE. Firebase `get` answers from the device's cache when
// a listener on an ancestor path is already open and settled, so on a device
// streaming the hub subtree live this re-read equals what the grid saw. What it
// closes is the case #148 came from: a grid whose hub read had not settled (or
// was served by an incomplete offline copy) — there `get` goes to the server.
//
// WHICH LINES. The caller decides (it knows the routing); this module only
// counts and judges. Pure: the cell reader is injected, so the tests drive it
// through a fake RTDB and the screen through firebase `get`.

import { availableUnits } from "./availabilityCore";

// A read that never answers (a device that has lost its connection mid-tap)
// must not hold the Place button forever. Long enough for a slow 3G till.
export const SUBMIT_GUARD_READ_TIMEOUT_MS = 10_000;

// `lines`: [{ key, hub, productId, size, label }] — one entry per unit the
// checkout is about to take (a line of qty 1; the screen's customer lines are
// one unit each). `readCell(hub, productId, size)` resolves to the raw cell
// value (an object with `qty`, or null when absent) and may reject.
//
// Resolves to null when every line is covered, or to the first refusal:
//   { reason: "short",      hub, productId, size, label, have, want }
//   { reason: "unreadable", hub, productId, size, label, error }
// `isOnline()` (optional) resolves true only while the device holds a live
// server connection. Firebase `get` falls back to the local cache when it is
// offline, so a cached POSITIVE cell could otherwise pass a pair that sold out
// since (CodeRabbit, PR #671). Offline → every line is "unreadable": refused.
// While connected, a cache answer is kept current by the live listener that
// put it there, which is the floor this guard claims and no more.
//
// RESERVED UNITS (S76-WEBSTOCK, Junid 13 Dec 2026). `heldFor(hub, pid, size)`
// (optional) resolves to { held, readyHeld }: units at `hub` reserved for a
// website order or for another store customer order that is not yet sent
// (`held`), and units reserved for store orders already marked ready there
// (`readyHeld`). A reserved unit can never fill a new customer order, so both
// come off. `readyHeld` overlaps `promisedFor` (the same ready footwear
// orders), so the larger of the two is taken, never their sum. A failed hold
// read counts 0: the cell read above is still the floor, and a missing
// database rule must not stop every shop placing orders.
//
// ONE RECONNECT BEFORE "COULDN'T CONFIRM" (S117-CHECKOUTBLOCK, Junid 18 Dec
// 2026). On a phone on LTE, or a tablet back from the background, the socket
// can be half-open: .info/connected says false for a moment, or a cell `get`
// never answers. Every cart then failed with "Couldn't confirm stock … check
// the connection" while the stock was there. `reconnect()` (optional) drops
// and reopens the database connection; the whole check then runs once more,
// and only a second unreadable answer refuses. A hold read never refuses
// (above), and is given less time than the cell so a hung hold read cannot
// hold the Place button.
export const SUBMIT_GUARD_FIRST_TRY_MS = 6_000;
export const SUBMIT_GUARD_HOLD_READ_MS = 4_000;
export const SUBMIT_GUARD_RECONNECT_MS = 2_000;
export async function findSubmitShortfall(opts) {
  const { reconnect = null, timeoutMs = SUBMIT_GUARD_READ_TIMEOUT_MS } = opts || {};
  if (!reconnect) return checkOnce({ ...opts, timeoutMs });
  // One deadline per try, over the connection check AND the cell reads, so
  // the worst case is first try + reconnect + retry (≈ 6 + 2 + 10 s).
  const attempt = (ms) => withTimeout(checkOnce({ ...opts, timeoutMs: ms }), ms)
    .catch((error) => {
      const first = (opts.lines || []).find((l) => l && l.hub && l.productId && l.size != null && l.size !== "");
      return first ? { reason: "unreadable", hub: first.hub, productId: first.productId, size: first.size, label: first.label || "", want: 1, error: String(error?.message || error) } : null;
    });
  const first = await attempt(Math.min(timeoutMs, SUBMIT_GUARD_FIRST_TRY_MS));
  if (!first || first.reason !== "unreadable") return first;
  try { await withTimeout(Promise.resolve().then(() => reconnect()), SUBMIT_GUARD_RECONNECT_MS); } catch { /* the retry decides */ }
  return attempt(timeoutMs);
}

async function checkOnce({ lines, readCell, isOnline = null, promisedFor = null, heldFor = null, timeoutMs = SUBMIT_GUARD_READ_TIMEOUT_MS }) {
  // Demand per cell, in first-appearance order so the refusal names the line
  // the assistant added first.
  const demand = new Map();
  for (const line of lines || []) {
    if (!line || !line.hub || !line.productId || line.size == null || line.size === "") continue;
    const k = `${line.hub}::${line.productId}::${line.size}`;
    const d = demand.get(k);
    if (d) d.want += 1;
    else demand.set(k, { hub: line.hub, productId: line.productId, size: line.size, label: line.label || "", want: 1 });
  }
  if (demand.size && isOnline) {
    let online = false;
    try { online = (await withTimeout(isOnline(), timeoutMs)) === true; } catch { online = false; }
    if (!online) {
      const first = demand.values().next().value;
      return { reason: "unreadable", ...first, error: "offline" };
    }
  }
  // Every cell read at once — a cart of five shoes is five small reads, not
  // five round trips in a row in front of the customer.
  const checks = [...demand.values()].map(async (d) => {
    // The hold read starts with the cell read, so it adds no round trip in front of the customer.
    const holdRead = heldFor
      ? withTimeout(Promise.resolve().then(() => heldFor(d.hub, d.productId, d.size)), Math.min(timeoutMs, SUBMIT_GUARD_HOLD_READ_MS)).catch(() => null)
      : Promise.resolve(null);
    try {
      const cell = await withTimeout(readCell(d.hub, d.productId, d.size), timeoutMs);
      const qty = cell && typeof cell === "object" ? cell.qty : null;
      const promised = promisedFor ? Number(promisedFor(d.hub, d.productId, d.size)) || 0 : 0;
      let held = 0, readyHeld = 0;
      const h = await holdRead;
      held = Math.max(0, Number(h?.held) || 0);
      readyHeld = Math.max(0, Number(h?.readyHeld) || 0);
      const have = availableUnits(typeof qty === "number" ? qty : 0, held + Math.max(promised, readyHeld));
      if (have >= d.want) return null;
      // Reserved: without the holds this cell would have covered more.
      const reserved = availableUnits(typeof qty === "number" ? qty : 0, promised) > have;
      const holders = reserved && Array.isArray(h?.holders) ? h.holders : [];
      return { reason: "short", ...d, have, reserved, ...(holders.length ? { holders } : {}) };
    } catch (error) {
      return { reason: "unreadable", ...d, error: String(error?.message || error) };
    }
  });
  const results = await Promise.all(checks);
  return results.find(Boolean) || null;
}

// The sentence the sheet shows. Names the size and the hub, says nothing was
// placed, and says what to do next.
export function submitShortfallMessage(refusal, hubLabel = (h) => h, formatSize = (s) => s) {
  if (!refusal) return "";
  const where = hubLabel(refusal.hub) || refusal.hub;
  const size = formatSize(refusal.size);
  const what = refusal.label ? `${refusal.label} size ${size}` : `Size ${size}`;
  if (refusal.reason === "unreadable") {
    return `Couldn't confirm stock for ${what} at ${where} — check the connection and try again. Nothing was placed.`;
  }
  if (refusal.have <= 0 && refusal.reserved) {
    const who = reservedHoldersPhrase(refusal.holders);
    if (who) return `${what} at ${where} is reserved for ${who} — remove it from the cart to place the rest. Nothing was placed.`;
    return `${what} at ${where} is reserved for another customer order — remove it from the cart to place the rest. Nothing was placed.`;
  }
  if (refusal.have <= 0) {
    return `${what} is out of stock at ${where} — remove it from the cart to place the rest. Nothing was placed.`;
  }
  return `${where} only holds ${refusal.have} of ${what}, and the cart has ${refusal.want} — remove ${refusal.want - refusal.have} to place the order. Nothing was placed.`;
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("stock check timed out")), ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

// ─── RESERVED UNITS AT ONE HUB (S76-WEBSTOCK) ────────────────────────────────
// `webCell` is online_reservations/{pid}/{sizeKey} (website orders, S22);
// `storeCell` is customer_order_holds/{pid}/{sizeKey} (store customer orders,
// written by functions/customerOrderHolds). Each row names the units it holds
// per location in `locs`. A store row whose order is already "ready" is also
// counted by the ready-order promises, so it is returned apart (readyHeld).
// `holders` (S115) names who holds them: [{ ref, channel, sinceMs, qty }] for
// every row with units at `loc`, so a refusal / size note can say which order.
export function reservedUnitsAt(webCell, storeCell, loc) {
  const at = (row) => {
    // A released row (fulfilled in Shopify, not yet packed) is still on the shelf for its order.
    if (!row || typeof row !== "object") return 0;
    const q = Number(row.locs?.[loc]);
    return Number.isFinite(q) && q > 0 ? q : 0;
  };
  let held = 0, readyHeld = 0;
  const holders = [];
  for (const [key, row] of Object.entries(webCell || {})) {
    const q = at(row);
    if (!q) continue;
    held += q;
    const channel = String(key).startsWith("exchange-") ? "exchange"
      : String(key).startsWith("whatsapp-") ? "WhatsApp order" : "website";
    holders.push({ ref: String(row.ref || ""), channel, sinceMs: Number(row.at) || 0, qty: q });
  }
  for (const row of Object.values(storeCell || {})) {
    const q = at(row);
    if (!q) continue;
    if (row.status === "ready") readyHeld += q;
    else held += q;
    holders.push({ ref: String(row.ref || ""), channel: "shop order", sinceMs: Date.parse(row.createdAt) || Number(row.at) || 0, qty: q });
  }
  return { held, readyHeld, holders };
}

// "18 Dec 07:31" in Johannesburg time (24h, en-GB). "" for no usable time.
export function formatHolderSince(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Johannesburg", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(n));
  const g = (t) => parts.find((x) => x.type === t)?.value || "";
  return `${g("day")} ${g("month")} ${g("hour")}:${g("minute")}`;
}

// "website order #3678 since 18 Dec 07:31", or for several (max 3 listed):
// "website order #3678 (since …) and shop order #326 (since …)". "" when no holders known.
export function reservedHoldersPhrase(holders, max = 3) {
  const list = (Array.isArray(holders) ? holders : []).filter((h) => h && (h.ref || h.channel)).slice(0, max);
  if (!list.length) return "";
  const name = (h) => {
    const base = h.channel === "website" || h.channel === "shop order" || h.channel === "WhatsApp order"
      ? (h.channel === "website" ? "website order" : h.channel) : (h.channel || "order");
    return h.ref ? `${base} ${h.ref}` : base;
  };
  const since = (h) => formatHolderSince(h.sinceMs);
  if (list.length === 1) {
    const t = since(list[0]);
    return t ? `${name(list[0])} since ${t}` : name(list[0]);
  }
  const parts = list.map((h) => { const t = since(h); return t ? `${name(h)} (since ${t})` : name(h); });
  return parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
}
