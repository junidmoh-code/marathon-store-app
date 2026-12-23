// ─── CAMERA SCANNER — generic full-screen scan (1D barcodes + QR) ────────────
// The layby QrScanner, generalised: same html5-qrcode lifecycle discipline
// (stable-id mount node, guard against StrictMode double-mount and
// unmount-before-start), but not layby-specific and with a wider scan box that
// suits 1D barcodes on shoe labels. First good read wins, then it stops itself.

import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
/*@engine*/
import {
  READER_ID, useCameraScannerEngine,
} from "./CameraScanner.engine.jsx";
/*@engine end*/
/*@lifted core1: READER_ID (CameraScanner.engine.jsx)*/

export default function CameraScanner({ title = "Scan", hint = "Point the camera at the barcode or label.", onScan, onClose }) {/*@lifted useCameraScannerEngine (CameraScanner.engine.jsx)*/
  const {
    error,
  } = useCameraScannerEngine({ title, hint, onScan, onClose });/*@back*/

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.94)", display: "flex", flexDirection: "column", paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 18px", color: "#fff" }}>
        <div style={{ fontWeight: 800, fontSize: 16, letterSpacing: ".04em" }}>{title}</div>
        <button onClick={onClose}
                style={{ background: "rgba(255,255,255,.08)", border: "1px solid rgba(255,255,255,.18)", color: "#fff",
                         borderRadius: 10, padding: "10px 16px", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>
          Close
        </button>
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "0 16px" }}>
        {error ? (
          <div style={{ color: "#FF9B9B", textAlign: "center", maxWidth: 340, fontSize: 14, lineHeight: 1.5 }}>{error}</div>
        ) : (
          <>
            <div id={READER_ID} style={{ width: "100%", maxWidth: 380, borderRadius: 16, overflow: "hidden" }} />
            <div style={{ color: "rgba(255,255,255,.6)", fontSize: 13, marginTop: 16, textAlign: "center" }}>{hint}</div>
          </>
        )}
      </div>
    </div>
  );
}
