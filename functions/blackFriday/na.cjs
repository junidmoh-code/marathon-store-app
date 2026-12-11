// ─── BLACK FRIDAY 2026 — NEW ARRIVALS ON THE BLACK FRIDAY CARD (Junid, 20 Nov) ─
// The card's "New Arrivals" tab is the New Arrivals queue itself
// (new_arrivals/items, the same data the New Arrivals card shows):
//   • ONE APPROVAL. A New Arrival is approved, rejected (skipped) or taken
//     back through New Arrivals' own moves (newArrivals.js approve / useCurrent
//     / skip / restore / unapprove), and its Black Friday pick
//     (bf_campaign_2026/picks/{pid}, src "na") MIRRORS the New Arrivals item —
//     written right after the tap here, and by bfNaMirror for a tap on the New
//     Arrivals card. Approving in either place is one approval.
//   • ONE PHOTO. The approved photo is the item's generatedUrl (its New
//     Arrivals AI photo, or the app photo for "Use current photo"); pick.shown
//     pins it and the posting brain sends exactly that.
//   • Uploaded in the past 20 days (the New Arrivals window, by key), still
//     in the New lanes, in stock, never a paper bag or a price placeholder,
//     any quantity. A product that is both new and 13+ shows ONLY here.
// Pure helpers first; the database work below takes `db`.
"use strict";

const naCore = require("../newArrivals/core.cjs");
const bfCore = require("./core.cjs");
const restock = require("../newArrivals/restock.cjs");
const { originalPhotoOf } = require("../newArrivals/sourcePhoto.cjs");

const ROOT = "bf_campaign_2026";
// The campaign began 19 Nov 2026 (SAST): an approval on the New Arrivals card from then on also posts here.
const CAMPAIGN_START_MS = Date.UTC(2026, 10, 18, 22, 0, 0);

// ── the kind (marathon-group-poster src/bf/core.mjs kindOf, the build's own rule) ─
const FOOTWEAR_KEYS = Object.freeze(["sneakers", "running-shoes", "boots", "soccer-boots", "slides", "loafers", "kids-shoes", "designer-shoes", "sandals"]);
const HEADWEAR_KEYS = Object.freeze(["caps-beanies", "fitted-caps", "visors", "caps", "beanies"]);
const ACCESSORY_KIND = Object.freeze({ bags: "bags", belts: "belts", sunglasses: "sunglasses", watches: "watches", "chains-bracelets": "jewellery" });
const SUBCATEGORY_KIND = Object.freeze({ "Eyewear": "sunglasses", "Belts": "belts", "Jewellery": "jewellery", "Watches": "watches", "Bags": "bags", "Caps & Hats": "headwear", "Hats": "headwear", "Caps": "headwear", "Beanies": "headwear", "Sneakers": "sneakers", "Soccer Boots": "sneakers", "Slides": "sneakers", "Perfume": "perfume" });
const NAME_KIND = Object.freeze([
  [/\b(perfume|eau de|edp|edt|cologne|fragrance)\b/i, "perfume"],
  [/\b(caps?|beanies?|bucket hat|hats?|visors?|snapback|trucker)\b/i, "headwear"],
  [/\b(sunglass(es)?|shades|eyewear)\b/i, "sunglasses"],
  [/\b(belts?)\b/i, "belts"],
  [/\b(watch(es)?)\b/i, "watches"],
  [/\b(chains?|bracelets?|necklaces?|earrings?|rings?|pendants?)\b/i, "jewellery"],
  [/\b(bags?|backpacks?|pouch|wallets?|sling)\b/i, "bags"],
]);
/** sneakers · clothing · headwear · perfume · bags · belts · sunglasses · watches · jewellery · accessories. Pure. */
function kindOf(p) {
  const k = String((p && p.categoryKey) || ""), c = String((p && p.category) || "");
  const name = String((p && p.name) || "");
  if (k === "perfumes" || c === "Perfume") return "perfume";
  if (FOOTWEAR_KEYS.includes(k)) return "sneakers";
  if (HEADWEAR_KEYS.includes(k)) return "headwear";
  const byName = () => { for (const [re, kind] of NAME_KIND) if (re.test(name)) return kind; return null; };
  if (k === "chains-bracelets" || (k && c === "Accessories" && !ACCESSORY_KIND[k])) return byName() || ACCESSORY_KIND[k] || "accessories";
  if (ACCESSORY_KIND[k]) return ACCESSORY_KIND[k];
  if (k && /^belts?\b/i.test(name)) return "belts";
  if (k) return c === "Accessories" ? "accessories" : "clothing";
  const sub = SUBCATEGORY_KIND[String((p && p.subcategory) || "")];
  if (sub) return sub;
  if (c === "Footwear") return "sneakers";
  for (const [re, kind] of NAME_KIND) if (re.test(name)) return kind;
  return c === "Accessories" ? "accessories" : "clothing";
}
const isPaperBag = (p) => String((p && p.categoryKey) || "") === "packaging" || /paper\s*-?\s*bag/i.test(String((p && p.name) || ""));
const isPricePlaceholder = (p) => String((p && p.category) || "") === "Price Products";
/**
 * New Arrivals' own studio frames footwear and clothing (its plates): those
 * New Arrivals rows generate on the New Arrivals item as before. Every other
 * kind (caps, beanies, perfume, bags …) generates through Black Friday's
 * Generate — the SAME shared generator — onto the Black Friday photo. Pure.
 */
const naCanGenerate = (kind) => kind === "sneakers" || kind === "clothing";

/** The upload time: the product id is "p" + the creation time (New Arrivals' window is by this key). Pure. */
function uploadedAtOf(pid, product = null) {
  return naCore.uploadedAt(pid, product).at;
}

const APPROVED = naCore.APPROVED_LANES;
const NEW = naCore.NEW_LANES;

/**
 * The Black Friday pick a New Arrivals item stands for, or undefined to leave
 * the pick alone. item: new_arrivals/items/{pid} (status, generatedUrl,
 * approvedAt, approvedBy, skippedAt); facts: { price, kind, name, sizes, qty };
 * cur: the pick now. Pure.
 */
function mirrorPick(pid, item, facts, cur, { inWindow = false } = {}) {
  const status = item && item.status;
  const ours = !!cur && cur.src === "na";
  // A decision Junid made on the Black Friday card itself (not mirrored) is never overwritten from New Arrivals —
  // unless the product was RECEIVED AGAIN after it (Junid, 5 Dec 2026): a new receive is a new decision.
  const receivedSince = !!cur && Number(item && item.restockAt) > (Number(cur.at) || 0);
  if (cur && cur.state && !ours && !receivedSince) return undefined;
  if (status && APPROVED.includes(status)) {
    const at = Number(item.approvedAt) || 0;
    // An approval made before the campaign (even of a product still in the 20-day window) is not a
    // Black Friday approval: its chain moves (approved → chaining → done) must never post it here.
    if (!ours && !(at >= CAMPAIGN_START_MS)) return undefined;
    // A Black Friday decision older than the receive is replaced only by an approval made after the receive.
    if (!ours && cur && cur.state && !(at > Number(item.restockAt))) return undefined;
    const shown = item.generatedUrl || null;
    if (!shown || !(at > 0)) return undefined;
    if (ours && cur.state === "approved" && Number(cur.at) === at && cur.shown === shown) return undefined;
    return {
      state: "approved", src: "na", sig: "na", shown, at, by: item.approvedBy || null, section: "newArrivals",
      source: "new_arrivals", approvedBy: item.approvedBy || null, approvedAt: at,
      price: facts.price ?? null, kind: facts.kind || "clothing", name: facts.name || "", sizes: facts.sizes || "",
      ...(item.useCurrentPhoto ? { useCurrent: true } : {}),
    };
  }
  if (status === "skipped") {
    if (!ours && (!inWindow || !(Number(item.skippedAt) >= CAMPAIGN_START_MS))) return undefined;
    if (!ours && cur && cur.state && !(Number(item.skippedAt) > Number(item.restockAt))) return undefined;
    if (ours && cur.state === "rejected") return undefined;
    return { state: "rejected", src: "na", at: Number(item.skippedAt) || Date.now(), by: item.skippedBy || null, section: "newArrivals", name: facts.name || "" };
  }
  if (status && NEW.includes(status)) {
    // Taken back on either card: back to review. A Black Friday approval made on its own (src not "na") stays.
    if (ours && cur.state) return { name: cur.name || facts.name || "" };
    return undefined;
  }
  return undefined;
}

// THE FIDELITY GATE (29 Nov 2026): a failure that was the gate rejecting the AI photo says so on the card.
const withAiRejected = (f) => (f ? { ...f, ...(/^AI photo rejected/.test(f.reason) ? { aiRejected: true } : {}) } : null);

/**
 * One New Arrivals row as the Black Friday card shows it (the same shape as
 * core.viewItem). base: the build's row (items/main|under) or one made live;
 * na: { status, generatedUrl, currentGen, generateRequest, useCurrentPhoto }. Pure.
 */
function viewNaRow(pid, base, na, { nowMs = Date.now(), uploadedAt = null, photo = null } = {}) {
  const kind = base.kind || "clothing";
  const gen = na && na.generatedUrl && !na.useCurrentPhoto ? na.generatedUrl : null;
  // THE BLACK FRIDAY PHOTO LAYER (20 Nov 2026): his own photo (Replace photo / Find online) or a photo made by
  // Black Friday's Generate is on bf_campaign_2026/photos/{pid}; while one is chosen the row shows it, and
  // Approve approves exactly it as a Black Friday decision (the New Arrivals item is left as it is).
  const bfSig = bfCore.sigOf(photo);
  const bf = bfSig !== "current" ? photo.gens[bfSig] : null;
  const source = bfCore.sourceOf(photo);
  const aiId = bfCore.latestAiId(photo);
  const layer = {
    bfPhoto: !!bf, srcId: source ? source.id : null, srcUrl: source ? source.url : null, srcFrom: source ? source.src : null, aiGenId: aiId,
    gallery: bfCore.galleryOf(base.photo || null, photo, { extra: gen ? [{ id: "na", url: gen, label: "Generated (New Arrivals)" }] : [] }),
    noPrice: !bfCore.hasPrice(base.price),
    // Which generator a Generate tap goes to: New Arrivals' studio (footwear/clothing, no Black Friday photo
    // chosen), else Black Friday's — both are the one shared generator.
    naStudio: naCanGenerate(kind) && !bf && !source,
    // The product's division, for the house-style chooser's starting choice (same rule as core.viewItem).
    ...(base.concreteProduct === true || (base.concreteProduct === undefined && base.listOnConcrete === true) ? { concrete: true } : {}),
  };
  if (bf) {
    return {
      pid, name: base.name || pid, price: base.price, qty: Number(base.qty) || 0, sizes: base.sizes || "", kind,
      big: (Number(base.qty) || 0) >= 30, na: true, src: "na",
      photo: base.photo || null, shown: bf.url, use: "generated", genId: bfSig, sig: bfSig,
      shownFrom: bfCore.isSourceGen(bf) ? bf.src : "ai",
      houseStyle: bfCore.isSourceGen(bf) ? null : bfCore.houseStyleOf(bf),
      ...(bf.qualityFlag === "blurred_bottom" ? { blurred: true } : {}),
      generatedUrl: aiId ? photo.gens[aiId].url : null, generations: Object.values(photo.gens).filter((g) => g && g.url && !bfCore.isSourceGen(g)).length,
      generating: bfCore.isQueued(photo, nowMs) || !!(photo.generating && nowMs - Number(photo.generating.at) < bfCore.CLAIM_MS),
      ...(bfCore.isQueued(photo, nowMs) ? { queued: true } : {}),
      styleApproved: true, canGenerate: true,
      failed: withAiRejected(photo.failed && photo.failed.at ? { at: photo.failed.at, reason: String(photo.failed.reason || "") } : null),
      tab: "newArrivals", changedSinceApproval: false, posted: null,
      uploadedAt: uploadedAt || uploadedAtOf(pid), ...layer,
    };
  }
  const bfGenerating = !!(photo && photo.generating && nowMs - Number(photo.generating.at) < bfCore.CLAIM_MS);
  return {
    pid, name: base.name || pid, price: base.price, qty: Number(base.qty) || 0, sizes: base.sizes || "", kind,
    big: (Number(base.qty) || 0) >= 30, na: true, src: "na",
    photo: base.photo || null, shown: gen || base.photo || null,
    // sig: the photo shown — its New Arrivals generation, "na" (its main AI photo, no generation id), or "current".
    use: gen ? "generated" : "current", genId: gen ? (na.currentGen || null) : null, sig: gen ? (na.currentGen || "na") : "current",
    generatedUrl: gen, generations: na && na.currentGen ? 1 : 0,
    shownFrom: gen ? "na" : "app",
    generating: bfCore.isQueued(photo, nowMs) || bfGenerating || !!(na && naCore.requestPending(na, nowMs) && na.generateRequest && na.generateRequest.studio === true),
    ...(bfCore.isQueued(photo, nowMs) ? { queued: true } : {}),
    styleApproved: true, canGenerate: true,
    failed: withAiRejected(photo && photo.failed && photo.failed.at && (!layer.naStudio || photo.failed.queue) ? { at: photo.failed.at, reason: String(photo.failed.reason || "") }
      : na && na.lastAttempt && na.lastAttempt.failed && !na.currentGen ? { at: na.lastAttempt.at || null, reason: String(na.lastAttempt.reason || "") } : null),
    tab: "newArrivals", changedSinceApproval: false, posted: null,
    uploadedAt: uploadedAt || uploadedAtOf(pid), ...layer,
  };
}

// ── the database side ────────────────────────────────────────────────────────
const val = async (db, path) => (await db.ref(path).once("value")).val();

/** The New Arrivals window: pid → lane, every lane, by key from the window's start (never a whole lane). */
async function windowLanes(db, nowMs) {
  const since = naCore.windowStartKey(nowMs);
  const out = new Map();
  await Promise.all(["new", "generating", "ready", "rejected", "approved", "chaining", "done", "skipped"].map(async (lane) => {
    const snap = await db.ref(`${naCore.BY_STATUS}/${lane}`).orderByKey().startAt(since).limitToLast(naCore.INDEX_CEILING).once("value");
    for (const k of Object.keys(snap.val() || {})) if (!out.has(k)) out.set(k, lane);
  }));
  // RECEIVED AT CENTRAL IN THE WINDOW (Junid, 5 Dec 2026): every product received in the last
  // settings/restockWindowDays days, whatever its upload date — by the receive's time index and one
  // status scalar each (never a whole lane).
  const receives = await recentReceives(db, nowMs);
  // ALWAYS ON THE TAB (Junid, 11 Dec 2026: the paper bags): bf_campaign_2026/naExtra/{pid} = true lists a waiting
  // product whatever its upload date (a small keyed list; one status scalar each). Paper bags are allowed for these.
  const extra = new Set(Object.keys((await val(db, `${ROOT}/naExtra`).catch(() => null)) || {}).filter((k) => /^p\d{6,}$/.test(k)));
  await inBatches([...extra].filter((k) => !out.has(k)), 50, async (k) => {
    const st = await val(db, `${naCore.ITEMS}/${k}/status`);
    if (st) out.set(k, st);
  });
  out.extra = extra;
  // (capped, newest receive first: the read stays bounded however many receives the window holds)
  await inBatches([...receives.keys()].filter((k) => !out.has(k)).slice(0, 2500), 50, async (k) => {
    const st = await val(db, `${naCore.ITEMS}/${k}/status`);
    if (st) out.set(k, st);
  });
  return out;
}
/** The receives in the window (restock.cjs), or an empty map when they cannot be read (the list still works). */
async function recentReceives(db, nowMs) {
  try { return await restock.recentReceives(db, nowMs); } catch (e) { console.error(`bf: receives not read — ${e.message}`); return new Map(); }
}
// Central's total for a row, cached 3 minutes per instance (one keyed read of stock/central/{pid}).
const centralCache = new Map();
async function centralUnits(db, pid, nowMs) {
  const hit = centralCache.get(pid);
  if (hit && nowMs - hit.at < LIVE_TTL_MS) return hit.v;
  const v = restock.unitsIn(await val(db, `stock/${restock.CENTRAL}/${pid}`));
  centralCache.set(pid, { v, at: nowMs });
  if (centralCache.size > 5000) for (const k of [...centralCache.keys()].slice(0, 1500)) centralCache.delete(k);
  return v;
}

// A product not in the 05:00 build (uploaded since, or out of stock then): read live, cached 3 minutes per instance.
const LIVE_TTL_MS = 3 * 60 * 1000;
const liveCache = new Map();
async function liveRow(db, pid, nowMs, na, { allowBag = false } = {}) {
  const key = allowBag ? `${pid}|bag` : pid;
  const hit = liveCache.get(key);
  if (hit && nowMs - hit.at < LIVE_TTL_MS) return hit.v;
  const locs = await na._internals.stockLocations(db);
  const d = await na._internals.productDetail(db, pid, locs);
  const p = d.raw;
  let v = null;
  if (p && !p.mergedInto && (allowBag || !isPaperBag(p)) && !isPricePlaceholder(p) && d.stock && d.stock.totalUnits > 0 && p.photoUrl) {
    v = {
      name: p.name || pid, price: naCore.stockPriceOf(p), qty: d.stock.totalUnits,
      sizes: (d.stock.availableSizes || []).map(String).join(", "),
      // The card's "Original": after an approval switched the display photo, the kept original (S65).
      photo: originalPhotoOf(p), kind: kindOf(p),
      uploadedAt: uploadedAtOf(pid, p),
    };
  }
  liveCache.set(key, { v, at: nowMs });
  if (liveCache.size > 3000) for (const k of [...liveCache.keys()].slice(0, 1000)) liveCache.delete(k);
  return v;
}

// THE CURRENT STOCK PRICE (Junid, 11 Dec 2026): what the card shows and Approve checks is the product's stock price
// now, never a copy saved at the 05:00 build, upload or intake. One keyed read each (products/{pid}/stockPrice; the
// name only when there is no price, to tell "no price" from "no product record"). Never cached: a price just set
// counts at once (a write to products/{pid}/stockPrice also rebuilds the card's stored list, cardIndex.js).
// → the price, null (no price), or undefined (no product record / the read failed: keep the row's own).
async function livePrice(db, pid) {
  try {
    const sp = await val(db, `products/${pid}/stockPrice`);
    if (sp === null || sp === undefined) { const name = await val(db, `products/${pid}/name`); if (name === null || name === undefined) return undefined; }
    return naCore.stockPriceOf({ stockPrice: sp });
  } catch (e) { return undefined; }
}
/**
 * Every row of these tabs shows the live stock price. noPrice follows it, except on an APPROVED row: there it stays
 * what posts (the approval's own price, core.viewItem), so the block and the post never disagree. Mutates the rows.
 */
async function livePrices(db, rows) {
  await inBatches(rows.filter((r) => r && r.pid), 50, async (r) => {
    const v = await livePrice(db, r.pid);
    if (v === undefined) return;
    r.price = v;
    if (r.tab !== "approved") r.noPrice = !bfCore.hasPrice(v);
  });
}

/** The few New Arrivals fields a row needs — keyed scalars, never the item's generations. */
async function naFields(db, pid, lane = null) {
  // Lane "new" holds no photo yet (a landed photo moves it to "ready"): two reads instead of six.
  if (lane === "new") {
    const [generateRequest, lastAttempt, restockAt] = await Promise.all([val(db, `${naCore.ITEMS}/${pid}/generateRequest`), val(db, `${naCore.ITEMS}/${pid}/lastAttempt`), val(db, `${naCore.ITEMS}/${pid}/restockAt`)]);
    return { status: "new", generatedUrl: null, currentGen: null, generateRequest, useCurrentPhoto: null, lastAttempt, restockAt };
  }
  const f = ["status", "generatedUrl", "currentGen", "generateRequest", "useCurrentPhoto", "lastAttempt", "restockAt"];
  const vals = await Promise.all(f.map((k) => val(db, `${naCore.ITEMS}/${pid}/${k}`)));
  return Object.fromEntries(f.map((k, i) => [k, vals[i]]));
}

async function inBatches(xs, width, fn) {
  const out = [];
  for (let i = 0; i < xs.length; i += width) out.push(...await Promise.all(xs.slice(i, i + width).map(fn)));
  return out;
}

/**
 * The New Arrivals tab. lanes: windowLanes(); items: { main, under } rows of
 * the build; picks: the Black Friday picks. → { rows, naSet } — naSet: every
 * product in the window (for "shows ONLY under New Arrivals" and the
 * Approved split).
 */
async function naTab(db, { lanes, items, picks, photos = {}, nowMs, na, underRow = async () => null, receives = null }) {
  const rows = [];
  const recs = receives || await recentReceives(db, nowMs);
  const pids = [...lanes.entries()].filter(([, lane]) => NEW.includes(lane)).map(([pid]) => pid);
  await inBatches(pids, 50, async (pid) => {
    const pick = picks[pid];
    const rec = recs.get(pid) || null;
    const decided = pick && (pick.state === "rejected" || pick.state === "approved");
    // decided: Rejected list / Approved tab — unless received again since (a new receive is a new decision).
    // (settledFrom: never later than the server saw the receive — a fast device clock cannot outlive an approval.)
    if (decided && !(rec && rec.restock === true && restock.settledFrom(rec) > (Number(pick.at) || 0))) return;
    const built = (items.main || {})[pid] || (items.under || {})[pid] || (await underRow(pid)) || null;
    const base = built ? { ...built, uploadedAt: uploadedAtOf(pid) } : await liveRow(db, pid, nowMs, na, { allowBag: !!(lanes.extra && lanes.extra.has(pid)) });
    if (!base) return;
    const f = await naFields(db, pid, lanes.get(pid));
    if (!f.status || !NEW.includes(f.status)) return;
    const row = viewNaRow(pid, base, f, { nowMs, uploadedAt: base.uploadedAt, photo: (photos || {})[pid] || null });
    // WHAT CAME IN (Junid, 5 Dec 2026): the last receive at Central — when, the sizes and quantities this
    // time, and Central's total now — and the row's place: newest of upload and receive first.
    if (rec) row.receive = restock.receiveView(rec, await centralUnits(db, pid, nowMs).catch(() => null));
    row.sortAt = Math.max(Number(row.uploadedAt) || 0, Number(rec && rec.firstAt) || 0);
    rows.push(row);
  });
  rows.sort((a, b) => (b.sortAt || 0) - (a.sortAt || 0) || (a.pid < b.pid ? 1 : -1));
  return rows;
}

/** The facts a mirrored pick carries: the build's row, else the product read live. */
async function factsOf(db, pid, nowMs, na) {
  const built = (await val(db, `${ROOT}/items/main/${pid}`)) || (await val(db, `${ROOT}/items/under/${pid}`));
  if (built) { const lp = await livePrice(db, pid); return { price: lp === undefined ? built.price : lp, kind: built.kind, name: built.name, sizes: built.sizes, qty: built.qty }; }
  const live = await liveRow(db, pid, nowMs, na, { allowBag: !!(await val(db, `${ROOT}/naExtra/${pid}`).catch(() => null)) }).catch(() => null);
  if (live) { const lp = await livePrice(db, pid); return lp === undefined ? live : { ...live, price: lp }; } // (the row may be cached; the price never)
  const [name, stockPrice, categoryKey, category, subcategory] = await Promise.all(["name", "stockPrice", "categoryKey", "category", "subcategory"].map((k) => val(db, `products/${pid}/${k}`)));
  return { name: name || pid, price: naCore.stockPriceOf({ stockPrice }), kind: kindOf({ name, categoryKey, category, subcategory }), sizes: "" };
}

/**
 * A New Arrival that is not in the 05:00 build (uploaded since, or under the
 * build's rules): the campaign row made from the product as it is now, so its
 * Black Friday photo can be generated and approved. → row | null
 */
async function campaignRowOfNa(db, pid, nowMs, na) {
  const status = await val(db, `${naCore.ITEMS}/${pid}/status`);
  if (!status) return null;
  const live = await liveRow(db, pid, nowMs, na).catch(() => null);
  if (live) return { ...live, na: true };
  const f = await factsOf(db, pid, nowMs, na);
  // The card's "Original" (S65): the kept original once an approval switched the display photo. Child reads only.
  const [photoUrl, photoUrlOriginal, photoSource] = await Promise.all(["photoUrl", "photoUrlOriginal", "photoSource"].map((k) => val(db, `products/${pid}/${k}`)));
  const photo = originalPhotoOf({ photoUrl, photoUrlOriginal, photoSource });
  return { name: f.name || pid, price: f.price ?? null, kind: f.kind || "clothing", sizes: f.sizes || "", qty: Number(f.qty) || 0, photo: photo || null, na: true };
}

/** Bring the Black Friday pick in line with the New Arrivals item (one approval). → { changed, pick } */
async function mirror(db, pid, nowMs, opts = {}) {
  // The item may move while this runs (an un-approve right after an approve): settle on the item as it ends up.
  let out = { changed: false };
  let wrote = false; // did ANY pass of this run write the pick? (a later pass that finds it already written says "no change")
  for (let i = 0; i < 3; i++) {
    const before = await val(db, `${naCore.ITEMS}/${pid}/status`);
    out = await mirrorOnce(db, pid, nowMs, opts);
    wrote = wrote || !!out.changed;
    if ((await val(db, `${naCore.ITEMS}/${pid}/status`)) === before) break;
  }
  return { ...out, changed: wrote };
}
async function mirrorOnce(db, pid, nowMs, { na = require("../newArrivals/newArrivals.js"), ledger = null } = {}) {
  const item = await val(db, `${naCore.ITEMS}/${pid}`);
  if (!item) return { changed: false };
  // item.restockAt is the receive's own time — the DEVICE's clock. For "approved / skipped since the receive?" it
  // counts from no later than the server saw that receive (restock.settledFrom), so a tablet running fast can
  // never date a receive after the approval that answers it (S44, architect review).
  if (Number(item.restockAt) > 0) {
    const [firstAt, lastAt, seenAt, firstSeenAt] = await Promise.all(["firstAt", "at", "seenAt", "firstSeenAt"].map((k) => val(db, `${restock.LAST}/${pid}/${k}`)));
    if (Number(seenAt) > 0 && Number(item.restockAt) >= Number(firstAt) && Number(item.restockAt) <= Number(lastAt)) item.restockAt = restock.settledFrom({ firstAt: item.restockAt, seenAt, firstSeenAt });
  }
  let inWindow = String(pid) >= naCore.windowStartKey(nowMs) || (Number(item.restockAt) > 0 && await restock.inWindow(db, Number(item.restockAt), nowMs));
  // Listed by its last receive at Central (the upload's own receive too, never counted as a restock): the same
  // window as the card's list and the tap (blackFriday.js naStatus), so a Reject there is a mirrored, undoable pick.
  if (!inWindow) { const last = Number(await val(db, `${restock.LAST}/${pid}/firstAt`)); inWindow = last > 0 && await restock.inWindow(db, last, nowMs); }
  const ref = db.ref(`${ROOT}/picks/${pid}`);
  const cur0 = await val(db, `${ROOT}/picks/${pid}`);
  if (mirrorPick(pid, item, {}, cur0, { inWindow }) === undefined) {
    // Nothing to change — but a mirrored approval whose permanent record is missing gets it now.
    if (ledger && cur0 && cur0.src === "na" && cur0.state === "approved") await ledger(db, pid, cur0).catch(() => {});
    return { changed: false, pick: cur0 };
  }
  const facts = await factsOf(db, pid, nowMs, na);
  let wrote = null;
  const res = await ref.transaction((cur) => {
    const base = cur === null ? cur0 : cur;
    const next = mirrorPick(pid, item, facts, base, { inWindow });
    wrote = next === undefined ? null : next;
    return next === undefined ? undefined : { ...next, rev: ((base && base.rev) || 0) + 1 };
  });
  const pick = res && res.snapshot ? res.snapshot.val() : null;
  if (wrote && wrote.state === "approved" && ledger) await ledger(db, pid, pick).catch(() => {});
  return { changed: !!wrote, pick };
}

module.exports = {
  livePrice, livePrices,
  ROOT, CAMPAIGN_START_MS, kindOf, isPaperBag, isPricePlaceholder, naCanGenerate, uploadedAtOf,
  mirrorPick, viewNaRow, windowLanes, naTab, naFields, liveRow, factsOf, mirror, campaignRowOfNa, recentReceives,
};
