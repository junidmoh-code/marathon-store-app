// P06-track: Track an Order. The screen writes nothing; what it reads is compared (quiet: true).
// Its one read is orders/{key} for the typed number (utils/trackingLiveRead.js), made at the search only.
// The device was last in Track Order (role "customer"), so both apps open on it.
const track = { as: "super", role: "customer", size: "iphone", quiet: true };
const O = { input: 'input[placeholder="000"]', go: (p) => p.say("Track order →"), again: (p) => p.say("← Track another order"),
  pick: (p) => p.tap('[role=group][aria-label^="Orders with number"] button', 0), recent: (p) => p.tap("button.ot-press", 2) };
const N = { input: "[data-testid=track-input]", go: (p) => p.tap("[data-act=track]"), again: (p) => p.tap("[data-act=again]"),
  pick: (p) => p.tap("[data-act=pick]", 0), recent: (p) => p.tap("[data-act=pick]", 0) };
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });

export const jobs = [
  { ...track, name: "track: look up one number", ...both(async (p, A) => { await p.type(A.input, "091"); await A.go(p); await p.sees("Ready for Collection"); }) },
  { ...track, name: "track: a number two orders share, pick one", ...both(async (p, A) => { await p.type(A.input, "1"); await A.go(p); await p.sees("orders have #1"); await A.pick(p); await p.sees("Order placed"); }) },
  { ...track, name: "track: a number nobody has", ...both(async (p, A) => { await p.type(A.input, "999"); await A.go(p); await p.sees("999"); }) },
  { ...track, name: "track: a recent order, then another", ...both(async (p, A) => { await A.recent(p); await p.sees("Order placed"); await A.again(p); await p.type(A.input, "120"); await A.go(p); await p.sees("#120"); await p.sees("Order placed"); }) },
  // "2" would open the picker (002 and P002 are both open), so the second order is 120: one order, Ready.
  // Self-check: another number is read in the new app. writes.mjs counts only writes and device values as "caught",
  // so on this read-only screen it shows the difference as EXTRA READ orders/092 and reports the self-check FAILED.
  { ...track, name: "self-check: another number is looked up", expect: "different",
    old: async (p) => { await p.type(O.input, "091"); await O.go(p); }, new: async (p) => { await p.type(N.input, "092"); await N.go(p); } },
];
