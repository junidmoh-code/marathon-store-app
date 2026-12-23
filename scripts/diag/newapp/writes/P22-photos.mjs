// P22-photos: AI Studio's Photo Studio and Photo Replacement (src/next/packages/P22-photos.js).
// No job here presses Generate, Regenerate, a plate or a test photo: those start paid generations in the real app,
// and they are never pressed, not even on the fake data.
const owner = { as: "super", size: "iphone" };
// The new app: Products tab, then the screen.
const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
// The first photo waiting for review (seed.js photoProposals: 6 pending), in each app.
const OLD_CARD = 0, NEW_CARD = 0;

export const jobs = [
  { ...owner, role: "ai_studio", name: "photo studio: approve the first photo",
    old: async (p) => { await p.say("Approve", { n: OLD_CARD }); await p.wait(800); },
    new: async (p) => { await open(p, "products.photos"); await p.tap("[data-act=approve]", NEW_CARD); await p.wait(800); } },
  { ...owner, role: "ai_studio", name: "photo studio: reject the first photo",
    old: async (p) => { await p.say("Reject", { n: OLD_CARD }); await p.wait(800); },
    new: async (p) => { await open(p, "products.photos"); await p.tap("[data-act=reject]", NEW_CARD); await p.wait(800); } },
  { ...owner, role: "ai_studio", name: "photo studio: keep the first photo as an extra angle",
    old: async (p) => { await p.say("Keep angle", { n: OLD_CARD }); await p.wait(800); },
    new: async (p) => { await open(p, "products.photos"); await p.tap("[data-act=keep-angle]", NEW_CARD); await p.wait(800); } },
  // Self-check: approve in the old app, reject in the new one. This must be caught.
  { ...owner, role: "ai_studio", name: "self-check: approve against reject", expect: "different",
    old: async (p) => { await p.say("Approve", { n: OLD_CARD }); await p.wait(800); },
    new: async (p) => { await open(p, "products.photos"); await p.tap("[data-act=reject]", NEW_CARD); await p.wait(800); } },

  // The made-up queue of three whose photos the owner added (seed photo-queue, S145T fdb5dae8): Use current photo shows.
  { ...owner, hash: "#photo-replacement", store: { "qa.more": "photo-queue" }, name: "photo replacement: use the current photo",
    old: async (p) => { await p.tap("[data-testid=pr-keep]"); await p.wait(800); },
    new: async (p) => { await open(p, "products.photos.replace"); await p.tap("[data-testid=pr-keep]"); await p.wait(800); } },

  { ...owner, role: "ai_studio", name: "AI spend: only reads", quiet: true,
    old: async (p) => { await p.say("Spend"); await p.wait(800); },
    new: async (p) => { await open(p, "products.photos"); await p.tap("[data-to='products.settings.spend']"); await p.wait(800); } },
];
