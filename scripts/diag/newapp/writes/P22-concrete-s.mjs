// P22-concrete-s: the Concrete plates ("qa.more": "plates"), a Concrete product whose brand is not confirmed and a house-style photo
// waiting for approval ("concrete-more"; both in signal-studio/more.js). Remake, Make Test Photo, Generate and Regenerate are pressed
// ONLY because every callable is a fake and the queue is the made-up database: nothing is made or paid. WRITTEN, NOT RUN.
const owner = (more) => ({ as: "super", size: "iphone", store: { "qa.more": more } });
const styles = { ...owner("plates"), hash: "#house-styles" }, products = { ...owner("concrete-more"), hash: "#concrete-products" }, publish = { ...owner("concrete-more"), role: "shopify_publish" };
const TEE = "Made Up Concrete Tee Plain";
const house = { old: async (p) => { await p.tap("[data-testid=house-concrete]"); await p.wait(800); }, new: async (p) => { await p.say("Concrete", { in: ".nx-seg" }); await p.wait(800); } };
// Today inside Publishing > Concrete, in the new app on House Styles (as in P22-photos-t.mjs).
const panel = {
  old: async (p) => { await p.say("Concrete ·"); await p.say("House Style — Concrete"); await p.wait(800); },
  new: async (p) => { await p.evaluate(() => { window.location.hash = "#house-styles"; }); await p.settle(700); await house.new(p); await p.tap("[data-act=open-house-style]"); await p.wait(800); },
};
const plate = (name, old, now) => ({ ...styles, name, old: async (p) => { await house.old(p); await old(p); await p.wait(1500); }, new: async (p) => { await house.new(p); await now(p); await p.wait(1500); } });
const style = (name, old, now) => ({ ...publish, name, old: async (p) => { await panel.old(p); await old(p); await p.wait(1200); }, new: async (p) => { await panel.new(p); await now(p); await p.wait(1200); } });
const remake = (w) => [async (p) => { await p.tap(`[data-testid=remake-${w}]`); await p.say("Remake", { in: "[role=dialog]" }); }, async (p) => { await p.tap(`[data-act=remake-${w}]`); await p.say("Remake", { in: ".nx-al" }); }];

export const jobs = [
  plate("plates: approve the new single-piece plate", (p) => p.tap("[data-testid=approve-single]"), (p) => p.tap("[data-act=approve-single]")),
  plate("plates: discard the new single-piece plate", (p) => p.say("Discard", { in: "[data-testid=plate-single]" }), (p) => p.tap("[data-act=discard-single]")),
  plate("plates: a test photo for the two-piece plate", (p) => p.tap("[data-testid=test-set]"), (p) => p.tap("[data-act=test-set]")),
  plate("plates: remake the bag plate from the same photo, asked first", ...remake("bag")),
  { ...products, name: "concrete products: confirm the brand of a marked product",
    old: async (p) => { await p.say("Brand not confirmed yet"); await p.wait(900); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.concrete']"); await p.tap("[data-act=confirm-brand]"); await p.wait(900); } },
  style("concrete house style: tick a product, Generate, yes to the cost", async (p) => { await p.say(TEE); await p.say("Generate 1"); await p.say("Spend"); },
    async (p) => { await p.say(TEE); await p.tap("[data-act=house-style-generate]"); await p.say("Spend"); }),
  style("concrete house style: approve the photo that waits", (p) => p.say("Approve"), (p) => p.tap("[data-act=house-style-approve]")),
  style("concrete house style: reject the photo that waits", (p) => p.say("Reject"), (p) => p.tap("[data-act=house-style-reject]")),
  style("concrete house style: Regenerate, yes to the cost", async (p) => { await p.say("Regenerate"); await p.say("Spend"); }, async (p) => { await p.tap("[data-act=house-style-regenerate]"); await p.say("Spend"); }),
  { ...plate("self-check: the plate approved in the one and discarded in the other must be caught", (p) => p.tap("[data-testid=approve-single]"), (p) => p.tap("[data-act=discard-single]")), expect: "different" },
];
