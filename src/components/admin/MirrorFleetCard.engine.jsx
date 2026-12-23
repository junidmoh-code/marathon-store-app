// ─── ENGINE of MirrorFleetCard.jsx ───
// Moved out of MirrorFleetCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useMirrorFleetEngine: every device's offline copy, the fleet switch, per-device off and quarantine
import { useCallback, useEffect, useState } from "react";
import { getDatabase, ref, get, set, remove, onValue, query, orderByKey, startAt } from "firebase/database";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";
import { DEVICES_ROOT, SAST_OFFSET_MS, sastDate } from "../../offline/deviceHealth";
import { MIRROR_SWITCH_PATH, switchVerdict } from "../../offline/killSwitch";
import { DEVICE_OFF_ROOT, deviceOffPath } from "../../offline/deviceOff";
import { QUARANTINE_NODE, quarantinePath, quarantineRecord, quarantineVerdict } from "../../device/quarantine";
import { DEVICE_REJECTS_NODE, tallyDeviceRejects } from "../../device/deviceRejects";

/*@lift core1*/

// ── REJECTS PER DEVICE (2026-09-25) ──────────────────────────────────────────
// How many times each phone pressed Out of Stock / Reject, from the per-device
// log (src/device/deviceRejects.js). Read ONCE with the device list, as a
// bounded key range — the last REJECT_DAYS SA days, never the whole log: at
// ~130 rejects a day of ~110 bytes each, a week is about 100 KB.
export const REJECT_DAYS = 7;/*@end core1*/
/*@lift core2*/

const MB = (b) => (b >= 1_000_000 ? `${(b / 1_000_000).toFixed(1)} MB` : `${Math.round(b / 1000)} KB`);

// "3 minutes ago" beats a timestamp for the one question this screen answers.
export function ago(at, now = Date.now()) {
  if (!at) return "never";
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 90) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}/*@end core2*/
/*@lift core3*/

// ── NOT HEARD FROM IN A WEEK: NOT IN USE ────────────────────────────────────
// Every browser a person has ever signed in on is its own device here, so an
// old laptop tab or a replaced phone stays on the list for ever. After a week
// of silence a device is greyed into its own list and left out of the totals
// (owner decision, 21 Sep 2026). It comes back the moment it reports again.
export const INACTIVE_MS = 7 * 24 * 3600 * 1000;
export const isInactive = (d, now = Date.now()) => now - (d?.at ?? 0) > INACTIVE_MS;

// "Was this device serving from its own copy when it last reported?" Silence
// is shown on the row; it does not un-count a device that was serving, or
// every tablet would drop out of the total overnight.
export const reportedServing = (d) =>
  !!d && d.switchOn === true && d.complete === true && !d.guard;/*@end core3*/
/*@lift core4*/

// "Is this device's browser throwing its copy away?" — wiped at least once
// TODAY. The count is the device's own at its last report, so it is only
// believed while the last wipe itself falls on today's SAST date: a report
// from before midnight must not paint a device red all the next morning.
// (CodeRabbit, PR #640.)
export const isEvicting = (d, now = Date.now()) =>
  (d?.storage?.wipesToday ?? 0) > 0
  && d.storage.lastWipeAt != null && sastDate(d.storage.lastWipeAt) === sastDate(now);/*@end core4*/
/*@lift core5*/

function rejectWords(r, now) {
  if (!r || !r.total) return { tone: "#8e8e93", text: `No rejects in ${REJECT_DAYS} days` };
  return {
    tone: r.today > 0 ? "#ff453a" : "#ff9f0a",
    text: `Rejects: ${r.today} today · ${r.total} in ${REJECT_DAYS} days · last ${ago(r.lastAt, now)}`,
  };
}/*@end core5*/
/*@lift core6*/

const btn = {
  background: "#2c2c2e", color: "#f2f2f7", border: "none", borderRadius: 8,
  padding: "8px 14px", fontSize: 14, cursor: "pointer",
};/*@end core6*/

export {
  MB, rejectWords, btn,
};

export function useMirrorFleetEngine({ authUser, onExit }) {/*@lift useMirrorFleetEngine*/
  // deviceId -> raw flag value, read with the device list.
  const [offMap, setOffMap] = useState({});
  // deviceId -> { today, total, lastAt, lastUid } over the last REJECT_DAYS.
  const [rejects, setRejects] = useState({ ready: null, byDevice: {} });
  const [offBusy, setOffBusy] = useState(null);
  const [offError, setOffError] = useState(null);
  // ── THE COMPONENT'S OWN GATE ──────────────────────────────────────────────
  // Re-checked here, independently of the route gate that mounted it, on the
  // super-admin list the RTDB rule names (Junid or Jafer). isSuperAdmin compares
  // lowercased and trimmed; Google delivers both addresses lowercase, so the
  // client and the rule admit the same two accounts.
  const isSuperAdmin = isSuperAdminEmail(authUser?.email);

  const [state, setState] = useState({ loading: true, devices: [] });
  const [switchOn, setSwitchOn] = useState(null);
  // "Not answered yet" and "refused" are different things, and showing the
  // paste-the-rule warning during the half-second before the first answer
  // taught whoever opened this screen to ignore it.
  const [denied, setDenied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [flipping, setFlipping] = useState(false);
  const [flipError, setFlipError] = useState(null);
  // Which devices are flagged right now: { [deviceId]: record }.
  const [flags, setFlags] = useState({});
  // null until the first answer; false if it could not be read. The buttons
  // wait for a real answer: before it, a flagged device would offer
  // "Quarantine" with no way to release it. (CodeRabbit, PR #640.)
  const [flagsReady, setFlagsReady] = useState(null);
  const [flagBusy, setFlagBusy] = useState(null);
  // "Evicting" means wiped TODAY, in SAST. A screen left open over midnight
  // re-renders at the boundary so yesterday's red does not linger.
  const [, setDayTick] = useState(0);
  useEffect(() => {
    const next = (() => {
      const t = Date.now() + SAST_OFFSET_MS;
      return (Math.floor(t / 86_400_000) + 1) * 86_400_000 - SAST_OFFSET_MS;
    })();
    const timer = setTimeout(() => setDayTick((n) => n + 1), Math.max(1000, next - Date.now() + 1000));
    return () => clearTimeout(timer);
  });
  const [flagError, setFlagError] = useState(null);
  const now = Date.now();

  const load = useCallback(async () => {
    if (!isSuperAdmin) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const offSnap = await get(ref(getDatabase(), DEVICE_OFF_ROOT));
      // One flat map of deviceId -> flag. It is a handful of bytes even when
      // every device is off, and it is read with the devices rather than
      // subscribed: this screen is about the cost of reading the database.
      setOffMap(offSnap.exists() ? (offSnap.val() || {}) : {});
      const snap = await get(ref(getDatabase(), DEVICES_ROOT));
      const val = snap.exists() ? snap.val() : null;
      const devices = Object.values(val || {})
        .filter((d) => d && typeof d === "object")
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
      setState({ loading: false, devices });
      // Rejects per device — its own try: a log the rules do not let us read
      // yet (the console paste) must not blank the device list.
      try {
        const from = sastDate(Date.now() - (REJECT_DAYS - 1) * 86400000);
        const rs = await get(query(ref(getDatabase(), DEVICE_REJECTS_NODE), orderByKey(), startAt(from)));
        setRejects({ ready: true, byDevice: tallyDeviceRejects(rs.exists() ? rs.val() : null, { today: sastDate() }) });
      } catch (e) {
        console.warn("Mirror Fleet: reject log not readable —", e?.message || e);
        setRejects({ ready: false, byDevice: {} });
      }
    } catch (e) {
      const denied = /permission_denied/i.test(String(e?.message || e));
      setState({ loading: false, devices: [], error: denied ? "denied" : String(e?.message || e) });
    }
  }, [isSuperAdmin]);

  useEffect(() => { load(); }, [load]);

  // The switch, live. Five bytes, and the one thing on this screen that must
  // never be stale — a person about to press a kill button has to be looking
  // at the current state of it.
  useEffect(() => {
    if (!isSuperAdmin) return undefined;
    const unsub = onValue(
      ref(getDatabase(), MIRROR_SWITCH_PATH),
      (snap) => { setDenied(false); setSwitchOn(switchVerdict(snap.exists() ? snap.val() : null)); },
      () => { setDenied(true); setSwitchOn(null); },
    );
    return () => unsub && unsub();
  }, [isSuperAdmin]);

  // ── ONE DEVICE, NOT THE FLEET ─────────────────────────────────────────────
  // Writes /mirror_switch/off/<deviceId>. Setting it stops that handset
  // mirroring within a second, live, with no reload and no deploy; clearing it
  // (a REMOVE, not a `false`) lets it mirror again on the same terms as every
  // other device. Removing rather than writing false keeps the node to the
  // devices that are actually excused, so the list stays readable and the
  // absence of a row means exactly what it says.
  const toggleOff = useCallback(async (deviceId, to) => {
    setOffBusy(deviceId);
    setOffError(null);
    try {
      await set(ref(getDatabase(), deviceOffPath(deviceId)), to ? true : null);
      setOffMap((m) => {
        const next = { ...m };
        if (to) next[deviceId] = true; else delete next[deviceId];
        return next;
      });
    } catch (e) {
      setOffError(`${deviceId}: ${String(e?.message || e)}`);
    }
    setOffBusy(null);
  }, []);

  // The quarantine flags, live — normally an empty node, one small record per
  // flagged device otherwise.
  useEffect(() => {
    if (!isSuperAdmin) return undefined;
    const unsub = onValue(
      ref(getDatabase(), QUARANTINE_NODE),
      (snap) => { setFlags(snap.exists() && snap.val() && typeof snap.val() === "object" ? snap.val() : {}); setFlagsReady(true); },
      () => setFlagsReady(false),
    );
    return () => unsub && unsub();
  }, [isSuperAdmin]);

  // One tap. Only ever ONE device's own path — quarantinePath refuses anything
  // that is not a device id, so this can never write the list itself.
  const setQuarantine = useCallback(async (deviceId, on) => {
    const path = quarantinePath(deviceId);
    if (!path) return;
    setFlagBusy(deviceId);
    setFlagError(null);
    try {
      if (on) await set(ref(getDatabase(), path), quarantineRecord({ by: authUser?.email ?? null }));
      else await remove(ref(getDatabase(), path));
    } catch (e) {
      setFlagError(String(e?.message || e));
    }
    setFlagBusy(null);
  }, [authUser]);

  const flip = useCallback(async (to) => {
    setFlipping(true);
    setFlipError(null);
    try {
      await set(ref(getDatabase(), MIRROR_SWITCH_PATH), to);
      setConfirming(false);
    } catch (e) {
      setFlipError(String(e?.message || e));
    }
    setFlipping(false);
  }, []);

  if (!isSuperAdmin) {
    return (
      <div style={{ padding: 24, color: "#8e8e93", background: "#000", minHeight: "100vh" }}>
        This screen is for the account owner only.
        <div><button onClick={onExit} style={btn}>Back</button></div>
      </div>
    );
  }

  const everyDevice = state.devices || [];
  const devices = everyDevice.filter((d) => !isInactive(d, now));
  const inactive = everyDevice.filter((d) => isInactive(d, now));
  const serving = devices.filter(reportedServing).length;
  const bytes = devices.reduce((n, d) => n + (d.bytesToday || 0), 0);
  const tripped = devices.filter((d) => d.guard);
  const evicting = devices.filter((d) => isEvicting(d, now));
  const isFlagged = (id) => quarantineVerdict(flags?.[id]);
  const known = new Set(everyDevice.map((d) => d.deviceId));
  // Only from a list that was actually read: after a failed read the old
  // flags are stale and must not offer a Release. (CodeRabbit, PR #640.)
  const flaggedUnknown = flagsReady === true
    ? Object.keys(flags || {}).filter((id) => isFlagged(id) && !known.has(id))
    : [];
  const rowProps = (d) => ({
    quarantined: isFlagged(d.deviceId), onQuarantine: flagsReady === true ? setQuarantine : null, qBusy: flagBusy === d.deviceId,
    rejects: rejects.byDevice[d.deviceId] || null, rejectsReady: rejects.ready,
  });/*@end useMirrorFleetEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    offMap, setOffMap, rejects, setRejects, offBusy, setOffBusy, offError, setOffError, isSuperAdmin, state, setState, switchOn, setSwitchOn, denied,
    setDenied, confirming, setConfirming, flipping, setFlipping, flipError, setFlipError, flags, setFlags, flagsReady, setFlagsReady, flagBusy,
    setFlagBusy, setDayTick, flagError, setFlagError, now, load, toggleOff, setQuarantine, flip, everyDevice, devices, inactive, serving, bytes, tripped,
    evicting, isFlagged, known, flaggedUnknown, rowProps,
  };
}
