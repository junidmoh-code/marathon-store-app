// P05-layby, more screens (S145T-TEST): Hub 3's send sheet. The made-up asks have no `dest`; each gets its own first.
const asks = async (p) => { await p.evaluate((at) => { const m = window.__qa.get(at) || {}; window.__qa.set(at, Object.fromEntries(Object.entries(m).map(([k, x]) => [k, { ...x, dest: x.from }]))); }, "refill_engine/hub3Pull/open"); await p.wait(600); };

export const screens = [
  { name: "pulls-send", as: "warehouse", role: "warehouse", store: { warehouseHub: "hub3" },
    go: async (p) => { await asks(p); await p.tap("[data-to='orders.pulls']"); await p.tap("[data-act=open-card]"); }, steps: [
      { name: "one fewer", do: (p) => p.tap(".nx-sheet .nx-stepb") },
      { name: "a size rejected", do: (p) => p.tap("[data-act=reject-size]") },
      { name: "the product is sent", do: (p) => p.tap("[data-act=send]"), may: "[data-card]" },
    ] },
];
