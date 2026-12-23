// ─── ENGINE of ProductNameEditor.jsx ───
// Moved out of ProductNameEditor.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useProductNameEditorEngine: renaming a product, with the duplicate-name check
import { useEffect, useState } from "react";
import { renameProduct, renameRefusal } from "./productSave";

/*@lift core1*/

// The search-identity seed runs before the rename (updateProductName's order).
// It is a database transaction that never settles while the line is down, so
// it gets this long; past it, the save stops with a message and nothing sent.
export const BEFORE_SAVE_LIMIT_MS = 8000;/*@end core1*/

export function useProductNameEditorEngine({ product, allProducts, call, deviceId = null, buildExtras = null, beforeSave = null, beforeSaveLimitMs = BEFORE_SAVE_LIMIT_MS }) {/*@lift useProductNameEditorEngine*/
  const [editing, setEditing] = useState(false);
  // The name as it was when Edit was tapped: what the server compares against.
  const [baseName, setBaseName] = useState(product.name || "");
  const [draft, setDraft] = useState(product.name || "");
  const [status, setStatus] = useState(null); // { kind: "saving"|"saved"|"error", text }
  useEffect(() => { if (!editing) setDraft(product.name || ""); }, [product.name, editing]);

  const trimmed = draft.trim();
  const changed = trimmed !== "" && trimmed !== (product.name || "");
  const blocked = editing && trimmed !== (product.name || "") ? renameRefusal({ product, draft, allProducts }) : null;
  const saving = status?.kind === "saving";
  const canSave = changed && !blocked && !saving;

  const start = () => { setDraft(product.name || ""); setBaseName(product.name || ""); setStatus(null); setEditing(true); };
  const cancel = () => { setDraft(product.name || ""); setStatus(null); setEditing(false); };
  const save = async () => {
    if (!canSave) return;
    // Someone else renamed it while this was open: say so, never overwrite.
    if ((product.name || "") !== baseName) {
      setStatus({ kind: "error", text: `This product was renamed to “${product.name}” while you were editing. Cancel, then edit again.` });
      return;
    }
    setStatus({ kind: "saving", text: "Saving…" });
    if (beforeSave) {
      let timer;
      const outcome = await Promise.race([
        Promise.resolve().then(beforeSave).then(() => "done", () => "done"),   // a failure was always best effort
        new Promise((r) => { timer = setTimeout(() => r("timeout"), beforeSaveLimitMs); }),
      ]);
      clearTimeout(timer);
      if (outcome === "timeout") {
        setStatus({ kind: "error", text: "Could not reach the database, so nothing was renamed. Check the connection and tap Save again." });
        return;
      }
    }
    const extras = buildExtras ? buildExtras(trimmed) : null;
    const res = await renameProduct({
      product, draft, from: baseName, allProducts, extras: extras && Object.keys(extras).length ? extras : null, deviceId, call,
    });
    if (!res.ok) { setStatus({ kind: "error", text: res.message }); return; }
    const open = res.data?.openRefillRequests || 0;
    setStatus({ kind: "saved", text: open
      ? `Saved. ${open} open refill request${open === 1 ? "" : "s"} for this product stay attached (matched by product, not name).`
      : "Saved." });
    setEditing(false);
  };

  const message = blocked || status?.text || null;
  const bad = !!blocked || status?.kind === "error";/*@end useProductNameEditorEngine*/
  return {
    editing, setEditing, baseName, setBaseName, draft, setDraft, status, setStatus, trimmed, changed, blocked, saving, canSave, start, cancel, save,
    message, bad,
  };
}
