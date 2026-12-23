// ─── ENGINE of InTransit.jsx ───
// Moved out of InTransit.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useInTransitEngine: receiving cross-building transfers and the transit switch
// makeCloseShort: Adjustment booked, close record (admin)
import { useMemo, useState } from "react";
import { ref, update, get, child } from "firebase/database";
import { database, auth } from "../../firebase";
import { applyMovement } from "./applyMovement";
import { receiveMovementId } from "./transferDraft";
import { useTransfers, useLocations, useTransitConfig } from "./useStock";
import { labelFor, IN_TRANSIT } from "./locations";
import { decodeSizeKey } from "../../utils/sizeKey";
import { usePermissions } from "../PermissionsContext";
import { serverNowIso } from "../../utils/serverTime";
import { stampAt } from "../../device/deviceStamp";

/*@lift core1*/

// Flatten a doc's nested {pid: {sizeKey: qty}} map into renderable rows. The
// row id (`pid/sizeKey`) is UI-local (edit state keys) — never persisted.
function flatLines(nested) {
  const out = [];
  for (const [pid, bySize] of Object.entries(nested || {})) {
    for (const [sizeKey, qty] of Object.entries(bySize || {})) {
      out.push({ rowId: `${pid}/${sizeKey}`, pid, sizeKey, qty: Number(qty) || 0 });
    }
  }
  return out;
}
const receivedQtyOf = (t, row) => t.received?.[row.pid]?.[row.sizeKey];/*@end core1*/

export {
  flatLines, receivedQtyOf,
};

export function useInTransitEngine({ products = [], registry: registryProp, actorRole: actorRoleProp }) {/*@lift useInTransitEngine*/
  const transfers = useTransfers();
  const registryHook = useLocations();
  const registry = registryProp || registryHook;
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const { permRecord, isSuperAdmin } = usePermissions();
  const actorRole = actorRoleProp || (isSuperAdmin ? "admin" : (permRecord?.stockRole || null));

  const [busyId, setBusyId] = useState(null);
  const [toast, setToast] = useState(null);
  // Pending short-receive edits, keyed per transfer then per row: { tId: { rowId: qty } }.
  const [edits, setEdits] = useState({});

  const flash = (kind, text) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3500); };

  const open = useMemo(
    () => transfers
      .filter((t) => t.status && t.status !== "received")
      .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""))),
    [transfers],
  );

  const setEdit = (tId, rowId, val, max) => {
    const q = Math.max(0, Math.min(Number(val) || 0, max));
    setEdits((e) => ({ ...e, [tId]: { ...(e[tId] || {}), [rowId]: q } }));
  };

  const receive = async (t) => {
    const rows = flatLines(t.lines);
    if (!rows.length) return flash("err", "This transfer has no manifest — ask an admin to check it.");
    setBusyId(t.id);

    const ed = edits[t.id] || {};
    const settled = {};                                  // rowId -> received qty (all passes)
    for (const r of rows) {
      const got = receivedQtyOf(t, r);
      if (got != null) settled[r.rowId] = Number(got) || 0;
    }
    let failed = 0;
    let short = rows.some((r) => settled[r.rowId] != null && settled[r.rowId] < r.qty);

    for (const r of rows) {
      if (settled[r.rowId] != null) continue;            // landed in an earlier pass
      const size = decodeSizeKey(r.sizeKey);             // "_" sentinel passes through untouched
      const want = Math.max(0, Math.min(Number(ed[r.rowId] ?? r.qty), r.qty));

      let ok = true;
      let landedQty = want;
      if (want > 0) {
        const res = await applyMovement({
          type: "transfer_in", productId: r.pid, size, qty: want,
          from: IN_TRANSIT, to: t.to, actorRole,
          transitFrom: t.from,                               // the real origin, for the section wall
          // A person's transfer (the Transfer screen writes reason "manual"):
          // no section wall on its receive (owner, 31 Oct 2026).
          ...(t.reason === "manual" ? { manual: true } : {}),
          movementId: receiveMovementId(t.id, r.pid, size), // deterministic → re-confirm no-ops
          link: { transferId: t.id },
        }).catch(() => ({ ok: false }));
        ok = !!res?.ok;
        // Retry after a crash between movement and mirror: the deterministic id
        // makes this pass a no-op, so the LEDGER's quantity — not today's input
        // box — is what physically landed. Record that, or the doc could claim
        // 5 received where the original (short) receive moved 3.
        if (ok && res.idempotent) {
          try {
            const snap = await get(child(ref(database), `stock_movements/${res.movementId}`));
            const q = Number(snap.val()?.qty);
            if (Number.isFinite(q)) landedQty = q;
          } catch { ok = false; }
        }
      }
      if (ok) {
        // Record the receipt on the doc BEFORE moving on — this is the resume
        // point; if it fails the row stays unsettled and the retry (idempotent
        // movement) repairs it. The rules make each receipt write-once, so two
        // devices racing the same row can't record different quantities.
        try {
          await update(ref(database), {
            [`transfers/${t.id}/received/${r.pid}/${r.sizeKey}`]: landedQty,
            ...stampAt(`transfers/${t.id}`, "receive-line"),
          });
          settled[r.rowId] = landedQty;
          if (landedQty < r.qty) short = true;
        } catch { failed++; }
      } else failed++;
    }

    const allSettled = rows.every((r) => settled[r.rowId] != null);
    const anySettled = Object.keys(settled).length > 0;
    const status = allSettled ? (short ? "discrepancy" : "received")
      : anySettled ? "partially_received" : t.status || "dispatched";

    // The stamp failure must NOT be swallowed: with every line settled the
    // normal Receive button disappears, so a silently-failed stamp would leave
    // the record stuck "dispatched" forever. On failure the card's finalize
    // button (rendered whenever settled lines outrun the status) re-runs this
    // function, which skips the settled lines and just re-stamps.
    let stampOk = true;
    const stamp = { [`transfers/${t.id}/status`]: status, ...stampAt(`transfers/${t.id}`, `receive-${status}`) };
    if (allSettled) {
      stamp[`transfers/${t.id}/receivedAt`] = serverNowIso();
      stamp[`transfers/${t.id}/receivedBy`] = auth.currentUser?.uid || null;
    }
    await update(ref(database), stamp).catch(() => { stampOk = false; });

    setBusyId(null);
    if (failed) flash("err", `${failed} line(s) didn't land — tap Receive again to retry the rest.`);
    else if (!stampOk) flash("err", "Stock landed but the record didn't update — tap Finalize to complete it.");
    else if (status === "discrepancy") flash("ok", "Received short — the missing units stay In Transit until an admin resolves them.");
    else flash("ok", `Received into ${labelFor(t.to, registry)} ✓`);
  };

  const transitCfg = useTransitConfig();
  const transitOn = transitCfg?.enabled !== false;
  const [switching, setSwitching] = useState(false);
  // Rollout kill switch (owner request 2026-07-20): OFF sends cross-building
  // moves back to the instant one-step write while printer/training/display-
  // card work completes. Open transfers below stay receivable either way —
  // the flag gates NEW sends only, so flipping it can never strand stock.
  const flipTransit = async () => {
    if (switching || actorRole !== "admin") return;
    setSwitching(true);
    try {
      await update(ref(database), {
        "config/transit": { enabled: !transitOn, updatedAt: serverNowIso(), updatedBy: auth.currentUser?.uid || null },
      });
      flash("ok", !transitOn ? "Transit ON — cross-building sends now travel in transit" : "Transit OFF — sends move instantly again; open transfers below still need receiving");
    } catch { flash("err", "Couldn't flip the switch — admin only. Retry."); }
    setSwitching(false);
  };/*@end useInTransitEngine*/
  return {
    transfers, registryHook, registry, byId, permRecord, isSuperAdmin, actorRole, busyId, setBusyId, toast, setToast, edits, setEdits, flash, open,
    setEdit, receive, transitCfg, transitOn, switching, setSwitching, flipTransit,
  };
}

export function makeCloseShort({ t, flash }) {
  return /*@lift makeCloseShort*/async () => {
                      // Deliberately labelled as a claim, not a dismissal: the
                      // admin asserts the adjustment is booked. The doc keeps
                      // the received map + this marker as the audit trail.
                      await update(ref(database), {
                        [`transfers/${t.id}/status`]: "received",
                        [`transfers/${t.id}/resolvedShort`]: true,
                        [`transfers/${t.id}/receivedAt`]: serverNowIso(),
                        [`transfers/${t.id}/receivedBy`]: auth.currentUser?.uid || null,
                        ...stampAt(`transfers/${t.id}`, "close-short"),
                      }).catch(() => flash("err", "Couldn't close the record — retry."));
                    }/*@end makeCloseShort*/;
}
