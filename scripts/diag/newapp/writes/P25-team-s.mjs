// P25-team-s: revoking (seed.js has people and devices now), the code shown and Done, and a PIN the server refuses once
// (qa.more pin-refused). Made-up people only. NOT RUN by the writer.
const owner = { as: "super", size: "iphone", store: { "qa.p25.writes": "1" } };
const go = async (p, hash) => { await p.evaluate((h) => { window.location.hash = h; }, hash); await p.settle(); };
const you = async (p, key) => { await p.tap(".nx-tab[data-tab=you],.nx-side__i[data-tab=you]"); await p.tap(`[data-to='${key}']`); };
const codes = { old: async (p) => { await go(p, "#admin/devices"); await p.sees("Thandi M."); }, new: async (p) => { await you(p, "you.devices"); await p.sees("Thandi M."); } };
// Today's Revoke buttons have no name of their own: they are counted in the order drawn.
const revoke = (name, words, n, css, extra = {}) => ({ ...owner, ...extra, name, old: async (p) => { await codes.old(p); await p.say(words, { n }); }, new: async (p) => { await codes.new(p); await p.tap(css); } });
const PIN = 'input[placeholder="••••"]';

export const jobs = [
  revoke("codes: revoke a person's device", "Revoke device", 0, "[data-device-row=qa-d1] [data-act=revoke-device]"),
  revoke("codes: revoke a shop device", "Revoke device", 1, "[data-device-row=qa-d2] [data-act=revoke-device]"),
  revoke("codes: revoke a person", "Revoke person", 0, "[data-person-row=qa-p1] [data-act=revoke-person]"),
  { ...owner, name: "codes: a code is shown until Done",
    old: async (p) => { await codes.old(p); await p.type('input[aria-label="Person\'s name"]', "Test Fourth"); await p.keyboard.press("Enter"); await p.sees("00000000"); await p.say("Done"); },
    new: async (p) => { await codes.new(p); await p.type('input[aria-label="Person\'s name"]', "Test Fourth"); await p.keyboard.press("Enter"); await p.sees("00000000"); await p.tap("[data-act=code-done]"); } },
  { ...owner, store: { ...owner.store, "qa.more": "pin-refused" }, name: "person: a PIN the server refuses is said, then saved the second time",
    old: async (p) => { await go(p, "#admin/users/qa-u7"); await p.say("Reset PIN"); await p.type(PIN, "2468"); await p.say("Save PIN"); await p.sees("Could not update PIN."); await p.say("Save PIN"); },
    new: async (p) => { await you(p, "you.team"); await p.tap('[data-person="qa-u7"]'); await p.tap("[data-act=reset-pin]"); await p.type("input[data-testid=new-pin]", "2468"); await p.tap("[data-act=save-pin]"); await p.sees("Could not update PIN."); await p.tap("[data-act=save-pin]"); } },
  revoke("self-check: another device revoked is caught", "Revoke device", 0, "[data-device-row=qa-d2] [data-act=revoke-device]", { expect: "different" }),
];
