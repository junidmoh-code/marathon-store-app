// ── TIKTOK CHECK-BEFORE-POST (S102, 17 Dec 2026; Junid 23:17) ────────────────
// Every TikTok post is checked against the LIVE website immediately before its post call:
//   · every product in the item is published, buyable and in stock (marathonclub.co.za/products/<handle>.js);
//   · a price in the caption is replaced by the current one (an outfit total = the sum of the current prices);
//   · a price DRAWN INTO the picture must equal the current price, or the item is held.
// Anything we cannot be certain of holds the item. Pure logic here; the poster does the posting.
//
// TWO DIFFERENT RESULTS (never mixed up):
//   · HELD    evaluate() returns { ok:false, hold:{ kind, reason } }: this item is not postable now. The run takes the
//             next one. Nothing is written to the ledger; a stock hold clears itself when the product is back.
//   · COULD NOT RUN  CheckUnavailable is thrown (site down, 429 that will not clear, timeout, unreadable reply): the
//             run stops, nothing is posted, Junid gets one email.
//
// DRAWN PRICES (Junid: "a price drawn into the picture cannot be corrected in the caption"). The design layer
// (functions/lib/social-design.cjs, compositeSocialDesign) draws name + price (+ an outfit total) onto generated
// pictures, and the post record does NOT store what it drew. So (tiktokQueue.drawnPrice):
//   known    relabel-priced.mjs pictures: the drawn price is recorded (weekly.priceRand): compared with the website.
//   ocr      a designed picture whose price is not recorded: the picture is READ (tesseract, several passes). Only a
//            one-product picture whose every price reads as exactly the current price passes. Several products, an
//            unreadable picture, any other figure: held.
//   unknown  a picture or video we cannot trace to its record: held.
// S106 (18 Dec 2026): a generated reel carries the same design layer, so ONE FRAME of it is read like a picture; and a
// picture or reel of several products is passed when every figure drawn is a current price of one of them (or their
// total) and every product's current price is read in it. Anything else holds. Source rule first: media that is not
// generated social content (tiktokSource.mjs) is refused here too, and in the poster right before its upload.
import { candidateRefusal } from "./tiktokSource.mjs";

export class CheckUnavailable extends Error {
  constructor(msg) { super(`check could not run: ${msg}`); this.name = "CheckUnavailable"; }
}

const SITE = process.env.TIKTOK_CHECK_SITE || "https://marathonclub.co.za";
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));
export const MIN_GAP_MS = 1100;   // the site rate-limits (Shopify 429 "local_rate_limited", Retry-After 60): be gentle
let lastCall = 0;

/**
 * One storefront product by handle: { state: "ok", body } | { state: "gone" } (404: unpublished or no such handle).
 * Throws CheckUnavailable for anything else. `io` = { fetch, sleep } so tests never touch the network.
 */
export async function fetchProduct(handle, io = {}) {
  const f = io.fetch || fetch, sleep = io.sleep || sleepReal;
  let last = "no answer";
  const tries = io.quick ? 1 : 5; // quick: a second source exists, so do not sit out a Retry-After here
  for (let t = 0; t < tries; t++) {
    const wait = lastCall + MIN_GAP_MS - Date.now(); if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    let r;
    try { r = await f(`${SITE}/products/${encodeURIComponent(handle)}.js`, { signal: AbortSignal.timeout(20000), headers: { accept: "application/json" } }); }
    catch (e) { last = /timeout|abort/i.test(`${e?.name} ${e?.message}`) ? "timeout" : `not reachable (${e?.message || e})`; if (!io.quick) await sleep(2000 * (t + 1)); continue; }
    if (r.status === 429) { const ra = Number(r.headers?.get?.("retry-after")); last = "HTTP 429 rate-limited"; if (io.quick) break; await sleep(Math.min(70000, (Number.isFinite(ra) && ra > 0 ? ra : 15) * 1000)); continue; }
    if (r.status >= 500) { last = `HTTP ${r.status}`; if (!io.quick) await sleep(3000 * (t + 1)); continue; }
    if (r.status === 404) {
      // The storefront's answer for an unpublished or unknown handle. An outage page that happens to be a 404 proves nothing.
      let text = ""; try { text = await r.text(); } catch { /* unreadable */ }
      if (/cloudflare|local_rate_limited|rate.?limit|maintenance|web server is down|bad gateway|gateway time-?out/i.test(text)) throw new CheckUnavailable("website answered 404 with an outage-looking reply");
      return { state: "gone" };
    }
    if (!r.ok) throw new CheckUnavailable(`website answered HTTP ${r.status}`);
    let body; try { body = await r.json(); } catch { throw new CheckUnavailable("website reply for a product was not JSON"); }
    if (!body || typeof body !== "object" || !Array.isArray(body.variants) || !body.variants.length) throw new CheckUnavailable("website reply for a product was unreadable");
    return { state: "ok", body };
  }
  throw new CheckUnavailable(last);
}

/**
 * The storefront first; when it cannot be read (429 that will not clear, outage, timeout) the same product from Shopify's
 * Admin API (io.admin, tiktokAdmin.adminProduct). After a storefront 429 it is not asked again for 10 minutes. Without
 * io.admin, or when both fail, the check could not run.
 */
let storefrontBlockedUntil = 0;
export const _resetBlock = () => { storefrontBlockedUntil = 0; };
export async function fetchLive(handle, io = {}) {
  const admin = io.admin;
  if (admin && Date.now() < storefrontBlockedUntil) return admin(handle);
  try { return await fetchProduct(handle, admin ? { ...io, quick: true } : io); }
  catch (e) {
    if (!(e instanceof CheckUnavailable) || !admin) throw e;
    if (/429|rate/i.test(e.message)) storefrontBlockedUntil = Date.now() + 10 * 60000;
    try { return await admin(handle); }
    catch (e2) {
      // admin failed too: give the storefront its full patience before the check is called unable to run
      try { return await fetchProduct(handle, io); }
      catch (e3) { throw new CheckUnavailable(`${e.message.replace(/^check could not run: /, "")}; admin: ${String(e2.message).replace(/^check could not run: /, "")}${e3 instanceof CheckUnavailable ? "" : `; ${e3.message}`}`); }
    }
  }
}

const cents = (n) => Math.round(Number(n) * 100);

/** Live facts from a /products/<handle>.js body: price (rand) is set only when every available size has ONE price. */
export function liveFacts(body) {
  const avail = body.variants.filter((v) => v && v.available !== false && Number(v.price) > 0);
  const available = body.available !== false && avail.length > 0;
  const cs = [...new Set(avail.map((v) => Math.round(Number(v.price))))];
  return { available, price: cs.length === 1 ? cs[0] / 100 : null };
}

// ── prices in words ──────────────────────────────────────────────────────────
// R before digits, not glued to a word, a model code (NMD_R1) or a hashtag; thousands as 1,300 or 1 300.
const PRICE = /(?<![A-Za-z0-9_#])R\s?(\d{1,3}(?:,\d{3})+(?!\d)|\d{1,2}(?: \d{3})+(?!\d)|\d+)(?![\d%.]\d*|\s?[kKmM]\b|[A-Za-z])/g;
// a price in a form we do not rewrite: ZAR / "rand" / R1.2k / lower-case r850 / cents (R850.99)
const OTHER_PRICE = /(?<![A-Za-z0-9])(?:ZAR\s?\d|\d[\d,. ]*\s?(?:rand|zar)\b)|(?<![A-Za-z0-9_#])R\s?\d[\d,]*(?:\.\d+)?\s?[kKmM]\b|(?<![A-Za-z0-9_#])r\s?\d{2,}|(?<![A-Za-z0-9_#])R\s?\d[\d,]*\.\d/
const NOT_THE_PRICE = /\b(save|saving|off|over|under|above|below|min(?:imum)?|spend|deposit|instal+ments?|per month|per|discount|free delivery|delivery|shipping|worth|was|usually|rrp|reduced|voucher|cashback|gift|credit|each|\d+\s+(?:(?:pairs?|items?|pieces?|tees?)\s+)?for)\W{0,12}$/i;
const TOTAL_WORDS = /\b(total|all in|all-in|altogether|the lot|whole (fit|look|outfit)|full (fit|look|outfit)|complete (fit|look|outfit)|entire (fit|look|outfit))\b/i;
const num = (s) => Number(String(s).replace(/[, ]/g, ""));
/** "R1,300" style: sep "," or " " for thousands (the style the caption used) or "". Cents only when not zero. */
export const money = (n, sep = "") => {
  const c = Math.round(n * 100), t = c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2); const [i, d] = t.split(".");
  return `R${sep ? i.replace(/\B(?=(\d{3})+(?!\d))/g, sep) : i}${d ? `.${d}` : ""}`;
};

/** The figures a picture reading shows, as integers: reads = [[ints per pass], ...]. */
const priceInts = (toks) => toks.map((t) => num(String(t).replace(/^R/, "")));

/**
 * Candidate c = { products:[{pid,handle}], drawn:{state,prices?}, caption, urls }. live = Map handle -> {state, body}.
 * reads = the picture reading for a drawn.state "ocr" item (array of passes, each an array of rand figures), or undefined.
 * Returns { ok:true, caption, changes:[{from,to}] } | { ok:false, hold:{kind,reason} } | { ok:null, needRead:true }
 * (needRead: everything else passes; read the picture and call again).
 * kind: "stock" (sold out / unpublished: may come back) | "unknown" (products cannot be identified) | "drawn" (price in
 *       the picture) | "caption" (a price we cannot place) | "price" (sizes priced differently).
 */
export function prefilter(c) {
  const hold = (kind, reason) => ({ ok: false, hold: { kind, reason, cheap: true } }); // cheap: decided without any network call
  const notGenerated = candidateRefusal(c);
  if (notGenerated) return hold("gallery", `NEVER POSTED: ${notGenerated}`);
  const products = Array.isArray(c.products) ? c.products : [];
  if (!products.length) return hold("unknown", "no products recorded on the post");
  for (const p of products) if (!p || !p.pid || !p.handle) return hold("unknown", `a product cannot be identified (${p?.pid || p?.name || "no pid/handle"})`);
  const d = c.drawn || { state: "unknown" };
  if (d.state === "unknown") return hold("drawn", `a price may be drawn into the ${c.media === "VIDEO" ? "video" : "picture"} and it cannot be traced to its record`);
  if (d.state === "ocr" && (c.urls?.length || 0) > 1) return hold("drawn", "a picture set: only the first picture would be read");
  return null;
}

export function evaluate(c, live, reads) {
  const hold = (kind, reason) => ({ ok: false, hold: { kind, reason } });
  const early = prefilter(c); if (early) return early;
  const products = c.products;
  const facts = [];
  for (const p of products) {
    const l = live.get(p.handle);
    if (!l) throw new CheckUnavailable(`no live data for ${p.handle}`);
    // JUNID 18 Dec 06:43: a post may go out for a sold-out or unpublished product (it drives people to browse the site).
    // What stays honest: no price is shown for it (caption: removed below; picture: a drawn price holds the post).
    if (l.state === "gone") { facts.push({ p, available: false, gone: true, price: null }); continue; }
    facts.push({ p, ...liveFacts(l.body) });
  }
  const priced = facts.every((f) => f.price != null && f.available);
  const soldOut = facts.find((f) => !f.available);
  const total = priced ? facts.reduce((s, f) => s + cents(f.price), 0) / 100 : null;

  // 1. a price drawn into the picture
  const d = c.drawn;
  if ((d.state === "known" || d.state === "ocr") && soldOut) return hold("stock", `${soldOut.p.pid} (${soldOut.p.handle}) is ${soldOut.gone ? "not on the website" : "sold out"} and a price is drawn into the picture (held: it would show a price for an item that cannot be bought)`);
  if (d.state === "known") {
    if (!priced) return hold("price", "sizes are priced differently on the website; the drawn price cannot match them all");
    for (const f of facts) {
      const was = d.prices?.[f.p.pid];
      if (was == null) return hold("drawn", `drawn price of ${f.p.pid} is not recorded`);
      if (cents(was) !== cents(f.price)) return hold("drawn", `price drawn in the picture for ${f.p.pid} is ${money(Number(was))}, the website says ${money(f.price)}`);
    }
  } else if (d.state === "ocr") {
    if (!priced) return hold("price", "sizes are priced differently on the website; the drawn price cannot be matched");
    if (!reads) return { ok: null, needRead: true };
    // What a picture/reel may show: exactly the current prices of this item's products, in the order they are drawn (the
    // products' order), plus optionally the total when there are several. Checked pass by pass (the passes alternate
    // psm 6 = reading order, psm 11 = sparse), so a stale figure that happens to equal another product's price or the
    // total, a missing price, a price with cents, or two prices swapped can never pass.
    const prices = facts.map((f) => cents(f.price));
    const several = facts.length > 1;
    const key = (a) => [...a].sort((x, y) => x - y).join(",");
    const wantKey = key(prices), wantTotalKey = several ? key([...prices, cents(total)]) : null;
    const inOrder = (fig) => { const v = several && fig.length === prices.length + 1 && fig[fig.length - 1] === cents(total) ? fig.slice(0, -1) : fig; return v.length === prices.length && v.every((x, i) => x === prices[i]); };
    const distinct = new Set(prices).size > 1;
    const figs = reads.map((pass) => priceInts(pass).map(cents));
    const live = [...new Set(prices)].map((x) => money(x / 100)).join(" / ");
    const shown = (a) => [...new Set(a.flat())].map((x) => money(x / 100)).join(" / ");
    // whole-frame figures under R50 are specks of the picture read as "R2"/"R5"; nothing in the shop costs that, so they are not prices
    const outside = (reads.outside || []).map((pass) => priceInts(pass).map(cents).filter((x) => x >= 5000));
    const okFig = new Set(several ? [...prices, cents(total)] : prices);
    const bad = [...figs.flat(), ...outside.flat()].filter((x) => !okFig.has(x));
    if (bad.length) return hold("drawn", `picture reads ${shown([...figs, ...outside])}, the website says ${live}${several ? ` (total ${money(total)})` : ""}`);
    const reading = figs.filter((p) => p.length);
    const matches = (p) => (several ? key(p) === wantKey || key(p) === wantTotalKey : p.every((x) => x === prices[0]));
    if (reading.some((p) => !matches(p))) return hold("drawn", `picture reads ${shown(reading.filter((p) => !matches(p)))} but the website says ${live}${several ? ` (total ${money(total)})` : ""}: the drawn prices do not match the products' current prices`);
    if (figs.length < 4 || reading.length < Math.ceil(figs.length * 0.75)) return hold("drawn", `the price drawn in the picture could not be read with certainty (website says ${live})`);
    if (several && distinct) { // the same prices in a different order (A and B swapped) look alike to a set: the reading order must match
      const ordered = figs.filter((p, i) => i % 2 === 0 && p.length); // psm 6 passes
      if (ordered.length < 3 || ordered.some((p) => !inOrder(p))) return hold("drawn", `the drawn prices could not be matched to the products in order (website says ${prices.map((x) => money(x / 100)).join(", ")})`);
    }
  }

  // 2. prices in the caption
  let caption = String(c.caption || "");
  const changes = [];
  if (!priced) { // some product is sold out, unpublished or has no single live price: NO price in the caption, never an old one
    const r = stripPrices(caption, facts.some((f) => f.gone));
    if (!r.ok) return hold("caption", r.reason);
    return { ok: true, caption: r.caption, changes: r.changes };
  }
  if (OTHER_PRICE.test(caption)) return hold("caption", "the caption states a price in a form that cannot be corrected safely");
  const toks = [...caption.matchAll(PRICE)];
  if (toks.length) {
    if (!priced) return hold("price", "the caption states a price but sizes are priced differently on the website");
    for (const t of toks) if (NOT_THE_PRICE.test(caption.slice(Math.max(0, t.index - 30), t.index)) || /^\s*(off|discount|saving|deposit|each|voucher|cashback|per\b|a pair|\/)/i.test(caption.slice(t.index + t[0].length, t.index + t[0].length + 12))) return hold("caption", `the caption has "${t[0].trim()}" but not as the product's price`);
    const currents = new Set([...facts.map((f) => cents(f.price)), cents(total)]);
    let plan = null; // new value (rand) per token, in order
    if (products.length === 1 && toks.length === 1) plan = [facts[0].price];
    else if (toks.length === 1) {
      const v = cents(num(toks[0][1])), isTotal = TOTAL_WORDS.test(caption), isOne = facts.some((f) => cents(f.price) === v);
      if (isTotal && !isOne) plan = [total];                       // says "total" and matches no single product: the outfit total
      else if (v === cents(total) || (isOne && !isTotal)) plan = [num(toks[0][1])]; // already current
    } else if (toks.every((t) => currents.has(cents(num(t[1]))))) plan = toks.map((t) => num(t[1])); // all already current
    if (!plan) return hold("caption", `the caption states ${toks.map((t) => t[0].trim()).join(", ")} and it cannot be told for certain which of ${products.length} product(s) each refers to`);
    let i = 0;
    caption = caption.replace(PRICE, (m, n) => {
      const to = plan[i++];
      if (cents(num(n)) === cents(to)) return m;
      const sep = n.includes(",") ? "," : n.includes(" ") ? " " : "";
      const text = money(to, sep); changes.push({ from: m.trim(), to: text });
      return /^R\s/.test(m) ? `R ${text.slice(1)}` : text;
    });
  }
  return { ok: true, caption, changes };
}

/**
 * Remove every price from a caption (a product is sold out / unpublished / has no live price), tidy what was around it,
 * and point a dead product-page link at the shop. Holds (ok:false) when a price is still there afterwards.
 */
export function stripPrices(caption, deadLink) {
  const original = String(caption || "");
  let t = original;
  const changes = [];
  const NUM = String.raw`\d{1,3}(?:[ ,.]?\d{3})*(?:[.,]\d{1,2})?`;
  const LEAD = String.raw`(?:\b(?:from|only|just|for|at|now|was|price|prices|priced|costs?|is|are)\b[ \t]*|@[ \t]*|=[ \t]*|[:-][ \t]*)*`;
  const MONEY = [
    String.raw`(?<![A-Za-z0-9_#])R[ \t]?\d(?:[\d,.]|[ ](?=\d))*(?:[ \t]?[kKmM]\b)?`,   // R850, R1,299.99, R 1 299, R1.2k (greedy: never a part left)
    String.raw`ZAR[ \t]?\d(?:[\d,.]|[ ](?=\d))*`,
    String.raw`(?<![A-Za-z0-9])${NUM}[ \t]?(?:rand|zar)\b`,
    String.raw`(?<![A-Za-z0-9_#])r[ \t]?\d{2,}`,
  ].join("|");
  const ANY = new RegExp(`${LEAD}(?:${MONEY})`, "giu");
  t = t.replace(ANY, (m) => {
    const tail = /[.,]+$/.exec(m)?.[0] || ""; // a sentence's own full stop or comma is not part of the price
    changes.push({ from: m.slice(0, m.length - tail.length).trim(), to: "(removed)" });
    return tail;
  });
  if (changes.length) {
    t = t.replace(/[ \t]+([.,!?;:])/g, "$1").replace(/([—–-])[ \t]*(?=[\n.!?]|$)/g, "").replace(/\([ \t]*\)/g, "").replace(/[ \t]{2,}/g, " ").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").replace(/([^.])\.\.(?!\.)/g, "$1.").replace(/,\s*,/g, ",").trim();
  }
  if (deadLink) t = t.replace(/(?:https?:\/\/)?(?:www\.)?marathonclub\.co\.za\/(?:collections\/[^\s/]+\/)?products\/[^\s)\]]*/gi, "marathonclub.co.za");
  if ([...t.matchAll(PRICE)].length || new RegExp(OTHER_PRICE.source, OTHER_PRICE.flags.replace("g", "")).test(t) || /(^|\s)[,.]\d{2,}\b/.test(t)) return { ok: false, reason: "a price in the caption could not be removed cleanly" };
  return { ok: true, caption: t, changes };
}

/** Distinct handles of a candidate. */
export const handlesOf = (c) => [...new Set((c.products || []).map((p) => p?.handle).filter(Boolean))];

/**
 * Check one candidate against the live website. Pure holds (unidentified products, a price drawn in a video or a
 * multi-product picture) are decided BEFORE any network call. `cache` (a Map, optional) lets a scan reuse reads for a
 * minute; the check immediately before a post passes no cache, so every product (and the picture) is read fresh.
 * `readDrawn(c)` reads the figures off the picture (tiktokOcr.mjs); without it a drawn price can never be confirmed.
 * Returns evaluate()'s result. Throws CheckUnavailable when the check could not run.
 */
export async function checkCandidate(c, { cache, io, readDrawn, admin, now = Date.now } = {}) {
  const early = prefilter(c); if (early) return early;
  const live = new Map();
  for (const h of handlesOf(c)) {
    const hit = cache?.get(h);
    if (hit && now() - hit.at < 60000) { live.set(h, hit.v); continue; }
    const v = await fetchLive(h, { ...io, admin: admin || io?.admin });
    live.set(h, v);
    cache?.set(h, { at: now(), v });
  }
  let r = evaluate(c, live);
  if (r.needRead) {
    if (!readDrawn) return { ok: false, hold: { kind: "drawn", reason: "a price is drawn into the picture and no reader is available" } };
    const ck = `ocr:${c.urls?.[0]}`; let reads = cache?.get(ck)?.v;
    if (!reads) { reads = await readDrawn(c); cache?.set(ck, { at: now(), v: reads }); }
    r = evaluate(c, live, reads);
  }
  return r;
}
