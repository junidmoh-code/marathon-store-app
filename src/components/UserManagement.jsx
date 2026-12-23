// ─────────────────────────────────────────────────────────────────────────────
// User Management (super-admin only) — /#admin/users
// ─────────────────────────────────────────────────────────────────────────────
// Master-detail UI for staff account lifecycle. Gated on the super-admin list
// (config/superAdmins.js — Junid and Jafer; matches the gate used by AdminSignInScreen in App.jsx and
// the assertAdmin helper in functions/index.js).
//
// ── 2026-07 permissions redesign — read this before touching gating ──────────
// The old editor had three traps that made grants feel dead / not work:
//   1. Stock was a TWO-key lock: the "Stock" checkbox opened the screen, but a
//      SEPARATE `stockRole` field is what actually authorises inventory writes
//      (enforced in database.rules.json). Grant the checkbox, forget the role,
//      and the user could open Stock but do nothing. We now AUTO-LINK them:
//      switching a stock permission on sets a sensible stockRole if none exists.
//   2. The `role` selector (Admin/Store Asst/Warehouse) changed a label and
//      nothing else. Tapping a role now APPLIES that role's preset (permissions
//      + stockRole) — so "make them Warehouse" produces a working warehouse user.
//   3. Dead / mislabelled permissions: `display_refills` gated nothing (removed
//      from the catalog); `place_orders` only unlocks Returns (relabelled);
//      `user_management` is super-admin-only and a trap if granted to staff (no
//      longer a toggle — shown as a locked note).
//
// Feel: every control updates OPTIMISTICALLY (instant), then persists. A short
// "Saved ✓" pulse confirms the write landed, and toggles give a light haptic tap.
//
// Architecture:
//   • List view: subscribe to /users, render sorted by displayName.
//   • Detail view (hash-routed at /#admin/users/{uid}): inline-edit displayName,
//     role preset, per-permission toggles, stock role, store access — all
//     auto-save via direct RTDB updates (optimistic local mirror + reconcile).
//   • Add Staff modal: collects fields, calls createStaffUser, navigates to the
//     new user's detail page on success.
//
// Cloud Functions (europe-west1, mirrors analyzeReorderNeeds region):
//   createStaffUser, deleteStaffUser, updateStaffPassword.
// Permission toggles bypass the Cloud Function — RTDB rules already require the
// super-admin email on /users writes, and the UI is super-admin gated.

import { useState, useEffect, useRef, useMemo } from "react";
import { ref, update } from "firebase/database";
import { subscribeLivePath } from "../utils/sharedLiveRead";
import { httpsCallable } from "firebase/functions";
import { database, functions } from "../firebase";
import { SHOP_IDS, SHOP_LABELS } from "../utils/stores";
import { PERMISSION_GROUPS, ALL_PERMISSIONS, STOCK_PERM_KEYS, ROLE_DEFAULT_PERMS, permFlagsFor } from "./permissionCatalog";
// The one super-admin identity, shared with AuthGate and every admin card.
import { isSuperAdmin as isSuperAdminEmail } from "../config/superAdmins";
import { useNetwork } from "../utils/useNetwork";
import { listLocations } from "../utils/networkRegistry";
import { accountSections, sectionChoiceOf, sectionPatch, sectionName } from "./sectionAccess";
/*@engine*/
import {
  ROLES, PRESETS, STOCK_WORK, useStaffListEngine, useStaffDetailEngine, useResetPinEngine, useAddStaffEngine,
} from "./UserManagement.engine.jsx";
/*@engine end*/

// ─── Design tokens (iOS-Dark-Mode grouped-list aesthetic) ────────────────────
const FONT       = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
const BG         = "#000";
const CARD       = "#1c1c1e";              // iOS grouped-list bg
const CARD_HOVER = "#2c2c2e";
const DIVIDER    = "rgba(84,84,88,.6)";
const BLUE       = "#4A7FFF";
const BLUE_L     = "#6A9FFF";
const GREEN      = "#34C759";              // iOS switch-on / "Saved"
const RED        = "#FF453A";
const TEXT_2     = "#8e8e93";
const TEXT_3     = "#3a3a3c";
/*@lifted core1: ROLES, PRESETS, STOCK_WORK, ROLE_STOCK_ROLE, stockRoleForRole and 5 more (UserManagement.engine.jsx)*/

function initialsFromName(name) {
  const parts = String(name || "?").trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || "?").slice(0, 2).toUpperCase();
}
/*@lifted core2: friendlyError (UserManagement.engine.jsx)*/

// ─────────────────────────────────────────────────────────────────────────────
// Top-level component
// ─────────────────────────────────────────────────────────────────────────────

// ── THE GATE (layer 2 of 2) ───────────────────────────────────────────────────
// This component is ONLY the authorization check. It holds no state and no
// effects, and it renders the real screen only for the super-admin.
//
// Why it is split in two rather than an early `return` inside one component:
// the check has to sit ABOVE the /users subscription so a refused viewer never
// opens it, and a hook cannot live below a conditional return — `authUser`
// arrives asynchronously, so the same instance would render first without a
// user and then with one, changing its hook count between renders and crashing
// React. Splitting puts every hook inside a component that only mounts once the
// answer is yes.
//
// Layer 1 is the route mount in App.jsx, which independently refuses to render
// this component at all for a non-super-admin. Both layers are real; neither
// relies on the other.
export default function UserManagement({ authUser, onExit }) {
  if (!authUser || !isSuperAdminEmail(authUser.email)) {
    return <NotAuthorized onExit={onExit} />;
  }
  return <UserManagementAuthed authUser={authUser} onExit={onExit} />;
}

// Everything below here runs ONLY for a verified super-admin.
function UserManagementAuthed({ authUser, onExit }) {/*@lifted useStaffListEngine (UserManagement.engine.jsx)*/
  const {
    users, loading, showAdd, setShowAdd, granting, goToDetail, goToList, isDetail, selectedUser, selfNeedsStock, grantSelfStock,
  } = useStaffListEngine({ authUser, onExit });/*@back*/

  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT, paddingBottom: 60 }}>
      {/* Global keyframes for the toggle busy-spinner. */}
      <style>{"@keyframes umSpin{to{transform:rotate(360deg)}}"}</style>
      {!isDetail && selfNeedsStock && (
        <div style={{ margin: "8px 16px 0", background: "rgba(60,110,255,.10)", border: "1px solid rgba(60,110,255,.35)",
                      borderRadius: 12, padding: "12px 14px", display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: "#cfe0ff", lineHeight: 1.5 }}>
            You have no <b>stock role</b>, so receiving/transfers will be denied for your account. Grant yourself Admin stock access?
          </div>
          <button onClick={grantSelfStock} disabled={granting}
                  style={{ background: "rgba(60,110,255,.25)", border: "1px solid rgba(60,110,255,.5)", color: "#fff",
                           borderRadius: 9, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", opacity: granting ? 0.6 : 1 }}>
            {granting ? "Granting…" : "Grant Admin"}
          </button>
        </div>
      )}
      {!isDetail && (
        <UserListView
          users={users}
          loading={loading}
          onSelect={goToDetail}
          onAdd={() => setShowAdd(true)}
          onExit={onExit}
        />
      )}
      {isDetail && selectedUser && (
        <UserDetailView
          user={selectedUser}
          onBack={goToList}
        />
      )}
      {isDetail && !selectedUser && !loading && (
        <NotFoundView onBack={goToList} />
      )}
      {showAdd && (
        <AddStaffModal
          onClose={() => setShowAdd(false)}
          onCreated={(uid) => { setShowAdd(false); goToDetail(uid); }}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-views
// ─────────────────────────────────────────────────────────────────────────────

function NotAuthorized({ onExit }) {
  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT,
                  display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "1rem", gap: 16 }}>
      <div style={{ fontSize: 22, fontWeight: 600 }}>Not authorized</div>
      <div style={{ color: TEXT_2, fontSize: 14, textAlign: "center", maxWidth: 320 }}>
        Only a super-admin (Junid or Jafer) can manage staff accounts.
      </div>
      <button onClick={onExit} style={primaryBtn}>Back to home</button>
    </div>
  );
}

function NotFoundView({ onBack }) {
  return (
    <div style={{ padding: "60px 16px 24px", maxWidth: 600, margin: "0 auto" }}>
      <TopBar title="Staff" onBack={onBack} />
      <div style={{ marginTop: 60, textAlign: "center", color: TEXT_2 }}>
        That user no longer exists.
      </div>
    </div>
  );
}

// ─── List view ───────────────────────────────────────────────────────────────

function UserListView({ users, loading, onSelect, onAdd, onExit }) {
  // iOS large-title pattern. The sticky nav bar only contains the back affordance
  // and a centred small "Staff" label. The "+ Add staff" action lives in a
  // dedicated large-title row below the bar.
  return (
    <>
      <div style={{ position: "sticky", top: "env(safe-area-inset-top, 0px)", zIndex: 10, background: "rgba(0,0,0,.85)", backdropFilter: "blur(10px)",
                    borderBottom: `1px solid ${DIVIDER}`, padding: "12px 16px",
                    display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <button onClick={onExit} style={{ ...linkBtn, display: "flex", alignItems: "center", gap: 4 }}>
          <ChevronLeft /> Exit
        </button>
        <div style={{ fontSize: 17, fontWeight: 600 }}>Staff</div>
        <div style={{ width: 50 }} aria-hidden />
      </div>

      <div style={{ maxWidth: 600, margin: "0 auto", padding: "20px 16px" }}>
        {/* Large-title row: matches iOS "large title with primary action" pattern. */}
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between",
                      gap: 12, padding: "6px 4px 14px" }}>
          <div>
            <div style={{ fontSize: 28, fontWeight: 700, color: "#fff", letterSpacing: "-0.01em", lineHeight: 1.1 }}>
              Staff
            </div>
            <div style={{ fontSize: 12, color: TEXT_2, marginTop: 4 }}>
              {loading ? "Loading…" : `${users.length} ${users.length === 1 ? "member" : "members"}`}
            </div>
          </div>
          <button onClick={onAdd}
                  style={{ ...primaryBtn, padding: "8px 14px", fontSize: 13, whiteSpace: "nowrap", flexShrink: 0 }}>
            + Add staff
          </button>
        </div>

        <div style={{ background: CARD, borderRadius: 12, overflow: "hidden" }}>
          {users.map((u, i) => (
            <UserRow key={u.uid} user={u} onClick={() => onSelect(u.uid)} divider={i < users.length - 1} />
          ))}
          {!loading && users.length === 0 && (
            <div style={{ padding: 24, textAlign: "center", color: TEXT_2, fontSize: 14 }}>
              No staff yet. Tap "+ Add staff" to create the first account.
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function UserRow({ user, onClick, divider }) {
  const [hover,  setHover]  = useState(false);
  const [active, setActive] = useState(false);
  const permCount = Array.isArray(user.permissions) ? user.permissions.length : 0;
  // Semantic <button> instead of a clickable <div>: gets click + Enter + Space
  // handlers natively, focusable for keyboard nav, and the active state below
  // gives reliable tap feedback on mobile (cursor:pointer + :hover alone won't
  // visibly fire on touch). Reset default button chrome so it inherits the row
  // layout.
  return (
    <button type="button"
         onClick={onClick}
         onMouseEnter={() => setHover(true)}
         onMouseLeave={() => { setHover(false); setActive(false); }}
         onMouseDown={() => setActive(true)}
         onMouseUp={() => setActive(false)}
         onTouchStart={() => setActive(true)}
         onTouchEnd={() => setActive(false)}
         onTouchCancel={() => setActive(false)}
         style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px",
                  cursor: "pointer",
                  background: active ? "#3a3a3c" : hover ? CARD_HOVER : "transparent",
                  borderBottom: divider ? `1px solid ${DIVIDER}` : "none",
                  transform: active ? "scale(0.99)" : "scale(1)",
                  transition: "background 80ms, transform 80ms",
                  width: "100%", textAlign: "left",
                  border: "none", color: "inherit", font: "inherit",
                  appearance: "none" }}>
      <AvatarCircle name={user.displayName} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                      display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {user.displayName || "(no name)"}
          </span>
          {user.destShop && SHOP_LABELS[user.destShop] && (
            <span title={`Restricted to ${SHOP_LABELS[user.destShop]}`}
                  style={{ flexShrink: 0, fontSize: 10, color: BLUE_L, border: `1px solid ${BLUE}`,
                           padding: "1px 5px", borderRadius: 4, fontWeight: 600 }}>
              {SHOP_LABELS[user.destShop]}
            </span>
          )}
        </div>
        <div style={{ fontSize: 12, color: TEXT_2, marginTop: 1, display: "flex", alignItems: "center", gap: 6 }}>
          <span>@{user.username || "?"}</span>
          <span>·</span>
          <RoleBadge role={user.role} />
          <span>·</span>
          <span>{permCount} {permCount === 1 ? "permission" : "permissions"}</span>
        </div>
      </div>
      <ChevronRight />
    </button>
  );
}

function AvatarCircle({ name }) {
  const initials = initialsFromName(name);
  return (
    <div style={{ width: 36, height: 36, borderRadius: 999, flexShrink: 0,
                  background: "linear-gradient(135deg, rgba(60,110,255,.4), rgba(106,159,255,.6))",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  fontSize: 13, fontWeight: 600, color: "#fff", letterSpacing: "0.02em" }}>
      {initials}
    </div>
  );
}

function RoleBadge({ role }) {
  const label = ROLES.find((r) => r.key === role)?.label || role || "—";
  return (
    <span style={{ fontSize: 11, color: BLUE_L, fontWeight: 500 }}>{label}</span>
  );
}
/*@lifted core3: sameStringSet, useOptimisticField (UserManagement.engine.jsx)*/

// ─── Detail view ─────────────────────────────────────────────────────────────

function UserDetailView({ user, onBack }) {/*@lifted useStaffDetailEngine (UserManagement.engine.jsx)*/
  const {
    showResetPin, setShowResetPin, showConfirmDelete, setShowConfirmDelete, error, setError, busy, pendingRole, setPendingRole, stockHint, localSection,
    registry, localRole, localStockRole, localDestShop, savingKey, savedKeys, setDisplayName, onTapRole, applyRolePreset, togglePermission, setStockRole,
    chooseDestShop, chooseSection, handleDelete, handleResetPin, permSet,
  } = useStaffDetailEngine({ user, onBack });/*@back*/

  return (
    <>
      <TopBar title="Staff" onBack={onBack} />

      <div style={{ maxWidth: 600, margin: "0 auto", padding: "8px 16px 24px" }}>
        {error && <ErrorBanner onDismiss={() => setError(null)}>{error}</ErrorBanner>}

        {/* Identity card */}
        <div style={{ background: CARD, borderRadius: 12, padding: "20px 16px",
                      display: "flex", alignItems: "center", gap: 14, marginBottom: 22 }}>
          <AvatarCircle name={user.displayName} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <InlineEditField
              value={user.displayName || ""}
              onSave={setDisplayName}
              placeholder="Display name"
              style={{ fontSize: 19, fontWeight: 600, color: "#fff" }}
            />
            <div style={{ fontSize: 13, color: TEXT_2, marginTop: 2 }}>@{user.username}</div>
          </div>
        </div>

        {/* Quick setup — a helper, not a control. It only fills the toggles +
            stock work below; it grants nothing by itself. Kept visually light
            (ghost pills, "Quick setup" label) so it doesn't read as a second
            role selector competing with the toggles. */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 4px 8px", marginTop: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: 11, color: TEXT_2, letterSpacing: "0.04em", textTransform: "uppercase" }}>Quick setup</span>
          <span style={{ fontSize: 11, color: TEXT_3 }}>fills the toggles below</span>
        </div>
        <div style={{ display: "flex", gap: 8, marginBottom: 22, flexWrap: "wrap" }}>
          {PRESETS.map((r) => (
            <button key={r.key}
                    onClick={() => onTapRole(r.key)}
                    style={{ flex: 1, minWidth: 92, padding: "9px 10px",
                             background: "transparent", border: `1px solid ${localRole === r.key ? BLUE : TEXT_3}`,
                             color: localRole === r.key ? BLUE_L : "#fff",
                             borderRadius: 999, fontSize: 13, fontWeight: 600, cursor: "pointer",
                             fontFamily: FONT, transition: "all 160ms cubic-bezier(.2,.9,.3,1)" }}>
              {r.label}
            </button>
          ))}
        </div>

        <SectionRow label="Permissions" saved={savedKeys.has("permissions") || ALL_PERMISSIONS.some((p) => savedKeys.has(p.key))} />
        {PERMISSION_GROUPS.map((group) => (
          <div key={group.title} style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11, color: TEXT_2, padding: "0 4px 6px", fontWeight: 600 }}>{group.title}</div>
            <div style={{ background: CARD, borderRadius: 12, overflow: "hidden" }}>
              {group.perms.map((p, i) => (
                <PermissionRow
                  key={p.key}
                  perm={p}
                  checked={permSet.has(p.key)}
                  saving={savingKey === p.key}
                  saved={savedKeys.has(p.key)}
                  onToggle={(next) => togglePermission(p.key, next)}
                  divider={i < group.perms.length - 1}
                />
              ))}
            </div>
          </div>
        ))}
        <div style={{ fontSize: 11, color: TEXT_2, padding: "2px 4px 0", marginBottom: 22, lineHeight: 1.5,
                      display: "flex", alignItems: "center", gap: 6 }}>
          <LockIcon /> Staff management is Super-Admin only and can't be granted here.
        </div>

        <SectionRow label="Stock — what they can change" hint="pick one" saved={savedKeys.has("stockRole")} saving={savingKey === "stockRole"} />
        <RadioList
          options={STOCK_WORK}
          value={localStockRole}
          onChange={setStockRole}
        />
        <div style={{ fontSize: 11, padding: "6px 4px 0", marginBottom: 22, lineHeight: 1.5,
                      color: stockHint ? GREEN : TEXT_2, transition: "color 200ms" }}>
          {stockHint || "The one thing that isn’t a toggle — you pick a single level, because the till & database enforce it as one. Auto-set when you switch on a Stock permission above."}
        </div>

        <SectionRow label="Store Access" saved={savedKeys.has("destShop")} saving={savingKey === "destShop"} />
        <div style={{ background: CARD, borderRadius: 12, overflow: "hidden", marginBottom: 8 }}>
          {[{ id: "", label: "All stores (no restriction)" },
            ...SHOP_IDS.map((id) => ({ id, label: SHOP_LABELS[id] }))].map((opt, i, arr) => {
            const on = (localDestShop || "") === opt.id;
            return (
              <div key={opt.id || "none"} onClick={() => chooseDestShop(opt.id)}
                   style={{ display: "flex", alignItems: "center", padding: "12px 16px", cursor: "pointer",
                            borderBottom: i < arr.length - 1 ? `1px solid ${DIVIDER}` : "none" }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 15, color: "#fff" }}>{opt.label}</div>
                <div style={{ width: 20, height: 20, borderRadius: "50%", flexShrink: 0,
                              border: `2px solid ${on ? BLUE : DIVIDER}`,
                              display: "flex", alignItems: "center", justifyContent: "center",
                              transition: "border-color 160ms" }}>
                  {on && <div style={{ width: 10, height: 10, borderRadius: "50%", background: BLUE }} />}
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ fontSize: 11, color: TEXT_2, padding: "0 4px", marginBottom: 22, lineHeight: 1.5 }}>
          {localDestShop
            ? <>Sees &amp; acts on <span style={{ color: BLUE_L }}>{SHOP_LABELS[localDestShop]}</span> orders only — enforced at the database. Keep warehouse &amp; admin on “All stores”.</>
            : "All stores — no restriction (correct for warehouse & admin). Pick a shop to lock a store assistant to one store."}
        </div>

        <SectionRow label="Division" hint="pick one" saved={savedKeys.has("sections")} saving={savingKey === "sections"} />
        <RadioList
          options={[1, 2].map((n) => ({
            key: String(n),
            label: sectionName(registry, n),
            desc: listLocations(registry, { section: n }).map((l) => l.name).join(" · "),
          })).concat([{ key: "both", label: "Both divisions", desc: "For an admin who works across the whole network." }])}
          value={localSection}
          onChange={chooseSection}
        />
        <div style={{ fontSize: 11, color: TEXT_2, padding: "6px 4px 0", marginBottom: 22, lineHeight: 1.5 }}>
          {localSection
            ? <>Sees &amp; works in <span style={{ color: BLUE_L }}>{localSection === "both" ? "both divisions" : sectionName(registry, Number(localSection))}</span>. Central is always visible.</>
            : (() => {
              // Nothing chosen yet: say what applies today, so "unset" is never a guess.
              const now = accountSections(registry, { ...user, destShop: localDestShop || null });
              return now.length === 1
                ? <>Not set — follows Store Access above, so <span style={{ color: BLUE_L }}>{sectionName(registry, now[0])}</span> only.</>
                : "Not set — sees both divisions, as every account did before divisions. Pick one to limit this account.";
            })()}
        </div>

        <SectionRow label="Security" />
        <div style={{ background: CARD, borderRadius: 12, overflow: "hidden", marginBottom: 32 }}>
          <button onClick={() => setShowResetPin(true)}
                  style={tappableRow}>
            <span style={{ color: BLUE }}>Reset PIN</span>
            <ChevronRight />
          </button>
        </div>

        {/* Danger zone */}
        <button onClick={() => setShowConfirmDelete(true)}
                style={{ ...tappableRow, background: CARD, borderRadius: 12, color: RED, fontWeight: 500 }}>
          Delete user
        </button>
      </div>

      {pendingRole && (
        <ConfirmDialog
          title={`Apply the ${ROLES.find((r) => r.key === pendingRole)?.label || pendingRole} preset?`}
          body="This replaces the current permissions and stock role with the ones for that role. You can still fine-tune afterwards."
          confirmLabel="Apply preset"
          onConfirm={() => applyRolePreset(pendingRole)}
          onCancel={() => setPendingRole(null)}
        />
      )}
      {showResetPin && (
        <ResetPinModal
          userName={user.displayName}
          busy={busy}
          onClose={() => setShowResetPin(false)}
          onSave={handleResetPin}
        />
      )}
      {showConfirmDelete && (
        <ConfirmDialog
          title={`Delete ${user.displayName}?`}
          body="This cannot be undone. They will lose access immediately."
          confirmLabel={busy ? "Deleting…" : "Delete"}
          danger
          busy={busy}
          onConfirm={handleDelete}
          onCancel={() => setShowConfirmDelete(false)}
        />
      )}
    </>
  );
}

function TopBar({ title, onBack }) {
  return (
    <div style={{ position: "sticky", top: "env(safe-area-inset-top, 0px)", zIndex: 10, background: "rgba(0,0,0,.85)", backdropFilter: "blur(10px)",
                  borderBottom: `1px solid ${DIVIDER}`, padding: "12px 16px",
                  display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <button onClick={onBack} style={{ ...linkBtn, display: "flex", alignItems: "center", gap: 2 }}>
        <ChevronLeft /> Staff
      </button>
      <div style={{ fontSize: 17, fontWeight: 600 }}>{title}</div>
      <div style={{ width: 50 }} />
    </div>
  );
}

// Section header with an inline, self-clearing "Saved ✓" confirmation so every
// auto-save is visibly acknowledged (the old editor gave zero feedback, which is
// what made granting feel like nothing happened).
function SectionRow({ label, hint, saved, saving }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "0 4px 6px", marginTop: 6 }}>
      <div style={{ fontSize: 11, color: TEXT_2, letterSpacing: "0.05em", textTransform: "uppercase" }}>
        {label}
      </div>
      {hint && <div style={{ fontSize: 11, color: TEXT_3 }}>{hint}</div>}
      <div style={{ flex: 1 }} />
      <SavedChip saved={saved} saving={saving} />
    </div>
  );
}

function SavedChip({ saved, saving }) {
  if (saving) {
    return <span style={{ fontSize: 10.5, color: TEXT_2, opacity: 0.9 }}>Saving…</span>;
  }
  return (
    <span style={{ fontSize: 10.5, color: GREEN, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 3,
                   opacity: saved ? 1 : 0, transform: saved ? "translateY(0)" : "translateY(-2px)",
                   transition: "opacity 220ms, transform 220ms" }}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={GREEN} strokeWidth="3.5"
           strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
      Saved
    </span>
  );
}

// Single-choice list (radio). The visual counterpart to a group of Toggles:
// toggles = independent on/off, radios = pick exactly one. Used for the two
// pick-one settings (Stock work, Store access).
function RadioList({ options, value, onChange, bg = CARD }) {
  return (
    <div style={{ background: bg, borderRadius: 12, overflow: "hidden" }}>
      {options.map((opt, i) => {
        const on = (value || "") === (opt.key || "");
        return (
          <div key={opt.key || "none"} onClick={() => onChange(opt.key)}
               style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", cursor: "pointer",
                        borderBottom: i < options.length - 1 ? `1px solid ${DIVIDER}` : "none" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, color: "#fff" }}>{opt.label}</div>
              {opt.desc && <div style={{ fontSize: 12, color: TEXT_2, marginTop: 1 }}>{opt.desc}</div>}
            </div>
            <div style={{ width: 20, height: 20, borderRadius: "50%", flexShrink: 0,
                          border: `2px solid ${on ? BLUE : DIVIDER}`,
                          display: "flex", alignItems: "center", justifyContent: "center", transition: "border-color 160ms" }}>
              {on && <div style={{ width: 10, height: 10, borderRadius: "50%", background: BLUE }} />}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function InlineEditField({ value, onSave, placeholder, style }) {
  const [editing, setEditing] = useState(false);
  const [draft,   setDraft]   = useState(value);
  useEffect(() => { setDraft(value); }, [value]);

  if (!editing) {
    return (
      <div onClick={() => setEditing(true)} style={{ ...style, cursor: "text" }}>
        {value || <span style={{ color: TEXT_2 }}>{placeholder}</span>}
      </div>
    );
  }
  return (
    <input
      autoFocus
      value={draft}
      onChange={(e) => setDraft(e.target.value.slice(0, 50))}
      onBlur={async () => { setEditing(false); await onSave(draft); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setDraft(value); setEditing(false); } }}
      style={{ ...style, background: "rgba(60,110,255,.08)", border: `1px solid ${BLUE}`,
               borderRadius: 6, padding: "2px 6px", outline: "none", width: "100%", boxSizing: "border-box",
               fontFamily: FONT }}
    />
  );
}

function PermissionRow({ perm, checked, onToggle, saving, saved, divider }) {
  return (
    <div style={{ display: "flex", alignItems: "center", padding: "11px 16px", gap: 12,
                  borderBottom: divider ? `1px solid ${DIVIDER}` : "none" }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 15, color: "#fff", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {perm.label}
          {perm.sensitive && <span style={{ fontSize: 9.5, color: RED, border: `1px solid ${RED}`,
                                            padding: "0 4px", borderRadius: 3, fontWeight: 600 }}>SENSITIVE</span>}
          <span style={{ fontSize: 10, color: GREEN, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 2,
                         opacity: saved ? 1 : 0, transition: "opacity 200ms" }}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={GREEN} strokeWidth="4"
                 strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
          </span>
        </div>
        <div style={{ fontSize: 12, color: TEXT_2, marginTop: 1 }}>{perm.desc}</div>
      </div>
      <Toggle on={checked} onChange={onToggle} busy={saving} />
    </div>
  );
}

// iOS-style switch. Springs on the thumb + colour-fades the track. This is the
// core "give it life" control — it flips the instant it's tapped (the parent
// mirror is optimistic), so there's no dead round-trip wait like the old checkbox.
function Toggle({ on, onChange, busy, disabled }) {
  const [press, setPress] = useState(false);
  return (
    <button type="button"
            role="switch"
            aria-checked={on}
            disabled={disabled}
            onMouseDown={() => setPress(true)}
            onMouseUp={() => setPress(false)}
            onMouseLeave={() => setPress(false)}
            onTouchStart={() => setPress(true)}
            onTouchEnd={() => setPress(false)}
            onClick={() => { if (!disabled) onChange(!on); }}
            style={{ width: 51, height: 31, borderRadius: 999, border: "none", padding: 0, position: "relative",
                     flexShrink: 0, cursor: disabled ? "default" : "pointer",
                     background: on ? GREEN : "#39393d",
                     opacity: disabled ? 0.5 : 1,
                     transition: "background 260ms cubic-bezier(.4,0,.2,1)" }}>
      <span style={{ position: "absolute", top: 2, left: 2, height: 27,
                     width: press ? 31 : 27,                         // squish on press
                     // keep the thumb pinned to the right edge when on + pressed
                     transform: on ? `translateX(${press ? 17 : 20}px)` : "translateX(0)",
                     borderRadius: 999, background: "#fff",
                     boxShadow: "0 2px 5px rgba(0,0,0,.35), 0 1px 1px rgba(0,0,0,.25)",
                     transition: "transform 300ms cubic-bezier(.2,1.2,.4,1), width 180ms ease",
                     display: "flex", alignItems: "center", justifyContent: "center" }}>
        {busy && <span style={{ width: 8, height: 8, borderRadius: "50%",
                                border: "2px solid rgba(0,0,0,.25)", borderTopColor: "rgba(0,0,0,.55)",
                                animation: "umSpin .6s linear infinite" }} />}
      </span>
    </button>
  );
}

// ─── Reset PIN modal ─────────────────────────────────────────────────────────

function ResetPinModal({ userName, busy, onClose, onSave }) {/*@lifted useResetPinEngine (UserManagement.engine.jsx)*/
  const {
    pin, setPin, error, canSave, submit,
  } = useResetPinEngine({ userName, busy, onClose, onSave });/*@back*/

  return (
    <ModalShell onClose={onClose}>
      <form onSubmit={submit}>
        <div style={modalTitle}>Reset PIN for {userName}</div>
        <div style={{ color: TEXT_2, fontSize: 13, marginBottom: 16 }}>
          Enter a new 4-digit PIN. They will sign in with this PIN immediately.
        </div>
        <input
          autoFocus
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={4}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
          placeholder="••••"
          style={{ ...textInput, letterSpacing: "0.4em", textAlign: "center", fontSize: 22 }}
        />
        {error && <div style={{ marginTop: 10, color: RED, fontSize: 12 }}>{error}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onClose} style={{ ...secondaryBtn, flex: 1 }}>Cancel</button>
          <button type="submit" disabled={!canSave}
                  style={{ ...primaryBtn, flex: 1, opacity: canSave ? 1 : 0.45, cursor: canSave ? "pointer" : "default" }}>
            {busy ? "Saving…" : "Save PIN"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

// ─── Add Staff modal ─────────────────────────────────────────────────────────

function AddStaffModal({ onClose, onCreated }) {/*@lifted useAddStaffEngine (UserManagement.engine.jsx)*/
  const {
    displayName, setDisplayName, username, setUsername, pin, setPin, role, stockRole, setStockRole, setStockTouched, busy, error, fieldErr, changeRole,
    togglePerm, canSubmit, permSet, submit,
  } = useAddStaffEngine({ onClose, onCreated });/*@back*/

  return (
    <ModalShell onClose={onClose}>
      <form onSubmit={submit}>
        <div style={modalTitle}>Add staff</div>

        <FormField label="Display name" hint="What others see in lists">
          <input
            autoFocus
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value.slice(0, 50))}
            style={textInput}
            placeholder="e.g. Sipho Ndlovu"
            maxLength={50}
          />
        </FormField>

        <FormField label="Username" hint="Lowercase, letters, numbers, underscores. Used for sign-in." error={fieldErr.username}>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 30))}
            style={textInput}
            placeholder="e.g. sipho"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </FormField>

        <FormField label="PIN" hint="4 digits. They use this to sign in.">
          <input
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="••••"
            style={{ ...textInput, letterSpacing: "0.4em" }}
          />
        </FormField>

        <FormField label="Quick setup" hint="Fills the permissions & stock below with a typical set — adjust anything after.">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {PRESETS.map((r) => (
              <button key={r.key} type="button"
                      onClick={() => changeRole(r.key)}
                      style={{ flex: 1, minWidth: 88, padding: "8px 10px",
                               background: "transparent", border: `1px solid ${role === r.key ? BLUE : TEXT_3}`,
                               color: role === r.key ? BLUE_L : "#fff",
                               borderRadius: 999, fontSize: 12.5, fontWeight: 600, cursor: "pointer",
                               fontFamily: FONT, transition: "all 150ms" }}>
                {r.label}
              </button>
            ))}
          </div>
        </FormField>

        <FormField label="Stock — what they can change" hint="Pick one — lets them actually change inventory (auto-set from Quick setup & Stock permissions).">
          <RadioList
            options={STOCK_WORK}
            value={stockRole}
            onChange={(k) => { setStockRole(k); setStockTouched(true); }}
            bg="#2c2c2e"
          />
        </FormField>

        <FormField label="Permissions" hint="Defaults are based on role. Adjust as needed.">
          {PERMISSION_GROUPS.map((group) => (
            <div key={group.title} style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 10.5, color: TEXT_2, padding: "2px 2px 4px", fontWeight: 600 }}>{group.title}</div>
              <div style={{ background: "#2c2c2e", borderRadius: 9, overflow: "hidden" }}>
                {group.perms.map((p, i) => (
                  <div key={p.key}
                       onClick={() => togglePerm(p.key)}
                       style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px",
                                borderBottom: i < group.perms.length - 1 ? `1px solid ${DIVIDER}` : "none",
                                cursor: "pointer" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, color: "#fff", display: "flex", alignItems: "center", gap: 6 }}>
                        {p.label}
                        {p.sensitive && <span style={{ fontSize: 9, color: RED, border: `1px solid ${RED}`,
                                                    padding: "0 4px", borderRadius: 3 }}>SENSITIVE</span>}
                      </div>
                      <div style={{ fontSize: 11, color: TEXT_2, marginTop: 1 }}>{p.desc}</div>
                    </div>
                    {/* Stop click bubbling so the row's onClick doesn't fire a
                        second time and net the toggle back to its old value. */}
                    <div onClick={(e) => e.stopPropagation()}>
                      <Toggle on={permSet.has(p.key)} onChange={() => togglePerm(p.key)} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </FormField>

        {error && <div style={{ marginTop: 4, padding: "8px 10px", background: "rgba(255,69,58,.1)",
                                 border: `1px solid ${RED}`, borderRadius: 8, color: RED, fontSize: 13 }}>{error}</div>}

        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <button type="button" onClick={onClose} style={{ ...secondaryBtn, flex: 1 }}>Cancel</button>
          <button type="submit" disabled={!canSubmit}
                  style={{ ...primaryBtn, flex: 1.4, opacity: canSubmit ? 1 : 0.45, cursor: canSubmit ? "pointer" : "default" }}>
            {busy ? "Creating…" : "Create staff"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function FormField({ label, hint, error, children }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 11, color: TEXT_2, marginBottom: 4, letterSpacing: "0.05em", textTransform: "uppercase" }}>
        {label}
      </div>
      {children}
      {hint && !error && <div style={{ fontSize: 11, color: TEXT_2, marginTop: 4 }}>{hint}</div>}
      {error && <div style={{ fontSize: 12, color: RED, marginTop: 4 }}>{error}</div>}
    </div>
  );
}

// ─── Confirm dialog ──────────────────────────────────────────────────────────

function ConfirmDialog({ title, body, confirmLabel, danger, busy, onConfirm, onCancel }) {
  return (
    <ModalShell onClose={busy ? null : onCancel} narrow>
      <div style={{ ...modalTitle, marginBottom: 8 }}>{title}</div>
      <div style={{ color: TEXT_2, fontSize: 13, marginBottom: 18 }}>{body}</div>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={onCancel} disabled={busy} style={{ ...secondaryBtn, flex: 1, opacity: busy ? 0.5 : 1 }}>
          Cancel
        </button>
        <button onClick={onConfirm} disabled={busy}
                style={{ ...(danger ? dangerBtn : primaryBtn), flex: 1, cursor: busy ? "default" : "pointer" }}>
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}

// ─── Shared shell / banners ──────────────────────────────────────────────────

function ModalShell({ onClose, narrow, children }) {
  return (
    <div onClick={onClose || undefined}
         style={{ position: "fixed", inset: 0, zIndex: 10000,
                  background: "rgba(0,0,0,.65)", backdropFilter: "blur(6px)",
                  display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()}
           style={{ width: "100%", maxWidth: narrow ? 340 : 420,
                    background: "#1c1c1e", border: `1px solid ${DIVIDER}`,
                    borderRadius: 16, padding: 20, fontFamily: FONT, color: "#fff",
                    maxHeight: "85vh", overflowY: "auto" }}>
        {children}
      </div>
    </div>
  );
}

function ErrorBanner({ children, onDismiss }) {
  return (
    <div style={{ background: "rgba(255,69,58,.1)", border: `1px solid ${RED}`,
                  borderRadius: 10, padding: "10px 12px", color: RED, fontSize: 13,
                  display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
                  marginBottom: 16 }}>
      <div style={{ flex: 1 }}>{children}</div>
      <button onClick={onDismiss} style={{ background: "transparent", border: "none", color: RED, cursor: "pointer", fontSize: 18, padding: "0 4px" }}>×</button>
    </div>
  );
}

// ─── Icons ───────────────────────────────────────────────────────────────────

function ChevronRight() {
  return (
    <svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke={TEXT_3} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="2 2 8 8 2 14"/>
    </svg>
  );
}
function ChevronLeft() {
  return (
    <svg width="10" height="16" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="8 2 2 8 8 14"/>
    </svg>
  );
}
function LockIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={TEXT_2} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

// ─── Inline style presets ────────────────────────────────────────────────────

const linkBtn      = { background: "transparent", border: "none", color: BLUE, cursor: "pointer", fontSize: 15, padding: "4px 4px", fontFamily: FONT };
const primaryBtn   = { background: BLUE, color: "#fff", border: "none", borderRadius: 10, padding: "10px 16px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: FONT };
const secondaryBtn = { background: "transparent", border: `1px solid ${TEXT_3}`, color: "#fff", borderRadius: 10, padding: "10px 16px", fontSize: 14, fontWeight: 500, cursor: "pointer", fontFamily: FONT };
const dangerBtn    = { background: RED, color: "#fff", border: "none", borderRadius: 10, padding: "10px 16px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: FONT };
const tappableRow  = { width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "13px 16px", background: "transparent", border: "none", color: "#fff", cursor: "pointer", fontSize: 15, fontFamily: FONT };
const textInput    = { width: "100%", boxSizing: "border-box", background: "#2c2c2e", border: "none", borderRadius: 9, padding: "10px 12px", color: "#fff", fontSize: 15, fontFamily: FONT, outline: "none" };
const modalTitle   = { fontSize: 17, fontWeight: 600, marginBottom: 6 };
