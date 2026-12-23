// P23-publish: the online shop list and one online product. Every action that writes, done in both apps on
// the made-up data. These write publishing INTENTS into the fake database only; nothing reaches any shop, and
// no job touches AI Studio (a paid generation).
// Both apps open on the publishing page: the old one by its saved role, the new one by the same role.
const pub = { as: "super", role: "shopify_publish", size: "iphone" };

const O = {   // today's words
  open: (p) => p.tap('[role=button][tabindex="0"][aria-label^="Open "]'),
  live: (p) => p.say("Live"),
};
const N = {   // the new screens
  open: (p) => p.tap(".nx-item__tap"),
  live: (p) => p.say("Live", { in: '[aria-label="Which products"]' }),
};

export const jobs = [
  { ...pub, name: "set the condition grade on the first row of the list",
    old: async (p) => { await p.say("Excellent"); },
    new: async (p) => { await p.tap("[data-act=grade]"); } },

  { ...pub, name: "select all shown and publish them as one batch",
    old: async (p) => { await p.say("Select all shown"); await p.say("Publish selected…"); await p.say("Put "); await p.sees("publish intent"); },
    new: async (p) => { await p.tap("[data-act=select-all]"); await p.tap("[data-act=batch]"); await p.tap("[data-act=batch-live]"); await p.sees("publish intent"); } },

  { ...pub, name: "open a product, set its grade, publish it behind the confirmation",
    old: async (p) => { await O.open(p); await p.say("Excellent — no visible wear"); await p.say("Publish"); await p.say("Put it live"); await p.sees("waiting for the reconciler"); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=condition]"); await p.tap("[data-act=publish]"); await p.say("Put It Live"); await p.sees("Waiting for the reconciler"); } },

  { ...pub, name: "publish a product, then cancel the pending publish",
    old: async (p) => { await O.open(p); await p.say("Excellent — no visible wear"); await p.say("Publish"); await p.say("Put it live"); await p.say("Cancel"); },
    new: async (p) => { await N.open(p); await p.tap("[data-act=condition]"); await p.tap("[data-act=publish]"); await p.say("Put It Live"); await p.tap("[data-act=cancel-publish]"); } },

  { ...pub, name: "save an edited listing name",
    old: async (p) => { await O.open(p); await p.type('input:not([placeholder^="Search"])', " Low"); await p.say("Save name"); await p.sees("Name saved"); },
    new: async (p) => { await N.open(p); await p.type("[data-testid=listing-name]", " Low"); await p.tap("[data-act=save-name]"); await p.sees("Name saved"); } },

  { ...pub, name: "a live product: switch it off",
    old: async (p) => { await O.live(p); await O.open(p); await p.say("Off"); },
    new: async (p) => { await N.live(p); await N.open(p); await p.tap('[role=switch][aria-label="On the Online Shop"]'); } },

  { ...pub, name: "a live product: take it off the shop to rename it",
    old: async (p) => { await O.live(p); await O.open(p); await p.say("Take it off the shop to rename"); },
    new: async (p) => { await N.live(p); await N.open(p); await p.tap("[data-act=off-to-rename]"); } },

  { ...pub, name: "a live product: choose the 70% RRP",
    old: async (p) => { await O.live(p); await O.open(p); await p.say("70%"); },
    new: async (p) => { await N.live(p); await N.open(p); await p.tap("[data-act=rrp-70]"); } },

  { ...pub, name: "switch to the Concrete store and back reads what today reads", quiet: true,
    old: async (p) => { await p.say("Concrete"); await p.sees("CONCRETE PUBLISHING"); await p.say("Marathon"); },
    new: async (p) => { await p.say("Concrete", { in: '[aria-label="Which online shop"]' }); await p.sees("Concrete Online Shop"); await p.say("Marathon", { in: '[aria-label="Which online shop"]' }); } },

  { ...pub, name: "self-check: a different RRP must be caught", expect: "different",
    old: async (p) => { await O.live(p); await O.open(p); await p.say("70%"); },
    new: async (p) => { await N.live(p); await N.open(p); await p.tap("[data-act=rrp-65]"); } },
];
