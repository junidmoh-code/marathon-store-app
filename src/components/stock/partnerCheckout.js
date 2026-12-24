// ─── WHICH DISPLAY LINES A CHECKOUT MAY REFUSE (S86, Junid 16 Dec 2026) ──────
//
// "It keeps saying a display partner is already on its way ... I have the item
// and no one is waiting for it." A CUSTOMER's display-partner order was refused
// whenever ANY display request was open for that shoe: another customer's
// partner order nobody collected, a new-stock refill for the division (which
// names no shop), or a sold display's refill. The customer's line was dropped.
//
// The refusal dates from 8 Sep, when every partner order also sent a new pair
// to the wall. Since S34 (9 Dec) it does not: the till's SALE raises the wall's
// replacement, behind its own check (displayOnSale.js). So a customer's
// partner order is a customer order, and no open request refuses it.
//
// Still refused:
//   • a display-pair PULL (displayPairRequest): it takes one named pair off a
//     wall and schedules that wall's refill, so one at a time holds;
//   • the same shoe in the same size twice as a partner in ONE cart — a double
//     tap. Different sizes are different pairs.
// PURE. `hasOpen(line)` answers "is a request open for this pull's wall?".

export const isPullLine = (line) => line?.displayPairRequest === true;

/** → { refused: Map(line → "open_request" | "repeat") } in cart order. */
export function refusedDisplayLines(lines, { storeOf, hasOpen }) {
  const refused = new Map();
  const seen = new Set();
  for (const line of lines || []) {
    if (!line?.requestDisplayPartner) continue;
    const pull = isPullLine(line);
    const key = pull ? `pull::${storeOf(line)}::${line.product.id}`
      : `partner::${line.product.id}::${line.size ?? ""}`;
    if (seen.has(key)) { refused.set(line, "repeat"); continue; }
    const wall = `wall::${storeOf(line)}::${line.product.id}`;
    // A partner accepted earlier in THIS cart is an open request too; the
    // orders `hasOpen` reads do not hold it yet. (CodeRabbit, PR #1225.)
    if (pull && (seen.has(wall) || hasOpen(line))) { refused.set(line, "open_request"); continue; }
    seen.add(key);
    if (!pull) seen.add(wall);
  }
  return { refused };
}

/** What the assistant is told, or "" when nothing was left out. */
export function refusedLinesMessage(refused) {
  const names = (why) => [...new Set([...refused].filter(([, w]) => w === why).map(([l]) => l.product.name))].join(", ");
  const out = [];
  const open = names("open_request"), repeat = names("repeat");
  if (open) out.push(`The display pair of ${open} was not requested: a display request for it is already open. Order it as a display partner instead.`);
  if (repeat) out.push(`${repeat} was on this order twice as a display request, so it was placed once.`);
  return out.length ? `${out.join("\n\n")}\n\nEverything else on this order was placed.` : "";
}
