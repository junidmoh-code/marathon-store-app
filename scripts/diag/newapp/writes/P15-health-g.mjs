// P15-health, gap jobs (S145T-TEST 3e): what P15-health.mjs, -t and -s leave untapped.
//   C056 Auto Refills summary: its destination filter. seed.js has no /refill_engine/shadow, so the list is empty and
//        the filter is not drawn (today: only "All"; here: no menu at all). Three made-up shadow previews are put in the
//        same way in both apps before the card is opened: two for Marathon PE, one for Trophy (both shops, so all three
//        are "Waiting for Hub 2"). The filter writes nothing: the job is quiet, compares reads, and proves on screen that
//        3 rows become 1 when the last place (sorted, as both apps sort) is picked.
//   C006 Attention: the search box, then filing the found product (only a red job of batch 3 used the search).
//   C140 Decision Queue: Close on an open card, then the same card again.
// Made-up data only. Nothing here switches a button on.
const base = { as: "super", size: "iphone" };
const stock = (p) => p.tap(".nx-tab[data-tab=stock],.nx-side__i[data-tab=stock]");
const health = async (p) => { await stock(p); await p.tap("[data-to='stock.health']"); };
const attention = async (p) => { await stock(p); await p.tap("[data-to='stock.attention']"); };
const queue = async (p) => { await health(p); await p.tap("[data-to='stock.decisions']"); };

// ── C056: Auto Refills destination filter ──
const plantShadow = (p) => p.evaluate(() => {
  const all = window.__qa.get("products") || {};
  const ids = Object.keys(all).sort().filter((k) => all[k]?.productType === "clothing" && (all[k].sizes || []).includes("M")).slice(0, 3);
  if (ids.length < 3) throw new Error("fewer than 3 made-up clothing products with an M");
  window.__qa.set("refill_engine/shadow", { "marathon-pe": { [ids[0]]: { M: { qty: 2, source: "hub2" } }, [ids[1]]: { M: { qty: 1, source: "hub2" } } }, trophy: { [ids[2]]: { M: { qty: 3, source: "hub2" } } } });
});
/** The words "Waiting for Hub 2 (n)" must be on the screen (case and spacing ignored). */
const rows = (p, n) => p.sees(`Waiting for Hub 2 (${n})`);
// Today: the pill row is All, then each place. The last pill is the last place.
const oldLast = async (p) => { const t = await p.evaluate(() => { const all = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "All"); const row = all?.parentElement; const bs = row ? [...row.querySelectorAll("button")] : []; return bs.length > 1 ? bs[bs.length - 1].textContent.trim() : ""; }); if (!t) throw new Error("no place pills after All"); await p.say(t); };
// Here: the Destination menu holds All, then each place. The last item is the last place.
const newLast = async (p) => { await p.tap("[data-pick=dest]"); const t = await p.evaluate(() => { const it = [...document.querySelectorAll("#nx-menus .nx-mi")]; return it.length > 1 ? it[it.length - 1].textContent.trim() : ""; }); if (!t) throw new Error("no places in the Destination menu"); await p.say(t, { in: "#nx-menus" }); };

// ── C006: Attention search ──
const rest = async (p) => { await p.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); for (const e of document.querySelectorAll(".nx-scroll")) e.scrollTop = 0; }); await p.wait(800); };
const oldFind = async (p) => { await p.say("Overstock"); await p.wait(400); await p.type(".atn-search", "Poolside Slide"); await rest(p); await p.sees("Poolside Slide"); await p.tap('.atn-grid button[title^="Add to Marketing"], .atn-grid button[title^="Picked"]', 0); };
const newFind = async (p) => { await attention(p); await p.say("Overstock"); await p.wait(400); await p.type(".nx-search input", "Poolside Slide"); await rest(p); await p.sees("Poolside Slide"); await p.tap(".nx-prow .nx-live [aria-haspopup=menu]", 0); };

// ── C140: Close, then the same card again ──
const oldReopen = async (p) => { await p.say("Decision Queue"); await p.say("Decide"); await p.say("Close"); await p.wait(300); await p.say("Decide"); };
const newReopen = async (p) => { await queue(p); await p.say("Decide"); await p.tap("[data-act=open].nx-cap--tint"); await p.wait(300); await p.say("Decide"); };

export const jobs = [
  { ...base, role: "health", name: "health: Auto Refills, the last place in the destination filter", quiet: true,
    old: async (p) => { await plantShadow(p); await p.say("Waiting for Hub 2"); await rows(p, 3); await oldLast(p); await rows(p, 1); await p.say("All"); await rows(p, 3); },
    new: async (p) => { await plantShadow(p); await health(p); await p.wait(600); await p.say("Waiting for Hub 2"); await rows(p, 3); await newLast(p); await rows(p, 1); await p.tap("[data-pick=dest]"); await p.say("All", { in: "#nx-menus" }); await rows(p, 3); } },
  { ...base, role: "attention", name: "attention: search Poolside Slide in Overstock, then into Marketing",
    old: async (p) => { await oldFind(p); await p.say("Marketing"); },
    new: async (p) => { await newFind(p); await p.tap(".nx-mi", 0); } },
  { ...base, role: "health", name: "decisions: close a card, open it again, exclude",
    old: async (p) => { await oldReopen(p); await p.say("Exclude"); },
    new: async (p) => { await newReopen(p); await p.tap("[data-act=exclude]"); } },
  // Self-check: after the same close and reopen, the new side snoozes 60 days where the old one excludes. It must be caught.
  { ...base, role: "health", name: "self-check (g): remind in 60 days is caught against exclude", expect: "different",
    old: async (p) => { await oldReopen(p); await p.say("Exclude"); },
    new: async (p) => { await newReopen(p); await p.tap("[data-act=later]"); await p.tap("[data-act=later-60]"); } },
];
