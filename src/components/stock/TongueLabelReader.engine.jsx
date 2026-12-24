// ─── ENGINE of TongueLabelReader.jsx ───
// Moved out of TongueLabelReader.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useLabelCameraEngine: the label camera: the stream and three quick frames
// useTongueLabelEngine: reading the code off the label inside the tongue, or typing it
import { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { Html5Qrcode } from "html5-qrcode";
import { prepareLabelPhoto } from "../../utils/labelPhoto";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { interpretLabelScan } from "../../utils/labelScan";
import { mergeFrameTokens } from "../../utils/labelFrames";
import { chooseFromLabelRead } from "./hubCleanupCore";

/*@lift core1*/

// The tongue-label OCR — the SAME reader the style-code gate uses at intake.
const readStyleCodeLabelFn = httpsCallable(functions, "readStyleCodeLabel");
// Hidden mount ids are per-instance — two readers can be mounted at once.
let qrReaderSeq = 0;

// getUserMedia exists on iPhone Safari and Android Chrome over https; it is
// missing on http origins and some embedded WebViews. Checked at tap time so
// the reader can skip the stream overlay and open the file input directly.
export function cameraStreamAvailable() {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices
    && typeof navigator.mediaDevices.getUserMedia === "function";
}/*@end core1*/

export {
  readStyleCodeLabelFn, qrReaderSeq,
};

export function useLabelCameraEngine({
  onFrames, onFallback, onClose,
  title = "The label inside the tongue",
  hint = "Fold the tongue forward and fill the frame with the printed label. One press takes three quick frames.",
  shootLabel = "◉ Capture the label",
}) {/*@lift useLabelCameraEngine*/
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [error, setError] = useState(null);
  const [shooting, setShooting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // No camera stream API at all (an old WebView, an http origin, a locked-down
    // browser): the flow is NOT lost — the single-photo file input takes over
    // straight away, the same frame pipeline downstream.
    if (!cameraStreamAvailable()) { setError(true); return undefined; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } })
      .then((stream) => {
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play().catch(() => {}); }
      })
      .catch(() => { if (!cancelled) setError(true); });
    return () => {
      cancelled = true;
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const grabFrame = () => new Promise((resolve) => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) { resolve(null); return; }
    const scale = Math.min(1, 1024 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) { resolve(null); return; }
      const reader = new FileReader();
      reader.onload = () => resolve({ dataUrl: String(reader.result), base64: String(reader.result).split(",")[1] || "", blob });
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    }, "image/jpeg", 0.85);
  });

  const shoot = async () => {
    setShooting(true);
    const frames = [];
    for (let i = 0; i < 3; i++) {
      const f = await grabFrame();
      if (f) frames.push(f);
      if (i < 2) await new Promise((r) => setTimeout(r, 350));
    }
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    setShooting(false);
    if (frames.length) onFrames(frames);
    else onFallback();
  };/*@end useLabelCameraEngine*/
  return {
    videoRef, streamRef, error, setError, shooting, setShooting, grabFrame, shoot,
  };
}

export function useTongueLabelEngine({ busy, big = false, onCode, onTokens = null, typed: typedEntry = true }) {/*@lift useTongueLabelEngine*/
  const [qrId] = useState(() => `label-qr-still-reader-${++qrReaderSeq}`);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState(null);          // { text, options? }
  const [typed, setTyped] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const fileRef = useRef(null);

  // ── The shared frame pipeline (single photo OR three-frame burst) ─────────
  // Frames are OCR'd one by one; the FIRST format-valid code short-circuits
  // (that path is exact and confusable-guarded — unchanged). Only when NO
  // frame yields a code do the frames' token sets merge (≥2-of-3 agreement)
  // into a label READING for the alias store. Never a dead end.
  const processFrames = async (frames) => {
    setReading(true);
    setReadNote(null);
    try {
      // QR/DataMatrix on the first frame — deterministic beats OCR.
      try {
        const f = new File([frames[0].blob], "label.jpg", { type: "image/jpeg" });
        const scanner = new Html5Qrcode(qrId, false);
        const decoded = await scanner.scanFile(f, false);
        try { scanner.clear(); } catch { /* nothing mounted */ }
        const qr = interpretLabelScan(decoded);
        if (qr.kind === "code") {
          onCode(qr.code, { source: "label", labelPhoto: frames[0] });
          return;
        }
      } catch { /* no machine-readable code — OCR takes over */ }

      const frameTokens = [];
      let frameError = null;
      // The model-name line off ANY frame survives to the token path below —
      // a code-less read still often prints the model name, and the link
      // panel's name tier is built on it (CodeRabbit, PR #349).
      let sawModelName = null;
      for (const frame of frames) {
        // ONE frame failing (a transient request error) must not discard the
        // other frames' readings — a burst with two usable frames still
        // resolves; the error only surfaces when NOTHING usable remains.
        let data;
        try {
          ({ data } = await readStyleCodeLabelFn({ imageBase64: frame.base64, mimeType: "image/jpeg" }));
        } catch (err) {
          frameError = err;
          continue;
        }
        if (!sawModelName && typeof data.modelName === "string" && data.modelName) sawModelName = data.modelName;
        const out = chooseFromLabelRead(data);
        const formattedChosen = out.kind === "chosen" ? formatStyleCodeForDisplay(out.code) : "";
        if (out.kind === "chosen" && formattedChosen) {
          // `allCodes` carries EVERY code-shaped token this label printed —
          // the caller files them all as identities for the resolved product
          // (owner spec 2026-08-08: one shoe in hand, one identity, however
          // many tokens the label shows). `auto` marks a learned-layout pick.
          // `modelName` is the label's printed model line when the OCR funnel
          // carried one (tier-2 residual, or the cached `mn`) — the link
          // panel's second-strongest suggestion source. Null on clean tier-1
          // reads by the funnel's documented cost design.
          onCode(formattedChosen, {
            source: "label", labelPhoto: frame,
            allCodes: out.allCandidates || null, auto: !!out.auto,
            autoSource: out.autoSource || null,
            modelName: typeof data.modelName === "string" ? data.modelName : null,
            // The label's stable word set (owner spec 2026-08-13) — rides to
            // the link panel's name tier even when the read carried codes.
            tokens: Array.isArray(data.tokens) ? data.tokens : null,
            // Everything ELSE the same read extracted — the intake gate binds
            // these to the photo as evidence (non-authoritative by policy).
            colorway: typeof data.colorway === "string" && data.colorway ? data.colorway : null,
            upc: typeof data.upc === "string" && data.upc ? data.upc : null,
            // A coded read short-circuits on its first readable frame (one
            // bill, not three), so its WORDING is one frame's OCR and has NOT
            // passed the ≥2-of-3 agreement the token path enforces. Consumers
            // may RANK on it; they must not FILE it as an identity.
            tokensAgreed: false,
          });
          // A learned-layout pick must never be INVISIBLE (Sonnet review,
          // PR #334): the flow proceeds, but the pick is announced with the
          // other token(s) as override chips. Tapping one both corrects this
          // read AND records the disagreement that replaces — and on a second
          // disagreement permanently disables — the rule (lib/label-layout).
          // Without this, the counting surface could never generate the
          // correcting answer a wrong rule needs.
          if (out.auto && Array.isArray(out.allCandidates) && out.allCandidates.length > 1) {
            setReadNote({
              // Honest provenance: a layout rule was LEARNED from earlier
              // answers; tier 2's preference was READ off this very label; the
              // RULE is this app's own deterministic choice (utils/labelPrimary).
              // None of these waits for an answer — the chips are an override.
              text: out.autoSource === "read"
                ? `Read ${formattedChosen} as the style number — the label's other number(s) are saved with it. Wrong? Tap the right one:`
                : out.autoSource === "layout"
                  ? `Read ${formattedChosen} as the style number — learned from earlier labels like this one. Wrong? Tap the right one:`
                  : `Read ${formattedChosen} as the style number — every number on this label is saved with it. Wrong? Tap the right one:`,
              options: out.allCandidates.filter((c) => formatStyleCodeForDisplay(c) !== formattedChosen).map(formatStyleCodeForDisplay),
              candidates: out.allCandidates,
              labelPhoto: frame,
              modelName: typeof data.modelName === "string" ? data.modelName : null,
              tokens: Array.isArray(data.tokens) ? data.tokens : null,
              colorway: typeof data.colorway === "string" && data.colorway ? data.colorway : null,
              upc: typeof data.upc === "string" && data.upc ? data.upc : null,
            });
          }
          return;
        }
        if (out.kind === "tokens") frameTokens.push(out.tokens);
      }
      const merged = mergeFrameTokens(frameTokens);
      if (merged.length >= 2 && onTokens) {
        onTokens(merged, { labelPhoto: frames[0], modelName: sawModelName, tokens: merged, tokensAgreed: true });
        return;
      }
      setReadNote({ text: frameError && frameTokens.length === 0
        ? `Could not read that label (${frameError?.message || frameError}) — try again, or type the style number.`
        : chooseFromLabelRead({ candidates: [] }).message });
    } catch (err) {
      setReadNote({ text: `Could not read that label (${err?.message || err}) — type the style number instead.` });
    } finally { setReading(false); }
  };

  const handleLabelPhoto = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setReading(true);
    try {
      const photo = await prepareLabelPhoto(file);
      await processFrames([photo]);
    } catch (err) {
      setReadNote({ text: `Could not read that photo (${err?.message || err}) — type the style number instead.` });
      setReading(false);
    }
  };

  const applyTyped = () => {
    // Never while a burst is still reading — a late OCR result must not
    // replace a manual entry (or vice versa) across register/count/assistant.
    if (reading || busy) return;
    const v = typed.trim();
    if (!v) return;
    const formatted = formatStyleCodeForDisplay(v);
    if (!formatted) {
      // Normalises to nothing (punctuation only, etc.) — say so instead of
      // silently arming a blank code that disables the save with no explanation.
      setReadNote({ text: `“${v}” doesn't look like a style number — check the label inside the tongue.` });
      return;
    }
    setTyped("");
    setReadNote(null);
    onCode(formatted, { source: "manual", labelPhoto: null });
  };/*@end useTongueLabelEngine*/
  return {
    qrId, reading, setReading, readNote, setReadNote, typed, setTyped, cameraOpen, setCameraOpen, fileRef, processFrames, handleLabelPhoto, applyTyped,
  };
}
