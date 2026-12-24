// P24-blackfriday same writes, OPENING AND LEAVING (S145-REDESIGN): the jobs that let the P24 host's gates "bf.open" and
// "bfc.open" (src/next/hosts/P24-blackfriday.jsx) turn on. S145M-MERGE gate 3 sent P24 back because both old cards
// write just by being opened, left or ticked. Each of those paths is done here in today's card and in the new screen,
// on the made-up data only (scripts/diag/signal-studio/seed.js), and every write and server call is compared:
//   1. the selection save (bfCampaignSet action selSave): on opening, Select, a tick, "Show under 13", Clear, on leaving,
//      and the ticks kept on the phone that are newer than the server's (BlackFridayScreen.engine.jsx :616, :639-642, :876);
//   2. the Find-box work queued on opening (boxFind action "auto", useAutoBoxes in both cards);
//   3. the kept photo job picked up when BF Candidates opens (photoLanded > bfSaleSet photo "landed");
//   4. the photo queue's status call on opening Black Friday (bfGenQueue action "status", which cleans old entries).
// Planted-difference self-checks (expect: "different"): device ticks, a tick, a kept tick in bf.card.ui, a kept photo
// job, and the server's selection (J1), each in one app only.
//
// WHAT IS NOT PROVED YET (J3, said plainly): the photo queue's clean-up (bfGenQueue "status") and the BF Candidates
// box work (boxFind "auto") are compared ONLY AS THE CALL (its name, data and moment) and what the card does with
// the answer. The clean-up itself runs on the server (functions/blackFriday/genQueue.js :185, :189) and boxFind's
// queueing on the Mac mini side: neither has a fake, so neither is compared here. S145T's made-up states, asked for
// per job with store { "qa.more": "<names>" } (bf-ticks, bf-made, bf-sneakers; see STARTING STATES), give the card
// a finished photo to clean and shoe rows on Candidates' Sneakers tab, so the CALLS are now made; the jobs that use
// them only have something to compare once seed.js answers those names (S145T's seed change; not in this branch
// at the time of writing: without it the store key is a no-op and those jobs compare the plain answers).
// Do not read a SAME on those jobs as "the clean-up / the candidates box work is the same": it says the calls are.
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
//   ON REQUEST (S145T)  store { "qa.more": "a,b" } asks seed.js for made-up states that are not there by default:
//          bf-ticks     the owner's SERVER selection, one hour old, on the first review product (bfCampaignList
//                       `selection`; the card then opens in Select mode);
//          bf-made      one finished photo under review for the SECOND review product (bfGenQueue status), so the
//                       status call on opening has a finished entry to clean;
//          bf-sneakers  8 shoes on BF Candidates' Sneakers tab. The real bfSaleList never returns `kind`: shoe rows
//                       carry `cat` (viewRow in functions/bfCandidates/core.cjs), and isShoeRow
//                       (src/components/shared/FindBox.jsx :36) reads it, so boxFind "auto" is called there.
//   ALSO BY THE JOB (J1)  the server's selection at other times. bf-ticks gives one fixed copy (an hour old); the
//          jobs also need one NEWER than the device's, and the server's copy to follow each selSave. A callable's
//          answer is fixed in the bundle (window.__qa.set only feeds the made-up database, which bfCampaignList does
//          not read), so serverSel below puts the owner's server selection in, the same way in both apps, before the
//          card opens: bfCampaignList's answer gets a `selection` (made-up pids, its own time) when it has none of its
//          own (a seed `selection` always wins over it), and every selSave the card sends becomes the new server copy,
//          as on the real server. Jobs: the server's ticks alone; then Done, a tab change and a tick on top of them
//          (do they overwrite the server's selection the same way?); the server's copy newer than the device's (it
//          must win) and older (the device's goes up).
//
// LEAVING (J2): by Back, and also by the page being hidden (visibilitychange "hidden": he switched apps; pagehide: the
// page was closed; engine :785, :795, both flushSel at once) and by another bottom tab coming in front (the new app
// unmounts the host). The selection is saved 0.4 s after the last tick (SAVE_MS) and that timer is NOT cleared on
// unmount, so it can fire after leaving: each of these jobs ticks, leaves within 0.4 s, then waits 1.5 s before
// comparing. The old app has no bottom tabs: its nearest is the card taken off the screen without its own Back (the
// address goes back to the start, as the phone's back gesture does), which unmounts it the same way.
import { CALLABLES } from "../../signal-studio/seed.js";
const owner = { as: "super", size: "iphone" };
// Agreed (lead, S145B J4): the new list measures its rows anew and keeps no heights. Only that one difference, BF jobs
// only (never the self-checks): anything else in bf.card.ui still fails.
const BFX = { why: "the new list measures its rows anew and keeps no heights", differences: /^DEVICE +bf\.card\.ui › heights: old "<some>" +new "<none>"$/ };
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
// Today's card names its New Arrivals button "tab-new" (BlackFridayScreen.jsx:485); the others by their tab.
const OLD_TAB = (tab) => (tab === "newArrivals" ? "new" : tab);
const oldBf = async (p, tab = "review") => { await ui(p, "before opening"); await p.say("Black Friday"); await p.tap(`[data-testid=tab-${OLD_TAB(tab)}]`); await p.wait(600); await ui(p, `opened on ${tab}`); };
const newBf = async (p, tab = "review") => { await ui(p, "before opening"); await open(p, "products.bf"); await p.tap(".nx-seg__b", SEG[tab]); await p.wait(600); await ui(p, `opened on ${tab}`); };
const oldCand = async (p) => { await ui(p, "before opening"); await p.say("BF Candidates"); await p.wait(2000); await ui(p, "opened"); };
const newCand = async (p) => { await ui(p, "before opening"); await open(p, "products.bf.candidates"); await p.wait(2000); await ui(p, "opened"); };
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

// ── J1: the owner's SERVER selection (selection/{uid}), set up inside the job, the same in both apps ──
const SECOND = (() => { try { return CALLABLES.bfCampaignList().review[1].pid; } catch { return "qa-second-review"; } })();
// S145T's made-up states, asked for by name (seed.js answers them once S145T's seed change is in the branch).
const MORE = (...names) => ({ "qa.more": names.join(",") });
// The server's ticks an hour before the run's clock on the first review product: what "bf-ticks" gives.
const SRV_HOUR_OLD = { sigs: { [FIRST]: "current" }, at: T0 - 60 * 60000 };
// The server's ticks on the SECOND product, 2 minutes old (newer than the device's, 10 minutes) and an hour old (older).
const SRV_NEWER = { sigs: { [SECOND]: "current" }, at: T0 - 2 * 60000 };
const SRV_OLDER = { sigs: { [SECOND]: "current" }, at: T0 - 60 * 60000 };
// Puts the server's selection into bfCampaignList's answer, in the page, before the card opens. The answer is matched
// by its shape (own review list, totals, postingPaused) and gets `selection` only when it has none of its own (so a
// seed answer, "bf-ticks", always wins). Each selSave the card sends (seen as it is recorded in window.__log) becomes
// the server's copy, stamped with the page's clock, as the real server keeps it. Each answer keeps the copy it was
// first read with. Nothing is written or called by this; window.__log gets no entry from it.
const serverSel = (p, sel) => p.evaluate((sel) => {
  let cur = sel; const seen = new WeakMap(); const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const log = (window.__log = window.__log || []); const push = log.push;
  Object.defineProperty(log, "push", { configurable: true, writable: true, enumerable: false, value(...e) {
    for (const x of e) if (x && x.k === "call" && x.name === "bfCampaignSet" && x.value && x.value.action === "selSave") cur = { sigs: x.value.sigs || {}, at: Date.now(), ...(x.value.label ? { label: x.value.label } : {}) };
    return push.apply(this, e);
  } });
  const isList = (o) => o && typeof o === "object" && own(o, "review") && Array.isArray(o.review) && own(o, "totals") && own(o, "postingPaused");
  Object.defineProperty(Object.prototype, "selection", { configurable: true, enumerable: false,
    get() { if (!isList(this)) return undefined; if (!seen.has(this)) seen.set(this, cur); return seen.get(this); },
    set(v) { Object.defineProperty(this, "selection", { value: v, writable: true, enumerable: true, configurable: true }); } });
}, sel);

// ── J2: leaving by hiding the page and by another bottom tab ──
// The page hidden (he switched apps) and shown again; the page closed (pagehide). Both are what the browser sends.
const hide = (p) => p.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
const show = (p) => p.evaluate(() => { delete document.visibilityState; delete document.hidden; document.dispatchEvent(new Event("visibilitychange")); });
const pageHide = (p) => p.evaluate(() => { window.dispatchEvent(new Event("pagehide")); });
// Another bottom tab: the new app's Orders tab; the old app (no bottom tabs) takes the card off by its address.
const newOtherTab = (p) => p.quick(".nx-tab[data-tab=orders],.nx-side__i[data-tab=orders]");
const oldOtherTab = (p) => p.evaluate(() => { window.location.hash = ""; });
// A tick that does not wait for the screen to settle, so the leaving comes inside the 0.4 s save timer (0.1 s after).
const AFTER_TICK = 100;
const oldQuickTick = async (p) => { await p.quick("[data-testid^=row-]"); await p.wait(AFTER_TICK); };
const newQuickTick = async (p) => { await p.quick("[data-testid^=sel-]"); await p.wait(AFTER_TICK); };
// After leaving: well past the 0.4 s timer that outlives the card.
const gone = async (p, step) => { await p.wait(SEL_WAIT); await ui(p, step); };
// BF Candidates' Sneakers tab (bf-sneakers).
const oldSneakers = (p) => p.say("Sneakers");
const newSneakers = (p) => p.say("Sneakers", { in: "[aria-label='Candidate lists']" });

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
  { ...owner, expected: BFX, name: "bf open: open on To review, wait for the box work and the photo queue, leave",
    old: async (p) => { await oldBf(p); await p.wait(3000); await oldBfLeave(p); },
    new: async (p) => { await newBf(p); await p.wait(3000); await newLeave(p); } },
  { ...owner, expected: BFX, name: "bf open: each tab in turn (New, Approved, Posted, To review), then leave",
    old: async (p) => { await oldBf(p, "newArrivals"); for (const t of ["approved", "posted", "review"]) { await p.tap(`[data-testid=tab-${t}]`); await p.wait(1200); await ui(p, `tab ${t}`); } await oldBfLeave(p); },
    new: async (p) => { await newBf(p, "newArrivals"); for (const t of ["approved", "posted", "review"]) { await p.tap(".nx-seg__b", SEG[t]); await p.wait(1200); await ui(p, `tab ${t}`); } await newLeave(p); } },
  // A tab change with ticks: goTab clears the ticks (clearSel), and that empty selection is saved (selSave) and kept.
  { ...owner, expected: BFX, name: "bf open: Select, tick one, change to Approved (the tab change clears and saves the ticks)",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await settled(p, "after the save"); await p.tap("[data-testid=tab-approved]"); await settled(p, "tab approved"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await settled(p, "after the save"); await p.tap(".nx-seg__b", SEG.approved); await settled(p, "tab approved"); } },
  { ...owner, expected: BFX, name: "bf open: Select alone (clears the saved ticks), Done",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); await p.tap("[data-testid=select-toggle]"); await settled(p, "after the save"); } },
  { ...owner, expected: BFX, name: "bf open: Select, tick two, untick one (each tick saved)",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await settled(p, "after the save"); await oldTick(p, 1); await settled(p, "after the save"); await oldTick(p, 0); await settled(p, "after the save"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await settled(p, "after the save"); await newTick(p, 1); await settled(p, "after the save"); await newTick(p, 0); await settled(p, "after the save"); } },
  { ...owner, expected: BFX, name: "bf open: Select, tick two, Clear",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await oldTick(p, 1); await settled(p, "after the save"); await p.tap("[data-testid=bulk-clear]"); await settled(p, "after the save"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await newTick(p, 1); await settled(p, "after the save"); await p.tap("[data-testid=bulk-clear]"); await settled(p, "after the save"); } },
  { ...owner, expected: BFX, name: "bf open: Select, tick one, Show under 13 on (clears the ticks), then off",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await settled(p, "after the save"); await oldUnder(p); await p.wait(2000); await oldUnder(p); await settled(p, "after the save"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await settled(p, "after the save"); await newUnder(p); await p.wait(2000); await newUnder(p); await settled(p, "after the save"); } },
  { ...owner, expected: BFX, name: "bf open: Select, tick one and leave at once (the save on leaving)",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldTick(p, 0); await oldBfLeave(p); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newTick(p, 0); await newLeave(p); } },
  // Ticks kept on the phone, newer than the server's: tick, then the page is loaded afresh (the made-up database starts
  // again empty, the device keeps bf.card.ui), and the card is opened again: the phone's ticks go up on opening.
  { ...owner, expected: BFX, name: "bf open: ticks kept on the phone go up when the card opens again",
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

  // ── J1: the owner's SERVER selection, set up in the job (bf-ticks, and serverSel the same in both apps) ──
  // The server's ticks alone: the card shows them (opens in Select mode) and must not send them back.
  { ...owner, expected: BFX, name: "bf server ticks: open, wait, leave (shown, not sent back)", store: MORE("bf-ticks"),
    old: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(4000); await ui(p, "opened"); await oldBfLeave(p); },
    new: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(4000); await ui(p, "opened"); await newLeave(p); } },
  // "Select overwrites the server selection": the card is in Select mode with the server's ticks; Done clears them.
  { ...owner, expected: BFX, name: "bf server ticks: Done (Select's button) clears and saves over the server's ticks, leave", store: MORE("bf-ticks"),
    old: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(3000); await ui(p, "opened"); await p.tap("[data-testid=select-toggle]"); await settled(p, "after Done"); await oldBfLeave(p); },
    new: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(3000); await ui(p, "opened"); await p.tap("[data-testid=select-toggle]"); await settled(p, "after Done"); await newLeave(p); } },
  { ...owner, expected: BFX, name: "bf server ticks: change to Approved (the tab change clears and saves over them), leave", store: MORE("bf-ticks"),
    old: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(3000); await ui(p, "opened"); await p.tap("[data-testid=tab-approved]"); await settled(p, "tab approved"); await oldBfLeave(p); },
    new: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(3000); await ui(p, "opened"); await p.tap(".nx-seg__b", SEG.approved); await settled(p, "tab approved"); await newLeave(p); } },
  { ...owner, expected: BFX, name: "bf server ticks: tick a second product on top (both saved), leave", store: MORE("bf-ticks"),
    old: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(3000); await ui(p, "opened"); await oldTick(p, 1); await settled(p, "after the save"); await oldBfLeave(p); },
    new: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(3000); await ui(p, "opened"); await newTick(p, 1); await settled(p, "after the save"); await newLeave(p); } },
  // The server's copy NEWER than the device's: the server's wins, nothing is sent up.
  { ...owner, name: "bf server ticks newer than the device's: open, wait, leave (the server's win)", store: DEVICE_TICKS,
    old: async (p) => { await serverSel(p, SRV_NEWER); await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(4000); await ui(p, "opened"); await oldBfLeave(p); },
    new: async (p) => { await serverSel(p, SRV_NEWER); await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(4000); await ui(p, "opened"); await newLeave(p); } },
  // The server's copy OLDER than the device's: the device's ticks go up on opening, over the server's.
  { ...owner, name: "bf server ticks older than the device's: open, wait, leave (the device's go up)", store: DEVICE_TICKS,
    old: async (p) => { await serverSel(p, SRV_OLDER); await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(4000); await ui(p, "opened"); await oldBfLeave(p); },
    new: async (p) => { await serverSel(p, SRV_OLDER); await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(4000); await ui(p, "opened"); await newLeave(p); } },
  // Self-check J1: the server's ticks (newer than the device's) only in the new app; the old app has the device's
  // ticks alone and pushes them up, the new one shows the server's and sends nothing. Must be caught.
  { ...owner, name: "self-check bf server ticks: the server's selection in the new app only", expect: "different", store: DEVICE_TICKS,
    old: async (p) => { await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(4000); await ui(p, "opened"); await oldBfLeave(p); },
    new: async (p) => { await serverSel(p, SRV_NEWER); await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(4000); await ui(p, "opened"); await newLeave(p); } },

  // ── J2: leaving by hiding the page and by another bottom tab, inside the 0.4 s save timer ──
  { ...owner, expected: BFX, name: "bf leave by hiding: Select, tick one, the page hidden at once, wait, shown again",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldQuickTick(p); await hide(p); await gone(p, "hidden"); await show(p); await gone(p, "shown again"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newQuickTick(p); await hide(p); await gone(p, "hidden"); await show(p); await gone(p, "shown again"); } },
  { ...owner, expected: BFX, name: "bf leave by closing: Select, tick one, pagehide at once, wait",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldQuickTick(p); await pageHide(p); await gone(p, "pagehide"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newQuickTick(p); await pageHide(p); await gone(p, "pagehide"); } },
  { ...owner, expected: BFX, name: "bf leave by another tab: Select, tick one, another bottom tab at once, wait (the timer outlives the card)",
    old: async (p) => { await oldBf(p); await p.tap("[data-testid=select-toggle]"); await oldQuickTick(p); await oldOtherTab(p); await gone(p, "other tab"); },
    new: async (p) => { await newBf(p); await p.tap("[data-testid=select-toggle]"); await newQuickTick(p); await newOtherTab(p); await gone(p, "other tab"); } },
  { ...owner, expected: BFX, name: "bf leave by another tab with the server's ticks: tick one on top, another bottom tab at once, wait", store: MORE("bf-ticks"),
    old: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await p.say("Black Friday"); await p.wait(3000); await ui(p, "opened"); await oldQuickTick(p); await oldOtherTab(p); await gone(p, "other tab"); },
    new: async (p) => { await serverSel(p, SRV_HOUR_OLD); await ui(p, "before opening"); await open(p, "products.bf"); await p.wait(3000); await ui(p, "opened"); await newQuickTick(p); await newOtherTab(p); await gone(p, "other tab"); } },
  { ...owner, name: "bfc leave by another tab: open, another bottom tab at once, wait", store: KEPT_JOB,
    old: async (p) => { await oldCand(p); await oldOtherTab(p); await gone(p, "other tab"); },
    new: async (p) => { await newCand(p); await newOtherTab(p); await gone(p, "other tab"); } },
  { ...owner, name: "bfc leave by hiding: open, the page hidden at once, wait, shown again", store: KEPT_JOB,
    old: async (p) => { await oldCand(p); await hide(p); await gone(p, "hidden"); await show(p); await gone(p, "shown again"); },
    new: async (p) => { await newCand(p); await hide(p); await gone(p, "hidden"); await show(p); await gone(p, "shown again"); } },

  // ── S145T's other made-up states (J3: only the CALLS are compared, see the top) ──
  // bf-made: a finished photo under review in the queue; the status call on opening, and what the card does with it.
  { ...owner, expected: BFX, name: "bf queue: a finished photo in the queue (bf-made): open, wait for the status call, leave", store: MORE("bf-made"),
    old: async (p) => { await oldBf(p); await p.wait(4000); await ui(p, "waited"); await oldBfLeave(p); },
    new: async (p) => { await newBf(p); await p.wait(4000); await ui(p, "waited"); await newLeave(p); } },
  // bf-sneakers: shoes on BF Candidates' Sneakers tab; boxFind "auto" is called for them (0.8 s after the rows load).
  { ...owner, name: "bfc box work: shoes on the Sneakers tab (bf-sneakers): open Sneakers, wait for the box work, leave", store: MORE("bf-sneakers"),
    old: async (p) => { await oldCand(p); await oldSneakers(p); await p.wait(3000); await ui(p, "sneakers"); await oldCandLeave(p); },
    new: async (p) => { await newCand(p); await newSneakers(p); await p.wait(3000); await ui(p, "sneakers"); await newLeave(p); } },
];
