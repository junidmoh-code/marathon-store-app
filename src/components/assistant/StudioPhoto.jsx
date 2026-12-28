// The APPROVED studio photo as the assistant view's main picture (Junid,
// 10 Dec 2026). Only the approved generated photo (utils/aiPhoto.studioPhotoOf:
// studioPhotoUrl, not older than a re-shoot); the original stays stored and is
// still in the lightbox. Grids load a 360 px WebP of it — bfThumb makes it once,
// Storage serves it with a year's cache — never the multi-MB master. No studio
// photo, or the thumbnail fails: `fallback`, which is what was drawn before.
import { useState } from "react";
import { studioPhotoOf } from "../../utils/aiPhoto";

const THUMB = "https://europe-west1-marathon-club.cloudfunctions.net/bfThumb?u=";
export const studioThumbUrl = (url) => THUMB + encodeURIComponent(url);

/** The lightbox's list: the studio photo first, then the product's own. */
export function withStudioFirst(product, originals) {
  const studio = studioPhotoOf(product);
  return studio ? [studio, ...originals.filter((u) => u !== studio)] : originals;
}

// An approved studio photo that IS the product's photo has its own small copy like
// any other, so a list draws `fallback` (that copy) and skips the bfThumb call.
// `popup`: there `fallback` is the full photo, so the thumbnail stays.
export function StudioPhoto({ product, fallback = null, popup = false, alt = "", ...img }) {
  const studio = studioPhotoOf(product);
  const [failed, setFailed] = useState(null);
  if (!studio || failed === studio || (!popup && fallback && studio === product?.photoUrl)) return fallback;
  return <img src={studioThumbUrl(studio)} alt={alt} loading="lazy" decoding="async" {...img} onError={() => setFailed(studio)} />;
}
