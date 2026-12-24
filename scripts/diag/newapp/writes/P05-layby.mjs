// P05-layby: receiving layby parcels, the Concrete send sheet (Hub 1), Hub 3's Marathon list.
// The old app opens on the hub tab saved in tabState:warehouse; the new one on the same list (App.jsx startPlace).
const at = (hub, tab) => ({ as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: hub, "tabState:warehouse": tab } });
const layby = at("hub1", "layby"), concrete = at("hub1", "concrete");
// The old Concrete cards are plain divs that open on a tap; the first one is the oldest ask, as in the new list.
const hub3 = at("hub3", "marathon"), MIRROR = "refill_engine/hub3Pull/open";
const asks = (p) => p.evaluate((path) => { const m = window.__qa.get(path) || {}; for (const k of Object.keys(m)) m[k] = { ...m[k], dest: m[k].from }; window.__qa.set(path, m); }, MIRROR).then(() => p.wait(600));
const oldHub3Card = '[data-testid=hub3-pull] [role=tabpanel] > div[style*="cursor: pointer"]';
const oldCard = '[data-testid=pine-designer] [style*="cursor: pointer"]';
// The old sheet's one main button is the last child of its panel: "Send N to …", or "Reject all" once every size is at 0
// (Hub3PullTab.jsx: the IIFE after the lines). p.say("Send") would land on the plain "Send to …" text when it says "Reject all".
const oldMain = (tid) => `[data-testid=${tid}] div[style*="position: fixed"] > div > button:last-child`;
// A size's Reject button turns into Undo when it took (Hub3PullTab.jsx: rejected ? "Undo" : "Reject").
const oldReject = async (p, tid) => { const before = await p.evaluate((t) => [...document.querySelectorAll(`[data-testid=${t}] button`)].filter((b) => b.textContent.trim() === "Undo").length, tid);
  await p.say("Reject", { in: `[data-testid=${tid}]` });
  const after = await p.evaluate((t) => [...document.querySelectorAll(`[data-testid=${t}] button`)].filter((b) => b.textContent.trim() === "Undo").length, tid);
  if (after !== before + 1) throw new Error(`the reject did not take (${before} -> ${after} Undo)`); await p.sees("Undo"); };

/** Two clicks at one place with nothing between them, as a hurried hand does (as lead-settings.mjs). */
const twice = async (p, sel) => {
  const at = await p.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.getClientRects().length && !x.closest("[inert]")); if (!e || e.disabled) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
  if (!at) throw new Error(`double click ${sel}: not there or switched off`);
  await p.mouse.click(...at); await p.mouse.click(...at); await p.settle();
};

export const jobs = [
  // Receiving: the first row is the overdue parcel in both (the engine's own order). The old typed-entry Receive comes first in its page.
  { ...layby, name: "layby: receive a parcel from its row", old: (p) => p.say("Receive", { n: 1 }), new: (p) => p.tap("[data-act=receive]") },
  // The next parcel moves up under the finger: the second tap must not receive it (data-glide, the app-wide guard).
  { ...layby, name: "layby: Receive tapped twice fast on a row", old: (p) => p.say("Receive", { n: 1 }), new: (p) => twice(p, "[data-act=receive]") },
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
    old: async (p) => { await p.tap(oldCard); await oldReject(p, "pine-designer"); await p.tap(oldMain("pine-designer")); },
    new: async (p) => { await p.tap("[data-act=open-card]"); await p.tap("[data-act=reject-size]"); await p.tap("[data-act=send]"); } },
  { ...concrete, name: "concrete: open a product and close it sends nothing", quiet: true,
    old: async (p) => { await p.tap(oldCard); await p.say("×"); }, new: async (p) => { await p.tap("[data-act=open-card]"); await p.tap(".nx-sheet .nx-x"); } },

  // Marathon (Hub 3). The made-up open asks carry `from` but not the `dest` the list groups by, so the sending jobs give
  // each its `dest` (= from) in the page first, the same in both apps.
  { ...hub3, name: "marathon: send a product to the hub that asked", old: async (p) => { await asks(p); await p.tap(oldHub3Card); await p.say("Send"); },
    new: async (p) => { await asks(p); await p.tap("[data-act=open-card]"); await p.tap("[data-act=send]"); } },
  { ...hub3, name: "marathon: Hub 2's asks, reject a size, then send", old: async (p) => { await asks(p); await p.tap("[data-testid=hub3-sub-hub2]"); await p.tap(oldHub3Card); await oldReject(p, "hub3-pull"); await p.tap(oldMain("hub3-pull")); },
    new: async (p) => { await asks(p); await p.say("Hub 2"); await p.tap("[data-act=open-card]"); await p.tap("[data-act=reject-size]"); await p.tap("[data-act=send]"); } },
  { ...hub3, name: "marathon: the list, Hub 1 and Hub 2", quiet: true,
    old: async (p) => { await p.tap("[data-testid=hub3-sub-hub2]"); await p.sees("Nothing asked of Hub 3 for Hub 2"); },
    new: async (p) => { await p.say("Hub 2"); await p.sees("Nothing asked of Hub 3 for Hub 2"); } },
];
