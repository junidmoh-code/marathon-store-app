// slice-hubs-g (S145T-TEST 3e, slice): the hub picker (A070), which no other job reaches. Made-up data only.
export const jobs = [
  // A070: no hub kept on this device. Today: "Select your hub", Hub 1. New: the Orders home lists the hubs, Hub 1. warehouseHub is compared.
  { as: "warehouse", role: "warehouse", size: "iphone", name: "pick a hub: Hub 1, kept on this device",
    old: async (p) => { await p.sees("Select your hub"); await p.say("Hub 1"); await p.sees("Mark as Sent"); },
    new: async (p) => { await p.say("Hub 1"); await p.sees("Mark as Sent"); } },
  { as: "warehouse", role: "warehouse", size: "iphone", name: "self-check: another hub is picked", expect: "different",
    old: async (p) => { await p.say("Hub 1"); await p.sees("Mark as Sent"); },
    new: async (p) => { await p.say("Hub 2"); await p.wait(1500); } },
];
