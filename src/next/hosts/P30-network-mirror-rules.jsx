// ─── P30-network: THE MIRROR RULES TO PASTE, WORD FOR WORD ──────────────────
// Today's Offline Copies card shows these when the rules are missing. MirrorFleetCard.jsx keeps them in a
// const it does not export, so this is an exact copy (P30-network-mirror.test.jsx finds it, letter for letter,
// in the old file, and checks the two give the same text). Words only: nothing here reads or writes.
import { SUPER_ADMIN_RULE_EXPR } from "../../config/superAdmins";

export const RULE_TEXT = `"mirror_switch": {
  ".read": "auth != null && auth.token.firebase.sign_in_provider != 'anonymous'",
  ".write": "auth != null && ${SUPER_ADMIN_RULE_EXPR}"
},
"mirror_devices": {
  ".read": "auth != null && ${SUPER_ADMIN_RULE_EXPR}",
  "$deviceId": {
    ".write": "auth != null && auth.token.firebase.sign_in_provider != 'anonymous'",
    ".validate": "newData.child('deviceId').val() === $deviceId"
  }
}`;
