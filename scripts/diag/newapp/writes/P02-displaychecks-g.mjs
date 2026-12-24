// P02-displaychecks, the missing jobs (S145T-TEST 3e): the two Cancels of the check sheet (C247, C251) and Enter in
// Availability (C243). "grants" (display_checks and display_manager, home shop Marathon PE), as in P02-displaychecks.mjs:
// for the owner the new app also starts the Order screen's engine, whose display-slot repair would hide this package's writes.
const dc = { as: "grants", role: "display_checks", size: "iphone" };
const N = {
  check: (p) => p.tap("[data-check] [data-act=check]"),
  availability: (p) => p.say("Availability", { in: ".nx-seg" }),
};
const SEARCH = 'input[placeholder^="Search a name"]';
const NAME = "Northpeak Box Logo Tee Forest";

/** Old: the style code form opened, a code typed, then CANCEL; the closed form must be back. */
const codeCancelOld = async (p) => { await p.say("Check Display"); await p.say("+ ADD STYLE CODE"); await p.type('input[placeholder="CT8527-016"]', "CT8527-016"); await p.say("CANCEL"); await p.sees("+ ADD STYLE CODE"); };
const codeCancelNew = async (p) => { await N.check(p); await p.tap("[data-act=add-style-code]"); await p.type("[data-testid=style-code]", "CT8527-016"); await p.say("Cancel", { in: "[data-testid=dc-sheet]" }); await p.sees("Add Style Code (Optional)"); };

export const jobs = [
  // Cancel writes nothing and closes the sheet: the card must be tappable again (a sheet still over it would STOP the job), and the
  // display confirmed afterwards is the only write.
  { ...dc, name: "check sheet: Cancel, then open again and confirm",
    old: async (p) => { await p.say("Check Display"); await p.sees("Display Confirmed"); await p.say("Cancel"); await p.wait(800); await p.say("Check Display"); await p.say("Display Confirmed"); },
    new: async (p) => { await N.check(p); await p.sees("Display Confirmed"); await p.say("Cancel", { in: ".nx-sheet__f" }); await p.wait(800); await N.check(p); await p.tap("[data-act=confirmed]"); } },
  // A typed style code that is cancelled is not queued: only the display confirmed is written.
  { ...dc, name: "style code: Cancel, then Display Confirmed",
    old: async (p) => { await codeCancelOld(p); await p.say("Display Confirmed"); },
    new: async (p) => { await codeCancelNew(p); await p.tap("[data-act=confirmed]"); } },
  // Enter in the search box picks the first match (no tap on a row); the other stores are then read.
  { ...dc, name: "availability: Enter picks the first match", quiet: true,
    old: async (p) => { await p.say("Availability"); await p.type(SEARCH, NAME); await p.wait(800); await p.keyboard.press("Enter"); await p.wait(800); await p.say("▸ OTHER STORES"); await p.wait(800); },
    new: async (p) => { await N.availability(p); await p.type("[data-testid=dc-search]", NAME); await p.wait(800); await p.keyboard.press("Enter"); await p.wait(800); await p.tap("[data-act=other-stores]"); await p.wait(800); } },

  // Planted: the new side saves the style code it should have cancelled.
  { ...dc, name: "self-check: a saved style code instead of a cancelled one is caught", expect: "different",
    old: async (p) => { await codeCancelOld(p); await p.say("Display Confirmed"); },
    new: async (p) => { await N.check(p); await p.tap("[data-act=add-style-code]"); await p.type("[data-testid=style-code]", "CT8527-016"); await p.tap("[data-act=save-style-code]"); await p.wait(800); await p.tap("[data-act=confirmed]"); } },
];
