// ─── THE WEEK'S MOST ORDERED SNEAKERS (Junid, 10 Dec 2026) ───────────────────
// Once a week, from the seven finished day rollups (about 56 KB each, read
// server-side), write one tiny node the assistant view reads once:
//   /insights_rollup/popularSneakers = { builtAt, from, to, items: [{id, n}] }
// It sits under /insights_rollup because staff can already read there and no
// client can write there — no rules change. "Ordered" = a sneaker line placed.

const { expandDay } = require("../insightsRollup/rollupCodec.cjs");
const { saDateStringOf, shiftSaDate } = require("../insightsRollup/builder.cjs");

const POPULAR_PATH = "insights_rollup/popularSneakers";
// More than the screen shows: each shop drops the ones it does not sell or
// cannot supply, and still has to fill its row.
const KEEP = 40;

/** The seven SA dates before today, oldest first. */
function weekDates(nowMs) {
  const today = saDateStringOf(nowMs);
  return [7, 6, 5, 4, 3, 2, 1].map((n) => shiftSaDate(today, -n));
}

/** [{id, n}], most ordered first; ties break on id so a re-run is identical. */
function rankSneakers(events, limit = KEEP) {
  const counts = new Map();
  for (const e of events) {
    // Category too: "sneaker" is the order lane's fallback type, so a perfume
    // can carry it.
    if (!e || e.action !== "placed" || e.productType !== "sneaker" || e.productCategory !== "Footwear" || !e.productId) continue;
    counts.set(e.productId, (counts.get(e.productId) || 0) + 1);
  }
  return [...counts]
    .map(([id, n]) => ({ id, n }))
    .sort((a, b) => b.n - a.n || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/** Seven point reads, one write. An empty week keeps last week's list. */
async function buildPopular({ db, nowMs }) {
  const dates = weekDates(nowMs);
  const events = [];
  let days = 0;
  for (const date of dates) {
    const node = (await db.ref(`insights_rollup/days/${date}`).once("value")).val();
    const rows = node ? expandDay(node) : null;
    if (!rows) continue;
    days += 1;
    for (const r of rows) events.push(r);
  }
  const items = rankSneakers(events);
  if (!items.length) return { written: false, days, count: 0 };
  await db.ref(POPULAR_PATH).set({ builtAt: nowMs, from: dates[0], to: dates[6], items });
  return { written: true, days, count: items.length };
}

module.exports = { POPULAR_PATH, weekDates, rankSneakers, buildPopular };
