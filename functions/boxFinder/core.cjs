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
const library = require("./library.cjs");

const ROOT = "box_finder";
const KEY_RE = brands.KEY_RE;
const PID_RE = /^-?[A-Za-z0-9_-]{1,64}$/;
const SHOWN = 3;                    // boxes offered at a time
const FINDING_STALE_MS = 3 * 60_000;  // a search that never answered: asked again on the next tap (S38: the card itself stops waiting after FIND_WAIT_MS)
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
  // S38: the model with its own box (Air Force 1, Jordan retro) is searched as that model.
  // S38 (7 Dec): a non-shoe is searched as ITS kind of box (a Cartier watch box, a Ray-Ban case) — a shoe's job is as before.
  const kindPart = b.boxKind && b.boxKind !== "shoe" ? { boxKind: b.boxKind, known: b.known !== false } : {};
  await db.ref(`${ROOT}/queue/${b.key}`).set({ brand: b.brand, at: nowMs, by: uid || null, ...(again ? { again: true } : {}), ...(b.model ? { model: b.model.model, modelLabel: b.model.label } : {}), ...kindPart });
}

/** The box kind for the card ("watch box"); nothing for a shoe (its answer is exactly as before). Pure. */
const kindOut = (p) => (p && p.boxKind && p.boxKind !== "shoe" ? { boxKind: p.boxKind, boxLabel: p.boxLabel } : {});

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
    const b = await library.productOf(db, d.pid);
    if (!b) throw plain("failed-precondition", "The product has no name, so its brand can't be told.");
    // S38-BOXFIX: THE BRAND BOX LIBRARY FIRST — the product's own box, its style code's, its model's, its brand's.
    // Found: shown at once (no search). "Search again" still asks the web for more choices.
    const lib = d.again === true ? { box: null } : await library.resolve(db, d.pid, b);
    const ref = db.ref(`${ROOT}/brands/${b.key}`);
    const node = (await ref.once("value")).val();
    const t = now();
    let view = viewOf(b, node, t);
    if (lib.box) {
      // A generated box only: shown at once, and the web is asked (at most once a day) for a real photo to replace it.
      if (lib.box.kind === "generated" && view.state !== "finding" && t - (Number(node && node.searchedAt) || 0) > 24 * 3600_000) await queueSearch(db, b, uid, t, false);
      return { ...view, state: "found", box: lib.box, pid: d.pid, ...kindOut(b) };
    }
    // A search is started only when there is nothing to show (or he asked for a fresh one) and none is running.
    // "Search again": not while a search is running, nor within a minute of the last one (then the boxes found are shown).
    const recent = node && (t - (Number(node.searchedAt) || 0) < AGAIN_MIN_MS);
    const again = d.again === true && view.state !== "finding" && !recent;
    if (again || (!view.choices.length && view.state !== "finding")) {
      await queueSearch(db, b, uid, t, again);
      view = { ...view, state: "finding" };
    }
    return { ...view, pid: d.pid, ...kindOut(b) };
  }
  if (action === "status") {
    const key = String(d.key || "");
    if (!KEY_RE.test(key)) throw plain("invalid-argument", "Not a brand.");
    const node = (await db.ref(`${ROOT}/brands/${key}`).once("value")).val();
    const view = viewOf({ key, brand: (node && node.brand) || brands.brandName(key) || key }, node, now());
    // S38-BOXFIX: with the product, the library answers as soon as the Mac mini has saved a box into it.
    if (PID_RE.test(String(d.pid || ""))) {
      const lib = await library.resolve(db, d.pid);
      if (lib.box && lib.product && lib.product.key === key) return { ...view, state: "found", box: lib.box, pid: d.pid };
    }
    return view;
  }
  if (action === "use") {
    // S38-BOXFIX: this product's photo is made with the box shown (kept for the product and its style code).
    if (!PID_RE.test(String(d.pid || ""))) throw plain("invalid-argument", "Not a product id.");
    const lib = await library.resolve(db, d.pid);
    if (!lib.box) throw plain("failed-precondition", "No box yet for this product — tap Find box, Generate box or Upload box.");
    // A drawn box is never kept for a product (a real photo found later must reach it), so it is not promised here:
    // Black Friday's Generate with this box uses it directly; here a real photo is needed (CodeRabbit, PR #1131).
    if (lib.box.kind === "generated") return { ok: false, drawn: true, key: lib.product.key, brand: lib.product.brand, box: lib.box, pid: d.pid };
    await library.rememberFor(db, d.pid, lib.product, { ...lib.entry, kind: lib.entry.kind || "photo", key: lib.product.key, brand: lib.product.brand });
    // AI Studio's house shots read the product's box photo: a real box (never a drawn one) fills it when it is empty.
    // Nothing that is there is replaced.
    if (lib.box.kind !== "generated") await db.ref(`products/${d.pid}/photoBoxUrl`).transaction((cur) => (cur ? undefined : lib.box.url));
    return { ok: true, key: lib.product.key, brand: lib.product.brand, box: lib.box, pid: d.pid };
  }
  if (action === "generate") {
    // S38-BOXFIX: THE FREE BOX GENERATOR — the Mac mini draws the brand's box (no paid AI) and saves it in the library.
    if (!PID_RE.test(String(d.pid || ""))) throw plain("invalid-argument", "Not a product id.");
    const p = await library.productOf(db, d.pid);
    if (!p) throw plain("failed-precondition", "The product has no name, so its brand can't be told.");
    await library.queueGenerate(db, p, uid, now());
    return { brand: p.brand, key: p.key, known: p.known !== false, state: "generating", choices: [], pid: d.pid, ...kindOut(p) };
  }
  if (action === "upload") {
    // S38-BOXFIX: UPLOAD BOX — a box photo taken or chosen on the phone. Saved to this product (its box photo and
    // the library's product slot) and, with "use for all <brand>", as the brand's box. Never the product's photo.
    if (!PID_RE.test(String(d.pid || ""))) throw plain("invalid-argument", "Not a product id.");
    if (typeof d.data !== "string" || d.data.length < 1000 || d.data.length > 9_000_000) throw plain("invalid-argument", "That is not a photo (or it is too large).");
    if (!deps.storeUpload) throw plain("unavailable", "Upload is not available here.");
    const p = await library.productOf(db, d.pid);
    if (!p) throw plain("failed-precondition", "The product has no name, so its brand can't be told.");
    let stored;
    try { stored = await deps.storeUpload(Buffer.from(d.data, "base64"), p.key); }
    catch (e) { if (e && e.notAnImage) throw plain("invalid-argument", "That file is not a photo — choose a photo of the box."); throw e; }
    const t = now();
    const entry = { brand: p.brand, key: p.key, url: stored.url, thumb: stored.thumb, path: stored.path, kind: "upload", at: t, by: uid || null, pid: d.pid };
    // The product's box photo (the generators' "own box"); the one it replaces is kept on the library entry.
    // ONE multi-path update (architect review, PR #1131): the product's box photo, its library slot, its style code's
    // and (ticked) the brand's land together or not at all. The box photo it replaces is kept on the library entry.
    const prev = (await db.ref(`products/${d.pid}/photoBoxUrl`).once("value")).val();
    const sk = library.styleKey(p.styleCode);
    const up = {
      [`${library.LIB}/products/${d.pid}`]: { ...entry, ...(prev ? { prevPhotoBoxUrl: prev } : {}) },
      [`products/${d.pid}/photoBoxUrl`]: stored.url,
      [`products/${d.pid}/boxPhotoUpdatedAt`]: t,
    };
    if (sk) up[`${library.LIB}/styles/${sk}`] = entry;
    if (d.forBrand === true) up[`${library.LIB}/brands/${p.key}`] = entry; // "use for all <brand>" — who did it is kept (by)
    await db.ref().update(up);
    return { brand: p.brand, key: p.key, known: p.known !== false, state: "found", box: library.boxView(entry, "product"), forBrand: d.forBrand === true, pid: d.pid };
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
    // S38-BOXFIX: the box Junid picked is the brand's library box from now on (a generated one is replaced), and —
    // with the product — THIS product's box at once (an explicit pick beats whatever it used before: CodeRabbit).
    const libEntry = { brand: chosen.brand, key, url: chosen.url, thumb: chosen.thumb, ...(chosen.path ? { path: chosen.path } : {}), ...(chosen.sourceUrl ? { sourceUrl: chosen.sourceUrl } : {}), kind: "photo", at: chosen.at, by: uid || null };
    await library.put(db, `${library.LIB}/brands/${key}`, libEntry);
    if (PID_RE.test(String(d.pid || ""))) {
      const p = await library.productOf(db, d.pid);
      if (p && p.key === key) {
        const up = { [`${library.LIB}/products/${d.pid}`]: libEntry };
        const sk = library.styleKey(p.styleCode);
        if (sk) up[`${library.LIB}/styles/${sk}`] = libEntry;
        await db.ref().update(up);
        // The house-shot generator reads photoBoxUrl: an empty one takes the pick (never replaces one).
        await db.ref(`products/${d.pid}/photoBoxUrl`).transaction((cur) => (cur ? undefined : libEntry.url));
      }
    }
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

module.exports = { ROOT, KEY_RE, SHOWN, boxFind, library, viewOf, choicesOf, _internals: { brandOfPid, queueSearch, FINDING_STALE_MS, AGAIN_MIN_MS } };
