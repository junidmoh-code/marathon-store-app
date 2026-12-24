// P30-network-g: the gaps of S145T-TEST's 3e cover list (cover/P30.tsv). Made-up data only (signal-studio fakes); no device,
// TV or courier is touched. The made-up data has no mirror_switch/enabled, so both apps read the fleet switch as OFF and offer
// "Turn the mirror back ON": the older fleet jobs looked for "OFF for every device" and STOPPED in batch 3 (a test fault).
// Records a job needs are put into the made-up database from inside the job, the same in both apps, before anything is tapped.
const owner = { as: "super", size: "iphone" };
const online = { ...owner, hash: "#admin/online-orders" }, network = { ...owner, hash: "#admin/network" }, shipping = { ...owner, hash: "#admin/shipping" }, mirror = { ...owner, hash: "#admin/mirror" };
const alert = (p, words) => p.say(words, { in: "#nx-alerts" });
/** The fleet switch ON, as an owner left it (killSwitch.js MIRROR_SWITCH_PATH). */
const fleetOn = (p) => p.evaluate(() => window.__qa.set("mirror_switch/enabled", true));
/** A quarantine flag for a made-up device that is in no list (device/quarantine.js quarantineRecord). */
const GHOST = "qa-ghost-device";
const ghost = (p) => p.evaluate((id) => window.__qa.set(`mirror_switch/quarantine/${id}`, { on: true, at: Date.parse("2026-12-22T09:00:00Z"), by: "staff@example.invalid" }), GHOST);

export const jobs = [
  // ── you.mirror: the fleet switch (C201) ──
  { ...mirror, name: "offline copies: the fleet switch turned back on, after the question",
    old: async (p) => { await p.say("Turn the mirror back ON"); await p.say("Yes, turn it on"); },
    new: async (p) => { await p.tap("[data-act=fleet-switch]"); await alert(p, "Yes, Turn It On"); } },
  { ...mirror, name: "offline copies: the fleet switch on, then turned off for every device",
    old: async (p) => { await fleetOn(p); await p.say("Turn the mirror OFF for every device"); await p.say("Yes, turn it off"); },
    new: async (p) => { await fleetOn(p); await p.sees("Turn the Mirror OFF for Every Device"); await p.tap("[data-act=fleet-switch]"); await alert(p, "Yes, Turn It Off"); } },
  { ...mirror, quiet: true, name: "offline copies: the fleet question cancelled, nothing written",
    old: async (p) => { await p.say("Turn the mirror back ON"); await p.say("Cancel"); await p.sees("Turn the mirror back ON"); },
    new: async (p) => { await p.tap("[data-act=fleet-switch]"); await alert(p, "Cancel"); await p.sees("Turn the Mirror Back ON"); } },
  // ── you.mirror: Release of a quarantined id that is in no list (C201) ──
  { ...mirror, name: "offline copies: release a quarantined device that is not in the list",
    old: async (p) => { await ghost(p); await p.sees(GHOST); await p.say("Release"); },
    new: async (p) => { await ghost(p); await p.sees(GHOST); await p.tap("[data-act=release-unknown]"); } },

  // ── you.network: opening it (A149) and a rename left (C202) ──
  { ...network, quiet: true, name: "network: opened and left, the same reads",
    old: (p) => p.sees("Concrete"), new: (p) => p.sees("Concrete") },
  { ...network, quiet: true, name: "network: rename cancelled, nothing written",
    old: async (p) => { await p.tap('[aria-label^="Rename"]', 0); await p.say("Cancel"); },
    new: async (p) => { await p.tap("[data-act=rename]", 0); await p.tap(".nx-sheet .nx-x"); } },

  // ── you.shipping: opening it (A150) ──
  { ...shipping, quiet: true, name: "shipping: opened and left, the same reads",
    old: (p) => p.sees("Tracksuit set"), new: (p) => p.sees("Tracksuit set") },

  // ── orders.online: shelf progress, Show then Refresh (C240) ──
  { ...online, name: "website orders: shelf progress Show, then Refresh",
    old: async (p) => { await p.tap("[data-testid=shelf-progress] button"); await p.sees("Refresh"); await p.say("Refresh", { in: "[data-testid=shelf-progress]" }); },
    new: async (p) => { await p.tap("[data-act=shelf-progress]"); await p.sees("Refresh"); await p.tap("[data-act=shelf-progress]"); } },

  // Self-check: the switch turned on in today's app, the question cancelled in the new one. It must be caught.
  { ...mirror, name: "self-check: fleet switch on in one app, cancelled in the other", expect: "different",
    old: async (p) => { await p.say("Turn the mirror back ON"); await p.say("Yes, turn it on"); },
    new: async (p) => { await p.tap("[data-act=fleet-switch]"); await alert(p, "Cancel"); } },
];
