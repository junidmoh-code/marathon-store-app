// The FULL photo of one opened product. When the card's small copy is already on
// the phone it is drawn at once and swapped for the full photo as soon as that is
// decoded: a sharpening picture instead of an empty box. It never downloads a
// small copy for this. A small copy that fails is not a failure: the full photo is
// drawn at once. A full photo that fails is still asked for by the
// <img> itself, so the caller's onError answers as before.
import { useEffect, useState } from "react";
import { noteShown, shownSmallOf, wasShown } from "../../utils/cardPhoto";

/** [the address to draw now for this full photo: the small copy, then the full; go to the full one now] */
function useSmallThenFull(full) {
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
  return [small && typeof Image !== "undefined" ? small : full, () => setReady(full)];
}
/** The address alone, for a caller with its own <img>: a small copy that fails there is replaced when the full one is in. */
export const useFullPhotoSrc = (full) => useSmallThenFull(full)[0];

export function FullPhoto({ src: full, alt = "", onLoad, onError, ...img }) {
  const [src, drawFull] = useSmallThenFull(full);
  return <img alt={alt} loading="lazy" decoding="async" {...img} src={src}
              onLoad={(e) => { if (src === full) noteShown(full, full); onLoad?.(e); }}
              onError={(e) => { if (src === full) onError?.(e); else drawFull(); }} />;
}

export default FullPhoto;
