// ─── ENGINE of CameraScanner.jsx ───
// Moved out of CameraScanner.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useCameraScannerEngine: the barcode camera
import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";

/*@lift core1*/

const READER_ID = "stock-camera-reader";/*@end core1*/

export {
  READER_ID,
};

export function useCameraScannerEngine({ title = "Scan", hint = "Point the camera at the barcode or label.", onScan, onClose }) {/*@lift useCameraScannerEngine*/
  const [error, setError] = useState(null);
  const liveRef = useRef(false);
  const handledRef = useRef(false);
  // The callback rides in a ref so the camera effect runs ONCE — both call
  // sites pass fresh closures every render, and listing onScan as a dependency
  // would tear the stream down and restart it on every parent re-render.
  const onScanRef = useRef(onScan);
  useEffect(() => { onScanRef.current = onScan; }, [onScan]);

  useEffect(() => {
    let cancelled = false;
    const instance = new Html5Qrcode(READER_ID, /* verbose */ false);

    const stop = () => {
      if (!liveRef.current) return Promise.resolve();
      liveRef.current = false;
      return instance.stop().then(() => instance.clear()).catch(() => {});
    };

    instance
      .start(
        { facingMode: "environment" },
        // Wide, short box — barcodes are wide; QR still fits.
        { fps: 10, qrbox: { width: 300, height: 180 } },
        (decodedText) => {
          if (handledRef.current) return;
          handledRef.current = true;
          stop().finally(() => { if (!cancelled) onScanRef.current(decodedText); });
        },
        () => { /* per-frame miss — expected */ }
      )
      .then(() => { if (cancelled) { stop(); } else { liveRef.current = true; } })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err?.name === "NotAllowedError"
              ? "Camera permission denied. Allow camera access, or type the code instead."
              : "Could not start the camera. Type the code instead."
          );
        }
      });

    return () => { cancelled = true; stop(); };
  }, []);/*@end useCameraScannerEngine*/
  return {
    error, setError, liveRef, handledRef, onScanRef,
  };
}
