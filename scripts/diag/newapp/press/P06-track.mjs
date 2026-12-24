// P06-track: Track an Order, opened from the Orders tab as the owner (it is open to Owner and Admin only).
const open = async (p) => { await p.tap(".nx-tab[data-tab=orders],.nx-side__i[data-tab=orders]"); await p.tap("[data-to='orders.track']"); };
const look = (n) => async (p) => { await open(p); await p.type("[data-testid=track-input]", n); await p.tap("[data-act=track]"); };

export const screens = [
  // Recent Orders is today's live list, newest first: an order placed now comes in at the top and the rows under it make room, as today.
  { name: "track", as: "super", go: open, may: "[data-order]", steps: [
    { name: "typing a number", do: (p) => p.type("[data-testid=track-input]", "09") },
    { name: "a recent order opens", do: (p) => p.tap("[data-act=pick]", 0), may: "[data-testid=track-detail],.nx-group,.nx-under" },
  ] },
  { name: "track-detail", as: "super", go: look("091"), steps: [
    // Track Another Order takes the detail away, and with it its own footer: the layer that held that footer empties (138 to 0 high).
    { name: "track another", do: (p) => p.tap("[data-act=again]"), may: "[data-testid=track-detail],.nx-group,.nx-under,#nx-float:empty" },
  ] },
  { name: "track-picker", as: "super", go: look("1"), steps: [
    { name: "one of the two is picked", do: (p) => p.tap("[data-act=pick]", 0), may: "[data-testid=track-detail],.nx-group,.nx-under" },
  ] },
  { name: "track-none", as: "super", go: look("999") },
  // Returns: only a device whose saved role is "returns" opens it (no card), so the run starts there.
  { name: "returns", as: "super", role: "returns", go: async (p) => { await p.waitForSelector("[data-act=ret-search]", { timeout: 15000 }); }, steps: [
    { name: "typing in search", do: (p) => p.type("[data-act=ret-search]", "a") },
    { name: "filter To return", do: (p) => p.tap(".nx-seg__b", 1) },
    { name: "filter All", do: (p) => p.tap(".nx-seg__b", 0) },
    { name: "a card opens", do: (p) => p.tap("[data-act=ret-card]", 0) },
  ] },
];
