// P13-cleanup: Possible Duplicates, Duplicates (records) and Merge Products: the same calls as today.
// The made-up data has no precomputed duplicate list (config/duplicates/ready is `true`), so each job first puts one
// group of two real catalogue products there, in both apps, before the list is opened.
// The new app reaches Possible Duplicates from the Stock area's first screen: that row is the lead's (homes.jsx,
// asked for in the hand-in). Until it is there these jobs stop at "stock.duplicates.review", honestly.
const group = async (p) => {
  await p.evaluate(() => {
    const ids = Object.keys(window.__qa.get("products") || {}).slice(0, 2);
    window.__qa.set("config/duplicates/ready", {
      updatedAt: Date.parse("2026-12-23T07:00:00Z"),
      groups: { g1: { pids: ids, strength: 1, pairs: { [`${ids[0]}__${ids[1]}`]: { confidence: 0.92, reason: "same model" } } } },
    });
  });
};
const base = { as: "super", size: "iphone" };
const oldReview = async (p) => { await group(p); await p.say("Review duplicates →"); await p.wait(600); };
const newReview = async (p) => { await group(p); await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates.review']"); await p.wait(600); };

export const jobs = [
  { ...base, name: "possible duplicates: merge the pair",
    old: async (p) => { await oldReview(p); await p.say("MERGE"); await p.say("MERGE — one product remains"); await p.say("Done"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=merge]"); await p.tap("[data-act=merge]"); await p.say("Done"); } },
  { ...base, name: "possible duplicates: keep the other one, then merge",
    old: async (p) => { await oldReview(p); await p.tap("[data-testid=dup-col]", 1); await p.say("MERGE"); await p.say("MERGE — one product remains"); await p.say("Done"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=keep]", 1); await p.tap("[data-act=merge]"); await p.tap("[data-act=merge]"); await p.say("Done"); } },
  { ...base, name: "possible duplicates: swap direction on the confirm, then merge",
    old: async (p) => { await oldReview(p); await p.say("MERGE"); await p.say("⇄ Swap direction"); await p.say("MERGE — one product remains"); await p.say("Done"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=merge]"); await p.tap("[data-act=swap]"); await p.tap("[data-act=merge]"); await p.say("Done"); } },
  { ...base, name: "possible duplicates: not the same",
    old: async (p) => { await oldReview(p); await p.say("NOT THE SAME"); await p.say("Yes"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=not-same]"); await p.say("Yes"); } },
  { ...base, name: "possible duplicates: open the merge and close it again", quiet: true,
    old: async (p) => { await oldReview(p); await p.say("MERGE"); await p.say("✕ Close"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=merge]"); await p.tap(".nx-back"); } },
  // The self-check: the new app says "not the same" where the old one cancels. It must be caught.
  { ...base, name: "self-check: a dismissal the old app did not make", expect: "different",
    old: async (p) => { await oldReview(p); await p.say("NOT THE SAME"); await p.say("Cancel"); },
    new: async (p) => { await newReview(p); await p.tap("[data-act=not-same]"); await p.say("Yes"); } },
  // Duplicate records: the Stock console's admin tab. Its groups come from the catalogue's own names (duplicateGroups.js);
  // if the made-up catalogue has none, both apps say "No duplicate groups" and the job is quiet.
  { ...base, name: "duplicate records: open the list", quiet: true, role: "stock", store: { "tabState:stock": "duplicates" },
    old: async (p) => { await p.wait(1500); },
    new: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); await p.wait(1500); } },
];
