// ─── <CardPhoto> — a product photo in a list or on a card ────────────────────
// A plain <img> of the small file (utils/cardPhoto.js picks it and what to try
// when it is missing). Loading draws nothing again in React: the only state here
// moves when an address FAILS. The caller fixes the size of the box.
//
//   priority  first screen: asked for first, at once
//   eager     the caller only mounts photos near the screen: load at once
//   queue     a wall of photos: this one takes its turn (utils/photoQueue.js)
//   fade      the caller's box shows a quiet colour behind the photo, so it can
//             fade in; without it the <img> carries its own quiet colour
import { useCallback, useEffect, useRef, useState } from "react";
import { cardPhotoIdentity, cardPhotoSteps, noteShown, wasShown } from "../../utils/cardPhoto";
import { startCardList } from "../../utils/cardList";
import { watchNear, unwatchNear } from "../../utils/nearScreen";
import { canQueue, enqueue, finished, left } from "../../utils/photoQueue";
import { heldPhotoUrl } from "../../offline/useMirroredPhotoSrc";
import "../../styles/r3-photos.css";

// Quicker than this it came from the phone, not the network: no fade.
const FROM_CACHE_MS = 80;
const began = new WeakMap();
startCardList();

export function CardPhoto({ product = null, productId = product?.id, snapshot = null, fallback = null, alt = "", priority = false, eager = false, queue = false, fade = false, onLoad, onError, ...img }) {
  // The addresses are settled once per photo: the list of small copies arriving
  // later must not swap a picture that is already on screen.
  const id = cardPhotoIdentity(product, { productId, snapshot });
  const settled = useRef(null);
  if (settled.current?.id !== id) settled.current = { id, steps: cardPhotoSteps(product, { productId, snapshot }) };
  const { steps } = settled.current;
  const full = steps[steps.length - 1];
  // What failed belongs to ONE photo: a changed photo starts again at its own small file.
  const [st, setSt] = useState({ id, failed: [], held: null, gone: false });
  const cur = st.id === id ? st : { id, failed: [], held: null, gone: false };
  const src = steps.find((u) => !cur.failed.includes(u)) || full;
  // Settled when this address is first drawn: from then on the queue owns the <img>'s src.
  const turn = useRef(null);
  if (!turn.current || turn.current.src !== src) turn.current = { src, waits: queue && canQueue() && !wasShown(src) };
  const { waits } = turn.current;

  const attach = useCallback((el) => {
    if (!el?.dataset) return undefined;       // a test's stand-in element: nothing to paint or watch
    // Before the first paint. Already here (memory, or shown earlier this session): leave it alone.
    if (waits && wasShown(src)) { el.src = src; return undefined; }   // it came in since this was drawn
    if (wasShown(src) || (el.complete && el.naturalWidth > 0)) return undefined;
    el.dataset.ph = fade ? "wait" : "block";
    began.set(el, performance.now());
    if (waits) { enqueue(el, src, () => began.set(el, performance.now())); return undefined; }
    if (el.loading === "lazy") watchNear(el);
    return undefined;
  }, [src, fade, waits]);
  // React 18 has no ref cleanup: stop watching a photo that leaves before it loaded.
  const [holder] = useState(() => ({ el: null }));
  const ref = useCallback((el) => { if (el) { holder.el = el; attach(el); } else if (holder.el) { unwatchNear(holder.el); left(holder.el); holder.el = null; } }, [attach, holder]);

  const held = cur.held;
  useEffect(() => (held ? () => URL.revokeObjectURL(held) : undefined), [held]);
  // The photo this card is for NOW: an answer that comes back for an older one is dropped.
  const now = useRef(null);
  useEffect(() => { now.current = id; return () => { now.current = null; }; }, [id]);

  if (!full || cur.gone) return fallback;
  const shared = { alt, draggable: false, decoding: "async", ...img };
  // The last thing there is. If even that cannot be drawn, the caller's own answer, once: no new look-up.
  if (held) return <img {...shared} key="held" src={held} data-held="" onError={(e) => { if (fallback) setSt({ ...cur, held: null, gone: true }); else onError?.(e); }} />;

  const failed = (e) => {
    const next = [...cur.failed, src];
    if (e?.currentTarget) finished(e.currentTarget);
    if (src !== full) { setSt({ ...cur, failed: next }); return; }
    // Everything failed: no line, most likely. Last resort, looked up only now and
    // only for this card: the thumbnail the offline mirror holds. Without one, the
    // caller's own answer: its fallback, or its onError on this same <img>.
    const el = e?.currentTarget;
    heldPhotoUrl(productId, full).then((u) => {
      if (now.current !== id) { if (u) URL.revokeObjectURL(u); return; }
      if (u) setSt({ ...cur, held: u });
      else if (fallback) setSt({ ...cur, gone: true });
      else if (el) onError?.({ currentTarget: el });
    });
  };
  // A card that comes back while scrolling: its photo is on the phone, so it is drawn
  // in the card's first frame. Only the small file: decoding a full one would stall.
  const back = wasShown(src);
  return (
    <img
      {...shared} key={src} ref={ref} src={waits ? undefined : src} decoding={back && src !== full ? "sync" : shared.decoding}
      loading={priority || eager || back ? "eager" : "lazy"} fetchpriority={priority ? "high" : undefined}
      onLoad={(e) => {
        const el = e?.currentTarget;
        noteShown(src, full, cur.failed, el);
        if (el?.dataset?.ph) {
          if (el.dataset.ph === "wait" && performance.now() - began.get(el) > FROM_CACHE_MS) el.dataset.ph = "in";
          else delete el.dataset.ph;
        }
        if (el) { unwatchNear(el); finished(el); }
        onLoad?.(e);
      }}
      onError={failed}
    />
  );
}

export default CardPhoto;
