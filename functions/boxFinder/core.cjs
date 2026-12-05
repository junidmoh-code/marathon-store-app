// ─── FIND BOX (Junid, 5 Dec 2026) — the shared logic of boxFind ───────────────
// "Find box" on every product card of the Black Friday photo screens: the brand comes from the product's name
// (lib/box-brands.cjs), our connected web scraper finds clean photos of that brand's shoe box (the Mac mini box
// finder, tools/boxfinder — the search runs in the background, never on the phone), Junid is shown 3 and taps one,
// and Generate then puts THAT box in place of the plain/brown box (blackFriday/generate.js boxKey). The box he
// picks is kept per brand, so the next shoe of that brand is offered it first and at once.
//
// RTDB (functions and the Mac mini only — no client rule; every read is by exact key):
//   box_finder/brands/{key}   { brand, state: "finding"|"ready"|"failed", why?, at, searchedAt?, engine?,
//                               candidates: { id: { url, thumb, path, sourceUrl, pageUrl?, title?, score? } },
//                               chosen?: { id, url, thumb, path, sourceUrl, pageUrl?, brand, at, by } }
//   box_finder/queue/{key}    { brand, at, by, again? }       the Mac mini searches, then removes it
//   box_finder/photoBox/{pid} { plain: bool, at, photo }      AUTO MODE: does the product's photo show a plain/brown box?
//   box_finder/photoQueue/{pid} { at, photo }                 the Mac mini checks the photo, then removes it
// Storage: box_finder/{key}/{id}.jpg (+ {id}_t.jpg thumbnail), written by the Mac mini with a download token.
"use strict";

const brands = require("../lib/box-brands.cjs");

const ROOT = "box_finder";
const KEY_RE = brands.KEY_RE;
const PID_RE = /^-?[A-Za-z0-9_-]{1,64}$/;
const SHOWN = 3;                    // boxes offered at a time
const FINDING_STALE_MS = 4 * 60_000;  // a search that never answered (the card waits as long): asked again on the next tap
const AGAIN_MIN_MS = 60_000;          // "Search again" at most once a minute per brand (each search uses scraper credits)
const AUTO_MAX = 120;               // rows per auto call

/** The candidates in the order they are offered: the chosen box first, then by score. Pure. */
function choicesOf(node) {
  const cands = node && node.candidates && typeof node.candidates === "object" ? node.candidates : {};
  const list = Object.entries(cands).filter(([, c]) => c && c.url).map(([id, c]) => ({ id, url: c.url, thumb: c.thumb || c.url, sourceUrl: c.sourceUrl || null, pageUrl: c.pageUrl || null, title: c.title || null, score: Number(c.score) || 0 }));
  list.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const chosen = node && node.chosen && node.chosen.url ? node.chosen : null;
  const out = [];
  if (chosen) out.push({ id: chosen.id || "chosen", url: chosen.url, thumb: chosen.thumb || chosen.url, sourceUrl: chosen.sourceUrl || null, pageUrl: chosen.pageUrl || null, title: chosen.title || null, chosen: true });
  for (const c of list) { if (out.length >= SHOWN) break; if (!chosen || c.id !== chosen.id) out.push(c); }
  return out;
}

/** What the card shows for one brand. Pure. */
function viewOf(b, node, nowMs) {
  const n = node || {};
  const choices = choicesOf(n);
  let state = n.state || (choices.length ? "ready" : "none");
  if (state === "finding" && nowMs - (Number(n.at) || 0) > FINDING_STALE_MS) state = choices.length ? "ready" : "failed";
  return {
    brand: n.brand || b.brand, key: b.key, known: b.known !== false, state, choices,
    chosenId: n.chosen && n.chosen.url ? (n.chosen.id || "chosen") : null,
    ...(state === "failed" ? { why: n.why || "the search did not answer — tap Search again" } : {}),
  };
}

/** The brand of a product, from the product record (name first, then its brand field). */
async function brandOfPid(db, pid) {
  const [name, field] = await Promise.all([db.ref(`products/${pid}/name`).once("value"), db.ref(`products/${pid}/brand`).once("value")]);
  const b = brands.brandOf(name.val(), field.val());
  return b ? { ...b, name: name.val() || "" } : null;
}

/** Ask the Mac mini for a search for this brand (a fresh one when again). */
async function queueSearch(db, b, uid, nowMs, again = false) {
  await db.ref(`${ROOT}/brands/${b.key}`).update({ brand: b.brand, state: "finding", at: nowMs, why: null });
  await db.ref(`${ROOT}/queue/${b.key}`).set({ brand: b.brand, at: nowMs, by: uid || null, ...(again ? { again: true } : {}) });
}

/**
 * The callable's work. data: { action: "find" | "status" | "choose" | "auto", pid?, key?, id?, again?, pids? }.
 * deps: { now() }. → a brand view ({ brand, key, state, choices, chosenId }) or, for "auto", { offers: { pid: … } }.
 */
async function boxFind(db, data, uid, deps = {}) {
  const now = deps.now || (() => Date.now());
  const d = data || {};
  const action = String(d.action || "");
  if (action === "find") {
    if (!PID_RE.test(String(d.pid || ""))) throw plain("invalid-argument", "Not a product id.");
    const b = await brandOfPid(db, d.pid);
    if (!b) throw plain("failed-precondition", "The product has no name, so its brand can't be told.");
    const ref = db.ref(`${ROOT}/brands/${b.key}`);
    const node = (await ref.once("value")).val();
    const t = now();
    let view = viewOf(b, node, t);
    // A search is started only when there is nothing to show (or he asked for a fresh one) and none is running.
    // "Search again": not while a search is running, nor within a minute of the last one (then the boxes found are shown).
    const recent = node && (t - (Number(node.searchedAt) || 0) < AGAIN_MIN_MS);
    const again = d.again === true && view.state !== "finding" && !recent;
    if (again || (!view.choices.length && view.state !== "finding")) {
      await queueSearch(db, b, uid, t, again);
      view = { ...view, state: "finding" };
    }
    return { ...view, pid: d.pid };
  }
  if (action === "status") {
    const key = String(d.key || "");
    if (!KEY_RE.test(key)) throw plain("invalid-argument", "Not a brand.");
    const node = (await db.ref(`${ROOT}/brands/${key}`).once("value")).val();
    return viewOf({ key, brand: (node && node.brand) || brands.brandName(key) || key }, node, now());
  }
  if (action === "choose") {
    const key = String(d.key || ""), id = String(d.id || "");
    if (!KEY_RE.test(key) || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw plain("invalid-argument", "Not a box.");
    const ref = db.ref(`${ROOT}/brands/${key}`);
    const node = (await ref.once("value")).val() || {};
    const c = node.candidates && node.candidates[id];
    const keepChosen = node.chosen && (node.chosen.id || "chosen") === id ? node.chosen : null;
    const pick = c && c.url ? c : keepChosen;
    if (!pick) throw plain("failed-precondition", "That box is no longer offered — tap Find box again.");
    const chosen = {
      id, url: pick.url, thumb: pick.thumb || pick.url, path: pick.path || null, sourceUrl: pick.sourceUrl || null,
      pageUrl: pick.pageUrl || null, title: pick.title || null, brand: node.brand || brands.brandName(key) || key, at: now(), by: uid || null,
    };
    for (const k of Object.keys(chosen)) if (chosen[k] === null) delete chosen[k];
    await ref.child("chosen").set(chosen);
    return viewOf({ key, brand: chosen.brand }, { ...node, chosen }, now());
  }
  if (action === "auto") {
    // AUTO MODE: of these shoe rows, the ones whose photo shows a plain/brown box AND whose brand has a box picked
    // already. A photo not checked yet is queued for the Mac mini (offered on a later visit once it is checked).
    const pids = Array.isArray(d.pids) ? [...new Set(d.pids.map(String).filter((p) => PID_RE.test(p)))].slice(0, AUTO_MAX) : [];
    const offers = {};
    const chosenOf = new Map();
    const t = now();
    await Promise.all(pids.map(async (pid) => {
      const [check, photo] = await Promise.all([db.ref(`${ROOT}/photoBox/${pid}`).once("value"), db.ref(`products/${pid}/photoUrl`).once("value")]);
      const c = check.val(), url = photo.val();
      if (!url) return;
      // A changed photo is checked again.
      if (!c || c.photo !== url) {
        // Queued once per photo: a visit never re-queues a photo already waiting (the Mac mini would check it again).
        // A check that failed (left waiting over 10 minutes) is asked again with a new time.
        const waiting = (await db.ref(`${ROOT}/photoQueue/${pid}`).once("value")).val();
        if (!waiting || waiting.photo !== url || t - (Number(waiting.at) || 0) > 10 * 60_000) await db.ref(`${ROOT}/photoQueue/${pid}`).set({ at: t, photo: url });
        return;
      }
      if (c.plain !== true) return;
      const b = await brandOfPid(db, pid);
      if (!b) return;
      if (!chosenOf.has(b.key)) chosenOf.set(b.key, db.ref(`${ROOT}/brands/${b.key}/chosen`).once("value").then((s) => s.val()));
      const chosen = await chosenOf.get(b.key);
      if (chosen && chosen.url) offers[pid] = { key: b.key, brand: chosen.brand || b.brand, thumb: chosen.thumb || chosen.url, id: chosen.id || "chosen" };
    }));
    return { offers };
  }
  throw plain("invalid-argument", "Unknown Find box action.");
}

// An error the callable turns into an HttpsError with these words.
function plain(code, message) { const e = new Error(message); e.code = code; e.plain = true; return e; }

module.exports = { ROOT, KEY_RE, SHOWN, boxFind, viewOf, choicesOf, _internals: { brandOfPid, queueSearch, FINDING_STALE_MS, AGAIN_MIN_MS } };
