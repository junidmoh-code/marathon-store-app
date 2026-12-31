import { numberOn } from "./pill.mjs";
import { channelOn } from "./stamp.mjs";

// Where the photo starts in an Instagram / Facebook / TikTok picture. A 9:16 story has the app's own bar over its top, and
// the weekly job (scripts/social/weekly-photos.mjs) keeps everything that matters in the central window that begins at
// 235 of 1920: the number goes in that window's top corner, or nobody would see it. Any other shape: the whole picture.
export async function socialRegion(sharp, bytes) {
  const { width, height } = await sharp(bytes).metadata();
  if (!(width / height < 0.6)) return null;
  const y = Math.round((240 / 1920) * height);
  return { x: 0, y, w: width, h: height - 2 * y };
}

/** The feed's 4:5 picture: the central window of a 9:16 relabelled story (its design keeps the text inside it). */
export async function feedWindow(sharp, art) {
  const { width, height } = await sharp(art).metadata();
  const k = height / 1920, top = Math.round(235 * k);
  return sharp(art).extract({ left: 0, top, width, height: Math.min(Math.round(1350 * k), height - top) }).resize(1080, 1350, { fit: "cover" }).jpeg({ quality: 92 }).toBuffer();
}

const RELABELLED = /\/aiStudio\/social\/weekly\/([^/]*-(story|feed))-rl-([^/]+)\.jpg$/;

/**
 * A picture Instagram already posted is used again for TikTok. Some (17 to 29 Dec 2026) were stored with the number
 * drawn on: a switch cannot take that off, so when the channel's switch is off the clean art it was made from is used.
 * → the bytes to post. No clean art to be had: throws with `gone` set (the picture must not go out with the number).
 */
export async function withoutNumber({ db, sharp, url, bytes, channel, fetchImage }) {
  // (a file that cannot be read as a picture is the caller's to refuse, as before)
  const on = await numberOn(sharp, bytes).catch(() => null);
  if (!on || (await channelOn(db, channel))) return bytes;
  const gone = (why) => Object.assign(new Error(`this picture has the product number on it and ${why}`), { gone: true });
  const m = RELABELLED.exec(decodeURIComponent(new URL(url).pathname));
  if (!m) throw gone("has no clean original");
  const [, slot, format, key] = m;
  let t;
  const [rec, posted] = await Promise.race([
    Promise.all([`social_weekly/relabel/${key}`, `social_weekly/log/${slot}`].map((p) => db.ref(p).once("value").then((s) => s.val()))),
    new Promise((_, no) => { t = setTimeout(() => no(new Error("the database did not answer")), 15_000); }),
  ]).catch((e) => { throw Object.assign(e, { service: true }); }).finally(() => clearTimeout(t)); // our side: no attempt is counted
  if (!rec?.newUrl) throw gone("its clean original is not recorded");
  // the art can be drawn again at another price: it must show what the posted picture showed
  const prices = (v) => JSON.stringify([].concat(v || []).map(Number));
  if (posted?.relabel !== key || prices(posted.priceRand) !== prices(rec.newPrices)) throw gone("its original now shows another price");
  const clean = await fetchImage(rec.newUrl);
  const still = await numberOn(sharp, clean).catch(() => { throw gone("its original cannot be read"); });
  if (still) throw gone("so has its original");
  return format === "feed" ? feedWindow(sharp, clean) : clean;
}
