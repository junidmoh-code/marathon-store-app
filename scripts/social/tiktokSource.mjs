// ── TIKTOK SOURCE GUARD (S106, 18 Dec 2026; Junid 20:30) ─────────────────────
// THE RULE: TikTok posts only content GENERATED for social media (the generated reels and the generated studio pictures
// Instagram/Facebook post from). The product photos of the app's gallery (POS/store app, hanger on the mesh rack, Shopify
// product images) never go to TikTok, from any queue.
//
// Allow-list, not a block-list: a media URL passes only when it is a file in the project's Firebase Storage bucket in
// one of the places the social GENERATOR writes its output:
//   aiStudio/social/posts/<post>/...        the generated pictures and reels (social generator)
//   aiStudio/social/relabelled/...          a generated picture with its price redrawn (relabel-priced.mjs)
//   aiStudio/social/weekly/<..>-rl-<..>.jpg a generated picture with its price redrawn (weekly-photos relabel)
// NOT allowed even though they sit under aiStudio/social/: weekly/ files that are not relabels (weekly-photos.mjs "reuse"
// puts new_arrivals STUDIO PHOTOS OF PRODUCTS there: product photographs), lookbook/ (product cut-outs, models, samples),
// stylist-review/ and anything else. Everything else is refused too: the app gallery (any other storage path, Shopify's
// CDN, a POS/store app URL), a local file, a URL that cannot be read, another host.
const BUCKETS = new Set(["marathon-club.firebasestorage.app", "marathon-club.appspot.com"]);
export const GENERATED_PREFIX = "aiStudio/social/";
const ALLOWED = [/^aiStudio\/social\/posts\/[^/]+\/[^/]+$/, /^aiStudio\/social\/relabelled\/[^/]+$/, /^aiStudio\/social\/weekly\/[^/]*-rl-[^/]+\.jpg$/];

/** null when this one media URL is generated social content; otherwise the reason it must never go out. */
export function sourceRefusal(url) {
  let u;
  try { u = new URL(String(url)); } catch { return "media address is not readable, so its source cannot be shown to be generated content"; }
  if (u.protocol !== "https:" || u.host !== "firebasestorage.googleapis.com") return `media is not in the generated social library (${u.protocol}//${u.host || "local file"})`;
  const m = /^\/v0\/b\/([^/]+)\/o\/([^/]+)$/.exec(u.pathname);
  if (!m || !BUCKETS.has(m[1])) return "media is not in the project's generated social library bucket";
  let path;
  try { path = decodeURIComponent(m[2]); } catch { return "media path is not readable"; }
  if (path.split("/").includes("..")) return "media path is not a plain library path";
  if (!ALLOWED.some((re) => re.test(path))) return `media is not generated social content (storage path ${path.split("/").slice(0, 3).join("/")}/…: product gallery, studio photo of a product or other)`;
  return null;
}

/** null when EVERY media file of this TikTok candidate is generated social content; else the first reason. */
export function candidateRefusal(c) {
  const urls = Array.isArray(c?.urls) ? c.urls : [];
  if (!urls.length) return "no media";
  for (const url of urls) { const r = sourceRefusal(url); if (r) return r; }
  return null;
}

/** The hold a post step returns when it is handed something that is not generated social content (null when fine). */
export function sourceHold(c) {
  const why = candidateRefusal(c);
  return why ? { kind: "gallery", reason: `NEVER POSTED: ${why}` } : null;
}
