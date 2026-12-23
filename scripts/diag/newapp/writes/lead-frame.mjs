// newapp/lead-frame: the question before switching shop, and going back to one's own shop.
// The Bluetooth note (btSend) cannot be run here: the made-up browser has no Bluetooth and no paired till.
const shop = { as: "assistant", role: "assistant", size: "iphone" };
const ask = { old: async (p) => { await p.say("Trophy"); }, new: async (p) => { await p.tap("button.nx-context"); await p.say("Trophy"); } };
export const jobs = [
  { ...shop, name: "switchStore: yes", old: async (p) => { await ask.old(p); await p.say("Yes, switch to TROPHY"); }, new: async (p) => { await ask.new(p); await p.tap("[data-act=switch-yes]"); await p.sees("Working in TROPHY"); } },
  { ...shop, name: "switchStore: cancel writes nothing", quiet: true, old: async (p) => { await ask.old(p); await p.tap("[data-testid=store-switch-cancel]"); }, new: async (p) => { await ask.new(p); await p.tap("[data-act=switch-no]"); } },
  { ...shop, name: "backHome: from the strip at the top",
    old: async (p) => { await ask.old(p); await p.say("Yes, switch to TROPHY"); await p.tap("[data-testid=store-back-home]"); },
    new: async (p) => { await ask.new(p); await p.tap("[data-act=switch-yes]"); await p.tap("[data-act=back-home]"); } },
];
