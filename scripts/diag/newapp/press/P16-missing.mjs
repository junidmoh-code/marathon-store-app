// P16-missing: Missing Products and Send to Shops. Nothing may move under a finger.
const open = { as: "super", role: "missing_products" };
const LIVE = "[data-slot-state=live]";

export const screens = [
  { name: "missing", ...open, steps: [
    { name: "a destination is chosen", do: (p) => p.tap(`${LIVE} [data-dest]`) },
    { name: "the kind is switched", do: (p) => p.say(".nx-seg__b", "Clothing"), may: "[data-slot]" },
    { name: "the division button is armed", do: (p) => p.tap(`${LIVE} [data-act=division]`) },
    { name: "a card is solved: it stays in its slot", do: async (p) => { await p.tap(`${LIVE} [data-dest]`); await p.tap(`${LIVE} [data-act=solve]`); } },
    { name: "the more menu opens", do: (p) => p.tap("[aria-haspopup=menu]") },
  ] },
  { name: "missing-search", ...open, steps: [
    { name: "typing a search", do: (p) => p.type(".nx-search input", "air"), may: "[data-slot]" },
  ] },
  { name: "missing-solve", ...open, go: (p) => p.tap(`${LIVE}.nx-item .nx-item__tap`), steps: [
    { name: "a destination row is chosen", do: (p) => p.tap(".nx-group [data-dest]") },
  ] },
  { name: "missing-history", ...open, go: (p) => p.tap("[data-act=history]") },
  { name: "missing-hidden", ...open, go: async (p) => { await p.tap("[aria-haspopup=menu]"); await p.say(".nx-mi", "Hidden"); } },
  { name: "missing-notlisted", ...open, go: (p) => p.tap("[data-act=not-listed]") },
];
