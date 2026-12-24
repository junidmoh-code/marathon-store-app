// ─── AN ADDRESS OR A SAVED ROLE → A SCREEN ───────────────────────────────────
// Alerts, emails and bookmarks point at today's app: an address after the # or a
// saved role. The registry already says which screen each of them is.
import { isMissingProductsHash } from "../utils/missingProductsRoute";
import { SCREENS } from "./registry";

/** may(key): only a screen this person may open; the first that fits wins. */
export function screenForHash(hash, may = () => true) {
  if (!hash || hash === "#" || hash === "#admin" || hash === "#tv") return null;
  if (isMissingProductsHash(hash)) return may("stock.missing") ? "stock.missing" : null;
  const at = (k) => SCREENS[k].hash || SCREENS[k].answers;   // answers: see registry.js
  return Object.keys(SCREENS).find((k) => at(k) && (hash === at(k) || hash.startsWith(`${at(k)}/`)) && may(k)) || null;
}
/** tab: the old screen's remembered tab, when it had one. also: a second old tab that the same screen now holds. */
export function screenForRole(role, tab) {
  if (!role) return null;
  const all = Object.keys(SCREENS).filter((k) => SCREENS[k].role === role);
  return (tab && all.find((k) => SCREENS[k].tab === tab || SCREENS[k].also === tab)) || all.find((k) => !SCREENS[k].tab) || all[0] || null;
}
/** The tab a device was last left on. Today's Stock screen shows Transfer to anyone but a stock admin who was left on
 *  Adjust (StockView ADMIN_ONLY_TABS), so a second old tab counts only for them. */
export const tabFor = (role, tab, stockAdmin) => (role === "stock" && tab === "adjust" && !stockAdmin ? "transfer" : tab);
/** What opening a screen leaves behind as the last Stock tab, as tapping that tab does today. Set Quantity holds two old
 *  tabs and saves its own. */
export const stockTabOf = (key) => { const x = SCREENS[key]; return x?.role === "stock" && x.tab && !x.also ? x.tab : null; };
