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
export class CheckUnavailable extends Error {
  constructor(msg) { super(`check could not run: ${msg}`); this.name = "CheckUnavailable"; }
}

const SITE = process.env.TIKTOK_CHECK_SITE || "https://marathonclub.co.za";
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));
export const MIN_GAP_MS = 1100;   // the site rate-limits (Cloudflare 429, Retry-After: 60): be gentle
let lastCall = 0;

/**
 * One storefront product by handle: { state: "ok", body } | { state: "gone" } (404: unpublished or no such handle).
 * Throws CheckUnavailable for anything else. `io` = { fetch, sleep } so tests never touch the network.
 */
export async function fetchProduct(handle, io = {}) {
  const f = io.fetch || fetch, sleep = io.sleep || sleepReal;
  let last = "no answer";
  for (let t = 0; t < 5; t++) {
    const wait = lastCall + MIN_GAP_MS - Date.now(); if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    let r;
    try { r = await f(`${SITE}/products/${encodeURIComponent(handle)}.js`, { signal: AbortSignal.timeout(20000), headers: { accept: "application/json" } }); }
    catch (e) { last = /timeout|abort/i.test(e?.name + e?.message) ? "timeout" : `not reachable (${e?.message || e})`; await sleep(2000 * (t + 1)); continue; }
    if (r.status === 429) { const ra = Number(r.headers?.get?.("retry-after")); last = "HTTP 429 rate-limited"; await sleep(Math.min(70000, (Number.isFinite(ra) && ra > 0 ? ra : 15) * 1000)); continue; }
    if (r.status >= 500) { last = `HTTP ${r.status}`; await sleep(3000 * (t + 1)); continue; }
    if (r.status === 404) {
      // A real Shopify 404 for a product is JSON ({"status":404,...}); anything else (an outage or maintenance page) proves nothing.
      let j = null; try { j = await r.json(); } catch { /* not JSON */ }
      if (j && Number(j.status) === 404) return { state: "gone" };
      throw new CheckUnavailable("website answered 404 with an unreadable reply");
    }
    if (!r.ok) throw new CheckUnavailable(`website answered HTTP ${r.status}`);
    let body; try { body = await r.json(); } catch { throw new CheckUnavailable("website reply for a product was not JSON"); }
    if (!body || typeof body !== "object" || !Array.isArray(body.variants) || !body.variants.length) throw new CheckUnavailable("website reply for a product was unreadable");
    return { state: "ok", body };
  }
  throw new CheckUnavailable(last);
}

/** Live facts from a /products/<handle>.js body: { available, price } where price is rand (one price on every variant) or null (sizes differ). */
export function liveFacts(body) {
  const avail = body.variants.filter((v) => v && v.available !== false && Number(v.price) > 0);
  const available = body.available !== false && avail.length > 0;
  const cents = [...new Set(avail.map((v) => Number(v.price)))];
  const price = cents.length === 1 ? cents[0] / 100 : null;
  return { available, price, range: cents.length ? [Math.min(...cents) / 100, Math.max(...cents) / 100] : null };
}

// ── prices in words ──────────────────────────────────────────────────────────
const PRICE = /(?<![A-Za-z0-9])R\s?(\d[\d,]*(?:\.\d+)?)(\s?[kKmM](?![A-Za-z]))?/g;
const OTHER_PRICE = /(?<![A-Za-z0-9])(?:ZAR\s?\d|\d[\d,. ]*\s?(?:rand|zar)\b)|\bR\s?\d[\d,]*(?:\.\d+)?\s?[kKmM]\b/i;
const TOTAL_WORDS = /\b(total|all in|all-in|altogether|the lot|whole (fit|look|outfit)|full (fit|look|outfit)|complete (fit|look|outfit)|entire (fit|look|outfit)|together)\b/i;
const num = (s) => Number(String(s).replace(/,/g, ""));
export const money = (n, comma) => { const t = Number.isInteger(n) ? String(n) : n.toFixed(2); const [i, d] = t.split("."); return `R${comma ? i.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : i}${d ? `.${d}` : ""}`; };

/**
 * Candidate c = { products:[{pid,handle,price?}], drawn:{state,prices?,total?}, caption }. live = Map handle -> {state, body}.
 * Returns { ok:true, caption, changes:[{from,to}], total? } or { ok:false, hold:{ kind, reason } }.
 * kind: "stock" (sold out or unpublished: may come back) | "unknown" (products cannot be identified) |
 *       "drawn" (price in the picture) | "caption" (a price we cannot place) | "price" (sizes priced differently).
 */
export function evaluate(c, live) {
  const hold = (kind, reason) => ({ ok: false, hold: { kind, reason } });
  const products = Array.isArray(c.products) ? c.products : [];
  if (!products.length) return hold("unknown", "no products recorded on the post");
  for (const p of products) if (!p || !p.pid || !p.handle) return hold("unknown", `a product cannot be identified (${p?.pid || p?.displayName || "no pid/handle"})`);
  const facts = [];
  for (const p of products) {
    const l = live.get(p.handle);
    if (!l) throw new CheckUnavailable(`no live data for ${p.handle}`);
    if (l.state === "gone") return hold("stock", `${p.pid} (${p.handle}) is not on the website (unpublished)`);
    const f = liveFacts(l.body);
    if (!f.available) return hold("stock", `${p.pid} (${p.handle}) is sold out`);
    facts.push({ p, ...f });
  }
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const priced = facts.every((f) => f.price != null);
  const total = priced ? sum(facts.map((f) => f.price)) : null;

  // 1. a price drawn into the picture
  const d = c.drawn || { state: "unknown" };
  if (d.state === "unknown") return hold("drawn", "a price is drawn into the picture and its value is not recorded");
  if (d.state === "known") {
    if (!priced) return hold("price", "sizes are priced differently on the website; the drawn price cannot match them all");
    for (const f of facts) {
      const was = d.prices?.[f.p.pid];
      if (was == null) return hold("drawn", `drawn price of ${f.p.pid} is not recorded`);
      if (Number(was) !== f.price) return hold("drawn", `price drawn in the picture for ${f.p.pid} is ${money(Number(was))}, the website says ${money(f.price)}`);
    }
    if (d.total != null && Number(d.total) !== total) return hold("drawn", `total drawn in the picture is ${money(Number(d.total))}, the website says ${money(total)}`);
  }

  // 2. prices in the caption
  let caption = String(c.caption || "");
  const changes = [];
  if (OTHER_PRICE.test(caption)) return hold("caption", "the caption states a price in a form that cannot be corrected safely");
  const toks = [...caption.matchAll(PRICE)];
  if (toks.length) {
    if (!priced) return hold("price", "the caption states a price but sizes are priced differently on the website");
    const currents = new Set([...facts.map((f) => f.price), total]);
    let plan = null; // token index -> new value
    if (products.length === 1 && toks.length === 1) plan = [facts[0].price];
    else if (toks.length === 1) {
      const v = num(toks[0][1]), isTotal = TOTAL_WORDS.test(caption), isOne = facts.some((f) => f.price === v);
      if (isTotal && !isOne) plan = [total];                       // says "total" and matches no single product: the outfit total
      else if (v === total || (isOne && !isTotal)) plan = [v];     // already current
    }
    else if (toks.every((t) => currents.has(num(t[1])))) plan = toks.map((t) => num(t[1])); // already current: nothing to change
    if (!plan) return hold("caption", `the caption states ${toks.map((t) => t[0].trim()).join(", ")} and it cannot be told for certain which of ${products.length} product(s) each refers to`);
    let i = 0;
    caption = caption.replace(PRICE, (m, n) => {
      const to = plan[i++], from = num(n);
      if (from === to) return m;
      const text = money(to, n.includes(",")); changes.push({ from: m.trim(), to: text });
      return /^R\s/.test(m) ? `R ${text.slice(1)}` : text;
    });
  }
  return { ok: true, caption, changes, total, prices: Object.fromEntries(facts.map((f) => [f.p.pid, f.price])) };
}

/** Distinct handles of a candidate. */
export const handlesOf = (c) => [...new Set((c.products || []).map((p) => p?.handle).filter(Boolean))];

/**
 * Check one candidate against the live website. `cache` (a Map, optional) lets a scan reuse product reads for
 * a minute; a check immediately before a post passes no cache, so every product is read fresh.
 * Returns evaluate()'s result. Throws CheckUnavailable when the check could not run.
 */
export async function checkCandidate(c, { cache, io, now = Date.now } = {}) {
  const live = new Map();
  for (const h of handlesOf(c)) {
    const hit = cache?.get(h);
    if (hit && now() - hit.at < 60000) { live.set(h, hit.v); continue; }
    const v = await fetchProduct(h, io);
    live.set(h, v);
    cache?.set(h, { at: now(), v });
  }
  return evaluate(c, live);
}
