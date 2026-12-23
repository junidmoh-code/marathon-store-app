// The first screens of the new app: taking an order, a hub's queue, settings (package src/next/packages/slice.js).
const SHOE = "Velo Airstride 90 Sail Orange", SHOE2 = "Solstice Retro Runner Cream Green", DISP = "Solstice Cloudfoam Trainer Stone", TEE = "Marathon Club Essential Tee White";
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
const customer = async (p, A, name, phone) => { await p.type(A.name, name); await p.type(A.phone, phone); };

const ALT_OLD = 'button:has([style*="aspect-ratio: 3 / 4"])';   // a tile of the old "available now" strip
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

  { ...shop, name: "order two pairs, customer does not want deals",
    old: async (p) => { await p.say(SHOE); await p.say("8"); await p.say("+"); await p.say("Add 2 "); await O.checkout(p); await customer(p, O, "Testing Person", "0712345678"); await p.tap("input[type=checkbox]"); await O.place(p); await p.sees("placed for Testing Person"); },
    new: async (p) => { await p.say(SHOE); await p.tap('.nx-sz[data-size="8"]'); await p.say("More pairs"); await p.tap("[data-testid=add-to-cart]"); await N.checkout(p); await customer(p, N, "Testing Person", "0712345678"); await p.tap('[role=switch][aria-label*="deals"]'); await N.place(p); await p.sees("placed for Testing Person"); } },
  // The cart bar used to slide up, and a quick tap fell on the shoe behind it (build-n4). It has to open Checkout.
  { ...shop, name: "a quick tap on the cart bar right after Add opens Checkout",
    old: async (p) => { await O.add(p, SHOE, "8"); await O.checkout(p); await customer(p, O, "Testing Person", "0712345678"); await O.place(p); await p.sees("placed for Testing Person"); },
    new: async (p) => { await p.say(SHOE); await p.tap('.nx-sz[data-size="8"]'); await p.quick("[data-testid=add-to-cart]"); await p.quick("[data-testid=cart-bar]"); await p.settle(); await customer(p, N, "Testing Person", "0712345678"); await N.place(p); await p.sees("placed for Testing Person"); } },
  { ...shop, name: "order a display partner, no size",
    old: async (p) => { await p.say(SHOE); await p.say("Request Display Partner"); await p.say("Add Display Partner Request to Cart"); await O.checkout(p); await customer(p, O, "Testing Person", "0712345678"); await O.place(p); await p.sees("placed for Testing Person"); },
    new: async (p) => { await p.say(SHOE); await p.tap('[role=switch][aria-label="Ask for a Display Partner"]'); await p.tap("[data-testid=add-to-cart]"); await N.checkout(p); await customer(p, N, "Testing Person", "0712345678"); await N.place(p); await p.sees("placed for Testing Person"); } },
  { ...shop, name: "size is out but on a display: ask for the display",
    old: async (p) => { await p.say(DISP); await p.say("3"); await p.say("Request display"); await O.checkout(p); await customer(p, O, "Testing Person", "0712345678"); await O.place(p); await p.sees("placed for Testing Person"); },
    new: async (p) => { await p.say(DISP); await p.tap('.nx-sz[data-size="3"]'); await p.say("Request Display"); await N.checkout(p); await customer(p, N, "Testing Person", "0712345678"); await N.place(p); await p.sees("placed for Testing Person"); } },
  { ...shop, name: "size is out: take the first alternative and order it",
    old: async (p) => { await p.say(SHOE); await p.say("7"); await p.tap(ALT_OLD); await p.say("Add Size "); await O.checkout(p); await customer(p, O, "Testing Person", "0712345678"); await O.place(p); await p.sees("placed for Testing Person"); },
    new: async (p) => { await p.say(SHOE); await p.tap('.nx-sz[data-size="7"]'); await p.tap(".nx-alt"); await p.tap("[data-testid=add-to-cart]"); await N.checkout(p); await customer(p, N, "Testing Person", "0712345678"); await N.place(p); await p.sees("placed for Testing Person"); } },
  { ...shop, name: "settings: change shop there",
    old: async (p) => { await p.say("Trophy"); await p.say("Yes, switch to TROPHY"); },
    new: async (p) => { await p.tap("[aria-haspopup=menu]"); await p.say("Shop Settings"); await p.tap("[data-to='shop.pick']"); await p.say("Trophy"); await p.say("Yes, switch to TROPHY"); } },
  { ...shop, name: "settings: sign out",
    old: async (p) => { await p.say("Switch View"); await p.say("Sign out"); },
    new: async (p) => { await p.tap("[aria-label='Your account and this device']"); await p.say("Sign Out"); } },

  { ...hub, name: "hub: mark sent", old: (p) => p.say("Mark as Sent", { in: card("001") }), new: (p) => p.tap(`${card("001")} [data-act=sent]`) },
  { ...hub, name: "hub: mark out of stock", old: (p) => p.say("Out of stock", { in: card("001") }), new: (p) => p.tap(`${card("001")} [data-act=out]`) },
  { ...hub, name: "hub: send another size",
    old: async (p) => { await p.say("Substitute Size", { in: card("001") }); await p.say("Size 6", { in: card("001") }); },
    new: async (p) => { await p.tap(`${card("001")} [data-act=sub]`); await p.tap('.nx-sz[data-size="6"]'); } },
  { ...hub, name: "hub: send a display pair, size then confirm",
    old: async (p) => { await p.say("Send display pair", { in: card("090") }); await p.say("8", { in: card("090") }); await p.say("✓ CONFIRM SEND", { in: card("090") }); },
    new: async (p) => { await p.tap(`${card("090")} [data-act=sent]`); await p.tap('.nx-sz[data-size="8"]'); await p.tap("[data-testid=confirm-send]"); } },
  { ...hub, name: "hub: display pair is out of stock, then confirm",
    old: async (p) => { await p.say("Out of Stock…", { in: card("090") }); await p.say("✓ Confirm Out of Stock", { in: card("090") }); },
    new: async (p) => { await p.tap(`${card("090")} [data-act=out]`); await p.say("Out of Stock", { in: "#nx-alerts" }); } },
  { ...hub, name: "hub: sent, from the order's own screen", old: (p) => p.say("Mark as Sent", { in: card("001") }), new: async (p) => { await p.tap(`${card("001")} .nx-item__tap`); await p.tap(".nx-foot [data-act=sent]"); } },
  { ...hub, name: "hub: out of stock, from the order's own screen", old: (p) => p.say("Out of stock", { in: card("001") }), new: async (p) => { await p.tap(`${card("001")} .nx-item__tap`); await p.tap(".nx-foot [data-act=out]"); } },
  { ...hub, name: "hub: another size, from the order's own screen",
    old: async (p) => { await p.say("Substitute Size", { in: card("001") }); await p.say("Size 4", { in: card("001") }); },
    new: async (p) => { await p.tap(`${card("001")} .nx-item__tap`); await p.tap(".nx-foot [data-act=sub]"); await p.tap('.nx-sz[data-size="4"]'); } },
  { ...hub, name: "hub: print a label again",
    old: async (p) => { await p.say("Ready"); await p.tap(`${card("002")} [aria-label="Order actions"]`); await p.say("Reprint"); },
    new: async (p) => { await p.say("Ready"); await p.tap(`${card("002")} [aria-label="Order actions"]`); await p.say("Reprint Label"); } },
  { ...hub, name: "hub: layby parcel sent", old: (p) => p.say("Sent"), new: (p) => p.tap("[data-act=layby-sent]") },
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
  { as: "assistant", size: "iphone", name: "open the app for the first time, shop assistant", quiet: true,
    expected: { why: "the new app opens on the order screen, so that screen's own reads and display-slot repairs happen at once (accepted by the coordinator, 23 Dec 2026)",
      differences: /^ADDED +tx settings\/displaySlots\/marathon-pe\/p\d+ /, reads: ["locations", "stock/hub1", "stock/hub2", "stock/__off__", "settings/displaySlots", "settings/displaySent", "customers", "config/assistantView",
        "settings/displayRows_meta/openRequests/marathon-pe", "settings/displayRows_meta/openRequests/division_2", "settings/displaySellDaily/2026-12-23", "insights_rollup/popularSneakers/items"] },
    old: (p) => p.settle(), new: (p) => p.settle() },
  { as: "warehouse", size: "iphone", name: "open the app for the first time, warehouse", quiet: true, old: (p) => p.settle(), new: (p) => p.settle() },

  // Self-checks: a real difference is planted, and the comparison has to catch it.
  { ...shop, name: "self-check: another size is ordered", expect: "different",
    old: async (p) => { await O.add(p, SHOE, "8"); await O.checkout(p); await customer(p, O, "Testing Person", "0712345678"); await O.place(p); },
    new: async (p) => { await N.add(p, SHOE, "9"); await N.checkout(p); await customer(p, N, "Testing Person", "0712345678"); await N.place(p); } },
  { ...hub, name: "self-check: another order is sent", expect: "different", old: (p) => p.say("Mark as Sent", { in: card("001") }), new: (p) => p.tap(`${card("011")} [data-act=sent]`) },
];
