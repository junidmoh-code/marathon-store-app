// P24-blackfriday (S145T-TEST): Black Friday and BF Candidates, held, tapped and measured. Nothing here saves or posts.
const open = (key) => async (p) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
const bf = (tab) => async (p) => { await open("products.bf")(p); await p.tap(".nx-seg__b", tab); };
const NEW = 0, REVIEW = 1, APPROVED = 2, POSTED = 3;
const ROWS = "[data-testid^=row-]";
const candidates = open("products.bf.candidates");
/** A finger that stays down on a row's price line until the quick actions open. */
const hold = async (p) => {
  const at = await p.evaluate(() => { const e = [...document.querySelectorAll("[data-testid^=total-]")].find((x) => x.getClientRects().length); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  if (!at) throw new Error("no row to hold"); await p.down(at); await p.wait(800); await p.up(); await p.wait(600);
};
const viewer = async (p) => { await bf(REVIEW)(p); await p.tap("[data-testid^=thumb-]"); };

export const screens = [
  { name: "bf-review-t", as: "super", go: bf(REVIEW), steps: [
    { name: "select is switched on", do: (p) => p.tap("[data-testid=select-toggle]"), may: ROWS },
    { name: "a row is ticked: the bar appears", do: async (p) => { await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=sel-]"); }, may: ROWS },
    { name: "the ones under 13 join", do: (p) => p.tap("[role=switch][aria-label^='Show under 13']"), may: ROWS },
    { name: "the first photo opens", do: (p) => p.tap("[data-testid^=thumb-]") },
  ] },
  { name: "bf-select-t", as: "super", go: async (p) => { await bf(REVIEW)(p); await p.tap("[data-testid=select-toggle]"); await p.tap("[data-testid^=sel-]", 0); await p.tap("[data-testid^=sel-]", 1); } },
  { name: "bf-quick-t", as: "super", go: async (p) => { await bf(REVIEW)(p); await hold(p); } },
  { name: "bf-viewer-t", as: "super", go: viewer, steps: [
    { name: "the next product", do: (p) => p.tap("[data-testid=viewer-next-product]") },
    { name: "the photo opens large", do: (p) => p.tap("[aria-label=Zoom]") },
  ] },
  { name: "bf-zoom-t", as: "super", go: async (p) => { await viewer(p); await p.tap("[aria-label=Zoom]"); } },
  { name: "bf-approved-t", as: "super", go: bf(APPROVED), steps: [
    { name: "scheduling opens", do: (p) => p.tap("[data-testid=scheduling-open]"), may: ROWS },
  ] },
  { name: "bf-scheduling-t", as: "super", go: async (p) => { await bf(APPROVED)(p); await p.tap("[data-testid=scheduling-open]"); } },
  { name: "bf-posted-t", as: "super", go: bf(POSTED) },
  { name: "bf-new-arrivals-t", as: "super", go: bf(NEW) },

  { name: "candidates", as: "super", go: candidates, steps: [
    { name: "the on sale list", do: (p) => p.tap(".nx-seg__b", 2), may: "[data-pid],.nx-group" },
    { name: "select is switched on", do: (p) => p.tap("[data-testid=cand-select]"), may: "[data-pid]" },
    { name: "the cut-off list opens", do: (p) => p.say(".nx-row", "In store since") },
    { name: "extend every sale opens", do: (p) => p.tap("[data-act=extend]", 0) },
    { name: "the removed ones open", do: (p) => p.say(".nx-row", "Removed (") },
  ] },
  { name: "candidates-select", as: "super", go: async (p) => { await candidates(p); await p.tap("[data-testid=cand-select]"); await p.tap("[role=checkbox][aria-label^='Select ']", 0); }, steps: [
    { name: "select all", do: (p) => p.say("[data-testid=cand-select-bar] button", "Select all") },
  ] },
  { name: "candidates-extend", as: "super", go: async (p) => { await candidates(p); await p.tap("[role=list] [data-act=extend]", 0); } },
];
