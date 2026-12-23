// ─── ENGINE of OnlineOrdersSettingsCard.jsx ───
// Moved out of OnlineOrdersSettingsCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useOnlineOrdersSettingsEngine: the website orders switch, needs attention, escalations and open orders: reads and writes
import { useEffect, useState } from "react";
import { ref, onValue, update, query, orderByChild, equalTo } from "firebase/database";
import { database } from "../../firebase";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";
import { serverNowMs } from "../../utils/serverTime";
import { ONLINE_ORDERS_PATH, ONLINE_ORDERS_CONFIG_PATH } from "../../utils/onlineOrders";
import { escalationRows, overrideUpdates } from "../onlineOrders/escalations";
import { attentionRows, resolveAttentionUpdates, OPEN_STATUSES, openOrderRows, rungByHandUpdates } from "../onlineOrders/attention";

/*@lift core1*/

const page = { minHeight: "100vh", background: "#000", color: "#f2f2f7", padding: 16, maxWidth: 760, margin: "0 auto", fontFamily: "-apple-system, system-ui, sans-serif", boxSizing: "border-box" };/*@end core1*/
/*@lift core2*/
const btn = { background: "#2c2c2e", color: "#f2f2f7", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 14, cursor: "pointer" };/*@end core2*/
/*@lift core3*/

const KIND_WORDS = {
  unresolved: "Not in the Shopify sync",
  no_stock: "No stock anywhere",
  not_found: "Not found on the floor",
  walkin_override: "Sold to a walk-in",
  cancelled_after_pack: "Cancelled after packing",
  fulfil_failed: "Packed, Shopify not updated",
  courier_failed: "Packed, courier not booked",
};

// The switch's one write, the /config/transit shape.
export function switchUpdate(enabled, uid, nowMs) {
  return { [ONLINE_ORDERS_CONFIG_PATH]: { enabled: enabled === true, updatedAt: nowMs, updatedBy: uid || null } };
}

const defaultWrite = (updates) => update(ref(database), updates);

// "21 Oct 14:05", SA time — the device clock never enters.
function saWhen(ms) {
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Johannesburg" });
}/*@end core3*/

export {
  page, btn, KIND_WORDS, defaultWrite, saWhen,
};

export function useOnlineOrdersSettingsEngine({ authUser, onExit, write = defaultWrite, now = serverNowMs }) {/*@lift useOnlineOrdersSettingsEngine*/
  const isOwner = !!authUser && isSuperAdminEmail(authUser.email);
  const [cfg, setCfg] = useState({ settled: false, enabled: false, error: false });
  const [att, setAtt] = useState({ settled: false, rows: [], error: false });
  const [esc, setEsc] = useState({ settled: false, rows: [], error: false });
  const [confirmEsc, setConfirmEsc] = useState(null); // `${key}|${kind}`
  useEffect(() => {
    if (!isOwner) return undefined;
    return onValue(ref(database, "online_escalations"),
      (snap) => setEsc({ settled: true, rows: escalationRows(snap.val()), error: false }),
      () => setEsc({ settled: true, rows: [], error: true }));
  }, [isOwner]);
  const escHatch = async (r, kind) => {
    // One override per line at a time: the other button is locked while it saves.
    if (typeof busy === "string" && busy.startsWith(`${r.key}|`)) return;
    const k = `${r.key}|${kind}`;
    if (confirmEsc !== k) { setConfirmEsc(k); return; }
    setConfirmEsc(null); setBusy(k); setMsg(null);
    try {
      await write(overrideUpdates(r, kind, authUser?.uid, now()));
      setMsg({ text: `${r.ref} line ${r.lineIndex + 1}: ${kind === "unavailable" ? "marked unavailable" : "resolved by hand"} — the Mac mini applies it on its next run.` });
    } catch (e) { setMsg({ bad: true, text: `${r.ref} not saved: ${String(e?.message || e)}` }); }
    setBusy(null);
  };
  const [open, setOpen] = useState({});
  const [releasing, setReleasing] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    if (!isOwner) return undefined;
    return onValue(ref(database, `${ONLINE_ORDERS_CONFIG_PATH}/enabled`),
      (s) => setCfg({ settled: true, enabled: s.val() === true, error: false }),
      () => setCfg({ settled: true, enabled: false, error: true }));
  }, [isOwner]);
  useEffect(() => {
    if (!isOwner) return undefined;
    const q = query(ref(database, ONLINE_ORDERS_PATH), orderByChild("attentionOpen"), equalTo(true));
    return onValue(q,
      (s) => setAtt({ settled: true, rows: attentionRows(s.val()), error: false }),
      () => setAtt({ settled: true, rows: [], error: true }));
  }, [isOwner]);

  // Every open order — one indexed query per open status.
  useEffect(() => {
    if (!isOwner) return undefined;
    const offs = OPEN_STATUSES.map((st) => onValue(
      query(ref(database, ONLINE_ORDERS_PATH), orderByChild("status"), equalTo(st)),
      (s) => setOpen((prev) => ({ ...prev, [st]: s.val() })),
      () => setOpen((prev) => ({ ...prev, [st]: null })),
    ));
    return () => offs.forEach((off) => off());
  }, [isOwner]);

  if (!isOwner) {
    return (
      <div style={page}>
        <p>This screen is for Junid only.</p>
        <button type="button" style={btn} onClick={onExit}>Back</button>
      </div>
    );
  }

  const flip = async () => {
    setBusy("switch"); setMsg(null);
    const to = !cfg.enabled;
    try {
      await write(switchUpdate(to, authUser.uid, now()));
      setMsg({ text: to ? "Online orders ON — hubs and shops now see website picks." : "Online orders OFF — orders still come in and hold stock; staff see nothing." });
    } catch (e) {
      setMsg({ bad: true, text: `Not saved: ${String(e?.message || e)}` });
    }
    setConfirming(false); setBusy(null);
  };

  const resolve = async (r) => {
    const updates = resolveAttentionUpdates(r.orderId, r.order);
    if (!updates) { setMsg({ bad: true, text: `${r.ref}: "${r.kind}" has no resolve here.` }); return; }
    setBusy(r.orderId); setMsg(null);
    try { await write(updates); setMsg({ text: `${r.ref} resolved.` }); }
    catch (e) { setMsg({ bad: true, text: `${r.ref} not saved: ${String(e?.message || e)}` }); }
    setBusy(null);
  };

  const release = async (r) => {
    const updates = rungByHandUpdates(r.orderId, { by: authUser.uid, at: now() });
    if (!updates) return;
    setBusy(r.orderId); setMsg(null);
    try { await write(updates); setMsg({ text: `${r.ref} released — the Mac mini closes its picks and holds on its next run.` }); }
    catch (e) { setMsg({ bad: true, text: `${r.ref} not saved: ${String(e?.message || e)}` }); }
    setReleasing(null); setBusy(null);
  };
  const openRows = openOrderRows(open);/*@end useOnlineOrdersSettingsEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    isOwner, cfg, setCfg, att, setAtt, esc, setEsc, confirmEsc, setConfirmEsc, escHatch, open, setOpen, releasing, setReleasing, confirming,
    setConfirming, busy, setBusy, msg, setMsg, flip, resolve, release, openRows,
  };
}
