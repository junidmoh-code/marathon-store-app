// P24-blackfriday same writes, OPENING AND LEAVING (S145-REDESIGN): the jobs that let the P24 host's gates "bf.open" and
// "bfc.open" (src/next/hosts/P24-blackfriday.jsx) turn on. S145M-MERGE gate 3 sent P24 back because both old cards
// write just by being opened, left or ticked. Each of those paths is done here in today's card and in the new screen,
// on the made-up data only (scripts/diag/signal-studio/seed.js), and every write and server call is compared:
//   1. the selection save (bfCampaignSet action selSave): on opening, Select, a tick, "Show under 13", Clear, on leaving,
//      and the ticks kept on the phone that are newer than the server's (BlackFridayScreen.engine.jsx :616, :639-642, :876);
//   2. the Find-box work queued on opening (boxFind action "auto", useAutoBoxes in both cards);
//   3. the kept photo job picked up when BF Candidates opens (photoLanded > bfSaleSet photo "landed");
//   4. the photo queue's status call on opening Black Friday (bfGenQueue action "status", which cleans old entries).
// One planted-difference self-check per screen (expect: "different").
// NEVER PRESSED here, in either app: Generate / Regenerate / Retry, Find online, Repost, Done approving, the posting
// schedule, Put on sale / Edit price, Replace photo, Approve or Reject. Nothing that pays or posts.
// The other P24 jobs (the buttons) are in P24-blackfriday.mjs; this file adds the opening ones only.
//
// STARTING STATES (reviewer, S145F lead): each screen is also opened from a state that makes it write, waited on, LEFT,
// and compared. What the made-up seed (scripts/diag/signal-studio/seed.js CALLABLES, answers fixed in the page bundle,
// so a job cannot change them) can and cannot hold today:
//   HELD   ticks saved on the DEVICE ("bf.card.ui" sel, put in by job.store): the card pushes them up on opening (selSave).
//   HELD   a photo job kept on the device ("bfCandidates.photoJobs.qa-super", job.store): photoLanded on opening.
//   HELD   Black Friday shoe rows with no box: bfCampaignList's review rows are kind "footwear" with no box, so the
//          mount-time boxFind "auto" is called (boxFind has no seed answer: it gets { ok: true }).
//   NOT HELD  ticks saved on the SERVER: bfCampaignList has no `selection`. Needed in seed.js bfCampaignList:
//          selection: { sigs: { <first review pid>: "current" }, at: NOW - HOUR }   (and a second job with at newer than
//          the device's, to see the server's copy win).
//   NOT HELD  finished photo-queue entries: bfGenQueue has no seed answer, so status gets { ok: true } (nothing queued,
//          nothing finished). Needed: bfGenQueue: (d) => (d?.action === "status" ? { queued: [], review: [{ pid: <first
//          review pid>, at: NOW - 60000, costZar: 1.2, row: <that review row with use "generated"> }] } : { ok: true }).
//          The clean-up itself (functions/blackFriday/genQueue.js :185, :189) runs on the server and has no fake:
//          only the status call and what the card does with the answer can be compared.
//   NOT HELD  BF Candidates shoe rows with no box: bfSaleList rows carry no kind/category, so isShoeRow
//          (src/components/shared/FindBox.jsx :36) is false for every row and boxFind "auto" is never called there.
//          Needed in seed.js bfSaleList: kind: d?.tab === "sneakers" ? "sneakers" : "clothing" on each row (and the
//          job then opens the Sneakers tab).
// The jobs below run with the states that are held; they will start covering the others once seed.js has those answers.
import { CALLABLES } from "../../signal-studio/seed.js";
const owner = { as: "super", size: "iphone" };
// THE SHARED DEVICE KEYS (S145B review): the new screens run the old engines, which keep things in the same
// localStorage keys today's cards read (a kept tick can be pushed to the server or hide the server's ticks):
//   "bf.card.ui"                       Black Friday's place and ticks (cardState.js saveUi: sel { at, sigs }, selectMode, ...)
//   "bfCandidates.photoJobs.qa-super"  BF Candidates' kept photo jobs, for the made-up owner (seed.js PROFILES.super)
//   "bfCandidates.v2.*"                BF Candidates' kept lists
//   "bf-na-ahead-at"                   Black Friday's New Arrivals look-ahead time
// writes.mjs compares every localStorage key a job changed, but only its value at the END (DEVICE lines). So each step
// here also puts a snapshot of all those keys into the compared record: one entry
// { k: "device", op: <step>, path: "localStorage/<key>", value } per key present, pushed onto window.__log, which
// writes.mjs compares like a write (kind, path, value and order; times made equal). Snapshots are taken before opening,
// after every step and after leaving, in both apps. Of "bf.card.ui" only the fields the card acts on are kept; the
// layout fields (at, scrollY, anchor, heights, viewer, findPid) follow each app's drawing and are left out here
// (the end-of-job DEVICE comparison still sees the whole key).
const UID = "qa-super";
const UI_FIELDS = ["tab", "selectMode", "showUnder", "onlySel", "selLabel", "sel"];
const ui = (p, step) => p.evaluate((step, fields, uid) => {
  const keys = Object.keys(localStorage).filter((k) => k === "bf.card.ui" || k === `bfCandidates.photoJobs.${uid}` || k.startsWith("bfCandidates.v2.") || k === "bf-na-ahead-at").sort();
  const log = (window.__log = window.__log || []);
  if (!keys.length) log.push({ k: "device", op: step, path: "localStorage/(none of the four)", value: null });
  for (const k of keys) {
    const raw = localStorage.getItem(k); let v; try { v = JSON.parse(raw); } catch { v = raw; }
    if (k === "bf.card.ui" && v && typeof v === "object") v = Object.fromEntries(fields.filter((f) => f in v).map((f) => [f, v[f]]));
    log.push({ k: "device", op: step, path: `localStorage/${k}`, value: v === undefined ? null : v });
  }
}, step, UI_FIELDS, UID);
const open = async (p, key) => { await p.tap(".nx-tab[data-tab=products]"); await p.tap(`[data-to='${key}']`); };
const SEG = { newArrivals: 0, review: 1, approved: 2, posted: 3 };
const oldBf = async (p, tab = "review") => { await ui(p, "before opening"); await p.say("Black Friday"); await p.tap(`[data-testid=tab-${tab}]`); await p.wait(600); await ui(p, `opened on ${tab}`); };
const newBf = async (p, tab = "review") => { await ui(p, "before opening"); await open(p, "products.bf"); await p.tap(".nx-seg__b", SEG[tab]); await p.wait(600); await ui(p, `opened on ${tab}`); };
const oldCand = async (p) => { await ui(p, "before opening"); await p.say("BF Candidates"); await p.wait(600); await ui(p, "opened"); };
const newCand = async (p) => { await ui(p, "before opening"); await open(p, "products.bf.candidates"); await p.wait(600); await ui(p, "opened"); };
// Leaving: the old cards' own Back button (onExit); the new screen's back in the bar.
const oldBfLeave = async (p) => { await p.tap("[aria-label=Back]"); await p.wait(1500); await ui(p, "left"); };
const oldCandLeave = async (p) => { await p.say("Back"); await p.wait(1500); await ui(p, "left"); };
const newLeave = async (p) => { await p.tap(".nx-back"); await p.wait(1500); await ui(p, "left"); };
// A tick: the old card ticks by tapping the row in Select mode, the new screen by its tick box.
const oldTick = async (p, n) => { await p.tap("[data-testid^=row-]", n); await ui(p, `tick ${n + 1}`); };
const newTick = async (p, n) => { await p.tap("[data-testid^=sel-]", n); await ui(p, `tick ${n + 1}`); };
// The selection is sent 0.4 s after the last change (BlackFridayScreen.engine.jsx :850-858): wait well past it.
const SEL_WAIT = 1500;
const settled = async (p, step) => { await p.wait(SEL_WAIT); await ui(p, step); };
// "Show under 13": a checkbox in the old card, a switch in the new screen.
const oldUnder = (p) => p.tap("[data-testid=show-under]");
const newUnder = (p) => p.tap("[role=switch][aria-label^='Show under 13']");
// A photo job kept on this device by a Generate started 5 minutes before the run's clock (within JOB_KEPT_MS, 15 min),
// for the signed-in owner (bfCandidates.photoJobs.<uid>, BfCandidatesScreen.engine.jsx :34-37). Made-up product key.
const T0 = Date.parse("2026-12-23T08:00:00Z");
const KEPT_JOB = { "bfCandidates.photoJobs.qa-super": JSON.stringify({ "qa-kept-photo": { since: T0 - 5 * 60000, name: "Made-up Kept Tee" } }) };
// A photo job that is long over (an hour old): the card must only forget it, in both apps.
const OLD_JOB = { "bfCandidates.photoJobs.qa-super": JSON.stringify({ "qa-old-photo": { since: T0 - 60 * 60000, name: "Made-up Old Tee" } }) };

// Ticks saved on the device 10 minutes before the run's clock, on the first product to review (taken from the seed
// itself, so the key follows the made-up data); its sig is "current" (sigOfRow: no sig, use "current").
const FIRST = (() => { try { return CALLABLES.bfCampaignList().review[0].pid; } catch { return "qa-first-review"; } })();
const DEVICE_TICKS = { "bf.card.ui": JSON.stringify({ at: T0 - 10 * 60000, tab: "review", selectMode: true, sel: { at: T0 - 10 * 60000, sigs: { [FIRST]: "current" } } }) };
const ALL_STATES = { ...DEVICE_TICKS, ...KEPT_JOB };

export const jobs = [
  // ── Starting states: open, wait, LEAVE, compare (writes, calls and the device keys) ──
  { ...owner, name: "bf state: ticks saved on the device, a kept photo job, footwear rows without a box: open, wait, leave", store: ALL_STATES,
    old: async (p) => { await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(4000); await ui(p, "opened"); await oldBfLeave(p); },
    new: async (p) => { await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(4000); await ui(p, "opened"); await newLeave(p); } },
  { ...owner, name: "bfc state: a kept photo job, ticks saved for Black Friday on the device: open, wait, leave", store: ALL_STATES,
    old: async (p) => { await oldCand(p); await p.wait(4000); await ui(p, "waited"); await oldCandLeave(p); },
    new: async (p) => { await newCand(p); await p.wait(4000); await ui(p, "waited"); await newLeave(p); } },
  // Self-check of a starting state: the device ticks are taken away in the new app only, before the card opens.
  // The old card pushes them up and keeps them; the new one has none. Must be caught.
  { ...owner, name: "self-check bf state: device ticks gone in the new app only", expect: "different", store: DEVICE_TICKS,
    old: async (p) => { await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(4000); await oldBfLeave(p); },
    new: async (p) => { await p.evaluate(() => localStorage.removeItem("bf.card.ui")); await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(4000); await newLeave(p); } },

  // ── Black Friday (bf.open) ──
  { ...owner, name: "bf open: open on To review, wait for the box work and the photo queue, leave",
    old: async (p) => { await oldBf(p); await p.wait(3000); await oldBfLeave(p); },
    new: async (p) => { await newBf(p); await p.wait(3000); await newLeave(p); } },
  { ...owner, name: "bf open: each tab in turn (New, Approved, Posted, To review), then leave",
    old: async (p) => { await oldBf(p, "newArrivals"); for (const t of ["approved", "posted", "review"]) { await p.tap(`[data-testid=tab-${t}]`); await p.wait(1200); await ui(p, `tab ${t}`); } await oldBfLeave(p); },
    new: async (p) => { await newBf(p, "newArrivals"); for (const t of ["approved", "posted", "review"]) { await p.tap(".nx-seg__b", SEG[t]); await p.wait(1200); await ui(p, `tab ${t}`); } await newLeave(p); } },
  // A tab change with ticks: goTab clears the ticks (clearSel), and that empty selection is saved (selSave) and kept.
  { ...owner, name: "bf open: Select, tick one, change to Approved (the tab change clears and saves the ticks)",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await settled(p, "after the save"); await p.tap("[data-testid=tab-approved]"); await settled(p, "tab approved"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await settled(p, "after the save"); await p.tap(".nx-seg__b", SEG.approved); await settled(p, "tab approved"); } },
  { ...owner, name: "bf open: Select alone (clears the saved ticks), Done",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); } },
  { ...owner, name: "bf open: Select, tick two, untick one (each tick saved)",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await settled(p, "after the save"); await oldTick(p, 1); await settled(p, "after the save"); await oldTick(p, 0); await settled(p, "after the save"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await settled(p, "after the save"); await newTick(p, 1); await settled(p, "after the save"); await newTick(p, 0); await settled(p, "after the save"); } },
  { ...owner, name: "bf open: Select, tick two, Clear",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await oldTick(p, 1); await settled(p, "after the save"); await p.tap("[data-testid=bulk-clear]"); await settled(p, "after the save"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await newTick(p, 1); await settled(p, "after the save"); await p.tap("[data-testid=bulk-clear]"); await settled(p, "after the save"); } },
  { ...owner, name: "bf open: Select, tick one, Show under 13 on (clears the ticks), then off",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await settled(p, "after the save"); await oldUnder(p); await p.wait(2000); await oldUnder(p); await settled(p, "after the save"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await settled(p, "after the save"); await newUnder(p); await p.wait(2000); await newUnder(p); await settled(p, "after the save"); } },
  { ...owner, name: "bf open: Select, tick one and leave at once (the save on leaving)",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await oldBfLeave(p); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await newLeave(p); } },
  // Ticks kept on the phone, newer than the server's: tick, then the page is loaded afresh (the made-up database starts
  // again empty, the device keeps bf.card.ui), and the card is opened again: the phone's ticks go up on opening.
  { ...owner, name: "bf open: ticks kept on the phone go up when the card opens again",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await settled(p, "after the save"); await p.reload({ waitUntil: "load" }); await p.settle(700, 15000); await ui(p, "loaded afresh"); await p.say("Black Friday"); await p.wait(3000); await ui(p, "opened again"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await settled(p, "after the save"); await p.reload({ waitUntil: "load" }); await p.settle(700, 15000); await ui(p, "loaded afresh"); await open(p, "products.bf"); await p.wait(3000); await ui(p, "opened again"); } },
  // Self-check: the old card ticks one, the new screen only opens Select. The lost tick must be caught.
  { ...owner, name: "self-check bf open: a tick in the old card only", expect: "different",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await settled(p, "after the save"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); } },
  // Self-check on the device keys alone: the same taps in both apps (Select, no tick, so the servers see the same), then
  // the new app's "bf.card.ui" is given a kept tick by hand. Only a snapshot differs: it must be caught.
  { ...owner, name: "self-check bf open: a kept tick in bf.card.ui in the new app only", expect: "different",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); await ui(p, "planted"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save");
      await p.evaluate(() => { let v = {}; try { v = JSON.parse(localStorage.getItem("bf.card.ui") || "{}") || {}; } catch { v = {}; } v.sel = { at: Date.now(), sigs: { "qa-planted": "current" } }; localStorage.setItem("bf.card.ui", JSON.stringify(v)); });
      await ui(p, "planted"); } },

  // ── BF Candidates (bfc.open) ──
  { ...owner, name: "bfc open: open, wait for the box work, leave",
    old: async (p) => { await oldCand(p); await p.wait(3000); await oldCandLeave(p); },
    new: async (p) => { await newCand(p); await p.wait(3000); await newLeave(p); } },
  { ...owner, name: "bfc open: a photo job kept on this device is picked up (photoLanded)", store: KEPT_JOB,
    old: async (p) => { await oldCand(p); await p.wait(3000); await oldCandLeave(p); },
    new: async (p) => { await newCand(p); await p.wait(3000); await newLeave(p); } },
  { ...owner, name: "bfc open: a photo job that is long over is only forgotten", store: OLD_JOB,
    old: async (p) => { await oldCand(p); await p.wait(3000); await ui(p, "after"); },
    new: async (p) => { await newCand(p); await p.wait(3000); await ui(p, "after"); } },
  // Self-check: the same kept photo job, put on the device only in the new app before the card opens. Must be caught.
  { ...owner, name: "self-check bfc open: a kept photo job in the new app only", expect: "different",
    old: async (p) => { await oldCand(p); await p.wait(3000); await ui(p, "after"); },
    new: async (p) => { await p.evaluate((kv) => { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); }, KEPT_JOB); await newCand(p); await p.wait(3000); await ui(p, "after"); } },
];
