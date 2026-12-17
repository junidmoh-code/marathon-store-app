// ── READ THE PRICE DRAWN INTO A TIKTOK PICTURE (S102) ────────────────────────
// compositeSocialDesign draws the product name and price on the left rail of the picture. The post record does not keep
// what it drew, so the check reads it back with tesseract (the same free local tool relabel-priced.mjs reads prices
// with): left 62% of the picture, grayscale, 2000 px wide, light-on-dark and dark-on-light, two page modes = 4 passes.
// Returns [[rand figures per pass], ...]. The caller (tiktokCheck.evaluate) passes a picture only when EVERY figure in
// EVERY pass is the current price and at least two passes read it, so a misread can hold an item but not pass a wrong one.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  const sharp = adminRequire(import.meta.url)("sharp");
  const dir = mkdtempSync(join(tmpdir(), "tiktok-ocr-"));
  try {
    const meta = await sharp(buf).metadata();
    const left = sharp(buf).extract({ left: 0, top: Math.floor(meta.height * 0.2), width: Math.floor(meta.width * 0.62), height: Math.floor(meta.height * 0.8) });
    const passes = [];
    for (const neg of [false, true]) {
      let p = left.clone().grayscale().normalise().resize({ width: 2000 }); if (neg) p = p.negate();
      const f = join(dir, `p${neg ? 1 : 0}.png`); writeFileSync(f, await p.png().toBuffer());
      for (const psm of [6, 11]) {
        let out;
        try { out = execFileSync(TESS, [f, "stdout", "--psm", String(psm), "-c", "tessedit_char_whitelist=R0123456789,. ABCDEFGHIJKLMNOPQRSTUVWXYZ"], { stdio: ["ignore", "pipe", "ignore"], timeout: 60000 }).toString(); }
        catch (e) { throw new CheckUnavailable(`picture reader failed (${e?.code || e?.message})`); }
        passes.push(figuresIn(out));
      }
    }
    return passes;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
