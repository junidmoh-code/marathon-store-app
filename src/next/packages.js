// ─── PACKAGES: HOW MANY HANDS ADD SCREENS WITHOUT TOUCHING THE SAME LINES ────
// Every file in ./packages/ is picked up by itself. A package file is small and
// loads nothing until one of its screens opens:
//   import { screen } from "../lazy";
//   export default {
//     screens: { "stock.locator": screen(() => import("../screens/P11-locator.jsx"), "StockLocator") },
//     more:    { "stock.locator.product": { title: "Product", job: "…", card: "stock_locator", role: "stock_locator" } },  // screens registry.js does not have
//     hosts:   [{ for: /^stock\.locator/, Host: screen(() => import("../hosts/P11-locator.jsx"), "LocatorHost") }],
//     icons:   { ruler: <path d="…" /> },   // only new names, drawn on the 24 grid like icons.jsx (then the file is .jsx)
//   };
// A host is an unseen component that runs the engine for a job (make it with
// createHost in ./engine.jsx). It is mounted only while a screen whose key
// matches `for` is open in the tab in front, and is given { app, onExit, onHeld }.
// It calls onHeld(true) while leaving it would lose work (a half-scanned
// transfer, a send on its way): then it stays, whatever tab is in front.
//
// A package with a mistake is left out and said in the console: it must never
// stop the app. packages.test.js fails on the same mistakes.
import { addIcons } from "./icons";
import { SCREENS } from "./registry";

export const PACKAGE_SCREENS = {};
export const PACKAGE_HOSTS = [];
export const PACKAGE_PROBLEMS = [];

export function takeIn(files, out = { screens: PACKAGE_SCREENS, hosts: PACKAGE_HOSTS, problems: PACKAGE_PROBLEMS }) {
  const bad = (path, why) => { out.problems.push(`${path}: ${why}`); console.error(`[packages] ${path}: ${why}`); };
  for (const path of Object.keys(files).sort()) {
    const p = files[path]?.default;
    if (!p) { bad(path, "has no default export"); continue; }
    for (const [key, x] of Object.entries(p.more || {})) { if (SCREENS[key]) bad(path, `${key} is already in the registry`); else SCREENS[key] = x; }
    for (const [key, C] of Object.entries(p.screens || {})) {
      if (!SCREENS[key]) bad(path, `${key} is not in the registry: add it under "more"`);
      else if (out.screens[key]) bad(path, `${key} is drawn by two packages`);
      else if (!C) bad(path, `${key} has no component`);
      else out.screens[key] = C;
    }
    for (const h of p.hosts || []) { if (!(h.for instanceof RegExp) || !h.Host) bad(path, "a host needs { for: /…/, Host }"); else out.hosts.push({ ...h, id: `${path}:${out.hosts.length}` }); }
    if (p.icons) addIcons(p.icons).forEach((n) => bad(path, `the icon name ${n} is taken`));
  }
  return out;
}
takeIn(import.meta.glob("./packages/*.{js,jsx}", { eager: true }));
