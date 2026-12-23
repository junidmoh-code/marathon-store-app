// ─── P05-layby: what is in a layby parcel, by photo and size (C232) ───────────
// Its own small file so the queue (hub.jsx) can show it without loading the layby screens or the camera.
import React, { useEffect, useState } from "react";
import { fetchLaybyItems, fetchProductPhoto } from "../../components/layby/laybyItems";
import { PrimaryPhoto } from "../../components/shared/PrimaryPhoto.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { Icon } from "../kit";

// ── The parcel's products by photo, for a layby request (C232) ────────────────
// The same two cached reads as the old card's LaybyItemPhotos (laybyItems.js): nothing more is read
// when the queue's row has already read them. Shown from the queue's layby row (hub.jsx).
export function LaybyItems({ pull, productsById, onOpenPhoto }) {
  const id = pull?.saleId || pull?.laybyId; const [list, setList] = useState(null);
  useEffect(() => { let on = true; setList(null); fetchLaybyItems(id).then((x) => on && setList(x)).catch(() => on && setList([])); return () => { on = false; }; }, [id]);
  if (list && !list.length) return null;
  return <span style={{ display: "grid", gap: 10, padding: "6px 0" }} className="nx-live">{list == null ? <span className="nx-skel" style={{ width: 88, height: 88, borderRadius: 12 }} />
    : list.map((it) => <LaybyItem key={it.lineId} item={it} live={(it.productId && productsById?.[it.productId]) || null} onOpenPhoto={onOpenPhoto} />)}</span>;
}
function LaybyItem({ item, live, onOpenPhoto }) {
  const [got, setGot] = useState(null);
  useEffect(() => { if (live || !item.productId) return undefined; let on = true; fetchProductPhoto(item.productId).then((p) => on && setGot(p)).catch(() => {}); return () => { on = false; }; }, [item.productId, live]);
  const product = live || got, full = primaryPhotoUrl(product), open = full && onOpenPhoto ? () => onOpenPhoto([full]) : null;
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }} data-testid="layby-item">
      <button type="button" className="nx-ph" style={{ width: 88, height: 88, borderRadius: 12, background: "var(--m-l1)" }} disabled={!open} onClick={open || undefined} aria-label={open ? `Show ${item.name || "product"} photo full screen` : "No photo"}>
        {product ? <PrimaryPhoto product={product} productId={item.productId} size="thumb" alt="" fallback={<Icon name="shoe" size={38} />} /> : <Icon name="shoe" size={38} />}
      </button>
      <span className="nx-row__t"><span className="nx-t-c1 nx-l2">SIZE</span><b className="nx-t-t2" data-testid="layby-item-size">{item.size || "—"}</b><span className="nx-t-fn nx-l2 nx-clip2">{item.name || "—"}{item.qty > 1 ? ` × ${item.qty}` : ""}</span></span>
    </span>
  );
}
