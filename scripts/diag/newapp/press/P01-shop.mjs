// P01-shop: Find by Label (shop.label) and the Sale Re-tag List (shop.retag, you.retag).
// shop.label opens from the camera button on the order screen once the lead has swapped LabelFinder in shop.jsx
// for nav.push("shop.label"); until then `go` stops at the wait for the screen, and says so.
const openLabel = async (p) => { await p.tap('.nx-nav [aria-label="Find by the tongue label"]'); await p.wait(900); if (!(await p.$("[data-testid=label-reader]"))) throw new Error("shop.label did not open: the camera button still opens the old finder (the swap in shop.jsx)"); };
const typed = 'input[placeholder^="…or type the style number"]';
const check = async (p, code) => { await p.type(typed, code); await p.say("[data-testid=label-reader] button", "Set"); await p.wait(1200); };
/** A finger (or the mouse) held on the first visible control that fits, then taken away without a tap. Nothing is scrolled;
 *  it stops when the control is not on the screen, so the step never passes by holding nothing. */
const holdOn = async (p, sel) => {
  const at = await p.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].find((x) => { const r = x.getBoundingClientRect(); return r.width && r.height && r.top >= 0 && r.bottom <= innerHeight; }); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
  if (!at) throw new Error(`${sel} is not on the screen to be held`);
  await p.hold(at, true); await p.wait(400); await p.letGo(); await p.wait(200);
};

// The moves that are meant to happen, each allowed only in the step that makes it (P01-shop.jsx, LabelFinder):
// the name search sits UNDER the label's result, as today, so it goes down when the result shows above it;
// the 40 px space at the bottom goes down whenever rows go in above it.
const SEARCH = "[data-testid=label-reader] ~ div:has([data-testid=label-name-search])";
const SPACER = `${SEARCH} + div`;
// The Sale Re-tag List below its intro line: the rows, the "back to normal price" heading and list, and the space
// under them. They change with the shop shown; the title, the shop line and the segments are not in it.
const RETAG_LIST = "[data-pid],.nx-state,.nx-state ~ *,[data-testid=retag-list],[data-testid=retag-list] ~ *,[data-testid=retag-back]";

export const screens = [
  { name: "shop-label", as: "assistant", role: "assistant", go: openLabel, steps: [
    { name: "a typed style number is checked", do: (p) => check(p, "QA1000-100"), may: `[data-testid=label-result],[data-candidate],${SEARCH},${SPACER}` },
    { name: "searching by name", do: (p) => p.type("[data-testid=label-name-search]", "Velo"), may: `[data-candidate],${SPACER}` },
  ] },
  // The label is checked in `from`, before the step is watched (its result moving the name search down is the step
  // above's): only the "show me everything" tap is watched, and its rows go in above the name search and the space.
  { name: "shop-label-everything", as: "assistant", role: "assistant", go: openLabel,
    steps: [
      { name: "show me everything", from: (p) => check(p, "QA1000-100"), do: (p) => p.tap("[data-act=show-all]"), may: `[data-candidate],[data-act=show-more],${SEARCH},${SPACER}` },
      // The result screen once it is showing, with NO allowance: a suggested shoe is tapped through.
      { name: "the result is tapped through", from: (p) => check(p, "QA1000-100"), do: (p) => p.tap("[data-candidate] .nx-item__tap") },
      // The result screen checked again, once it is showing, with NO allowance: its own controls are held and let go
      // without a tap, and nothing on it may move.
      { name: "the label result, its controls held", from: (p) => check(p, "QA1000-100"),
        do: async (p) => { await holdOn(p, "[data-act=show-all]"); await holdOn(p, "[data-candidate] .nx-item__tap"); } },
      { name: "everything else, its controls held", from: async (p) => { await check(p, "QA1000-100"); await p.tap("[data-act=show-all]"); await p.wait(900); await p.evaluate(() => document.querySelector("[data-act=show-more]")?.scrollIntoView({ block: "center" })); await p.wait(400); },
        do: async (p) => { if (await p.$("[data-act=show-more]")) await holdOn(p, "[data-act=show-more]"); await holdOn(p, "[data-candidate] .nx-item__tap"); } },
    ] },
  { name: "shop-retag", as: "assistant", role: "assistant", hash: "#bf-sale-list/marathon-pe", go: (p) => p.wait(900), steps: [
    { name: "another shop", do: (p) => p.tap(".nx-seg__b", 1), may: RETAG_LIST },
  ] },
  { name: "shop-retag-menu", as: "assistant", role: "assistant", go: async (p) => { await p.tap("[aria-haspopup=menu]"); await p.say(".nx-mi", "Sale Re-tag List"); await p.wait(900); } },
  { name: "you-retag", as: "warehouse", hash: "#bf-sale-list", go: (p) => p.wait(900) },
];
