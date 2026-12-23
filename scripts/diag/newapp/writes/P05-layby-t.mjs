// P05-layby, more jobs (S145T-TEST): a parcel received with the scanner, one received before, and fewer / reject / take back
// on the Concrete and Marathon asks. Every made-up ask has one size, so rejecting it turns the old button into "Reject all".
import { camera } from "./P01-shop-t.mjs";
const at = (hub, tab) => ({ as: "warehouse", role: "warehouse", size: "iphone", store: { warehouseHub: hub, "tabState:warehouse": tab } });
const layby = at("hub1", "layby"), concrete = at("hub1", "concrete"), hub3 = at("hub3", "marathon");
// The made-up asks of Hub 3 carry `from` but not the `dest` the list groups by: each gets its own, the same in both apps.
const asks = async (p) => { await p.evaluate((at) => { const m = window.__qa.get(at) || {}; window.__qa.set(at, Object.fromEntries(Object.entries(m).map(([k, x]) => [k, { ...x, dest: x.from }]))); }, "refill_engine/hub3Pull/open"); await p.wait(600); };
const O = {
  concrete: (p, n = 0) => p.tap('[data-testid=pine-designer] [style*="cursor: pointer"]', n), pull: (p) => p.tap('[data-testid=hub3-pull] [role=tabpanel] > div[style*="cursor: pointer"]'),
  hub2: (p) => p.tap("[data-testid=hub3-sub-hub2]"), fewer: (p) => p.tap("button[aria-label=fewer]"), reject: (p) => p.say("Reject"), back: (p) => p.say("Undo"), send: (p) => p.say("Send "), rejectAll: (p) => p.say("Reject all"),
};
const N = {
  concrete: (p, n = 0) => p.tap("[data-act=open-card]", n), pull: (p) => p.tap("[data-act=open-card]"),
  hub2: (p) => p.say("Hub 2", { in: ".nx-seg" }), fewer: (p) => p.tap('.nx-sheet [aria-label^="Less size"]'), reject: (p) => p.tap("[data-act=reject-size]"), back: (p) => p.tap(".nx-sheet [data-act=undo]"), send: (p) => p.tap("[data-act=send]"),
  rejectAll: async (p) => { await p.sees("Reject All"); await p.tap("[data-act=send]"); },
};
const both = (f) => ({ old: (p) => f(p, O), new: (p) => f(p, N) });

export const jobs = [
  { ...layby, name: "layby: receive a parcel with the scanner",
    old: async (p) => { await camera(p, "L-00054"); await p.say("Scan layby"); await p.wait(3000); await p.sees("L-00054 received"); },
    new: async (p) => { await camera(p, "L-00054"); await p.tap("[data-act=scan]"); await p.wait(3000); await p.sees("L-00054 received"); } },
  { ...layby, name: "layby: a parcel that was received before writes nothing", quiet: true,
    old: async (p) => { await p.type('input[placeholder^="…or type invoice"]', "L-00047"); await p.say("Receive"); await p.sees("already received"); },
    new: async (p) => { await p.type("[data-testid=layby-manual]", "L-00047"); await p.tap("[data-act=receive-typed]"); await p.sees("already received"); } },

  // The second ask is for 2 pairs and the hub has 4: one fewer still sends one.
  { ...concrete, name: "concrete: fewer than asked, then send", ...both(async (p, A) => { await A.concrete(p, 1); await A.fewer(p); await A.send(p); }) },
  { ...concrete, name: "concrete: a product rejected in full", ...both(async (p, A) => { await A.concrete(p); await A.reject(p); await A.rejectAll(p); }) },
  { ...concrete, name: "concrete: rejected, taken back, then sent", ...both(async (p, A) => { await A.concrete(p); await A.reject(p); await A.back(p); await A.send(p); }) },

  // Hub 2's oldest ask is for 2 pairs and Hub 3 has 2.
  { ...hub3, name: "marathon: fewer for Hub 2, then send", ...both(async (p, A) => { await asks(p); await A.hub2(p); await A.pull(p); await A.fewer(p); await A.send(p); }) },
  { ...hub3, name: "marathon: Hub 2's ask rejected in full", ...both(async (p, A) => { await asks(p); await A.hub2(p); await A.pull(p); await A.reject(p); await A.rejectAll(p); }) },

  { ...concrete, name: "self-check: all of them are sent instead of one fewer", expect: "different",
    old: async (p) => { await O.concrete(p, 1); await O.fewer(p); await O.send(p); }, new: async (p) => { await N.concrete(p, 1); await N.send(p); } },
];
