// ─── Who may act as the website-order PACKER in a callable (S42-PACKFIX, 7 Dec 2026) ─────────────────────────────
// Callables bypass the database rules, so a callable the Pack depends on must admit EXACTLY the people the
// /online_orders/$orderId .write rule admits — no fewer (Yusuf could not pack anything with reserved units for two
// days: onlineReservePackRelease admitted only the online_orders permission flag, while the packer gets in by the
// TILL, owner decision 23 Oct 2026: "whoever is logged in on Marathon PE Till 2 packs website orders") and no more.
//
// The rule (live, read 7 Dec 2026), condition by condition:
//   - Junid or Jafer, email verified;
//   - users/{uid}/permFlags/online_orders === true;
//   - users/{uid}/posAccess/isActive === true AND pos/device_sessions/{uid} has a string deviceId, `at` within the
//     last 30 minutes, storeId "pe" and tillId "till-2".
// Every read is an exact path (no node scans).

const OWNER_EMAILS = Object.freeze(["gunidmoh@gmail.com", "jafermohammed340@gmail.com"]);
const SESSION_FRESH_MS = 1800000; // the rule's `now - 1800000`
const PACKING_STORE_ID = "pe";
const PACKING_TILL_ID = "till-2";

/** Pure: may this caller pack? `facts` = { permFlag, posActive, session }. */
function mayPackWebOrders(token, facts, nowMs) {
  const tok = token || {};
  if (OWNER_EMAILS.includes(tok.email) && tok.email_verified === true) return true;
  const f = facts || {};
  if (f.permFlag === true) return true;
  const s = f.session;
  return f.posActive === true
    && !!s && typeof s === "object"
    && typeof s.deviceId === "string"
    && typeof s.at === "number" && s.at > nowMs - SESSION_FRESH_MS
    && s.storeId === PACKING_STORE_ID
    && s.tillId === PACKING_TILL_ID;
}

/** Reads the three exact paths the rule reads, then decides. */
async function canPackWebOrders(db, uid, token, nowMs = Date.now()) {
  if (!uid) return false;
  if (mayPackWebOrders(token, {}, nowMs)) return true;
  const [permFlag, posActive, session] = await Promise.all([
    db.ref(`users/${uid}/permFlags/online_orders`).once("value").then((s) => s.val()),
    db.ref(`users/${uid}/posAccess/isActive`).once("value").then((s) => s.val()),
    db.ref(`pos/device_sessions/${uid}`).once("value").then((s) => s.val()),
  ]);
  return mayPackWebOrders(token, { permFlag, posActive, session }, nowMs);
}

module.exports = { mayPackWebOrders, canPackWebOrders, SESSION_FRESH_MS };
