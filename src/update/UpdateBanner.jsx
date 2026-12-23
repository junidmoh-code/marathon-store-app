// "Update ready" pill — appears when the deployed build differs from the one
// this tab is running. Tap = reload now. Since 5 Dec 2026 a tap is no longer
// needed: the app reloads itself at the next safe moment (nothing typed, nothing
// busy, untouched or away for a minute — updateChecker.shouldReloadAtSafeMoment). Fixed bottom-center so it never covers the header
// actions or the cart totals.
import { useEffect, useState } from "react";
import { onUpdateAvailable, applyUpdate, isTvScreen, isUpdateBannerHosted, onUpdateBannerHosted } from "./updateChecker.js";
import { T, SHADOW, sg } from "../theme/tokens";

export default function UpdateBanner() {
  const [show, setShow] = useState(false);
  const [hosted, setHosted] = useState(isUpdateBannerHosted);
  useEffect(() => onUpdateAvailable(setShow), []);
  // A screen with its own banner (the Black Friday card) is open: that one is shown instead.
  useEffect(() => onUpdateBannerHosted(setHosted), []);
  // Never on the customer-facing TV board: nobody there can tap it, and the
  // board is not reloaded while the store is open (updateChecker.isTvScreen).
  if (!show || hosted || isTvScreen()) return null;
  return (
    <button
      type="button"
      onClick={applyUpdate}
      aria-live="polite"
      style={{
        position: "fixed",
        bottom: "calc(14px + env(safe-area-inset-bottom, 0px))",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 9999,
        display: "flex",
        alignItems: "center",
        gap: 8,
        // Without its own width a box at left:50% wraps at half the screen.
        width: "max-content",
        maxWidth: "calc(100vw - 32px)",
        boxSizing: "border-box",
        minHeight: 44,
        padding: "10px 18px",
        ...sg.sheet,
        borderRadius: 22,
        border: `1px solid ${T.accentLine}`,
        color: T.label,
        font: "600 13px/1.35 -apple-system, 'Segoe UI', Roboto, sans-serif",
        boxShadow: SHADOW.float,
        cursor: "pointer",
      }}
    >
      <span aria-hidden="true" style={{ fontSize: 16, color: T.accentText }}>⟳</span>
      Update ready — refreshes by itself when idle, or tap
    </button>
  );
}
