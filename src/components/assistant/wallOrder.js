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
