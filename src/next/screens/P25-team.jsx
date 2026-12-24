// ─── TEAM: STAFF ACCOUNTS AND WHAT EACH PERSON MAY DO (P25-team) ─────────────
// Today's User Management (#admin/users), drawn again. Every read, write and
// check is the old screen's own, lifted word for word into
// components/UserManagement.engine.jsx: the list's one subscription to /users
// runs in TeamHost, one person's saves in useStaffDetailEngine. Only drawing is
// here, and the clean-up of what is typed, which today's inputs do themselves.
import React, { useEffect, useRef, useState } from "react";
import { PERMISSION_GROUPS } from "../../components/permissionCatalog";
import { accountSections, sectionName } from "../../components/sectionAccess";
import { SHOP_IDS, SHOP_LABELS } from "../../utils/stores";
import { listLocations } from "../../utils/networkRegistry";
import { PRESETS, ROLES, STOCK_WORK, useAddStaffEngine, useResetPinEngine, useStaffDetailEngine } from "../../components/UserManagement.engine.jsx";
import { useRoot } from "../engine";
import { NOT_TESTED, NotTested, mayWrite, ownerByEmail, useTeam } from "../hosts/P25-team.jsx";

/** The write job's own check at the start of its handler too, so Enter, a blur or a double tap cannot get round it. */
const guard = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn(...a); };
const offNote = (job) => (mayWrite(job) ? undefined : NOT_TESTED);
import { Alert, Button, Group, Icon, IconButton, Page, Row, Segmented, Sheet, SkeletonRows, State, Switch, showToast } from "../kit";
import { useNav } from "../nav";
import { CurrentAppRow, Field } from "../parts";
import { initials, useGrow } from "./shared";

const roleLabel = (role) => ROLES.find((r) => r.key === role)?.label || role || "—";
const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
// What today's inputs let through (UserManagement.jsx, AddStaffModal and ResetPinModal).
const NAME = (t) => t.slice(0, 50);
const USERNAME = (t) => t.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 30);
const PIN = (t) => t.replace(/\D/g, "").slice(0, 4);

/** The answer for anyone but the owner: today's NotAuthorized, without names. */
function NotAuthorized({ title }) {
  const nav = useNav();
  return <Page title={title}><State icon="warning" title="Not Authorized" text="Only the account owner can manage staff accounts." action={{ text: "Back to Home", onClick: () => nav.popToRoot() }} /></Page>;
}

/** A failed save says so at the top, and stays until it is closed: today's error banner with its ×. */
function useErrorToast(error, setError) {
  useEffect(() => { if (error) { showToast({ bad: true, text: error }, 0); setError(null); } }, [error, setError]);
}

/** "Saving…" while a part of the page is being written, then "Saved" for a moment. Always there, so nothing moves. */
const Head = ({ text, saving, saved }) => (
  <>{text}<span className={saving ? "nx-l3" : "nx-green"} style={{ float: "right", textTransform: "none", opacity: saving || saved ? 1 : 0 }} aria-live="polite">{saving ? "Saving…" : saved ? "Saved" : ""}</span></>
);

// ── The list ──
export function Team({ hash }) {
  const app = useRoot(), nav = useNav(), T = useTeam();
  const [addKey, setAddKey] = useState(0);
  const users = T?.users || [];
  const [n, end] = useGrow(users.length);
  // #admin/users/<uid> (a link to one person) opens that person, as today.
  const linked = useRef(false);
  useEffect(() => {
    const m = /^#admin\/users\/(.+)$/.exec(hash || "");
    if (m && !linked.current) { linked.current = true; nav.push("you.team.person", { uid: decodeURIComponent(m[1]) }); }
  }, [hash, nav]);
  if (!app) return <Page title="Team"><SkeletonRows n={8} photo={36} /></Page>;
  if (!ownerByEmail(app)) return <NotAuthorized title="Team" />;

  const add = <IconButton icon="plus" label="Add Staff" data-act="add-staff" disabled={!T} onClick={() => { setAddKey((k) => k + 1); T.setShowAdd(true); }} />;
  return (
    <Page title="Team" trail={add}>
      <CurrentAppRow screen="you.team" may={["grant-admin", "create-staff"].map(mayWrite)} />
      {T?.selfNeedsStock && (
        <Group footer="You have no stock role, so receiving and transfers are refused for your account.">
          <Row button title={T.granting ? "Granting…" : "Grant Yourself Admin Stock Access"} value={offNote("grant-admin")} disabled={T.granting || !mayWrite("grant-admin")} data-act="grant-self" onClick={guard("grant-admin", T.grantSelfStock)} />
        </Group>
      )}
      {!T || T.loading ? <SkeletonRows n={8} photo={36} />
        : !users.length ? <State icon="people" title="No Staff Accounts Shown" text="If you expected some, check the connection. Tap + to create an account." />
        : (
          <Group header={plural(users.length, "Member")} inset={64}>
            {users.slice(0, n).map((u) => <Person key={u.uid} u={u} onOpen={() => nav.push("you.team.person", { uid: u.uid })} />)}
            {end}
          </Group>
        )}
      {T && <AddStaffSheet key={addKey} open={!!T.showAdd} onClose={() => T.setShowAdd(false)} onCreated={(uid) => { T.setShowAdd(false); nav.push("you.team.person", { uid }); }} />}
    </Page>
  );
}

/** A long name or handle goes onto a second line rather than being cut off. */
const WRAP = { minWidth: 0, overflowWrap: "anywhere" };
/** A switch row fills the row's width, so each choice has room and its words stay clear of its edges. */
const SEG_FILL = { flex: 1, minWidth: 0 };
/** The tick of a pick-one row, always there and only shown when picked, so picking another never changes a row's size. */
const Tick = ({ on }) => <Icon name="check" size={20} className="nx-amber" style={{ opacity: on ? 1 : 0, flex: "none" }} aria-hidden="true" />;
/** A long name in the bar is cut at a width that leaves the Back button room for its words. */
const BarTitle = ({ text }) => <span style={{ display: "block", maxWidth: "min(calc(100vw - 184px), 560px)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", margin: "0 auto" }}>{text}</span>;

function Person({ u, onOpen }) {
  const count = Array.isArray(u.permissions) ? u.permissions.length : 0;
  const shop = u.destShop && SHOP_LABELS[u.destShop];
  return (
    <button type="button" className="nx-row nx-row--2" data-person={u.uid} onClick={onOpen}>
      <span className="nx-avatar" style={{ width: 36, height: 36, fontSize: 13 }} aria-hidden="true">{initials(u.displayName || "?")}</span>
      <span className="nx-row__t">
        <span style={WRAP}>{u.displayName || "(no name)"}</span>
        <span className="nx-t-fn nx-l2" style={WRAP}>{[`@${u.username || "?"}`, u.role ? roleLabel(u.role) : null, plural(count, "permission")].filter(Boolean).join(" · ")}</span>
      </span>
      {shop && <span className="nx-tag" title={`Restricted to ${shop}`}>{shop}</span>}
      <Icon name="chevron" size={15} className="nx-row__c" />
    </button>
  );
}

// ── Add staff ──
function AddStaffSheet({ open, onClose, onCreated }) {
  const A = useAddStaffEngine({ onClose, onCreated });
  useErrorToast(A.error, A.setError);
  return (
    <Sheet open={open} onClose={onClose} title="Add Staff" footer={<><Button busy={A.busy} disabled={!A.canSubmit || !mayWrite("create-staff")} data-act="create-staff" onClick={guard("create-staff", A.submit)}>Create Staff</Button>{!mayWrite("create-staff") && <NotTested />}</>}>
      <Group>
        <Field label="Name" value={A.displayName} onChange={A.setDisplayName} clean={NAME} maxLength={50} placeholder="e.g. Sam Example" autoFocus hint="What others see in lists" data-testid="add-name" />
        <Field label="Username" value={A.username} onChange={A.setUsername} clean={USERNAME} placeholder="e.g. sam" autoCapitalize="none" autoCorrect="off" spellCheck={false} error={A.fieldErr.username || null} hint="Lowercase letters, numbers and _. Used to sign in." data-testid="add-username" />
        <Field label="PIN" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} value={A.pin} onChange={A.setPin} clean={PIN} placeholder="••••" hint="4 digits. They use this to sign in." data-testid="add-pin" />
      </Group>
      <Group header="Quick Setup" footer="Fills the permissions and stock below with a typical set. Adjust anything after.">
        <div className="nx-row"><div style={SEG_FILL}><Segmented label="Quick Setup" options={PRESETS.map((r) => [r.key, r.label])} value={A.role} onChange={A.changeRole} /></div></div>
      </Group>
      <Group header="Stock: What They Can Change" footer="Pick one. It lets them actually change inventory. Quick Setup and the Stock permissions set it too.">
        {STOCK_WORK.map((o) => <Row key={o.key || "none"} title={o.label} sub={o.desc} right={<Tick on={(A.stockRole || "") === (o.key || "")} />} role="radio" aria-checked={(A.stockRole || "") === (o.key || "")} onClick={() => { A.setStockRole(o.key); A.setStockTouched(true); }} />)}
      </Group>
      {PERMISSION_GROUPS.map((g, i) => (
        <Group key={g.title} header={i ? g.title : `Permissions: ${g.title}`} footer={i ? undefined : "Defaults follow Quick Setup. Adjust as needed."}>
          {g.perms.map((p) => <PermRow key={p.key} p={p} on={A.permSet.has(p.key)} onChange={() => A.togglePerm(p.key)} />)}
        </Group>
      ))}
    </Sheet>
  );
}

function PermRow({ p, on, onChange, saved, off }) {
  return (
    <Row
      title={<>{p.label}{p.sensitive && <> <span className="nx-tag nx-red" style={{ height: 18, fontSize: 11 }}>Sensitive</span></>}</>}
      sub={p.desc}
      data-perm={p.key}
      right={<>{saved !== undefined && <Icon name="check" size={16} className="nx-green" style={{ opacity: saved ? 1 : 0 }} />}<Switch on={on} onChange={onChange} label={p.label} disabled={off} /></>}
    />
  );
}

// ── One person ──
export function TeamPerson({ uid }) {
  const app = useRoot(), T = useTeam();
  if (!app) return <Page title="Person" large={false}><SkeletonRows n={8} photo={29} /></Page>;
  if (!ownerByEmail(app)) return <NotAuthorized title="Person" />;
  if (!T || T.loading) return <Page title="Person" large={false}><SkeletonRows n={8} photo={29} /></Page>;
  const user = T.users.find((u) => u.uid === uid);
  if (!user) return <Page title="Person" large={false}><State icon="person" title="Not Found" text="That user no longer exists." /></Page>;
  return <PersonDetail key={user.uid} user={user} />;
}

function PersonDetail({ user }) {
  const nav = useNav();
  const D = useStaffDetailEngine({ user, onBack: () => nav.pop() });
  const [pinKey, setPinKey] = useState(0);
  useErrorToast(D.error, D.setError);
  // "Stock set to … so this works": today a line that turns green for 3 seconds; here a message, so nothing moves.
  useEffect(() => { if (D.stockHint) showToast({ icon: "check", text: D.stockHint }); }, [D.stockHint]);
  const name = user.displayName || "";
  const PERSON_JOBS = ["name", "quick-setup", "permission", "stock-level", "store-access", "division", "reset-pin", "delete"];
  const anyOff = PERSON_JOBS.some((j) => !mayWrite(j));
  const saved = (k) => D.savedKeys.has(k);
  const permsSaved = saved("permissions") || PERMISSION_GROUPS.some((g) => g.perms.some((p) => saved(p.key)));
  const permsSaving = PERMISSION_GROUPS.some((g) => g.perms.some((p) => D.savingKey === p.key)) || D.savingKey === "role";
  const destLabel = D.localDestShop && SHOP_LABELS[D.localDestShop];
  const now = !D.localSection && accountSections(D.registry, { ...user, destShop: D.localDestShop || null });
  const divisions = [1, 2].map((n) => ({ key: String(n), label: sectionName(D.registry, n), desc: listLocations(D.registry, { section: n }).map((l) => l.name).join(" · ") }))
    .concat([{ key: "both", label: "Both Divisions", desc: "For an admin who works across the whole network." }]);

  return (
    <Page title={<BarTitle text={name || "(no name)"} />} large={false}>
      <CurrentAppRow screen="you.team" may={PERSON_JOBS.map(mayWrite)} />
      {anyOff && <div className="nx-note" data-testid="not-tested"><span className="nx-t-fn nx-l2">{NOT_TESTED}: a change marked so is switched off until its same-writes test and review have passed.</span></div>}
      <Group header={<Head text="Name" saving={D.savingKey === "displayName"} saved={saved("displayName")} />} footer={mayWrite("name") ? `Signs in as @${user.username || "?"}` : `Signs in as @${user.username || "?"}. Name: ${NOT_TESTED}.`}>
        <NameField value={name} onSave={guard("name", D.setDisplayName)} disabled={!mayWrite("name")} />
      </Group>

      <Group header={<Head text="Quick Setup" saving={D.savingKey === "role"} saved={saved("role")} />} footer={mayWrite("quick-setup") ? "Fills the switches and stock below with a typical set. It grants nothing by itself." : `Fills the switches and stock below with a typical set. ${NOT_TESTED}.`}>
        <div className="nx-row" aria-disabled={!mayWrite("quick-setup") || undefined} style={mayWrite("quick-setup") ? undefined : { opacity: 0.4, pointerEvents: "none" }}><div style={SEG_FILL}><Segmented label="Quick Setup" options={PRESETS.map((r) => [r.key, r.label])} value={D.localRole} onChange={guard("quick-setup", D.onTapRole)} /></div></div>
      </Group>

      {PERMISSION_GROUPS.map((g, i) => (
        <Group key={g.title} header={i ? g.title : <Head text={`Permissions: ${g.title}`} saving={permsSaving} saved={permsSaved} />}
          footer={i === PERMISSION_GROUPS.length - 1 ? "Staff management is for the account owner only and cannot be granted here." : i === 0 && !mayWrite("permission") ? `Switches: ${NOT_TESTED}.` : undefined}>
          {g.perms.map((p) => <PermRow key={p.key} p={p} on={D.permSet.has(p.key)} saved={saved(p.key)} off={!mayWrite("permission")} onChange={guard("permission", (next) => D.togglePermission(p.key, next))} />)}
        </Group>
      ))}

      <Group header={<Head text="Stock: What They Can Change" saving={D.savingKey === "stockRole"} saved={saved("stockRole")} />}
        footer="Pick one level: the till and the database enforce it as one. It is set for you when you switch on a Stock permission above.">
        {STOCK_WORK.map((o) => <Row key={o.key || "none"} title={o.label} sub={o.desc} right={<Tick on={(D.localStockRole || "") === (o.key || "")} />} role="radio" aria-checked={(D.localStockRole || "") === (o.key || "")} data-stock={o.key || "none"} value={offNote("stock-level")} disabled={!mayWrite("stock-level")} onClick={guard("stock-level", () => D.setStockRole(o.key))} />)}
      </Group>

      <Group header={<Head text="Store Access" saving={D.savingKey === "destShop"} saved={saved("destShop")} />}
        footer={destLabel ? `Sees and acts on ${destLabel} orders only, enforced at the database. Keep warehouse and admin on All Stores.` : "All stores, no restriction (right for warehouse and admin). Pick a shop to lock a store assistant to one store."}>
        {[{ id: "", label: "All Stores (No Restriction)" }, ...SHOP_IDS.map((id) => ({ id, label: SHOP_LABELS[id] }))].map((o) => (
          <Row key={o.id || "none"} title={o.label} right={<Tick on={(D.localDestShop || "") === o.id} />} role="radio" aria-checked={(D.localDestShop || "") === o.id} data-shop={o.id || "all"} value={offNote("store-access")} disabled={!mayWrite("store-access")} onClick={guard("store-access", () => D.chooseDestShop(o.id))} />
        ))}
      </Group>

      <Group header={<Head text="Division" saving={D.savingKey === "sections"} saved={saved("sections")} />}
        footer={D.localSection
          ? `Sees and works in ${D.localSection === "both" ? "both divisions" : sectionName(D.registry, Number(D.localSection))}. Central is always visible.`
          : now.length === 1 ? `Not set: follows Store Access above, so ${sectionName(D.registry, now[0])} only.` : "Not set: sees both divisions, as every account did before divisions. Pick one to limit this account."}>
        {divisions.map((o) => <Row key={o.key} title={o.label} sub={o.desc || undefined} right={<Tick on={(D.localSection || "") === o.key} />} role="radio" aria-checked={(D.localSection || "") === o.key} data-division={o.key} value={offNote("division")} disabled={!mayWrite("division")} onClick={guard("division", () => D.chooseSection(o.key))} />)}
      </Group>

      <Group header="Security">
        <Row button title="Reset PIN" chevron value={offNote("reset-pin")} disabled={!mayWrite("reset-pin")} data-act="reset-pin" onClick={guard("reset-pin", () => { setPinKey((k) => k + 1); D.setShowResetPin(true); })} />
      </Group>
      <Group>
        <Row red title="Delete User" value={offNote("delete")} disabled={!mayWrite("delete")} data-act="delete-user" onClick={guard("delete", () => D.setShowConfirmDelete(true))} />
      </Group>

      <Alert open={!!D.pendingRole} title={`Apply the ${roleLabel(D.pendingRole)} preset?`}
        message="This replaces the current permissions and stock role with the ones for that role. You can still fine-tune afterwards."
        buttons={[{ text: "Cancel", onClick: () => D.setPendingRole(null) }, { text: "Apply Preset", bold: true, disabled: !mayWrite("quick-setup"), onClick: guard("quick-setup", () => D.applyRolePreset(D.pendingRole)) }]} />
      <Alert open={D.showConfirmDelete} title={`Delete ${name}?`} message="This cannot be undone. They will lose access immediately."
        buttons={[{ text: "Cancel", disabled: D.busy, onClick: () => { if (!D.busy) D.setShowConfirmDelete(false); } }, { text: D.busy ? "Deleting…" : "Delete", red: true, bold: true, disabled: D.busy || !mayWrite("delete"), onClick: guard("delete", D.handleDelete) }]} />
      <ResetPinSheet key={pinKey} open={D.showResetPin} userName={name} busy={D.busy} onClose={() => D.setShowResetPin(false)} onSave={guard("reset-pin", D.handleResetPin)} />
    </Page>
  );
}

/** Today's name edit: saved when the field is left or Return is pressed, Escape puts it back. */
function NameField({ value, onSave, disabled }) {
  const [draft, setDraft] = useState(value), el = useRef(null), undo = useRef(false);
  useEffect(() => { setDraft(value); }, [value]);
  return (
    <Field label="Name" value={draft} onChange={setDraft} clean={NAME} placeholder="Display name" inputRef={el} data-testid="staff-name" disabled={disabled} clear={false}
      onEnter={() => el.current?.blur()}
      onKeyDown={(e) => { if (e.key === "Escape") { undo.current = true; setDraft(value); e.currentTarget.blur(); } }}
      onBlur={() => { if (undo.current) { undo.current = false; return; } onSave(draft); }} />
  );
}

function ResetPinSheet({ open, userName, busy, onClose, onSave }) {
  const R = useResetPinEngine({ userName, busy, onClose, onSave });
  return (
    <Sheet open={open} onClose={onClose} title="Reset PIN" detent="content" footer={<><Button busy={busy} disabled={!R.canSave || !mayWrite("reset-pin")} data-act="save-pin" onClick={R.submit}>Save PIN</Button>{!mayWrite("reset-pin") && <NotTested />}</>}>
      <Group footer={`Enter a new 4-digit PIN for ${userName || "this person"}. They sign in with it at once.`}>
        <Field label="New PIN" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} value={R.pin} onChange={R.setPin} clean={PIN} placeholder="••••" autoFocus error={R.error || null} onEnter={() => R.submit()} data-testid="new-pin" />
      </Group>
    </Sheet>
  );
}
