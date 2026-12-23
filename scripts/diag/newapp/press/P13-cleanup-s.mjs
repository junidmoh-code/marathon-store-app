// P13-cleanup-s: the Merged screen, and Hub Clean-up's count panel and typed label. One pair is planted for the merge, as in
// P13-cleanup.mjs. Merging and the count session write to the made-up database only. WRITTEN, NOT RUN.
const pair = (p) => p.evaluate(() => { const ids = Object.keys(window.__qa.get("products") || {}).slice(0, 2);
  window.__qa.set("config/duplicates/ready", { updatedAt: Date.parse("2026-12-23T07:00:00Z"), groups: { g1: { pids: ids, strength: 1, pairs: { [`${ids[0]}__${ids[1]}`]: { confidence: 0.92, reason: "same model" } } } } }); });
const stock = (p) => p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
const count = async (p) => { await stock(p); await p.tap("[data-to='stock.duplicates']"); await p.tap("[data-to='stock.cleanup']"); await p.tap("[data-act=hub]"); await p.wait(1200); await p.say(".nx-seg__b", "Count"); await p.wait(1500); };
export const screens = [
  { name: "p13-s merged", as: "super", go: async (p) => { await pair(p); await stock(p); await p.tap("[data-to='stock.duplicates']"); await p.tap("[data-to='stock.duplicates.review']"); await p.tap("[data-act=merge]"); await p.tap("[data-act=merge]"); await p.wait(2500); } },
  { name: "p13-s count panel", as: "super", go: async (p) => { await count(p); await p.type('input[placeholder="Or search by name"]', "Heritage Mid Burgundy"); await p.tap("[data-act=hit]"); }, steps: [
    { name: "a size is chosen: the shelf number appears", do: (p) => p.tap(".nx-sz") },
  ] },
  { name: "p13-s typed label", as: "super", go: async (p) => { await count(p); await p.type('input[placeholder="…or type the style number, e.g. CT8527-016"]', "ZZ9999-999"); await p.say("button", "Set"); await p.wait(1500); }, steps: [
    { name: "a shoe is looked for by name", do: (p) => p.type('input[placeholder="This is the same shoe as…"]', "Heritage"), may: ".nx-item" },
  ] },
];
