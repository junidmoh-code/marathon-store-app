// P10-moves: In Transit, Excess Stock, Excess to Central, Shipment Release, Movement History, Shelf Checks.
// Press and layout: run at small, iphone and iphoneMax (320, 390, 440), filter "p10-".
// Shelf Checks (stock.shelfchecks) is not here: it is reached only from the row P07 puts on Restock, and that row
// shows only once a website order waits. The made-up webShelfList answers with no rows, so the screen cannot be
// reached on made-up data. Its empty state is drawn by kit parts only.
const stock = (key) => async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap(`[data-to='${key}']`); };

// Excess to Central has nothing over target in the made-up data: the same set-up as the writes jobs (Hub 2's
// footwear default on, a run of 1 for every size Hub 2 holds 3 or more of). Made-up data only.
const centralSetUp = (p) => p.evaluate(() => {
  const st = window.__qa.get("stock/hub2") || {}, run = {};
  for (const pid of Object.keys(st)) for (const k of Object.keys(st[pid] || {})) if ((st[pid][k]?.qty || 0) >= 3) run[k] = 1;
  window.__qa.set("config/refillEngine/footwearTargets", { hub2: true });
  window.__qa.set("config/refillEngine/footwearRunByLocation/hub2", run);
});
const hub2 = async (p) => { if (await p.$('[aria-label="Hub"]')) await p.say('[aria-label="Hub"] .nx-seg__b', "Hub 2"); };

export const screens = [
  { name: "p10-transit", as: "super", go: stock("stock.transit"), steps: [
    { name: "one fewer arrived", do: (p) => p.tap("[data-transfer] button[aria-label^=Less]") },
    { name: "transit lanes switched", do: (p) => p.tap('[role=switch][aria-label="Transit Lanes"]') },
    { name: "a transfer is received", do: (p) => p.tap("[data-act=receive]"), may: "[data-transfer]" },
  ] },
  { name: "p10-transit-warehouse", as: "warehouse", go: stock("stock.transit") },
  { name: "p10-excess", as: "super", go: stock("stock.excess"), steps: [
    { name: "to Central", do: (p) => p.say(".nx-seg__b", "To Central") },
    { name: "place menu opens", do: (p) => p.tap('[aria-haspopup=menu][aria-label="Place"]') },
    { name: "pick list menu opens", do: (p) => p.tap('[aria-haspopup=menu][aria-label="Print Pick Lists"]') },
    { name: "typing a search", do: (p) => p.type("input[type=search]", "Tee") },
  ] },
  // The owner, through Excess Stock (the admin's row).
  { name: "p10-excess-central", as: "super", go: async (p) => { await centralSetUp(p); await stock("stock.excess")(p); await p.tap("[data-to='stock.excess.central']"); await hub2(p); }, steps: [
    { name: "another hub", do: (p) => p.tap('[aria-label="Hub"] .nx-seg__b', 0), may: "[data-card]" },
    { name: "a card opens", do: (p) => p.tap("[data-act=card]"), may: "[data-card]" },
    { name: "one fewer", do: async (p) => { await p.tap("[data-act=card]"); await p.tap("[data-card] button[aria-label^=Less]"); }, may: "[data-card]" },
    { name: "a card is sent", do: async (p) => { await p.tap("[data-act=card]"); await p.tap("[data-act=transfer]"); }, may: "[data-card]" },
  ] },
  // A Health user opens it straight, as Health's Excess Inventory tab today (role health, saved tab "excess").
  { name: "p10-excess-central-health", as: "warehouse", role: "health", store: { "tabState:health": "excess" }, go: async (p) => { await centralSetUp(p); await hub2(p); } },
  { name: "p10-shipment", as: "super", role: "stock_hold", go: async () => {}, steps: [
    { name: "the lines open", do: (p) => p.tap("[data-act=lines]"), may: "[data-shipment] ~ *, [data-shipment]" },
    { name: "a line not arrived", do: async (p) => { await p.tap("[data-act=lines]"); await p.tap("[data-act=not-arrived]"); }, may: "[data-shipment] ~ *, [data-shipment]" },
    { name: "a delegate named", do: (p) => p.tap("[data-act=delegate]") },
    { name: "the box is released", do: (p) => p.tap("[data-act=release]"), may: "[data-shipment] ~ *, [data-shipment]" },
  ] },
  { name: "p10-movements", as: "super", go: stock("stock.movements"), steps: [
    { name: "typing a search", do: (p) => p.type("input[type=search]", "Velo") },
    { name: "a product's history opens", do: async (p) => { await p.type("input[type=search]", "Velo"); await p.tap("[data-act=history]"); } },
  ] },
];
