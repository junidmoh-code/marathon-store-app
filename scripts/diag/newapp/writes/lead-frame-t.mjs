// Planted errors for changing shop and going back home (S145T-TEST, asked for by S145M-MERGE): writes/lead-frame.mjs has ten jobs and none of them must fail.
// The first job is an ordinary one: it presses both keys here, so that the two planted errors count for them.
const shop = { as: "assistant", role: "assistant", size: "iphone" };
const old = async (p, to) => { await p.say(to); await p.tap("[data-testid=store-switch-confirm]"); await p.sees(`Working in ${to.toUpperCase()}`); };
const now = async (p, to) => { await p.tap("button.nx-context"); await p.say(to); await p.tap("[data-act=switch-yes]"); await p.sees(`Working in ${to.toUpperCase()}`); };
export const jobs = [
  { ...shop, name: "switchStore and backHome: to Pine and home again",
    old: async (p) => { await old(p, "Pine"); await p.tap("[data-testid=store-back-home]"); }, new: async (p) => { await now(p, "Pine"); await p.tap("[data-act=back-home]"); } },
  { ...shop, name: "self-check switchStore: another shop than today's is caught", expect: "different", old: (p) => old(p, "Trophy"), new: (p) => now(p, "Pine") },
  { ...shop, name: "self-check backHome: staying away when today goes home is caught", expect: "different",
    old: async (p) => { await old(p, "Trophy"); await p.tap("[data-testid=store-back-home]"); }, new: (p) => now(p, "Trophy") },
];
