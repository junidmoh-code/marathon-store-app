// ─── DISPLAY CHECKS — WHO IS STAFF (Junid, 29 Dec 2026) ──────────────────────
// "Every signed-in staff user gets Display Checks, for all the stores." Staff =
// a real (non-anonymous) sign-in with a /users/{uid} record. It never looks at
// the permissions array, destShop or stockRole: many accounts have none.
//
// THE TV LOGIN IS NOT STAFF. The shop TVs share one login (username "tv") whose
// record looks like a person's; it gets nothing from this rule. (The #tv board
// itself is an anonymous session, refused before this is asked.)
// Client mirror: src/config/displayChecks.js isDisplayChecksStaff.
"use strict";

const TV_USERNAMES = new Set(["tv"]);
const lower = (v) => (typeof v === "string" ? v.trim().toLowerCase() : "");

function isTvAccount({ email, userRec }) {
  return TV_USERNAMES.has(lower(userRec && userRec.username)) || TV_USERNAMES.has(lower(email).split("@")[0]);
}

function isStaffAccount({ email, userRec }) {
  if (!userRec || typeof userRec !== "object" || Object.keys(userRec).length === 0) return false;
  return !isTvAccount({ email, userRec });
}

module.exports = { isStaffAccount, isTvAccount };
