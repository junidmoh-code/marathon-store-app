// ─── SENT DIVISION DISPLAYS — the writer (S70) ───────────────────────────────
// displayMarkerCore.js says why this record exists: a division "Display refill"
// send has no shop to write a slot for, so the size the warehouse picked is
// recorded here, per division and product, for the assistant view's marker.
// Marker-only and best-effort: a failed write costs a glyph, never the send.
// The wall walk's "On the wall" registration supersedes it (the reader skips an
// entry once a shop of the division holds a live slot for the product).
import { ref, update, runTransaction } from "firebase/database";
import { database } from "../../firebase";
import { stockSizeKey } from "../../utils/sizeKey";
import { displaySentPath } from "./displayMarkerCore";

export function displaySentEntry({ productId, productName = "", size, bookedHub = null, orderId = null, at }) {
  const raw = String(size ?? "").trim();
  const sizeKey = stockSizeKey(raw);
  if (!productId || !raw || sizeKey === "_" || !at) return null;
  return { productId, productName: productName || "", size: raw, sizeKey, bookedHub: bookedHub || null, orderId: orderId ?? null, at };
}

export async function recordDivisionSend({ division, ...rest }) {
  const path = displaySentPath(division, rest.productId);
  const entry = displaySentEntry(rest);
  if (!path || !entry) return { ok: false };
  await update(ref(database), { [path]: entry });
  return { ok: true };
}

/** Undo of a send: the pair never left, so its marker goes. */
export async function clearDivisionSend({ division, productId, orderId = null }) {
  const path = displaySentPath(division, productId);
  if (!path) return { ok: false };
  // Only the send this order made — a later send for the same product keeps
  // its entry. One transaction, so a send landing mid-undo is never removed.
  await runTransaction(ref(database, path), (cur) => {
    if (!cur || (orderId != null && String(cur.orderId) !== String(orderId))) return undefined;
    return null;
  });
  return { ok: true };
}
