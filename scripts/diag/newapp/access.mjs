// ─── WHO MAY OPEN WHAT: THE OLD HOME AGAINST THE NEW APP (S145-REDESIGN) ─────
// node scripts/diag/newapp/access.mjs     (exits 1 on any difference; prints who and what)
// The people below are made up. access.test.jsx signs each one in through the REAL
// AuthGate and useAppEngine, asks the REAL old home (useHomeEngine and its three cards)
// what it shows and what still opens when pressed, and compares that with accessFor().
// Nothing about who may see what is written here: only who the people are.
import { spawnSync } from "node:child_process"; import { fileURLToPath } from "node:url";
import { ALL_PERMISSIONS, ROLE_DEFAULT_PERMS, permFlagsFor } from "../../../src/components/permissionCatalog.js";
import { JUNID_EMAIL } from "../../../src/config/superAdmins.js";

let n = 0;
/** One made-up account: /users record, stock-hold delegate or not, sign-in claims. */
const person = (name, rec = {}, more = {}) => {
  const uid = `qa-acc-${++n}`; const permissions = rec?.permissions || [];
  return { name, uid, email: `${uid}@example.invalid`, claims: {}, delegate: false, ...more,
    record: { username: uid, displayName: name, permissions, permFlags: permFlagsFor(permissions), ...rec } };
};
/** The stock role UserManagement puts beside each preset (ROLE_STOCK_ROLE there). */
const PRESET_STOCK_ROLE = { admin: "admin", warehouse: "warehouse", store_assistant: null };
const ALL = ALL_PERMISSIONS.map((p) => p.key);

export function people(cardKeys) {
  const everything = { permissions: ALL, stockRole: "admin", cardSlipTills: { "marathon-pe": { "till-1": true } } };
  return [
    person("owner", { permissions: [], stockRole: "admin" }, { email: JUNID_EMAIL }),
    person("owner with no record", null, { email: JUNID_EMAIL, record: null }),
    person("owner with hidden cards", { hiddenCards: ["stock", "returns", "attention"] }, { email: JUNID_EMAIL }),
    ...Object.entries(ROLE_DEFAULT_PERMS).map(([k, permissions]) => person(`preset ${k}`, { role: k, permissions, stockRole: PRESET_STOCK_ROLE[k] })),
    ...Object.entries(ROLE_DEFAULT_PERMS).map(([k, permissions]) => person(`preset ${k}, no stock role`, { role: k, permissions })),
    person("no permissions at all"),
    person("signed in, no record", null, { record: null }),
    ...ALL.map((k) => person(`only ${k}`, { permissions: [k] })),
    person("only user_management", { permissions: ["user_management"] }),
    person("only display_manager", { permissions: ["display_manager"], destShop: "marathon-pe" }),
    ...["admin", "warehouse", "store", "pos"].map((stockRole) => person(`only stock role ${stockRole}`, { stockRole })),
    ...["marathon-pe", "trophy", "marathon-pine", "concrete"].map((destShop) => person(`assistant pinned to ${destShop}`, { permissions: ROLE_DEFAULT_PERMS.store_assistant, destShop })),
    person("display checks, pinned to Concrete", { permissions: ["display_checks"], destShop: "concrete" }),
    person("warehouse, section 1 only", { permissions: ROLE_DEFAULT_PERMS.warehouse, stockRole: "warehouse", sections: { 1: true } }),
    person("engine_policy in the list but not in permFlags", { permissions: ["engine_policy"], permFlags: null }),
    person("engine_policy in permFlags only", { permissions: [], permFlags: { engine_policy: true } }),
    person("a till's card slip", { cardSlipTills: { "marathon-pe": { "till-1": true } } }),
    person("a till's card slip switched off", { cardSlipTills: { "marathon-pe": { "till-1": false } } }),
    person("named shipment delegate", {}, { delegate: true }),
    person("device that may make codes", { deviceCodeRequired: true, deviceGate: { "qa-dev": "qa-eid" } }, { claims: { deviceId: "qa-dev", eid: "qa-eid", personId: "qa-p", personName: "QA", dmgr: true } }),
    person("everything", everything, { delegate: true }),
    // Every card, hidden one at a time, for someone who has them all.
    ...cardKeys.map((k) => person(`everything, hides ${k}`, { ...everything, hiddenCards: [k] }, { delegate: true })),
    // Three old screens are closed by the name of the screen, not of the card.
    ...["hub_sneaker_count", "customers_db", "broadcast_groups"].map((k) => person(`everything, hides ${k}`, { ...everything, hiddenCards: [k] }, { delegate: true })),
    person("hidden cards kept as an object", { ...everything, hiddenCards: { 0: "attention", 2: "stock" } }, { delegate: true }),
  ];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = spawnSync("npx", ["vitest", "run", "--pool=forks", "--poolOptions.forks.maxForks=1", "--poolOptions.forks.minForks=1", "scripts/diag/newapp/access.test.jsx"], { stdio: "inherit", cwd: fileURLToPath(new URL("../../../", import.meta.url)) });
  process.exit(r.status ?? 1);
}
