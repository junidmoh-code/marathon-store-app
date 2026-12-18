// ── TIKTOK FRESH SUPPLY: THE I/O HALF (S103, 18 Dec 2026) ────────────────────
// Makes one fresh picture from an EXISTING studio photograph (new_arrivals/items/{pid}/generatedUrl, "done": already
// generated and paid for, no text on it) with the house design layer drawn on locally (sharp + social-design.cjs: name and
// the LIVE price). No image model, no paid API, nothing written to Firebase, Shopify or Storage: the picture is a small
// local file under ~/.marathon-tiktok/fresh/. Reads: RTDB (photos, product records, stock), the website/Shopify read-only
// record for the live price (tiktokCheck.fetchLive, spaced calls).
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { CheckUnavailable, fetchLive, liveFacts } from "./tiktokCheck.mjs";
import { freshCaption } from "./tiktokFresh.mjs";

const require = createRequire(import.meta.url);
/** The storefront title (what customers see), not the internal stock name; cut at a word so the design never overflows. */
export function niceName(t) {
  const s = String(t || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (s.length <= 46) return s;
  const cut = s.slice(0, 46), at = cut.lastIndexOf(" ");
  return (at > 20 ? cut.slice(0, at) : cut).replace(/[\s,.;:-]+$/, "");
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Studio photos not yet used, as an async stream { pid, url, cat }, pid order, read lazily (point reads). */
export async function* studioProducts(db, { skip = new Set() } = {}) {
  const keys = Object.keys((await db.ref("new_arrivals/by_status/done").limitToFirst(5000).once("value")).val() || {}).filter((k) => !skip.has(k)).sort();
  // start somewhere different each day so the same few products are not always tried first
  const day = Math.floor(Date.now() / 86400000), off = keys.length ? (day * 37) % keys.length : 0;
  const order = keys.slice(off).concat(keys.slice(0, off));
  for (let i = 0; i < order.length; i += 10) {
    const rows = await Promise.all(order.slice(i, i + 10).map(async (pid) => {
      const [st, url, cat] = await Promise.all(["status", "generatedUrl", "categoryKey"].map((f) => db.ref(`new_arrivals/items/${pid}/${f}`).once("value").then((s) => s.val())));
      return st === "done" && typeof url === "string" && url ? { pid, url, cat: cat || "" } : null;
    }));
    for (const r of rows) if (r) yield r;
  }
}

/** 1080x1920: the whole photo contained over a blurred copy of itself (nothing cropped), then the name + price drawn on. */
async function design(buf, product, price) {
  const sharp = require("../../functions/node_modules/sharp");
  const { compositeSocialDesign } = require("../../functions/lib/social-render.cjs");
  const W = 1080, H = 1920;
  const bg = await sharp(buf).rotate().resize(W, H, { fit: "cover" }).blur(40).modulate({ brightness: 0.8 }).toBuffer();
  const fg = await sharp(buf).rotate().resize(W, H, { fit: "inside" }).toBuffer();
  const base = await sharp(bg).composite([{ input: fg, gravity: "centre" }]).jpeg({ quality: 92 }).toBuffer();
  const d = await compositeSocialDesign(base, { products: [{ displayName: product.displayName || product.name, retailPrice: price }], kind: "single", format: "story" });
  if (!d.designed) throw new Error(`design layer refused: ${d.reason}`);
  return sharp(d.buffer).resize(W, H, { fit: "cover" }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}

/**
 * deps for tiktokFresh.refill: make(prod) for the poster's real run. `admin` = tiktokAdmin.adminProduct (second source).
 * Live in-stock (RTDB gates), then ONE storefront/admin read for the live price: one price across sizes, available.
 */
export function makeFresh({ db, store, admin, loadCandidatesByPid, log = () => {}, fetchImpl = fetch }) {
  return async function make(prod) {
    const cands = await loadCandidatesByPid(db, [prod.pid], { nowMs: Date.now() });
    const cand = (cands || [])[0];
    if (!cand || !cand.handle) return { skip: "not live on the website or not in stock" };
    const live = await fetchLive(cand.handle, { admin }); // throws CheckUnavailable when it cannot be read: the refill stops
    if (live.state !== "ok") return { skip: "not on the website" };
    const f = liveFacts(live.body);
    if (!f.available) return { skip: "sold out" };
    if (f.price == null || !Number.isInteger(f.price)) return { skip: "sizes priced differently or a price with cents" };
    const r = await fetchImpl(prod.url, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return { skip: `photo HTTP ${r.status}` };
    const name = niceName(live.body.title) || niceName(cand.displayName || cand.name);
    const jpg = await design(Buffer.from(await r.arrayBuffer()), { displayName: name }, f.price);
    const file = store.pictureFor(prod.pid);
    writeFileSync(file, jpg);
    await sleep(300);
    return { entry: { key: `fresh-${prod.pid}`, pid: prod.pid, handle: cand.handle, name, price: f.price, file, caption: freshCaption(name, f.price), madeAt: Date.now() } };
  };
}

export { CheckUnavailable };
