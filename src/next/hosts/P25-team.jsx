// ─── P25-team HOSTS: today's engines for staff, device codes and order alerts ──
// Each runs only while its screen is open in the tab in front, and only for the
// people today's route lets in, so the same reads happen as today and no more.
import React, { useEffect } from "react";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";
import { useStaffListEngine } from "../../components/UserManagement.engine.jsx";
import { useDeviceCodesEngine } from "../../device/DeviceCodesCard.engine.jsx";
import { usePushAssignmentsEngine } from "../../push/PushAssignmentsCard.engine.jsx";
import { createHost } from "../engine";

// ── BUTTONS THAT WRITE (owner's rule, 23 Dec 22:55): switched off, with "Not tested yet" beside them, until that
// part's same-writes test AND its review have passed. Then its line here becomes true. The made-up test builds turn
// them on with the device value qa.p25.writes = "1" (writes/P25-team.mjs), so the same-writes test can press them.
const TESTED = { team: false, person: false, devices: false, alerts: false };
export function writesOn(part) {
  if (TESTED[part]) return true;
  try { return localStorage.getItem("qa.p25.writes") === "1"; } catch { return false; }
}
export const NOT_TESTED = "Not tested yet";
export const NotTested = () => <span className="nx-t-fn nx-l2" data-testid="not-tested">{NOT_TESTED}</span>;

/** The owner's own check, as UserManagement and PushAssignmentsCard make it before anything is read. */
export const ownerByEmail = (app) => !!app?.authUser && isSuperAdminEmail(app.authUser.email);
/** The route gate of #admin/devices in today's App.jsx. */
export const mayMakeCodes = (app) => !!app && (app.isSuperAdmin || app.deviceIdentity?.canManageCodes === true);

// ── Team: the /users subscription the list and one person share ──
const team = createHost(({ authUser, onExit }) => useStaffListEngine({ authUser, onExit }));
export const useTeam = team.use;
export function TeamHost({ app, onExit }) {
  return ownerByEmail(app) ? <team.Host authUser={app.authUser} onExit={onExit} /> : null;
}

// ── Device codes: the list call, making and revoking. Kept while a new code is on screen or a call is out. ──
const codes = createHost(({ isOwner, onExit, onHeld }) => {
  const v = useDeviceCodesEngine({ isOwner, onExit });
  const held = !!v.made || !!v.busy; useEffect(() => { onHeld(held); }, [held, onHeld]);
  return v;
});
export const useDeviceCodes = codes.use;
export function DeviceCodesHost({ app, onExit, onHeld }) {
  return mayMakeCodes(app) ? <codes.Host isOwner={app.isSuperAdmin} onExit={onExit} onHeld={onHeld} /> : null;
}

// ── Order alerts: the one-shot reads on open, and the assignment write. Kept while a row is saving. ──
const alerts = createHost(({ onExit, onHeld }) => {
  const v = usePushAssignmentsEngine({ onExit });
  const held = Object.values(v.saving || {}).some(Boolean); useEffect(() => { onHeld(held); }, [held, onHeld]);
  return v;
});
export const useOrderAlerts = alerts.use;
export function OrderAlertsHost({ app, onExit, onHeld }) {
  return ownerByEmail(app) ? <alerts.Host onExit={onExit} onHeld={onHeld} /> : null;
}
