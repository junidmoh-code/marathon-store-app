// P06-track: the one way into Returns (orders.returns), exactly today's. Its home card was taken off on 29 Jul 2026,
// so today only a device whose saved role is "returns" opens it (App.jsx: role === ROLES.RETURNS → guard(ROLES.RETURNS, …)),
// and only while engine/root.jsx keeps that saved role: not hidden for this person, and their permission
// ROLE_TO_PERMISSION.returns. No card: access.js and its test are not touched, and no home row leads here.
import { ROLE_TO_PERMISSION, ROLES } from "../../engine/core";
import { isRoleHidden } from "../../components/hiddenCards";

export const RETURNS_KEY = "orders.returns";

/** savedRole: localStorage "marathon_role" as the app opened (root.jsx reads the same value). app: what useAppEngine() returns. */
export function returnsOpen(savedRole, app) {
  return savedRole === ROLES.RETURNS && !!app?.hasPermission?.(ROLE_TO_PERMISSION[ROLES.RETURNS]) && !isRoleHidden(ROLES.RETURNS, app.permRecord, app.isSuperAdmin);
}

/** canOpen with Returns added when `open`; every other screen answers as before. */
export const withReturns = (canOpen, open) => (key) => (key === RETURNS_KEY ? !!open : canOpen(key));
