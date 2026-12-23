// P04-hublists: clothing refills (Hub 2) and display refills (Hub 1), the same job in both apps.
const cr = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub2", "tabState:warehouse": "clothing" } };
const disp = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub1", "tabState:warehouse": "refills" } };
const CARD = "[data-order-card]";
// Old: the first card's header opens it. New: the first row opens the refill.
const openOld = (p) => p.tap(`${CARD} [role=button][aria-expanded]`);
const openNew = (p) => p.tap("[data-act=open-refill]");

// Made-up data changed in the page before the job, the same in both apps (__qa.set records no write):
// the signed-in hub worker without a stock role, and the due display refills made clothing (no size question).
const noStockRole = async (p) => { await p.evaluate(() => window.__qa.set("users/qa-warehouse/stockRole", null)); await p.settle(); };
const clothingDue = async (p) => {
  await p.evaluate(() => { const os = window.__qa.get("orders") || {}; for (const o of Object.values(os)) if (o && o.requestDisplayPartner && o.displayRefillHub === "hub1" && !o.displayRefillStatus && o.productId) { window.__qa.set(`products/${o.productId}/categoryKey`, "t-shirts"); window.__qa.set(`products/${o.productId}/category`, "Clothing"); } });
  await p.settle();
};

/** Two taps at one place with nothing between them, as a hurried hand does (as writes/lead-settings.mjs). */
const twice = async (p, sel) => {
  const at = await p.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length && !x.closest("[inert]")); if (!e || e.disabled) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
  if (!at) throw new Error(`double tap ${sel}: not there or switched off`);
  await p.mouse.click(...at); await p.mouse.click(...at); await p.settle();
};

export const jobs = [
  { ...cr, name: "clothing refill: no stock role, reject the first size",
    // p.sees stops the job when the words are not there: the account really has no stock role in both apps.
    old: async (p) => { await noStockRole(p); await openOld(p); await p.sees("No stock role"); await p.say("✕", { in: CARD }); await p.say("Send", { in: CARD }); },
    new: async (p) => { await noStockRole(p); await openNew(p); await p.sees("No stock role"); await p.tap("[data-act=cr-reject]"); await p.tap("[data-act=cr-send]"); } },
  { ...disp, name: "display refill: refilled, clothing (no size question)",
    old: async (p) => { await clothingDue(p); await p.say("Refilled"); },
    new: async (p) => { await clothingDue(p); await p.tap("[data-act=refilled]"); } },
  { ...cr, name: "clothing refill: send as filled in",
    old: async (p) => { await openOld(p); await p.say("Send", { in: CARD }); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=cr-send]"); } },
  // The first size starts at 1 in the made-up data, so one less alone switches Send off in both apps: less, then more.
  { ...cr, name: "clothing refill: one less and one more of the first size, then send",
    old: async (p) => { await openOld(p); await p.say("−", { in: CARD }); await p.say("+", { in: CARD }); await p.say("Send", { in: CARD }); },
    new: async (p) => { await openNew(p); await p.tap('[aria-label^="Less size"]'); await p.tap('[aria-label^="More size"]'); await p.tap("[data-act=cr-send]"); } },
  { ...cr, name: "clothing refill: reject the first size, send the rest",
    old: async (p) => { await openOld(p); await p.say("✕", { in: CARD }); await p.say("Send", { in: CARD }); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=cr-reject]"); await p.tap("[data-act=cr-send]"); } },
  { ...cr, name: "clothing refill: type an amount for the first size, then send",
    old: async (p) => { await openOld(p); await p.type(`${CARD} input[type=number]`, "1"); await p.say("Send", { in: CARD }); },
    new: async (p) => { await openNew(p); await p.type("[data-act=cr-qty]", "1"); await p.tap("[data-act=cr-send]"); } },
  { ...cr, name: "clothing refill: send, then undo on the row it left",
    old: async (p) => { await openOld(p); await p.say("Send", { in: CARD }); await p.say("Undo"); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=cr-send]"); await p.tap("[data-act=cr-undo]"); } },
  { ...cr, name: "clothing refill: undo from history",
    old: async (p) => { await p.say("History"); await p.say("Undo"); },
    new: async (p) => { await p.say("History"); await p.tap("[data-act=cr-undo]"); } },

  { ...disp, name: "display refill: refilled, size chosen",
    old: async (p) => { await p.say("Refilled"); await p.tap('button[style*="min-width: 56px"]'); await p.say("is on the display"); },
    new: async (p) => { await p.tap("[data-act=refilled]"); await p.tap(".nx-sz"); await p.tap("[data-act=display-size-send]"); } },
  // One tap in the old app, two fast taps in the new: the second must write nothing (one refill, the same writes).
  { ...disp, name: "display refill: size chosen, Send tapped twice fast",
    old: async (p) => { await p.say("Refilled"); await p.tap('button[style*="min-width: 56px"]'); await p.say("is on the display"); },
    new: async (p) => { await p.tap("[data-act=refilled]"); await p.tap(".nx-sz"); await twice(p, "[data-act=display-size-send]"); } },
  // A row that leaves after its button: a quick second tap must not act on the next row (one row changed).
  { ...disp, name: "display refill: Stock Depleted tapped twice fast",
    old: (p) => p.say("Stock Depleted"), new: (p) => twice(p, "[data-act=depleted]") },
  { ...disp, name: "display refill: Refilled (no size question) tapped twice fast",
    old: async (p) => { await clothingDue(p); await p.say("Refilled"); },
    new: async (p) => { await clothingDue(p); await twice(p, "[data-act=refilled]"); } },
  { ...disp, name: "display refill: stock depleted",
    old: (p) => p.say("Stock Depleted"), new: (p) => p.tap("[data-act=depleted]") },
  { ...disp, name: "display refill: undo a completed one",
    old: async (p) => { await p.say("Show Completed"); await p.say("Undo"); },
    new: async (p) => { await p.tap("[data-act=show-completed]"); await p.tap("[data-act=display-undo]"); } },

  // Self-checks: a planted difference must be caught.
  { ...disp, name: "self-check: another display refill is marked depleted", expect: "different",
    old: (p) => p.say("Stock Depleted"), new: (p) => p.tap("[data-act=depleted]", 1) },
  { ...cr, name: "self-check: a size rejected instead of sent", expect: "different",
    old: async (p) => { await openOld(p); await p.say("Send", { in: CARD }); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=cr-reject]"); await p.tap("[data-act=cr-send]"); } },
];
