// P13-cleanup: nothing jumps on Possible Duplicates, Duplicates and Merge Products and Hub Clean-up.
// One group of two catalogue products is put in the duplicate list first (the made-up data has none).
const group = async (p) => {
  await p.evaluate(() => {
    const ids = Object.keys(window.__qa.get("products") || {}).slice(0, 2);
    window.__qa.set("config/duplicates/ready", { updatedAt: Date.parse("2026-12-23T07:00:00Z"), groups: { g1: { pids: ids, strength: 1, pairs: { [`${ids[0]}__${ids[1]}`]: { confidence: 0.92, reason: "same model" } } } } });
  });
};
export const screens = [
  { name: "duplicates review", as: "super",
    go: async (p) => { await group(p); await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); await p.tap("[data-to='stock.duplicates.review']"); },
    steps: [
      { name: "keep the other one", do: (p) => p.tap("[data-act=keep]", 1) },
      { name: "open the merge", do: (p) => p.tap("[data-act=merge]"), may: ".nx-screen" },
    ] },
  { name: "duplicate records", as: "super",
    go: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); } },
  { name: "merge products", as: "super",
    go: async (p) => { await group(p); await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); await p.tap("[data-to='stock.duplicates.review']"); await p.tap("[data-act=merge]"); },
    steps: [
      { name: "swap direction", do: (p) => p.tap("[data-act=swap]") },
      { name: "choose another", do: (p) => p.tap("[data-act=choose-another]"), may: ".nx-screen" },
    ] },
  { name: "hub clean-up", as: "super",
    go: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.duplicates']"); await p.tap("[data-to='stock.cleanup']"); await p.tap("[data-act=hub]"); },
    steps: [
      { name: "count pass", do: (p) => p.say(".nx-seg__b", "Count") },
      { name: "leftovers pass", do: (p) => p.say(".nx-seg__b", "Leftovers") },
      { name: "register panel", do: async (p) => { await p.say(".nx-seg__b", "Register"); await p.tap("[data-act=register-row]"); }, may: ".nx-cover" },
    ] },
];
