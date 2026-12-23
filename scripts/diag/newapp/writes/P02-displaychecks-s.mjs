// P02-displaychecks-s: No Stock on a check the system still counts stock for (made-up check qa-dc-3 in seed.js answers so).
// NOT RUN by the writer.
// "grants" (display_checks and display_manager, home shop Marathon PE), as in P02-displaychecks.mjs: for the owner the new
// app also starts the Order screen's engine, and its display-slot repair would hide what this package writes.
const dc = { as: "grants", role: "display_checks", size: "iphone" };
/** Today's card has no name of its own: the button is found by the product on the card. */
const openOld = async (p) => {
  const name = await p.evaluate(() => { const find = (n) => { if (!n || typeof n !== "object") return null; if (n["qa-dc-3"]?.productName) return n["qa-dc-3"].productName; for (const v of Object.values(n)) { const x = find(v); if (x) return x; } return null; }; return find({ a: window.__qa.get("displayChecks"), b: window.__qa.get("displayChecks_active") }); });
  if (!name) throw new Error("the made-up check qa-dc-3 is not in the data");
  const n = await p.evaluate((name) => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Check Display").findIndex((b) => { let e = b; while (e.parentElement && [...e.parentElement.querySelectorAll("button")].filter((x) => x.textContent.trim() === "Check Display").length === 1) e = e.parentElement; return e.textContent.includes(name); }), name);
  if (n < 0) throw new Error(`no open card for ${name}`);
  await p.say("Check Display", { n });
};
const openNew = (p) => p.tap("[data-check*='qa-dc-3'] [data-act=check]");

export const jobs = [
  { ...dc, name: "check: no stock, the system says 2, Still Not There",
    old: async (p) => { await openOld(p); await p.say("No Stock Available"); await p.sees("Inventory shows 2"); await p.say("Still not there"); await p.wait(1200); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=no-stock]"); await p.sees("Inventory shows 2"); await p.tap("[data-act=record-no-stock]"); await p.wait(1200); } },
  { ...dc, name: "check: no stock, the system says 2, Check Again, then confirmed",
    old: async (p) => { await openOld(p); await p.say("No Stock Available"); await p.sees("Inventory shows 2"); await p.say("Check again"); await p.say("Display Confirmed"); await p.wait(1200); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=no-stock]"); await p.sees("Inventory shows 2"); await p.tap("[data-act=check-again]"); await p.say("Display Confirmed"); await p.wait(1200); } },
  // Planted: the new side stops at the question.
  { ...dc, name: "self-check: no stock not insisted on is caught", expect: "different",
    old: async (p) => { await openOld(p); await p.say("No Stock Available"); await p.sees("Inventory shows 2"); await p.say("Still not there"); await p.wait(1200); },
    new: async (p) => { await openNew(p); await p.tap("[data-act=no-stock]"); await p.sees("Inventory shows 2"); } },
];
