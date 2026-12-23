// ─── HEALTH MODULE · SHARED WIDGETS ───────────────────────────────────────────
// Building blocks for the Inventory Health dashboard and its drill-in
// workflows. Strictly the existing design language (ui.js tokens: GLASS
// surfaces, BLUE/GREEN/AMBER/RED, pill buttons) — no new styling system.
//
//   StatCard         — dashboard tile: big value, label, tone, tap → drill-in
//   DetailShell      — drill-in screen chrome (back button + title + count)
//   ProductCard      — the product-first card every workflow uses: photo,
//                      full name, badges, children (size chips / actions)
//   SizeStepperChip  — per-size box in the Transfer-screen idiom: size label,
//                      − / qty / + stepper, optional reject ✕ corner toggle

import React from "react";
import { GRAY, GREEN, RED, AMBER, BLUE_L, FONT } from "./ui";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { T, R, sg } from "../../theme/tokens";

export function StatCard({ label, value, sub, tone = BLUE_L, onClick, wide }) {
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      style={{
        ...sg.card, fontFamily: FONT, textAlign: "left", cursor: onClick ? "pointer" : "default",
        padding: 16, display: "flex", flexDirection: "column", gap: 4,
        gridColumn: wide ? "1 / -1" : undefined, color: T.label,
        transition: "border-color 120ms ease",
      }}
    >
      <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: "-.02em", fontVariantNumeric: "tabular-nums", color: tone === BLUE_L ? T.label : tone, lineHeight: 1.05, marginBottom: 4 }}>{value}</div>
      <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.3, color: T.label }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: T.label3, lineHeight: 1.4 }}>{sub}</div>}
      {onClick && <div style={{ fontSize: 11, fontWeight: 700, color: T.accentText, marginTop: "auto", paddingTop: 6 }}>View →</div>}
    </button>
  );
}

export function DetailShell({ title, count, onBack, children, sub }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 16px" }}>
        <button onClick={onBack} style={{ ...sg.quiet, borderRadius: R.pill, padding: "0 14px", minHeight: 44, flexShrink: 0, fontSize: 13, cursor: "pointer", fontFamily: FONT }}>← Back</button>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 17, fontWeight: 800, letterSpacing: "-.02em" }}>{title}</div>
          {sub && <div style={{ fontSize: 11, color: T.label2, lineHeight: 1.45, marginTop: 2 }}>{sub}</div>}
        </div>
        {count != null && (
          <span style={{ ...sg.quiet, fontSize: 13, fontWeight: 800, fontVariantNumeric: "tabular-nums", borderRadius: R.pill, padding: "4px 12px" }}>{count}</span>
        )}
      </div>
      {children}
    </div>
  );
}

const TONE_BG = {
  [GREEN]: T.greenSoft,
  [RED]: T.redSoft,
  [AMBER]: T.amberSoft,
  [BLUE_L]: "rgba(232,115,10,.12)",
};

export function Badge({ children, tone = BLUE_L }) {
  return (
    <span style={{ fontSize: 11, fontWeight: 700, color: tone, background: TONE_BG[tone] || "rgba(232,115,10,.12)", border: `1px solid ${tone}55`, borderRadius: R.pill, padding: "2px 8px", whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

// ─── PHOTO THUMB + LIGHTBOX ───────────────────────────────────────────────────
// A product picture, and a way to actually look at it.
//
// WHY THESE LIVE HERE. Three screens had already grown their own copy of this
// pair — CountedStockReview, HubSneakerCount and AssignCategoriesTab — each with
// its own sizes, its own fallback and its own z-index. This is the fourth
// caller, and a fourth copy is where the drift becomes permanent, so the pair
// is exported from the shared widget module the stock screens already import.
// The three existing copies are deliberately NOT rewritten here: they are
// working surfaces and this is not their change. They are the follow-up.
//
// The thumb stops its own click from reaching whatever it sits inside. Looking
// at a picture is not the same act as choosing the thing in it — a shopper's
// question ("is this the one?") must not commit the operator to a screen.
export function PhotoThumb({ url, product, productId, onOpen, size = 44, alt = "", fallback = "📦" }) {
  // Given a product or id: its primary at list size. Without one: the url, exactly as before.
  const live = product || (productId ? { id: productId, photoUrl: url } : null);
  const full = live ? primaryPhotoUrl(live) || url : url;
  if (full) {
    const Img = live ? PrimaryPhoto : "img";
    const srcProps = live ? { product: live, productId: productId ?? live.id, snapshot: url } : { src: url, loading: "lazy", decoding: "async" };
    return (
      <Img
        {...srcProps} alt={alt}
        onClick={onOpen ? (e) => { e.stopPropagation(); onOpen(full); } : undefined}
        // A dead URL must leave the row's shape alone, so the element is hidden
        // rather than collapsed and the layout does not jump.
        onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
        style={{ width: size, height: size, objectFit: "cover", borderRadius: 10, flexShrink: 0,
                 cursor: onOpen ? "zoom-in" : "default", border: `1px solid ${T.separator}`,
                 background: T.elev3 }}
      />
    );
  }
  return (
    <div aria-hidden="true"
      style={{ width: size, height: size, borderRadius: 10, flexShrink: 0, background: T.elev3,
               display: "flex", alignItems: "center", justifyContent: "center", fontSize: Math.round(size / 2.4) }}>
      {fallback}
    </div>
  );
}

// Full screen, tap anywhere to close. One thumb, no hunt for an ✕ — the person
// looking at this is usually holding the product in the other hand.
export function PhotoLightbox({ url, onClose }) {
  if (!url) return null;
  return (
    <div className="sg-scrim" onClick={onClose} role="dialog" aria-modal="true" aria-label="Product photo"
      style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,.9)",
               display: "flex", alignItems: "center", justifyContent: "center", padding: 18, cursor: "zoom-out" }}>
      <img src={url} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 14 }} />
    </div>
  );
}

export function ProductCard({ photo, photos, product, productId, onPhotoTap, name, badges, sub, right, children }) {
  const src = photo || (photos && photos[0]) || null;
  const live = product || (productId ? { id: productId, photoUrl: src } : null);
  return (
    <div style={{ ...sg.card, marginBottom: 12, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 12px" }}>
        <div
          onClick={onPhotoTap}
          style={{ width: 54, height: 54, borderRadius: R.sm, flexShrink: 0, overflow: "hidden", background: T.elev3, cursor: onPhotoTap ? "zoom-in" : "default" }}
        >
          {live
            ? <PrimaryPhoto product={live} productId={productId ?? live.id} snapshot={src} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            : src && <img src={src} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: T.label, lineHeight: 1.3, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{name}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4, flexWrap: "wrap" }}>
            {badges}
            {sub && <span style={{ fontSize: 11, color: T.label3 }}>{sub}</span>}
          </div>
        </div>
        {right}
      </div>
      {children && <div style={{ padding: "0 12px 12px" }}>{children}</div>}
    </div>
  );
}

// Per-size chip in the Transfer-screen idiom: bordered box, size on top,
// − / qty / + below. `onReject` adds the corner ✕ toggle; a rejected chip dims
// and forces qty 0. `max` caps the stepper; `hint` renders under the stepper
// (e.g. "3 here" availability).
export function SizeStepperChip({ size, qty, max, onChange, rejected, onReject, hint, disabled }) {
  const off = rejected || disabled;
  const btn = {
    width: 26, height: 26, borderRadius: 8, border: `1px solid ${T.cardRim}`,
    background: T.fill2, color: T.label, fontWeight: 800, fontSize: 14,
    cursor: off ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center",
    opacity: off ? 0.35 : 1, fontFamily: FONT,
  };
  return (
    <div style={{
      position: "relative", border: rejected ? `1px solid ${RED}73` : `1px solid ${T.separator}`,
      background: rejected ? T.redSoft : T.fill2,
      borderRadius: 12, padding: "8px 8px 7px", textAlign: "center", opacity: disabled ? 0.5 : 1,
    }}>
      {onReject && (
        <button onClick={onReject} title={rejected ? "Include size" : "Reject size (not found)"}
          style={{ position: "absolute", top: 4, right: 4, width: 18, height: 18, borderRadius: 9, border: "none", cursor: "pointer", background: rejected ? "rgba(255,69,58,.35)" : T.fill, color: rejected ? "#fff" : T.label3, fontSize: 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONT }}>
          ✕
        </button>
      )}
      <div style={{ fontSize: 12.5, fontWeight: 800, color: rejected ? RED : "#fff", marginBottom: 6 }}>{size}</div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 7 }}>
        <button style={btn} onClick={() => !off && onChange(Math.max(0, qty - 1))}>−</button>
        <span style={{ minWidth: 22, fontSize: 15, fontWeight: 800, color: rejected ? RED : qty > 0 ? "#fff" : GRAY }}>{rejected ? 0 : qty}</span>
        <button style={btn} onClick={() => !off && onChange(Math.min(max, qty + 1))}>+</button>
      </div>
      {hint && <div style={{ fontSize: 11, color: T.label3, marginTop: 5 }}>{hint}</div>}
    </div>
  );
}

// Static per-size fact chip (no stepper) for read-only detail screens:
// "M  −3" (negative counts), "L  need 2" (missing sizes), etc.
export function SizeFactChip({ size, value, tone = BLUE_L }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, border: `1px solid ${tone}40`, background: TONE_BG[tone] || "rgba(232,115,10,.08)", borderRadius: 10, padding: "5px 10px", fontSize: 12 }}>
      <span style={{ fontWeight: 800, color: "#fff" }}>{size}</span>
      <span style={{ fontWeight: 700, color: tone }}>{value}</span>
    </span>
  );
}

export const CHIP_GRID = { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 8, marginTop: 4 };
