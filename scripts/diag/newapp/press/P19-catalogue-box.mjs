// P19-catalogue, the box panel on the product page (C313/C314), closed and open.
// Run at the three phone widths:
//   node scripts/diag/newapp/press.mjs <qa build dir> small     P19-catalogue-box     (320)
//   node scripts/diag/newapp/press.mjs <qa build dir> iphone    P19-catalogue-box     (390)
//   node scripts/diag/newapp/press.mjs <qa build dir> iphoneMax P19-catalogue-box     (440)
// No step taps Generate box (paid). Until the P19 builder swaps FindBoxPanel in, [data-act=findbox] is not there
// and the open screen stops: expected.
const SHOE = "Velo Airstride 90 Sail Orange";
const product = async (p) => { await p.tap(".nx-tab[data-tab=products],.nx-side__i[data-tab=products]"); await p.tap(`[data-act=open-product][aria-label="${SHOE}"]`); };

export const screens = [
  { name: "box-panel-closed", as: "super", role: "admin", go: product },
  { name: "box-panel-open", as: "super", role: "admin", go: async (p) => { await product(p); await p.tap("[data-act=findbox]"); await p.wait(2000); },
    may: "[data-act^=findbox],[data-act^=box-]",
    steps: [
      { name: "other boxes open and close", do: async (p) => { await p.tap("[data-act=findbox-others]"); }, may: "[data-act^=findbox],[data-act^=box-],.nx-shelf" },
      { name: "the panel closes", do: async (p) => { await p.tap("[data-act=findbox]"); }, may: "[data-act^=findbox],[data-act^=box-]" },
    ] },
];
