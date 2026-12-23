// ─── ENGINE: one clothing refill, size by size: the amounts, the sizes refused, and Send ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState } from "react";
import { orderCardKey } from "../push/deepLink";
import {
  productPhotos, noteCrSend,
} from "./core";

export function useCRFulfillEngine({ batch, hubCells, hubLabel, canFulfil, onFulfill, onViewPhoto, products, fmtTime, open, onToggle, focusOrderKey = null }) {/*@lift useCRFulfillEngine*/
  const [qtys, setQtys]       = useState({});   // { orderId: qty } (only for touched lines)
  const [touched, setTouched] = useState({});   // { orderId: true }
  const [rejects, setRejects] = useState({});   // { orderId: true }
  const [busy, setBusy]       = useState(false);
  const [msg, setMsg]         = useState(null);

  const availAt = (size) => Number(hubCells?.[batch.productId]?.[size]?.qty) || 0;
  const pending  = batch.items.filter(it => !it.status);
  const resolved = batch.items.filter(it => it.status);

  // The stepper defaults to what the hub has COUNTED for this size, but the + button /
  // input can be raised all the way to the full requested qty — the counted stock is
  // NOT a hard cap. If they send more than is counted, fulfillCRBatch silently books
  // the overage as an uncounted add to the shop (received, no deduction). The warehouse
  // UI shows nothing about this — it just looks like a normal send.
  // Without a stock role, fulfil qtys are forced to 0 — reject stays available.
  // A line whose split is LOCKED (a prior partial attempt is being finished) defaults to
  // its locked total so Send stays enabled and re-tapping completes exactly that plan —
  // fulfillCRBatch ignores the entered qty for a locked line anyway.
  const lockedTotal = (it) => (it.planGen === it.gen && it.planCountedQty != null) ? (it.planCountedQty + it.planUncountedQty) : null;
  const defaultQ = (it) => lockedTotal(it) ?? Math.min(it.qty, availAt(it.size));   // pre-fill = counted here (or locked total)
  const capOf    = (it) => lockedTotal(it) ?? it.qty;                               // they can send up to the full request
  const displayQ = (it) => (!canFulfil || rejects[it.orderId]) ? 0 : (touched[it.orderId] ? Math.min(qtys[it.orderId] || 0, capOf(it)) : defaultQ(it));
  const setQ = (orderId, v, max) => { setTouched(t => ({ ...t, [orderId]: true })); setQtys(q => ({ ...q, [orderId]: Math.max(0, Math.min(max, Math.floor(Number(v) || 0))) })); };
  const toggleReject = (orderId) => setRejects(r => { const n = { ...r }; if (n[orderId]) delete n[orderId]; else n[orderId] = true; return n; });

  const product = (products || []).find(p => p.id === batch.productId);
  const photos = product ? productPhotos(product) : (batch.productPhotoUrl ? [batch.productPhotoUrl] : []);
  const hasPhotos = onViewPhoto && photos.length > 0;

  const totalSend   = pending.reduce((s, it) => s + displayQ(it), 0);
  const totalReject = pending.filter(it => rejects[it.orderId]).length;
  const canSend = !busy && (totalSend > 0 || totalReject > 0);

  const send = async () => {
    if (!canSend) return;
    setBusy(true); setMsg(null);
    noteCrSend(+1);
    try {
      const plan = { qtys: {}, rejects };
      pending.forEach(it => { plan.qtys[it.orderId] = displayQ(it); });
      const res = await onFulfill(batch, plan);
      if (res?.errors?.length) setMsg(`${res.ok} done · ${res.fail} failed — ${res.errors.join("; ")}`);
      else { setTouched({}); setRejects({}); setQtys({}); }
    } catch (e) {
      setMsg("Send failed — check your connection and try again.");
      console.warn("CR send failed:", e);
    } finally {
      noteCrSend(-1);
      setBusy(false);
    }
  };

  // A CR card is a whole request, so it stands for SEVERAL orders. The push
  // focus marker names one of them; `data-order-card` therefore carries every
  // line's key and the lookup matches one of the list (src/push/useFocusOrder).
  // Without this a shop refill or an engine leg — most of what this feature
  // notifies about — would deep-link to the tab and ring nothing.
  const focusKeys = (batch.items || []).map((it) => orderCardKey(it.orderId, it.createdAt)).join(" ");
  const focusedHere = !!focusOrderKey && (batch.items || [])
    .some((it) => orderCardKey(it.orderId, it.createdAt) === focusOrderKey);/*@end useCRFulfillEngine*/
  return {
    qtys, setQtys, touched, setTouched, rejects, setRejects, busy, setBusy, msg, setMsg, availAt, pending, resolved, lockedTotal, defaultQ, capOf,
    displayQ, setQ, toggleReject, product, photos, hasPhotos, totalSend, totalReject, canSend, send, focusKeys, focusedHere,
  };
}
