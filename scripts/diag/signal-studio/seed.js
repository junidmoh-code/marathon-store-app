// MADE-UP DATA for the redesign QA build and its screenshots. No real customer, phone, PIN or staff member.
import { JUNID_EMAIL } from "../../../src/config/superAdmins.js";
export const PROFILES = {
  super: { uid: "qa-super", email: JUNID_EMAIL, displayName: "Owner" },
  assistant: { uid: "qa-assistant", email: "thandi@example.invalid" },
  warehouse: { uid: "qa-warehouse", email: "sipho@example.invalid" },
  tv: { uid: "qa-tv", email: null, anonymous: true },
  none: null,
};
export const CALLABLES = {};
export function buildSeed() {
  return {
    users: {
      "qa-super": { displayName: "Owner", stockRole: "admin", permissions: [] },
      "qa-assistant": { displayName: "Thandi", destShop: "marathon-pe", permissions: ["store_assistant", "place_orders"] },
      "qa-warehouse": { displayName: "Sipho", stockRole: "warehouse", permissions: ["warehouse", "source"] },
    },
    products: {}, orders: {},
  };
}
