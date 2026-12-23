// P22-photos-more (S145-REDESIGN, P22): words and small drawings the independent check (docs/newapp/P22-photos-checklist.md)
// found missing on P22's screens, so they say what today's screens say. Drawing only: no read, no write, no call, kit classes only.
import React from "react";

// ── products.photos (AiStudioView, AdminReviewPhotosTab) ──
/** The line under the title: count, then AiStudioView's subtitle for the owner or for a photo_generation holder. */
export const StudioLine = ({ n, owner }) => (
  <div className="nx-t-sub nx-l2">{n} to review · {owner ? "Every AI tool in one place." : "Regenerate product photos. Every image is logged with its cost."}</div>
);
/** The Quality and Engine selects' own hints (their title= today). */
export const QUALITY_HINT = "OpenAI image quality: cost rises with quality; Gemini ignores it.";
export const ENGINE_HINT = "Auto routes Footwear to Gemini, else OpenAI. Force one to compare.";
/** The White bg / House style buttons' hints. */
export const STYLE_HINT = Object.freeze({
  white: "Classic white-background re-shoot.",
  house: "Marathon scene from the Style Kit references: Nano Banana Pro, about $0.14 an image.",
});
export const StyleHint = ({ house }) => <div className="nx-group__f nx-t-fn">{STYLE_HINT[house ? "house" : "white"]}</div>;
/** The ⌗ HOUSE badge with what its title= says today: template and references used. */
export const houseTag = (row) => `House · ${row?.template || "?"} template · ${row?.refsUsed ?? 0} reference${row?.refsUsed === 1 ? "" : "s"}`;

// ── products.photos.replace (PhotoReplacementScreen) ──
export const upNextHeader = (n) => `Up Next · ${n} · Tap Any One`;

// ── products.concrete.all (AllProductsList) ──
export const CONCRETE_SHOW = Object.freeze([["all", "Everything"], ["on", "Concrete-only"], ["off", "Marathon"]]);
export const REMOVE_CONCRETE = "Remove from Concrete";

// ── products.settings.stylekit (StyleKitPanel) ──
/** Under "Label uploads as" (clothing only). */
export const KindsHint = () => <div className="nx-group__f nx-t-fn">Labels only organise this grid. The generator uses all enabled clothing references regardless.</div>;
/** The kit chip's title= today when the kit has no enabled photos. */
export const kitSub = (live, fallback) => (live ? null : `No photos yet: its products use ${fallback}`);
export const putIn = (label) => `Put in ${label}`;

// ── products.settings.styles (HouseStylesPage, ConcretePlates, HouseStylePanel) ──
export const PLATES_INTRO = "The background is never generated: every Concrete photo is the approved plate, unchanged, with only the product changed. "
  + "Clothing hangs on its hanger (one-piece items on PLATE-SINGLE; sets on PLATE-SET, the top on the left hanger and the bottom on the right); "
  + "bags, caps, beanies and accessories stand centred on the plinth of PLATE-BAG with a soft shadow. Every Generate asks Marathon or Concrete.";
/** The model buttons, priced per image as today. */
export const modelOptions = (models, money) => Object.entries(models || {}).map(([k, m]) => [k, `${m.label} · ${money(m.estimateUsd)}/image`]);
export const ORIGINAL_KEPT = "Original (kept)";
export const GENERATED = "Generated";
