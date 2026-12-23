// ─── ENGINE of UserManagement.jsx ───
// Moved out of UserManagement.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useStaffListEngine: the staff list: its one subscription to /users, and the owner's own stock role
// useStaffDetailEngine: one person: name, quick setup, permissions, stock, shop, division, PIN and delete
// useResetPinEngine: a new PIN for one person
// useAddStaffEngine: a new staff account
import { useState, useEffect, useRef, useMemo } from "react";
import { ref, update } from "firebase/database";
import { subscribeLivePath } from "../utils/sharedLiveRead";
import { httpsCallable } from "firebase/functions";
import { database, functions } from "../firebase";
import { STOCK_PERM_KEYS, ROLE_DEFAULT_PERMS, permFlagsFor } from "./permissionCatalog";
import { useNetwork } from "../utils/useNetwork";
import { sectionChoiceOf, sectionPatch } from "./sectionAccess";

/*@lift core1*/

// Permission catalog + derivations (PERMISSION_GROUPS / ALL_PERMISSIONS /
// STOCK_PERM_KEYS) and ROLE_DEFAULT_PERMS live in ./permissionCatalog — pure data
// so the grant-shape invariants are unit-testable without this component's
// firebase deps (see permissionCatalog.test.js).

const ROLES = [
  { key: "admin",           label: "Admin" },
  { key: "store_assistant", label: "Store Asst" },
  { key: "warehouse",       label: "Warehouse" },
];

// Quick-setup shortcuts. These grant NOTHING on their own — tapping one just
// fills the toggles + stock work below with a typical set for that job. Ordered
// simplest → broadest.
const PRESETS = [
  { key: "store_assistant", label: "Store Asst" },
  { key: "warehouse",       label: "Warehouse" },
  { key: "admin",           label: "Admin" },
];

// Stock work (/users/{uid}/stockRole) — gates inventory WRITES in the RTDB rules.
// This is a SINGLE choice (pick one), because the database stores one value and
// the capabilities overlap in a way that doesn't split into independent flags
// (e.g. there's no "receive + sell but not transfer" level). So it's shown as a
// radio list — the honest visual grammar: toggles for independent on/off grants,
// radios for pick-one. "Admin" writes as stockRole:"admin" but reads as "Full".
// "None" clears the field (no stock-write access).
const STOCK_WORK = [
  { key: "",          label: "None",      desc: "Can’t change stock" },
  { key: "store",     label: "Store",     desc: "Transfers & till sales" },
  { key: "warehouse", label: "Warehouse", desc: "Receiving & transfers" },
  { key: "pos",       label: "POS",       desc: "Till sales only" },
  { key: "admin",     label: "Full",      desc: "Everything, incl. count fixes" },
];

// ROLE_DEFAULT_PERMS (role presets / Add-Staff defaults) lives in ./permissionCatalog.
// stockRole applied alongside each role preset ("" = none).
const ROLE_STOCK_ROLE = {
  admin:           "admin",
  warehouse:       "warehouse",
  store_assistant: "",
};
// When a stock permission is switched on and the user has no stockRole yet,
// pick one from their role so the grant actually works. Falls back to warehouse
// (the least-privileged role that can both receive and transfer).
function stockRoleForRole(role) {
  return ROLE_STOCK_ROLE[role] || "warehouse";
}
function haptic(ms = 8) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(ms);
}

// ─── Cloud Function refs (region = europe-west1 via firebase.js `functions`) ─
const createStaffUserFn   = httpsCallable(functions, "createStaffUser");
const deleteStaffUserFn   = httpsCallable(functions, "deleteStaffUser");
const updateStaffPasswordFn = httpsCallable(functions, "updateStaffPassword");

// ─── Hash routing helpers ────────────────────────────────────────────────────
function parseHash() {
  const h = typeof window === "undefined" ? "" : window.location.hash;
  if (h === "#admin/users" || h === "#admin/users/") return { view: "list", uid: null };
  const m = h.match(/^#admin\/users\/(.+)$/);
  if (m) return { view: "detail", uid: decodeURIComponent(m[1]) };
  return null;
}/*@end core1*/
/*@lift core2*/

function friendlyError(err) {
  // Firebase callable errors look like { code: "functions/invalid-argument", message: "...", details: {...} }
  const raw = err?.code || "";
  const msg = err?.message || String(err);
  if (raw.includes("already-exists"))    return msg;
  if (raw.includes("invalid-argument"))  return msg;
  if (raw.includes("failed-precondition")) return msg;
  if (raw.includes("permission-denied")) return "Not authorized.";
  if (raw.includes("not-found"))         return "User not found.";
  return msg || "Something went wrong. Try again.";
}/*@end core2*/
/*@lift core3*/

// Unordered string-array equality (permissions lists).
function sameStringSet(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

// Optimistic field with an in-flight GUARD. Problem it solves: a Firebase
// snapshot rebuilds the whole `user` object, so an unrelated field changing
// (e.g. another admin edits destShop) hands us a fresh `permissions` array with
// the OLD contents while our own toggle write is still in flight — the naive
// "sync local from prop on every change" would momentarily revert the toggle
// (a visible flicker that reads like the old "it resets itself" bug).
//
// Fix: after an optimistic set we remember what we wrote (`pending`). Prop
// echoes that DON'T match `pending` are ignored (still waiting for our own echo,
// or an unrelated snapshot); once the prop matches what we wrote, the guard
// clears and normal syncing resumes. A write failure calls revert(), which also
// clears the guard. When idle (no pending) the field tracks the prop exactly, so
// genuine cross-device edits still win.
function useOptimisticField(propValue, isEqual = Object.is) {
  const [value, setValue] = useState(propValue);
  const pending = useRef(null);   // { v } while our write is unconfirmed, else null
  useEffect(() => {
    if (pending.current) {
      if (isEqual(propValue, pending.current.v)) { pending.current = null; setValue(propValue); }
      return;                     // hold the optimistic value until our echo lands
    }
    setValue(propValue);
    // isEqual is intentionally excluded — callers pass a stable module-level fn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propValue]);
  const setOptimistic = (v) => { pending.current = { v }; setValue(v); };
  const revert        = (v) => { pending.current = null; setValue(v); };
  return { value, setOptimistic, revert };
}/*@end core3*/

export {
  ROLES, PRESETS, STOCK_WORK, ROLE_STOCK_ROLE, stockRoleForRole, haptic, createStaffUserFn, deleteStaffUserFn, updateStaffPasswordFn, parseHash,
  friendlyError, sameStringSet, useOptimisticField,
};

export function useStaffListEngine({ authUser, onExit }) {/*@lift useStaffListEngine*/
  const [users,     setUsers]     = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [route,     setRoute]     = useState(() => parseHash() || { view: "list", uid: null });
  const [showAdd,   setShowAdd]   = useState(false);
  const [granting,  setGranting]  = useState(false);
  const listScrollRef = useRef(0);

  // /users subscription. Reached only via the gate above, so a viewer who is
  // refused never opens it — the listener used to be registered during the same
  // render that returned NotAuthorized, because hooks run regardless of an early
  // return placed after them.
  useEffect(() => {
    if (!authUser) return;
    // Shared and held through a short hide (utils/sharedLiveRead.js): a trip
    // to another app and back no longer downloads every account again.
    const unsub = subscribeLivePath("users", (snap) => {
      const data = snap.val() || {};
      const list = Object.entries(data)
        .map(([uid, v]) => ({ uid, ...(v || {}) }))
        .sort((a, b) => String(a.displayName || "").localeCompare(String(b.displayName || "")));
      setUsers(list);
      setLoading(false);
    }, (err) => {
      console.error("UserManagement: /users subscription failed:", err);
      setLoading(false);
    });
    return () => unsub();
  }, [authUser]);

  // Hash-change listener so list→detail navigation + back/forward buttons drive
  // the UI. CRITICAL — DO NOT add anything to the dep array.
  //
  // Earlier this effect had [onExit] as its dep array. App.jsx passes a fresh
  // `onExit` function reference on every render, so the effect re-ran every
  // parent render — cleaning up and re-attaching the listener constantly. In
  // production that churn was wide enough that the listener was missing when
  // the asynchronously-dispatched hashchange event fired after a row tap. The
  // URL bar would update (proof the click + hash assignment worked) but the
  // component never re-rendered into the detail view; only a manual page
  // refresh fixed it because that re-ran the parseHash() initial-state
  // calculation. See PR #12 for the diagnosis chain.
  //
  // Fix: empty deps. Listener attaches ONCE on mount, persists for the
  // component lifetime, never churns. The `onExit?.()` branch was also
  // removed — App.jsx's wantUserMgmt detection already unmounts this
  // component when the hash leaves /admin/users, so calling onExit from
  // here is redundant.
  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHash() || { view: "list", uid: null });
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const goToDetail = (uid) => {
    listScrollRef.current = window.scrollY;
    window.location.hash = `#admin/users/${uid}`;
  };
  const goToList = () => {
    window.location.hash = "#admin/users";
    requestAnimationFrame(() => window.scrollTo(0, listScrollRef.current));
  };

  const isDetail = route.view === "detail";
  const selectedUser = isDetail ? users.find((u) => u.uid === route.uid) : null;

  // ── SELF-GRANT: shown when the VIEWER'S OWN record has no stock role ────────
  // The condition is exactly that and nothing more: this viewer has no /users
  // record at all, OR has one without a `stockRole` field. It does not test who
  // the viewer is — it does not need to, because only the super-admin reaches
  // this component (see the gate above), and the RTDB rules independently allow
  // `/users` writes for that one account only.
  //
  // Why it exists: AuthGate bypasses PERMISSIONS by email, but the stock rules
  // read stored data — `/stock` requires users/{uid}/stockRole to exist, and an
  // `adjustment` movement requires it to equal "admin". An account can therefore
  // pass every UI check and still be refused by RTDB on every receive, transfer
  // or correction. This offers a one-tap fix for that state.
  //
  // It is self-extinguishing: granting writes the field, the condition goes
  // false, the banner disappears. So finding it already hidden means it has
  // served its purpose — NOT that it was never needed.
  //
  // (An earlier version of this comment asserted that the super-admin has no
  // /users record. That was false when written, and it described a narrower
  // thing than the code checks. Do not reintroduce a claim about any specific
  // account's stored state here: `/users` is edited outside this file, so any
  // such claim rots silently.)
  const selfRecord = users.find((u) => u.uid === authUser.uid);
  const selfNeedsStock = !loading && (!selfRecord || !selfRecord.stockRole);
  const grantSelfStock = async () => {
    setGranting(true);
    try {
      const local = (authUser.email || "").split("@")[0] || "admin";
      const patch = selfRecord
        ? { stockRole: "admin" }
        : { displayName: authUser.displayName || "Super Admin", username: local, role: "admin", stockRole: "admin", permissions: [] };
      await update(ref(database, `users/${authUser.uid}`), patch);
    } catch (e) {
      console.warn("grant self stock failed:", e);
    } finally {
      setGranting(false);
    }
  };/*@end useStaffListEngine*/
  return {
    users, setUsers, loading, setLoading, route, setRoute, showAdd, setShowAdd, granting, setGranting, listScrollRef, goToDetail, goToList, isDetail,
    selectedUser, selfRecord, selfNeedsStock, grantSelfStock,
  };
}

export function useStaffDetailEngine({ user, onBack }) {/*@lift useStaffDetailEngine*/
  const [showResetPin,    setShowResetPin]    = useState(false);
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);
  const [error, setError] = useState(null);
  const [busy,  setBusy]  = useState(false);
  const [pendingRole, setPendingRole] = useState(null);   // role key awaiting apply-preset confirm
  const [stockHint,   setStockHint]   = useState(null);   // "Stock role set to …" transient note

  // Optimistic local mirrors so every control responds INSTANTLY, before the
  // /users subscription echoes the committed value back. Each mirror re-syncs to
  // the record on prop change, but holds its optimistic value while our own write
  // is in flight (see useOptimisticField) so an unrelated snapshot rebuild can't
  // flicker a toggle back mid-save.
  const permProp = useMemo(() => (Array.isArray(user.permissions) ? user.permissions : []), [user.permissions]);
  const permsF = useOptimisticField(permProp, sameStringSet);
  const roleF  = useOptimisticField(user.role || "");
  const stockF = useOptimisticField(user.stockRole || "");
  const destF  = useOptimisticField(user.destShop || "");
  // "1" | "2" | "both" | "" (nothing set — the account follows its Store Access
  // lock, or sees both). See sectionAccess.js for what each choice writes.
  const sectionF = useOptimisticField(sectionChoiceOf(user));
  const localSection = sectionF.value;
  const { registry } = useNetwork();
  const localPerms     = permsF.value;
  const localRole      = roleF.value;
  const localStockRole = stockF.value;
  const localDestShop  = destF.value;

  // Per-control save status → drives the "Saved ✓" pulse and inline spinners.
  // savedKeys is a Set so more than one control can show "Saved" at once — needed
  // when a single write touches two controls (e.g. a Stock toggle that also
  // auto-links the Stock level).
  const [savingKey,  setSavingKey]  = useState(null);
  const [savedKeys,  setSavedKeys]  = useState(() => new Set());
  const savedTimers = useRef({});
  const hintTimer   = useRef(null);
  useEffect(() => {
    const timers = savedTimers.current;
    return () => { Object.values(timers).forEach(clearTimeout); clearTimeout(hintTimer.current); };
  }, []);
  function flashSaved(key) {
    setSavedKeys((prev) => { const n = new Set(prev); n.add(key); return n; });
    clearTimeout(savedTimers.current[key]);
    savedTimers.current[key] = setTimeout(() => {
      setSavedKeys((prev) => { const n = new Set(prev); n.delete(key); return n; });
    }, 1500);
  }

  // Persist a patch to /users/{uid} with per-control status. Returns true on
  // success; on failure surfaces a friendly error and returns false so callers
  // can roll their optimistic mirror back.
  async function writePatch(patch, statusKey) {
    setSavingKey(statusKey);
    try {
      await update(ref(database, `users/${user.uid}`), patch);
      setSavingKey((k) => (k === statusKey ? null : k));
      flashSaved(statusKey);
      return true;
    } catch (err) {
      console.error("UserDetail: writePatch failed:", err);
      setSavingKey((k) => (k === statusKey ? null : k));
      setError(friendlyError(err));
      return false;
    }
  }

  async function setDisplayName(displayName) {
    const v = displayName.trim();
    if (v === user.displayName || v.length === 0) return;
    await writePatch({ displayName: v }, "displayName");
  }

  // Tapping a role no longer just sets a label — it applies that role's whole
  // preset (permissions + stockRole). Confirm first because it overwrites any
  // custom toggles the account already has.
  function onTapRole(roleKey) {
    // Always prompt — Quick setup can be re-applied to reset the toggles even
    // when the account already carries that role.
    setPendingRole(roleKey);
  }
  async function applyRolePreset(roleKey) {
    const perms = ROLE_DEFAULT_PERMS[roleKey] || [];
    const stockRole = ROLE_STOCK_ROLE[roleKey] || "";
    setPendingRole(null);
    // No-op guard: if the account ALREADY exactly matches this preset, the
    // update() would write identical data, which fires NO RTDB snapshot — the
    // optimistic guards would then stay pending forever and swallow later
    // cross-device edits. The other controls short-circuit on equality; this one
    // must too. Just confirm visually and skip the write.
    if (roleKey === localRole && stockRole === localStockRole && sameStringSet(perms, localPerms)) {
      haptic(8);
      flashSaved("permissions"); flashSaved("stockRole");
      return;
    }
    const prev = { role: localRole, perms: localPerms, stock: localStockRole };
    roleF.setOptimistic(roleKey);
    permsF.setOptimistic(perms);   // toggles cascade to the preset (animated)
    stockF.setOptimistic(stockRole);
    haptic(12);
    const ok = await writePatch(
      // permFlags rides in the SAME update() as permissions — see permFlagsFor.
      // A preset REPLACES the permission set, so the mirror must be replaced
      // too; update() overwrites a named child wholesale, so the old flags go
      // with it rather than lingering as a grant nobody can see in the editor.
      { role: roleKey, permissions: perms, permFlags: permFlagsFor(perms), stockRole: stockRole || null },
      "role",
    );
    if (ok) { flashSaved("permissions"); flashSaved("stockRole"); }   // light every section the preset touched
    else    { roleF.revert(prev.role); permsF.revert(prev.perms); stockF.revert(prev.stock); }
  }

  async function togglePermission(permKey, on) {
    const prevPerms = localPerms;
    const prevStock = localStockRole;
    const next = on ? Array.from(new Set([...prevPerms, permKey])) : prevPerms.filter((p) => p !== permKey);
    permsF.setOptimistic(next);    // optimistic — instant
    haptic();

    // permFlags is written from the SAME `next` array, in the same patch, so the
    // rules-readable mirror and the array can never disagree about this account.
    const patch = { permissions: next, permFlags: permFlagsFor(next) };
    // AUTO-LINK: granting a stock permission with no stockRole would open the
    // screen but silently block every write. Set a sensible role so it works.
    let autoStock = null;
    if (on && STOCK_PERM_KEYS.includes(permKey) && !prevStock) {
      autoStock = stockRoleForRole(localRole);
      patch.stockRole = autoStock;
      stockF.setOptimistic(autoStock);
      const label = STOCK_WORK.find((r) => r.key === autoStock)?.label || autoStock;
      setStockHint(`Stock set to ${label} so this works`);
      clearTimeout(hintTimer.current);
      hintTimer.current = setTimeout(() => setStockHint(null), 3200);
    }

    const ok = await writePatch(patch, permKey);
    if (ok) { if (autoStock) flashSaved("stockRole"); }   // also confirm the auto-linked Stock level
    else {
      permsF.revert(prevPerms);
      if (autoStock) {              // undo the optimistic auto-link + its now-wrong hint
        stockF.revert(prevStock);
        clearTimeout(hintTimer.current);
        setStockHint(null);
      }
    }
  }

  async function setStockRole(stockRole) {
    if (stockRole === localStockRole) return;
    const prev = localStockRole;
    stockF.setOptimistic(stockRole);  // optimistic
    haptic();
    // Empty selection clears the field entirely (RTDB drops null) → no stock access.
    const ok = await writePatch({ stockRole: stockRole === "" ? null : stockRole }, "stockRole");
    if (!ok) stockF.revert(prev);
  }

  // Per-user single-shop assignment. "" clears the field (RTDB drops null) → no
  // restriction (all stores). A real shop id locks the user to that store — reads
  // of other stores' orders are rejected by the /orders rule.
  async function chooseDestShop(shop) {
    if (shop === localDestShop) return;
    const prev = localDestShop;
    destF.setOptimistic(shop);     // optimistic
    haptic();
    const ok = await writePatch({ destShop: shop === "" ? null : shop }, "destShop");
    if (!ok) destF.revert(prev);
  }

  // Section scope: Section 1, Section 2 or Both. One write, two fields, so the
  // record can never say two things at once: a single section is the `sections`
  // map with one key (allSections removed); Both is allSections (map removed).
  async function chooseSection(choice) {
    if (choice === localSection) return;
    const prev = localSection;
    sectionF.setOptimistic(choice);   // optimistic
    haptic();
    const ok = await writePatch(sectionPatch(choice), "sections");
    if (!ok) sectionF.revert(prev);
  }

  async function handleDelete() {
    setBusy(true);
    setError(null);
    try {
      await deleteStaffUserFn({ uid: user.uid });
      setShowConfirmDelete(false);
      onBack();   // back to list; the /users subscription will drop this row
    } catch (err) {
      console.error("UserDetail: delete failed:", err);
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }
  async function handleResetPin(pin) {
    setBusy(true);
    setError(null);
    try {
      await updateStaffPasswordFn({ uid: user.uid, pin });
      setShowResetPin(false);
    } catch (err) {
      console.error("UserDetail: reset PIN failed:", err);
      setError(friendlyError(err));
      throw err;   // let the modal know
    } finally {
      setBusy(false);
    }
  }

  const permSet = new Set(localPerms);/*@end useStaffDetailEngine*/
  return {
    showResetPin, setShowResetPin, showConfirmDelete, setShowConfirmDelete, error, setError, busy, setBusy, pendingRole, setPendingRole, stockHint,
    setStockHint, permProp, permsF, roleF, stockF, destF, sectionF, localSection, registry, localPerms, localRole, localStockRole, localDestShop,
    savingKey, setSavingKey, savedKeys, setSavedKeys, savedTimers, hintTimer, flashSaved, writePatch, setDisplayName, onTapRole, applyRolePreset,
    togglePermission, setStockRole, chooseDestShop, chooseSection, handleDelete, handleResetPin, permSet,
  };
}

export function useResetPinEngine({ userName, busy, onClose, onSave }) {/*@lift useResetPinEngine*/
  const [pin,    setPin]    = useState("");
  const [error,  setError]  = useState(null);
  const canSave = /^\d{4}$/.test(pin) && !busy;

  async function submit(e) {
    e?.preventDefault?.();
    if (!canSave) return;
    setError(null);
    try {
      await onSave(pin);
    } catch (err) {
      setError(friendlyError(err));
    }
  }/*@end useResetPinEngine*/
  return {
    pin, setPin, error, setError, canSave, submit,
  };
}

export function useAddStaffEngine({ onClose, onCreated }) {/*@lift useAddStaffEngine*/
  const [displayName, setDisplayName] = useState("");
  const [username,    setUsername]    = useState("");
  const [pin,         setPin]         = useState("");
  const [role,        setRole]        = useState("store_assistant");
  const [permissions, setPermissions] = useState(() => ROLE_DEFAULT_PERMS.store_assistant.slice());
  const [stockRole,   setStockRole]   = useState(ROLE_STOCK_ROLE.store_assistant || "");
  const [stockTouched, setStockTouched] = useState(false);   // once the admin picks a stock role, stop auto-following the role
  const [busy,        setBusy]        = useState(false);
  const [error,       setError]       = useState(null);
  const [fieldErr,    setFieldErr]    = useState({});

  function changeRole(next) {
    setRole(next);
    setPermissions(ROLE_DEFAULT_PERMS[next].slice());
    if (!stockTouched) setStockRole(ROLE_STOCK_ROLE[next] || "");
  }
  function togglePerm(key) {
    const on = !permissions.includes(key);
    setPermissions((prev) => (on ? [...prev, key] : prev.filter((p) => p !== key)));
    // Auto-link stock role on first stock grant (mirrors the detail editor).
    if (on && STOCK_PERM_KEYS.includes(key) && !stockRole && !stockTouched) {
      setStockRole(stockRoleForRole(role));
    }
    haptic();
  }

  const usernameValid    = /^[a-z0-9_]{1,30}$/.test(username);
  const displayNameValid = displayName.trim().length >= 1 && displayName.length <= 50;
  const pinValid         = /^\d{4}$/.test(pin);
  const canSubmit        = !busy && usernameValid && displayNameValid && pinValid;
  const permSet          = new Set(permissions);

  async function submit(e) {
    e?.preventDefault?.();
    if (!canSubmit) return;
    setError(null);
    setFieldErr({});
    setBusy(true);
    try {
      const result = await createStaffUserFn({
        username,
        displayName: displayName.trim(),
        pin,
        role,
        permissions,
        stockRole,
      });
      onCreated(result.data?.uid);
    } catch (err) {
      console.error("AddStaff: createStaffUser failed:", err);
      const msg = friendlyError(err);
      if (err?.code?.includes("already-exists")) {
        setFieldErr({ username: "Username already taken." });
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  }/*@end useAddStaffEngine*/
  return {
    displayName, setDisplayName, username, setUsername, pin, setPin, role, setRole, permissions, setPermissions, stockRole, setStockRole, stockTouched,
    setStockTouched, busy, setBusy, error, setError, fieldErr, setFieldErr, changeRole, togglePerm, usernameValid, displayNameValid, pinValid, canSubmit,
    permSet, submit,
  };
}
