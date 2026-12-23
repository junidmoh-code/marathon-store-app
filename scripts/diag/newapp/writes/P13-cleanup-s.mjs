// P13-cleanup-s: Possible Duplicates with three in a group, with more than ten groups, the merge into another product (by name,
// by a typed style number), and the Duplicates list (two records of one name). Each job puts its own rows in, the same in both apps.
// WRITTEN, NOT RUN.
const base = { as: "super", size: "iphone" };
const WHITE = "p1700000043728", GUM = "p1700000042817", SAIL = "p1700000041906";   // seed.js: the first three shoes
const OTHER = "Velo Airstride 90 Midnight Navy", OTHER_ID = "p1700000040995";
/** groups: lists of product ids; every pair in a group is a match. */
const plant = (p, groups) => p.evaluate((groups) => {
  const g = {}; groups.forEach((pids, i) => { const pairs = {}; pids.forEach((a, x) => pids.slice(x + 1).forEach((b) => { pairs[`${a}__${b}`] = { confidence: 0.92, reason: "same model" }; })); g[`g${i + 1}`] = { pids, strength: 100 - i, pairs }; });
  window.__qa.set("config/duplicates/ready", { updatedAt: Date.parse("2026-12-23T07:00:00Z"), groups: g });
}, groups);
const pairsOf = (p, n) => p.evaluate((n) => { const ids = Object.keys(window.__qa.get("products") || {}).sort(); return Array.from({ length: n }, (_, i) => [ids[i * 2], ids[i * 2 + 1]]); }, n);
const O = { open: async (p) => { await p.say("Review duplicates →"); await p.wait(800); }, merge: async (p) => { await p.say("MERGE — one product remains"); await p.say("Done"); } };
const N = {
  open: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.type('input[placeholder="Search stock and jobs"]', "Possible Dup"); await p.tap("[data-to='stock.duplicates.review']"); await p.wait(800); },
  merge: async (p) => { await p.tap("[data-act=merge]"); await p.say("Done"); },
};
const PAIR = [[WHITE, GUM]], THREE = [[WHITE, GUM, SAIL]];
const groupsLeft = async (p, want) => { const n = await p.evaluate(() => { const b = [...document.querySelectorAll("button")].find((e) => /^show more/i.test(e.textContent.trim())); return b ? 1 : 0; }); if (n !== want) throw new Error(want ? "no Show More on the list" : "Show More is still there"); };

/* the Duplicates list: its groups come from the catalogue's own names, so one shoe is given the other's name */
const list = { ...base, role: "stock", store: { "tabState:stock": "duplicates" } };
const twin = async (p) => { await p.evaluate(({ a, b }) => window.__qa.set(`products/${b}/name`, window.__qa.get(`products/${a}/name`)), { a: WHITE, b: GUM }); await p.wait(1500); };
const newList = async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); await p.wait(1000); };

export const jobs = [
  { ...base, name: "possible duplicates: three in a group, Not This One",
    old: async (p) => { await plant(p, THREE); await O.open(p); await p.say("Not this one"); await p.wait(800); },
    new: async (p) => { await plant(p, THREE); await N.open(p); await p.tap("[data-act=not-this-one]"); await p.wait(800); } },
  { ...base, name: "possible duplicates: merge, Choose Another, a product by name",
    old: async (p) => { await plant(p, PAIR); await O.open(p); await p.say("MERGE"); await p.say("Choose another"); await p.type('input[placeholder="…or search by name"]', OTHER); await p.say(OTHER); await O.merge(p); },
    new: async (p) => { await plant(p, PAIR); await N.open(p); await p.tap("[data-act=merge]"); await p.tap("[data-act=choose-another]"); await p.type('input[placeholder="Or search by name"]', OTHER); await p.tap("[data-act=target]"); await N.merge(p); } },
  { ...base, name: "possible duplicates: merge, Choose Another, by a typed style number",
    old: async (p) => { await plant(p, PAIR); const code = await codeOf(p); await O.open(p); await p.say("MERGE"); await p.say("Choose another"); await p.type('input[placeholder="…or type the style number, e.g. CT8527-016"]', code); await p.say("Set"); await p.wait(1200); await p.say(OTHER); await O.merge(p); },
    new: async (p) => { await plant(p, PAIR); const code = await codeOf(p); await N.open(p); await p.tap("[data-act=merge]"); await p.tap("[data-act=choose-another]"); await p.type('input[placeholder="…or type the style number, e.g. CT8527-016"]', code); await p.say("Set"); await p.wait(1200); await p.tap("[data-act=pick]"); await N.merge(p); } },
  { ...list, name: "duplicate records: two of one name, keep the one it suggests, merge",
    old: async (p) => { await twin(p); await p.say("Open merge"); await O.merge(p); },
    new: async (p) => { await twin(p); await newList(p); await p.tap("[data-act=open-merge]"); await N.merge(p); } },

  { ...base, quiet: true, name: "possible duplicates: more than ten groups, Show More",
    old: async (p) => { await plant(p, await pairsOf(p, 12)); await O.open(p); await groupsLeft(p, 1); await p.say("Show more"); await p.wait(500); await groupsLeft(p, 0); },
    new: async (p) => { await plant(p, await pairsOf(p, 12)); await N.open(p); await groupsLeft(p, 1); await p.say("Show More"); await p.wait(500); await groupsLeft(p, 0); } },
  { ...base, quiet: true, name: "possible duplicates: the photo larger, then Not the Same and Cancel",
    old: async (p) => { await plant(p, PAIR); await O.open(p); await p.tap("[data-testid=dup-col] img"); await p.tap('div[style*="z-index: 9999"]'); await p.say("NOT THE SAME"); await p.say("Cancel"); await p.wait(500); },
    new: async (p) => { await plant(p, PAIR); await N.open(p); await p.tap('[aria-label="Show the photo larger"]'); await p.tap(".nx-cover .nx-back"); await p.tap("[data-act=not-same]"); await p.say("Cancel"); await p.wait(500); } },

  // Planted: the new side takes another product out of the group.
  { ...base, name: "self-check: another product taken out of the group is caught", expect: "different",
    old: async (p) => { await plant(p, THREE); await O.open(p); await p.say("Not this one"); await p.wait(800); },
    new: async (p) => { await plant(p, THREE); await N.open(p); await p.tap("[data-act=not-this-one]", 1); await p.wait(800); } },
];
async function codeOf(p) { const c = await p.evaluate((id) => window.__qa.get(`products/${id}/styleCode`), OTHER_ID); if (!c) throw new Error("the made-up shoe has no style code"); return c; }
