// ─── ENGINE of StyleCodeCapture.jsx ───
// Moved out of StyleCodeCapture.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useStyleCodeCaptureEngine: the optional style code in the check sheet
import { useRef, useState } from "react";
import { auth } from "../../firebase";
import { MONO, META } from "./tokens";
import { normaliseStyleCode, formatStyleCodeForDisplay } from "../../utils/styleCode";
import { prepareLabelPhoto } from "../../utils/labelPhoto";
import { enqueueStyleCodeCapture } from "../../utils/styleCodeCapture";
import { serverNowMs } from "../../utils/serverTime";

/*@lift core1*/

const GREEN = "#4ADE80";/*@end core1*/
/*@lift core2*/

// "How far through are we" — visible where the work actually happens, so the
// backfill has a finish line rather than being an open-ended chore.
function ProgressLine({ progress }) {
  if (!progress || !progress.total) return null;
  return (
    <span style={{ ...META, fontSize: 10, color: "rgba(233,238,255,.4)", letterSpacing: "0.08em" }}>
      · {progress.confirmed}/{progress.total} SNEAKERS CODED ({progress.pct}%)
      {progress.needsReview > 0 && ` · ${progress.needsReview} AWAITING REVIEW`}
    </span>
  );
}/*@end core2*/

export {
  GREEN, ProgressLine,
};

export function useStyleCodeCaptureEngine({ productId, productName, existingCode, progress }) {/*@lift useStyleCodeCaptureEngine*/
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(null);
  const fileRef = useRef(null);

  const normalised = normaliseStyleCode(typed);
  const canSave = !!normalised && !busy && !done;

  // Already stamped — show it and offer nothing. There is nothing to capture,
  // and a second capture would only be rejected by the immutability rule.
  if (existingCode) {
    return (
      <div style={{ ...META, fontSize: 10.5, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ color: GREEN }}>✓ STYLE CODE</span>
        <span style={{ fontFamily: MONO, color: "rgba(233,238,255,.75)" }}>
          {formatStyleCodeForDisplay(existingCode)}
        </span>
        {progress && <ProgressLine progress={progress} />}
      </div>
    );
  }

  async function takePhoto(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    try {
      // Downscaled to 1024px in the browser before it goes anywhere.
      setPhoto(await prepareLabelPhoto(file));
    } catch (err) {
      setError((err && err.message) || "Couldn't read that photo.");
    }
  }

  async function save() {
    setBusy(true); setError(null);
    // enqueueStyleCodeCapture returns an error RESULT only for the final set().
    // push(), getDownloadURL() and serverNowMs() run outside that try, so the
    // promise itself can still reject. Without this catch, setBusy(false) never
    // ran: the button sat disabled on "Saving…" with no error and no way to
    // retry, which is the same "a failure the operator cannot see or act on"
    // problem as the claim messages. `finally` is what actually guarantees the
    // button comes back. (CodeRabbit, PR #312.)
    try {
      const res = await enqueueStyleCodeCapture({
        code: typed,
        productId,
        uid: auth.currentUser && auth.currentUser.uid,
        origin: "displayCheck",
        labelPhoto: photo,
        nowMs: serverNowMs(),
      });
      if (res.ok) { setDone(true); return; }
      setError(res.error);
    } catch (err) {
      setError((err && err.message) || "Couldn't save that style code. Nothing was changed on the product.");
    } finally {
      setBusy(false);
    }
  }/*@end useStyleCodeCaptureEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    open, setOpen, typed, setTyped, photo, setPhoto, busy, setBusy, done, setDone, error, setError, fileRef, normalised, canSave, takePhoto, save,
  };
}
