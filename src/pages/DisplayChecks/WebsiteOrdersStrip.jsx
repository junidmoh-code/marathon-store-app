// ─── DISPLAY CHECKS — "Website orders" strip ─────────────────────────────────
// Clothing (and perfume) a website order routed to THIS store's floor: pull it
// and hand it to the packer. The rows are the store's own display-check records
// of kind "online_pick" (written by the Mac mini's poller), so the same gate and
// the same server-side locks apply — the verdict goes through the same
// completeDisplayCheck callable the confirm sheet uses (stale-check,
// already-completed, wrong-kind are all refused there).
//
//   Handed over → the order line becomes "handed" (one tap)
//   Not found   → the line becomes "not_found", the order needs attention and
//                 Junid is emailed (two taps — it is not undone by the next tap)
//
//   Put back    → a RETURN row (kind "online_return"): the website customer
//                 swapped the item after it was handed over; it goes back on
//                 the floor. One tap closes it (the order's return record).
//
// UNMISSABLE (Junid, 24 Nov 2026): the strip sits at the top of the screen, red
// and bold, apart from walk-in and refill work, and every row says how long it
// has been waiting. The order's code is each row's headline, large and pink (the one website-code style, shared
// with a hub's order card; Junid, 24 Nov 2026, 21:05), with the wait beside it. The same strip is shown inside Source for the lines that
// reach CENTRAL, the last stop of every chain (`central`): there the buttons
// read Found / Not found and a found piece goes on the next morning stock run.
//
// NO STOCK MOVES HERE. PE or Trophy stock deducts once, at the POS Pack, from
// whichever store the line was routed to. Hidden when there is nothing waiting.
import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { getDatabase, ref, get } from "firebase/database";
import { functions } from "../../firebase";
import { FONT, MONO, INK, PANEL, META } from "./tokens";
import { T, R } from "../../theme/tokens";
import { ONLINE_ORDERS_CONFIG_PATH } from "../../utils/onlineOrders";
import { CheckProperlyBanner } from "./CheckCard";
import { isOnlineReturn } from "./feedModel";
import { PrimaryPhoto } from "../../components/shared/PrimaryPhoto.jsx";
import { WebWaitChip, WebOrderCode, useNowTick } from "../../components/online/WebOrderBadge.jsx";

export const CENTRAL_HANDOVER_TEXT = "Put it on the morning stock run to Marathon PE";

export const DEFAULT_HANDOVER_TEXT = "Give to Till 2";
const RED = T.red;
const GREEN = T.green;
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
}

function Row({ store, row, handover, now, central = false, onDone = null }) {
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

  const btn = { fontFamily: FONT, fontWeight: 700, borderRadius: R.sm, cursor: busy ? "default" : "pointer", border: "none" };
  const { code, note } = rowCode(row);
  return (
    <div data-testid="web-row" style={{ padding: "10px 0", borderTop: `1px solid ${T.separator}` }}>
    {/* The headline spans the whole row, so a long code never wraps or is cut beside the photo and buttons. */}
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
      <WebOrderCode code={code} size={26} />
      {note && <span data-testid="web-code-note" style={{ fontFamily: FONT, fontSize: 12, fontWeight: 700, color: T.label2, whiteSpace: "nowrap" }}>{note}</span>}
      {!isReturn && <WebWaitChip since={row.createdAt || row.activatedAt} now={now} />}
    </div>
    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
      {row.photoUrl
        ? <PrimaryPhoto product={{ id: row.productId, photoUrl: row.photoUrl }} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: R.sm, flex: "0 0 56px", background: T.elev3 }} />
        : <div style={{ width: 56, height: 56, borderRadius: R.sm, background: T.elev3, flex: "0 0 56px" }} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontFamily: FONT, fontSize: 17, fontWeight: 800, color: INK, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.productName || "Item"}</div>
        <div style={{ fontFamily: MONO, fontSize: 13, fontWeight: 700, color: T.label2, marginTop: 3, fontVariantNumeric: "tabular-nums" }}>
          {size ? `SIZE ${size} · ` : ""}QTY {row.qty || 1}
        </div>
        {/* Moved here by the system from another place (Junid, 26 Nov 2026). */}
        {row.movedNote && <div data-testid="web-moved-note" style={{ fontFamily: FONT, display: "inline-block", marginTop: 6, padding: "3px 9px", borderRadius: 8, fontSize: 12, fontWeight: 800, color: T.amberText, background: T.amberSoft, border: "1px solid rgba(251,191,36,.45)" }}>{row.movedNote}</div>}
        {/* Escalation round 2: this shop answered Not found once already. */}
        {row.checkProperly === true && <div role="alert" data-testid="web-check-properly" style={{ marginTop: 6 }}><CheckProperlyBanner /></div>}
        <div style={{ fontFamily: FONT, fontSize: 13, color: isReturn ? GREEN : INK, fontWeight: isReturn ? 700 : 400, marginTop: 4 }} data-testid={isReturn ? "web-return-text" : undefined}>
          {isReturn ? "RETURN TO SHELF — the customer swapped it. Put it back on the floor." : `Pull and ${handover.charAt(0).toLowerCase()}${handover.slice(1)}`}
        </div>
        {error && <div style={{ fontFamily: FONT, fontSize: 12, color: T.redText, marginTop: 4 }}>{error}</div>}
      </div>
      {isReturn ? (
        <button type="button" disabled={busy} onClick={() => complete("put_back")} data-testid="web-put-back"
                style={{ ...btn, background: GREEN, color: T.greenInk, fontSize: 15, padding: "12px 16px", minHeight: 44, flex: "0 0 auto" }}>
          Put back
        </button>
      ) : (
      <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "stretch", flex: "0 0 auto" }}>
        <button type="button" disabled={busy} onClick={() => complete("handed")} data-testid="web-handed"
                style={{ ...btn, background: GREEN, color: T.greenInk, fontSize: 15, padding: "12px 16px", minHeight: 44 }}>
          {central ? "Found" : "Handed over"}
        </button>
        <button type="button" disabled={busy} data-testid="web-notfound"
                onClick={() => (confirmNotFound ? complete("not_found") : setConfirmNotFound(true))}
                style={{ ...btn, background: T.fill, color: confirmNotFound ? T.redText : T.label2, fontSize: 12, padding: "6px 10px", minHeight: 44 }}>
          {confirmNotFound ? "Tap again: not found" : "Not found"}
        </button>
      </div>
      )}
    </div>
    </div>
  );
}

export default function WebsiteOrdersStrip({ store, rows, central = false, onDone = null }) {
  const shopHandover = useHandoverText();
  const now = useNowTick();
  if (!store || !Array.isArray(rows) || rows.length === 0) return null;
  const handover = central ? CENTRAL_HANDOVER_TEXT : shopHandover;
  // Longest-waiting first: the top row is the one to pull now.
  const ordered = [...rows].sort((a, b) => (Number(a.createdAt || a.activatedAt) || 0) - (Number(b.createdAt || b.activatedAt) || 0));
  return (
    <div data-testid="web-strip" style={{ ...PANEL, padding: 0, marginBottom: 16, border: `2px solid ${RED}`, background: `linear-gradient(${T.redSoft}, ${T.redSoft}), ${T.elev1}`, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 16px", background: RED }}>
        <div style={{ ...META, fontSize: 14, fontWeight: 900, color: "#fff", letterSpacing: "0.1em" }}>Website orders</div>
        <span data-testid="web-count" style={{ marginLeft: "auto", background: "#fff", color: RED, fontFamily: MONO, fontWeight: 900, fontSize: 14, borderRadius: 999, padding: "2px 10px" }}>{rows.length}</span>
      </div>
      <div style={{ padding: "2px 16px 8px" }}>
        {ordered.map((r) => <Row key={r.key} store={store} row={r} handover={handover} now={now} central={central} onDone={onDone} />)}
      </div>
    </div>
  );
}
