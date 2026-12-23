// P29-cards: Card Machines, Card Terminals, Cost Watch. Made-up data (seed.js TERMS, cost_watch).
// NOTHING HERE MAY REACH A CAPTURE OR A TERMINAL CHANGE (lead, 23 Dec): no step picks a photo, submits a total,
// or presses Save, Replace, Yes Retire, Reinstate or Assign. The steps only open the chooser, the typed-total
// sheet, the Add form and the Retire question. "answer" taps one control of each kind by itself, so it is
// skipped on every screen that holds a control that sends.
const open = async (p) => { if (!(await p.$("[data-tid]"))) { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap("[data-to='you.cards']"); } };
const settings = async (p) => { await open(p); await p.tap("[data-act=settings]"); };
const SHEET = ".nx-sheet, .nx-sheet *";
const NO_SENDING = ["answer"];   // see above

export const screens = [
  { name: "cards", as: "grants", role: "card_recon", go: open, skip: NO_SENDING, steps: [
    { name: "the chooser opens", do: (p) => p.tap("[data-tid='67000002']"), may: SHEET },
  ] },
  { name: "cards-owner", as: "super", role: "card_recon", go: open, skip: NO_SENDING, steps: [
    { name: "the chooser opens", do: (p) => p.tap("[data-tid='67000002']"), may: SHEET },
    { name: "type the total opens", do: async (p) => { await p.tap("[data-tid='67000002']"); await p.tap("[data-act=type-total]"); }, may: SHEET },
    { name: "typing a total", do: async (p) => { await p.tap("[data-tid='67000005']"); await p.type("[data-act=typed-text]", "2250"); }, may: SHEET },
  ] },
  { name: "cards-terminals", as: "super", role: "card_recon", go: settings, skip: NO_SENDING, steps: [
    { name: "the add form opens", do: (p) => p.tap("[data-act=add-terminal]"), may: SHEET },
    { name: "retire asks first", do: (p) => p.tap("[data-act=ts-retire]"), may: ".nx-al, .nx-al *" },
  ] },
  { name: "cards-cost", as: "super", go: async (p) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap("[data-to='you.cost']"); }, steps: [
    { name: "show a prompt", do: (p) => p.tap("[data-act=show-prompt]"), may: "pre, .nx-group, .nx-group *" },
  ] },
];
