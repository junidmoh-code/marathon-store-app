// P27-customers-s: the broadcast service is out of reach once (qa.more groups-down, send-down): Try Again, and Retry of a send.
// Every send reaches the fake only. NOT RUN by the writer.
const groups = (more) => ({ as: "super", size: "iphone", role: "broadcast_groups", store: { "qa.more": more } });
const open = async (p) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap("[data-to='you.broadcast']"); };
const DOWN = "Broadcast service unreachable.", OLD_TEXT = 'textarea[placeholder="Write your broadcast message…"]', NEW_TEXT = "[data-testid=group-broadcast] textarea";
const oldSend = async (p) => { await p.say("VIP customers"); await p.type(OLD_TEXT, "Made-up caption"); await p.say("Send Broadcast"); await p.say("Confirm & Send"); await p.sees(DOWN); };
const newSend = async (p) => { await open(p); await p.tap("[data-group=g0]"); await p.type(NEW_TEXT, "Made-up caption"); await p.tap("[data-act=open-send]"); await p.tap("[data-act=confirm-send]"); await p.sees(DOWN); };

export const jobs = [
  { ...groups("groups-down"), quiet: true, name: "group broadcast: the groups do not load, Try Again",
    old: async (p) => { await p.sees(DOWN); await p.say("Retry"); await p.sees("VIP customers"); },
    new: async (p) => { await open(p); await p.sees(DOWN); await p.tap("[data-act=retry-groups]"); await p.sees("VIP customers"); } },
  { ...groups("send-down"), name: "group broadcast: a refused send, then Retry (fake sendBroadcast)",
    old: async (p) => { await oldSend(p); await p.say("Retry"); }, new: async (p) => { await newSend(p); await p.tap("[data-act=confirm-send]"); } },
  { ...groups("send-down"), name: "self-check: a refused send that is not tried again is caught", expect: "different",
    old: async (p) => { await oldSend(p); await p.say("Retry"); }, new: async (p) => { await newSend(p); await p.tap("[data-act=cancel-send]"); } },
];
