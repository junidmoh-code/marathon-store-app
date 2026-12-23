// The first screens of the new app: taking an order, a hub's queue, settings (package src/next/packages/slice.js).
const SHOE = "Velo Airstride 90 Sail Orange", SHOE2 = "Solstice Retro Runner Cream Green", TEE = "Marathon Club Essential Tee White";
const shop = { as: "assistant", role: "assistant", size: "iphone" };
const hub = { as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: "hub1", "tabState:warehouse": "queue" } };
const card = (no) => `[data-order-card^="${no}"]`;

// the same steps, in each app's own words
const O = {
  add: async (p, name, size) => { await p.say(name); await p.say(size); await p.say("Add Size "); },
  clothing: (p) => p.say("Clothing"),
  checkout: (p) => p.say("Checkout"),
  place: (p) => p.say("Place "),
  name: 'input[placeholder="e.g. Ahmed"]', phone: 'input[placeholder="0712345678"]',
};
const N = {
  add: async (p, name, size) => { await p.say(name); await p.tap(`.nx-sz[data-size="${size}"]`); await p.tap("[data-testid=add-to-cart]"); },
  clothing: (p) => p.say("Clothing"),
  checkout: (p) => p.tap("[data-testid=cart-bar]"),
  place: (p) => p.tap("[data-testid=place-order]"),
  name: "[data-testid=customer-name]", phone: "[data-testid=customer-phone]",
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
// In the new app the name's suggestion covers the phone box, so it is answered first (one tap more than the old app).
const customer = async (p, A, name, phone) => { await p.type(A.name, name); if (A === N) await p.say("Add new customer"); await p.type(A.phone, phone); };

const silence = async (p) => { await p.tap("[aria-haspopup=menu]"); await p.say("Shop Settings"); await p.say("Silence Alerts on All My Devices"); };

export const jobs = [
  { ...shop, name: "order one sneaker, new customer", ...both(async (p, A) => {
    await A.add(p, SHOE, "8"); await A.checkout(p); await customer(p, A, "Testing Person", "0712345678"); await A.place(p); await p.sees("placed for Testing Person"); }) },
  { ...shop, name: "order one sneaker, existing customer", ...both(async (p, A) => {
    await A.add(p, SHOE, "8"); await A.checkout(p); await p.type(A.phone, "0000000003"); await p.say("Lerato N."); await A.place(p); await p.sees("placed for Lerato N."); }) },
  { ...shop, name: "order two items, one clothing", ...both(async (p, A) => {
    await A.add(p, SHOE, "8"); await A.clothing(p); await A.add(p, TEE, A === O ? "L34" : "L"); await A.checkout(p); await customer(p, A, "Testing Person", "0712345678"); await A.place(p); await p.sees("placed for Testing Person"); }) },
  { ...shop, name: "add two, remove one, order the other",
    old: async (p) => { await O.add(p, SHOE, "8"); await O.add(p, SHOE2, "9"); await O.checkout(p); await p.say("✕", { n: 1 }); await customer(p, O, "Testing Person", "0712345678"); await O.place(p); await p.sees("placed for Testing Person"); },
    new: async (p) => { await N.add(p, SHOE, "8"); await N.add(p, SHOE2, "9"); await N.checkout(p); await p.say(`Remove ${SHOE}`); await customer(p, N, "Testing Person", "0712345678"); await N.place(p); await p.sees("placed for Testing Person"); } },
  { ...shop, name: "change shop from the home shop, then order",
    old: async (p) => { await p.say("Trophy"); await p.say("Yes, switch to TROPHY"); await O.add(p, SHOE, "8"); await O.checkout(p); await customer(p, O, "Testing Person", "0712345678"); await O.place(p); await p.sees("placed for Testing Person"); },
    new: async (p) => { await p.tap("button.nx-context"); await p.say("Trophy"); await p.say("Yes, switch to TROPHY"); await N.add(p, SHOE, "8"); await N.checkout(p); await customer(p, N, "Testing Person", "0712345678"); await N.place(p); await p.sees("placed for Testing Person"); } },
  { ...shop, as: "super", name: "change shop, account without a home shop, then order",
    old: async (p) => { await p.say("Trophy"); await p.say("Switch to Trophy"); await O.add(p, SHOE, "8"); await O.checkout(p); await customer(p, O, "Testing Person", "0712345678"); await O.place(p); await p.sees("placed for Testing Person"); },
    new: async (p) => { await p.tap("button.nx-context"); await p.say("Trophy"); await p.say("Switch to Trophy"); await N.add(p, SHOE, "8"); await N.checkout(p); await customer(p, N, "Testing Person", "0712345678"); await N.place(p); await p.sees("placed for Testing Person"); } },
  { ...shop, as: "super", name: "owner orders for the shop shown, asked where it ships",
    ...both(async (p, A) => { await A.add(p, SHOE, "8"); await A.checkout(p); await customer(p, A, "Testing Person", "0712345678"); await A.place(p); await p.say("Send to Marathon PE"); await p.sees("placed for Testing Person"); }) },

  { ...hub, name: "hub: mark sent", old: (p) => p.say("Mark as Sent", { in: card("001") }), new: (p) => p.tap(`${card("001")} [data-act=sent]`) },
  { ...hub, name: "hub: mark out of stock", old: (p) => p.say("Out of stock", { in: card("001") }), new: (p) => p.tap(`${card("001")} [data-act=out]`) },
  { ...hub, name: "hub: send another size",
    old: async (p) => { await p.say("Substitute Size", { in: card("001") }); await p.say("Size 6", { in: card("001") }); },
    new: async (p) => { await p.tap(`${card("001")} [data-act=sub]`); await p.tap('.nx-sz[data-size="6"]'); } },
  { ...hub, name: "hub: send a display pair, size then confirm",
    old: async (p) => { await p.say("Send display pair", { in: card("090") }); await p.say("8", { in: card("090") }); await p.say("✓ CONFIRM SEND", { in: card("090") }); },
    new: async (p) => { await p.tap(`${card("090")} [data-act=sent]`); await p.tap('.nx-sz[data-size="8"]'); await p.tap("[data-testid=confirm-send]"); } },
  { ...hub, name: "hub: reject a layby parcel",
    old: async (p) => { await p.say("Reject"); await p.type('input[placeholder^="e.g. Past due"]', "Past due date"); await p.say("Confirm reject"); },
    new: async (p) => { await p.tap("[data-act=reject]"); await p.type("input[aria-label=Reason]", "Past due date"); await p.say("Reject This Layby"); } },
  { ...hub, name: "hub: return a cancelled layby", old: (p) => p.say("Return to stock"), new: (p) => p.say("Return to Stock") },

  // The made-up phone cannot receive alerts, so the switch asks to; the mute is what is stored.
  { ...shop, name: "alerts: silence on all my devices",
    old: async (p) => { await p.say("Switch View"); await p.say("Silence alerts on all my devices"); }, new: silence },
  { ...shop, name: "alerts: silence, then switch on again",
    old: async (p) => { await p.say("Switch View"); await p.say("Silence alerts on all my devices"); await p.tap('[role=switch][aria-label="New order alerts"]'); await p.settle(); },
    new: async (p) => { await silence(p); await p.tap("[role=switch]"); } },
  // No area remembered on this device: the old app shows its home, the new one opens at the person's own first screen.
  { as: "assistant", size: "iphone", name: "open the app for the first time, shop assistant", quiet: true, old: (p) => p.settle(), new: (p) => p.settle() },
  { as: "warehouse", size: "iphone", name: "open the app for the first time, warehouse", quiet: true, old: (p) => p.settle(), new: (p) => p.settle() },

  // Self-checks: a real difference is planted, and the comparison has to catch it.
  { ...shop, name: "self-check: another size is ordered", expect: "different",
    old: async (p) => { await O.add(p, SHOE, "8"); await O.checkout(p); await customer(p, O, "Testing Person", "0712345678"); await O.place(p); },
    new: async (p) => { await N.add(p, SHOE, "9"); await N.checkout(p); await customer(p, N, "Testing Person", "0712345678"); await N.place(p); } },
  { ...hub, name: "self-check: another order is sent", expect: "different", old: (p) => p.say("Mark as Sent", { in: card("001") }), new: (p) => p.tap(`${card("011")} [data-act=sent]`) },
];
