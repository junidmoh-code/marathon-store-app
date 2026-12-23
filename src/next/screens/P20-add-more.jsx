// What products.add still lacked against today's add flow (S145-REDESIGN, P20-add; independent check,
// docs/newapp/P20-add-checklist.md). Drawing only: no read, no write, no rule of its own. Each piece names the
// old file it matches. P20-add.jsx uses them with one-line edits.
import React from "react";
import { GuideOutline } from "../../components/admin/GuidedPhotoCamera.jsx";
import { Photo } from "../kit";

/** C216 (StyleCodeGate "existing"): a card that can be chosen says so — "Tap" until chosen, then "Selected". */
export const PickMark = ({ chosen }) => (
  <span className={chosen ? "nx-t-fn nx-green" : "nx-t-fn nx-l3"} style={{ fontWeight: 700, flex: "none" }} aria-hidden="true">{chosen ? "Selected" : "Tap"}</span>
);

/** C216: today's words for the new-colourway way out (StyleCodeGate: "None of these — it's a new colourway of this code"). */
export const NEW_COLOURWAY = "None of These — It's a New Colourway of This Code";

/** C198 (DuplicateSuggestPanel, resolved): today's action is "ADD STOCK TO IT →". */
export const DUP_ADD_CTA = "Add Stock to It";

/** C200 / C389 (GuidedPhotoStep): before a photo is taken, the tile shows the pose to shoot (GuideOutline), not a camera icon. */
export function PoseThumb({ step, src, size = 56 }) {
  if (src) return <Photo src={src} size={size} />;
  return (
    <span className="nx-ph" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 72 72" width={size} height={size}><GuideOutline step={step} frameW={72} frameH={72} strokeWidth={1.5} /></svg>
    </span>
  );
}

/** C203 (NewProductForm): the photo heading is marked required when a step is required, with today's hint. */
export const photoHeader = (guide) =>
  `Product Photo${guide.steps.some((st) => st.required) ? " · Required" : ""} · ${guide.kind === "footwear" ? "one photo: the shoe with its box" : "optional"}`;

/** C203: under the hubs, today shows the clothing rule AND the missing-hub error together, never one instead of the other. */
export function HubsFooter({ tried, hubsOk, clothing }) {
  const err = tried && !hubsOk;
  if (!err && !clothing) return null;
  return <>{clothing && <span>Clothing cannot be stocked at Hub 1.</span>}{clothing && err && " "}{err && <span className="nx-red">Select at least one hub.</span>}</>;
}

/** C206 (PrintedBarcodeCapture): the typed-number box, with today's example and spoken label. */
export const BARCODE_TYPED = { placeholder: "…or type the number, e.g. 6291106065114", "aria-label": "Printed barcode number from the box" };
