// ─── ENGINE of ProductActions.jsx ───
// Moved out of ProductActions.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useProductActionSheetEngine: deactivate, reactivate, merge and zero one product
import { useCallback, useEffect, useMemo, useState } from "react";
import { get, ref } from "firebase/database";
import { database } from "../../firebase";
import { usePermissions } from "../PermissionsContext";
import { useLocations } from "./useStock";
import { labelFor, allLocationIds } from "./locations";
import { deactivateProduct, reactivateProduct, loadAllStock } from "./hubCleanupStore";
import { applyMovement } from "./applyMovement";
import { isDeactivated } from "../../utils/deactivation";
import { decodeSizeKey } from "../../utils/sizeKey";
import { formatSize } from "../../utils/sizeLabel";

/*@lift core1*/

/** Is this viewer allowed to retire products? Same gate as the Leftovers tab. */
export function useCanRetireProducts() {
  const { permRecord, isSuperAdmin } = usePermissions();
  return isSuperAdmin || permRecord?.stockRole === "admin";
}/*@end core1*/

export function useProductActionSheetEngine({ product, products = [], onChanged, onClose }) {/*@lift useProductActionSheetEngine*/
  const canRetire = useCanRetireProducts();
  const registry = useLocations();
  const [held, setHeld] = useState(null);         // null = still reading
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);         // { tone, text }
  const [confirmZero, setConfirmZero] = useState(false);
  const [merge, setMerge] = useState(false);
  const [mergeStock, setMergeStock] = useState(null);

  const deactivated = isDeactivated(product);
  // A STABLE location list. useLocations() hands back a fresh object on every
  // fire, so memoising on `registry` itself would make `locs` — and therefore
  // the read effect below — new on every render, and the effect would re-read
  // forever. Key on the DIGEST of the ids, exactly as SeatingTab does.
  const locSig = allLocationIds(registry).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const locs = useMemo(() => locSig.split("|").filter(Boolean), [locSig]);

  // PER-PRODUCT reads, one per location — never a whole-node read of /stock.
  const readHeld = useCallback(async () => {
    if (!product?.id || !locs.length) return;
    const rows = await Promise.all(locs.map(async (loc) => {
      const snap = await get(ref(database, `stock/${loc}/${product.id}`)).catch(() => null);
      const cells = (snap && snap.exists() && snap.val()) || null;
      if (!cells) return null;
      const sizes = Object.entries(cells)
        .filter(([k, c]) => k !== "_meta" && c && typeof c === "object" && typeof c.qty === "number" && c.qty > 0)
        .map(([sizeKey, c]) => ({ sizeKey, qty: c.qty }));
      if (!sizes.length) return null;
      return { loc, sizes, qty: sizes.reduce((t, s) => t + s.qty, 0) };
    }));
    setHeld(rows.filter(Boolean).sort((a, b) => b.qty - a.qty));
  }, [product?.id, locs]);

  useEffect(() => { readHeld().catch(() => setHeld([])); }, [readHeld]);

  const totalHeld = (held || []).reduce((t, r) => t + r.qty, 0);

  const doToggle = async () => {
    if (busy || !canRetire) return;
    setBusy(true);
    setNote(null);
    const res = deactivated ? await reactivateProduct(product.id) : await deactivateProduct(product.id);
    setBusy(false);
    if (!res.ok) { setNote({ tone: "err", text: `Could not save: ${res.reason}` }); return; }
    setNote({
      tone: "ok",
      text: deactivated
        ? "Reactivated — it is orderable again."
        : totalHeld > 0
          ? `Deactivated. It still holds ${totalHeld} unit${totalHeld === 1 ? "" : "s"} — zero them below if that is right.`
          : "Deactivated — it is off every ordering list.",
    });
    if (onChanged) onChanged();
  };

  // ZEROING — a SEPARATE deliberate act. One negative adjustment per cell,
  // through applyMovement, each carrying the reason. Never bundled with the
  // flag write, never automatic, and it reports partial failure honestly.
  const doZero = async () => {
    if (busy || !canRetire || !totalHeld) return;
    setBusy(true);
    setNote(null);
    const reason = "Deactivated finished line — cells zeroed deliberately";
    let done = 0;
    const failed = [];
    for (const row of held) {
      for (const cell of row.sizes) {
        const res = await applyMovement({
          type: "adjustment",
          productId: product.id,
          size: decodeSizeKey(cell.sizeKey),
          qty: cell.qty,
          from: row.loc,
          reason,
          actorRole: "admin",
          expect: { qty: cell.qty },   // refuse if the cell moved since we read it
        });
        if (res.ok) done += 1;
        else failed.push(`${labelFor(row.loc, registry)} ${formatSize(decodeSizeKey(cell.sizeKey))}: ${res.reason}`);
      }
    }
    setConfirmZero(false);
    await readHeld().catch(() => {});
    setBusy(false);
    setNote(failed.length
      ? { tone: "err", text: `Zeroed ${done} cell${done === 1 ? "" : "s"}; ${failed.length} refused — ${failed[0]}` }
      : { tone: "ok", text: `Zeroed ${done} cell${done === 1 ? "" : "s"} — every one is a movement in the ledger.` });
    if (onChanged) onChanged();
  };

  const openMerge = async () => {
    setBusy(true);
    // The merge screen wants the network stock picture; it asks for it itself
    // via onEnsureStock, but pre-loading here keeps its first paint complete.
    const loaded = await loadAllStock(locs).catch(() => null);
    setMergeStock(loaded);
    setBusy(false);
    setMerge(true);
  };/*@end useProductActionSheetEngine*/
  return {
    canRetire, registry, held, setHeld, busy, setBusy, note, setNote, confirmZero, setConfirmZero, merge, setMerge, mergeStock, setMergeStock,
    deactivated, locSig, locs, readHeld, totalHeld, doToggle, doZero, openMerge,
  };
}
