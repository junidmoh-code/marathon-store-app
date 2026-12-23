// ─── P23-publish: WHAT TODAY'S ONLINE SHOP SCREENS SHOW THAT THE NEW ONES DID NOT YET (S145-REDESIGN) ───
// Display only. Nothing here reads, writes or decides: every value comes in from the caller, which already
// has it from today's lifted engines. docs/newapp/P23-publish-checklist.md says which line uses which part.
import React from "react";
import { GREEN, RED, AMBER, BLUE_L } from "../../components/stock/ui";
import { fmtDuration } from "../../components/shopify/MediaStrip.engine.jsx";
import { RECONCILE_MAX_APPLY } from "../../components/shopify/publishShared";
import { Row } from "../kit";

// Today's MediaStrip Thumb puts three small words on the picture. Drawn inside the kit Photo (position: relative),
// with the kit's .nx-mtag (next.css) and a corner: --tl, --bl, --br.

/** C323: PRIMARY on the first item, VIDEO (with its length) on a video, NOT ON SHOPIFY on a video Shopify refuses.
 *  line: shopifyLine(item, node) for a video, else null (today's call). Children of the kit Photo. */
export function MediaBadges({ item, index, line }) {
  const video = item?.type === "video";
  return (
    <>
      {index === 0 && <span className="nx-mtag nx-mtag--fit nx-mtag--bl nx-green" data-testid="badge-primary" aria-hidden="true">PRIMARY</span>}
      {video && <span className="nx-mtag nx-mtag--fit nx-mtag--tl" data-testid="badge-video" aria-hidden="true">{`▶ VIDEO${item.durationMs ? ` ${fmtDuration(item.durationMs)}` : ""}`}</span>}
      {line?.tooBig && <span className="nx-mtag nx-mtag--fit nx-mtag--wrap nx-mtag--br nx-amber" data-testid="badge-too-big" aria-hidden="true" title="Not on Shopify">NOT ON SHOPIFY</span>}
    </>
  );
}

// Today's line colour (MediaStrip.engine SHOPIFY_STATE / shopifyLine), as a kit tone.
const TONE = { [GREEN]: "nx-green", [RED]: "nx-red", [AMBER]: "nx-amber", [BLUE_L]: "nx-amber" };
export const toneOf = (color) => TONE[color] || "nx-l2";

/** C323: where the selected item is with Shopify, in today's colour (green on Shopify, red failed, amber refused or on its way). */
export function ShopifyLineRow({ line }) {
  if (!line?.text) return null;
  return <Row title="Shopify" data-testid="shopify-line" sub={<span className={`${toneOf(line.color)} nx-t-h`}>{line.text}</span>} />;
}

/** C329: today's checkbox tooltip. The blocker, or the cap once the batch is full. */
export function tickTitle(selection) {
  if (!selection) return undefined;
  return selection.blocker || (selection.atCap && !selection.selected ? `Selection is capped at ${RECONCILE_MAX_APPLY} per batch` : undefined);
}

/** C324: today's "Shopify admin ↗" sits in the live line only: no link for a product that is not live. */
export function AdminLinkRow({ live, url }) {
  if (!live || !url) return null;
  return <Row title="Shopify Admin" icon="open" chevron data-act="shopify-admin" onClick={() => window.open(url, "_blank", "noreferrer")} />;
}
