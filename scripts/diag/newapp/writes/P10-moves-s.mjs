// P10-moves-s: a transfer whose every line landed but whose record was not closed (Finalize), and Move Excess to the hub
// with its pick list. What the made-up data lacks is put in with __qa.set before anything is tapped, the same in both
// apps; that is not a write of the app. NOT RUN by the writer.
const stock = (tab) => ({ as: "super", size: "iphone", role: "stock", store: { "tabState:stock": tab } });
const transit = stock("intransit"), excess = stock("excess");
const T1 = "[data-transfer='qa-transfer-1']";
const landed = async (p, short = 0) => { await p.evaluate((short) => { const at = "transfers/qa-transfer-1", lines = window.__qa.get(`${at}/lines`), got = JSON.parse(JSON.stringify(lines)); const pid = Object.keys(got)[0], k = Object.keys(got[pid])[0]; got[pid][k] -= short; window.__qa.set(`${at}/received`, got); }, short); await p.wait(700); };
/** One clothing size at Marathon PE is over its target; Hub 2 is short of the same size by `need`. */
const hubNeed = async (p, need = 40) => { const ok = await p.evaluate((need) => {
  const st = window.__qa.get("stock/marathon-pe") || {}, hub = window.__qa.get("stock/hub2") || {}, prods = window.__qa.get("products") || {};
  for (const pid of Object.keys(st).sort()) { if (prods[pid]?.productType !== "clothing") continue;
    for (const k of Object.keys(st[pid]).sort()) if ((st[pid][k]?.qty || 0) >= 3) { window.__qa.set(`stock_targets/marathon-pe/${pid}/${k}`, { target: 1 }); window.__qa.set(`stock_targets/hub2/${pid}/${k}`, { target: Math.max(hub[pid]?.[k]?.qty || 0, 0) + need }); return true; } }
  return false; }, need); if (!ok) throw new Error("no clothing size with 3 units at Marathon PE"); await p.wait(700); };

// Central's website orders ("qa.more": "web-shelf", three rows, the longest waiting first; the third is one to put back). The new
// app answers them on its Shelf Checks screen, reached from Restock's row.
const web = { as: "super", size: "iphone", role: "source", store: { "qa.more": "web-shelf" } };
// The new app answers on its own Shelf Checks screen (screens/P10-moves.jsx WebRow: found, not-found, put-back).
const webNew = async (p) => { await p.wait(1500); await p.tap("[data-to='stock.shelfchecks']"); await p.waitForSelector("[data-web-row]", { timeout: 8000 }); await p.wait(1200); };
const answerNew = async (p, key, act, taps = 1) => { await webNew(p); for (let i = 0; i < taps; i++) await p.tap(`[data-web-row='${key}'] [data-act=${act}]`); await p.wait(1500); };
const answered = async (p, id, n, taps = 1) => { await p.wait(1500); for (let i = 0; i < taps; i++) await p.tap(`[data-testid=${id}]`, n); await p.wait(1500); };

export const jobs = [
  { ...web, name: "website orders: Central's list with three rows is read", quiet: true,
    old: async (p) => { await p.sees("Website orders"); }, new: async (p) => { await webNew(p); for (const k of ["qa-web-1", "qa-web-2", "qa-web-3"]) if (!(await p.$(`[data-web-row='${k}']`))) throw new Error(`${k} is not on the screen`); } },
  { ...web, name: "website orders: the longest waiting one Found",
    old: (p) => answered(p, "web-handed", 0), new: (p) => answerNew(p, "qa-web-1", "found") },
  { ...web, name: "website orders: the second one Not Found (two taps)",
    old: (p) => answered(p, "web-notfound", 1, 2), new: (p) => answerNew(p, "qa-web-2", "not-found", 2) },
  { ...web, name: "website orders: a returned piece Put Back",
    old: (p) => answered(p, "web-put-back", 0), new: (p) => answerNew(p, "qa-web-3", "put-back") },
  { ...transit, name: "transit: everything landed, Finalize Record",
    old: async (p) => { await landed(p); await p.say("Finalize record"); await p.wait(1000); },
    new: async (p) => { await landed(p); await p.tap(`${T1} [data-act=finalize]`); await p.wait(1000); } },
  { ...transit, name: "transit: landed one short, Finalize Record",
    old: async (p) => { await landed(p, 1); await p.say("Finalize record"); await p.wait(1000); },
    new: async (p) => { await landed(p, 1); await p.tap(`${T1} [data-act=finalize]`); await p.wait(1000); } },
  { ...excess, name: "excess: a shop's surplus to the hub that needs it",
    old: async (p) => { await hubNeed(p); await p.sees("to Hub 2"); await p.say("Transfer "); await p.wait(1000); },
    new: async (p) => { await hubNeed(p); await p.tap("[data-act=transfer]"); await p.wait(1000); } },
  { ...excess, name: "excess: one fewer than the hub's need",
    old: async (p) => { await hubNeed(p); await p.say("−"); await p.say("Transfer "); await p.wait(1000); },
    new: async (p) => { await hubNeed(p); await p.tap("[data-card] button[aria-label^=Less]"); await p.tap("[data-act=transfer]"); await p.wait(1000); } },
  { ...excess, name: "excess: print the pick list to Hub 2 (moves nothing)",
    old: async (p) => { await hubNeed(p); await p.say("🖨 Marathon PE → Hub 2"); await p.wait(1000); },
    new: async (p) => { await hubNeed(p); await p.tap("[aria-label='Print Pick Lists'][aria-haspopup=menu]"); await p.say("Marathon PE → Hub 2", { in: ".nx-menu" }); await p.wait(1000); } },
  // Planted: the new side finds one line short.
  { ...transit, name: "self-check: a record closed as short is caught", expect: "different",
    old: async (p) => { await landed(p); await p.say("Finalize record"); await p.wait(1000); },
    new: async (p) => { await landed(p, 1); await p.tap(`${T1} [data-act=finalize]`); await p.wait(1000); } },
];
