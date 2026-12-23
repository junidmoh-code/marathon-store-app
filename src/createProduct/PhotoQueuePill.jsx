// "3 photos uploading" — the one thing staff see of the photo queue
// (S25-FASTSAVE, Junid 5 Dec 2026). Save hands the product over and the form
// clears at once; the photos follow from this phone's storage, one at a time,
// retried by themselves on a bad signal, and kept through a refresh or a
// closed app. This pill only counts them. It never blocks a tap: it sits in the
// bottom-left corner, takes no pointer events, and disappears at 0.
//
// It also tells the update checker not to reload while a photo is on the wire
// or a saved product is not yet on the phone's disk (outbox.holdsReload).
import { memo, useEffect } from "react";
import { useSavingProducts, outbox, startProductOutbox } from "./outboxBrowser";
import { photosPending } from "./outboxCore";
import { setUpdateBusy } from "../update/updateChecker.js";
/*@engine*/
import {
  usePhotoQueuePillEngine,
} from "./PhotoQueuePill.engine.jsx";
export {
  photoQueueLabel,
} from "./PhotoQueuePill.engine.jsx";
/*@engine end*/
/*@lifted core1: photoQueueLabel (PhotoQueuePill.engine.jsx)*/

function PhotoQueuePill() {/*@lifted usePhotoQueuePillEngine (PhotoQueuePill.engine.jsx)*/
  const {
    n, waiting, label,
  } = usePhotoQueuePillEngine();/*@back*/
  if (!label) return null;
  return (
    <div data-photo-queue={n} aria-live="polite" style={{
      position: "fixed", left: 10, bottom: 14, zIndex: 9998, pointerEvents: "none",
      display: "flex", alignItems: "center", gap: 6, padding: "6px 11px", borderRadius: 999,
      background: "rgba(20,24,38,.88)", border: "1px solid rgba(157,188,255,.35)", color: "#9DBCFF",
      font: "600 12px/1 -apple-system, 'Segoe UI', Roboto, sans-serif", boxShadow: "0 3px 12px rgba(0,0,0,.3)",
    }}>
      <span aria-hidden="true">⇡</span>{label}{waiting ? " · waiting for signal" : ""}
    </div>
  );
}
export default memo(PhotoQueuePill);
