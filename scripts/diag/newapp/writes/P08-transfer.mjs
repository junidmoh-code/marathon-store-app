// P08-transfer: Set Qty, Adjust (stock.setqty) and Transfer (stock.transfer) write exactly what today's
// Stock tabs write. Transfer runs an exact copy of Transfer.jsx lines 48-71 and 95-564 (Junid's yes of 23 Dec
// 2026); these jobs are the second of its two proofs: same movements, transit record, manualTransferClear call,
// refill-request close, and the same draft on the device (key transfer_draft_v1, same shape).
// Made-up data (scripts/diag/signal-studio/seed.js): product 2 is a sneaker with sizes 3..11; at Central
// size 3 holds 11 and size 4 holds 14; at Hub 1 size 3 holds 2 and size 8 holds 4; at Marathon PE size 3
// holds 1. Its barcode 00020002 carries no size. The perfume (barcode 00020042) is one-size; Hub 2 holds 2.
const SHOE = "Velo Airstride 90 Sail Orange", PERFUME = "Atelier Nine Amber Oud 100ml", TEE = "Marathon Club Essential Tee White";
const LOOSE = "Made Up Loose Tee Plain";   // qa-loose-1 (scripts/diag/signal-studio/more.js, "uncategorised"): no category, sizes S..XL, 40 each at Central
const setqty = { role: "stock", store: { "tabState:stock": "setqty" }, size: "iphone" };
const loose = { ...setqty, store: { "tabState:stock": "setqty", "qa.more": "uncategorised" } };
const adjust = { role: "stock", store: { "tabState:stock": "adjust" }, size: "iphone" };
const transfer = { role: "stock", store: { "tabState:stock": "transfer" }, size: "iphone", as: "super" };
const SHOE_ID = "p1700000041906", SHOE_CODE = "00020002", PERFUME_CODE = "00020042";
// A cart left on the device by today's Transfer, with a refill request from before the prefill list was removed.
const DRAFT = JSON.stringify({ schema: 1, savedAt: "2026-12-23T07:50:00.000Z", from: "hub1", to: "hub2", refillId: "qa-refill-p08", transferId: null,
  basket: { [`${SHOE_ID}__8`]: { productId: SHOE_ID, productName: SHOE, size: "8", qty: 1 } }, lineResults: {} });

// The shop assistant, given stock_management (to open Stock) and stock_add, with no stock role: made before the
// app reads anything, the same in both runs. (The fake database is made when its module loads; the change is
// put in right after, before the app's first read.)
const stockAddOnly = async (p, stockRole = null) => {
  await p.evaluateOnNewDocument((stockRole) => {
    // The first load (without stock) may have sent today's app home: open it on Set Qty again.
    try { localStorage.setItem("marathon_role", "stock"); localStorage.setItem("tabState:stock", "setqty"); } catch { /* none */ }
    let q; Object.defineProperty(window, "__qa", { configurable: true, get: () => q, set: (v) => { q = v; queueMicrotask(() => { v.set("users/qa-assistant/permissions", ["store_assistant", "place_orders", "stock_management", "stock_add"]); if (stockRole) v.set("users/qa-assistant/stockRole", stockRole); }); } });
  }, stockRole);
  await p.reload({ waitUntil: "load" }); await p.settle(700, 15000);
};

// Today's app: the Stock screen, Set Qty or Adjust tab (opened on it through tabState:stock).
const O = {
  find: async (p, name) => { await p.type('input[placeholder="Search product or barcode…"]', name.split(" ").slice(1, 3).join(" ")); await p.say(name); },
  select: async (p, n, value) => { const s = await p.$$("select"); await s[n].select(value); await p.settle(); },
  set: async (p, n, value) => { await p.tap('input[placeholder="set to"]', n); await p.keyboard.type(String(value), { delay: 15 }); await p.settle(); },
  // By the size's own name, never by its place in the row: the sixth box is another size as soon as the made-up shoe gets a half size.
  bySize: async (p, sel, size) => { const ok = await p.evaluate((sel, size) => { document.querySelectorAll("[data-qa-size]").forEach((e) => e.removeAttribute("data-qa-size"));
    const e = [...document.querySelectorAll(sel)].find((x) => (x.tagName === "BUTTON" ? (/ here$/.test(x.textContent) ? x : null) : x.parentElement)?.firstElementChild?.textContent.trim() === size);
    e?.setAttribute("data-qa-size", ""); return !!e; }, sel, size); if (!ok) throw new Error(`no box for size ${size}`); await p.tap("[data-qa-size]"); },
  setSize: async (p, size, value) => { await O.bySize(p, 'input[placeholder="set to"]', size); await p.keyboard.type(String(value), { delay: 15 }); await p.settle(); },
  intent: (p, label) => p.say(label),
  note: (p, text) => p.type('input[placeholder="PO #, found in back, damaged …"]', text),
  commit: (p, label) => p.say(label),
  delta: (p, v) => p.type('input[placeholder="e.g. -2 or 3"]', v),
  reason: (p, t) => p.type('input[placeholder="miscount / damaged / found / …"]', t),
  apply: (p) => p.say("Apply adjustment"),
  scanBox: 'input[placeholder="Scan or type a barcode… ↵"]',
  scan: async (p, code) => { await p.type(O.scanBox, code); await p.keyboard.press("Enter"); await p.settle(); },
};
const T = {
  open: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.transfer']"); },
  scan: async (p, code) => { await p.type("input[data-act=scan]", code); await p.keyboard.press("Enter"); await p.settle(); },
  send: async (p, to) => { await p.tap("[data-act=destination]"); await p.tap(`[data-dest="${to}"]`); await p.tap("[data-act=confirm]"); },
};
// The new app: Stock tab, Set Quantity.
// Today's print sheet (BarcodePrint, the same in both apps): optionally another count for its one size, then "Print selected".
const printSelected = async (p, count) => {
  await p.sees("Print selected");
  if (count != null) {
    await p.evaluate(() => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Print selected"); let s = b; while (s && !s.querySelector("input[type=number]")) s = s.parentElement; s?.querySelector("input[type=number]")?.setAttribute("data-qa-count", ""); });
    await p.tap("input[data-qa-count]"); await p.evaluate(() => document.querySelector("input[data-qa-count]").select()); await p.keyboard.type(String(count), { delay: 15 }); await p.settle();
  }
  await p.say("Print selected"); await p.settle(1500);
};
// tabState:stock "setqty" (and, once stock.setqty answers to "adjust", "adjust") boots the new app straight onto Set Quantity,
// as it boots today's Stock onto that tab. Tapping the Stock tab there pops to Stock home and opens Set Quantity a second
// time (its reads twice), so only go there when it is not already on screen (P07's onRestock, a0ad22b1).
const onSetQty = (p) => p.evaluate(() => {
  const seen = (sel) => [...document.querySelectorAll(sel)].some((e) => e.getClientRects().length && !e.closest("[inert]"));
  const titled = [...document.querySelectorAll("h1, .nx-nav__title")].some((e) => e.getClientRects().length && !e.closest("[inert]") && e.textContent.trim() === "Set Quantity");
  return titled && (seen("input[type=search][placeholder=\"Search product or barcode\"]") || seen("[data-act=adjust]") || seen("[data-act=commit]")) && !seen("[data-to='stock.setqty']");
});
const go = async (p, mode) => {
  if (!(await onSetQty(p))) { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.setqty']"); }
  if (mode === "adjust") await p.say("Adjust", { in: ".nx-seg" });
};
const N = {
  find: async (p, name) => { await p.type('input[type=search][placeholder="Search product or barcode"]', name.split(" ").slice(1, 3).join(" ")); await p.tap(`[data-act=pick][aria-label="${name}"]`); },
  location: async (p, label) => { await p.say("Location"); await p.say(label, { in: ".nx-choice" }); },
  size: async (p, label) => { await p.say("Size", { in: ".nx-group" }); await p.say(label, { in: ".nx-choice" }); },
  set: async (p, size, value) => { await p.type(`input[data-size="${size}"]`, String(value)); },
  intent: (p, key) => p.tap(`[data-intent="${key}"]`),
  note: (p, text) => p.type("input[placeholder^='PO #']", text),
  commit: (p) => p.tap("[data-act=commit]"),
  delta: (p, v) => p.type("input[data-act=delta]", v),
  reason: (p, t) => p.type("input[data-act=reason]", t),
  apply: (p) => p.tap("[data-act=adjust]"),
};

export const jobs = [
  // ── Set Qty ──
  { ...setqty, as: "super", name: "set qty: received into Central, two sizes of a sneaker (intake pop-up follows)",
    old: async (p) => { await O.find(p, SHOE); await O.set(p, 0, 15); await O.set(p, 1, 20); await O.commit(p, "Received — 2 sizes"); await p.sees("2 sizes updated"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.set(p, "3", 15); await N.set(p, "4", 20); await N.commit(p); await p.sees("2 sizes updated"); } },
  { ...setqty, as: "super", name: "set qty: received at Hub 1, one size, with a note",
    old: async (p) => { await O.find(p, SHOE); await O.select(p, 0, "hub1"); await O.setSize(p, "8", 9); await O.note(p, "PO 1234"); await O.commit(p, "Received — 1 size"); await p.sees("1 size updated"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.location(p, "Hub 1"); await N.set(p, "8", 9); await N.note(p, "PO 1234"); await N.commit(p); await p.sees("1 size updated"); } },
  { ...setqty, as: "super", name: "set qty: opening balance at Central",
    old: async (p) => { await O.find(p, SHOE); await O.intent(p, "Opening balance"); await O.set(p, 0, 12); await O.commit(p, "Opening balance — 1 size"); await p.sees("1 size updated"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.intent(p, "opening"); await N.set(p, "3", 12); await N.commit(p); await p.sees("1 size updated"); } },
  { ...setqty, as: "super", name: "set qty: correction down to 0 at Marathon PE",
    old: async (p) => { await O.find(p, SHOE); await O.select(p, 0, "marathon-pe"); await O.intent(p, "Correction"); await O.set(p, 0, 0); await O.commit(p, "Correction — 1 size"); await p.sees("1 size updated"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.location(p, "Marathon PE"); await N.intent(p, "correction"); await N.set(p, "3", 0); await N.commit(p); await p.sees("1 size updated"); } },
  { ...setqty, as: "super", name: "set qty: stock-take up and down at Central",
    old: async (p) => { await O.find(p, SHOE); await O.intent(p, "Stock-take"); await O.set(p, 0, 10); await O.set(p, 1, 16); await O.commit(p, "Stock-take — 2 sizes"); await p.sees("2 sizes updated"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.intent(p, "stocktake"); await N.set(p, "3", 10); await N.set(p, "4", 16); await N.commit(p); await p.sees("2 sizes updated"); } },
  { ...setqty, as: "super", name: "set qty: received lower than now is refused, nothing written", quiet: true,
    old: async (p) => { await O.find(p, SHOE); await O.set(p, 0, 2); await O.commit(p, "Received — 1 size"); await p.sees("can't reduce stock"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.set(p, "3", 2); await N.commit(p); await p.sees("can't reduce stock"); } },
  { ...setqty, as: "super", name: "set qty: received perfume into Central (today: the intake share-out call, no wizard, as every seeded product has a category)",
    old: async (p) => { await O.find(p, PERFUME); await O.set(p, 0, 30); await O.commit(p, "Received — 1 size"); await p.sees("1 size updated"); },
    new: async (p) => { await go(p); await N.find(p, PERFUME); await N.set(p, "_", 30); await N.commit(p); await p.sees("1 size updated"); } },
  // A product with no category is the one kind today's Set Qty still asks about (SetQuantity.engine.jsx: additive, Central, !intakeDistributes)
  ...["super", "warehouse"].map((as) => ({ ...loose, as, name: `set qty: receive an uncategorised product into Central, share-out question follows (wizard: today's InitialDistributionWizard, bridge until P20; proves setqty-save) (${as === "super" ? "owner" : as})`,
    old: async (p) => { await O.find(p, LOOSE); await O.set(p, 0, 45); await O.commit(p, "Received — 1 size"); await p.sees("1 size updated"); await p.sees("Start Distribution"); await p.say("Skip for Now"); },
    new: async (p) => { await go(p); await N.find(p, LOOSE); await N.set(p, "S", 45); await N.commit(p); await p.sees("1 size updated"); await p.sees("Start Distribution"); await p.say("Skip for Now"); } })),
  { ...setqty, as: "super", printer: true, name: "set qty: received at Hub 1, then the barcode print sheet (reserves the codes) (print sheet: today's BarcodePrint, bridge until P18)",
    old: async (p) => { await O.find(p, SHOE); await O.select(p, 0, "hub1"); await O.setSize(p, "8", 9); await O.commit(p, "Received — 1 size"); await p.say("🏷️ Print barcodes"); await p.sees("Print selected"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.location(p, "Hub 1"); await N.set(p, "8", 9); await N.commit(p); await p.tap("[data-act=print]"); await p.sees("Print selected"); } },
  // The sheet is today's; what the NEW screen hands it (product, sizes, counts) is P08's, and reaches the printing log on
  // "Print selected" (printing is a write). Same receipt on both sides; the print job below compares the log, and the
  // hand-off self-check plants another count in the sheet on the new side only. Both self-checks must be CAUGHT before
  // print-barcodes goes into PASSED.
  { ...setqty, as: "super", printer: true, name: "set qty: received at Hub 1, then Print selected (print sheet: today's BarcodePrint, bridge until P18)",
    old: async (p) => { await O.find(p, SHOE); await O.select(p, 0, "hub1"); await O.setSize(p, "8", 9); await O.commit(p, "Received — 1 size"); await p.say("🏷️ Print barcodes"); await printSelected(p); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.location(p, "Hub 1"); await N.set(p, "8", 9); await N.commit(p); await p.tap("[data-act=print]"); await printSelected(p); } },
  { ...setqty, as: "super", printer: true, name: "self-check: the same receipt, another count reaches the printing log on the new side only", expect: "different",
    old: async (p) => { await O.find(p, SHOE); await O.select(p, 0, "hub1"); await O.setSize(p, "8", 9); await O.commit(p, "Received — 1 size"); await p.say("🏷️ Print barcodes"); await printSelected(p); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.location(p, "Hub 1"); await N.set(p, "8", 9); await N.commit(p); await p.tap("[data-act=print]"); await printSelected(p, 8); } },
  { ...setqty, as: "super", printer: true, name: "self-check: the same receipt, but the print sheet is opened only in the new app (its own writes alone)", expect: "different",
    old: async (p) => { await O.find(p, SHOE); await O.select(p, 0, "hub1"); await O.setSize(p, "8", 9); await O.commit(p, "Received — 1 size"); await p.sees("1 size updated"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.location(p, "Hub 1"); await N.set(p, "8", 9); await N.commit(p); await p.tap("[data-act=print]"); await p.sees("Print selected"); } },
  { ...setqty, as: "super", name: "set qty: received clothing into Central",
    old: async (p) => { await O.find(p, TEE); await O.set(p, 2, 25); await O.commit(p, "Received — 1 size"); await p.sees("1 size updated"); },
    new: async (p) => { await go(p); await N.find(p, TEE); await N.set(p, "L", 25); await N.commit(p); await p.sees("1 size updated"); } },
  { ...setqty, as: "warehouse", name: "set qty: warehouse receives at Hub 1",
    old: async (p) => { await O.find(p, SHOE); await O.select(p, 0, "hub1"); await O.setSize(p, "8", 6); await O.commit(p, "Received — 1 size"); await p.sees("1 size updated"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.location(p, "Hub 1"); await N.set(p, "8", 6); await N.commit(p); await p.sees("1 size updated"); } },

  // ── Adjust (admin only) ──
  { ...adjust, as: "super", name: "adjust: minus one at Hub 1 with a reason",
    old: async (p) => { await O.select(p, 0, "hub1"); await O.find(p, SHOE); await O.select(p, 1, "8"); await O.delta(p, "-1"); await O.reason(p, "damaged"); await O.apply(p); await p.sees("Adjusted -1"); },
    new: async (p) => { await go(p, "adjust"); await N.location(p, "Hub 1"); await N.find(p, SHOE); await N.size(p, "8"); await N.delta(p, "-1"); await N.reason(p, "damaged"); await N.apply(p); await p.sees("Adjusted -1"); } },
  // A device last left on Adjust (tabState:stock "adjust"): today's Stock opens on Adjust. The new app opens Set Quantity on
  // the Set Qty half, a deliberate difference (S145-REDESIGN, 24 Dec: Adjust only from the Adjust row), so one tap more.
  { ...adjust, as: "super", name: "adjust: last left on Adjust, Set Quantity opens on Set Qty (deliberate), Adjust tapped, minus one at Hub 1",
    old: async (p) => { await O.select(p, 0, "hub1"); await O.find(p, SHOE); await O.select(p, 1, "8"); await O.delta(p, "-1"); await O.reason(p, "damaged"); await O.apply(p); await p.sees("Adjusted -1"); },
    new: async (p) => { if (!(await onSetQty(p)) || (await p.evaluate(() => !!document.querySelector("[data-act=adjust]")))) throw new Error("did not open on the Set Qty half of Set Quantity"); await p.say("Adjust", { in: ".nx-seg" }); await N.location(p, "Hub 1"); await N.find(p, SHOE); await N.size(p, "8"); await N.delta(p, "-1"); await N.reason(p, "damaged"); await N.apply(p); await p.sees("Adjusted -1"); } },
  { ...adjust, as: "super", name: "adjust: plus three at Central",
    old: async (p) => { await O.select(p, 0, "central"); await O.find(p, SHOE); await O.select(p, 1, "3"); await O.delta(p, "3"); await O.reason(p, "found in back"); await O.apply(p); await p.sees("Adjusted +3"); },
    new: async (p) => { await go(p, "adjust"); await N.location(p, "Central"); await N.find(p, SHOE); await N.size(p, "3"); await N.delta(p, "3"); await N.reason(p, "found in back"); await N.apply(p); await p.sees("Adjusted +3"); } },
  { ...adjust, as: "super", name: "adjust: no reason is refused, nothing written", quiet: true,
    old: async (p) => { await O.select(p, 0, "central"); await O.find(p, SHOE); await O.select(p, 1, "3"); await O.delta(p, "3"); await O.apply(p); await p.sees("A reason is required"); },
    new: async (p) => { await go(p, "adjust"); await N.location(p, "Central"); await N.find(p, SHOE); await N.size(p, "3"); await N.delta(p, "3"); await N.apply(p); await p.sees("A reason is required"); } },

  // ── Set Qty for a person with stock_add and no stock role (actorRole null; the rules refuse, as today) ──
  { ...setqty, as: "assistant", name: "set qty: stock_add without a stock role",
    old: async (p) => { await stockAddOnly(p); await O.find(p, SHOE); await O.set(p, 0, 15); await O.commit(p, "Received — 1 size"); await p.wait(800); },
    new: async (p) => { await stockAddOnly(p); await go(p); await N.find(p, SHOE); await N.set(p, "3", 15); await N.commit(p); await p.wait(800); } },
  { ...setqty, as: "assistant", name: "set qty: stock_add with the store stock role",
    old: async (p) => { await stockAddOnly(p, "store"); await O.find(p, SHOE); await O.set(p, 0, 15); await O.commit(p, "Received — 1 size"); await p.wait(800); },
    new: async (p) => { await stockAddOnly(p, "store"); await go(p); await N.find(p, SHOE); await N.set(p, "3", 15); await N.commit(p); await p.wait(800); } },

  // ── Transfer ──
  { ...transfer, name: "transfer: open the screen", quiet: true, old: (p) => p.settle(), new: (p) => T.open(p) },
  { ...transfer, name: "transfer: Hub 1 to Hub 2 by search, one step",
    old: async (p) => { await p.say("Hub 1"); await p.type('input[placeholder="Search in Hub 1…"]', "Airstride 90"); await p.say(SHOE); await p.type('input[placeholder="0"]', "2"); await p.say("Destination →"); await p.say("Hub 2"); await p.say("Confirm → Hub 2"); await p.sees("Transferred 1 line"); },
    new: async (p) => { await T.open(p); await p.tap("[data-src=hub1]"); await p.type("input[type=search]", "Airstride 90"); await p.tap(`[aria-label="${SHOE}"][aria-expanded]`); await p.type('input[data-size="3"]', "2"); await T.send(p, "hub2"); await p.sees("Transferred 1 line"); } },
  { ...transfer, as: "warehouse", name: "transfer: warehouse, Hub 2 to Hub 1 by scan",
    old: async (p) => { await p.say("Hub 2"); await O.scan(p, PERFUME_CODE); await p.say("Destination →"); await p.say("Hub 1"); await p.say("Confirm → Hub 1"); await p.sees("Transferred 1 line"); },
    new: async (p) => { await T.open(p); await p.tap("[data-src=hub2]"); await T.scan(p, PERFUME_CODE); await T.send(p, "hub1"); await p.sees("Transferred 1 line"); } },
  { ...transfer, as: "warehouse", name: "transfer: warehouse, Central to Hub 1, in transit",
    old: async (p) => { await p.say("Central"); await O.scan(p, PERFUME_CODE); await p.say("Destination →"); await p.say("Hub 1"); await p.say("Confirm → Hub 1"); await p.sees("in transit to Hub 1"); },
    new: async (p) => { await T.open(p); await p.tap("[data-src=central]"); await T.scan(p, PERFUME_CODE); await T.send(p, "hub1"); await p.sees("in transit to Hub 1"); } },
  { ...transfer, name: "transfer: Central to Hub 1 by scan, in transit, clears the open request",
    old: async (p) => { await p.say("Central"); await O.scan(p, PERFUME_CODE); await p.say("Destination →"); await p.say("Hub 1"); await p.say("Confirm → Hub 1"); await p.sees("in transit to Hub 1"); },
    new: async (p) => { await T.open(p); await p.tap("[data-src=central]"); await T.scan(p, PERFUME_CODE); await T.send(p, "hub1"); await p.sees("in transit to Hub 1"); } },
  { ...transfer, name: "transfer: Central to Marathon PE, scan twice, Add button",
    old: async (p) => { await p.say("Central"); await O.scan(p, PERFUME_CODE); await p.type(O.scanBox, PERFUME_CODE); await p.say("Add"); await p.say("Destination →"); await p.say("Marathon PE"); await p.say("Confirm → Marathon PE"); await p.sees("in transit to Marathon PE"); },
    new: async (p) => { await T.open(p); await p.tap("[data-src=central]"); await T.scan(p, PERFUME_CODE); await p.type("input[data-act=scan]", PERFUME_CODE); await p.tap("[data-act=add]"); await T.send(p, "marathon-pe"); await p.sees("in transit to Marathon PE"); } },
  { ...transfer, name: "transfer: a sneaker scan asks which size",
    old: async (p) => { await p.say("Hub 1"); await O.scan(p, SHOE_CODE); await p.sees("Which size?"); await O.bySize(p, "button", "8"); await p.say("Destination →"); await p.say("Hub 2"); await p.say("Confirm → Hub 2"); await p.sees("Transferred 1 line"); },
    new: async (p) => { await T.open(p); await p.tap("[data-src=hub1]"); await T.scan(p, SHOE_CODE); await p.tap('.nx-sz[data-size="8"]'); await T.send(p, "hub2"); await p.sees("Transferred 1 line"); } },
  { ...transfer, name: "transfer: more than the source holds fails, the line is kept to retry",
    old: async (p) => { await p.say("Hub 2"); for (let i = 0; i < 3; i++) await O.scan(p, PERFUME_CODE); await p.say("Destination →"); await p.say("Hub 1"); await p.say("Confirm → Hub 1"); await p.sees("Transfer incomplete"); },
    new: async (p) => { await T.open(p); await p.tap("[data-src=hub2]"); for (let i = 0; i < 3; i++) await T.scan(p, PERFUME_CODE); await T.send(p, "hub1"); await p.sees("Transfer incomplete"); } },
  { ...transfer, name: "transfer: a saved cart with a refill request is restored and sent", store: { ...transfer.store, transfer_draft_v1: DRAFT },
    old: async (p) => { await p.say("Restore cart"); await p.say("Destination →"); await p.say("Confirm → Hub 2"); await p.sees("Transferred 1 line"); },
    new: async (p) => { await T.open(p); await p.tap("[data-act=restore]"); await p.tap("[data-act=destination]"); await p.tap("[data-act=confirm]"); await p.sees("Transferred 1 line"); } },
  { ...transfer, name: "transfer: a saved cart is discarded", quiet: true, store: { ...transfer.store, transfer_draft_v1: DRAFT },
    old: (p) => p.say("Discard"), new: async (p) => { await T.open(p); await p.tap("[data-act=discard]"); } },
  { ...transfer, name: "transfer: the cart is cleared", quiet: true,
    old: async (p) => { await p.say("Hub 2"); await O.scan(p, PERFUME_CODE); await p.say("Clear"); },
    new: async (p) => { await T.open(p); await p.tap("[data-src=hub2]"); await T.scan(p, PERFUME_CODE); await p.tap("[data-act=clear]"); } },

  // ── Self-checks: a planted difference must be caught ──
  { ...setqty, as: "super", name: "self-check: another count is set", expect: "different",
    old: async (p) => { await O.find(p, SHOE); await O.set(p, 0, 15); await O.commit(p, "Received — 1 size"); },
    new: async (p) => { await go(p); await N.find(p, SHOE); await N.set(p, "3", 16); await N.commit(p); } },
  ...["super", "warehouse"].map((as) => ({ ...loose, as, name: `self-check: an uncategorised product, another count (wizard: today's InitialDistributionWizard, bridge until P20) (${as === "super" ? "owner" : as})`, expect: "different",
    old: async (p) => { await O.find(p, LOOSE); await O.set(p, 0, 45); await O.commit(p, "Received — 1 size"); await p.sees("Start Distribution"); await p.say("Skip for Now"); },
    new: async (p) => { await go(p); await N.find(p, LOOSE); await N.set(p, "S", 46); await N.commit(p); await p.sees("Start Distribution"); await p.say("Skip for Now"); } })),
  { ...transfer, name: "self-check: another destination", expect: "different",
    old: async (p) => { await p.say("Hub 2"); await O.scan(p, PERFUME_CODE); await p.say("Destination →"); await p.say("Hub 1"); await p.say("Confirm → Hub 1"); },
    new: async (p) => { await T.open(p); await p.tap("[data-src=hub2]"); await T.scan(p, PERFUME_CODE); await T.send(p, "marathon-pe"); } },
  { ...adjust, as: "super", name: "self-check: another reason", expect: "different",
    old: async (p) => { await O.select(p, 0, "central"); await O.find(p, SHOE); await O.select(p, 1, "3"); await O.delta(p, "3"); await O.reason(p, "found in back"); await O.apply(p); },
    new: async (p) => { await go(p, "adjust"); await N.location(p, "Central"); await N.find(p, SHOE); await N.size(p, "3"); await N.delta(p, "3"); await N.reason(p, "miscount"); await N.apply(p); } },
];
