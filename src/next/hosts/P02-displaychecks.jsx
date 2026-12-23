// ─── DISPLAY CHECKS: ONE ENGINE FOR THE LIST AND ITS SETTINGS (P02-displaychecks) ───
// The old module's own first part (pages/DisplayChecks/index.engine.jsx, lifted word for word):
// which shop, who may manage, the per-shop switches, and the ONE feed listener that Today and
// Analytics share. Mounted only while a shop.checks screen is open in the tab in front, so the
// feed is read while the job is open and not after, as today.
import { createHost } from "../engine";
import { useDisplayChecksEngine } from "../../pages/DisplayChecks/index.engine.jsx";

const checks = createHost(({ app, onExit }) => useDisplayChecksEngine({ onExit, products: app.products }));
export const DisplayChecksHost = checks.Host;
export const useDisplayChecks = checks.use;
