// What the P21-pricing screens still lacked against today's screens (S145-REDESIGN, P21-pricing; independent check,
// docs/newapp/P21-pricing-checklist.md). Drawing and words only: no read, no write, no rule of its own. Each piece names
// the old file it matches. The screen files use them with one-line edits. Kit classes only, no inline style.
import React, { useRef } from "react";
import { Cover, Group, Photo, Row } from "../kit";

/** A021 (MissingPricesTab undo banner): today names the batch, "(batch <first 20 letters>…)". */
export const batchTag = (b) => (b?.batchId ? ` (batch ${String(b.batchId).slice(0, 20)}…)` : "");

/** A023 (MissingPricesTab expanded photo): the photo large, with the product's name under it, as today. */
export function NamedPhoto({ view, onClose }) {
  const last = useRef(null); if (view) last.current = view;
  const v = last.current;
  return (
    <Cover open={!!view} onClose={onClose} title={v?.name || "Photo"}>
      {v && (
        <>
          <div className="nx-hero"><Photo src={v.url} /></div>
          {v.name && <Group><Row title={v.name} /></Group>}
        </>
      )}
    </Cover>
  );
}

/** C211 (SpecialsTab intro): today's full words, the till price and "into Central or a hub" included. */
export const SPECIALS_ABOUT = "A special changes the shelf price the till charges; the normal price is parked and comes back exactly when you end it. A special ends by itself, back at the normal price, the moment new stock of it is received from a supplier into Central or a hub. Otherwise end it here: the planned end date is a reminder only.";

/** C186 (AssignCategoriesTab): the hint today shows while nothing is ticked. */
export const ASSIGN_HINT = "Filter to a group, select all, assign in one step.";

/** C186 (AssignCategoriesTab): with no categories in the registry, today says what to run. */
export const NO_REGISTRY = "No categories in the registry. Run scripts/seed-product-taxonomy.mjs.";

/** C222 (TaxonomyTab RunCard): today shows the run's key beside its name, then the count. */
export const runHeader = (run, runKey) => `${run.label || runKey}${run.label && run.label !== runKey ? ` (${runKey})` : ""} · ${run.sizes.length} sizes`;
