// ── THE SLOT LOOP, with the check in it (S102, 17 Dec 2026) ──────────────────
// Pure of I/O: everything that touches the website, TikTok or the disk comes in through `deps`, so the tests run the
// whole loop without a network and can never reach TikTok's post endpoint.
//
//   check(c)  -> { ok:true, caption } | { ok:false, hold:{kind,reason} }; THROWS CheckUnavailable when it could not run
//   post(c)   -> postOne's result: { ok, abort, held?, checkFailed?, reason?, unknown?, failed?, privacy? }
//                (postOne repeats the check right before its post call; a hold or a failed check there arrives as
//                 held / checkFailed)
//
// A HELD item does not count as an attempt: the run takes the next one, so bad items in a row never leave a slot short.
// A check that COULD NOT RUN stops the run at once, before any post: nothing is ever posted without a passed check.
import { CheckUnavailable } from "./tiktokCheck.mjs";

// maxHeld / scanMs bound how long a slot spends on items that do not pass (each costs website reads and a picture read):
// past either limit the slot ends short instead of walking the whole backlog. `skipInit` = keys held recently by an earlier
// run (poster's holds.json), `onHold(c, hold)` lets the poster remember a hold. Neither touches the ledger.
export async function slotLoop({ queue, ledger, want, pickNext, check, post, gap, sleep, log, touch = () => {}, onAbort = () => {}, maxHeld = 150, scanMs = 45 * 60000, now = Date.now, skipInit = [], onHold = () => {} }) {
  const run = { posted: 0, failed: [], held: [], checked: 0, skippedKnown: skipInit.length, costly: 0 };
  const skip = new Set(skipInit);
  let scanFrom = now();
  let tries = 0;
  const hold = (c, h, where) => { run.held.push({ key: c.key, kind: h.kind, reason: h.reason }); if (!h.cheap) run.costly++; skip.add(c.key); try { onHold(c, h); } catch { /* remembering is best effort */ } log(`HELD ${c.key} ${c.media} (${h.kind}${where ? `, ${where}` : ""}): ${h.reason}`); };
  while (run.posted < want && tries < want + 3) {
    if (run.costly >= maxHeld || now() - scanFrom > scanMs) { run.short = true; run.scanLimit = true; log(`TikTok: stopped looking after ${run.held.length} held item(s); ${run.posted} of ${want} posted`); break; }
    const c = pickNext(queue, ledger, ledger.last?.media, skip);
    if (!c) { run.short = true; log(`TikTok: no more postable items; ${run.posted} of ${want} posted (${run.held.length} held)`); break; }
    let chk;
    try { chk = await check(c); run.checked++; }
    catch (e) {
      if (!(e instanceof CheckUnavailable)) throw e;
      run.checkFailed = e.message; run.reason = e.message; run.stopped = e.message;
      log(`TikTok run stopped: ${e.message}. Nothing was posted without a check.`);
      break;
    }
    if (!chk.ok) { hold(c, chk.hold); continue; }
    const r = await post(c);
    touch();
    if (r.held) { hold(c, r.held, "re-checked just before posting"); continue; }
    if (r.checkFailed) { run.checkFailed = r.reason; run.reason = r.reason; run.stopped = r.reason; break; }
    tries++; scanFrom = now();
    if (r.failed) run.failed.push(r.failed);
    if (r.abort || r.unknown) { run.reason = r.reason; await onAbort(r, run); break; }
    if (r.ok) { run.posted++; run.privacy = r.privacy; if (run.posted < want) { await sleep(gap()); scanFrom = now(); } }
    else skip.add(c.key);
  }
  return run;
}
