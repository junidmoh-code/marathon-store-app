// The popular shoes on top of the order wall, remembered for the next opening.
//
// Which shoes lead is known only when the week's list AND the hubs' stock are in,
// the last answers of the screen: on a slow line the wall opened newest first and
// seconds later put other shoes, with other photos, under the person's eyes. So it
// opens with the last settled answer for this shop, and changes only if the new
// one is different. ORDER ONLY: stock, sizes, badges and what may be ordered never
// come from here.
export const TOP_KEY = "mc.wallTop";
const KEEP_MS = 14 * 24 * 3600 * 1000;     // the list changes once a week

const read = () => { try { const v = JSON.parse(localStorage.getItem(TOP_KEY)); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };

/** The ids (joined by ",") that led this shop's wall last time, or "". */
export function rememberedTop(shop, now = Date.now()) {
  const e = read()[shop];
  return e && typeof e.top === "string" && now - e.at < KEEP_MS && now >= e.at - KEEP_MS ? e.top : "";
}
export function rememberTop(shop, top, now = Date.now()) {
  if (!shop) return;
  const all = read();
  if (all[shop]?.top === top && now - all[shop].at < KEEP_MS / 4) return;
  try { localStorage.setItem(TOP_KEY, JSON.stringify({ ...all, [shop]: { top, at: now } })); } catch { /* full or refused: as before */ }
}

// ── WHAT IS BEING LOOKED AT STAYS WHERE IT IS ────────────────────────────────
// On a first visit nothing is remembered: the wall opens newest first, and the popular shoes and the hubs' stock come in
// seconds later. The cards down to the last one on view keep their places; the new order starts right below them.
// Order only: every card still shows its own live stock, badge and sizes, and the list holds the same products.
/** `next` with the first `n` cards of `shown` left in place (those still in it, as they are now). Pure. */
export function keepSeen(shown, next, n) {
  if (!n || !shown || shown === next) return next;
  const now = new Map(next.map((p) => [p.id, p]));
  const seen = shown.slice(0, n).map((p) => now.get(p.id)).filter(Boolean);
  if (seen.every((p, i) => next[i] === p)) return next;
  const on = new Set(seen);
  return [...seen, ...next.filter((p) => !on.has(p))];
}
/** How many cards down to the last one on view; 0 while nobody has scrolled and no photo is up yet (then nothing is lost by moving). */
export function seenCount(box) {
  if (!box?.querySelectorAll) return 0;
  const view = box.getBoundingClientRect();
  let n = 0, photo = box.scrollTop > 0;
  for (const el of box.querySelectorAll("[data-n]")) {
    const r = el.getBoundingClientRect();
    if (!r.height || r.bottom <= view.top || r.top >= view.bottom) continue;
    n = Math.max(n, Number(el.dataset.n) + 1);
    photo ||= [...el.querySelectorAll("img")].some((i) => i.complete && i.naturalWidth > 0);
  }
  return photo ? n : 0;
}
