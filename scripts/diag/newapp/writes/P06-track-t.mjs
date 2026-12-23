// P06-track, more jobs (S145T-TEST): Track an Order on a computer (from 1024 px), where the list filters while typing and a
// customer's name works too. It writes nothing; what it reads is compared (quiet: true).
const track = { as: "super", role: "customer", size: "desktop", quiet: true };
const O = { input: 'input[placeholder^="Order # or customer"]', row: (p) => p.tap("button.ot-row"), pick: (p) => p.tap('[role=group][aria-label^="Orders with number"] button') };
const N = { input: "[data-testid=track-input]", row: (p) => p.tap("[data-act=pick]"), pick: (p) => p.tap("[data-act=pick]") };
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });
const search = async (p, A, text) => { await p.type(A.input, text); await p.keyboard.press("Enter"); await p.settle(); };

export const jobs = [
  { ...track, name: "track on a computer: a number and Enter", ...both(async (p, A) => { await search(p, A, "091"); await p.sees("Progress"); }) },
  { ...track, name: "track on a computer: find by customer, open from the list", ...both(async (p, A) => { await p.type(A.input, "Zanele"); await A.row(p); await p.sees("Progress"); await p.sees("Zanele H."); }) },
  { ...track, name: "track on a computer: a number two orders share, pick one", ...both(async (p, A) => { await search(p, A, "1"); await p.sees("orders have #1"); await A.pick(p); await p.sees("Progress"); }) },
  { ...track, name: "track on a computer: nothing matches", ...both(async (p, A) => { await search(p, A, "999"); await p.sees("No order #999 found"); }) },
  { ...track, name: "self-check: another number on a computer", expect: "different", quiet: true, plantedRead: "orders/092",
    old: (p) => search(p, O, "091"), new: (p) => search(p, N, "092") },
];
