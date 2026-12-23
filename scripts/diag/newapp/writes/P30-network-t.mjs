// P30-network-t: the jobs P30-network.mjs does not have. Made-up data only; the TVs themselves are not touched. NOT RUN by the writer.
import { PHOTO, PHOTO2, give } from "./P27-customers-t.mjs";
const owner = { as: "super", size: "iphone" };
const online = { ...owner, hash: "#admin/online-orders" }, network = { ...owner, hash: "#admin/network" }, shipping = { ...owner, hash: "#admin/shipping" }, mirror = { ...owner, hash: "#admin/mirror" };
const tv = { ...owner, role: "tv_ad" };
/** Replace what is in a box: tap it, choose all of it, type. (The old boxes are left-aligned and the new ones right-aligned: a tap puts the caret at another end.) */
const fill = async (p, css, text) => { await p.tap(css); await p.evaluate(() => document.activeElement.select()); await p.keyboard.type(text, { delay: 15 }); await p.settle(); };
const leave = async (p) => { await p.keyboard.press("Tab"); await p.settle(); };
const alert = (p, words) => p.say(words, { in: "#nx-alerts" });
/** Shipping: the same boxes by the same names (aria-label in the old card, data-act in the new), then Save. */
const ship = (name, boxes) => ({ ...shipping, name: `shipping: ${name}, saved`,
  old: async (p) => { for (const [k, v] of boxes) await fill(p, `[aria-label="${k}"]`, v); await p.say("Save"); },
  new: async (p) => { for (const [k, v] of boxes) await fill(p, `[data-act="${k}"]`, v); await p.tap("[data-act=save-shipping]"); } });
// "Measured" ticks in the order both cards draw them: ten kinds of item, the sneaker box, the flat bag, six boxes, then (after
// the drop box's own switch) the lockers. The old card's first tick is "Book real shipments" and its twentieth the drop box.
const tick = (name, oldN, newN) => ({ ...shipping, name: `shipping: ${name}, saved`,
  old: async (p) => { await p.tap("input[type=checkbox]", oldN); await p.say("Save"); },
  new: async (p) => { await p.tap("[role=switch][aria-label=Measured]", newN); await p.tap("[data-act=save-shipping]"); } });
const both = (base, name, f) => ({ ...base, name, old: f, new: f });
const AD_FILE = 'input[type=file][accept="image/*,video/*"]', BG_FILE = 'input[type=file][multiple]', PROMO_FILE = 'input[type=file][accept="image/*"]:not([multiple])';

export const jobs = [
  // ── orders.online ──
  { ...online, name: "website orders: the switch off, then on again",
    old: async (p) => { await p.tap('[aria-label="Toggle online orders"]'); await p.say("Turn off"); await p.wait(800); await p.tap('[aria-label="Toggle online orders"]'); await p.say("Turn on"); },
    new: async (p) => { await p.tap('[role=switch][aria-label="Toggle online orders"]'); await alert(p, "Turn Off"); await p.wait(800); await p.tap('[role=switch][aria-label="Toggle online orders"]'); await alert(p, "Turn On"); } },
  { ...online, quiet: true, name: "website orders: every question cancelled, nothing written",
    old: async (p) => { await p.tap('[aria-label="Toggle online orders"]'); await p.say("Cancel"); await p.say("Rung by hand at a till"); await p.say("Cancel"); },
    new: async (p) => { await p.tap('[role=switch][aria-label="Toggle online orders"]'); await alert(p, "Cancel"); await p.tap("[data-act=rung-by-hand]"); await alert(p, "Cancel"); } },

  // ── you.network (in both apps: Marathon PE, Trophy, Hub 1, Hub 2, Marathon Pine, Concrete, Hub 3) ──
  { ...network, name: "network: Concrete's recycler till",
    old: (p) => p.tap('[data-pos="recyclerTill"] button', 1), new: (p) => p.tap("[data-act=recycler]", 1) },
  { ...network, name: "network: cashiers at Concrete may edit a price",
    old: (p) => p.tap('[data-pos="cashierPriceEdit"] button', 0), new: (p) => p.tap('[role=switch][aria-label^="Cashiers may edit"]') },
  { ...network, name: "network: credit in its own section, then in any store again",
    old: async (p) => { await p.say("Its own section only"); await p.wait(800); await p.say("Any store"); },
    new: async (p) => { await p.say("Its own section only"); await p.wait(800); await p.say("Any store"); } },
  { ...network, name: "network: auto-refill off for Marathon PE",
    old: async (p) => { await p.tap('[aria-label="Auto-refill for Marathon PE"] button', 0); await p.say("Yes, change it"); },
    new: async (p) => { await p.tap('[aria-label="Auto-refill for Marathon PE"] button', 0); await alert(p, "Yes, Change It"); } },
  { ...network, name: "network: auto-refill everything for Concrete",
    old: async (p) => { await p.tap('[aria-label="Auto-refill for Concrete"] button', 2); await p.say("Yes, change it"); },
    new: async (p) => { await p.tap('[aria-label="Auto-refill for Concrete"] button', 2); await alert(p, "Yes, Change It"); } },
  { ...network, name: "network: Solve flipped for Concrete",
    old: async (p) => { await p.tap('[aria-label="Solve for Concrete"]'); await p.say("Yes, change it"); },
    new: async (p) => { await p.tap('[role=switch][aria-label="Solve"]', 5); await alert(p, "Yes, Change It"); } },
  { ...network, name: "network: rename the second division",
    old: async (p) => { await p.tap('[aria-label^="Rename"]', 1); await fill(p, '[aria-label^="Name of division"]', "Made-up Division"); await p.say("Save"); },
    new: async (p) => { await p.tap("[data-act=rename]", 1); await fill(p, '[aria-label^="Name of division"]', "Made-up Division"); await p.tap("[data-act=save-name]"); } },

  // ── you.shipping ──
  ship("an item's size, weight and flat height", [["Tracksuit set length cm", "36"], ["Tracksuit set kg", "2"], ["Tracksuit set flat cm", "6"]]),
  ship("a weight band", [["Sneaker (adult, boxed) band 1 size", "7"], ["Sneaker (adult, boxed) band 1 kg", "2"]]),
  ship("the sneaker box and the flat bag", [["shoebox length cm", "35"], ["shoebox fill budget kg", "2"], ["flat bag width cm", "35"], ["flat bag max height cm", "19"]]),
  ship("a box's own fields", [["box 1 label", "Made-up mailer"], ["box FLAT height cm", "9"], ["box FLAT empty kg", "1"]]),
  // The code last: the new and old names of the box's other fields follow its code.
  ship("a box's code", [["box 1 code", "THIN"]]),
  ship("a locker", [["locker S max kg", "6"], ["locker S height cm", "9"], ["locker S service", "TEST - ECO"]]),
  ship("the volumetric divisors", [["volumetric divisor", "5000"], ["divisor ECO", "5000"]]),
  ship("the door service and the one never booked", [["door service", "TEST"], ["excluded services", "SDX"]]),
  ship("where it is collected and who is called", [["collection city", "Testville"], ["collection contact name", "Test Person"], ["collection contact mobile", "0000000000"], ["collection contact email", "test@example.invalid"]]),
  tick("the first item unmeasured", 1, 0),
  tick("a box measured", 13, 12),
  tick("a locker measured", 20, 18),
  { ...shipping, name: "shipping: a box removed, saved",
    old: async (p) => { await p.say("Remove"); await p.say("Save"); }, new: async (p) => { await p.tap("[data-act=remove-box]"); await p.tap("[data-act=save-shipping]"); } },
  { ...shipping, name: "shipping: the drop box switched, saved",
    old: async (p) => { await p.tap('[aria-label="drop box enabled"]'); await p.say("Save"); },
    new: async (p) => { await p.tap('[role=switch][aria-label="Use a locker when the parcel fits one"]'); await p.tap("[data-act=save-shipping]"); } },

  // ── you.mirror ──
  { ...mirror, name: "offline copies: allow a stopped device again",
    old: async (p) => { await p.say("Stop this device mirroring"); await p.wait(800); await p.say("Allow this device to mirror again"); },
    new: async (p) => { await p.tap("[data-act=device-off]"); await p.wait(800); await p.say("Allow This Device to Mirror Again"); } },
  { ...mirror, name: "offline copies: release a quarantined device",
    old: async (p) => { await p.say("Quarantine this device"); await p.wait(800); await p.say("Release this device"); },
    new: async (p) => { await p.tap("[data-act=quarantine]"); await p.wait(800); await p.say("Release This Device"); } },
  { ...mirror, quiet: true, name: "offline copies: the fleet question cancelled",
    old: async (p) => { await p.say("Turn the mirror OFF for every device"); await p.say("Cancel"); },
    new: async (p) => { await p.tap("[data-act=fleet-switch]"); await alert(p, "Cancel"); } },

  // ── you.screens: the ad ──
  { ...tv, name: "tv: remove the ad, asked first",
    old: async (p) => { await p.say("Remove ad"); await p.say("Tap again to confirm"); },
    new: async (p) => { await p.tap("[data-act=remove-ad]"); await alert(p, "Remove"); } },
  { ...tv, name: "tv: the ad for 1 minute 20 seconds",
    old: async (p) => { await fill(p, '[aria-label="Duration minutes"]', "1"); await fill(p, '[aria-label="Duration seconds"]', "20"); await leave(p); },
    new: async (p) => { await fill(p, "[data-act=duration-min]", "1"); await fill(p, "[data-act=duration-sec]", "20"); await leave(p); } },
  { ...tv, name: "tv: the ad every 5 minutes and 45 seconds",
    old: async (p) => { await fill(p, '[aria-label="Interval seconds"]', "45"); await leave(p); },
    new: async (p) => { await fill(p, "[data-act=interval-sec]", "45"); await leave(p); } },
  both(tv, "tv: upload an ad picture (fake storage)", (p) => give(p, AD_FILE, PHOTO)),

  // ── you.screens: the backgrounds ──
  { ...tv, name: "tv background: a day off for the first photo",
    old: (p) => p.tap('[aria-label="Days this photo shows"] button', 0), new: (p) => p.tap("[data-act=photo-day]", 0) },
  { ...tv, name: "tv background: the first photo later",
    old: (p) => p.tap('[aria-label="Move later"]', 0), new: (p) => p.tap("[data-act=move-later]", 0) },
  { ...tv, name: "tv background: the second photo earlier",
    old: (p) => p.tap('[aria-label="Move earlier"]', 1), new: (p) => p.tap("[data-act=move-earlier]", 1) },
  { ...tv, name: "tv background: the second photo made the default",
    old: (p) => p.say("Default"), new: (p) => p.tap("[data-act=make-default]", 1) },
  { ...tv, name: "tv background: remove the first photo, asked first",
    old: async (p) => { await p.tap('[aria-label="Remove photo"]', 0); await p.tap('[aria-label="Remove photo"]', 0); },
    new: async (p) => { await p.tap("[data-act=remove-photo]", 0); await alert(p, "Remove"); } },
  both(tv, "tv background: add two photos to Marathon (fake storage)", (p) => give(p, BG_FILE, PHOTO, PHOTO2)),
  { ...tv, name: "tv background: Concrete's first photo (fake storage)",
    old: async (p) => { await p.tap('[aria-label="Which TV"] button', 1); await give(p, BG_FILE, PHOTO); },
    new: async (p) => { await p.say("Concrete", { in: '.nx-seg[aria-label="Which TV"]' }); await give(p, BG_FILE, PHOTO); } },
  { ...tv, name: "tv background: rotate the photos, every 20 seconds",
    old: async (p) => { await p.say("Rotate photos"); await fill(p, '[aria-label="Rotate minutes"]', "0"); await fill(p, '[aria-label="Rotate seconds"]', "20"); await leave(p); },
    new: async (p) => { await p.say("Rotate Photos", { in: ".nx-seg" }); await fill(p, "[data-act=rotate-min]", "0"); await fill(p, "[data-act=rotate-sec]", "20"); await leave(p); } },

  // ── you.screens: the promo banner ──
  { ...tv, name: "tv promo: my own photo (fake storage)",
    old: async (p) => { await p.say("My photo"); await give(p, PROMO_FILE, PHOTO); },
    new: async (p) => { await p.say("My Photo", { in: ".nx-seg" }); await give(p, PROMO_FILE, PHOTO); } },
  { ...tv, name: "tv promo: my photo, then the tape again",
    old: async (p) => { await p.say("My photo"); await p.wait(600); await p.say("Black Friday tape"); },
    new: async (p) => { await p.say("My Photo", { in: ".nx-seg" }); await p.wait(600); await p.say("Black Friday Tape", { in: ".nx-seg" }); } },

  // Self-check: another till in the new app. It must be caught.
  { ...network, name: "self-check: another recycler till is caught", expect: "different",
    old: (p) => p.tap('[data-pos="recyclerTill"] button', 1), new: (p) => p.tap("[data-act=recycler]", 2) },
];
