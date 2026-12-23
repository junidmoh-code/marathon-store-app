// ─── TWO SMALL WRITES THAT LIVE IN OLD DRAWINGS (P10-moves, S145C-STOCKMOVE) ─
// Neither can be lifted: each sits inside drawing code (an inline onClick; a component per row). The text
// between each "@copy" and "@end" is copied WORD FOR WORD from the old file, as BUILDING.md "Guarded files"
// allows for locked logic (Junid, 23 Dec 2026); src/next/hosts/P10-moves-copies.test.js finds each block
// unchanged in its old file, and scripts/diag/newapp/writes/P10-moves.mjs compares the writes.
//   1. In Transit, "Adjustment booked — close record (admin)": src/components/stock/InTransit.jsx, its inline
//      onClick after the short-received note.
//   2. Central's website-orders strip, Found / Not found / Put back: src/pages/DisplayChecks/WebsiteOrdersStrip.jsx
//      Row (P02-displaychecks may lift that Row later: then this copy moves to its engine and the test says so).
import { useState } from "react";
import { ref, update } from "firebase/database";
import { httpsCallable } from "firebase/functions";
import { database, auth, functions } from "../../firebase";
import { serverNowIso } from "../../utils/serverTime";
import { stampAt } from "../../device/deviceStamp";
import { isOnlineReturn } from "../../pages/DisplayChecks/feedModel";

/** t: the transfer; flash: the In Transit engine's own message (its kind and words as today). */
export async function closeShortRecord(t, flash) {
/*@copy InTransit.jsx*/
                      await update(ref(database), {
                        [`transfers/${t.id}/status`]: "received",
                        [`transfers/${t.id}/resolvedShort`]: true,
                        [`transfers/${t.id}/receivedAt`]: serverNowIso(),
                        [`transfers/${t.id}/receivedBy`]: auth.currentUser?.uid || null,
                        ...stampAt(`transfers/${t.id}`, "close-short"),
                      }).catch(() => flash("err", "Couldn't close the record — retry."));
/*@end*/
}

/*@copy WebsiteOrdersStrip.jsx*/
const completeDisplayCheck = httpsCallable(functions, "completeDisplayCheck");
/*@end*/

/** One row of the strip: the old Row's props, the old Row's state and its one action. */
export function useWebRowEngine({ store, row, central = false, onDone = null }) {
/*@copy WebsiteOrdersStrip.jsx*/
  const [busy, setBusy] = useState(false);
  const [confirmNotFound, setConfirmNotFound] = useState(false);
  const [error, setError] = useState(null);
  const size = row.size && row.size !== "_" ? String(row.size) : null;
  const isReturn = isOnlineReturn(row);

  async function complete(result) {
    setBusy(true); setError(null);
    try {
      await completeDisplayCheck({ store, key: row.key, checkId: row.checkId, result, override: false });
      // Committed — the live feed moves the row out on its own. A list that is not live (Central's) is told to re-read.
      if (onDone) { await onDone(); setBusy(false); }
    } catch (err) {
      setError((err && (err.message || err.code)) || "Couldn't save. Try again.");
      setBusy(false);
    }
  }

/*@end*/
  return { busy, confirmNotFound, setConfirmNotFound, error, size, isReturn, complete, central };
}
