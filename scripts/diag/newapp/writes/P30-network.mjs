// P30-network: Website Orders, Network, Shipping, Offline Copies, TV Ads. Made-up data only (signal-studio fakes).
// Both apps open on the same address (#admin/...) or saved role (tv_ad): the new app opens the same screen from it
// (src/next/links.js). On a test build the new screens' writing controls are on (window.__qa is there); on the
// preview they stay off until these jobs and the review have passed (P30-network-bits.jsx, WRITES_TESTED).
const owner = { as: "super", size: "iphone" };
const online = { ...owner, hash: "#admin/online-orders" }, network = { ...owner, hash: "#admin/network" }, shipping = { ...owner, hash: "#admin/shipping" }, mirror = { ...owner, hash: "#admin/mirror" };
const tv = { ...owner, role: "tv_ad" };
// One escalated line, so that the escape hatches have a row (the seed's escalation has no orderId/lineIndex).
const escalate = (p) => p.evaluate(() => window.__qa.set("online_escalations/WEB1001_0", { orderId: "WEB1001", lineIndex: 0, ref: "#1001", title: "Made-up Runner", size: "8", qty: 1, where: "Hub 2", next: "Central", nextAt: Date.parse("2026-12-23T12:00:00Z") }));
const blur = (p) => p.keyboard.press("Tab");

export const jobs = [
  // ── orders.online ──
  { ...online, name: "website orders: turn the staff feeds off",
    old: async (p) => { await p.tap('[aria-label="Toggle online orders"]'); await p.say("Turn off"); },
    new: async (p) => { await p.tap('[role=switch][aria-label="Toggle online orders"]'); await p.say("Turn Off"); } },
  { ...online, name: "website orders: re-route an order that needs attention",
    old: async (p) => { await p.say("Re-route"); },
    new: async (p) => { await p.tap("[data-act=resolve]"); } },
  { ...online, name: "website orders: release an order rung by hand",
    old: async (p) => { await p.say("Rung by hand at a till", { n: 0 }); await p.say("Release it"); },
    new: async (p) => { await p.tap("[data-act=rung-by-hand]", 0); await p.say("Release It"); } },
  { ...online, name: "website orders: an escalated line resolved by hand (two taps)",
    old: async (p) => { await escalate(p); await p.say("Resolved by hand"); await p.say("Tap again — stop everything"); },
    new: async (p) => { await escalate(p); await p.tap("[data-act=esc-resolved]"); await p.say("Stop Everything"); } },
  { ...online, name: "website orders: an escalated line marked unavailable (two taps)",
    old: async (p) => { await escalate(p); await p.say("Mark unavailable now"); await p.say("Tap again — ask the customer"); },
    new: async (p) => { await escalate(p); await p.tap("[data-act=esc-unavailable]"); await p.say("Ask the Customer"); } },
  { ...online, name: "website orders: shelf checks progress, asked only on Show",
    old: async (p) => { await p.say("Show"); },
    new: async (p) => { await p.tap("[data-act=shelf-progress]"); } },
  { ...online, name: "self-check: re-route in one app, switch off in the other", expect: "different",
    old: async (p) => { await p.say("Re-route"); },
    new: async (p) => { await p.tap('[role=switch][aria-label="Toggle online orders"]'); await p.say("Turn Off"); } },

  // ── you.network ──
  { ...network, name: "network: flip Solve for the first location, after the question",
    old: async (p) => { await p.tap('[aria-label^="Solve for"]', 0); await p.say("Yes, change it"); },
    new: async (p) => { await p.tap('[role=switch][aria-label="Solve"]', 0); await p.say("Yes, Change It"); } },
  { ...network, name: "network: auto-refill solved products only for the first location",
    old: async (p) => { await p.tap('[aria-label^="Auto-refill for"] button', 1); await p.say("Yes, change it"); },
    new: async (p) => { await p.tap('[aria-label^="Auto-refill for"] button', 1); await p.say("Yes, Change It"); } },
  { ...network, name: "network: credit spendable in its own section only",
    old: async (p) => { await p.say("Its own section only"); },
    new: async (p) => { await p.say("Its own section only"); } },
  { ...network, name: "network: Concrete takes cash",
    old: async (p) => { await p.tap('[data-pos="cashRecon"] button', 0); },
    new: async (p) => { await p.tap('[role=switch][aria-label^="Takes cash"]'); } },
  { ...network, name: "network: rename the first division",
    old: async (p) => { await p.tap('[aria-label^="Rename"]', 0); await p.type('[aria-label^="Name of division"]', " Test"); await p.say("Save"); },
    new: async (p) => { await p.tap("[data-act=rename]", 0); await p.type('[aria-label^="Name of division"]', " Test"); await p.tap("[data-act=save-name]"); } },

  // ── you.shipping ──
  { ...shipping, name: "shipping: change the spend ceiling and save",
    old: async (p) => { await p.type('[aria-label="max charge rand"]', "5"); await p.say("Save"); },
    new: async (p) => { await p.type('[data-act="max charge rand"]', "5"); await p.tap("[data-act=save-shipping]"); } },
  { ...shipping, name: "shipping: add a box and save",
    old: async (p) => { await p.say("Add a box"); await p.say("Save"); },
    new: async (p) => { await p.tap("[data-act=add-box]"); await p.tap("[data-act=save-shipping]"); } },
  { ...shipping, name: "shipping: test an order and ask for live quotes",
    old: async (p) => { await p.type('[aria-label="order ref"]', "WEB1001"); await p.say("Read order"); await p.say("Get live quotes"); },
    new: async (p) => { await p.type('[data-act="order ref"]', "WEB1001"); await p.tap("[data-act=read-order]"); await p.tap("[data-act=get-quotes]"); } },

  // ── you.mirror ──
  { ...mirror, name: "offline copies: turn the mirror off for every device",
    old: async (p) => { await p.say("Turn the mirror OFF for every device"); await p.say("Yes, turn it off"); },
    new: async (p) => { await p.tap("[data-act=fleet-switch]"); await p.say("Yes, Turn It Off"); } },
  { ...mirror, name: "offline copies: stop one device mirroring",
    old: async (p) => { await p.say("Stop this device mirroring", { n: 0 }); },
    new: async (p) => { await p.tap("[data-act=device-off]", 0); } },
  { ...mirror, name: "offline copies: quarantine one device",
    old: async (p) => { await p.say("Quarantine this device", { n: 0 }); },
    new: async (p) => { await p.tap("[data-act=quarantine]", 0); } },
  { ...mirror, name: "offline copies: refresh reads the same, writes nothing", quiet: true,
    old: async (p) => { await p.say("Refresh"); },
    new: async (p) => { await p.tap("[data-act=refresh]"); } },

  // ── you.screens (the TVs themselves are not touched: only /settings) ──
  { ...tv, name: "tv: switch the ad",
    old: async (p) => { await p.tap('[aria-label="Toggle TV ad"]'); },
    new: async (p) => { await p.tap('[role=switch][aria-label="Show on TV"]'); } },
  { ...tv, name: "tv: the ad every 5 minutes",
    old: async (p) => { await p.type('[aria-label="Interval minutes"]', "5"); await blur(p); },
    new: async (p) => { await p.type('[aria-label="interval minutes"]', "5"); await blur(p); } },
  { ...tv, name: "tv: switch the promo banner",
    old: async (p) => { await p.tap('[aria-label="Toggle TV promo banner"]'); },
    new: async (p) => { await p.tap('[role=switch][aria-label="TV Promo Banner"]'); } },
  { ...tv, name: "tv: promo banner from my photo",
    old: async (p) => { await p.say("My photo"); },
    new: async (p) => { await p.say("My Photo"); } },
];
