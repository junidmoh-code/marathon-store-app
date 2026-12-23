// P30-network-s: First-Time Setup (qa.more network-bare), a phone that is not in the list (phone-unlisted), and the courier's
// answer drawn. The answer is put in as scripts/shipping/quote-runner.mjs writes it; no courier is asked. NOT RUN by the writer.
const owner = { as: "super", size: "iphone" };
const RATES = { door: { rates: [{ code: "ECO", name: "Economy", rate: 99.5, chargedKg: 2 }] }, locker: { rates: [{ code: "LSF", name: "Locker to locker", rate: 60, chargedKg: 2 }] }, chosen: { mode: "door", code: "ECO", name: "Economy", rate: 99.5 } };
/** What the Mac mini does: reads the one request, writes its answer. */
const answer = async (p) => {
  await p.wait(800);
  await p.evaluate((a) => { const id = Object.keys(window.__qa.get("shipping_quotes/requests") || {})[0]; if (!id) throw new Error("no quote was asked for"); window.__qa.set(`shipping_quotes/answers/${id}`, { ...a, answeredAt: Date.now() }); }, RATES);
  await p.sees("Booking would choose");
};
const phone = { ...owner, hash: "#admin/mirror", store: { "qa.more": "phone-unlisted" } };

export const jobs = [
  { ...owner, hash: "#admin/network", store: { "qa.more": "network-bare" }, name: "network: First-Time Setup adds what is missing",
    old: (p) => p.say("Set up the network"), new: (p) => p.tap("[data-act=seed]") },
  { ...phone, name: "offline copies: quarantine a phone that is not in the list",
    old: (p) => p.tap("[data-testid=unlisted-rejects] button"), new: (p) => p.tap("[data-act=quarantine-unlisted]") },
  { ...owner, hash: "#admin/shipping", name: "shipping: the courier's rates drawn after an answer",
    old: async (p) => { await p.type('[aria-label="order ref"]', "WEB1001"); await p.say("Read order"); await p.say("Get live quotes"); await answer(p); },
    new: async (p) => { await p.type('[data-act="order ref"]', "WEB1001"); await p.tap("[data-act=read-order]"); await p.tap("[data-act=get-quotes]"); await answer(p); } },
  { ...phone, name: "self-check: a listed phone quarantined instead is caught", expect: "different",
    old: (p) => p.tap("[data-testid=unlisted-rejects] button"), new: (p) => p.tap("[data-act=quarantine]", 0) },
];
