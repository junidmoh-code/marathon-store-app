// ─── <PrimaryPhoto> — the product's ONE photo, at the size the screen needs ──
// Every list or grid that shows a product picture renders this (or, for a
// screen that only holds a URL string, passes `productId` with it). At list size
// it is a <CardPhoto>: the small file, then what utils/cardPhoto.js falls back to.
//
// size="full" is for a detail or zoom view: the original, never a thumbnail.
// `snapshot` is a URL saved on an order/line when it was written; it is used
// only when there is no live product to read — the live primary wins, so an
// old order shows the product's photo as it is now.
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { CardPhoto } from "./CardPhoto.jsx";
import { FullPhoto } from "./FullPhoto.jsx";

export function PrimaryPhoto({ product, productId = product?.id, snapshot = null, size = "thumb", fallback = null, fade = false, ...img }) {
  if (size !== "full") return <CardPhoto product={product} productId={productId} snapshot={snapshot} fallback={fallback} fade={fade} {...img} />;
  const full = primaryPhotoUrl(product) || (typeof snapshot === "string" && snapshot ? snapshot : null);
  return full ? <FullPhoto src={full} {...img} /> : fallback;
}

export default PrimaryPhoto;
