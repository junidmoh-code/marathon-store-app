// ─── PACKAGES: HOW MANY HANDS ADD SCREENS WITHOUT TOUCHING THE SAME LINES ────
// Every file in ./packages/ is picked up by itself. A package file is small and
// loads nothing until one of its screens opens:
//   import { screen } from "../lazy";
//   export default {
//     screens: { "stock.locator": screen(() => import("../screens/stock-locator.jsx"), "StockLocator") },
//     more:    { "stock.locator.product": { title: "Product", job: "…", card: "stock_locator", role: "stock_locator" } },  // screens registry.js does not have
//     hosts:   [{ for: /^stock\.restock/, Host: screen(() => import("../hosts/restock.jsx"), "RestockHost") }],
//   };
// A host is an unseen component that runs the engine for a job: it is mounted
// only while a screen whose key matches `for` is open in the tab in front, and
// is given { app, onExit }. That keeps the data read the same as today.
import { SCREENS } from "./registry";

const files = import.meta.glob("./packages/*.js", { eager: true });
export const PACKAGE_SCREENS = {};
export const PACKAGE_HOSTS = [];
for (const path of Object.keys(files).sort()) {
  const p = files[path].default;
  for (const [key, x] of Object.entries(p.more || {})) { if (SCREENS[key]) throw new Error(`${path}: ${key} is already in the registry`); SCREENS[key] = x; }
  for (const [key, C] of Object.entries(p.screens || {})) { if (PACKAGE_SCREENS[key]) throw new Error(`${path}: ${key} is drawn by two packages`); PACKAGE_SCREENS[key] = C; }
  for (const h of p.hosts || []) PACKAGE_HOSTS.push({ ...h, id: `${path}:${PACKAGE_HOSTS.length}` });
}
