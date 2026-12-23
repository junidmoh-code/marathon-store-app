// P01-shop: Find by Label (shop.label) and the Sale Re-tag List (shop.retag, you.retag).
// shop.label opens from the camera button on the order screen once the lead has swapped LabelFinder in shop.jsx
// for nav.push("shop.label"); until then `go` stops at the wait for the screen, and says so.
const openLabel = async (p) => { await p.tap('.nx-nav [aria-label="Find by the tongue label"]'); await p.wait(900); if (!(await p.$("[data-testid=label-reader]"))) throw new Error("shop.label did not open: the camera button still opens the old finder (the swap in shop.jsx)"); };
const typed = 'input[placeholder^="…or type the style number"]';
const check = async (p, code) => { await p.type(typed, code); await p.say("[data-testid=label-reader] button", "Set"); await p.wait(1200); };

export const screens = [
  { name: "shop-label", as: "assistant", role: "assistant", go: openLabel, steps: [
    { name: "a typed style number is checked", do: (p) => check(p, "QA1000-100"), may: "[data-testid=label-result],[data-candidate]" },
    { name: "searching by name", do: (p) => p.type("[data-testid=label-name-search]", "Velo"), may: "[data-candidate]" },
  ] },
  { name: "shop-label-everything", as: "assistant", role: "assistant",
    go: async (p) => { await openLabel(p); await check(p, "QA1000-100"); },
    steps: [{ name: "show me everything", do: (p) => p.tap("[data-act=show-all]"), may: "[data-candidate],[data-act=show-more]" }] },
  { name: "shop-retag", as: "assistant", role: "assistant", hash: "#bf-sale-list/marathon-pe", go: (p) => p.wait(900), steps: [
    { name: "another shop", do: (p) => p.tap(".nx-seg__b", 1), may: "[data-pid],.nx-state" },
  ] },
  { name: "shop-retag-menu", as: "assistant", role: "assistant", go: async (p) => { await p.tap("[aria-haspopup=menu]"); await p.say(".nx-mi", "Sale Re-tag List"); await p.wait(900); } },
  { name: "you-retag", as: "warehouse", hash: "#bf-sale-list", go: (p) => p.wait(900) },
];
