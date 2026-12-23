// New Arrivals (products.arrivals): the screen to hold, tap and measure. Nothing here saves, generates or posts:
// the steps only switch tabs and open the "Not right?" reasons (which save nothing until a reason is tapped).
const SEG = '.nx-seg[role=group][aria-label="Which list"]';   // the kit Segmented is role=group
const open = async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.arrivals']"); };
export const screens = [
  { name: "new arrivals", as: "super", go: open,
    steps: [
      { name: "approved tab", do: (p) => p.say("Approved", { in: SEG }) },
      { name: "done tab", do: (p) => p.say("Done", { in: SEG }) },
      { name: "back to new", do: (p) => p.say("New", { in: SEG }) },
      { name: "not right? reasons open", do: (p) => p.tap("[data-act=not-right]") },
    ] },
];
