// P10-moves: In Transit, Excess Stock, Excess to Central, Shipment Release, Movement History, Shelf Checks.
// Press and layout: run at small, iphone and iphoneMax (320, 390, 440), filter "p10-".
// Shelf Checks is reached from the row P07 puts on Restock, which shows once a website order waits: the made-up
// rows below make one wait.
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

// In Transit's close-short needs a short-received transfer, and Shelf Checks needs website rows: the same made-up
// set-ups as writes/P10-moves-c.mjs (the fake database's own setter, and a webShelfList answer found by the fake's
// CALLABLES lookup, put in before the page's first script, then the page is loaded once more).
const shortSetUp = (p) => p.evaluate(() => {
  const t = window.__qa.get("transfers/qa-transfer-1"); if (!t) throw new Error("no qa-transfer-1 in the made-up data");
  const received = {}; let first = true;
  for (const pid of Object.keys(t.lines || {})) for (const sk of Object.keys(t.lines[pid] || {})) {
    const q = Number(t.lines[pid][sk]) || 0; (received[pid] = received[pid] || {})[sk] = first ? Math.max(0, q - 1) : q; first = false;
  }
  window.__qa.set("transfers/qa-transfer-1", { ...t, status: "discrepancy", received });
});
const AT = Date.parse("2026-12-23T08:00:00Z"), MIN = 60000;
const WEB_ROWS = [
  { key: "qa-web-1", checkId: "qa-check-1", kind: "online_pick", orderNumber: 1768, ref: "#1768", productId: "qa-web-p1", productName: "Made-up Tee", size: "M", qty: 1, createdAt: AT - 90 * MIN },
  { key: "qa-web-2", checkId: "qa-check-2", kind: "online_pick", orderNumber: 1771, ref: "#1771", productId: "qa-web-p2", productName: "Made-up Hoodie With a Long Name for Wrapping", size: "L", qty: 2, createdAt: AT - 60 * MIN },
  { key: "qa-web-3", checkId: "qa-check-3", kind: "online_return", orderNumber: 1702, ref: "#1702", productId: "qa-web-p3", productName: "Made-up Shorts", size: "S", qty: 1, createdAt: AT - 30 * MIN },
];
const shelfSetUp = async (p) => {
  await p.evaluateOnNewDocument((rows) => {
    Object.defineProperty(Object.prototype, "webShelfList", {
      configurable: true, enumerable: false, writable: true,
      value: () => {
        const done = new Set((window.__calls || []).filter((c) => c.name === "completeDisplayCheck").map((c) => c.data?.key));
        return { ok: true, on: true, checks: [], today: {}, webRows: rows.filter((r) => !done.has(r.key)) };
      },
    });
  }, WEB_ROWS);
  await p.reload({ waitUntil: "load" });
  await p.waitForSelector("[data-to='stock.shelfchecks']", { timeout: 15000 });
  await p.tap("[data-to='stock.shelfchecks']");
  await p.waitForSelector("[data-web-row]", { timeout: 8000 });
};

export const screens = [
  { name: "p10-transit-close", as: "super", go: async (p) => { await shortSetUp(p); await stock("stock.transit")(p); }, steps: [
    { name: "a short record is closed", do: (p) => p.tap("[data-act=close-short]"), may: "[data-transfer]" },
  ] },
  { name: "p10-shelfchecks", as: "super", role: "source", go: shelfSetUp, may: "[data-web-row]", steps: [
    { name: "found", do: (p) => p.tap("[data-act=found]"), may: "[data-web-row]" },
    { name: "not found asks twice", do: (p) => p.tap("[data-act=not-found]"), may: "[data-web-row]" },
    { name: "a return put back", do: (p) => p.tap("[data-act=put-back]"), may: "[data-web-row]" },
  ] },
  { name: "p10-transit", as: "super", go: stock("stock.transit"), steps: [
    { name: "one fewer arrived", do: (p) => p.tap("[data-transfer] button[aria-label^=Less]") },
    { name: "transit lanes switched", do: (p) => p.tap('[role=switch][aria-label="Transit Lanes"]') },
    // A transfer received in full leaves the list, as in today's In Transit (the same engine list `open`,
    // InTransit.engine.jsx 53-55: status !== "received"). The page gets shorter, and the scroll the tap needed
    // goes back up, so the large title moves with it. That is meant.
    { name: "a transfer is received", do: (p) => p.tap("[data-act=receive]"), may: "[data-transfer], .nx-large" },
  ] },
  { name: "p10-transit-warehouse", as: "warehouse", go: stock("stock.transit") },
  { name: "p10-excess", as: "super", go: stock("stock.excess"), may: ".nx-state, [data-card]", steps: [
    { name: "to Central", do: (p) => p.say(".nx-seg__b", "To Central") },
    { name: "place menu opens", do: (p) => p.tap('[aria-haspopup=menu][aria-label="Place"]') },
    { name: "pick list menu opens", do: (p) => p.tap('[aria-haspopup=menu][aria-label="Print Pick Lists"]') },
    { name: "typing a search", do: (p) => p.type("input[type=search]", "Tee"), may: ".nx-state, [data-card]" },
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
  { name: "p10-movements", as: "super", go: stock("stock.movements"), may: "[data-act=history], .nx-state", steps: [
    { name: "typing a search", do: (p) => p.type("input[type=search]", "Velo"), may: "[data-act=history], .nx-state" },
    { name: "a product's history opens", do: async (p) => { await p.type("input[type=search]", "Velo"); await p.tap("[data-act=history]"); } },
  ] },
];
