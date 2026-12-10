// ─── NEW ARRIVALS — trigger + the card's three callables ─────────────────────
// newArrivalsEnqueue  onValueCreated products/{pid}: an upload lands in New.
// newArrivalsList     the card's read of one tab + group (bounded, no whole-node read).
// newArrivalsApprove  Junid's tap — any New-tab item with a photo → approved (one pid, or all Ready).
// newArrivalsRetry    (legacy, card no longer calls it) Rejected → New.
// newArrivalsGenerate RETIRED — generation is newArrivalsStudio (studio.js); this one says "reload".
// newArrivalsSkip     Skip — don't advertise (new/ready/rejected → skipped; marked, never deleted).
// newArrivalsRestore  the card's Undo: skipped → back to the lane it came from (skippedFrom).
// newArrivalsReject   one feedback chip, LOGGED against the photo shown (the item does not move).
// newArrivalsSelect   "Use this one" — any generation becomes the main photo (lane kept).
// newArrivalsLove     ❤ / un-❤ one generation (any lane; never moves or approves).
// newArrivalsHow      "How Gemini did it" — one generation's genlog (thoughts + drafts), on demand.
// newArrivalsMethod   per-item method + provider (items/{pid}/method, /provider; a setting, not logged).
// Every action Junid takes writes new_arrivals/decisions/{push}.
//
// The card never reads or writes /new_arrivals directly, so no database rule
// is needed for it: these callables use the Admin SDK behind their own gate.
// Everything after Approve is done by the Mac mini agents
// (marathon-group-poster + scripts/newArrivals/chain.mjs).
//
// Deploy BY NAME, never a bare --only functions (DEPLOY-TRACKER.md):
//   firebase deploy --only functions:newArrivalsEnqueue,functions:newArrivalsList,functions:newArrivalsApprove,functions:newArrivalsRetry,functions:newArrivalsGenerate,functions:newArrivalsSkip,functions:newArrivalsRestore,functions:newArrivalsReject,functions:newArrivalsSelect,functions:newArrivalsLove,functions:newArrivalsHow,functions:newArrivalsMethod
"use strict";

const { onValueCreated } = require("firebase-functions/v2/database");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const core = require("./core.cjs");
const restock = require("./restock.cjs");
const pauseSwitch = require("./pause.cjs");
const { ONLINE_EXCLUDED_LOCATIONS } = require("../lib/social-select.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

const { isSuperAdminToken } = require("../lib/super-admins.cjs"); // Junid and Jafer, as in functions/index.js
// The method an item gets with no choice of its own (the studio function reads the same file).
const CONFIGURED_METHOD = require("./studio/config/generation.json").defaultMethod;
const DEFAULT_METHOD = core.METHODS.includes(CONFIGURED_METHOD) ? CONFIGURED_METHOD : "full";

// Junid, or anyone holding the Shopify Publishing grant — Approve ends in a
// Shopify publish, so it takes the same grant the publishing card does. Read
// from the permFlags scalar the rules read. FAIL CLOSED on a read error.
async function assertNewArrivalsAccess(request, db = admin.database()) {
  if (isSuperAdminToken(request.auth?.token)) return;
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("permission-denied", "Sign in required.");
  let granted = false;
  try {
    granted = (await db.ref(`users/${uid}/permFlags/shopify_publish`).once("value")).val() === true;
  } catch (err) {
    console.error("assertNewArrivalsAccess: permission read failed:", err.message);
    throw new HttpsError("unavailable", "Could not check permissions. Try again.");
  }
  if (!granted) throw new HttpsError("permission-denied", "New Arrivals needs the Shopify Publishing permission.");
}

// ── enqueue ──────────────────────────────────────────────────────────────────
async function enqueue(db, pid, product, nowMs) {
  // An item already queued is repaired FIRST, whatever the eligibility window
  // says now: a late redelivery must still restore a lost index entry.
  if (core.PID_RE.test(String(pid || ""))) {
    const existing = (await db.ref(`${core.ITEMS}/${pid}`).once("value")).val();
    if (existing && existing.status) {
      await db.ref(core.ROOT).update(core.indexMove(pid, null, existing.status, existing.enqueuedAt));
      return { enqueued: false, why: "already queued" };
    }
  }
  const verdict = core.enqueueDecision(pid, product, nowMs);
  if (!verdict.ok) return { enqueued: false, why: verdict.why };
  const item = core.buildItem(pid, product, nowMs);
  // Idempotent under redelivery: an existing item is never overwritten.
  const res = await db.ref(`${core.ITEMS}/${pid}`).transaction((cur) => (cur ? undefined : item));
  if (!res.committed) {
    // A crash between the item write and the index write would otherwise
    // leave an item no reader can find (readers only walk by_status). The
    // redelivered trigger lands here, so it re-asserts the index entry.
    const cur = res.snapshot && res.snapshot.val();
    if (cur && cur.status) await db.ref(core.ROOT).update(core.indexMove(pid, null, cur.status, cur.enqueuedAt));
    return { enqueued: false, why: "already queued" };
  }
  await db.ref(core.ROOT).update(core.indexMove(pid, null, "new", item.enqueuedAt));
  return { enqueued: true };
}

const newArrivalsEnqueue = onValueCreated(
  { ref: "/products/{pid}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60 },
  async (event) => {
    const pid = event.params.pid;
    const out = await enqueue(admin.database(), pid, event.data.val(), Date.now());
    if (out.enqueued) console.log(`newArrivalsEnqueue: ${pid} queued`);
  },
);

// ── shared reads ─────────────────────────────────────────────────────────────
const val = async (db, path) => (await db.ref(path).once("value")).val();
// PRICE LOOKS WRONG (Junid, 3 Dec 2026; lib/price-sanity.mjs): never approved or posted until the price is fixed.
const priceWrong = async (db, pid, product) => (await import("../lib/price-sanity.mjs")).readPriceLooksWrong((p) => val(db, p), pid, product);

// Run fn over xs, `width` at a time (bounded fan-out of keyed reads/moves).
async function inBatches(xs, width, fn) {
  const out = [];
  for (let i = 0; i < xs.length; i += width) out.push(...await Promise.all(xs.slice(i, i + width).map(fn)));
  return out;
}

// The stock locations to read per product. /locations is a ~10-row config
// node (the same bounded read productType/setProductType.js makes); the
// ONLINE_EXCLUDED ones are dropped before any per-pid read, since they never
// count (core.stockSummary).
async function stockLocations(db) {
  const snap = await db.ref("locations").orderByKey().limitToFirst(100).once("value");
  return Object.keys(snap.val() || {}).filter((l) => !ONLINE_EXCLUDED_LOCATIONS.has(l));
}

// One product's summary + sizes in stock + units: products/{pid} and
// stock/{loc}/{pid} per location — every read keyed, never a whole node.
async function productDetail(db, pid, locations, { withStock = true } = {}) {
  // Stock is read only when needed (the page's items, or the "1 size only" filter).
  const [product, ...cells] = await Promise.all([
    val(db, `products/${pid}`),
    ...(withStock ? locations : []).map((loc) => val(db, `stock/${loc}/${pid}`)),
  ]);
  // (`raw` is the product record itself: the live photo fields are read from it, never from the item.)
  if (!withStock) return { summary: core.productSummary(product), stock: null, raw: product };
  const summary = core.productSummary(product);
  const tree = {};
  locations.forEach((loc, j) => { if (cells[j]) tree[loc] = cells[j]; });
  const stock = core.stockSummary(summary ? summary.sizes : [], tree);
  return { summary, stock, raw: product };
}

// ── list ─────────────────────────────────────────────────────────────────────
// The card's group of each pid: products/{pid}/categoryKey and /category, two
// keyed scalar reads (never the product, never /products). Cached per process
// for GROUP_TTL_MS — a category edit shows on the card within minutes, and the
// 30-second refresh does not re-read a whole lane's categories every time.
const GROUP_TTL_MS = 5 * 60 * 1000;
const groupCache = new WeakMap(); // db → Map(pid → { g, at })
async function groupsOf(db, pids, nowMs = Date.now()) {
  let cache = groupCache.get(db);
  if (!cache) { cache = new Map(); groupCache.set(db, cache); }
  const out = new Map();
  await inBatches(pids, 50, async (pid) => {
    const hit = cache.get(pid);
    if (hit && nowMs - hit.at < GROUP_TTL_MS) { out.set(pid, hit.g); return; }
    const [categoryKey, category] = await Promise.all([val(db, `products/${pid}/categoryKey`), val(db, `products/${pid}/category`)]);
    const g = core.groupOf({ categoryKey, category });
    cache.set(pid, { g, at: nowMs });
    out.set(pid, g);
  });
  return out;
}

// THE NEW TAB'S BUCKETS — cheap: the lane comes from the index, "generating"
// from the small requests/{pid} index (read once), and only for new- and
// rejected-lane pids the scalar items/{pid}/currentGen (plus, for a rejected
// one with none, the scalar generatedUrl) — keyed reads, batched like
// groupsOf, never the items node. Not cached: a photo landing must move the
// item up on the next refresh.
async function bucketsOf(db, pids, laneOf, requested) {
  const out = new Map();
  await inBatches(pids, 50, async (pid) => {
    const lane = laneOf.get(pid) || null;
    const base = { lane, requested: requested.has(pid) };
    if (base.requested || lane === "generating" || lane === "ready") { out.set(pid, core.photoBucket(base)); return; }
    const currentGen = await val(db, `${core.ITEMS}/${pid}/currentGen`);
    const generatedUrl = !currentGen && lane === "rejected" ? await val(db, `${core.ITEMS}/${pid}/generatedUrl`) : null;
    out.set(pid, core.photoBucket({ ...base, currentGen, generatedUrl }));
  });
  return out;
}

// One page of one tab. The index nodes are pid → number and are read BY KEY
// with a ceiling for the counts (they are the index — /products and
// /new_arrivals/items are never read whole).
// NEW (lanes new, generating, ready, rejected — merged): the lane's keys are
// split into Sneakers / Clothing by each pid's category (groupsOf: keyed
// scalar reads), ordered photo ready → generating → no photo yet (key order
// within a bucket), and the page is taken from that ordered list; the cursor
// is the last pid of the page. total = the group's count; groupCounts carries
// both. A legacy `filter` (an older card bundle) still works on New. An old
// bundle's "ready" / "rejected" tab is New.
// DONE / SKIPPED: PAGED BY KEY — by_status/{status} orderByKey()
// .startAfter(cursor).limitToFirst(n+1) per status, merged in key order.
async function listTab(db, tabAsked, { cursor = null, limit, filter = null, group = null } = {}) {
  const tab = core.normalizeTab(tabAsked);
  if (!tab) throw new HttpsError("invalid-argument", "Unknown tab.");
  const n = core.listLimit(limit);
  // The New tab's cursor carries the bucket the last item was IN when the page
  // was cut ("<rank>:<pid>"), so an item that changes bucket between pages
  // (e.g. Regenerate → generating) never makes the rest of its bucket vanish.
  const bucketCursor = core.parseBucketCursor(cursor);
  const after = bucketCursor ? bucketCursor.pid : cursor && core.PID_RE.test(String(cursor)) ? String(cursor) : null;
  let cursorOut = null;
  const statuses = core.STATUSES_IN_TAB[tab];

  // Each status index is read BY KEY with a ceiling (never unbounded — Done
  // grows for ever); a lane past the ceiling shows "N+".
  const index = {};
  await Promise.all(core.STATUSES.map(async (s) => {
    const snap = await db.ref(`${core.BY_STATUS}/${s}`).orderByKey().limitToFirst(core.INDEX_CEILING + 1).once("value");
    index[s] = Object.keys(snap.val() || {});
  }));
  const tabCounts = {};
  for (const t of core.TABS) tabCounts[t] = core.STATUSES_IN_TAB[t].reduce((c, s) => c + index[s].length, 0);
  const laneOf = new Map();
  for (const s of statuses) for (const k of index[s]) if (!laneOf.has(k)) laneOf.set(k, s);
  const laneKeys = [...laneOf.keys()].sort(core.keyCmp);

  const f = tab === "new" ? core.normalizeFilter(filter) : null;
  const g = !f && core.GROUP_TABS.includes(tab) ? core.normalizeGroup(group) : null;
  const locations = await stockLocations(db);
  const details = new Map();
  let pageKeys, more, total, matching, groupCounts = null;

  if (tab === "new") {
    if (g) {
      const groups = await groupsOf(db, laneKeys);
      groupCounts = Object.fromEntries(core.GROUPS.map((x) => [x, 0]));
      for (const k of laneKeys) groupCounts[groups.get(k)] += 1;
      matching = laneKeys.filter((k) => groups.get(k) === g);
    } else if (f) {
      matching = [];
      // Only "1 size only" needs stock to match; the other filters match on the
      // product alone, and stock is then read just for the page's items.
      const needStock = !!f.oneSize;
      await inBatches(laneKeys, 20, async (pid) => {
        const d = await productDetail(db, pid, locations, { withStock: needStock });
        if (needStock) details.set(pid, d);
        if (core.matchesFilter(d.summary, d.stock || core.stockSummary(d.summary ? d.summary.sizes : [], {}), f)) matching.push(pid);
      });
    } else {
      matching = laneKeys;
    }
    // The order: photo ready → generating → no photo yet.
    const reqSnap = await db.ref(`${core.ROOT}/requests`).orderByKey().limitToFirst(core.INDEX_CEILING + 1).once("value");
    const requested = new Set(Object.keys(reqSnap.val() || {}));
    const buckets = await bucketsOf(db, matching, laneOf, requested);
    if (after && !bucketCursor && !buckets.has(after)) {
      // An old-style cursor whose item left this list since the last page
      // (approved, skipped, regrouped): place it by its bucket as it is now.
      const lane = laneOf.get(after) || await val(db, `${core.ITEMS}/${after}/status`);
      (await bucketsOf(db, [after], new Map([[after, lane]]), requested)).forEach((b, k) => buckets.set(k, b));
    }
    const rankOf = (k) => core.bucketRank(buckets.get(k));
    const cmp = core.bucketCmp((k) => buckets.get(k));
    matching = [...matching].sort(cmp);
    // Position after the cursor by the rank it HAD (bucket cursor) or has now.
    const afterRank = bucketCursor ? bucketCursor.rank : after ? rankOf(after) : null;
    const rest = after ? matching.filter((k) => (rankOf(k) - afterRank || core.keyCmp(k, after)) > 0) : matching;
    pageKeys = rest.slice(0, n);
    more = rest.length > n;
    total = matching.length;
    if (more && pageKeys.length) { const last = pageKeys[pageKeys.length - 1]; cursorOut = `${rankOf(last)}:${last}`; }
  } else {
    const pages = await Promise.all(statuses.map(async (s) => {
      let q = db.ref(`${core.BY_STATUS}/${s}`).orderByKey();
      if (after) q = q.startAfter(after);
      return Object.keys((await q.limitToFirst(n + 1).once("value")).val() || {});
    }));
    const merged = [...new Set(pages.flat())].sort(core.keyCmp);
    pageKeys = merged.slice(0, n);
    more = merged.length > n;
    total = tabCounts[tab];
    matching = laneKeys;
  }

  const items = (await inBatches(pageKeys, 10, async (pid) => {
    const item = await val(db, `${core.ITEMS}/${pid}`);
    const listedUnder = laneOf.get(pid) || statuses[0];
    const repair = core.indexRepair(pid, listedUnder, item);
    if (repair) await db.ref(core.ROOT).update(repair);
    if (!item || core.TAB_OF[item.status] !== tab) return null;
    const d = details.get(pid) || await productDetail(db, pid, locations);
    // The photo shown as "Original" is the product's CURRENT one, read now — never a copy kept on the item.
    return { ...core.cardItem(item), ...core.sourceFields(pid, item, d.raw), product: d.summary, availableSizes: d.stock.availableSizes, totalUnits: d.stock.totalUnits, stockKnown: d.stock.stockKnown };
  })).filter(Boolean);

  const stats = await val(db, `${core.ROOT}/stats`);
  return {
    tab, items, total, nextCursor: cursorOut || (more && pageKeys.length ? pageKeys[pageKeys.length - 1] : null),
    tabCounts, stats: stats || null, filter: f, group: g, groupCounts,
    // What an item with no choice of its own gets: the studio function's own default.
    defaultMethod: DEFAULT_METHOD,
  };
}

const callableOpts = { region: "europe-west1", memory: "256MiB", timeoutSeconds: 120 };

// "isJunid" kept as the name the tests and _internals use; it means a super admin (Junid or Jafer).
const isJunid = (request) => isSuperAdminToken(request.auth?.token);

const newArrivalsList = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  const d = request.data || {};
  const db = admin.database();
  // THE LIVE CARD (19 Nov 2026): New / Approved / Done. An older bundle's Skipped tab still gets the old list.
  if (String(d.tab || "") === "skipped") {
    const [page, pause] = await Promise.all([listTab(db, "skipped", { cursor: d.cursor || null, limit: d.limit }), pauseSwitch.readPause(db)]);
    return { ...page, pause, canPause: isJunid(request) };
  }
  const page = await listLive(db, String(d.tab || "new"), { cursor: d.cursor || null, limit: d.limit, group: d.group || null });
  // THE PAUSE SWITCHES: what they say, and whether this account may flip them (Junid only).
  return { ...page, canPause: isJunid(request) };
});

// ── the pause switches (Junid only) ──────────────────────────────────────────
async function setPause(db, { which, paused }, uid, nowMs) {
  if (!pauseSwitch.SWITCHES.includes(which)) throw new HttpsError("invalid-argument", "Which switch: generation or posting.");
  if (typeof paused !== "boolean") throw new HttpsError("invalid-argument", "Say paused: true or false.");
  const rec = await pauseSwitch.setPause(db, { which, paused, by: uid }, nowMs);
  return { ok: true, which, paused: rec.paused, pause: await pauseSwitch.readPause(db) };
}

const newArrivalsPause = onCall(callableOpts, async (request) => {
  if (!isJunid(request)) throw new HttpsError("permission-denied", "Only Junid or Jafer can pause or resume.");
  const d = request.data || {};
  return setPause(admin.database(), { which: d.which, paused: d.paused }, request.auth?.uid, Date.now());
});

// ── moves + the ledger ───────────────────────────────────────────────────────
/**
 * Move one item, then its index entry. `fields(cur)` builds the merge from the
 * item as it is; `guard(cur)` may refuse (a string) once the status is right.
 * Returns { item, prev } or { refusal }. `prev` is the item as Junid acted on
 * it — the decision row's generation snapshot comes from it.
 */
async function moveOne(db, pid, { from, to, at, fields = () => ({}), guard = null, decision = null, extra = null, uid = null }) {
  const allowed = Array.isArray(from) ? from : [from];
  const out = {};
  let prev = null;
  const res = await db.ref(`${core.ITEMS}/${pid}`).transaction((cur) => {
    if (cur && allowed.includes(cur.status) && guard) {
      const why = guard(cur);
      if (why) { out.refusal = why; return undefined; }
    }
    if (cur) prev = cur;
    return core.moveMutator({ from: allowed, to, at, fields: cur ? fields(cur) : {} }, out)(cur);
  });
  const item = core.moved(res, to);
  if (!item) return { refusal: out.refusal || "not saved" };
  // ONE atomic multi-path write after the move: the index entry, Junid's
  // decision row and any request entry land together or not at all — and a
  // retry writes the very same paths (the decision key is fixed first).
  const paths = { ...core.indexMove(pid, out.from, to, item.enqueuedAt), ...(extra ? extra(prev) : {}) };
  if (decision) Object.assign(paths, await decisionPaths(db, pid, { at, uid, item: prev, ...decision(prev) }));
  await writeRoot(db, paths);
  return { item, prev };
}

// Junid's ledger row as a multi-path entry (decisions/{push}); the push key is
// fixed before the write, so a retry writes the very same path.
async function decisionPaths(db, pid, { at, uid, item, action, reason = null, genId = null }) {
  let categoryKey = item && item.categoryKey;
  if (!categoryKey) categoryKey = await val(db, `products/${pid}/categoryKey`);
  const key = db.ref(core.DECISIONS).push().key;
  return { [`decisions/${key}`]: core.decisionRecord({ pid, at, by: uid, action, reason, item, categoryKey, genId }) };
}
async function writeRoot(db, paths) {
  try { await db.ref(core.ROOT).update(paths); } catch { await db.ref(core.ROOT).update(paths); }
}

// ── pick any generation ──────────────────────────────────────────────────────
// "Use this one": items/{pid} keeps its lane (new, ready or rejected — never
// while a generate request is pending); currentGen,
// generatedUrl/Path, verdict and framingFlag follow the chosen generation
// (core.selectFields) — a transaction, so a concurrent Regenerate / Approve
// is never overwritten. Then ONE atomic multi-path write, as every move
// makes: the item's index entry (re-asserted) and the "pick" ledger row with
// the generation's snapshot. Approve then uses this photo.
async function select(db, { pid, genId }, uid, nowMs) {
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  if (!core.GEN_ID_RE.test(String(genId || ""))) throw new HttpsError("invalid-argument", "Not a generation id.");
  pid = String(pid); genId = String(genId);
  const out = {};
  let prev = null;
  const res = await db.ref(`${core.ITEMS}/${pid}`).transaction((cur) => {
    out.same = false;
    // Cold-cache null: commit nothing; the server's compare-and-retry supplies the item.
    if (!cur) { out.refusal = "not in the New Arrivals queue"; return null; }
    const why = core.selectRefusal(cur, genId, nowMs);
    if (why) { out.refusal = why; return undefined; }
    out.refusal = null;
    prev = cur;
    if (cur.currentGen === genId && cur.generatedUrl === cur.generations[genId].url) { out.same = true; return undefined; }
    const next = { ...cur, ...core.selectFields(cur.generations[genId], genId, nowMs, cur) };
    for (const [k, v] of Object.entries(next)) if (v === null || v === undefined) delete next[k];
    return next;
  });
  if (out.same) return { ok: true, unchanged: true };
  const item = res && res.committed && res.snapshot && res.snapshot.val();
  if (!item || item.currentGen !== genId || out.refusal) throw new HttpsError("failed-precondition", `Can't use that photo — ${out.refusal || "not saved"}.`);
  await writeRoot(db, {
    ...core.indexMove(pid, item.status, item.status, item.enqueuedAt),
    ...await decisionPaths(db, pid, { at: nowMs, uid, item: prev, action: "pick", genId }),
  });
  return { ok: true };
}

const newArrivalsSelect = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return select(admin.database(), request.data || {}, request.auth?.uid, Date.now());
});

// ── love one generation ──────────────────────────────────────────────────────
// ❤ on any generation, in any lane where it exists: a transaction on
// items/{pid} sets generations/{genId}/loved + lovedAt (this server's clock);
// un-love removes both. The item never moves and nothing is approved. Then
// ONE atomic multi-path write: the index entry (re-asserted) and the
// "love" / "unlove" ledger row with the generation's snapshot. Loving what is
// already loved (or un-loving what is not) writes and logs nothing.
async function love(db, { pid, genId, loved }, uid, nowMs) {
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  if (!core.GEN_ID_RE.test(String(genId || ""))) throw new HttpsError("invalid-argument", "Not a generation id.");
  if (typeof loved !== "boolean") throw new HttpsError("invalid-argument", "Say loved: true or false.");
  pid = String(pid); genId = String(genId);
  const item = (await db.ref(`${core.ITEMS}/${pid}`).once("value")).val();
  const why = core.loveRefusal(item, genId);
  if (why) throw new HttpsError("failed-precondition", `Can't ${loved ? "love" : "un-love"} that photo — ${why}.`);
  if (!core.lovedItem(item, genId, loved, nowMs)) return { ok: true, unchanged: true };
  // ONE atomic multi-path write: the two love fields on that generation AND the
  // decision row land together or not at all (a love never moves the item, and
  // a generation is never removed, so no transaction is needed — and the lane
  // index is left alone).
  const at = `items/${pid}/generations/${genId}`;
  await writeRoot(db, {
    [`${at}/loved`]: loved ? true : null,
    [`${at}/lovedAt`]: loved ? nowMs : null,
    ...await decisionPaths(db, pid, { at: nowMs, uid, item, action: loved ? "love" : "unlove", genId }),
  });
  return { ok: true };
}

const newArrivalsLove = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return love(admin.database(), request.data || {}, request.auth?.uid, Date.now());
});

// ── how Gemini did it ────────────────────────────────────────────────────────
// The card's "How Gemini did it" toggle, opened on one generation: TWO keyed
// reads — the scalar items/{pid}/generations/{genId}/code (plus the scalar
// /url only when there is no code, to tell an older generation from an
// unknown one), then genlog/{code}. Returns only what core.howView lets
// through (never promptText); { code, none: true } when nothing was recorded.
async function how(db, { pid, genId }) {
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  if (!core.GEN_ID_RE.test(String(genId || ""))) throw new HttpsError("invalid-argument", "Not a generation id.");
  const at = `${core.ITEMS}/${pid}/generations/${genId}`;
  const raw = await val(db, `${at}/code`);
  const code = typeof raw === "string" && raw.trim() ? raw.trim() : null;
  if (!code) {
    if (!await val(db, `${at}/url`)) throw new HttpsError("failed-precondition", "That generation is not on this item.");
    return { code: null, none: true };
  }
  if (!core.CODE_RE.test(code)) return { code, none: true };
  return core.howView(code, await val(db, `${core.GENLOG}/${code}`));
}

const newArrivalsHow = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return how(admin.database(), request.data || {});
});

// ── per-item method ──────────────────────────────────────────────────────────
// "Full Gemini" on one card: items/{pid}/method = "full" | "split", or removed
// (null = the poster's configured default). A transaction on the item, so it
// is refused while a new photo is being generated (core.methodRefusal) and a
// concurrent Generate is never overwritten. Only the method field changes; it
// is a setting, so nothing is logged to decisions.
async function setMethod(db, { pid, method, provider }, nowMs = Date.now()) {
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  if (method !== null && method !== undefined && !core.METHODS.includes(method)) throw new HttpsError("invalid-argument", "Method is full, split or null.");
  if (provider !== null && provider !== undefined && !core.PROVIDERS.includes(provider)) throw new HttpsError("invalid-argument", "Provider is gemini, openai or null.");
  pid = String(pid);
  const want = method || null;
  // A call that names no provider is from a card with only the Gemini buttons: it means Gemini (the default),
  // so the stored provider is cleared — Gemini and OpenAI are never blended.
  const setProvider = true;
  const wantProvider = provider || null;
  const out = {};
  const res = await db.ref(`${core.ITEMS}/${pid}`).transaction((cur) => {
    out.same = false;
    // Cold-cache null: commit nothing; the server's compare-and-retry supplies the item.
    if (!cur) { out.refusal = "not in the New Arrivals queue"; return null; }
    const why = core.methodRefusal(cur, nowMs);
    if (why) { out.refusal = why; return undefined; }
    out.refusal = null;
    if ((cur.method || null) === want && (!setProvider || (cur.provider || null) === wantProvider)) { out.same = true; return undefined; }
    const next = { ...cur, method: want, ...(setProvider ? { provider: wantProvider } : {}) };
    if (!want) delete next.method;
    if (setProvider && !wantProvider) delete next.provider;
    return next;
  });
  const answer = { ok: true, method: want, ...(setProvider ? { provider: wantProvider } : {}) };
  if (out.same) return { ...answer, unchanged: true };
  const item = res && res.committed && res.snapshot && res.snapshot.val();
  if (!item || out.refusal || (item.method || null) !== want || (setProvider && (item.provider || null) !== wantProvider)) throw new HttpsError("failed-precondition", `Can't change the method — ${out.refusal || "not saved"}.`);
  return answer;
}

const newArrivalsMethod = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return setMethod(admin.database(), request.data || {});
});

const MAX_PIDS = 300;
function pidList(pids) {
  const list = Array.isArray(pids) ? [...new Set(pids.map(String).filter((p) => core.PID_RE.test(p)))] : [];
  if (!list.length) throw new HttpsError("invalid-argument", "No items given.");
  if (list.length > MAX_PIDS) throw new HttpsError("invalid-argument", "Too many at once.");
  return list;
}

// ── approve ──────────────────────────────────────────────────────────────────
// APPROVE WHEREVER A PHOTO EXISTS (3 Oct night): new, ready or rejected →
// approved, for an item with a generated photo and no pending generate
// request. A stock price is required. Logged "approve-anyway" (with
// checkerWrong) when the photo's verdict failed or the lane was rejected,
// otherwise "approve" (core.approveAction). The old `anyway` flag is still
// accepted (it changes nothing now).
async function approve(db, { pids, all, genId }, uid, nowMs) {
  // ONE generation of one item may be named: THAT photo is approved (it
  // becomes the main one in the same transaction); none named = the main one.
  const pickGen = genId === undefined || genId === null ? null : String(genId);
  if (pickGen !== null) {
    if (!Array.isArray(pids) || pids.length !== 1) throw new HttpsError("invalid-argument", "A generation is approved one item at a time.");
    if (!core.GEN_ID_RE.test(pickGen)) throw new HttpsError("invalid-argument", "Not a generation id.");
  }
  let targets = [];
  if (all === true) {
    targets = Object.keys((await db.ref(`${core.BY_STATUS}/ready`).once("value")).val() || {});
  } else if (Array.isArray(pids)) {
    targets = pids.map(String).filter((p) => core.PID_RE.test(p));
  }
  if (!targets.length) throw new HttpsError("invalid-argument", "Nothing to approve.");
  if (targets.length > MAX_PIDS) throw new HttpsError("invalid-argument", "Too many at once.");
  const from = ["new", "ready", "rejected"];
  const bulk = all === true || targets.length > 1; // "Approve all" or a multi-select: flagged photos are left out
  const approved = [];
  const skipped = [];
  for (const pid of targets) {
    // The groups are priced at the STOCK price (Junid sells to traders): no
    // stock price, no approve — said now, in the card. Retail is Shopify's
    // business: the chain lets Shopify wait for it; the groups do not.
    const listed = (await db.ref(`${core.ITEMS}/${pid}/status`).once("value")).val();
    // What the product's photo is NOW (three keyed scalars): a photo generated
    // from a product photo that staff have since replaced is never approved —
    // it would post a picture of the photo before. Junid regenerates first.
    if (from.includes(listed)) {
      if (core.stockPriceOf({ stockPrice: await val(db, `products/${pid}/stockPrice`) }) === null) { skipped.push({ pid, why: NO_STOCK_PRICE }); continue; }
      const wrong = await priceWrong(db, pid);
      if (wrong) { skipped.push({ pid, why: wrong }); continue; }
    }
    const r = await moveOne(db, pid, {
      from, to: "approved", at: nowMs, uid,
      decision: (prev) => ({ action: core.approveAction(prev, pickGen), ...(pickGen ? { genId: pickGen } : {}) }),
      // Approve only what has a generated photo — never an original — and
      // never while a new photo is being generated (it would replace this one).
      // JUNID'S APPROVE IS FINAL (19 Nov 2026): the only block is a missing
      // stock price (checked above). A photo made from an earlier product photo,
      // a photo being generated meanwhile, the generation switch — none of them
      // stops an Approve. A generation still running lands in the item's
      // history only (studio.js landed(): it is no longer this run's claim).
      guard: (cur) => {
        if (bulk && core.isBlurredGen(cur.generations && cur.generations[cur.currentGen])) return core.BLUR_REFUSAL;
        // No named generation: the main photo — generatedUrl, or (an older item
        // whose URL was cleared) its current generation's photo.
        // A TRIAL photo (the sandbox key, watermarked) is never approved — named or as the main photo.
        if (!pickGen) return core.mainIsTrial(cur) ? core.TRIAL_REFUSAL : cur.generatedUrl || core.currentGenUrl(cur) ? null : "it has no generated photo";
        const g = cur.generations && cur.generations[pickGen];
        if (core.isTrialGen(g)) return core.TRIAL_REFUSAL;
        return g && typeof g === "object" && g.url ? null : "that generation has no photo on this item";
      },
      fields: (cur) => ({
        ...(pickGen && cur.currentGen !== pickGen ? core.selectFields(cur.generations[pickGen], pickGen, nowMs) : {}),
        ...(!pickGen && !cur.generatedUrl && core.currentGenUrl(cur) ? core.selectFields(cur.generations[cur.currentGen], cur.currentGen, nowMs) : {}),
        approvedAt: nowMs, approvedBy: uid || "unknown", generateRequest: null,
        ...(cur.status === "rejected" ? { lastRejection: cur.rejection || null, rejection: null } : {}),
      }),
      extra: () => ({ [`requests/${pid}`]: null }),
    });
    if (!r.item) { skipped.push({ pid, why: r.refusal }); continue; }
    approved.push(pid);
  }
  return { approved, skipped };
}

const newArrivalsApprove = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return approve(admin.database(), request.data || {}, request.auth?.uid, Date.now());
});


// ── use current photo (19 Nov 2026) ──────────────────────────────────────────
// Junid's second route: approve the item with the photo the product ALREADY
// has in the app — no generation, no cost. The product's photo is never
// touched (whatever it is, a staff photo or an earlier studio shot). The item
// records it as its approved photo (generatedUrl, which the chain and the
// poster read) with useCurrentPhoto: true, and what it had before, so
// Un-approve puts it back exactly. The Shopify chain then lists THIS photo and
// leaves the app photo alone (chainCore: useCurrentPhoto).
const NO_STOCK_PRICE = "no stock price on this product yet — the groups post only the stock price";
async function useCurrent(db, { pid }, uid, nowMs) {
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  pid = String(pid);
  const [stockPrice, photoUrl] = await Promise.all([val(db, `products/${pid}/stockPrice`), val(db, `products/${pid}/photoUrl`)]);
  if (core.stockPriceOf({ stockPrice }) === null) return { approved: [], skipped: [{ pid, why: NO_STOCK_PRICE }] };
  const wrong = await priceWrong(db, pid);
  if (wrong) return { approved: [], skipped: [{ pid, why: wrong }] };
  if (typeof photoUrl !== "string" || !/^https:\/\//.test(photoUrl)) return { approved: [], skipped: [{ pid, why: "the product has no photo in the app" }] };
  const r = await moveOne(db, pid, {
    from: core.NEW_LANES, to: "approved", at: nowMs, uid,
    decision: () => ({ action: "approve-current" }),
    extra: () => ({ [`requests/${pid}`]: null }),
    fields: (cur) => ({
      beforeUseCurrent: { generatedUrl: cur.generatedUrl || null, generatedPath: cur.generatedPath || null, status: cur.status },
      generatedUrl: photoUrl, generatedPath: null, useCurrentPhoto: true,
      approvedAt: nowMs, approvedBy: uid || "unknown", generateRequest: null,
      ...(cur.status === "rejected" ? { lastRejection: cur.rejection || null, rejection: null } : {}),
    }),
  });
  if (!r.item) return { approved: [], skipped: [{ pid, why: r.refusal }] };
  return { approved: [pid], skipped: [] };
}

const newArrivalsUseCurrent = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return useCurrent(admin.database(), request.data || {}, request.auth?.uid, Date.now());
});

// ── un-approve (19 Nov 2026) ─────────────────────────────────────────────────
// Approved (not yet posted) → back to New: lane ready when it has a generated
// photo, else new. A "Use current photo" approval gives back exactly what the
// item had. Posted items cannot go back (they are in the groups). A Shopify
// listing the chain already made is left as it is — said in the answer.
async function unapprove(db, { pid }, uid, nowMs) {
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  pid = String(pid);
  // What it goes back to: its own generated photo (lane ready), else plain New.
  const backTo = (cur) => {
    const back = cur.useCurrentPhoto ? (cur.beforeUseCurrent || {}) : null;
    const generatedUrl = back ? back.generatedUrl || null : cur.generatedUrl || null;
    return { back, generatedUrl, lane: generatedUrl || core.currentGenUrl(cur) ? "ready" : "new" };
  };
  const now = await val(db, `${core.ITEMS}/${pid}`);
  if (!now) return { ok: false, why: "not in the New Arrivals queue" };
  const to = backTo(now).lane;
  let wasChained = false;
  const r = await moveOne(db, pid, {
    from: core.APPROVED_LANES, to, at: nowMs, uid,
    decision: () => ({ action: "unapprove" }),
    guard: (cur) => {
      if (cur.destinations && cur.destinations.groups) return "it is already posted to the groups";
      return backTo(cur).lane === to ? null : "it changed meanwhile — try again";
    },
    fields: (cur) => {
      wasChained = !!(cur.chain && (cur.chain.publish || cur.chain.shopify));
      const { back, generatedUrl } = backTo(cur);
      return {
        approvedAt: null, approvedBy: null, useCurrentPhoto: null, beforeUseCurrent: null,
        ...(back ? { generatedUrl, generatedPath: back.generatedPath || null } : {}),
        unapprovedAt: nowMs,
      };
    },
  });
  if (!r.item) return { ok: false, why: r.refusal };
  return { ok: true, status: r.item.status, shopifyNote: wasChained ? "it was already sent to Shopify — that listing stays as it is" : null };
}

const newArrivalsUnapprove = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return unapprove(admin.database(), request.data || {}, request.auth?.uid, Date.now());
});

// ── post all approved (19 Nov 2026) ──────────────────────────────────────────
// NOTHING goes to WhatsApp until Junid presses this. It builds the plan from
// what is approved and not yet posted, read live (stock price, sizes in
// stock, division), and either returns it (dryRun) or queues ONE request at
// new_arrivals/post_requests/{key} for the Mac mini poster, which posts
// exactly those items and marks the request done. Refused while the poster is
// not ready, with the same reason the button shows.
const APPROVED_TTL_MS = 30 * 1000;
const approvedCache = new WeakMap(); // db → { at, v }
async function approvedNotPosted(db, { fresh = false, nowMs = Date.now() } = {}) {
  const hit = approvedCache.get(db);
  if (!fresh && hit && nowMs - hit.at < APPROVED_TTL_MS) return hit.v;
  const v = await readApprovedLanes(db);
  approvedCache.set(db, { at: nowMs, v });
  return v;
}
async function readApprovedLanes(db) {
  const keys = new Map();
  await Promise.all(core.APPROVED_LANES.map(async (s) => {
    const snap = await db.ref(`${core.BY_STATUS}/${s}`).orderByKey().limitToLast(core.INDEX_CEILING).once("value");
    for (const k of Object.keys(snap.val() || {})) if (!keys.has(k)) keys.set(k, s);
  }));
  const posted = new Map();
  await inBatches([...keys.keys()], 50, async (pid) => { posted.set(pid, await val(db, `${core.ITEMS}/${pid}/destinations/groups/at`)); });
  return { laneOf: keys, posted };
}

async function buildPlan(db, nowMs) {
  const { laneOf, posted } = await approvedNotPosted(db, { fresh: true });
  const pids = [...laneOf.keys()].filter((p) => posted.get(p) == null);
  const locations = await stockLocations(db);
  const rows = [];
  const skipped = [];
  await inBatches(pids, 20, async (pid) => {
    const item = await val(db, `${core.ITEMS}/${pid}`);
    if (core.liveTabOf(item) !== "approved" || !item.approvedAt) return;
    if (!item.generatedUrl) { skipped.push({ pid, why: "no approved photo" }); return; }
    const d = await productDetail(db, pid, locations);
    if (!d.raw) { skipped.push({ pid, why: "the product no longer exists" }); return; }
    const wrong = await priceWrong(db, pid, d.raw);
    if (wrong) { skipped.push({ pid, why: wrong }); return; }
    rows.push({
      pid, name: d.summary.name, price: d.summary.stockPrice, division: core.divisionOf(d.raw),
      sizes: d.stock.availableSizes, sizesText: d.stock.availableSizes.join(", "), photoUrl: item.generatedUrl, approvedAt: item.approvedAt,
    });
  });
  const plan = core.postPlan(rows);
  return { ...plan, skipped: [...skipped, ...plan.dropped], at: nowMs };
}

const planSummary = (plan) => plan.posts.map((p) => ({ division: p.division, price: p.price, part: p.part, of: p.of, count: p.items.length, items: p.items.map((i) => ({ pid: i.pid, name: i.name, sizes: i.sizesText })) }));

async function postAll(db, { dryRun = true } = {}, uid, nowMs) {
  const plan = await buildPlan(db, nowMs);
  const posts = planSummary(plan);
  const photos = posts.reduce((n, p) => n + p.count, 0);
  if (dryRun) return { dryRun: true, posts, photos, skipped: plan.skipped };
  const [poster, pause] = await Promise.all([val(db, `${core.ROOT}/poster/status`), pauseSwitch.readPause(db)]);
  const block = core.postAllBlock({ poster, pause, approvedCount: photos }, nowMs);
  if (block) throw new HttpsError("failed-precondition", block);
  // THE REQUEST IS WRITTEN FIRST, THEN CLAIMED. ONE open request at a time,
  // claimed by a transaction (two taps never both pass). A request whose claim
  // is refused is marked "refused" — so a failure at any step never leaves a
  // claim with no request behind it. A request the Mac mini has not finished
  // within REQUEST_EXPIRY_MS is closed as expired: it never posts days later.
  const key = db.ref(`${core.ROOT}/post_requests`).push().key;
  await writeRoot(db, {
    [`post_requests/${key}`]: { at: nowMs, by: uid || "unknown", status: "queued", posts, photos },
    ...await decisionPaths(db, posts[0]?.items[0]?.pid || "p0000000000", { at: nowMs, uid, item: null, action: "post-all" }),
  });
  let blocked = null;
  let expired = null;
  let claim = null;
  try {
    claim = await db.ref(`${core.ROOT}/post_request_open`).transaction((cur) => {
      blocked = null; expired = null;
      if (cur && typeof cur === "object" && Number(cur.at) > nowMs - core.REQUEST_EXPIRY_MS) { blocked = "A Post all is already on its way — wait for it to finish"; return undefined; }
      if (cur) expired = typeof cur === "object" ? cur.key : String(cur);
      return { key, at: nowMs };
    });
  } catch (e) { blocked = `could not queue it (${e.message}) — press again`; }
  if (blocked || !claim || !claim.committed) {
    await writeRoot(db, { [`post_requests/${key}/status`]: "refused", [`post_requests/${key}/endedAt`]: nowMs }).catch(() => {});
    throw new HttpsError("failed-precondition", blocked || "A Post all is already on its way — wait for it to finish");
  }
  if (expired) await writeRoot(db, { [`post_requests/${expired}/status`]: "expired", [`post_requests/${expired}/endedAt`]: nowMs }).catch(() => {});
  return { dryRun: false, queued: key, posts, photos, skipped: plan.skipped };
}

const newArrivalsPostAll = onCall(callableOpts, async (request) => {
  if (!isJunid(request)) throw new HttpsError("permission-denied", "Only Junid or Jafer can post to the groups.");
  const d = request.data || {};
  return postAll(admin.database(), { dryRun: d.dryRun !== false }, request.auth?.uid, Date.now());
});

// ── the live card's list (19 Nov 2026) ───────────────────────────────────────
// SOLD OUT / GONE: what an item needs to know about its product before it is
// listed on New — does it still exist, units in stock (core.stockSummary, the
// card's own count), and is there a stock price. Keyed reads per pid, batched,
// cached per process for STOCK_TTL_MS so the minute refresh does not re-read.
const STOCK_TTL_MS = 3 * 60 * 1000;
const stockCache = new WeakMap(); // db → Map(pid → { v, at })
async function laneStock(db, pids, locations, nowMs = Date.now()) {
  let cache = stockCache.get(db);
  if (!cache) { cache = new Map(); stockCache.set(db, cache); }
  const out = new Map();
  await inBatches(pids, 50, async (pid) => {
    const hit = cache.get(pid);
    if (hit && nowMs - hit.at < STOCK_TTL_MS) { out.set(pid, hit.v); return; }
    const [name, sizes, stockPrice, ...cells] = await Promise.all([
      val(db, `products/${pid}/name`), val(db, `products/${pid}/sizes`), val(db, `products/${pid}/stockPrice`),
      ...locations.map((loc) => val(db, `stock/${loc}/${pid}`)),
    ]);
    const exists = name !== null || sizes !== null;
    const tree = {};
    locations.forEach((loc, j) => { if (cells[j]) tree[loc] = cells[j]; });
    const units = exists ? core.stockSummary(core.productSummary({ sizes }).sizes, tree).totalUnits : 0;
    const v = { exists, units, priced: core.stockPriceOf({ stockPrice }) !== null };
    cache.set(pid, { v, at: nowMs });
    out.set(pid, v);
  });
  return out;
}

// Does an item carry a generated photo? generatedUrl, else its current
// generation's url — keyed scalars, cached per process like laneStock (a photo
// only ever arrives; an item that gains one shows within PHOTO_TTL_MS).
const PHOTO_TTL_MS = 3 * 60 * 1000;
const photoCache = new WeakMap(); // db → Map(pid → { v, at })
async function hasPhotoMap(db, pids, nowMs = Date.now()) {
  let cache = photoCache.get(db);
  if (!cache) { cache = new Map(); photoCache.set(db, cache); }
  const out = new Map();
  await inBatches(pids, 50, async (k) => {
    const hit = cache.get(k);
    if (hit && nowMs - hit.at < PHOTO_TTL_MS) { out.set(k, hit.v); return; }
    const [generatedUrl, currentGen] = await Promise.all([val(db, `${core.ITEMS}/${k}/generatedUrl`), val(db, `${core.ITEMS}/${k}/currentGen`)]);
    const v = !!(generatedUrl || (currentGen && await val(db, `${core.ITEMS}/${k}/generations/${currentGen}/url`)));
    cache.set(k, { v, at: nowMs });
    out.set(k, v);
  });
  return out;
}

/**
 * One page of one live tab.
 *   new       the New lanes, keys from windowStartKey (the upload time IS the
 *             key: orderByKey().startAt — never a whole lane), in stock, split
 *             Sneakers / Clothing, NEWEST UPLOAD FIRST.
 *   approved  approved / chaining / done lanes not yet posted — mixed.
 *   done      the same lanes, posted — most recently posted first.
 * The cursor is the last pid of the page.
 */
async function listLive(db, tabAsked, { cursor = null, limit, group = null, nowMs = Date.now() } = {}) {
  const tab = core.normalizeLiveTab(tabAsked);
  if (!tab) throw new HttpsError("invalid-argument", "Unknown tab.");
  const n = core.listLimit(limit);
  const after = cursor && core.PID_RE.test(String(cursor)) ? String(cursor) : null;
  const since = core.windowStartKey(nowMs);
  const locations = await stockLocations(db);

  // New: the window, by key — and, in parallel, the photo lanes' OLDER keys.
  const newLaneOf = new Map();
  const older = new Map();
  await Promise.all([
    ...core.NEW_LANES.map(async (s) => {
      // limitToLast: past the ceiling it is the OLDEST of the window that is cut, never today's uploads.
      const snap = await db.ref(`${core.BY_STATUS}/${s}`).orderByKey().startAt(since).limitToLast(core.INDEX_CEILING).once("value");
      for (const k of Object.keys(snap.val() || {})) newLaneOf.set(k, newLaneOf.get(k) || s);
    }),
    // A PHOTO WAITING FOR JUNID STAYS, whatever its age (19 Nov 2026): an item
    // in lane ready / rejected that really has a generated photo is his to
    // approve, not to lose to the 20-day window. Only keys BEFORE the window
    // (endAt), by key with the ceiling — these lanes are small.
    ...core.PHOTO_LANES.map(async (s) => {
      const snap = await db.ref(`${core.BY_STATUS}/${s}`).orderByKey().endAt(since).limitToLast(core.INDEX_CEILING).once("value");
      for (const k of Object.keys(snap.val() || {})) older.set(k, older.get(k) || s);
    }),
  ]);
  const photos = await hasPhotoMap(db, [...older.keys()].filter((k) => !newLaneOf.has(k)), nowMs);
  for (const [k, s] of older) if (!newLaneOf.has(k) && photos.get(k)) newLaneOf.set(k, s);
  // RECEIVED AT CENTRAL IN THE WINDOW (Junid, 5 Dec 2026): every product received in the last
  // settings/restockWindowDays days is on New too, whatever its upload date — by the receive's
  // time index and one status scalar per product (never a whole lane).
  const receives = await restock.recentReceives(db, nowMs).catch((e) => { console.error(`newArrivalsList: receives not read — ${e.message}`); return new Map(); });
  await inBatches([...receives.keys()].filter((k) => !newLaneOf.has(k)).slice(0, RECEIVE_STATUS_CAP), 50, async (k) => {
    const st = await val(db, `${core.ITEMS}/${k}/status`);
    if (st && core.NEW_LANES.includes(st)) newLaneOf.set(k, st);
  });
  // Newest first by the later of the upload and the last receive: a product received again is back at the top.
  const sortAt = (k) => Math.max(restock.uploadedAtOf(k) || 0, Number(receives.get(k) && receives.get(k).firstAt) || 0);
  const stock = await laneStock(db, [...newLaneOf.keys()], locations, nowMs);
  const hidden = { soldOut: 0, gone: 0 };
  const newKeys = [...newLaneOf.keys()].filter((k) => {
    const st = stock.get(k);
    if (!st.exists) { hidden.gone += 1; return false; }
    if (!(st.units > 0)) { hidden.soldOut += 1; return false; }
    return true;
  });
  const groups = await groupsOf(db, newKeys, nowMs);
  const groupCounts = Object.fromEntries(core.GROUPS.map((x) => [x, 0]));
  const noStockPrice = Object.fromEntries(core.GROUPS.map((x) => [x, 0]));
  for (const k of newKeys) { groupCounts[groups.get(k)] += 1; if (!stock.get(k).priced) noStockPrice[groups.get(k)] += 1; }

  // Approved / Done: the approved lanes, split by the posted marker.
  const { laneOf: apprLaneOf, posted } = await approvedNotPosted(db, { nowMs });
  const approvedKeys = [...apprLaneOf.keys()].filter((k) => posted.get(k) == null);
  const doneKeys = [...apprLaneOf.keys()].filter((k) => posted.get(k) != null);
  const tabCounts = { new: newKeys.length, approved: approvedKeys.length, done: doneKeys.length };

  const g = tab === "new" ? core.normalizeGroup(group) || "sneakers" : null;
  let ordered;
  if (tab === "new") ordered = newKeys.filter((k) => groups.get(k) === g).sort((a, b) => sortAt(b) - sortAt(a) || core.keyCmp(b, a));
  else if (tab === "approved") ordered = approvedKeys.sort((a, b) => core.keyCmp(b, a));
  else ordered = doneKeys.sort((a, b) => (Number(posted.get(b)) || 0) - (Number(posted.get(a)) || 0) || core.keyCmp(b, a));
  let start = 0;
  if (after) {
    const i = ordered.indexOf(after);
    // A posted item never leaves Done, so a Done cursor that is gone means the end — never page 1 again.
    // New is ordered by (sortAt, key), newest first — a cursor that left the list (approved, skipped) resumes
    // at the first card after its own place in THAT order, not by key (architect review).
    const below = tab === "new"
      ? (k) => sortAt(k) < sortAt(after) || (sortAt(k) === sortAt(after) && core.keyCmp(k, after) < 0)
      : (k) => core.keyCmp(k, after) < 0;
    start = i >= 0 ? i + 1 : (tab === "done" ? ordered.length : ordered.findIndex(below));
    if (start < 0) start = ordered.length;
  }
  const pageKeys = ordered.slice(start, start + n);
  const more = ordered.length > start + n;
  const laneOf = tab === "new" ? newLaneOf : apprLaneOf;

  const items = (await inBatches(pageKeys, 10, async (pid) => {
    const item = await val(db, `${core.ITEMS}/${pid}`);
    const repair = core.indexRepair(pid, laneOf.get(pid), item);
    if (repair) await db.ref(core.ROOT).update(repair);
    if (core.liveTabOf(item) !== tab) return null;
    const d = await productDetail(db, pid, locations);
    // The stock check above may be up to 3 minutes old: a card sold out or deleted since is left off New.
    if (tab === "new" && (!d.raw || !(d.stock.totalUnits > 0))) return null;
    const up = core.uploadedAt(pid, d.raw);
    const rec = receives.get(pid);
    const receive = rec ? restock.receiveView(rec, restock.unitsIn(await val(db, `stock/${restock.CENTRAL}/${pid}`))) : null;
    return {
      ...core.cardItem(item), ...core.sourceFields(pid, item, d.raw),
      product: d.summary, availableSizes: d.stock.availableSizes, totalUnits: d.stock.totalUnits, stockKnown: d.stock.stockKnown,
      uploadedAt: up.at, uploadedFrom: up.from, division: d.raw ? core.divisionOf(d.raw) : null,
      // The last receive at Central: when, the sizes and quantities this time, and Central's total now.
      ...(receive ? { receive } : {}),
      // The house the product belongs to, for the house-style chooser's starting choice (Junid, 30 Nov 2026).
      ...(d.raw && (d.raw.concreteProduct === true || (d.raw.concreteProduct === undefined && d.raw.listOnConcrete === true)) ? { concrete: true } : {}),
    };
  })).filter(Boolean);

  const [stats, poster, pause] = await Promise.all([val(db, `${core.ROOT}/stats`), val(db, `${core.ROOT}/poster/status`), pauseSwitch.readPause(db)]);
  return {
    tab, items, total: ordered.length, nextCursor: more && pageKeys.length ? pageKeys[pageKeys.length - 1] : null,
    tabCounts, group: g, groupCounts: tab === "new" ? groupCounts : null, noStockPrice, hidden, windowDays: core.WINDOW_DAYS,
    receiveWindowDays: await restock.readWindowDays(db, nowMs),
    stats: stats || null, defaultMethod: DEFAULT_METHOD, pause,
    postAll: { block: core.postAllBlock({ poster, pause, approvedCount: approvedKeys.length }, nowMs), poster: poster || null },
  };
}

// The most status scalars one list call reads for received products outside the upload window (newest first).
const RECEIVE_STATUS_CAP = 2500;

// ── generate / regenerate ────────────────────────────────────────────────────
// MOVED (4 Oct): a photo is made by newArrivalsStudio (studio.js), which calls
// Gemini directly on Junid's tap and answers on the same connection. The old
// callable wrote a request for the Mac mini queue, which is retired — a
// request nobody serves would hold the item's Approve back for ever, so it
// refuses and says what to do. (An older card bundle still calls it.)
//
// A NEW LAP: what a fresh photo clears when it lands — the approval, the
// chain, the names and the destinations belong to the photo before it.
const NEW_LAP = Object.freeze({
  checker: null, namePending: null, chain: null, suggestedName: null, suggestedNameSource: null,
  nameProposedAt: null, destinations: null, approvedAt: null, approvedBy: null, rejection: null,
});
async function generate() {
  throw new HttpsError("failed-precondition", "Generate has moved — reload this page, then tap Generate again.");
}

const newArrivalsGenerate = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return generate();
});

// ── skip / restore ───────────────────────────────────────────────────────────
// Skip — don't advertise: new, ready or rejected → skipped. Never generated,
// posted or published; marked in the data (status "skipped", skippedFrom), never
// deleted. The card has no Skipped tab any more: Restore is its 8-second Undo,
// which puts the item back where it was (skippedFrom: its lane), in its
// place (the index value is its enqueuedAt; the order is the pid key).
// Nothing else moves it back (enqueue only repairs the index of an item
// already queued, whatever its status).
async function skip(db, { pids }, uid, nowMs) {
  const list = pidList(pids);
  const done = [];
  const skipped = [];
  await inBatches(list, 10, async (pid) => {
    const r = await moveOne(db, pid, {
      from: ["new", "ready", "rejected"], to: "skipped", at: nowMs, uid,
      decision: () => ({ action: "skip" }),
      extra: () => ({ [`requests/${pid}`]: null }),
      // While the photo studio is making its photo the item waits (a Skip would
      // let a second Generate start beside the first); an old queue request is
      // simply dropped with the skip, as before.
      guard: (cur) => (cur.generateRequest && cur.generateRequest.studio === true && core.requestPending(cur, nowMs) ? "its photo is being made — skip it when it lands" : null),
      fields: (cur) => ({ skippedAt: nowMs, skippedBy: uid || "unknown", skippedFrom: cur.status, generateRequest: null }),
    });
    if (!r.item) { skipped.push({ pid, why: r.refusal }); return; }
    done.push(pid);
  });
  return { skippedPids: done, skipped };
}

async function restore(db, { pids }, uid, nowMs) {
  const list = pidList(pids);
  const done = [];
  const skipped = [];
  await inBatches(list, 10, async (pid) => {
    // Back to the lane it was skipped from (an older skip, with no
    // skippedFrom, came from New). The move itself still checks "skipped".
    const was = await val(db, `${core.ITEMS}/${pid}/skippedFrom`);
    const r = await moveOne(db, pid, {
      from: "skipped", to: was === "rejected" || was === "ready" ? was : "new", at: nowMs, uid,
      decision: () => ({ action: "restore" }),
      fields: () => ({ skippedAt: null, skippedBy: null, skippedFrom: null }),
    });
    if (!r.item) { skipped.push({ pid, why: r.refusal }); return; }
    done.push(pid);
  });
  return { restored: done, skipped };
}

const newArrivalsSkip = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return skip(admin.database(), request.data || {}, request.auth?.uid, Date.now());
});
const newArrivalsRestore = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return restore(admin.database(), request.data || {}, request.auth?.uid, Date.now());
});

// ── reject ───────────────────────────────────────────────────────────────────
// Junid's reject-reason signal: ONE of the chips (no typing) on any item with
// a photo and no pending request → lane rejected. The item stays on the New
// tab, with its photos; Approve stays available (it then logs approve-anyway).
async function reject(db, { pid, reason }, uid, nowMs) {
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  if (!core.REJECT_CHIPS.includes(reason)) throw new HttpsError("invalid-argument", "Pick one of the reasons.");
  // JUNID'S FEEDBACK ONLY (4 Oct): a reject chip is LOGGED against the photo
  // shown (the learning report reads it) — the item does not move, nothing is
  // hidden, and no generation follows. Regenerate / Skip / Approve are his moves.
  pid = String(pid);
  const item = await val(db, `${core.ITEMS}/${pid}`);
  if (!item || !core.NEW_LANES.includes(item.status)) throw new HttpsError("failed-precondition", "Can't note that — the item is not on the New tab.");
  if (core.requestPending(item, nowMs)) throw new HttpsError("failed-precondition", "Can't note that — a new photo is being generated.");
  if (!(item.generatedUrl || core.currentGenUrl(item))) throw new HttpsError("failed-precondition", "Can't note that — it has no generated photo.");
  // The row names the photo the chip was given on — an older item with only a
  // main photo URL gets a snapshot of that URL (CodeRabbit).
  const shown = core.currentGenUrl(item) ? item
    : { ...item, currentGen: "main", generations: { ...(item.generations || {}), main: { url: String(item.generatedUrl), path: item.generatedPath || null } } };
  await writeRoot(db, await decisionPaths(db, pid, { at: nowMs, uid, item: shown, action: "reject", reason }));
  return { ok: true, noted: true };
}

const newArrivalsReject = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return reject(admin.database(), request.data || {}, request.auth?.uid, Date.now());
});

// ── retry ────────────────────────────────────────────────────────────────────
// RETIRED (Junid, 3 Oct): "Retry" cleared the photo and reset the item to New;
// nothing may reset a generated item. Regenerate keeps the photos and makes
// one more. The callable stays exported (an old card bundle may call it) and
// says so instead of acting.
async function retry(db, pid) {
  if (!core.PID_RE.test(String(pid || ""))) throw new HttpsError("invalid-argument", "Not a product id.");
  throw new HttpsError("failed-precondition", "Retry is retired — tap Regenerate (the photos are kept).");
}

const newArrivalsRetry = onCall(callableOpts, async (request) => {
  await assertNewArrivalsAccess(request);
  return retry(admin.database(), request.data?.pid, request.auth?.uid, Date.now());
});

module.exports = {
  newArrivalsEnqueue, newArrivalsList, newArrivalsApprove, newArrivalsRetry,
  newArrivalsGenerate, newArrivalsSkip, newArrivalsRestore, newArrivalsReject, newArrivalsSelect, newArrivalsLove,
  newArrivalsHow, newArrivalsMethod, newArrivalsPause, newArrivalsUseCurrent, newArrivalsUnapprove, newArrivalsPostAll,
  // for tests
  NO_STOCK_PRICE,
  _internals: { NO_STOCK_PRICE, productDetail, stockLocations, listLive, laneStock, useCurrent, unapprove, postAll, buildPlan, enqueue, listTab, approve, retry, generate, skip, restore, reject, select, love, how, setMethod, setPause, isJunid, assertNewArrivalsAccess, decisionPaths, NEW_LAP },
};
