// ─── ENGINE of GuidedPhotoCamera.jsx ───
// Moved out of GuidedPhotoCamera.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useGuidedCameraEngine: the guided product photo camera
// useGuidedStepEngine: one step of the guided photos
import { useEffect, useRef, useState } from "react";
import { containRect } from "./photoGuides.js";
import { drawScaled } from "../../utils/productPhotoEncode.js";

/*@lift core1*/

// Ask for the sensor's full size. `ideal`, never `min`/`exact`: a camera that
// cannot do it gets the nearest mode it can, never an OverconstrainedError.
export const GUIDED_CAMERA_CONSTRAINTS = { video: { facingMode: "environment", width: { ideal: 4032 }, height: { ideal: 3024 } } };

// The camera's own still, at the sensor's resolution, where the browser has a
// real shutter. null when it does not (iPhone Safari) or it fails.
async function takeRealPhoto(stream) {
  try {
    const track = stream?.getVideoTracks?.()[0];
    if (!track || typeof window === "undefined" || typeof window.ImageCapture !== "function") return null;
    const blob = await new window.ImageCapture(track).takePhoto();
    return blob && blob.size > 0 ? blob : null;
  } catch { return null; }
}

// MIRROR of cameraStreamAvailable in stock/TongueLabelReader.jsx. Copied rather
// than imported: that module pulls in firebase/functions and html5-qrcode at
// import time, and this one must stay mountable in a test without either.
export function cameraStreamAvailable() {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices
    && typeof navigator.mediaDevices.getUserMedia === "function";
}/*@end core1*/

export {
  takeRealPhoto,
};

export function useGuidedCameraEngine({ step, onCapture, onFallback, onClose }) {/*@lift useGuidedCameraEngine*/
  const boxRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [error, setError] = useState(() => !cameraStreamAvailable());
  const [shooting, setShooting] = useState(false);
  // The video's displayed rect inside its box. null until measured — the
  // overlay then covers the whole box, which is still a usable guide.
  const [rect, setRect] = useState(null);

  const stopStream = () => {
    if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    let cancelled = false;
    // No camera stream API at all (an old WebView, an http origin): the flow is
    // NOT lost — the fallback button below opens the photo picker.
    if (!cameraStreamAvailable()) return undefined;
    navigator.mediaDevices.getUserMedia(GUIDED_CAMERA_CONSTRAINTS)
      .then((stream) => {
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          // play() returns a promise in every current browser, but not in an
          // older WebView — and a throw here would land in the catch below and
          // wrongly report "camera unavailable" over a working stream.
          const playing = typeof video.play === "function" ? video.play() : null;
          if (playing && typeof playing.catch === "function") playing.catch(() => {});
        }
      })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; stopStream(); };
  }, []);

  // Re-measure the letterboxed rect whenever the video's size can have changed:
  // metadata arriving (the real aspect becomes known), the window resizing, a
  // phone rotating.
  useEffect(() => {
    if (error) return undefined;
    const measure = () => {
      const box = boxRef.current;
      const video = videoRef.current;
      if (!box || !video || !box.clientWidth) return;
      setRect(containRect(box.clientWidth, box.clientHeight, video.videoWidth, video.videoHeight));
    };
    const video = videoRef.current;
    if (video && video.addEventListener) video.addEventListener("loadedmetadata", measure);
    if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("resize", measure);
    measure();
    return () => {
      if (video && video.removeEventListener) video.removeEventListener("loadedmetadata", measure);
      if (typeof window !== "undefined" && window.removeEventListener) window.removeEventListener("resize", measure);
    };
  }, [error]);

  const shoot = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) { stopStream(); onFallback(); return; }
    setShooting(true);
    let blob = null;
    try {
      blob = await takeRealPhoto(streamRef.current);
      if (!blob) {
        // The frame at its NATIVE size (no cap): it is the photo's master.
        const canvas = drawScaled(video, video.videoWidth, video.videoHeight, Infinity);
        // High quality on purpose: this frame is re-encoded by the product photo
        // pipeline, and every generation of JPEG loss lands on the AI source copy.
        blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.95));
      }
    } catch (err) {
      console.warn("guided photo capture failed:", err);
      blob = null;
    } finally {
      // Whatever happened, the camera is released and the button comes back.
      stopStream();
      setShooting(false);
    }
    if (blob) onCapture(blob);
    else onFallback();
  };

  const frameW = rect ? rect.width : 300;
  const frameH = rect ? rect.height : 400;/*@end useGuidedCameraEngine*/
  return {
    boxRef, videoRef, streamRef, error, setError, shooting, setShooting, rect, setRect, stopStream, shoot, frameW, frameH,
  };
}

export function useGuidedStepEngine({ step, filled, previewUrl, onFile, invalid, disabled }) {/*@lift useGuidedStepEngine*/
  const [cameraOpen, setCameraOpen] = useState(false);
  const fileRef = useRef(null);
  const pick = () => { if (fileRef.current) fileRef.current.click(); };
  const take = () => { if (cameraStreamAvailable()) setCameraOpen(true); else pick(); };
  const borderColor = invalid ? "#F87171" : filled ? "rgba(74,222,128,.55)" : "rgba(60,110,255,.28)";/*@end useGuidedStepEngine*/
  return {
    cameraOpen, setCameraOpen, fileRef, pick, take, borderColor,
  };
}
