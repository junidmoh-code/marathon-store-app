// ── READ THE PRICE DRAWN INTO A TIKTOK PICTURE (S102) ────────────────────────
// compositeSocialDesign draws the product name and price on the left rail of the picture. The post record does not keep
// what it drew, so the check reads it back with tesseract (the same free local tool relabel-priced.mjs reads prices
// with): left 62% of the picture, grayscale, at 1600 and 2400 px wide, light-on-dark and dark-on-light, two page modes = 8 passes.
// Returns [[rand figures per pass], ...] ([] when the picture cannot be decoded: the item holds). The caller
// (tiktokCheck.evaluate) passes a picture only when EVERY figure in EVERY pass is the current price and at least 6 of 8 passes read it, so a misread can hold an item but not pass a wrong one.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { adminRequire } from "../adminRequire.mjs";
import { CheckUnavailable } from "./tiktokCheck.mjs";

const TESS = process.env.TESSERACT || (existsSync("/opt/homebrew/bin/tesseract") ? "/opt/homebrew/bin/tesseract" : "tesseract");
const FIG = /(?<![A-Za-z0-9_#])R\s?(\d{1,3}(?:[, ]\d{3})+|\d+)(?!\d)/g;

export const figuresIn = (text) => [...String(text).matchAll(FIG)].map((m) => Number(m[1].replace(/[, ]/g, "")));

export async function readDrawnPrices(c, { fetchImpl = fetch } = {}) {
  const url = c.urls?.[0];
  if (!url || c.media !== "PHOTO") return [];
  let buf;
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(60000) });
    if (r.status >= 500 || r.status === 429 || r.status === 408) throw new CheckUnavailable(`picture storage answered HTTP ${r.status}`);
    if (!r.ok) return [];                       // the picture itself is gone: nothing can be confirmed, the item holds
    buf = Buffer.from(await r.arrayBuffer());
  } catch (e) {
    if (e instanceof CheckUnavailable) throw e;
    throw new CheckUnavailable(`picture could not be fetched (${e?.message || e})`);
  }
  let sharp;
  try { sharp = adminRequire(import.meta.url)("sharp"); } catch (e) { throw new CheckUnavailable(`picture reader unavailable (${String(e?.message || e).slice(0, 100)})`); }
  {
    const passes = [];
    let left;
    try {
      const meta = await sharp(buf).metadata();
      left = sharp(buf).extract({ left: 0, top: Math.floor(meta.height * 0.2), width: Math.floor(meta.width * 0.62), height: Math.floor(meta.height * 0.8) });
      await left.clone().resize({ width: 64 }).toBuffer(); // proves the picture decodes before the slow part
    } catch { return []; }                         // not a usable picture: the item holds, the run goes on
    for (const width of [1600, 2400]) for (const neg of [false, true]) {
      let png;
      try { let p = left.clone().grayscale().normalise().resize({ width }); if (neg) p = p.negate(); png = await p.png().toBuffer(); } catch { return []; }
      for (const psm of [6, 11]) {
        let out;
        try { out = execFileSync(TESS, ["stdin", "stdout", "--psm", String(psm), "-c", "tessedit_char_whitelist=R0123456789,. ABCDEFGHIJKLMNOPQRSTUVWXYZ"], { input: png, stdio: ["pipe", "pipe", "pipe"], timeout: 30000 }).toString(); }
        catch (e) {
          // tesseract missing = the check cannot run; a timeout or error on THIS picture = this picture cannot be read: the item holds
          if (e?.code === "ENOENT" || e?.code === "EACCES") throw new CheckUnavailable(`picture reader missing (${e.code})`);
          return [];
        }
        passes.push(figuresIn(out));
      }
    }
    return passes;
  }
}
