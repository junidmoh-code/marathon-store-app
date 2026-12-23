// P05-layby: receiving layby parcels, the Concrete send sheet (Hub 1), Hub 3's Marathon list.
// The old app opens on the hub tab saved in tabState:warehouse; the new one on the same list (App.jsx startPlace).
const at = (hub, tab) => ({ as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: hub, "tabState:warehouse": tab } });
const layby = at("hub1", "layby"), concrete = at("hub1", "concrete");
// The old Concrete cards are plain divs that open on a tap; the first one is the oldest ask, as in the new list.
const oldCard = '[data-testid=pine-designer] [style*="cursor: pointer"]';

export const jobs = [
  // Receiving: the first row is the overdue parcel in both (the engine's own order). The old typed-entry Receive comes first in its page.
  { ...layby, name: "layby: receive a parcel from its row", old: (p) => p.say("Receive", { n: 1 }), new: (p) => p.tap("[data-act=receive]") },
  { ...layby, name: "layby: receive a parcel by its typed invoice number",
    old: async (p) => { await p.type('input[placeholder^="…or type invoice"]', "l-00054"); await p.say("Receive"); },
    new: async (p) => { await p.type("[data-testid=layby-manual]", "l-00054"); await p.tap("[data-act=receive-typed]"); } },
  { ...layby, name: "layby: receive by typing, with the Enter key",
    old: async (p) => { await p.type('input[placeholder^="…or type invoice"]', "L-00045"); await p.keyboard.press("Enter"); },
    new: async (p) => { await p.type("[data-testid=layby-manual]", "L-00045"); await p.keyboard.press("Enter"); } },
  { ...layby, name: "layby: a typed number that is not expected writes nothing", quiet: true,
    old: async (p) => { await p.type('input[placeholder^="…or type invoice"]', "L-99999"); await p.say("Receive"); await p.sees("not an expected layby"); },
    new: async (p) => { await p.type("[data-testid=layby-manual]", "L-99999"); await p.tap("[data-act=receive-typed]"); await p.sees("not an expected layby"); } },
  { ...layby, name: "layby: the Exceptions list", quiet: true,
    old: async (p) => { await p.say("Exceptions"); await p.sees("L-00046"); }, new: async (p) => { await p.say("Exceptions"); await p.sees("L-00046"); } },
  { ...layby, name: "layby: self-check, the new app receives another parcel", expect: "different",
    old: (p) => p.say("Receive", { n: 1 }), new: (p) => p.tap("[data-act=receive]", 1) },

  // Concrete (Hub 1 to Hub 3): pineDesignerSend with the same { lines }.
  { ...concrete, name: "concrete: send a product as offered",
    old: async (p) => { await p.tap(oldCard); await p.say("Send"); }, new: async (p) => { await p.tap("[data-act=open-card]"); await p.tap("[data-act=send]"); } },
  { ...concrete, name: "concrete: reject one size, then send",
    old: async (p) => { await p.tap(oldCard); await p.say("Reject"); await p.say("Send"); },
    new: async (p) => { await p.tap("[data-act=open-card]"); await p.tap("[data-act=reject-size]"); await p.tap("[data-act=send]"); } },
  { ...concrete, name: "concrete: open a product and close it sends nothing", quiet: true,
    old: async (p) => { await p.tap(oldCard); await p.say("×"); }, new: async (p) => { await p.tap("[data-act=open-card]"); await p.tap(".nx-sheet .nx-x"); } },

  // Marathon (Hub 3): the list and its two hub segments read the same. (The made-up open asks have no `dest`, so no
  // card shows in either app: the send itself is proved through Concrete, which runs the same lifted engine.)
  { ...at("hub3", "marathon"), name: "marathon: the list, Hub 1 and Hub 2", quiet: true,
    old: async (p) => { await p.tap("[data-testid=hub3-sub-hub2]"); await p.sees("Nothing asked of Hub 3 for Hub 2"); },
    new: async (p) => { await p.say("Hub 2"); await p.sees("Nothing asked of Hub 3 for Hub 2"); } },
];
