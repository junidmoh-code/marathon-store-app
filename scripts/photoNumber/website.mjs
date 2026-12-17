// ── THE PRODUCT NUMBER ON A NEW WEBSITE PHOTO (Junid, 17 Dec 2026) ──────────────────────────────────────────────────
// Shopify fetches a product photo from a URL. For a photo it does not have yet, it is handed the URL of a stamped COPY in
// Storage (photo_number/{pid}/…) instead of the photo's own. The photo list, its ids, fingerprints and sigs keep naming
// the real photo, so nothing is ever re-sent because of the number, and photos already on the shop stay as they are.
// Checked 17 Dec 2026: the store has no Google sales channel (Junid's condition). Its Facebook & Instagram and TikTok
// channels do take these photos. Off switch: config/photoNumber/website = false.
// The copy's name follows the photo, so a retry hands Shopify the same file again. Never throws: any trouble → the real URL.
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { channelOn, stampForPost } from "./stamp.mjs";

const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const BUCKET = "marathon-club.firebasestorage.app";
const PREFIX = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/`;
const TOTAL_MS = 90_000, MAX_BYTES = 40 << 20;
export const copyPath = (pid, url) => `photo_number/${pid}/${createHash("sha1").update(url).digest("hex")}.jpg`;
const publicUrl = (path, token) => `${PREFIX}${encodeURIComponent(path)}?alt=media&token=${token}`;

/** → the URL to hand Shopify for this photo: the stamped copy's, or `url` itself. */
export async function websitePhotoSource({ db, pid, url, until = Infinity, log = () => {}, deps = {} }) {
  const d = { fetch, stampForPost, ...deps };
  let t;
  const work = async () => {
    if (!url.startsWith(PREFIX) || !(await channelOn(db, "website"))) return url;
    const bucket = d.bucket || require("firebase-admin").storage().bucket(BUCKET);
    const path = copyPath(pid, url), file = bucket.file(path);
    if ((await file.exists())[0]) {
      const token = String((await file.getMetadata())[0]?.metadata?.firebaseStorageDownloadTokens || "").split(",")[0];
      if (token) return publicUrl(path, token);
    }
    const r = await d.fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`the photo answered ${r.status}`);
    const bytes = Buffer.from(await r.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) throw new Error("the photo is empty or too large");
    const s = await d.stampForPost({ db, sharp: d.sharp || require("sharp"), bytes, pid, channel: "website", quality: 95, modules: fileURLToPath(new URL("../../functions", import.meta.url)), log });
    if (!s.stamped) return url;
    const token = randomUUID();
    await file.save(s.bytes, { resumable: false, contentType: "image/jpeg", metadata: { cacheControl: "public, max-age=31536000", metadata: { firebaseStorageDownloadTokens: token } } });
    log(`  photo number ${s.number} on the website copy (${s.side})`);
    return publicUrl(path, token);
  };
  try {
    const ms = Math.min(TOTAL_MS, until - Date.now());
    if (!(ms > 0)) { log(`  photo number: ${pid} — the product's time for numbers is used up, this photo goes on clean`); return url; }
    return await Promise.race([work(), new Promise((_, no) => { t = setTimeout(() => no(new Error("took too long")), ms); })]);
  } catch (e) {
    log(`  photo number: ${pid} goes on the website WITHOUT it (${String(e?.message || e).slice(0, 140)})`);
    return url;
  } finally { clearTimeout(t); }
}
