// P16-missing, second file (S145T-TEST): the Concrete division, a clothing card's own page, the photo, Hidden's sort.
const open = { as: "super", role: "missing_products", store: { "qa.more": "missing-policy" } };
const LIVE = "[data-slot-state=live]";
const clothing = (p) => p.say(".nx-seg__b", "Clothing");
export const screens = [
  { name: "missing-t-concrete", ...open, go: async (p) => { await p.tap("[aria-label=Division] .nx-seg__b", 1); await clothing(p); }, steps: [
    { name: "a shop is chosen", do: (p) => p.tap(`${LIVE} [data-dest]`) },
  ] },
  { name: "missing-t-clothing", ...open, go: clothing, steps: [
    { name: "solved: it stays in its slot, with Undo", do: async (p) => { await p.tap(`${LIVE} [data-dest]`); await p.tap(`${LIVE} [data-act=solve]`); } },
    { name: "the photo opens", do: (p) => p.tap(`${LIVE} [aria-label='Look at the photo']`) },
  ] },
  { name: "missing-t-clothing-solve", ...open, go: async (p) => { await clothing(p); await p.tap(`${LIVE}.nx-item .nx-item__tap`); }, steps: [
    { name: "the division row is armed", do: (p) => p.tap(".nx-group [data-act=division]") },
  ] },
  { name: "missing-t-hidden", ...open, go: async (p) => { const at = await p.evaluate(() => { const b = document.querySelector("[data-hold] > div").getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }); await p.mouse.move(...at); await p.mouse.down(); await p.wait(900); await p.mouse.up(); await p.wait(400); }, steps: [
    { name: "oldest first", do: (p) => p.tap("[data-act=sort]"), may: "[data-hidden-row]" },
  ] },
];
