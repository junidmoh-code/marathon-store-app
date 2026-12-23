// P23-publish-s: what the made-up data could not hold before, asked for by name (signal-studio/more.js "publish-more"): a name
// suggested from the photo, a product with three photos at the shop's own address, and one that is on Shopify but switched off.
// They write publishing INTENTS into the made-up database only: nothing reaches a shop. WRITTEN, NOT RUN.
const pub = { as: "super", role: "shopify_publish", size: "iphone", store: { "qa.more": "publish-more" } };
const at = (n) => `[aria-label="Open ${n}"]`;
const NAMED = "Dune Low Triple Black", PHOTOS = "Retro Runner Cream Green", OFF = "Retro Runner Grey Red";
const O = async (p, name) => { await p.type('input[placeholder^="Search the original name"]', name); await p.wait(800); await p.tap(at(name)); await p.wait(800); };
const N = async (p, name) => { await p.type(".nx-search input", name); await p.wait(800); await p.tap(at(name)); await p.wait(800); };
const both = (name, photo, old, now) => ({ ...pub, name, old: async (p) => { await O(p, PHOTOS); await p.tap(`[aria-label^="${photo}"]`); await old(p); await p.wait(1500); }, new: async (p) => { await N(p, PHOTOS); await p.tap(`[aria-label^="${photo}"]`); await now(p); await p.wait(1500); } });

export const jobs = [
  { ...pub, name: "suggested name: use it",
    old: async (p) => { await O(p, NAMED); await p.say("Use this name"); await p.wait(800); },
    new: async (p) => { await N(p, NAMED); await p.tap("[data-act=use-name]"); await p.wait(800); } },
  { ...pub, name: "suggested name: keep the old one",
    old: async (p) => { await O(p, NAMED); await p.say("Keep the old one"); await p.wait(800); },
    new: async (p) => { await N(p, NAMED); await p.tap("[data-act=keep-name]"); await p.wait(800); } },
  both("photos: the second one moved to the right", "Photo 2", (p) => p.say("Move ›"), (p) => p.tap("[data-act=move-right]")),
  both("photos: the third one moved to the left", "Photo 3", (p) => p.say("‹ Move"), (p) => p.tap("[data-act=move-left]")),
  both("photos: the third one made primary, and the app photo follows", "Photo 3", (p) => p.say("Make primary"), (p) => p.tap("[data-act=primary]")),
  both("photos: remove the second one, asked first", "Photo 2", async (p) => { await p.say("Remove…"); await p.say("Remove"); }, async (p) => { await p.tap("[data-act=remove]"); await p.say("Remove", { in: ".nx-al" }); }),
  { ...pub, name: "switched off before: put it on the shop again",
    old: async (p) => { await O(p, OFF); await p.say("On"); await p.say("Put it live"); await p.sees("for the reconciler run"); },
    new: async (p) => { await N(p, OFF); await p.tap('[role=switch][aria-label="On the Online Shop"]'); await p.say("Put It Live"); await p.sees("for the reconciler run"); } },
  // The AI Studio card: opened, choices made, closed. Regenerate is PAID and is never pressed, in either app.
  { ...both("ai studio: open the card on the first photo and close it", "Photo 1", async (p) => { await p.say("✦ AI Studio"); await p.tap('[aria-label="Close AI Studio"]'); }, async (p) => { await p.tap("[data-act=ai-studio]"); await p.tap("[data-act=ai-studio-close]"); }), quiet: true },
  { ...both("ai studio: a fix, a comment and the House preset, then close: nothing is asked for", "Photo 1",
    async (p) => { await p.say("✦ AI Studio"); await p.say("Blurry"); await p.type('textarea[placeholder^="e.g. shoot it straight on"]', "Testing words"); await p.say("House"); await p.tap('[aria-label="Close AI Studio"]'); },
    async (p) => { await p.tap("[data-act=ai-studio]"); await p.say("Blurry"); await p.type('textarea[placeholder^="e.g. shoot it straight on"]', "Testing words"); await p.say("House"); await p.tap("[data-act=ai-studio-close]"); }), quiet: true },
  { ...pub, name: "self-check: the suggested name refused in the one and used in the other must be caught", expect: "different",
    old: async (p) => { await O(p, NAMED); await p.say("Keep the old one"); await p.wait(800); },
    new: async (p) => { await N(p, NAMED); await p.tap("[data-act=use-name]"); await p.wait(800); } },
];
