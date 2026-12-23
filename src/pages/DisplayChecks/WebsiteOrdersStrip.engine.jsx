// ─── ENGINE of WebsiteOrdersStrip.jsx ───
// Moved out of WebsiteOrdersStrip.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useWebsiteOrderRowEngine: answering one website order line
// useWebsiteOrdersEngine: the website order lines, longest waiting first
import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { getDatabase, ref, get } from "firebase/database";
import { functions } from "../../firebase";
import { FONT } from "./tokens";
import { ONLINE_ORDERS_CONFIG_PATH } from "../../utils/onlineOrders";
import { isOnlineReturn } from "./feedModel";
import { useNowTick } from "../../components/online/WebOrderBadge.jsx";

/*@lift core1*/

export const CENTRAL_HANDOVER_TEXT = "Put it on the morning stock run to Marathon PE";

export const DEFAULT_HANDOVER_TEXT = "Give to Till 2";/*@end core1*/
/*@lift core2*/
const completeDisplayCheck = httpsCallable(functions, "completeDisplayCheck");

/** The handover words, one exact-path read; the default when unset or unreadable. */
export function useHandoverText() {
  const [text, setText] = useState(DEFAULT_HANDOVER_TEXT);
  useEffect(() => {
    let live = true;
    get(ref(getDatabase(), `${ONLINE_ORDERS_CONFIG_PATH}/handoverText`))
      .then((s) => { const v = s.val(); if (live && typeof v === "string" && v.trim()) setText(v.trim()); })
      .catch(() => { /* the default stands */ });
    return () => { live = false; };
  }, []);
  return text;
}

/**
 * A row's headline code and the small words around it. PURE. The poller names a shop's line by its Shopify
 * number (`orderNumber`; three-letter codes belong only to hub order units), so "#1768" is the headline and
 * anything else orderLabel added ("Concrete", "(follow-up)", "(second parcel)") stays small beside it.
 */
export function rowCode(row) {
  const ref = typeof row?.ref === "string" ? row.ref.trim() : "";
  const num = row?.orderNumber == null ? "" : String(row.orderNumber).trim();
  if (num) {
    const code = `#${num}`;
    // orderLabel's spelling holds "#N": what is around it stays small. Any other ref text is kept as the note.
    const note = ref.includes(code) ? ref.replace(code, " ").replace(/\s+/g, " ").trim() : (ref === num ? "" : ref);
    return { code, note };
  }
  // An order pulled in before Shopify numbers: its old three-letter code is the headline, any added words stay small.
  const [code = "—", ...rest] = ref ? ref.split(/\s+/) : [];
  return { code, note: rest.join(" ") };
}/*@end core2*/

export {
  completeDisplayCheck,
};

export function useWebsiteOrderRowEngine({ store, row, handover, now, central = false, onDone = null }) {/*@lift useWebsiteOrderRowEngine*/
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

  const btn = { fontFamily: FONT, fontWeight: 750, borderRadius: 12, cursor: busy ? "default" : "pointer", border: "none" };
  const { code, note } = rowCode(row);/*@end useWebsiteOrderRowEngine*/
  return {
    busy, setBusy, confirmNotFound, setConfirmNotFound, error, setError, size, isReturn, complete, btn, code, note,
  };
}

export function useWebsiteOrdersEngine({ store, rows, central = false, onDone = null }) {/*@lift useWebsiteOrdersEngine*/
  const shopHandover = useHandoverText();
  const now = useNowTick();
  if (!store || !Array.isArray(rows) || rows.length === 0) return null;
  const handover = central ? CENTRAL_HANDOVER_TEXT : shopHandover;
  // Longest-waiting first: the top row is the one to pull now.
  const ordered = [...rows].sort((a, b) => (Number(a.createdAt || a.activatedAt) || 0) - (Number(b.createdAt || b.activatedAt) || 0));/*@end useWebsiteOrdersEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    shopHandover, now, handover, ordered,
  };
}
