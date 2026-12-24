// P14-displays-s: the "duplicate records" bar (each job puts a second open record of one shoe at Marathon PE) and Display
// Records' Retire (seed.js already has a contradicted row at Hub 1). WRITTEN, NOT RUN.
const wall = { as: "super", size: "iphone", role: "display_registration" }, records = { as: "super", size: "iphone", role: "stock" };
const openWall = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.displays']"); };
const second = async (p) => { await p.evaluate(() => {
  const at = "settings/displayRows/marathon-pe", rows = window.__qa.get(at), pid = Object.keys(rows).sort()[0], r = Object.values(rows[pid])[0];
  const size = r.size === "10" ? "11" : "10";
  window.__qa.set(`${at}/${pid}/qa-second-row`, { ...r, rowId: "qa-second-row", size, sizeKey: size });
}); await p.wait(500); };
const oldRecords = async (p) => { await p.say("Display Records"); await p.wait(800); };
const newRecords = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.displays.records']"); await p.wait(800); };

export const jobs = [
  { ...wall, name: "displays: one shoe with two records in one shop, close the first",
    old: async (p) => { await second(p); await p.say("1 shoe with duplicate records"); await p.say("Not there — size"); await p.sees("No stock moved"); },
    new: async (p) => { await second(p); await openWall(p); await p.say("1 shoe with duplicate records"); await p.say("Not there — size"); await p.sees("No stock moved"); } },
  { ...records, name: "display records: Retire one that a shop contradicts",
    old: async (p) => { await oldRecords(p); await p.say("Retire"); await p.say("Confirm"); await p.wait(1500); },
    new: async (p) => { await newRecords(p); await p.tap("[data-act=retire]"); await p.say("Confirm"); await p.wait(1500); } },
  { ...records, name: "display records: Retire All",
    old: async (p) => { await oldRecords(p); await p.say("Retire all"); await p.say("Yes, retire them"); await p.sees("No stock moved"); },
    new: async (p) => { await newRecords(p); await p.tap("[data-act=retire-all]"); await p.say("Yes, retire them"); await p.sees("No stock moved"); } },
  // Planted: the new side closes the other record of the two.
  { ...wall, name: "self-check: the other record closed is caught", expect: "different",
    old: async (p) => { await second(p); await p.say("1 shoe with duplicate records"); await p.say("Not there — size"); await p.sees("No stock moved"); },
    new: async (p) => { await second(p); await openWall(p); await p.say("1 shoe with duplicate records"); await p.say("Not there — size", { n: 1 }); await p.sees("No stock moved"); } },
];
