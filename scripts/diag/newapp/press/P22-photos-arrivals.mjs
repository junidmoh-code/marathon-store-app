// New Arrivals (products.arrivals): the screen to hold, tap and measure. Nothing here saves, generates or posts:
// the steps only switch tabs and open the "Not right?" reasons (which save nothing until a reason is tapped).
const open = async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap("[data-to='products.arrivals']"); };
export const screens = [
  { name: "new arrivals", as: "super", go: open,
    steps: [
      { name: "approved tab", do: (p) => p.say("Approved") },
      { name: "done tab", do: (p) => p.say("Done") },
      { name: "back to new", do: (p) => p.say("New") },
      { name: "not right? reasons open", do: (p) => p.tap("[data-act=not-right]") },
    ] },
];
