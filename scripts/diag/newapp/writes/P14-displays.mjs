// P14-displays: Display Registration (the wall walk), its Labels page, Display Records (src/next/packages/P14-displays.js).
// Seed (scripts/diag/signal-studio/seed.js): Marathon PE has a display row for the first 14 shoes, Trophy for shoes 4-17,
// so "Kairo Ridge Boot Tan" (shoe 18) has no record on the Marathon wall, and "Velo Airstride 90 Sail Orange" has one.
// NOT YET RUN: written while the slice was not up (see the hand-in).
const MISSING = "Ridge Boot Tan", ONREC = "Airstride 90 Sail Orange";
const wall = { as: "super", size: "iphone", role: "display_registration" };
const openWall = async (p) => { await p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]"); await p.tap("[data-to='stock.displays']"); };
const findNew = async (p, words) => { await openWall(p); await p.type("[data-testid=wall-search]", words); await p.wait(400); };
const findOld = async (p, words) => { await p.type('input[placeholder="Search a shoe or barcode…"]', words); await p.wait(400); };
const pickNew = async (p, size, button = "[data-act=confirm]") => { await p.tap(`.nx-sz[data-size="${size}"]`); await p.tap(button); };

export const jobs = [
  { ...wall, name: "displays: a shoe is on the wall, register its size",
    old: async (p) => { await findOld(p, MISSING); await p.say("On the wall"); await p.say("9"); await p.say("Register — size 9"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, MISSING); await p.tap("[data-wall-row] [data-act=on-wall]"); await pickNew(p, "9"); await p.sees("No stock moved"); } },
  { ...wall, name: "displays: register its size and print the label",
    old: async (p) => { await findOld(p, MISSING); await p.say("On the wall"); await p.say("9"); await p.say("Confirm + print label"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, MISSING); await p.tap("[data-wall-row] [data-act=on-wall]"); await pickNew(p, "9", "[data-act=confirm-print]"); await p.sees("No stock moved"); } },
  { ...wall, name: "displays: not on the wall, raise a display request",
    old: async (p) => { await findOld(p, MISSING); await p.say("Not on the wall"); await p.sees("display requested"); },
    new: async (p) => { await findNew(p, MISSING); await p.tap("[data-wall-row] [data-act=not-on-wall]"); await p.sees("display requested"); } },
  { ...wall, name: "displays: a record has a different size",
    old: async (p) => { await findOld(p, ONREC); await p.say("Different size"); await p.say("8"); await p.say("Register — size 8"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, ONREC); await p.tap("[data-wall-record] [data-act=different-size]"); await pickNew(p, "8"); await p.sees("No stock moved"); } },
  { ...wall, name: "displays: a different size, and print the label",
    old: async (p) => { await findOld(p, ONREC); await p.say("Different size"); await p.say("8"); await p.say("Confirm + print label"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, ONREC); await p.tap("[data-wall-record] [data-act=different-size]"); await pickNew(p, "8", "[data-act=confirm-print]"); await p.sees("No stock moved"); } },
  { ...wall, name: "displays: not on the wall any more",
    old: async (p) => { await findOld(p, ONREC); await p.say("Not on the wall any more"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, ONREC); await p.tap("[data-wall-record] [data-act=close-row]"); await p.sees("No stock moved"); } },
  { ...wall, name: "displays: print the label of a shoe on the wall",
    old: async (p) => { await findOld(p, MISSING); await p.say("Print label"); await p.say("9"); await p.say("Print label — size 9"); await p.wait(1500); },
    new: async (p) => { await findNew(p, MISSING); await p.tap("[data-wall-row] [data-act=print]"); await pickNew(p, "9"); await p.wait(1500); } },
  { ...wall, name: "displays: open the wall and look, nothing written", quiet: true,
    old: (p) => p.settle(), new: async (p) => { await openWall(p); await p.settle(); } },
  { ...wall, name: "display labels: queue two labels and print them",
    old: async (p) => { await p.say("Labels"); await p.type('input[placeholder="Search a product by name…"]', ONREC); await p.say(`Velo ${ONREC}`); await p.say(`Velo ${ONREC}`); await p.say("Print 2 labels"); await p.wait(1500); },
    new: async (p) => { await openWall(p); await p.tap("[data-act=labels]"); await p.type("[data-testid=labels-search]", ONREC); await p.tap("[data-label-product] [data-act=add]"); await p.tap("[data-label-product] [data-act=add]"); await p.tap("[data-act=print-batch]"); await p.wait(1500); } },
  // Display Records is a Stock console tab for admins. The seed has no hub display register (settings/hubSneakerCount),
  // so there is nothing to retire on it: this job compares the reads only. The lead: a register in the seed makes a retire job possible.
  { as: "super", size: "iphone", role: "stock", name: "display records: open, reads only", quiet: true,
    old: async (p) => { await p.say("Display Records"); await p.settle(); },
    new: async (p) => { await openWall(p); await p.tap("[aria-haspopup=menu]"); await p.say("Display Records"); await p.settle(); } },

  // Retire jobs: need S145M-MERGE's Hub 1 display register (one record to retire). Until that seed is on redesign/newapp they STOP.
  { as: "super", size: "iphone", role: "stock", name: "display records: retire one contradicted record",
    old: async (p) => { await p.say("Display Records"); await p.settle(); await p.say("Retire"); await p.say("Confirm"); await p.wait(1500); },
    new: async (p) => { await openWall(p); await p.tap("[aria-haspopup=menu]"); await p.say("Display Records"); await p.settle(); await p.tap("[data-act=retire]"); await p.say("Confirm"); await p.wait(1500); } },
  { as: "super", size: "iphone", role: "stock", name: "display records: retire all contradicted records",
    old: async (p) => { await p.say("Display Records"); await p.settle(); await p.tap("xpath/.//button[starts-with(normalize-space(.), 'Retire all')]"); await p.say("Yes, retire them"); await p.wait(1500); },
    new: async (p) => { await openWall(p); await p.tap("[aria-haspopup=menu]"); await p.say("Display Records"); await p.settle(); await p.tap("[data-act=retire-all]"); await p.say("Yes, retire them"); await p.wait(1500); } },

  { ...wall, name: "self-check: another size is registered", expect: "different",
    old: async (p) => { await findOld(p, MISSING); await p.say("On the wall"); await p.say("9"); await p.say("Register — size 9"); await p.sees("No stock moved"); },
    new: async (p) => { await findNew(p, MISSING); await p.tap("[data-wall-row] [data-act=on-wall]"); await pickNew(p, "8"); await p.sees("No stock moved"); } },
];
