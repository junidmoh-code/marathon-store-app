// Press jobs P14-displays lacks: the Concrete wall, the message after a record is closed, the wall as a hub account sees it,
// and Display Labels with something in the queue.
const openWall = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.displays']"); };
const rows = "[data-wall-row],[data-wall-record],[data-wall-request],.nx-state,.nx-day";
const queue = "[data-label-product],[data-queue],.nx-group,.nx-item";
const queued = async (p) => { await openWall(p); await p.tap("[data-act=labels]"); await p.tap("[data-label-product] [data-act=add]"); };

export const screens = [
  { name: "displays-concrete", as: "super", go: async (p) => { await openWall(p); await p.tap("[data-act=division]"); await p.say(".nx-as__i", "Concrete"); }, may: rows },
  { name: "displays-warehouse", as: "warehouse", go: openWall, may: rows },
  { name: "displays-both-shops", as: "super", go: async (p) => { await openWall(p); await p.type("[data-testid=wall-search]", "Dune Low Sand Olive"); await p.wait(400); }, may: rows, steps: [
    { name: "one of the two records is closed", do: (p) => p.tap("[data-wall-record] [data-act=close-row]"), may: `${rows},[data-testid=wall-note]` },
  ] },
  { name: "displays-labels-queue", as: "super", go: queued, may: queue, steps: [
    { name: "one more label", do: (p) => p.tap('[data-queue] [aria-label^="More "]') },
    { name: "the other printer", do: (p) => p.tap("[data-act=printer-xprinter]"), may: queue },
    { name: "the shop menu opens", do: (p) => p.tap("[data-act=store]") },
    { name: "the category menu opens", do: (p) => p.tap("[data-act=category]") },
    { name: "the queue is cleared", do: (p) => p.tap("[data-act=clear]"), may: queue },
  ] },
];
