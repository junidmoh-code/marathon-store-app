// The FULL photo of one opened product. When the card's small copy is already on
// the phone it is drawn at once and swapped for the full photo as soon as that is
// decoded: a sharpening picture instead of an empty box. It never downloads a
// small copy for this, and a full photo that fails is still asked for by the
// <img> itself, so the caller's onError answers as before.
import { useEffect, useState } from "react";
import { noteShown, shownSmallOf, wasShown } from "../../utils/cardPhoto";

/** The address to draw now for this full photo: the small copy, then the full. */
export function useFullPhotoSrc(full) {
  const [ready, setReady] = useState(null);
  const small = full && ready !== full && !wasShown(full) ? shownSmallOf(full) : null;
  useEffect(() => {
    if (!small || typeof Image === "undefined") return undefined;
    let gone = false;
    const im = new Image();
    im.decoding = "async";
    im.src = full;
    const done = () => { if (!gone) setReady(full); };
    (im.decode ? im.decode() : new Promise((r) => { im.onload = im.onerror = r; })).then(done, done);
    return () => { gone = true; };
  }, [full, small]);
  return small && typeof Image !== "undefined" ? small : full;
}

export function FullPhoto({ src: full, alt = "", onLoad, ...img }) {
  const src = useFullPhotoSrc(full);
  return <img alt={alt} loading="lazy" decoding="async" {...img} src={src}
              onLoad={(e) => { if (src === full) noteShown(full, full); onLoad?.(e); }} />;
}

export default FullPhoto;
