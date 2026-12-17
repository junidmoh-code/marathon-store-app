// Where the photo starts in an Instagram / Facebook / TikTok picture. A 9:16 story has the app's own bar over its top, and
// the weekly job (scripts/social/weekly-photos.mjs) keeps everything that matters in the central window that begins at
// 235 of 1920: the number goes in that window's top corner, or nobody would see it. Any other shape: the whole picture.
export async function socialRegion(sharp, bytes) {
  const { width, height } = await sharp(bytes).metadata();
  if (!(width / height < 0.6)) return null;
  const y = Math.round((240 / 1920) * height);
  return { x: 0, y, w: width, h: height - 2 * y };
}
