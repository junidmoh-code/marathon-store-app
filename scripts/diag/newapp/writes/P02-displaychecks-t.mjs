// P02-displaychecks, more jobs (S145T-TEST): the shop change, two more settings, a label photo, availability by code
// and by camera, the two closed lists of Today.
import { camera, photo } from "./P01-shop-t.mjs";
// "grants" (display_checks and display_manager, home shop Marathon PE), as in P02-displaychecks.mjs: for the owner the new
// app also starts the Order screen's engine, and its display-slot repair would hide what this package writes.
const dc = { as: "grants", role: "display_checks", size: "iphone" };
const LABEL = photo("style-code", [226, 230, 214]);
const N = {
  check: (p) => p.tap("[data-check] [data-act=check]"),
  settings: (p) => p.tap("[data-to='shop.checks.settings']"),
  availability: (p) => p.say("Availability", { in: ".nx-seg" }),
  shop: (p, name) => p.say(name, { in: "[data-testid=dc-shops]" }),
};
const SEARCH = 'input[placeholder^="Search a name"]';

/** Replaces what is in the n-th box: a tap, all of it selected (three clicks do not do that on a phone's page), then the keys. The box must hold the new text. */
const fill = async (p, css, n, text) => {
  const h = (await p.$$(css))[n]; if (!h) throw new Error(`no ${css} number ${n + 1}`);
  await h.evaluate((e) => e.scrollIntoView({ block: "center" })); await p.wait(300); await h.click(); await p.wait(150); await h.evaluate((e) => e.select()); await p.keyboard.type(text); await p.settle();
  const v = await h.evaluate((e) => e.value).catch(() => text); if (v !== text) throw new Error(`the box holds ${v}, not ${text}`);
};
/** The close time, typed with the keys (focused, not clicked: a click opens the phone's own clock). */
const closeTime = async (p) => {
  await p.focus("input[type=time]"); await p.keyboard.type("0730PM"); await p.settle();
  const v = await p.$eval("input[type=time]", (e) => e.value); if (!v || v === "18:00") throw new Error(`the close time did not change (${v})`);
};
const engineOld = async (p, repeat) => { await p.say("Settings"); await fill(p, "input[type=number]", 1, repeat); await closeTime(p); await p.say("Save"); await p.sees("Saved."); };
const engineNew = async (p, repeat) => { await N.settings(p); await fill(p, "[data-testid=dc-repeat]", 0, repeat); await closeTime(p); await p.tap("[data-act=save-config]"); await p.sees("Saved."); };
const label = async (p) => {
  const h = await p.$("input[type=file][capture=environment]"); if (!h) throw new Error("no photo box in the style code form");
  await h.uploadFile(LABEL); await p.wait(1200); await p.sees("Label photo added");
};

export const jobs = [
  // Display Checks opened by itself must not start the Order screen's engine, whose display-slot repair would write (S145-REDESIGN, 2f2e9fd3).
  { ...dc, as: "super", name: "the owner opens Display Checks by itself: nothing is written", quiet: true, wait: 6000,
    old: (p) => p.sees("Display"), new: (p) => p.sees("Display") },
  // The owner has no shop of their own, so the change is made at once; it is written down (who, from, to).
  { ...dc, as: "super", name: "another shop is chosen by the owner",
    old: (p) => p.tap("[data-testid=dc-store-trophy]"), new: (p) => N.shop(p, "Trophy") },
  // Somebody whose own shop is Marathon PE is asked first, and goes back home without a question.
  { ...dc, as: "grants", name: "another shop, asked first, then back to the own shop",
    old: async (p) => { await p.tap("[data-testid=dc-store-trophy]"); await p.tap("[data-testid=store-switch-confirm]"); await p.tap("[data-testid=dc-store-marathon-pe]"); },
    new: async (p) => { await N.shop(p, "Trophy"); await p.tap("[data-testid=store-switch-confirm]"); await N.shop(p, "Marathon PE"); } },

  { ...dc, name: "settings: repeat window and close time, saved", old: (p) => engineOld(p, "90"), new: (p) => engineNew(p, "90") },
  { ...dc, name: "add a style code with a photo of the label",
    old: async (p) => { await p.say("Check Display"); await p.say("+ ADD STYLE CODE"); await label(p); await p.type('input[placeholder="CT8527-016"]', "CT8527-016"); await p.say("Save style code"); },
    new: async (p) => { await N.check(p); await p.tap("[data-act=add-style-code]"); await label(p); await p.type("[data-testid=style-code]", "CT8527-016"); await p.tap("[data-act=save-style-code]"); } },

  { ...dc, name: "availability: a keyed barcode finds the product", quiet: true,
    old: async (p) => { await p.say("Availability"); await p.type(SEARCH, "00020024"); await p.wait(800); await p.sees("Northpeak Box Logo Tee Forest"); await p.say("▸ OTHER STORES"); await p.wait(800); },
    new: async (p) => { await N.availability(p); await p.type("[data-testid=dc-search]", "00020024"); await p.wait(800); await p.sees("Northpeak Box Logo Tee Forest"); await p.tap("[data-act=other-stores]"); await p.wait(800); } },
  { ...dc, name: "availability: a barcode nobody has", quiet: true,
    old: async (p) => { await p.say("Availability"); await p.type(SEARCH, "99999999"); await p.wait(800); await p.sees("Nothing matched 99999999"); },
    new: async (p) => { await N.availability(p); await p.type("[data-testid=dc-search]", "99999999"); await p.wait(800); await p.sees("Nothing matched 99999999"); } },
  { ...dc, name: "availability: the camera reads a barcode", quiet: true,
    old: async (p) => { await camera(p, "00020024"); await p.say("Availability"); await p.tap('button[aria-label="Scan barcode"]'); await p.wait(3000); await p.say("▸ OTHER STORES"); await p.wait(800); },
    new: async (p) => { await camera(p, "00020024"); await N.availability(p); await p.tap("[data-act=scan]"); await p.wait(3000); await p.tap("[data-act=other-stores]"); await p.wait(800); } },
  { ...dc, name: "today: waiting on stock and completed are opened", quiet: true,
    old: async (p) => { await p.say("WAITING ON STOCK"); await p.sees("Kairo Leather Belt Brown"); await p.say("COMPLETED"); await p.sees("Maison Lune Night Bloom 100ml"); },
    new: async (p) => { await p.say("Waiting on Stock"); await p.sees("Kairo Leather Belt Brown"); await p.say("Completed"); await p.sees("Maison Lune Night Bloom 100ml"); } },

  { ...dc, name: "self-check: another repeat window is caught", expect: "different", old: (p) => engineOld(p, "90"), new: (p) => engineNew(p, "95") },
];
