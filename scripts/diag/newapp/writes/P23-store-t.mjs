// P23-publish: a publish lands only in the store that is open, Marathon (shopify_publish) or Concrete
// (shopify_publish_concrete), never in the other (S145T-TEST, asked for by S145-REDESIGN). The browser has ONE publish
// target for both stores (components/shopify/publishTarget.js), so each job changes store, or opens Concrete's House
// Style panel (which points the target at Concrete), before it writes. The written path is compared with today's app.
// Publishing INTENTS into the made-up database only. Never pressed: Generate, Approve, plates (paid generations).
const pub = { as: "super", role: "shopify_publish", size: "iphone", store: { "qa.more": "concrete-more" } };   // the made-up Concrete tee and hoodie
const back = async (p) => { await p.evaluate(() => window.history.back()); await p.wait(600); await p.settle(); };
const HOODIE = '[aria-label="Open Concrete Hoodie Plain"]', TEE = '[aria-label="Open Concrete Tee Plain"]';
const SENT = "for the reconciler run", SHOP = { in: '[aria-label="Which online shop"]' };

/** The tee is live on Concrete: put into the made-up database before the Concrete tab is opened, the same in both apps. */
const teeLive = (p) => p.evaluate(() => {
  const q = window.__qa, live = Object.values(q.get("shopify_publish")).find((n) => n.state === "live");
  if (!live) throw new Error("made-up data: no live product to copy");
  q.set("shopify_publish_concrete/qa-concrete-1", { ...live, cleanName: "Concrete Tee Plain" });
});

const O = {   // today's words
  marathon: (p) => p.say("Marathon"),
  concrete: async (p) => { await p.say("Concrete"); await p.sees("House Style — Concrete"); },
  panel: async (p) => { await p.say("House Style — Concrete"); await p.sees("Concrete House Style"); await p.wait(1500); await p.say("Close"); },
  first: async (p) => { await p.tap('[role=button][tabindex="0"][aria-label^="Open "]'); await p.say("Excellent — no visible wear"); },
  publish: async (p) => { await p.say("Publish"); await p.say("Put it live"); await p.sees(SENT); },
  cancel: (p) => p.say("Cancel"),
  name: async (p) => { await p.type('input:not([placeholder^="Search"])', " Low"); await p.say("Save name"); await p.sees("Name saved"); },
  off: async (p) => { await p.say("Live"); await p.tap(TEE); await p.say("Off"); },
};
const N = {   // the new screens
  marathon: (p) => p.say("Marathon", SHOP),
  concrete: async (p) => { await p.say("Concrete", SHOP); await p.sees("Concrete Online Shop"); },
  panel: async (p) => { await p.tap("[data-act=house-styles]"); await p.say("Concrete", { in: '[aria-label="House"]' }); await p.tap("[data-act=open-house-style]"); await p.sees("Concrete House Style"); await p.wait(1500); await back(p); },
  first: async (p) => { await p.tap(".nx-item__tap"); await p.tap("[data-act=condition]"); },
  publish: async (p) => { await p.tap("[data-act=publish]"); await p.say("Put It Live"); await p.sees(SENT); },
  cancel: (p) => p.tap("[data-act=cancel-publish]"),
  name: async (p) => { await p.type("[data-testid=listing-name]", " Low"); await p.tap("[data-act=save-name]"); await p.sees("Name saved"); },
  off: async (p) => { await p.say("Live", { in: '[aria-label="Which products"]' }); await p.tap(TEE); await p.tap('[role=switch][aria-label="On the Online Shop"]'); },
};
/** The same steps in both apps, each with its own words. */
const both = (steps) => ({ old: (p) => steps(p, O), new: (p) => steps(p, N) });

export const jobs = [
  { ...pub, name: "Concrete is open: publish its hoodie", ...both(async (p, A) => { await A.concrete(p); await p.tap(HOODIE); await A.publish(p); }) },
  { ...pub, name: "Concrete is open: publish its hoodie, then cancel", ...both(async (p, A) => { await A.concrete(p); await p.tap(HOODIE); await A.publish(p); await A.cancel(p); }) },
  { ...pub, name: "Concrete is open: save an edited listing name", ...both(async (p, A) => { await A.concrete(p); await p.tap(HOODIE); await A.name(p); }) },
  { ...pub, name: "Concrete is open: switch its live tee off", ...both(async (p, A) => { await teeLive(p); await A.concrete(p); await A.off(p); }) },
  { ...pub, name: "a Concrete product opened and left, then Marathon: publish there", ...both(async (p, A) => { await A.concrete(p); await p.tap(HOODIE); await p.wait(800); await back(p); await A.marathon(p); await A.first(p); await A.publish(p); }) },
  { ...pub, name: "publish on Marathon, then on Concrete: each in its own store", ...both(async (p, A) => { await A.first(p); await A.publish(p); await back(p); await A.concrete(p); await p.tap(HOODIE); await A.publish(p); }) },
  { ...pub, name: "Concrete's House Style panel opened and closed, then Marathon: publish there", ...both(async (p, A) => { await A.concrete(p); await A.panel(p); await A.marathon(p); await A.first(p); await A.publish(p); }) },

  // Self-checks: the new app publishes in the other store than today's app does. Both ways round must be caught.
  { ...pub, name: "self-check: published in Concrete instead of Marathon is caught", expect: "different",
    old: async (p) => { await O.first(p); await O.publish(p); }, new: async (p) => { await N.concrete(p); await p.tap(HOODIE); await N.publish(p); } },
  { ...pub, name: "self-check: published in Marathon instead of Concrete is caught", expect: "different",
    old: async (p) => { await O.concrete(p); await p.tap(HOODIE); await O.publish(p); }, new: async (p) => { await N.first(p); await N.publish(p); } },
];
