// Does the first screen let go of its listeners when a job opens?   node scripts/diag/newapp/homeleft.mjs <build dir>
// Open listeners are counted (opened minus closed) before a first screen, on it, and in a stock job opened from it. What the
// first screen added must be gone in the job, unless today's app opens the same path in that same job. Exit 1: one stayed open.
import { launch, serve } from "../signal-studio/drive.mjs"; import { openPage } from "./writes.mjs";
const S = await serve(process.argv[2]), B = await launch(); let bad = 0;
const open = (p) => p.evaluate(() => { const n = {}; for (const e of window.__log || []) if (e.k === "listen" || e.k === "unlisten") n[e.path] = (n[e.path] || 0) + (e.k === "listen" ? 1 : -1); return n; });
for (const [to, role] of [["stock.movements", "stock"], ["stock.audit", "stock_audit"], ["stock.locator", "stock_locator"]]) {
  const p = await openPage(B, S.url, "/new.html", { as: "super" }), before = await open(p);
  await p.tap(".nx-tab[data-tab=stock]"); await p.wait(1500); const home = await open(p), added = Object.keys(home).filter((k) => home[k] > (before[k] || 0));
  await p.tap(`[data-to='${to}']`); await p.wait(2500); const job = await open(p); await p.done();
  const o = await openPage(B, S.url, "/", { as: "super", role }); await o.wait(2500); const today = await open(o); await o.done();
  const left = added.filter((k) => job[k] > (before[k] || 0)), own = left.filter((k) => today[k] > 0), stay = left.filter((k) => !(today[k] > 0)); if (!added.length || stay.length) bad++;
  console.log(`${!added.length ? "NOTHING MEASURED" : stay.length ? "STAYED OPEN" : "CLOSED"} first screen → ${to}: it opened ${added.length}, ${stay.length} stayed open${stay.length ? `: ${stay.join(", ")}` : ""}${own.length ? ` (${own.length} also open in today's app there: ${own.join(", ")})` : ""}`);
}
await B.close(); S.close(); process.exit(bad ? 1 : 0);
