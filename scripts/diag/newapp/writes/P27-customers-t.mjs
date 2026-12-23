// P27-customers-t: the jobs P27-customers.mjs does not have. The sends reach the fakes only (sendBroadcast, storage). NOT RUN by the writer.
// PHOTO is one small made-up PNG of one colour, written to the system's temporary folder; the other -t files use it too.
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import zlib from "node:zlib";
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const td = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(td)); return Buffer.concat([len, td, sum]); };
const png = (rgb, w = 64, h = 48) => {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.from([0, ...Array.from({ length: w }, () => rgb).flat()]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nx-t-"));
const photo = (name, rgb) => { const f = path.join(dir, `${name}.png`); fs.writeFileSync(f, png(rgb)); return f; };
export const PHOTO = photo("qa-one", [210, 220, 230]), PHOTO2 = photo("qa-two", [230, 200, 190]);
/** Give files to the box behind an upload button (the phone's own picker cannot be driven). */
export const give = async (p, css, ...files) => {
  let h = null; for (let i = 0; i < 20 && !(h = await p.$(css)); i++) await p.wait(250);
  if (!h) throw new Error(`no ${css} on the screen`); await h.uploadFile(...files); await p.wait(2500); await p.settle();
};

const you = (p) => p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]");
const seg = async (p, words) => { await you(p); await p.tap("[data-to='you.customers']"); await p.say(words, { in: ".nx-seg" }); };
const broadcast = async (p) => { if (await p.at("Group Broadcast")) return; await you(p); await p.tap("[data-to='you.broadcast']"); };
const cust = (tab) => ({ as: "super", size: "iphone", role: "customers_db", store: { "tabState:customers": tab } });
const groups = { as: "super", size: "iphone", role: "broadcast_groups" };
const OLD_TOGGLE = 'label > div[style*="999px"]', OLD_CAPTION = 'textarea[placeholder="Write your broadcast message…"]', NEW_CAPTION = "[data-testid=group-broadcast] textarea";
const OLD_SEARCH = 'input[placeholder="Search by name or phone…"]', MEDIA = "input[type=file][multiple]";
const OLD_REFRESH = 'button:has(polyline[points="23 4 23 10 17 10"])';

export const jobs = [
  // ── writes ──
  { ...cust("list"), name: "customers: search, then switch the one found",
    old: async (p) => { await p.type(OLD_SEARCH, "Lerato"); await p.tap(OLD_TOGGLE); },
    new: async (p) => { await seg(p, "List"); await p.type(".nx-search input", "Lerato"); await p.tap("[data-customer] [role=switch]"); } },
  { ...cust("list"), name: "customers: marketing off and on again",
    old: async (p) => { await p.tap(OLD_TOGGLE); await p.wait(600); await p.tap(OLD_TOGGLE); },
    new: async (p) => { await seg(p, "List"); await p.tap("[data-customer] [role=switch]"); await p.wait(600); await p.tap("[data-customer] [role=switch]"); } },
  { ...groups, name: "group broadcast: two groups, a caption, confirm (fake sendBroadcast)",
    old: async (p) => { await p.say("VIP customers"); await p.say("Staff announcements"); await p.type(OLD_CAPTION, "Made-up caption for two"); await p.say("Send Broadcast"); await p.say("Confirm & Send"); },
    new: async (p) => { await broadcast(p); await p.tap("[data-group=g0]"); await p.tap("[data-group=g2]"); await p.type(NEW_CAPTION, "Made-up caption for two"); await p.tap("[data-act=open-send]"); await p.tap("[data-act=confirm-send]"); } },
  { ...groups, name: "group broadcast: a picture and a caption, confirm (fake storage and sendBroadcast)",
    old: async (p) => { await p.say("Sneaker drop list"); await give(p, MEDIA, PHOTO); await p.type(OLD_CAPTION, "Made-up picture"); await p.say("Send Broadcast"); await p.say("Confirm & Send"); },
    new: async (p) => { await broadcast(p); await p.tap("[data-group=g1]"); await give(p, MEDIA, PHOTO); await p.type(NEW_CAPTION, "Made-up picture"); await p.tap("[data-act=open-send]"); await p.tap("[data-act=confirm-send]"); } },

  // ── reads only ──
  { ...cust("insights"), size: "desktop", quiet: true, name: "customers: computer, the list",
    old: (p) => p.say("Customer List"), new: (p) => seg(p, "List") },
  { ...cust("insights"), quiet: true, name: "customers: all three parts, one after the other",
    old: async (p) => { await p.say("Customer List"); await p.say("Broadcast"); await p.say("Insights"); await p.sees("Most orders"); },
    new: async (p) => { await seg(p, "List"); await p.say("Broadcast", { in: ".nx-seg" }); await p.say("Insights", { in: ".nx-seg" }); await p.sees("Most orders"); } },
  // The old card is closed again with its ×, which is only there while it is open: so it did open.
  { ...cust("insights"), quiet: true, name: "customers: one customer opened, orders and returns",
    old: async (p) => { await p.sees("Most orders"); await p.say("›"); await p.say("×"); },
    new: async (p) => { await seg(p, "Insights"); await p.tap("[data-act=drill]"); await p.tap("[data-testid=customer-detail]"); } },
  { ...groups, quiet: true, name: "group broadcast: refresh the groups (getBroadcastGroups again)",
    old: async (p) => { await p.sees("VIP customers"); await p.tap(OLD_REFRESH); await p.sees("VIP customers"); },
    new: async (p) => { await broadcast(p); await p.sees("VIP customers"); await p.tap("[data-act=refresh-groups]"); await p.sees("VIP customers"); } },
  { ...groups, quiet: true, name: "group broadcast: cancelled at the question, nothing sent",
    old: async (p) => { await p.say("VIP customers"); await p.type(OLD_CAPTION, "Made-up caption"); await p.say("Send Broadcast"); await p.say("Cancel"); },
    new: async (p) => { await broadcast(p); await p.tap("[data-group=g0]"); await p.type(NEW_CAPTION, "Made-up caption"); await p.tap("[data-act=open-send]"); await p.tap("[data-act=cancel-send]"); } },

  // Self-check: another group in the new app. It must be caught.
  { ...groups, name: "self-check: another group is caught", expect: "different",
    old: async (p) => { await p.say("VIP customers"); await p.type(OLD_CAPTION, "Made-up caption"); await p.say("Send Broadcast"); await p.say("Confirm & Send"); },
    new: async (p) => { await broadcast(p); await p.tap("[data-group=g1]"); await p.type(NEW_CAPTION, "Made-up caption"); await p.tap("[data-act=open-send]"); await p.tap("[data-act=confirm-send]"); } },
];
