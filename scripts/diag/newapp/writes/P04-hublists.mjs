// P04-hublists: clothing refills (Hub 2) and display refills (Hub 1), the same job in both apps.
const cr = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub2", "tabState:warehouse": "clothing" } };
const disp = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub1", "tabState:warehouse": "refills" } };
const CARD = "[data-order-card]";
// Old: the first card's header opens it. New: the first row opens the refill.
const openOld = (p) => p.tap(`${CARD} [role=button][aria-expanded]`);
const openNew = (p) => p.tap("[data-act=open-refill]");

export const jobs = [
  { ...cr, name: "clothing refill: send as filled in",
    old: async (p) => { await openOld(p); await p.say("Send", { in: CARD }); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=cr-send]"); } },
  { ...cr, name: "clothing refill: one less of the first size, then send",
    old: async (p) => { await openOld(p); await p.say("−", { in: CARD }); await p.say("Send", { in: CARD }); },
    new: async (p) => { await openNew(p); await p.tap('[aria-label^="Less size"]'); await p.tap("[data-act=cr-send]"); } },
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
