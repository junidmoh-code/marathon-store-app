// ─── ENGINE of DeviceCodesCard.jsx ───
// Moved out of DeviceCodesCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useDeviceCodesEngine: device codes: the list, making a code, revoking
import { useCallback, useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import { usePermissions } from "../components/PermissionsContext";
import { useNetwork } from "../utils/useNetwork";
import { sectionOf } from "../utils/networkRegistry";
import { sectionName } from "../components/sectionAccess";

/*@lift core1*/

// The section a new code starts on. The code-maker's own device section if it
// has one (MC on a Section 1 tablet makes Section 1 codes), else the section of
// the shop their account is locked to, else Section 2 — which is every device
// there is today, so making a code is the same taps it always was.
export function defaultCodeSection(registry, { deviceSection, destShop } = {}) {
  if (deviceSection === 1 || deviceSection === 2) return deviceSection;
  const shop = destShop ? sectionOf(registry, destShop) : null;
  return shop === 1 || shop === 2 ? shop : 2;
}

const adminCall = httpsCallable(functions, "deviceEnrolmentAdmin");
const defaultCall = async (data) => (await adminCall(data)).data;/*@end core1*/
/*@lift core2*/

function errText(e) {
  return String(e?.message || e || "That did not work.").replace(/^.*?:\s*/, "");
}/*@end core2*/

export {
  adminCall, defaultCall, errText,
};

export function useDeviceCodesEngine({ isOwner, onExit, call = defaultCall }) {/*@lift useDeviceCodesEngine*/
  const [list, setList] = useState({ loading: true, people: [], devices: [], email: null, error: null });
  const [name, setName] = useState("");
  const [kind, setKind] = useState("person");
  const [maker, setMaker] = useState(false);
  // The section is PICKED, never typed, and always sent: the server refuses
  // anything but 1 or 2. null = "not touched yet", which shows the default.
  const { registry } = useNetwork();
  const { permRecord, deviceIdentity } = usePermissions();
  const startSection = defaultCodeSection(registry, { deviceSection: deviceIdentity?.section, destShop: permRecord?.destShop });
  const [pickedSection, setPickedSection] = useState(null);
  const section = pickedSection || startSection;
  const sectionLabel = (n) => (n === 1 || n === 2 ? sectionName(registry, n) : "Both divisions");
  const [busy, setBusy] = useState(null);
  const [made, setMade] = useState(null);
  const [err, setErr] = useState(null);

  const load = useCallback(async () => {
    setList((l) => ({ ...l, loading: true, error: null }));
    try {
      const r = await call({ action: "list" });
      setList({ loading: false, people: r.people || [], devices: r.devices || [], email: r.email || null, error: null });
    } catch (e) {
      setList({ loading: false, people: [], devices: [], email: null, error: errText(e) });
    }
  }, [call]);
  useEffect(() => { load(); }, [load]);

  const create = async (e) => {
    e?.preventDefault?.();
    if (!name.trim() || busy) return;
    setBusy("create"); setErr(null); setMade(null);
    try {
      const r = await call({ action: "createCode", name, kind, canManageCodes: isOwner && kind === "person" && maker, section });
      setMade({ code: r.code, name: r.person?.name || name.trim(), kind, section: r.person?.section || section });
      setName(""); setMaker(false);
      load();
    } catch (e2) {
      setErr(errText(e2));
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (action, id) => {
    if (busy) return;
    setBusy(`${action}:${id}`); setErr(null);
    try {
      await call(action === "device" ? { action: "revokeDevice", deviceId: id } : { action: "revokePerson", personId: id });
      await load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(null);
    }
  };

  const now = Date.now();
  const activeDevices = list.devices.filter((d) => d.status === "active");
  const oldDevices = list.devices.filter((d) => d.status !== "active");/*@end useDeviceCodesEngine*/
  return {
    list, setList, name, setName, kind, setKind, maker, setMaker, registry, permRecord, deviceIdentity, startSection, pickedSection, setPickedSection,
    section, sectionLabel, busy, setBusy, made, setMade, err, setErr, load, create, revoke, now, activeDevices, oldDevices,
  };
}
