// P01-shop: Find by Label and the Sale Re-tag List. Both only read: every job is `quiet`, and what they read and
// call (style_code_index, the labelAlias and bfSaleStoreList calls) is compared.
// The new app reaches Find by Label through the camera button on the order screen once the lead has swapped
// LabelFinder in shop.jsx for nav.push("shop.label"); before that the jobs stop at [data-testid=label-reader].
const shop = { as: "assistant", role: "assistant", size: "iphone", quiet: true };
const TYPED = 'input[placeholder^="…or type the style number"]';
const SHOE = "Velo Airstride 90 Sail Orange";

const O = { open: async (p) => { await p.tap("[data-testid=filter-button]"); await p.tap("[data-testid=split-camera]"); }, search: 'input[placeholder="…or search by name"]' };
const N = { open: async (p) => { await p.tap('.nx-nav [aria-label="Find by the tongue label"]'); await p.tap("[data-testid=label-reader] input"); await p.wait(300); }, search: "[data-testid=label-name-search]" };
/** Waits for the slip's print() (fired after the slip's images load), and stops the job if there is none. */
const printed = async (p) => {
  for (let i = 0; i < 20; i++) { if (await p.evaluate(() => (window.__log || []).some((e) => e.k === "print"))) return; await p.wait(250); }
  throw new Error("no slip print was recorded after placing: writes.mjs cannot see this print (it is not a pass)");
};
/** An alert's link tapped while the app is open: the address changes under the open page. */
const alert = async (p, hash) => { await p.settle(); await p.evaluate((h) => { window.location.hash = h; }, hash); await p.wait(1200); await p.settle(); };
// The new screen: with the photo reader switched off (labelRead, not tested yet) only the typed field is there; with it on, the reader's own.
const typed = async (p, A, code) => {
  await A.open(p);
  if (A === N && await p.$("[data-testid=label-typed]")) { await p.type("[data-testid=label-typed]", code); await p.tap("[data-act=label-set]"); }
  else { await p.type(TYPED, code); await p.say("Set"); }
  await p.wait(1500);
};

export const jobs = [
  { ...shop, name: "find by label: a typed style number",
    old: (p) => typed(p, O, "QA1000-100"), new: (p) => typed(p, N, "QA1000-100") },
  { ...shop, name: "find by label: name search, the shoe opens with its sizes",
    old: async (p) => { await O.open(p); await p.type(O.search, "Airstride"); await p.say(SHOE, { in: "[role=button]" }); await p.sees("Select a Size"); },
    new: async (p) => { await N.open(p); await p.type(N.search, "Airstride"); await p.tap("[data-candidate] .nx-item__tap"); await p.sees("Select a Size"); } },
  { ...shop, name: "find by label: show me everything",
    old: async (p) => { await typed(p, O, "QA1000-100"); await p.say("It's not one of these"); },
    new: async (p) => { await typed(p, N, "QA1000-100"); await p.tap("[data-act=show-all]"); } },
  // A shop assistant gets the alert while the app is open on the order screen (both apps then run the order screen's
  // own engine, as at the till). Opened cold from the address, the new app also starts the order engine, because every
  // screen of the Shop tab does (src/next/App.jsx, inShop): that is the frame's, named in the hand-in, not this list's.
  { ...shop, name: "re-tag list: the alert for a shop, tapped on the order screen, then another shop",
    old: async (p) => { await alert(p, "#bf-sale-list/marathon-pe"); await p.sees("re-tag list"); await p.say("Trophy"); },
    new: async (p) => { await alert(p, "#bf-sale-list/marathon-pe"); await p.sees("Sale Re-tag List"); await p.say("Trophy", { in: ".nx-seg" }); } },
  // Opened COLD from the alert's address, in both apps, without opening Order first.
  // Agreed by S145-REDESIGN 24 Dec: ShopHost starts on the Shop tab (src/next/App.jsx:106), so the new app also makes the
  // Order screen's own reads and its display-slot repair (engine/assistant.jsx:488-527); final report names it.
  // Only these paths and these writes are excused: anything else still fails, and so does the job when they are gone.
  // The day in settings/displaySellDaily/2026-12-23 does not move: writes.mjs runs both apps on its own fixed clock
  // (T0, 23 Dec 2026 10:00 in Johannesburg), the same way writes/slice.mjs names it for its first-open job.
  { ...shop, name: "re-tag list: opened cold from the alert for a shop", hash: "#bf-sale-list/marathon-pe",
    expected: { why: "agreed by S145-REDESIGN 24 Dec: ShopHost starts on the Shop tab; final report names it",
      differences: /^ADDED +tx settings\/displaySlots\/marathon-pe\/p\d+ /, reads: ["locations", "stock/hub1", "stock/hub2", "stock/__off__", "settings/displaySlots", "settings/displaySent", "customers", "config/assistantView",
        "settings/displayRows_meta/openRequests/marathon-pe", "settings/displayRows_meta/openRequests/division_2", "settings/displaySellDaily/2026-12-23", "insights_rollup/popularSneakers/items"] },
    old: (p) => p.sees("re-tag list"), new: (p) => p.sees("Sale Re-tag List") },
  { ...shop, name: "re-tag list: its address with no shop, tapped on the order screen",
    old: async (p) => { await alert(p, "#bf-sale-list"); await p.sees("re-tag list"); },
    new: async (p) => { await alert(p, "#bf-sale-list"); await p.sees("Sale Re-tag List"); } },
  { as: "warehouse", size: "iphone", quiet: true, name: "re-tag list: someone with no Shop area", hash: "#bf-sale-list",
    old: (p) => p.sees("re-tag list"), new: (p) => p.sees("Sale Re-tag List") },

  // Slice gap M1: at 1024 px and wider both apps print the order slip by themselves after placing
  // (engine/assistant.jsx, `isDesktop && placed.length` → printOrderSlips → print() inside a hidden frame).
  // The test page records print() as { k: "print" } and writes.mjs compares it with the writes. Each side also
  // STOPS if no print was recorded, so the job can never pass by comparing two empty print lists.
  { as: "assistant", role: "assistant", size: "desktop", name: "order one sneaker, desktop, slip prints",
    old: async (p) => {   // today's desk layout: the card opens its quick view; size; add; Place order; the confirm box
      await p.say(SHOE, { in: ".ad-card" }); await p.say("8", { in: ".ad-sv" }); await p.say("Add 1 × 8 to order");
      await p.say("Place order", { in: ".ad-drawer" });
      await p.type('[data-testid=confirm-order] input[placeholder="e.g. Ahmed"]', "Testing Person");
      await p.type('[data-testid=confirm-order] input[placeholder="0712345678"]', "0712345678");
      await p.say("Place 1 order", { in: "[data-testid=confirm-order]" }); await printed(p);
    },
    new: async (p) => {   // shop.browse at the same width: product, size, Add, Checkout, name and phone, Place (as writes/slice.mjs)
      await p.say(SHOE); await p.tap('.nx-sz[data-size="8"]'); await p.tap("[data-testid=add-to-cart]");
      await p.tap(await p.$("[data-testid=wide-checkout]") ? "[data-testid=wide-checkout]" : "[data-testid=cart-bar]");   // the wide order screen has its own button (as slice-off.mjs)
      await p.type("[data-testid=customer-name]", "Testing Person"); await p.say("Add new customer");
      await p.type("[data-testid=customer-phone]", "0712345678");
      await p.tap("[data-testid=place-order]"); await printed(p);
    } },

  // Self-check: another style number is looked up, so the reads differ and the comparison must say so.
  { ...shop, name: "self-check: another style number", expect: "different",
    old: (p) => typed(p, O, "QA1000-100"), new: (p) => typed(p, N, "QA1001-101") },
];
