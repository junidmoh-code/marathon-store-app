// ─── ENGINE of NetworkSettingsCard.jsx ───
// Moved out of NetworkSettingsCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useNetworkSettingsEngine: the network registry: reads, the switch being confirmed, and every write
import { useState } from "react";
import { ref, update } from "firebase/database";
import { database } from "../../firebase";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";
import { useNetwork } from "../../utils/useNetwork";
import { usePathState } from "../stock/useStock";
import { serverNowMs } from "../../utils/serverTime";
import { seedUpdate, posSwitchState } from "./networkSettingsCore";

/*@lift core1*/

const page = { minHeight: "100vh", background: "#000", color: "#f2f2f7", padding: 16, maxWidth: 760, margin: "0 auto", fontFamily: "-apple-system, system-ui, sans-serif" };/*@end core1*/
/*@lift core2*/
const btn = { background: "#2c2c2e", color: "#f2f2f7", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 14, cursor: "pointer" };/*@end core2*/
/*@lift core3*/

const defaultWrite = (updates) => update(ref(database), updates);/*@end core3*/

export {
  page, btn, defaultWrite,
};

export function useNetworkSettingsEngine({ authUser, products = [], onExit, write = defaultWrite, now = serverNowMs }) {/*@lift useNetworkSettingsEngine*/
  const isOwner = !!authUser && isSuperAdminEmail(authUser.email);
  const { registry, settled, error, raw } = useNetwork(isOwner);
  const stockLocs = usePathState("locations", isOwner);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  // A switch change awaiting confirmation: { id, name, kind: "solve"|"autoRefill", to } or null.
  const [confirmSwitch, setConfirmSwitch] = useState(null);
  // The division whose name is being edited: { section, text } or null.
  const [naming, setNaming] = useState(null);


  if (!isOwner) {
    return (
      <div style={page}>
        <p>This screen is for Junid only.</p>
        <button type="button" style={btn} onClick={onExit}>Back</button>
      </div>
    );
  }

  const send = async (built, done) => {
    if (!built.ok) { setMsg({ bad: true, text: built.error }); return; }
    if (built.nothingToDo) { setMsg({ text: "Already set up." }); return; }
    setBusy(true);
    try {
      await write(built.updates);
      setMsg({ text: done });
    } catch (e) {
      setMsg({ bad: true, text: `Not saved: ${String(e?.message || e)}` });
    } finally {
      setBusy(false);
    }
  };
  const uid = authUser.uid;
  // Offered whenever ANYTHING the rules or the apps need is missing — not only
  // when /network is absent (a live flip made first creates the node without
  // its sections).
  const needsSeed = settled && !error && stockLocs.settled && !stockLocs.error
    && !seedUpdate(raw, stockLocs.value, 0, uid).nothingToDo;

  const pos = posSwitchState(registry, raw);/*@end useNetworkSettingsEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    isOwner, registry, settled, error, raw, stockLocs, busy, setBusy, msg, setMsg, confirmSwitch, setConfirmSwitch, naming, setNaming, send, uid,
    needsSeed, pos,
  };
}
