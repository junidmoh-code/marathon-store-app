// P10-moves: In Transit, Excess Stock (Move Excess), Shipment Release, Movement History, Shelf Checks.
// Each app opens on the same job: the old one through its saved role and tab, the new one through the same
// saved values (src/next/App.jsx startPlace → screenForRole), so neither side taps its way there.
const stock = (tab) => ({ role: "stock", store: { "tabState:stock": tab } });
const transit = { as: "super", size: "iphone", ...stock("intransit") };
const T1 = "[data-transfer='qa-transfer-1']";
// The made-up open transfers have no units in In Transit, so every line of a receive is refused (insufficient_stock)
// and only the record is stamped. The same set-up on both sides, before anything is tapped: each line of the given
// transfers has its units put in In Transit, as a dispatch leaves them. After the receive, both sides check that
// units really left In Transit, and stop if none did. __qa.set is the fake database's own setter.
const transitSetUp = (p, ids = ["qa-transfer-1"]) => p.evaluate((ids) => {
  const parked = {};
  for (const id of ids) for (const [pid, sizes] of Object.entries(window.__qa.get(`transfers/${id}/lines`) || {})) for (const [key, q] of Object.entries(sizes || {})) {
    const path = `stock/in_transit/${pid}/${key}`, cur = window.__qa.get(path) || {}, qty = (Number(cur.qty) || 0) + (Number(q) || 0);
    window.__qa.set(path, { ...cur, qty }); parked[path] = qty;
  }
  if (!Object.keys(parked).length) throw new Error(`no lines on ${ids.join(", ")} in the made-up data`);
  window.__qaTransitParked = parked; return Object.keys(parked).length;
}, ids);
const receivedCheck = async (p) => {
  await p.settle();
  const moved = await p.evaluate(() => Object.entries(window.__qaTransitParked || {}).reduce((n, [path, was]) => n + Math.max(0, was - (Number((window.__qa.get(path) || {}).qty) || 0)), 0));
  if (!(moved > 0)) throw new Error("the receive moved no units out of In Transit");
};

// Move Excess has nothing to move in the made-up data (no /stock_targets). The same set-up runs in both apps
// before anything is tapped: one clothing size at Marathon PE gets a target of 1, so its surplus (>= 2 above
// target, the store minimum) shows. Marathon PE routes to Hub 2, which has no target and so no need: the whole
// surplus is recommended to Central. __qa.set is the fake database's own setter; it is not a write of the app.
const excessSetUp = (p) => p.evaluate(() => {
  const st = window.__qa.get("stock/marathon-pe") || {}, prods = window.__qa.get("products") || {};
  for (const pid of Object.keys(st).sort()) {
    const pr = prods[pid]; if (!pr || pr.productType !== "clothing") continue;
    for (const k of Object.keys(st[pid]).sort()) if ((st[pid][k]?.qty || 0) >= 3) { window.__qa.set(`stock_targets/marathon-pe/${pid}/${k}`, { target: 1 }); return `${pid}|${k}`; }
  }
  throw new Error("no clothing size with 3 units at Marathon PE");
});
const excess = { as: "super", size: "iphone", ...stock("excess") };

// The made-up held lines (seed.js settings/stockHold/held) have no units parked in In Transit, so a release is
// refused (insufficient_stock: "the fulfil never parked this line's units") and writes nothing in either app.
// The same set-up on both sides, before anything is tapped: each held line's units are put in In Transit, as a
// fulfil under holding leaves them. __qa.set is the fake database's own setter, not a write of the app.
export const heldSetUp = (p) => p.evaluate(() => {
  const held = window.__qa.get("settings/stockHold/held") || {}, lines = [], parked = {};
  for (const dest of Object.keys(held)) for (const [id, line] of Object.entries(held[dest] || {})) {
    if (!line?.productId) continue;
    const key = (line.size == null || line.size === "" || line.size === "Free Size") ? "_" : String(line.size).replace(/[.#$/[\]]/g, "_");
    const path = `stock/in_transit/${line.productId}/${key}`, cur = window.__qa.get(path) || {}, qty = Number(line.qty) || 1;
    window.__qa.set(path, { ...cur, qty: (Number(cur.qty) || 0) + qty }); parked[path] = (Number(cur.qty) || 0) + qty;
    lines.push({ dest, id, path, qty });
  }
  if (!lines.length) throw new Error("no held lines in the made-up data");
  window.__qaHeldLines = lines; window.__qaParked = parked;
  return lines.length;
});
// After a release, the same check on both sides: every line that left the held list took its units out of
// In Transit, and at least one did. A refused release (insufficient_stock, nothing written) can then never pass.
export const releasedCheck = async (p) => {
  await p.settle();
  const bad = await p.evaluate(() => {
    const lines = window.__qaHeldLines || [], parked = window.__qaParked || {}, drop = {};
    const gone = lines.filter((l) => !window.__qa.get(`settings/stockHold/held/${l.dest}/${l.id}`));
    if (!gone.length) return "no held line was released";
    for (const l of gone) drop[l.path] = (drop[l.path] || 0) + l.qty;
    for (const [path, want] of Object.entries(drop)) {
      const now = Number((window.__qa.get(path) || {}).qty) || 0;
      if (parked[path] - now < want) return `${path}: ${parked[path] - now} of ${want} released units left In Transit`;
    }
    return null;
  });
  if (bad) throw new Error(`the release did not move the units: ${bad}`);
};

// Excess to Central has nothing over target in the made-up data either. The same set-up in both apps: Hub 2's
// footwear default switched on with a run of 1 for every size Hub 2 holds 3 or more of, so those cells show
// excess. A made-up config value in the fake database only, before anything is tapped; the app writes nothing here.
const centralSetUp = (p) => p.evaluate(() => {
  const st = window.__qa.get("stock/hub2") || {}, run = {};
  for (const pid of Object.keys(st)) for (const k of Object.keys(st[pid] || {})) if ((st[pid][k]?.qty || 0) >= 3) run[k] = 1;
  window.__qa.set("config/refillEngine/footwearTargets", { hub2: true });
  window.__qa.set("config/refillEngine/footwearRunByLocation/hub2", run);
  return Object.keys(run).length;
});
// Both apps open on Inventory Health's role. The old one then taps "Excess Inventory"; the new one opens Excess to
// Central straight from the saved tab (package more entry, tab "excess"; HealthView keeps no saved tab). Both then
// pick Hub 2 and open the first card.
const central = { as: "super", size: "iphone", role: "health", store: { "tabState:health": "excess" } };
const oldCentral = async (p) => { await centralSetUp(p); await p.settle(); await p.say("Excess Inventory"); await p.say("Hub 2"); await p.tap('[role=button][aria-expanded="false"]'); };
const newCentral = async (p) => { await centralSetUp(p); await p.settle(); if (await p.$('[aria-label="Hub"]')) await p.say("Hub 2", { in: '[aria-label="Hub"]' }); await p.tap("[data-act=card]"); };

// The new app opens on Restock (the saved role "source", App.jsx startPlace), with the Website Orders row at its
// top. If it does not, say where it is and what it shows, so the run tells why.
const onRestockRow = async (p) => {
  try { await p.waitForSelector(".nx-tabpane[data-on] [data-to='stock.shelfchecks']", { visible: true, timeout: 8000 }); }
  catch {
    const where = await p.text(".nx-tabpane[data-on] .nx-screen[data-pos=top] h1"), role = await p.evaluate(() => localStorage.getItem("marathon_role"));
    throw new Error(`no Website Orders row after the reload: on "${where || "?"}" (saved role ${role}); the screen shows: ${(await p.text(".nx-tabpane[data-on] .nx-screen[data-pos=top]")).replace(/\s+/g, " ").slice(0, 200)}`);
  }
};

export const jobs = [
  // ── In Transit (C101) ──
  { ...transit, name: "transit: receive a transfer in full",
    old: async (p) => { await transitSetUp(p); await p.say("Receive into Hub 1"); await receivedCheck(p); },
    new: async (p) => { await transitSetUp(p); await p.tap(`${T1} [data-act=receive]`); await receivedCheck(p); } },
  { ...transit, name: "transit: receive a transfer one short on its first line",
    old: async (p) => { await transitSetUp(p); await p.refill("input[type=number]", "1"); await p.say("Receive into Hub 1"); await receivedCheck(p); },
    new: async (p) => { await transitSetUp(p); await p.tap(`${T1} button[aria-label^="Less"]`); await p.tap(`${T1} [data-act=receive]`); await receivedCheck(p); } },
  { ...transit, name: "transit: admin switches the transit lanes off",
    old: (p) => p.tap('[aria-label="Toggle transit lanes"]'),
    new: (p) => p.tap('[role=switch][aria-label="Transit Lanes"]') },
  { ...transit, as: "warehouse", name: "transit: a warehouse account receives (no switch for it)",
    old: async (p) => { await transitSetUp(p); await p.say("Receive into Hub 1"); await receivedCheck(p); },
    new: async (p) => { await transitSetUp(p); if (await p.$('[role=switch][aria-label="Transit Lanes"]')) throw new Error("the transit switch shows to a non-admin"); await p.tap(`${T1} [data-act=receive]`); await receivedCheck(p); } },

  // ── Excess Stock: Move Excess (C129). Admin only. ──
  { ...excess, name: "excess: move a store's surplus to Central",
    old: async (p) => { await excessSetUp(p); await p.settle(); await p.say("→ Central"); await p.say("Transfer ", { in: "body" }); },
    new: async (p) => { await excessSetUp(p); await p.settle(); await p.say("To Central"); await p.tap("[data-act=transfer]"); } },
  { ...excess, name: "excess: move one fewer than recommended to Central",
    old: async (p) => { await excessSetUp(p); await p.settle(); await p.say("→ Central"); await p.say("−"); await p.say("Transfer ", { in: "body" }); },
    new: async (p) => { await excessSetUp(p); await p.settle(); await p.say("To Central"); await p.tap("[data-card] button[aria-label^=Less]"); await p.tap("[data-act=transfer]"); } },

  // ── Excess to Central (C052, C053): a guarded screen, its logic copied word for word ──
  { ...central, name: "excess to central: send a card's whole excess",
    old: async (p) => { await oldCentral(p); await p.say("Transfer ", { in: "body" }); },
    new: async (p) => { await newCentral(p); await p.tap("[data-act=transfer]"); } },
  { ...central, name: "excess to central: send one fewer, then undo",
    old: async (p) => { await oldCentral(p); await p.say("−"); await p.say("Transfer ", { in: "body" }); await p.say("Undo"); },
    new: async (p) => { await newCentral(p); await p.tap("[data-card] button[aria-label^=Less]"); await p.tap("[data-act=transfer]"); await p.say("Undo"); } },
  // Not the owner: an account with the PIN preset "admin" (seed.js PROFILES), which opens Inventory Health but is
  // not the super admin. Its actorRole is HealthView's own (stockRole), so the movements carry that role.
  { ...central, as: "admin", name: "excess to central: a health user who is not the owner sends a card's whole excess",
    old: async (p) => { await oldCentral(p); await p.say("Transfer ", { in: "body" }); },
    new: async (p) => { await newCentral(p); await p.tap("[data-act=transfer]"); } },

  // ── Shipment Release (C159): the owner, and the switch ──
  // A named delegate, not the owner (seed.js stockHold delegates hold qa-admin-plus): releases, and has no
  // owner controls in either app.
  { as: "admin-plus", size: "iphone", role: "stock_hold", name: "shipment: a delegate (not the owner) releases",
    old: async (p) => { await heldSetUp(p); if ((await p.text("body")).includes("Turn OFF")) throw new Error("the old app shows the owner switch to a delegate"); await p.say("📦 Box arrived — release"); await releasedCheck(p); },
    new: async (p) => { await heldSetUp(p); if (await p.$('[role=switch][aria-label="Holding"]')) throw new Error("the owner switch shows to a delegate"); await p.tap("[data-act=release]"); await releasedCheck(p); } },
  { as: "super", size: "iphone", role: "stock_hold", name: "shipment: the box arrived, release it",
    old: async (p) => { await heldSetUp(p); await p.say("📦 Box arrived — release"); await releasedCheck(p); },
    new: async (p) => { await heldSetUp(p); await p.tap("[data-act=release]"); await releasedCheck(p); } },
  { as: "super", size: "iphone", role: "stock_hold", name: "shipment: one line did not arrive; it is carried, the rest released",
    old: async (p) => { await heldSetUp(p); await p.say("Check the lines"); await p.say("Not arrived"); await p.say("📦 Box arrived — release"); await releasedCheck(p); },
    new: async (p) => { await heldSetUp(p); await p.tap("[data-act=lines]"); await p.tap("[data-act=not-arrived]"); await p.tap("[data-act=release]"); await releasedCheck(p); } },
  { as: "super", size: "iphone", role: "stock_hold", name: "shipment: the owner names a delegate",
    // The first account in the list, as both apps list them (Object.entries of the one users read).
    old: async (p) => { const n = await p.evaluate(() => { const [uid, u] = Object.entries(window.__qa.get("users") || {})[0] || []; return u?.username || String(uid).slice(0, 6); }); await p.say(n, { in: "div[style*='flex-wrap']" }); },
    new: (p) => p.tap("[data-act=delegate]") },
  { as: "super", size: "iphone", role: "stock_hold", name: "shipment: the owner turns holding off",
    old: (p) => p.say("Turn OFF"),
    new: (p) => p.tap('[role=switch][aria-label="Holding"]') },

  // ── Movement History (C130): reads only ──
  { as: "super", size: "iphone", ...stock("history"), name: "movements: find a product and open its history", quiet: true,
    old: async (p) => { await p.type('input[placeholder="Search product or barcode…"]', "Velo"); await p.say("History ▸"); },
    new: async (p) => { await p.type("input[type=search]", "Velo"); await p.tap("[data-act=history]"); } },

  // ── Shelf Checks (A104, C238, C239): opening Source. Today SourceView mounts ShelfChecksPanel loc="central"
  //    stripOnly, which calls webShelfList({ loc: "central" }) at once; the new Restock's ShelfChecksRow does the
  //    same through the same engine. That call is a write (it drops out-of-date checks on the server): key
  //    shelfChecksOpen, which this job lets pass. Nothing is tapped on either side. ──
  { as: "super", size: "iphone", role: "source", name: "shelf checks: open",
    old: (p) => p.settle(),
    new: (p) => p.settle() },
  // Every account that opens Source makes the call today, not only the owner.
  { as: "warehouse", size: "iphone", role: "source", name: "shelf checks: open, as a warehouse account",
    old: (p) => p.settle(),
    new: (p) => p.settle() },
  // Going on from Restock into Shelf Checks reads nothing new: today the strip is one panel above every Source tab.
  { as: "super", size: "iphone", role: "source", store: { "qa.more": "web-shelf" }, name: "shelf checks: Restock, then Shelf Checks (no second call)",
    old: (p) => p.settle(),
    new: async (p) => { await p.settle(); await onRestockRow(p); await p.tap("[data-to='stock.shelfchecks']"); await p.waitForSelector("[data-web-row]", { timeout: 8000 }); await p.settle(); } },
  // Planted: opening Shelf Checks from Restock makes no second call any more (one engine, 7dcc2502), so the planted
  // difference is an answer: the new side opens Shelf Checks and marks the first website line found. The seed's
  // made-up website rows on both sides ("qa.more": "web-shelf"), set before the page loads.
  { as: "super", size: "iphone", role: "source", store: { "qa.more": "web-shelf" }, name: "self-check: shelf checks opened and a line answered", expect: "different",
    old: (p) => p.settle(),
    new: async (p) => { await p.settle(); await onRestockRow(p); await p.tap("[data-to='stock.shelfchecks']"); await p.waitForSelector("[data-web-row='qa-web-1']", { timeout: 8000 }); await p.tap("[data-web-row='qa-web-1'] [data-act=found]"); await p.settle(); } },

  // ── Self-checks: a planted difference must be caught ──
  { ...transit, name: "self-check: another transfer is received", expect: "different",
    old: async (p) => { await transitSetUp(p, ["qa-transfer-1", "qa-transfer-2"]); await p.say("Receive into Hub 1"); await receivedCheck(p); },
    new: async (p) => { await transitSetUp(p, ["qa-transfer-1", "qa-transfer-2"]); await p.tap("[data-transfer='qa-transfer-2'] [data-act=receive]"); await receivedCheck(p); } },
  { ...excess, name: "self-check: excess sends one fewer than the old app", expect: "different",
    old: async (p) => { await excessSetUp(p); await p.settle(); await p.say("→ Central"); await p.say("Transfer ", { in: "body" }); },
    new: async (p) => { await excessSetUp(p); await p.settle(); await p.say("To Central"); await p.tap("[data-card] button[aria-label^=Less]"); await p.tap("[data-act=transfer]"); } },
  { as: "super", size: "iphone", role: "stock_hold", name: "self-check: holding switched instead of released", expect: "different",
    old: async (p) => { await heldSetUp(p); await p.say("📦 Box arrived — release"); await releasedCheck(p); },
    new: async (p) => { await heldSetUp(p); await p.tap('[role=switch][aria-label="Holding"]'); } },
];
