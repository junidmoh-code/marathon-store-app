// ─── AN ADDRESS OR A SAVED ROLE → A SCREEN ───────────────────────────────────
// Alerts, emails and bookmarks point at today's app: an address after the # or a
// saved role. The registry already says which screen each of them is.
import { isMissingProductsHash } from "../utils/missingProductsRoute";
import { SCREENS } from "./registry";

/** may(key): only a screen this person may open; the first that fits wins. */
export function screenForHash(hash, may = () => true) {
  if (!hash || hash === "#" || hash === "#admin" || hash === "#tv") return null;
  if (isMissingProductsHash(hash)) return may("stock.missing") ? "stock.missing" : null;
  return Object.keys(SCREENS).find((k) => SCREENS[k].hash && (hash === SCREENS[k].hash || hash.startsWith(`${SCREENS[k].hash}/`)) && may(k)) || null;
}
/** tab: the old screen's remembered tab, when it had one. also: a second old tab that the same screen now holds. */
export function screenForRole(role, tab) {
  if (!role) return null;
  const all = Object.keys(SCREENS).filter((k) => SCREENS[k].role === role);
  return (tab && all.find((k) => SCREENS[k].tab === tab || SCREENS[k].also === tab)) || all.find((k) => !SCREENS[k].tab) || all[0] || null;
}
