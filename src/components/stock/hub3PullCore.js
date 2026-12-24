// ─── HUB 3 TAB — the pure half (Junid, 5 Dec 2026) ───────────────────────────
// Hub 1 / Hub 2 pull sneakers from Hub 3 (functions/lib/hub3-pull.cjs). The
// scan mirrors every open Hub 3 row at /refill_engine/hub3Pull/open; this
// groups them into one card per (product, destination hub) and turns a card's
// per-size choices into the lines hub3PullSend takes.

const sizeNum = (s) => { const n = parseFloat(String(s).replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? n : 999; };

// mirror: { requestId: { dest, productId, size, qty, step, createdAt } }
// hidden: Set of request ids this phone already answered (optimistic).
// dests: the destinations a card may go to (the Hub 3 tab: Hub 1 / Hub 2; the
// Concrete tab at Hub 1 / Hub 2 passes ["hub3"] — pineDesignerCore.js).
export function groupHub3Cards(mirror, hidden = new Set(), dests = ["hub1", "hub2"]) {
  const byKey = new Map();
  for (const [id, e] of Object.entries(mirror || {})) {
    if (!e || !e.productId || !dests.includes(e.dest) || hidden.has(id)) continue;
    const key = `${e.productId}|${e.dest}`;
    if (!byKey.has(key)) byKey.set(key, { key, productId: e.productId, dest: e.dest, lines: [], createdAt: e.createdAt || "" });
    const card = byKey.get(key);
    card.lines.push({ requestId: id, size: e.size == null ? "" : String(e.size), qty: Math.max(Math.floor(Number(e.qty) || 0), 1), step: e.step || null });
    if ((e.createdAt || "") < card.createdAt) card.createdAt = e.createdAt || "";
  }
  const cards = [...byKey.values()];
  for (const c of cards) c.lines.sort((a, b) => sizeNum(a.size) - sizeNum(b.size) || a.size.localeCompare(b.size));
  // Oldest ask first — the one waiting longest is the one to answer.
  return cards.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.key.localeCompare(b.key));
}

// The starting choice for a card: the full amount asked of every size, or
// Hub 3's count when that is lower (hasOf(line) → units; absent = no cap).
export const initialChoice = (card, hasOf) => Object.fromEntries(card.lines.map((l) => [l.requestId, hasOf ? Math.max(0, Math.min(l.qty, hasOf(l))) : l.qty]));

// +/- within 0..max (max = asked, or less when Hub 3's count is lower). 0 is "reject this size".
export function stepChoice(choice, line, delta, max = line.qty) {
  const top = Math.max(0, Math.min(line.qty, max));
  const cur = Number.isFinite(choice[line.requestId]) ? choice[line.requestId] : line.qty;
  return { ...choice, [line.requestId]: Math.max(0, Math.min(top, cur + delta)) };
}

// The lines for hub3PullSend — every size of the card is answered, 0 = reject.
export const sendLines = (card, choice) => card.lines.map((l) => ({ requestId: l.requestId, send: Math.max(0, Math.min(l.qty, Number.isFinite(choice[l.requestId]) ? choice[l.requestId] : l.qty)) }));

export const DEST_LABEL = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3" };

// ── HUB 1 / HUB 2 SUB-TABS (Junid, 5 Dec 2026 17:50) ─────────────────────────
// Each hub's open lines (sizes asked), counted the same way as the Marathon
// tab's own badge, so Hub 1 + Hub 2 always add up to it.
export const HUB3_SUBTABS = ["hub1", "hub2"];
export function countByDest(mirror, hidden = new Set()) {
  const out = { hub1: 0, hub2: 0 };
  for (const [id, e] of Object.entries(mirror || {})) {
    if (!e || !e.productId || hidden.has(id) || !(e.dest in out)) continue;
    out[e.dest] += 1;
  }
  return out;
}
// The sub-tab to show: the one the user tapped (even if it is empty now), else
// the first hub with anything asked, else Hub 1.
export const pickSubTab = (tapped, counts) => tapped || HUB3_SUBTABS.find((d) => counts[d] > 0) || "hub1";
