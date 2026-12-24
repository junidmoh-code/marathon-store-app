// ─── The pure pieces the server-side "display on arrival" raise shares with the app ──
// Bundled to functions/displayOnArrival/shared.generated.cjs by
// scripts/build-display-auto-shared.mjs. PURE ONLY — nothing here may import
// firebase or react (the bundle check fails if it does).
export { wallWalkOrder, WALL_WALK_STATUS, OPEN_REQUEST_MIRROR_ROOT, REQUEST_LOCK_ROOT, REQUEST_LOCK_MS, requestLockPath, lockHeld } from "./displayRequestCore";
export { isOpenDisplayRequest, requestStoreFor, rowIsOpen, DISPLAY_ROWS_ROOT, rowSegment } from "./displayRowCore";
export { productIsFootwear } from "../../utils/footwearLine";
export { gatedSneakerHubs } from "./availabilityCore";
export { orderPrefixFor, orderCounterPath, nextCounterValue, formatOrderKey } from "../../utils/orderNumbering";
