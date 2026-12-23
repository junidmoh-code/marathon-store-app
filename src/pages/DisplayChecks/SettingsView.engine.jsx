// ─── ENGINE of SettingsView.jsx ───
// Moved out of SettingsView.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useDisplayCheckSettingsEngine: a shop's switch, check engine settings and roster
import { useEffect, useState } from "react";
import { ref, get, set } from "firebase/database";
import { database } from "../../firebase";
import { displayCheckSwitchOf, noteDisplayCheckSwitches } from "../../config/displayChecks";

/*@lift core1*/

const DEFAULTS = { wakeDelayMinutes: 20, repeatWindowMinutes: 30, closeTime: "18:00" };
const DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];/*@end core1*/

export {
  DEFAULTS, DAYS,
};

export function useDisplayCheckSettingsEngine({ store, wide, active, isSuper = false }) {/*@lift useDisplayCheckSettingsEngine*/
  // THE STORE'S SWITCH (owner only): /displayChecks_settings/{store}/enabled
  // and /scope. Read with the rest of the settings; written one field each.
  const [sw, setSw] = useState({ enabled: null, scope: "clothing" });
  const [swMsg, setSwMsg] = useState(null);
  const [savingSw, setSavingSw] = useState(false);
  const [cfg, setCfg] = useState(DEFAULTS);
  const [roster, setRoster] = useState({ locked: false, days: {} });
  const [staff, setStaff] = useState([]);
  const [staffError, setStaffError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingRoster, setSavingRoster] = useState(false);
  const [msg, setMsg] = useState(null);
  const [rosterMsg, setRosterMsg] = useState(null);

  useEffect(() => {
    // The view stays mounted-but-hidden in the module; only read when it's the
    // active tab, so managers don't pay 3 reads (incl. the whole /users node) on
    // every module open they never visit Settings.
    if (!store || active === false) return;
    let alive = true;
    setLoaded(false);
    Promise.all([
      get(ref(database, `displayChecks_settings/${store}/config`)).then((s) => s.val()).catch(() => null),
      get(ref(database, `displayChecks_settings/${store}/roster`)).then((s) => s.val()).catch(() => null),
      get(ref(database, "users")).then((s) => ({ ok: true, val: s.val() })).catch(() => ({ ok: false, val: null })),
      get(ref(database, `displayChecks_settings/${store}/enabled`)).then((s) => s.val()).catch(() => null),
      get(ref(database, `displayChecks_settings/${store}/scope`)).then((s) => s.val()).catch(() => null),
    ]).then(([c, r, usersRes, en, sc]) => {
      if (!alive) return;
      setSw(displayCheckSwitchOf(store, { [store]: { enabled: en, scope: sc } }));
      setCfg({ ...DEFAULTS, ...(c || {}) });
      setRoster({ locked: !!r?.locked, days: r?.days || {} });
      // The store's own people — destShop === store — are the assignable staff.
      if (usersRes.ok) {
        const list = Object.entries(usersRes.val || {})
          .filter(([, u]) => u && u.destShop === store)
          .map(([uid, u]) => ({ uid, name: u.displayName || u.username || uid }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setStaff(list); setStaffError(false);
      } else { setStaff([]); setStaffError(true); }
      setLoaded(true);
    });
    return () => { alive = false; };
  }, [store, active]);

  const saveConfig = async () => {
    setSaving(true); setMsg(null);
    const payload = {
      wakeDelayMinutes: Math.max(0, Math.round(Number(cfg.wakeDelayMinutes) || 0)),
      repeatWindowMinutes: Math.max(0, Math.round(Number(cfg.repeatWindowMinutes) || 0)),
      closeTime: /^\d{2}:\d{2}$/.test(cfg.closeTime) ? cfg.closeTime : DEFAULTS.closeTime,
    };
    try {
      await set(ref(database, `displayChecks_settings/${store}/config`), payload);
      setMsg({ ok: true, text: "Saved. The engine picks this up on its next run." });
      setCfg((c) => ({ ...c, ...payload }));
    } catch (e) {
      setMsg({ ok: false, text: /permission/i.test(e?.message || "") ? "Permission denied — sign in as super-admin." : `Could not save: ${e?.message || "error"}` });
    } finally { setSaving(false); }
  };

  const setDay = (dayKey, uid) => {
    setRoster((r) => {
      const days = { ...r.days };
      if (!uid) delete days[dayKey];
      else { const s = staff.find((x) => x.uid === uid); days[dayKey] = { uid, name: s?.name || uid }; }
      return { ...r, days };
    });
  };

  const saveRoster = async () => {
    setSavingRoster(true); setRosterMsg(null);
    try {
      await set(ref(database, `displayChecks_settings/${store}/roster`), { locked: !!roster.locked, days: roster.days || {} });
      setRosterMsg({ ok: true, text: "Roster saved." });
    } catch (e) {
      setRosterMsg({ ok: false, text: /permission/i.test(e?.message || "") ? "Permission denied — sign in as super-admin." : `Could not save: ${e?.message || "error"}` });
    } finally { setSavingRoster(false); }
  };

  const saveSwitch = async (next) => {
    setSavingSw(true); setSwMsg(null);
    try {
      await Promise.all([
        set(ref(database, `displayChecks_settings/${store}/enabled`), next.enabled === true),
        set(ref(database, `displayChecks_settings/${store}/scope`), next.scope),
      ]);
      const saved = { enabled: next.enabled === true, scope: next.scope };
      setSw(saved);
      noteDisplayCheckSwitches({ [store]: saved });
      setSwMsg({ ok: true, text: "Saved. Sales pick this up within a minute." });
    } catch (e) {
      setSwMsg({ ok: false, text: /permission/i.test(e?.message || "") ? "Permission denied — sign in as super-admin." : `Could not save: ${e?.message || "error"}` });
    } finally { setSavingSw(false); }
  };/*@end useDisplayCheckSettingsEngine*/
  return {
    sw, setSw, swMsg, setSwMsg, savingSw, setSavingSw, cfg, setCfg, roster, setRoster, staff, setStaff, staffError, setStaffError, loaded, setLoaded,
    saving, setSaving, savingRoster, setSavingRoster, msg, setMsg, rosterMsg, setRosterMsg, saveConfig, setDay, saveRoster, saveSwitch,
  };
}
