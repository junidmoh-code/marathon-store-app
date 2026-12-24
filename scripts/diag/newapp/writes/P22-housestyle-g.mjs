// P22-housestyle-g (S145T-TEST 3e): the Concrete House Style photo that waits for approval (C304), Approve and Reject.
// P22-concrete-s.mjs does the same, but its old side opens Publishing > Concrete only, while the new side passes House
// Styles' Concrete side first (houseStyles {get}, concretePlates {get}): red in batch 3 for the way in, not for the
// buttons. Here both sides first open House Styles' Concrete side (as P22-photos-t.mjs's panel does), so the reads on
// the way in are the same and the writes compared are the panel's.
// Generate and Regenerate are NOT pressed here (paid generations in the real app). Made-up data: "concrete-more"
// (signal-studio/more.js), a house-style photo waiting for approval. WRITTEN UNDER TIME PRESSURE, run once locally only.
const publish = { as: "super", size: "iphone", role: "shopify_publish", store: { "qa.more": "concrete-more" } };
const panel = {
  old: async (p) => {
    await p.evaluate(() => { window.location.hash = "#house-styles"; }); await p.settle(700); await p.tap("[data-testid=house-concrete]"); await p.wait(800);
    await p.evaluate(() => { window.location.hash = ""; }); await p.settle(700);
    await p.say("Concrete ·"); await p.say("House Style — Concrete"); await p.wait(800);
  },
  new: async (p) => { await p.evaluate(() => { window.location.hash = "#house-styles"; }); await p.settle(700); await p.say("Concrete", { in: ".nx-seg" }); await p.wait(800); await p.tap("[data-act=open-house-style]"); await p.wait(800); },
};
const job = (name, old, now, extra) => ({ ...publish, ...extra, name,
  old: async (p) => { await panel.old(p); await old(p); await p.wait(1200); },
  new: async (p) => { await panel.new(p); await now(p); await p.wait(1200); } });

export const jobs = [
  job("concrete house style (same way in): approve the photo that waits", (p) => p.say("Approve"), (p) => p.tap("[data-act=house-style-approve]")),
  job("concrete house style (same way in): reject the photo that waits", (p) => p.say("Reject"), (p) => p.tap("[data-act=house-style-reject]")),
  job("self-check: approve in the one, reject in the other", (p) => p.say("Approve"), (p) => p.tap("[data-act=house-style-reject]"), { expect: "different" }),
];
