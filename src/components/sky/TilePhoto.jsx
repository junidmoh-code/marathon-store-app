// ─── A CARD'S PHOTO ON THE ORDER WALL ────────────────────────────────────────
// <CardPhoto> over a quiet block, both in one cell whose size never depends on
// the photo, so nothing moves when it arrives. The block goes as the photo comes
// in (AP_CSS, by the photo's data-ph). The grid only mounts photos near the
// screen, so a mounted one loads at once.
import { CardPhoto } from "../shared/CardPhoto.jsx";
import { noteFirstScreen, startFirstScreen } from "../../utils/firstScreen";

startFirstScreen();
const first = (e) => noteFirstScreen(e?.currentTarget?.getAttribute?.("src"));

export default function TilePhoto({ p, alt = "", priority = false, fallback = null }) {
  if (!p?.photoUrl) return fallback;
  return (
    <span className="tile">
      <CardPhoto product={p} className="tile__full" alt={alt} priority={priority} eager queue fade fallback={fallback} onLoad={priority ? first : undefined} />
      <span className="tile__shim" aria-hidden="true" />
    </span>
  );
}
