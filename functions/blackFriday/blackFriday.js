// ─── BLACK FRIDAY 2026 — the card's callables (Junid only, v3) ───────────────
// bfCampaignList  one section of the card (main = 13+ on hand, under = the
//                 rest, loaded only when Junid flips "Show under 13").
// bfCampaignSet   one tap on one product: approve, reject, back to review,
//                 choose its photo; "Approve all 30+"; approve a category's
//                 AI look; the schedule (preview, confirm, clear).
//                 (view "head" / "pages": the precomputed list, cardIndex.js)
// bfGenerate      (generate.js) one AI photo for one product, on Junid's tap.
// Server-only node (no database rule): the Admin SDK behind the super-admin gate.
//
// NOTHING POSTS WITHOUT A SCHEDULE: schedule/plan (albums made from the
// approved products, by stock price and kind) exists only after Junid confirms
// a schedule, and is recomputed after every tap that changes what is approved.
//
// Deploy BY NAME:
//   firebase deploy --only functions:bfCampaignList,functions:bfCampaignSet,functions:bfGenerate
"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const core = require("./core.cjs");
const naLib = require("./na.cjs");
const restockLib = require("../newArrivals/restock.cjs");
const naCore = require("../newArrivals/core.cjs");
const { isSuperAdminToken } = require("../lib/super-admins.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

// invoker "public": a callable's Cloud Run service must allow allUsers to invoke (auth is checked in code).
const callableOpts = { region: "europe-west1", memory: "512MiB", timeoutSeconds: 300, invoker: "public" };
const POSTING_PAUSE = "new_arrivals/pause/posting/paused";
// The Black Friday SALE's posted record (the poster's bf_sales_2026/posted/{pid}): a sale-posted product counts as
// posted for normal posting too, so the card lists it under Posted (Junid, 30 Nov 2026).
const SALE_POSTED = "bf_sales_2026/posted";

function assertJunid(request) {
  if (!isSuperAdminToken(request.auth && request.auth.token)) throw new HttpsError("permission-denied", "The Black Friday card is Junid's.");
}

const val = async (db, path) => (await db.ref(path).once("value")).val();
// COST (Junid, 3 Dec 2026): the card's list is rebuilt on every change to the campaign — 544 times on 2 Dec,
// most of them the website status of ONE product — and every rebuild downloaded every campaign node again
// (picks 531 KB, items/main 335 KB, photos, posted, idx, web …: 0.7 GB that day). `held` reads the same node
// through lib/etag-read.cjs: the database is asked on EVERY call whether the copy this instance holds is still
// the value, and sends the node only when it is not. Same value, every time; any doubt is the plain read above.
const etagRead = require("../lib/etag-read.cjs");
const held = (db, path) => etagRead.read(db, path, () => val(db, path));

// The under-13 rows the main view needs (an approval with no main row; a New Arrival built under 13) were read
// one product at a time on every rebuild: ~400 reads a rebuild, 223,000 on 2 Dec. items/under is written by ONE
// writer, the 05:00 build (marathon-group-poster bin/bf-build.mjs), in the SAME atomic update as meta.builtAt —
// so a row read under one builtAt is the row until builtAt changes. Kept per instance, per build; a campaign
// with no builtAt is read as before.
// (All three memos below are per database object: one in a function instance, one per fake in a test.)
const memoOf = (store, db, make) => { let m = store.get(db); if (!m) { m = make(); store.set(db, m); } return m; };
const underMemos = new WeakMap();
function underReader(db, meta) {
  const builtAt = meta && meta.builtAt != null ? String(meta.builtAt) : null;
  if (!builtAt) return (pid) => val(db, `${core.ROOT}/items/under/${pid}`);
  const underMemo = memoOf(underMemos, db, () => ({ builtAt: null, rows: new Map() }));
  if (underMemo.builtAt !== builtAt) { underMemo.builtAt = builtAt; underMemo.rows = new Map(); }
  const rows = underMemo.rows; // this build's map: a read that lands after the next build fills the old map, never the new
  return async (pid) => {
    if (rows.has(pid)) return structuredClone(rows.get(pid));
    const row = await val(db, `${core.ROOT}/items/under/${pid}`);
    rows.set(pid, row);
    return structuredClone(row);
  };
}
// items/main, items/under (whole — the Show-under-13 view) and idx are written ONLY by that same build, in that
// same atomic update, so they too are the build's for as long as meta.builtAt is: 335 KB + 95 KB a rebuild that
// no longer travel at all. The JSON text is kept and parsed per call, so every caller gets its own objects.
const builtMemos = new WeakMap();
function builtReader(db, meta) {
  const builtAt = meta && meta.builtAt != null ? String(meta.builtAt) : null;
  if (!builtAt) return (part) => held(db, `${core.ROOT}/${part}`);
  const builtMemo = memoOf(builtMemos, db, () => ({ builtAt: null, text: new Map() }));
  if (builtMemo.builtAt !== builtAt) { builtMemo.builtAt = builtAt; builtMemo.text = new Map(); }
  const text = builtMemo.text;
  return async (part) => {
    if (text.has(part)) return etagRead.fromRest(text.get(part)); // a list with missing indices: holes, as the SDK gave it
    const v = await val(db, `${core.ROOT}/${part}`);
    text.set(part, JSON.stringify(v === undefined ? null : v));
    return v;
  };
}
// The groups an album reached, kept per album AND per send: the posting brain writes brain/albums/{key} (with
// its groups) and posted/{pid}.at in one atomic update (bin/bf-brain.mjs), so the groups of album K are the
// groups read before for as long as the newest posted.at pointing at K is the same. A resumed album has a new at.
const groupsMemos = new WeakMap(); // db → Map(albumKey → { stamp, names })
const GROUPS_MEMO_MAX = 4000;
// PRICE LOOKS WRONG (Junid, 3 Dec 2026; lib/price-sanity.mjs): never approved or posted until the price is fixed.
const priceWrong = async (db, pid) => (await import("../lib/price-sanity.mjs")).readPriceLooksWrong((p) => val(db, p), pid);
let naP = null;
const naMod = () => (naP ||= require("../newArrivals/newArrivals.js"));

/** The permanent approval record: approvals/{pid}/{at} (never overwritten, never cleared by the 05:00 build). */
async function ledger(db, pid, pick) {
  const r = core.approvalRecord(pid, pick);
  if (!r || !r.at) return;
  // Written once: a later write for the same approval never rewrites the record.
  const ref = db.ref(`${core.ROOT}/approvals/${pid}/${r.at}`);
  if ((await ref.once("value")).val()) return;
  await ref.set(r);
}

// POSTED: WHEN AND TO WHICH GROUPS (Junid, 30 Nov 2026). Each Posted row carries the groups its last campaign album
// reached — read per album (brain/albums/{key}/groups, written by the posting brain), never a whole node; one read
// per album, so ~30 products cost one read. Read only; nothing about posting changes.
async function withPostedGroups(db, v, posted) {
  const rows = (v && Array.isArray(v.posted) ? v.posted : []);
  const keyOf = (pid) => { const k = posted[pid] && posted[pid].album; return typeof k === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(k) ? k : null; };
  const keys = [...new Set(rows.map((r) => keyOf(r.pid)).filter(Boolean))];
  const names = new Map();
  // The newest send that points at each album (see groupsMemo above); 0 = no usable stamp, read as before.
  // Over EVERY posted record, not only this view's rows: a send to the same album from a product of the other
  // section (main / under 13) moves the album's groups too, and this view's rows must not keep the older names.
  const stamp = new Map();
  for (const pid of Object.keys(posted || {})) { const k = keyOf(pid); if (k) stamp.set(k, Math.max(stamp.get(k) || 0, Number(posted[pid] && posted[pid].at) || 0)); }
  const groupsMemo = memoOf(groupsMemos, db, () => new Map());
  const todo = [];
  for (const k of keys) {
    const m = groupsMemo.get(k);
    if (m && stamp.get(k) > 0 && m.stamp === stamp.get(k)) names.set(k, m.names); else todo.push(k);
  }
  for (let i = 0; i < todo.length; i += 20) {
    await Promise.all(todo.slice(i, i + 20).map(async (k) => {
      let failed = false;
      const g = await val(db, `${core.ROOT}/brain/albums/${k}/groups`).catch(() => { failed = true; return null; });
      const list = Array.isArray(g) ? g : g && typeof g === "object" ? Object.values(g) : [];
      names.set(k, list.filter((x) => x && x.ok).map((x) => String(x.name || x.jid || "").slice(0, 60)).filter(Boolean));
      // A read that failed is never kept: the next rebuild asks again.
      if (!failed && stamp.get(k) > 0) {
        if (groupsMemo.size >= GROUPS_MEMO_MAX) groupsMemo.clear();
        groupsMemo.set(k, { stamp: stamp.get(k), names: names.get(k) });
      }
    }));
  }
  for (const r of rows) { const k = keyOf(r.pid); if (k && names.has(k)) { r.postedGroups = names.get(k).slice(0, 12); r.postedGroupsN = names.get(k).length; } }
}

/** One section, read narrowly: that section's products and the small decision nodes (never `decisions`). */
async function list(db, section = "main", nowMs = Date.now()) {
  if (!core.SECTIONS.includes(section)) throw new HttpsError("invalid-argument", "main or under.");
  // brain/sending: only the markers of an album being sent right now (cleared with its record) — a handful at most.
  const parts = ["meta", `items/${section}`, "picks", "photos", "posted", "styles", "stats", "schedule", "idx", "brain/sent", "repost", "web", "brain/sending"];
  // meta first: its builtAt names the 05:00 build that items/{section} and idx belong to (builtReader above).
  const meta = await held(db, `${core.ROOT}/meta`);
  const built = builtReader(db, meta);
  const readPart = (p) => (p === "meta" ? meta : p === "idx" || p === `items/${section}` ? built(p) : held(db, `${core.ROOT}/${p}`));
  const [vals, paused, lanes, salePosted] = await Promise.all([
    Promise.all(parts.map(readPart)),
    val(db, POSTING_PAUSE).catch(() => null),
    naLib.windowLanes(db, nowMs),
    held(db, SALE_POSTED),
  ]);
  const node = { meta: vals[0], items: { [section]: vals[1] }, picks: vals[2], photos: vals[3], posted: vals[4], styles: vals[5], stats: vals[6], schedule: vals[7], idx: vals[8], brain: { sent: vals[9], sending: vals[12] }, repost: vals[10], web: vals[11], salePosted };
  const picks = node.picks || {};
  const naSet = new Set(lanes.keys());
  // The Approved tab shows EVERY approval: on the main view, approvals with no main row (under-13, or a
  // New Arrival uploaded after the build) are read one by one — or made from the pick itself.
  const extraApproved = {};
  let naRows = [];
  if (section === "main") {
    const other = Object.entries(picks).filter(([pid, p]) => core.isApproved(p, (node.photos || {})[pid]) && !(node.items.main || {})[pid]);
    const underRow = underReader(db, node.meta);
    const rows = await Promise.all(other.map(([pid]) => underRow(pid)));
    other.forEach(([pid, p], i) => {
      extraApproved[pid] = rows[i] || { name: p.name || pid, price: p.price, kind: p.kind || "clothing", sizes: p.sizes || "", photo: p.shown || null, qty: 0 };
    });
    naRows = await naLib.naTab(db, { lanes, items: { main: node.items.main || {} }, picks, photos: node.photos || {}, nowMs, na: naMod(), underRow });
  }
  const v = core.viewSection(node, section, { postingPaused: paused === true, extraApproved, naSet, naRows, nowMs });
  // The CURRENT stock price on every row he can act on (New Arrivals, To review, Approved): never a saved copy.
  await naLib.livePrices(db, [...["newArrivals", "review", "approved"].flatMap((k) => (Array.isArray(v[k]) ? v[k] : [])), ...(v.posted || []).filter((r) => r.needsApproval)]);
  await withPostedGroups(db, v, node.posted || {});
  // The restock window (settings/restockWindowDays, default 40): the card's New Arrivals title says it.
  v.restockWindowDays = await restockLib.readWindowDays(db, nowMs).catch(() => restockLib.DEFAULT_WINDOW_DAYS);
  return v;
}

// ── New Arrivals: their taps go through New Arrivals' own moves; the pick mirrors the item ──
/** Is this product handled as a New Arrival (in the New Arrivals queue, in the window or already mirrored)? → status | null */
async function naStatus(db, pid, nowMs, sig = null) {
  const status = await val(db, `${naCore.ITEMS}/${pid}/status`);
  if (!status) return null;
  const [pick, restockAt, lastReceive] = await Promise.all([val(db, `${core.ROOT}/picks/${pid}`), val(db, `${naCore.ITEMS}/${pid}/restockAt`),
    val(db, `${restockLib.LAST}/${pid}/firstAt`)]);
  // RECEIVED AGAIN at Central inside the window (Junid, 5 Dec 2026): a New Arrival again, its taps go New Arrivals' way.
  const received = Number(restockAt) > 0 && await restockLib.inWindow(db, Number(restockAt), nowMs);
  // A decision made on the Black Friday card before (not mirrored) stays a Black Friday decision: its taps go the old way
  // — unless the product was received again after it.
  if (pick && pick.state && pick.src !== "na" && !(received && Number(restockAt) > (Number(pick.at) || 0))) return null;
  if (String(pid) >= naCore.windowStartKey(nowMs) || received) return status;
  // TAPPED THE WAY IT WAS LISTED (S40, 6 Dec 2026): the New Arrivals tab lists every waiting product received at Central
  // in the restock window — the upload's own receive too (na.cjs windowLanes) — with its New Arrivals photo. Its Approve
  // goes New Arrivals' way, so the photo the card showed is compared with the New Arrivals photo it was loaded from
  // (never with the Black Friday photo layer, which it never had: "its photo changed" every time).
  const waiting = naCore.NEW_LANES.includes(status);
  if (waiting && Number(lastReceive) > 0 && await restockLib.inWindow(db, Number(lastReceive), nowMs)) return status;
  // The card showed a New Arrivals photo of this waiting item ("na", or one of its generations): New Arrivals approves it.
  if (waiting && sig && (sig === "na" || (core.GEN_RE.test(String(sig)) && await val(db, `${naCore.ITEMS}/${pid}/generations/${sig}/url`)))) return status;
  return pick && pick.src === "na" ? status : null;
}
const naRefusal = (r) => {
  const why = (r && r.skipped && r.skipped[0] && r.skipped[0].why) || (r && r.why) || "not saved";
  return /price/i.test(String(why)) ? core.NO_PRICE : why; // one wording on every row: "No price, set price first"
};
/**
 * One New Arrivals tap. action: approve (sig: "current" = the app photo, a genId = that New Arrivals photo,
 * none = its main photo), reject (skip), reset (back to review). → { refusal } | { prev, pick, noop }
 */
async function naTap(db, pid, action, { sig = null, status }, uid, nowMs) {
  const na = naMod()._internals;
  const prev = await val(db, `${core.ROOT}/picks/${pid}`);
  let r = null;
  try {
    if (action === "approve") {
      if (naCore.APPROVED_LANES.includes(status)) {
        // Already approved in New Arrivals: make sure the pick (and its record) caught up, then nothing to do.
        const m = await naLib.mirror(db, pid, nowMs, { na: naMod(), ledger });
        return { noop: true, prev, pick: m.pick || prev };
      }
      if (sig === "current") { r = await na.useCurrent(db, { pid }, uid, nowMs); if (!r.approved.length) return { refusal: naRefusal(r) }; }
      else {
        r = await na.approve(db, { pids: [pid], ...(sig && core.GEN_RE.test(String(sig)) ? { genId: sig } : {}) }, uid, nowMs);
        if (!r.approved.length) {
          const why = naRefusal(r);
          return { refusal: /no generated photo/.test(why) ? "it has no AI photo yet — tap Use current photo, or Generate" : why };
        }
      }
    } else if (action === "reject") {
      if (status === "skipped") { const m = await naLib.mirror(db, pid, nowMs, { na: naMod(), ledger }); return { noop: true, prev, pick: m.pick || prev }; }
      if (naCore.APPROVED_LANES.includes(status)) { const u = await na.unapprove(db, { pid }, uid, nowMs); if (!u.ok) return { refusal: u.why }; }
      r = await na.skip(db, { pids: [pid] }, uid, nowMs);
      if (!r.skippedPids.length) return { refusal: naRefusal(r) };
    } else {
      if (naCore.APPROVED_LANES.includes(status)) { r = await na.unapprove(db, { pid }, uid, nowMs); if (!r.ok) return { refusal: r.why }; }
      else if (status === "skipped") { r = await na.restore(db, { pids: [pid] }, uid, nowMs); if (!r.restored.length) return { refusal: naRefusal(r) }; }
      else return { noop: true, prev, pick: prev };
    }
  } catch (e) { return { refusal: String((e && e.message) || e).replace(/^.*? — /, "") }; }
  const m = await naLib.mirror(db, pid, nowMs, { na: naMod(), ledger });
  return { prev, pick: m.pick, noop: false };
}
/** A New Arrival's row after a tap, for the card to patch in place. */
async function naRowAfter(db, pid, pick, nowMs) {
  if (pick && pick.state === "approved") {
    const built = (await val(db, `${core.ROOT}/items/main/${pid}`)) || (await val(db, `${core.ROOT}/items/under/${pid}`));
    const it = built || { name: pick.name, price: pick.price, kind: pick.kind, sizes: pick.sizes, photo: pick.shown, qty: 0 };
    const [sent, repost, web, posted, sale, sending] = await Promise.all([val(db, `${core.ROOT}/brain/sent/${pid}`), val(db, `${core.ROOT}/repost/${pid}`), val(db, `${core.ROOT}/web/${pid}`),
      val(db, `${core.ROOT}/posted/${pid}`), val(db, `${SALE_POSTED}/${pid}`), val(db, `${core.ROOT}/brain/sending/${pid}`)]);
    const row = core.viewItem(pid, it, { pick, photo: null, nowMs, sent, repost, na: true, web, posted, sale, sending });
    await naLib.livePrices(db, [row]);
    return row;
  }
  if (pick && pick.state === "rejected") return null;
  const built = (await val(db, `${core.ROOT}/items/main/${pid}`)) || (await val(db, `${core.ROOT}/items/under/${pid}`));
  const base = built || await naLib.liveRow(db, pid, nowMs, naMod(), { allowBag: !!(await val(db, `${core.ROOT}/naExtra/${pid}`).catch(() => null)) });
  if (!base) return null;
  const row = naLib.viewNaRow(pid, base, await naLib.naFields(db, pid), { nowMs });
  await naLib.livePrices(db, [row]);
  return row;
}

// ── RECEIVED AGAIN: ONE APPROVAL SETTLES IT, AND IT POSTS ONCE (S44, 9 Dec 2026) ──
// Junid, 5 Dec: every receive at Central lists the product on the New Arrivals tab again, "so he sees it, makes
// the photo and advertises it". Two things then went wrong for a product he had approved before the receive:
//   1. its Approve was "already approved" (the same photo) — nothing was written, so the row never left the list;
//   2. the posting brain posts a product ONCE and again only after a Repost (Junid, 26 Nov) — so even an approval
//      that did go through (New Arrivals' own move) was listed under Posted and never went to the groups.
// So: the tap is a new approval (core.approveMutator, receivedAt), and when the product was posted before this
// receive, that approval queues ONE post through the Repost record the brain already reads (repost/{pid}). One
// receive = one approval = one post: the post moves `last` past the receive, so nothing repeats. Nothing here
// posts by itself and no posting code changes.
/**
 * When the product was last RECEIVED AGAIN at Central inside the window (the list's own rule, na.cjs naTab), else 0.
 * A read that fails THROWS — it is never taken for "not received": before an approval that stops the tap (nothing
 * written, he taps again); after one, queueReceivedPost tries again and records a failure.
 */
async function receivedAgainAt(db, pid, nowMs) {
  const [firstAt, again, seenAt, firstSeenAt] = await Promise.all(["firstAt", "restock", "seenAt", "firstSeenAt"].map((k) => val(db, `${restockLib.LAST}/${pid}/${k}`)));
  if (again !== true || !(Number(firstAt) > 0) || !(await restockLib.inWindow(db, Number(firstAt), nowMs))) return 0;
  return restockLib.settledFrom({ firstAt, seenAt, firstSeenAt }); // the device's time, never later than the server first saw it
}
/**
 * For an approval made AFTER the product's last receive, of a product last posted BEFORE that receive: one
 * Repost is queued ({ at, by, auto: "received", approvedAt, receivedAt }). Never for a product not posted yet
 * (it posts by itself), one already posted since the receive, or one with a Repost waiting. Asked ONLY for an
 * approval that was just written — never on an "already approved" tap, which must stay a tap that does nothing
 * (61 products approved after a receive before this existed sit under Posted: a stray tap must not post them).
 * → true when queued
 */
async function repostForReceive(db, pid, pick, uid, nowMs, receivedAt = null) {
  if (!pick || pick.state !== "approved") return false;
  const got = receivedAt === null ? await receivedAgainAt(db, pid, nowMs) : Number(receivedAt) || 0;
  if (!(got > 0) || !(Number(pick.at) > got)) return false;
  const [sent, posted, sale, sending] = await Promise.all([val(db, `${core.ROOT}/brain/sent/${pid}`), val(db, `${core.ROOT}/posted/${pid}`),
    val(db, `${SALE_POSTED}/${pid}`), val(db, `${core.ROOT}/brain/sending/${pid}`)]);
  const ref = db.ref(`${core.ROOT}/repost/${pid}`);
  const pre = (await ref.once("value")).val();
  const due = (rp) => {
    const p = core.postingOf(sent, rp, posted, { sale, sending });
    return p.postedBrain && !p.repostQueued && got > Math.max(Number(p.postedLast) || 0, Number(p.sendingAt) || 0); // not posted (or going) since the receive
  };
  if (!due(pre)) return false;
  // In a transaction: a Repost Junid presses at the same moment is never overwritten (null first = the cold cache).
  const res = await ref.transaction((cur) => (due(cur === null ? pre : cur) ? { at: nowMs, by: uid || null, auto: "received", approvedAt: Number(pick.at), receivedAt: got } : undefined));
  const mine = !!(res && res.committed && res.snapshot && (res.snapshot.val() || {}).auto === "received" && Number(res.snapshot.val().at) === nowMs);
  if (mine) await log(db, { at: nowMs, by: uid || null, action: "repostReceived", pid }).catch(() => {});
  return mine;
}
/**
 * repostForReceive for a tap: tried up to three times; a failure never fails the approval — it is logged, and
 * Repost on the Approved/Posted tab is the way to send it then. → true when queued
 */
async function queueReceivedPost(db, pid, pick, uid, nowMs, receivedAt = null) {
  let err = null;
  for (let i = 0; i < 3; i++) {
    try { return await repostForReceive(db, pid, pick, uid, nowMs, receivedAt); }
    catch (e) { err = e; await new Promise((r) => setTimeout(r, 150 * (i + 1))); }
  }
  console.error(`bf: post of ${pid} after its receive NOT queued — ${err && err.message}`);
  // On record too (the row has left the list by now): decisions carries it, so a missed post can be found and sent with Repost.
  await log(db, { at: nowMs, by: uid || null, action: "repostReceivedFailed", pid, why: String((err && err.message) || "").slice(0, 200) }).catch(() => {});
  return false;
}
/**
 * Undo of that approval takes its own queued post back: only the one this approval queued, only while it is still
 * waiting (a record the brain already posted from stays, as the record of that post), never a Repost he pressed.
 * → the record taken back, or null
 */
async function unqueueRepost(db, pid, expectAt) {
  const ref = db.ref(`${core.ROOT}/repost/${pid}`);
  const pre = (await ref.once("value")).val();
  const ours = (rp) => !!rp && rp.auto === "received" && Number(rp.approvedAt) === Number(expectAt);
  if (!ours(pre)) return null;
  const [sent, posted, sale, sending] = await Promise.all([val(db, `${core.ROOT}/brain/sent/${pid}`), val(db, `${core.ROOT}/posted/${pid}`),
    val(db, `${SALE_POSTED}/${pid}`), val(db, `${core.ROOT}/brain/sending/${pid}`)]);
  if (!core.postingOf(sent, pre, posted, { sale, sending }).repostQueued) return null;
  const res = await ref.transaction((cur) => (ours(cur === null ? pre : cur) ? null : undefined));
  return res && res.committed ? pre : null; // what was taken back (put back if the Undo then does not go through)
}
/** The Undo did not go through after all: the post it took back waits again (only if nothing took its place). */
async function requeueRepost(db, pid, rec) {
  if (!rec) return;
  const ref = db.ref(`${core.ROOT}/repost/${pid}`);
  const pre = (await ref.once("value")).val();
  if (pre) return;
  await ref.transaction((cur) => (cur ? undefined : rec));
}

/** A transaction safe on a Cloud Function's cold first callback (the node is never deleted: core.withRev). */
async function revTransaction(ref, mut, out) {
  const pre = (await ref.once("value")).val();
  return ref.transaction((cur) => {
    for (const k of Object.keys(out)) delete out[k];
    const base = cur === null ? pre : cur;
    out.base = base; // what the node was, for Undo
    const next = mut(base);
    return next === undefined ? undefined : core.withRev(next, base);
  });
}

/** Recompute schedule/plan. No confirmed schedule → no plan → nothing posts. */
async function replan(db, nowMs) {
  const s = await val(db, `${core.ROOT}/schedule`);
  if (!s || !s.confirmedAt) return null;
  const [picks, photos, posted] = await Promise.all(["picks", "photos", "posted"].map((p) => val(db, `${core.ROOT}/${p}`)));
  const plan = core.planAlbums(core.albumsOf(core.toPost(picks, photos, posted)), s, nowMs, s.plan || {}, posted || {});
  await db.ref(`${core.ROOT}/schedule`).update({ plan: Object.keys(plan).length ? plan : null, planAt: nowMs });
  return plan;
}

const log = (db, row) => db.ref(`${core.ROOT}/decisions`).push().set(row);

/**
 * The product's row from main or under — or, for a New Arrival not in the
 * build, made from the product now (section "newArrivals"). → { item, section }
 */
async function findItem(db, pid, hint, nowMs = Date.now()) {
  const order = core.SECTIONS.includes(hint) ? [hint, ...core.SECTIONS.filter((s) => s !== hint)] : core.SECTIONS;
  for (const section of order) {
    const item = await val(db, `${core.ROOT}/items/${section}/${pid}`);
    // Approve checks the product's CURRENT stock price (Junid, 11 Dec 2026), never the build's copy.
    if (item) { const live = await naLib.livePrice(db, pid); return { item: live === undefined ? item : { ...item, price: live }, section }; }
  }
  const na = await naLib.campaignRowOfNa(db, pid, nowMs, naMod()).catch(() => null);
  if (na) return { item: na, section: "newArrivals" };
  return { item: null, section: null };
}

/**
 * Is this the id of a Black Friday photo of the product (his own photo, or one made by Black Friday's
 * Generate)? Then an Approve of it is a Black Friday decision even on a New Arrival — New Arrivals'
 * own approve knows only its own photos. Pure on the photo node.
 */
const bfPhotoSig = (photo, sig) => !!sig && core.GEN_RE.test(String(sig)) && !!(photo && photo.gens && photo.gens[sig] && photo.gens[sig].url);
/** A New Arrival approved through Black Friday is still a New Arrival on the card and to the poster. */
const sectionFor = (sec, pid, status) => (status ? "newArrivals" : sec);
/**
 * The tab the approval was made from (Junid, 21 Nov): a product shows on the New Arrivals tab only while it is in the
 * 20-day window with a New Arrivals status; anywhere else (To review) it is a Normal approval. Pure.
 */
const sourceFor = (pid, status, nowMs) => (status && String(pid) >= naCore.windowStartKey(nowMs) ? "new_arrivals" : "normal");

async function tap(db, { action, pid, section, use, genId, sig, app = false, approve = false }, uid, nowMs) {
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Which product?");
  if (!["approve", "reject", "reset", "use"].includes(action)) throw new HttpsError("invalid-argument", "approve, reject, reset or use.");
  if (action === "approve" || approve === true) {
    const wrong = await priceWrong(db, pid);
    if (wrong) return { ok: false, pid, refusal: wrong };
  }
  const out = {};
  const pickRef = db.ref(`${core.ROOT}/picks/${pid}`);
  const photoNow = await val(db, `${core.ROOT}/photos/${pid}`);
  const bfOwn = action === "approve" && bfPhotoSig(photoNow, sig);
  let naNow = bfOwn || action === "use" ? await val(db, `${naCore.ITEMS}/${pid}/status`) : null;
  if (action !== "use" && !bfOwn) {
    const status = await naStatus(db, pid, nowMs, action === "approve" ? sig : null);
    if (status) {
      const r = await naTap(db, pid, action, { sig, status }, uid, nowMs);
      if (r.refusal) return { ok: false, pid, refusal: r.refusal };
      if (!r.noop) await log(db, { at: nowMs, by: uid || null, action, pid, src: "na" });
      if (action === "approve" && !r.noop) await queueReceivedPost(db, pid, r.pick, uid, nowMs);
      const undo = (action === "approve" || action === "reject") && !r.noop ? { [pid]: { prev: r.prev || null, expectAt: r.pick ? Number(r.pick.at) : nowMs } } : null;
      return { ok: true, pid, noop: !!r.noop, rejected: !!(r.pick && r.pick.state === "rejected"), undo, row: await naRowAfter(db, pid, r.pick, nowMs) };
    }
  }
  const { item, section: found } = await findItem(db, pid, section, nowMs);
  const sec = sectionFor(found, pid, naNow);
  if ((action === "use" || action === "approve") && !item) throw new HttpsError("not-found", "That product is not in the campaign.");
  let approvedToo = false;
  if (action === "use") {
    if (!["current", "generated"].includes(use)) throw new HttpsError("invalid-argument", "Use the current photo or a generated one.");
    if (genId !== undefined && genId !== null && !core.GEN_RE.test(String(genId))) throw new HttpsError("invalid-argument", "Which generated photo?");
    // (read before the photo is changed: a failed read stops the tap with nothing written)
    const receivedAt = approve === true ? await receivedAgainAt(db, pid, nowMs) : 0;
    const res = await revTransaction(db.ref(`${core.ROOT}/photos/${pid}`), core.useMutator({ use, genId: genId || null, app: app === true }, out), out);
    // On the Approved tab "Use this photo" approves it in the same tap (the approved photo is what posts).
    if (approve === true && !out.refusal) {
      const photo = res && res.committed ? res.snapshot.val() : await val(db, `${core.ROOT}/photos/${pid}`);
      const o2 = {};
      const r2 = await revTransaction(pickRef, core.approveMutator({ item, section: sec, photo, uid, nowMs, source: sourceFor(pid, naNow, nowMs), receivedAt }, o2), o2);
      if (o2.refusal) return { ok: false, pid, refusal: o2.refusal };
      if (r2 && r2.committed && !o2.noop) { out.base = o2.base; out.noop = false; approvedToo = true; await ledger(db, pid, r2.snapshot.val()).catch(() => {}); }
      if (approvedToo) await queueReceivedPost(db, pid, r2.snapshot.val(), uid, nowMs, receivedAt);
    }
  } else if (action === "approve") {
    const photo = photoNow;
    if (sig !== undefined && sig !== null && !core.SIG_OK(sig)) throw new HttpsError("invalid-argument", "Which photo?");
    const receivedAt = await receivedAgainAt(db, pid, nowMs);
    const res = await revTransaction(pickRef, core.approveMutator({ item, section: sec, photo, uid, nowMs, seenSig: sig || null, source: sourceFor(pid, naNow, nowMs), receivedAt }, out), out);
    // The record is of the approval as committed (a later tap may already have changed the pick).
    const wrote = !!(res && res.committed && !out.noop && !out.refusal);
    if (wrote) await ledger(db, pid, res.snapshot.val()).catch(() => {});
    if (wrote) await queueReceivedPost(db, pid, res.snapshot.val(), uid, nowMs, receivedAt);
  } else if (action === "reject") {
    await revTransaction(pickRef, core.rejectMutator({ item, section: sec, uid, nowMs }, out), out);
  } else {
    await revTransaction(pickRef, core.resetMutator(out), out);
  }
  // THE REAL GUARD (S40): the photo he is approving truly changed after he looked — refused, and the row comes back
  // with the photo it shows now, so the card reloads that one card in place (no scroll, no refresh).
  const stale = !!out.stale;
  if (stale && naNow === null) naNow = await val(db, `${naCore.ITEMS}/${pid}/status`); // so a New Arrival comes back as its New Arrivals row
  if (out.refusal && !stale) return { ok: false, pid, refusal: out.refusal };
  if (!out.noop && !stale) {
    await log(db, { at: nowMs, by: uid || null, action, pid, ...(use ? { use } : {}), ...(genId ? { genId } : {}) });
    await replan(db, nowMs);
  }
  const [[pick, photo, posted, styles, sent, repost, web, sending], sale] = await Promise.all([
    Promise.all([`picks/${pid}`, `photos/${pid}`, `posted/${pid}`, "styles", `brain/sent/${pid}`, `repost/${pid}`, `web/${pid}`, `brain/sending/${pid}`].map((p) => val(db, `${core.ROOT}/${p}`))),
    val(db, `${SALE_POSTED}/${pid}`),
  ]);
  const undo = !stale && (action === "approve" || action === "reject" || approvedToo) && !out.noop ? { [pid]: { prev: out.base || null, expectAt: nowMs } } : null;
  const head = stale ? { ok: false, pid, refusal: out.refusal, stale: true } : { ok: true, pid, noop: !!out.noop };
  // A New Arrival still waiting (no Black Friday decision): its row is the New Arrivals row, with the photo layer.
  if (naNow && naCore.NEW_LANES.includes(naNow) && !(pick && pick.state)) {
    const f = await naLib.naFields(db, pid);
    return { ...head, rejected: false, undo, row: naLib.viewNaRow(pid, item, f, { nowMs, photo }) };
  }
  return { ...head, rejected: core.isRejected(pick), undo, row: item ? core.viewItem(pid, item, { pick, photo, posted, styles: styles || {}, nowMs, sent, repost, na: !!naNow, web, sale, sending }) : null };
}

/** Is the photo a card row showed (its sig) flagged "blurred bottom"? Keyed reads of one flag. → boolean */
async function blurredSig(db, pid, sig) {
  const s = String(sig || "");
  if (!s || s === "current") return false;
  if (s === "na") {
    const cur = await val(db, `${naCore.ITEMS}/${pid}/currentGen`);
    return !!cur && naCore.isBlurredGen({ qualityFlag: await val(db, `${naCore.ITEMS}/${pid}/generations/${cur}/qualityFlag`) });
  }
  if (!core.GEN_RE.test(s)) return false;
  const flags = await Promise.all([val(db, `${core.ROOT}/photos/${pid}/gens/${s}/qualityFlag`), val(db, `${naCore.ITEMS}/${pid}/generations/${s}/qualityFlag`)]);
  return flags.some((qualityFlag) => naCore.isBlurredGen({ qualityFlag }));
}

/**
 * "Approve all 30+": every MAIN product with 30+ on hand still in To review,
 * each with the photo the card showed (sigs: { pid: sig }). One transaction per
 * product: a product rejected or re-photographed meanwhile is left alone.
 */
async function approveBig(db, sigs, uid, nowMs) {
  const items = (await val(db, `${core.ROOT}/items/main`)) || {};
  const asked = sigs && typeof sigs === "object" ? sigs : {};
  const todo = Object.entries(items).filter(([pid, it]) => it && Number(it.qty) >= core.BIG_QTY && core.PID_RE.test(pid) && Object.prototype.hasOwnProperty.call(asked, pid));
  const approved = [], undo = {};
  for (let i = 0; i < todo.length; i += 25) {
    await Promise.all(todo.slice(i, i + 25).map(async ([pid, it]) => {
      if (await priceWrong(db, pid)) return;
      if (await blurredSig(db, pid, asked[pid])) return; // blurred bottom: stays in To review
      const out = {};
      const photo = await val(db, `${core.ROOT}/photos/${pid}`);
      const res = await revTransaction(db.ref(`${core.ROOT}/picks/${pid}`), core.approveMutator({ item: it, section: "main", photo, uid, nowMs, seenSig: String(asked[pid] || "current"), onlyIfUntouched: true, source: "normal" }, out), out);
      if (res && res.committed && !out.noop && !out.refusal) { approved.push(pid); undo[pid] = { prev: out.base || null, expectAt: nowMs }; await ledger(db, pid, res.snapshot.val()).catch(() => {}); }
    }));
  }
  if (approved.length) {
    await log(db, { at: nowMs, by: uid || null, action: "approveBig", count: approved.length });
    await replan(db, nowMs);
  }
  // The pids, so the card's Undo can take exactly these back.
  return { ok: true, approved: approved.length, pids: approved, undo };
}

// Any real selection goes through in one call (Junid ticked 574; the old 500 cap refused it): the writes are
// chunked here, one transaction per product, CHUNK at a time. The cap only stops a malformed request.
const MANY_MAX = 20000;
const CHUNK = 50;
/**
 * The card's multi-select: approve (each with the photo the card showed), reject,
 * or back to review (Undo) — one transaction per product. → { ok, done: [pid], refused: [{ pid, refusal }] }
 */
async function many(db, action, list, uid, nowMs) {
  const entries = Array.isArray(list) ? list.map((pid) => [pid, null]) : Object.entries(list && typeof list === "object" ? list : {});
  if (entries.length > MANY_MAX) throw new HttpsError("invalid-argument", "Too many at once.");
  for (const [pid, sig] of entries) {
    if (!core.PID_RE.test(String(pid))) throw new HttpsError("invalid-argument", "Which product?");
    if (action === "approve" && (sig === null || sig === "")) throw new HttpsError("invalid-argument", "Approve needs the photo the card showed.");
    if (sig !== null && !core.SIG_OK(sig)) throw new HttpsError("invalid-argument", "Which photo?");
  }
  const done = [], refused = [], undo = {};
  for (let i = 0; i < entries.length; i += CHUNK) {
    await Promise.all(entries.slice(i, i + CHUNK).map(async ([pid, sig]) => {
      const out = {};
      const wrong = action === "approve" ? await priceWrong(db, pid) : null;
      if (wrong) { refused.push({ pid, refusal: wrong }); return; }
      // A multi-select never approves a photo with a blurred bottom (a selection of one is his own look at it).
      if (action === "approve" && entries.length > 1 && (await blurredSig(db, pid, sig))) { refused.push({ pid, refusal: naCore.BLUR_REFUSAL }); return; }
      const ref = db.ref(`${core.ROOT}/picks/${pid}`);
      const photoNow = action === "approve" ? await val(db, `${core.ROOT}/photos/${pid}`) : null;
      const bfOwn = action === "approve" && bfPhotoSig(photoNow, sig);
      const status = bfOwn ? null : await naStatus(db, pid, nowMs, action === "approve" ? sig : null);
      if (status) {
        const r = await naTap(db, pid, action, { sig, status }, uid, nowMs);
        if (r.refusal) refused.push({ pid, refusal: r.refusal });
        else if (!r.noop) { done.push(pid); if (action !== "reset") undo[pid] = { prev: r.prev || null, expectAt: r.pick ? Number(r.pick.at) : nowMs }; }
        if (action === "approve" && !r.refusal && !r.noop) await queueReceivedPost(db, pid, r.pick, uid, nowMs);
        return;
      }
      let res = null, receivedAt = 0;
      if (action === "reset") await revTransaction(ref, core.resetMutator(out), out);
      else {
        const { item, section: found } = await findItem(db, pid, null, nowMs);
        if (!item && action === "approve") { refused.push({ pid, refusal: "not in the campaign" }); return; }
        const naSt = bfOwn ? await val(db, `${naCore.ITEMS}/${pid}/status`) : null;
        const section = bfOwn ? sectionFor(found, pid, naSt) : found;
        if (action === "approve") {
          const photo = photoNow;
          receivedAt = await receivedAgainAt(db, pid, nowMs);
          res = await revTransaction(ref, core.approveMutator({ item, section, photo, uid, nowMs, seenSig: sig || null, source: sourceFor(pid, naSt, nowMs), receivedAt }, out), out);
        } else await revTransaction(ref, core.rejectMutator({ item, section, uid, nowMs }, out), out);
      }
      const wrote = !!(res && res.committed && !out.noop && !out.refusal);
      if (wrote) await ledger(db, pid, res.snapshot.val()).catch(() => {});
      if (action === "approve" && wrote) await queueReceivedPost(db, pid, res.snapshot.val(), uid, nowMs, receivedAt);
      if (out.refusal) refused.push({ pid, refusal: out.refusal });
      else if (!out.noop) { done.push(pid); if (action !== "reset") undo[pid] = { prev: out.base || null, expectAt: nowMs }; }
    }));
  }
  if (done.length) {
    await log(db, { at: nowMs, by: uid || null, action: `${action}Many`, count: done.length });
    await replan(db, nowMs);
  }
  return { ok: true, done, refused, undo };
}

// The card's multi-select, kept on the server as Junid ticks (he lost a 574-product selection to a failed
// bulk Approve once): a refresh, a crash or a deploy never loses it. { pid: sig } per admin; empty clears it.
const selPath = (uid) => `${core.ROOT}/selection/${String(uid).replace(/[.#$\[\]/]/g, "_")}`;
async function saveSelection(db, uid, sigs, nowMs, label = null) {
  if (!uid) throw new HttpsError("unauthenticated", "Sign in.");
  const entries = Object.entries(sigs && typeof sigs === "object" ? sigs : {});
  if (entries.length > MANY_MAX) throw new HttpsError("invalid-argument", "Too many at once.");
  for (const [pid, sig] of entries) {
    if (!core.PID_RE.test(String(pid))) throw new HttpsError("invalid-argument", "Which product?");
    if (!core.SIG_OK(sig)) throw new HttpsError("invalid-argument", "Which photo?");
  }
  if (!entries.length) { await db.ref(selPath(uid)).remove(); return { ok: true, saved: 0 }; }
  // label: a selection put back for him (e.g. "Recovered selection") keeps its name while he works through it.
  const name = typeof label === "string" && label.trim() ? label.trim().slice(0, 60) : null;
  await db.ref(selPath(uid)).set({ at: nowMs, sigs: Object.fromEntries(entries), ...(name ? { label: name } : {}) });
  return { ok: true, saved: entries.length };
}
async function loadSelection(db, uid) {
  if (!uid) return null;
  const s = await val(db, selPath(uid));
  return s && s.sigs ? { at: s.at || null, sigs: s.sigs, label: s.label || null } : null;
}

/** Undo: { pid: { prev, expectAt } } — each pick back to exactly what it was, if unchanged since. */
async function restore(db, items, uid, nowMs) {
  const entries = Object.entries(items && typeof items === "object" ? items : {});
  if (entries.length > MANY_MAX) throw new HttpsError("invalid-argument", "Too many at once.");
  for (const [pid, e] of entries) if (!core.PID_RE.test(String(pid)) || !e || !Number.isFinite(Number(e.expectAt))) throw new HttpsError("invalid-argument", "Which product?");
  const done = [], refused = [];
  // The post that approval queued is taken back FIRST, while the pick is still what the action wrote: if that
  // fails, nothing is undone and the same Undo can be tapped again (never "undone" with its post still waiting).
  // And if the pick then cannot be put back (it changed meanwhile, New Arrivals refuses), the post waits again:
  // a refused Undo leaves the approval AND its post exactly as they were (architect review).
  const taken = {};
  const unqueued = async (pid, expectAt) => {
    try { taken[pid] = await unqueueRepost(db, pid, expectAt); return true; }
    catch (err) { console.error(`bf: queued post of ${pid} not taken back — ${err.message}`); refused.push({ pid, refusal: "not undone — try again" }); return false; }
  };
  const refuse = async (pid, refusal) => {
    if (taken[pid]) await requeueRepost(db, pid, taken[pid]).catch((err) => console.error(`bf: post of ${pid} NOT put back after a refused Undo — ${err.message}`));
    refused.push({ pid, refusal });
  };
  for (let i = 0; i < entries.length; i += CHUNK) {
    await Promise.all(entries.slice(i, i + CHUNK).map(async ([pid, e]) => {
      const out = {};
      const cur = await val(db, `${core.ROOT}/picks/${pid}`);
      if (cur && cur.src === "na") {
        // A New Arrival: undone through New Arrivals (unapprove / restore), if still what the action wrote.
        if (Number(cur.at) !== Number(e.expectAt)) { refused.push({ pid, refusal: "it changed since — not undone" }); return; }
        if (!(await unqueued(pid, e.expectAt))) return;
        const status = await val(db, `${naCore.ITEMS}/${pid}/status`);
        const r = await naTap(db, pid, "reset", { status }, uid, nowMs);
        if (r.refusal) { await refuse(pid, r.refusal); return; }
        // It was approved before (e.g. a Reject is undone): approved again, with the same kind of photo.
        const prev = e.prev && typeof e.prev === "object" ? e.prev : null;
        if (prev && prev.state === "approved" && prev.src === "na") {
          const back = await naTap(db, pid, "approve", { sig: prev.useCurrent ? "current" : "na", status: await val(db, `${naCore.ITEMS}/${pid}/status`) }, uid, nowMs);
          if (back.refusal) { refused.push({ pid, refusal: back.refusal }); return; }
        }
        done.push(pid);
        return;
      }
      const prev = e.prev && typeof e.prev === "object" ? e.prev : null;
      if (prev && prev.state && !["approved", "rejected"].includes(prev.state)) { refused.push({ pid, refusal: "bad state" }); return; }
      const wrong = prev && prev.state === "approved" ? await priceWrong(db, pid) : null;
      if (wrong) { refused.push({ pid, refusal: wrong }); return; }
      if (cur && Number(cur.at) === Number(e.expectAt) && !(await unqueued(pid, e.expectAt))) return;
      await revTransaction(db.ref(`${core.ROOT}/picks/${pid}`), core.restoreMutator({ prev, expectAt: Number(e.expectAt) }, out), out);
      if (out.refusal) await refuse(pid, out.refusal); else done.push(pid);
    }));
  }
  if (done.length) {
    await log(db, { at: nowMs, by: uid || null, action: "undo", count: done.length });
    await replan(db, nowMs);
  }
  return { ok: true, done, refused };
}

/**
 * Repost: approved products Junid picks go to the next slot again (the brain posts a product once,
 * and again only after a Repost). repost/{pid} = { at, by }. Nothing reposts by itself.
 */
async function repost(db, pids, uid, nowMs) {
  const list = Array.isArray(pids) ? [...new Set(pids.map(String))] : [];
  if (!list.length) throw new HttpsError("invalid-argument", "Nothing selected.");
  if (list.length > MANY_MAX) throw new HttpsError("invalid-argument", "Too many at once.");
  for (const pid of list) if (!core.PID_RE.test(pid)) throw new HttpsError("invalid-argument", "Which product?");
  const done = [], refused = [];
  for (let i = 0; i < list.length; i += CHUNK) {
    await Promise.all(list.slice(i, i + CHUNK).map(async (pid) => {
      const [pick, photo] = await Promise.all([val(db, `${core.ROOT}/picks/${pid}`), val(db, `${core.ROOT}/photos/${pid}`)]);
      if (!core.isApproved(pick, photo)) { refused.push({ pid, refusal: "not approved" }); return; }
      const wrong = await priceWrong(db, pid);
      if (wrong) { refused.push({ pid, refusal: wrong }); return; }
      await db.ref(`${core.ROOT}/repost/${pid}`).set({ at: nowMs, by: uid || null });
      done.push(pid);
    }));
  }
  if (done.length) await log(db, { at: nowMs, by: uid || null, action: "repost", count: done.length });
  return { ok: true, done, refused };
}

async function approveStyle(db, kind, uid, nowMs) {
  if (!core.KIND_RE.test(String(kind || ""))) throw new HttpsError("invalid-argument", "Which category?");
  await db.ref(`${core.ROOT}/styles/${kind}`).set({ approvedAt: nowMs, by: uid || null });
  await log(db, { at: nowMs, by: uid || null, action: "approveStyle", kind });
  return { ok: true, kind };
}

/** The schedule: preview (nothing written) or confirm (written with a fresh plan). */
async function schedule(db, raw, { confirm }, uid, nowMs) {
  const s = core.cleanSchedule(raw, nowMs);
  if (s.error) return { ok: false, refusal: s.error };
  const [picks, photos, posted] = await Promise.all(["picks", "photos", "posted"].map((p) => val(db, `${core.ROOT}/${p}`)));
  const albums = core.albumsOf(core.toPost(picks, photos, posted));
  const plan = core.planAlbums(albums, s, nowMs);
  const label = (a) => `${core.priceLabel(a.price)} ${core.KIND_LABEL[a.kind] || a.kind}${a.parts > 1 ? ` – ${a.part} of ${a.parts}` : ""}`;
  const preview = core.planView(plan).map((p) => { const a = albums.find((x) => x.key === p.album); return { ...p, label: a ? label(a) : p.album }; });
  if (!confirm) return { ok: true, preview: true, schedule: s, plan: preview, albums: albums.length };
  await db.ref(`${core.ROOT}/schedule`).set({ ...s, confirmedAt: nowMs, confirmedBy: uid || null, plan: Object.keys(plan).length ? plan : null, planAt: nowMs });
  await log(db, { at: nowMs, by: uid || null, action: "schedule", mode: s.mode });
  return { ok: true, schedule: s, plan: preview, albums: albums.length };
}

async function clearSchedule(db, uid, nowMs) {
  await db.ref(`${core.ROOT}/schedule`).remove();
  await log(db, { at: nowMs, by: uid || null, action: "clearSchedule" });
  return { ok: true, cleared: true };
}

// ── THE POSTING BRAIN (the Mac's bin/bf-brain.mjs) ──────────────────────────
// It writes brain/view (the plan, posted/remaining, best times); the card reads it and writes only
// brain/control: the Pause switch and a slot time Junid moves.
async function brainView(db) {
  const [view, control] = await Promise.all([val(db, `${core.ROOT}/brain/view`), val(db, `${core.ROOT}/brain/control`)]);
  // albumMax: the photos-per-album ceiling in force (control/albumSize/max, which the brain also steps down by
  // itself on trouble); null = the brain's own 30. Shown and set on the card's Scheduling tab.
  const albumMax = control && control.albumSize && Number(control.albumSize.max) > 0 ? Number(control.albumSize.max) : null;
  return view ? { ...view, paused: !!(control && control.paused), postNowAt: (control && control.postNow && Number(control.postNow.at)) || null, overrides: (control && control.slots) || {}, albumMax, run: await brainRun(db) } : null;
}
// THE POST / PAUSE / RESUME BUTTON (S71-POSTTOGGLE, Junid 11 Dec 2026): what the posting run is doing NOW, read live
// from the brain's own records (keyed reads: four control fields and the one press slot), never a saved copy.
//   state: "idle" (nothing to post / nothing pressed) · "starting" (pressed, the Mac has not planned it yet) ·
//          "posting" (the press run has albums still to go) · "paused" (posting is paused with a run or press left)
//   sent / total: photos of the press run posted / in it (albums closed by a newer press not counted)
const sastDay = (ms) => new Date(Number(ms) + 2 * 3600_000).toISOString().slice(0, 10);
const sastHour = (ms) => new Date(Number(ms) + 2 * 3600_000).getUTCHours();
async function brainRun(db, nowMs = Date.now()) {
  const C = `${core.ROOT}/brain/control`;
  const [paused, pausedFor, postNow, used, slotId] = await Promise.all(["paused", "pausedFor", "postNow", "postNowUsed", "postNowSlot"].map((k) => val(db, `${C}/${k}`)));
  const pressAt = Number(postNow && postNow.at) || 0, usedAt = Number(used) || 0;
  let slot = null;
  // The run's own slot (the Mac records its id when it plans the press); else its usual name (the day it was planned).
  if (usedAt && typeof slotId === "string" && slotId.endsWith(`-p${usedAt}`)) slot = await val(db, `${core.ROOT}/brain/slots/${slotId}`);
  if (!slot && usedAt) for (const day of [sastDay(usedAt), sastDay(usedAt + 86_400_000)]) { slot = await val(db, `${core.ROOT}/brain/slots/${day}-p${usedAt}`); if (slot) break; }
  const albums = slot ? (Array.isArray(slot.albums) ? slot.albums : Object.values(slot.albums || {})).filter((a) => a && typeof a === "object") : [];
  const count = (x) => (Array.isArray(x) ? x.filter(Boolean).length : x && typeof x === "object" ? Object.keys(x).length : 0);
  const partsSent = (a) => Object.values(a.parts || {}).filter((x) => x && (x.status === "sent" || x.status === "partly sent")).reduce((m, x) => m + count(x.pids), 0);
  // sent: albums that went (a "partly sent" album is finished too); still to go: the planned ones (less their parts out).
  // Albums closed by a newer press, held short, empty or skipped are not in the count (they are not going in this run).
  let sent = 0, toGo = 0;
  for (const a of albums) {
    if (a.status === "sent" || a.status === "partly sent") sent += count(a.pids);
    else if (a.status === "planned") { const out = Math.min(partsSent(a), count(a.pids)); sent += out; toGo += count(a.pids) - out; }
  }
  const left = !!slot && slot.status !== "done" && albums.some((a) => a.status === "planned");
  const pending = pressAt > usedAt;
  const state = paused === true ? (left || pending ? "paused" : "idle") : pending ? "starting" : left ? "posting" : "idle";
  const h = sastHour(nowMs);
  return { state, sent, total: sent + toGo, pausedFor: paused === true ? pausedFor || null : null, pressAt: pressAt || null, ...(h < 8 || h >= 20 ? { waitsTill: "08:00" } : {}) };
}
// SCHEDULING TAB (Junid, 30 Nov 2026): the most photos in one album (one posting window), 5–30. Writes only
// brain/control/albumSize, the setting the posting brain already reads (marathon-group-poster bin/bf-brain.mjs
// albumMaxNow) — no posting code changes.
async function brainAlbumMax(db, max, uid, nowMs) {
  const n = Number(max);
  if (!Number.isInteger(n) || n < 5 || n > 30) throw new HttpsError("invalid-argument", "Between 5 and 30 photos.");
  // Junid's choice on the card wins (it is the newest decision); any other field stored there is kept. The brain may
  // still step it down again by itself later if an album has trouble, as it always has.
  await db.ref(`${core.ROOT}/brain/control/albumSize`).transaction((cur) => ({ ...(cur || {}), max: n, at: nowMs, from: cur && Number(cur.max) > 0 ? Number(cur.max) : 30, why: "set on the card", by: uid || "card" }));
  await log(db, { at: nowMs, by: uid || null, action: "brainAlbumMax", max: n });
  return { ok: true, albumMax: n };
}
async function brainPause(db, paused, uid, nowMs) {
  // (the Scheduling switch: an immediate stop, as always — a button pause it replaces stops at once too)
  await db.ref(`${core.ROOT}/brain/control`).transaction((cur) => {
    const c = cur || {};
    return { ...c, paused: paused === true, pausedAt: nowMs, pausedBy: uid || null, pausedFor: c.pausedFor === "button" ? null : (c.pausedFor === undefined ? null : c.pausedFor) };
  });
  await log(db, { at: nowMs, by: uid || null, action: paused === true ? "brainPause" : "brainResume" });
  return { ok: true, paused: paused === true };
}
// DONE APPROVING - POST NOW (Junid, 11 Dec 2026): the ONLY thing that starts group posting. One press = one run of
// everything approved up to this moment (the Mac's bin/bf-brain.mjs plans it); approvals after it wait for the next
// press. The press also lifts a Pause (the press is the go-ahead); Pause still stops a run that is going.
async function brainPostNow(db, uid, nowMs) {
  // A pause waiting for Junid's OK to new frame samples (pausedFor "frame-v2") is NOT lifted by a press: that OK comes
  // from his own chat. The press is still recorded and runs once that pause is lifted.
  // One transaction: a Pause or frame-sample hold landing at the same moment is read and kept, never overwritten.
  let framePause = false;
  await db.ref(`${core.ROOT}/brain/control`).transaction((cur) => {
    const c = cur || {};
    framePause = c.pausedFor === "frame-v2";
    const next = { ...c, postNow: { at: nowMs, by: uid || null } };
    if (!framePause) Object.assign(next, { paused: false, pausedFor: null, pausedAt: null, resumedAt: nowMs, resumedBy: "Done approving - post now" });
    return next;
  });
  await log(db, { at: nowMs, by: uid || null, action: "brainPostNow" });
  return { ok: true, postNowAt: nowMs, ...(framePause ? { heldFor: "frame samples: posting starts after your OK to them" } : {}) };
}
// PAUSE POSTING (S71-POSTTOGGLE): the button's pause. pausedFor "button" tells the Mac to FINISH the album it is
// sending (every part and its price text: an album is never cut in half), then stop; nothing more goes out. A pause
// already in force (the Scheduling switch, a frame-sample hold, an emergency stop) is kept as it is.
async function brainPauseRun(db, uid, nowMs) {
  let already = false;
  await db.ref(`${core.ROOT}/brain/control`).transaction((cur) => {
    const c = cur || {};
    already = c.paused === true;
    return already ? c : { ...c, paused: true, pausedFor: "button", pausedAt: nowMs, pausedBy: uid || null };
  });
  await log(db, { at: nowMs, by: uid || null, action: "brainPauseRun" });
  return { ok: true, paused: true, run: await brainRun(db), ...(already ? { already: true } : {}) };
}
async function brainSlot(db, { day, i, at }, uid, nowMs) {
  // Ongoing daily plan (Junid, 20 Nov): any day from the start on (no end date); slot ids 0–7.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || "")) || String(day) < "2026-11-19") throw new HttpsError("invalid-argument", "A day of the plan (YYYY-MM-DD).");
  if (!Number.isInteger(i) || i < 0 || i > 7) throw new HttpsError("invalid-argument", "Slot 0–7.");
  if (at !== null) {
    if (!/^\d{2}:\d{2}$/.test(String(at))) throw new HttpsError("invalid-argument", "A time like 09:30.");
    const [h, m] = String(at).split(":").map(Number);
    if (h < 7 || h > 21 || m > 59 || (h === 21 && m > 30)) throw new HttpsError("invalid-argument", "Slots run from 07:00 to 21:30 (never 22:00–07:00).");
  }
  await db.ref(`${core.ROOT}/brain/control/slots/${day}/${i}`).set(at);
  await log(db, { at: nowMs, by: uid || null, action: "brainSlot", day, i, time: at });
  return { ok: true, day, i, at };
}

// ONE CATEGORY PER DAY (Junid, 20 Nov evening): Junid sets a day's category (a categoryKey) or gives it back to
// the rotation (null). The Mac's brain reads brain/control/dayCats/{day}.
async function brainDayCat(db, { day, cat }, uid, nowMs) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || "")) || String(day) < "2026-11-19") throw new HttpsError("invalid-argument", "A day of the plan (YYYY-MM-DD).");
  if (cat !== null && !/^[a-z0-9][a-z0-9-]{0,40}$/.test(String(cat))) throw new HttpsError("invalid-argument", "A category key like soccer-boots.");
  await db.ref(`${core.ROOT}/brain/control/dayCats/${day}`).set(cat);
  await log(db, { at: nowMs, by: uid || null, action: "brainDayCat", day, cat });
  return { ok: true, day, cat };
}

// FAST OPEN (Junid, 21 Nov 2026): one instance is kept warm (no cold start when he opens the card), and
// the card reads the precomputed list (cardIndex.js): view "head" = counts + the first page of every tab,
// view "pages" = more rows of one tab as he scrolls. No view = the whole section computed now (Show under 13).
const listOpts = { ...callableOpts, minInstances: 1 };
const bfCampaignList = onCall(listOpts, async (request) => {
  assertJunid(request);
  const db = admin.database();
  const d = request.data || {};
  const cardIndex = require("./cardIndex.js");
  if (d.view === "pages") {
    try { return await cardIndex.readPages(db, d.tab, d.from, d.n); }
    catch (e) { throw new HttpsError(e.code === "invalid-argument" ? "invalid-argument" : "internal", e.message); }
  }
  if (d.view === "run") return { run: await brainRun(db) };
  if (d.view === "head") {
    const [h, selection, brain] = await Promise.all([cardIndex.readHead(db), loadSelection(db, request.auth && request.auth.uid), brainView(db)]);
    return { ...h, selection, brain };
  }
  const [v, selection, brain] = await Promise.all([
    list(db, d.section || "main", Date.now()),
    loadSelection(db, request.auth && request.auth.uid),
    brainView(db),
  ]);
  return { ...v, selection, brain };
});

const bfCampaignSet = onCall(callableOpts, async (request) => {
  assertJunid(request);
  const d = request.data || {};
  const db = admin.database();
  const uid = request.auth && request.auth.uid;
  const now = Date.now();
  if (d.action === "brainPause") return brainPause(db, d.paused, uid, now);
  if (d.action === "brainPostNow") return brainPostNow(db, uid, now);
  if (d.action === "brainPauseRun") return brainPauseRun(db, uid, now);
  if (d.action === "brainDayCat") return brainDayCat(db, { day: d.day, cat: d.cat === undefined ? null : d.cat }, uid, now);
  if (d.action === "brainAlbumMax") return brainAlbumMax(db, d.max, uid, now);
  if (d.action === "brainSlot") return brainSlot(db, { day: d.day, i: d.i, at: d.at === undefined ? null : d.at }, uid, now);
  if (d.action === "schedule") return schedule(db, d.schedule, { confirm: d.confirm === true }, uid, now);
  if (d.action === "clearSchedule") return clearSchedule(db, uid, now);
  if (d.action === "approveBig") return approveBig(db, d.sigs, uid, now);
  if (d.action === "approveMany") return many(db, "approve", d.sigs, uid, now);
  if (d.action === "rejectMany") return many(db, "reject", d.pids, uid, now);
  if (d.action === "resetMany") return many(db, "reset", d.pids, uid, now);
  if (d.action === "selSave") return saveSelection(db, uid, d.sigs, now, d.label);
  if (d.action === "undo") return restore(db, d.items, uid, now);
  if (d.action === "approveStyle") return approveStyle(db, d.kind, uid, now);
  if (d.action === "repost") return repost(db, d.pids, uid, now);
  return tap(db, { action: d.action, pid: d.pid, section: d.section, use: d.use, genId: d.genId, sig: d.sig, app: d.app === true, approve: d.approve === true }, uid, now);
});

// A tap on the NEW ARRIVALS card (approve, use current photo, un-approve, skip, restore) moves the item's
// status; its Black Friday pick follows here, so approving in either place is one approval.
/**
 * The mirror, then the received-again post: an Approve on the NEW ARRIVALS card of a product posted before its
 * last receive is the same one approval, so it queues the same one post (S44, architect review).
 */
async function mirrorAndQueue(db, pid, nowMs) {
  const m = await naLib.mirror(db, pid, nowMs, { na: naMod(), ledger });
  // (only for the approval this run wrote: a later chain move of an older approval never queues anything)
  if (m && m.changed && m.pick && m.pick.state === "approved" && m.pick.src === "na") await queueReceivedPost(db, pid, m.pick, m.pick.by || null, nowMs);
  return m;
}
const bfNaMirror = onValueWritten(
  { ref: "/new_arrivals/items/{pid}/status", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: false },
  async (event) => {
    const pid = event.params.pid;
    if (!core.PID_RE.test(String(pid || ""))) return;
    const before = event.data.before.val(), after = event.data.after.val();
    if (before === after) return;
    try { await mirrorAndQueue(admin.database(), pid, Date.now()); }
    catch (e) { console.error(`bfNaMirror: ${pid} not mirrored — ${e.message}`); }
  },
);

module.exports = { bfCampaignList, bfCampaignSet, bfNaMirror, _internals: { receivedAgainAt, repostForReceive, queueReceivedPost, unqueueRepost, requeueRepost, mirrorAndQueue, underReader, builtReader, sourceFor, bfPhotoSig, findItem, repost, naTap, naStatus, ledger, brainView, brainRun, brainPause, brainPauseRun, brainPostNow, brainSlot, brainDayCat, brainAlbumMax, withPostedGroups, list, tap, saveSelection, loadSelection, approveBig, many, restore, approveStyle, schedule, clearSchedule, replan, revTransaction, assertJunid } };
