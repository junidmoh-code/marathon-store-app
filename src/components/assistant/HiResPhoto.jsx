// ─── ONE OPENED PRODUCT'S PHOTO, AT FULL RESOLUTION ──────────────────────────
// For the product popup. Lists and cards draw <CardPhoto> (Junid, 26 Dec 2026).
import { useState } from "react";
import { MirroredImg } from "../../offline/MirroredImg.jsx";
import { FullPhoto } from "../shared/FullPhoto.jsx";

// The product's own photoUrl, which is exactly what the lightbox opens
// (productPhotos(p)[0]). Pure, for the test.
export function tilePhotoSrc(p) {
  return typeof p?.photoUrl === "string" && p.photoUrl ? p.photoUrl : null;
}

// original → (load fails) the device's mirrored thumbnail → (that fails too) `fallback`.
export function HiResPhoto({ p, fallback = null, onLoad, alt = "", ...rest }) {
  const src = tilePhotoSrc(p);
  // The fallback stage belongs to ONE url: a new photo starts at the original
  // again, whether or not the caller keys this component.
  const [st, setSt] = useState({ src, stage: "full" });
  const stage = st.src === src ? st.stage : "full";
  const setStage = (s) => setSt({ src, stage: s });
  if (!src || stage === "none") return fallback;
  if (stage === "thumb") {
    return <MirroredImg productId={p.id} src={src} alt={alt} draggable={false} loading="lazy" decoding="async"
                        onLoad={onLoad} onError={() => setStage("none")} {...rest} />;
  }
  return <FullPhoto src={src} alt={alt} draggable={false} onLoad={onLoad} onError={() => setStage("thumb")} {...rest} />;
}
