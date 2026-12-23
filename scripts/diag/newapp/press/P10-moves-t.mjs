// P10-moves, tester's press jobs: In Transit after a short receive, with the admin's close button (not in press/P10-moves.mjs).
const T1 = "[data-transfer='qa-transfer-1']";
export const screens = [
  { name: "p10-transit-short", as: "super", go: async (p) => {
    await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.transit']");
    await p.tap(`${T1} button[aria-label^="Less"]`); await p.tap(`${T1} [data-act=receive]`);
    await p.waitForSelector(`${T1} [data-act=close-short]`, { visible: true, timeout: 15000 }); await p.wait(3500);
  } },
];
