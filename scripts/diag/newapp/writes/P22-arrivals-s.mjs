// P22-arrivals-s: New Arrivals with photos already made (qa.more arrivals-photos): Love, Unlove, Use This One.
// New side: src/next/screens/P22-photos-arrivals.jsx on newapp/P22-photos a0f8dcc5; until that is in, it stops at products.arrivals.
// Generate, Regenerate and Post are never pressed. NOT RUN by the writer.
const owner = { as: "super", size: "iphone", wait: 2500, store: { "qa.more": "arrivals-photos" } };
const O = { open: async (p) => { await p.evaluate(() => { window.location.hash = "#new-arrivals"; }); await p.wait(1500); } };
const N = { open: async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.arrivals']"); await p.wait(1000); } };
const J = (name, old, neu, extra) => ({ ...owner, ...extra, name, old: async (p) => { await O.open(p); await old(p); await p.wait(1200); }, new: async (p) => { await N.open(p); await neu(p); await p.wait(1200); } });

export const jobs = [
  J("love the first item's own photo", (p) => p.tap("[data-testid=main-meta] [data-testid=love][aria-label=Love]"), (p) => p.tap("[data-act=love][aria-label=Love]")),
  J("unlove the earlier photo that is loved", (p) => p.tap("[data-testid=love][aria-label=Unlove]"), (p) => p.tap("[data-act=love][aria-label=Unlove]")),
  J("use this one: the first item's earlier photo", (p) => p.say("Use this one"), (p) => p.tap("[data-act=use-this-one]")),
  J("look at the first item's original photo, then its earlier one, and close both", async (p) => { await p.tap("[data-testid=original-photo] a"); await p.tap("[data-testid=photo-viewer-close]"); await p.wait(500); await p.tap("[data-testid=gen-thumb]"); await p.tap("[data-testid=photo-viewer-close]"); },
    async (p) => { await p.tap('.nx-shelfb[aria-label="Original"]'); await p.sees("Original"); await p.tap(".nx-cover .nx-back"); await p.wait(500); await p.tap("[data-act=gen-open]"); await p.tap(".nx-cover .nx-back"); }, { quiet: true }),
  J("self-check: love against unlove", (p) => p.tap("[data-testid=love][aria-label=Love]"), (p) => p.tap("[data-act=love][aria-label=Unlove]"), { expect: "different" }),
];
