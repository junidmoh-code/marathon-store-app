// ─── ORDER ALERTS — WHO GETS TOLD, AND ABOUT WHICH HUB ───────────────────────
// The one screen where notification recipients are decided. Super-admin only,
// hash-routed at /#admin/notifications.
//
// ── WHAT IT HAS TO SHOW, AND WHY EACH IS DELIBERATE ─────────────────────────
//
//   EVERY PERSON, not the ones with a stockRole. Of 35 accounts, 9 carry no
//   stockRole at all and several carry no destShop. Under the model this
//   replaces those people were invisible to the whole feature — they had no
//   role default, so nothing resolved for them, and nobody could tell. They
//   are exactly the accounts most likely to need an explicit decision, so
//   filtering the list by any field would hide the people the screen exists
//   for. Their missing fields are shown as missing, never used to exclude them.
//
//   THE ONE EXCLUSION IS TILL LOGINS, and it is a positive identification, not
//   a filter: the POS app shares this Firebase project and writes a /users
//   record for every till login, which arrives with stockRole "pos" and NO
//   store-app identity at all — so nine rows on this screen were named after a
//   raw Firebase uid, for accounts with no browser to notify. They are not
//   people and cannot receive anything. The predicate and the reason a
//   stockRole test alone is wrong (it would hide Zee) live in
//   src/push/staffRoster.js. Anything ambiguous still shows.
//
//   WHETHER A DEVICE CAN ACTUALLY BE REACHED. An assignment to somebody with no
//   live push token is a decision that will never produce a notification —
//   silently, and indistinguishably from the feature being broken. That happens
//   for real reasons (the person has never granted the browser permission, or
//   is on an iPhone that is not installed to the Home Screen), and there is no
//   longer a switch for them to find, so the ONLY place it can surface is here.
//   A row therefore says "no device" and an assignment on such a row is flagged
//   rather than merely stored.
//
//   AND WHETHER THEY HAVE SILENCED THEMSELVES. Staff have a switch again — a
//   MUTE, not an opt-in (src/push/pushMute.js). It grants nothing and cannot
//   put anybody in a hub, but it can take them out of a send, which means an
//   assignment made here can now be ignored at the other end. That is theirs to
//   choose and nothing on this screen can or should undo it. What it must not be
//   is INVISIBLE: an assignment going nowhere because somebody muted looks
//   exactly like an assignment going nowhere because the feature is broken, and
//   only one of those is worth chasing. So the row says "muted", the summary
//   counts the assigned ones, and the read fails on its own channel.
//
// ── GATING ──────────────────────────────────────────────────────────────────
// Three independent gates, and only the third one is enforcement:
//   1. the tile does not render (src/App.jsx, isSuperAdmin)
//   2. the route does not mount this component (src/App.jsx)
//   3. the RTDB rules refuse the write to /push_assignments and
//      /push_hub_audience for anybody but the super-admin email
//      (PUSH-ASSIGNMENT-RULES-DEPLOY.md)
// 1 and 2 are UI, and UI is bypassable — a hand-typed hash, a stale bundle.
// The component re-checks the same condition as the route (so deleting either
// still leaves a working client gate), but the answer to "can a non-admin write
// an assignment" is 3, and only 3.
//
// ── WHAT IT READS, AND WHY IT IS SHAPED LIKE THIS ───────────────────────────
// ONE-SHOT reads on open, never a subscription: this screen is opened by one
// person occasionally, and a `get()` rather than an `onValue()` means closing
// the tab ends the cost. Saves reconcile optimistically against the local
// mirror, so nothing needs a live listener to stay honest.
//
//   /users              the roster. There is no other index of staff. Read in
//                       BOUNDED PAGES (src/push/pagedRead.js), not as one
//                       unbounded node fetch.
//   /push_assignments   the decisions. Same paged read.
//   /push_tokens/{uid}  ONE READ PER ROW. Not the node.
//   /push_mutes/{uid}/muted
//                       ONE LEAF PER ROW. Not the node, and not even the
//                       record — the leaf is a single boolean.
//
// ── WHY /push_tokens IS READ ONE UID AT A TIME ──────────────────────────────
// This screen shipped reading `push_tokens` whole, and it had never worked:
// the live rules put .read on `push_tokens/$uid` and NOTHING on the node above
// it, so the whole-node read was refused for everybody — the account owner
// included. It sat inside a Promise.all with the two reads that DO succeed, so
// one refusal rejected all three, and a screen whose /users read had already
// come back fine reported "0 of 0 assigned" under an error banner.
//
// The lesson is not "widen the rule". A node-level .read on /push_tokens would
// make the whole-node fetch legal and would still be the wrong read: it would
// hand the client every device token in the business to count the ones next to
// 35 names. The read is now per-uid, which is bounded by the roster and needs
// only the admin to be allowed at the SAME per-uid path the owner already is
// (PUSH-TOKENS-ADMIN-READ-RULE.md).
//
// ── THREE FAILURES, THREE ANSWERS, NEVER ONE catch ──────────────────────────
// The three reads fail independently and mean different things, so they are
// settled independently:
//
//   the roster fails  → there is no screen. The banner stands and the list is
//                       NOT rendered as empty, because an empty list says
//                       "nobody is on staff" when the truth is "I could not
//                       look".
//   assignments fail  → the names are real but every switch would render off,
//                       which reads as "nobody is assigned". The count says so
//                       instead of showing 0, and the switches are disabled:
//                       toggling from an unknown baseline would write one hub
//                       and silently clear the other.
//   tokens fail       → the only thing lost is "can this person be reached".
//                       The list still works. Those rows say "device unknown"
//                       rather than "no device", which is a different claim.
//   mutes fail        → the only thing lost is "is this person silencing it".
//                       Those rows say "mute unknown" rather than nothing at
//                       all, because a blank would read as "not muted".
//
// This is what makes the screen usable BEFORE the per-uid token rule or the
// /push_mutes rule is pasted: the staff list loads, assignments load, and each
// enrichment column separately says it does not know.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get, ref, update } from "firebase/database";
import { database } from "../firebase";
import { serverNowMs } from "../utils/serverTime";
import { readByKeyPages } from "./pagedRead";
import { partitionRoster } from "./staffRoster";
import { isMuted, pushMuteFlagPath } from "./pushMute";
import {
  PUSH_ASSIGNMENTS_PATH,
  pushHubsFor,
  pushHubLabel,
  assignedHubs,
  assignmentUpdates,
  isLegalKey,
} from "./pushAssignments";
import { hubSectionOf, PUSH_SHOPS } from "./pushHubs";
import { useNetwork } from "../utils/useNetwork";
import { accountSections, sectionRecord, sectionName } from "../components/sectionAccess";
// The one super-admin identity the rest of the admin surface uses.
import { isSuperAdmin as isSuperAdminEmail } from "../config/superAdmins";
/*@engine*/
import {
  hubInSections, usePushAssignmentsEngine, useAlertRowEngine,
} from "./PushAssignmentsCard.engine.jsx";
export {
  hubGroups, cardHubsFor,
} from "./PushAssignmentsCard.engine.jsx";
/*@engine end*/
/*@lifted core1: hubGroups, cardHubsFor (PushAssignmentsCard.engine.jsx)*/

const FONT    = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
const CARD    = "#1c1c1e";
const DIVIDER = "rgba(84,84,88,.5)";
const BLUE    = "#4A7FFF";
const GREEN   = "#34C759";
const AMBER   = "#F5A623";
const TEXT_2  = "#8e8e93";

export default function PushAssignmentsCard({ authUser, onExit }) {
  // GATE 2 of 3 — see the header. An independent check, not a re-read of the
  // route's decision: this component refuses to render for anyone else even if
  // it is mounted by mistake.
  if (!authUser || !isSuperAdminEmail(authUser.email)) {
    return (
      <div style={{ minHeight: "100vh", background: "#000", color: TEXT_2, fontFamily: FONT, display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
        <div>
          <div style={{ fontSize: 15, color: "#fff", fontWeight: 700, marginBottom: 8 }}>Not authorised</div>
          <div style={{ fontSize: 13, lineHeight: 1.5 }}>Order alerts are assigned by the account owner.</div>
          <button onClick={onExit} style={{ marginTop: 18, background: "transparent", border: 0, color: BLUE, fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer" }}>Back</button>
        </div>
      </div>
    );
  }
  return <PushAssignmentsAuthed onExit={onExit} />;
}

function PushAssignmentsAuthed({ onExit }) {/*@lifted usePushAssignmentsEngine (PushAssignmentsCard.engine.jsx)*/
  const {
    rows, loadError, assignError, tokensError, mutesError, rosterTruncated, hiddenPos, saving, savedAt, search, setSearch, loading, registry, groups,
    load, toggleHub, filtered, failedNames, assignedCount, undeliverable, silenced,
  } = usePushAssignmentsEngine({ onExit });/*@back*/

  return (
    <div style={{ minHeight: "100vh", background: "#000", fontFamily: FONT, color: "#fff", paddingBottom: 60 }}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "44px 14px 0" }}>
        <button onClick={onExit} style={{ background: "transparent", border: 0, color: BLUE, fontSize: 15, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", padding: "6px 0", marginBottom: 10 }}>
          ‹ Back
        </button>

        <h1 style={{ fontSize: 26, fontWeight: 800, margin: "0 0 6px", letterSpacing: "-.02em" }}>Order alerts</h1>
        <p style={{ fontSize: 13, lineHeight: 1.55, color: TEXT_2, margin: "0 0 18px" }}>
          Choose who is alerted when a shop places an order, and for which hub — and, under Website picks, which shop staff are nudged about a website pick waiting on their floor.
          Nobody is alerted unless you switch a hub on here — staff have no
          setting of their own. Someone on more than one hub hears about each of
          them.
        </p>

        {loadError && (
          <div style={{ margin: "0 0 14px", padding: "11px 13px", borderRadius: 11, background: "rgba(245,166,35,.1)", border: "1px solid rgba(245,166,35,.3)", color: AMBER, fontSize: 12.5, lineHeight: 1.5 }}>
            Could not read the staff list, so this screen may be showing nothing
            rather than nobody. {loadError}
          </div>
        )}

        {assignError && (
          <div style={{ margin: "0 0 14px", padding: "11px 13px", borderRadius: 11, background: "rgba(245,166,35,.1)", border: "1px solid rgba(245,166,35,.3)", color: AMBER, fontSize: 12.5, lineHeight: 1.5 }}>
            These are the real staff accounts, but who is already assigned could
            not be read — the switches below show nothing known, not nobody
            assigned. They are locked until it can be read, because switching
            one from an unknown starting point would quietly clear the other
            hub. {assignError}
          </div>
        )}

        {tokensError && (
          <div style={{ margin: "0 0 14px", padding: "11px 13px", borderRadius: 11, background: "rgba(245,166,35,.1)", border: "1px solid rgba(245,166,35,.3)", color: AMBER, fontSize: 12.5, lineHeight: 1.5 }}>
            Assignments work, but this screen cannot see whose device can
            actually be reached, so every row says “device unknown”.
            {" "}{tokensError} (PUSH-TOKENS-ADMIN-READ-RULE.md)
          </div>
        )}

        {mutesError && (
          <div style={{ margin: "0 0 14px", padding: "11px 13px", borderRadius: 11, background: "rgba(245,166,35,.1)", border: "1px solid rgba(245,166,35,.3)", color: AMBER, fontSize: 12.5, lineHeight: 1.5 }}>
            Assignments work, but this screen cannot see who has muted their own
            alerts, so no row can say. Somebody assigned here may be silencing
            it at their end without this screen showing it.
            {" "}{mutesError} (PUSH-MUTE-RULE-DEPLOY.md)
          </div>
        )}

        {rosterTruncated && (
          <div style={{ margin: "0 0 14px", padding: "11px 13px", borderRadius: 11, background: "rgba(245,166,35,.1)", border: "1px solid rgba(245,166,35,.3)", color: AMBER, fontSize: 12.5, lineHeight: 1.5 }}>
            There are more staff accounts than this screen reads in one go, so
            this is not the whole list and somebody may be missing from it.
            Nobody has been assigned or unassigned by that. This needs a change
            to the screen, not a setting.
          </div>
        )}

        {failedNames.length > 0 && (
          <div style={{ margin: "0 0 14px", padding: "11px 13px", borderRadius: 11, background: "rgba(245,166,35,.1)", border: "1px solid rgba(245,166,35,.3)", color: AMBER, fontSize: 12.5, lineHeight: 1.5 }}>
            {failedNames.join(", ")} did not save, and {failedNames.length > 1 ? "those rows have" : "that row has"} been
            put back. If this is the first time, the RTDB rules for
            /push_assignments and /push_hub_audience have not been published yet
            (PUSH-ASSIGNMENT-RULES-DEPLOY.md).
          </div>
        )}

        {rows !== null && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "0 0 14px", fontSize: 12, color: TEXT_2 }}>
            {assignedCount === null ? (
              <span style={{ color: AMBER }}>{rows.length} accounts · assignments could not be read</span>
            ) : (
              <span><strong style={{ color: "#fff" }}>{assignedCount}</strong> of {rows.length} assigned</span>
            )}
            {hiddenPos > 0 && (
              // Stated, not silent. A row quietly missing from this screen is
              // a person who can never be assigned and nobody would know to
              // look for.
              <span>
                {hiddenPos} till login{hiddenPos > 1 ? "s" : ""} not shown
              </span>
            )}
            {undeliverable > 0 && (
              <span style={{ color: AMBER }}>
                <strong>{undeliverable}</strong> assigned with no device — they will not receive anything
              </span>
            )}
            {silenced > 0 && (
              // A SEPARATE SENTENCE FROM "no device", because it is a separate
              // situation with a separate answer: that person's phone works and
              // they have chosen quiet. Nothing here can or should undo it —
              // the line exists so an assignment that is going nowhere is not
              // mistaken for one that is landing.
              <span style={{ color: AMBER }}>
                <strong>{silenced}</strong> assigned but muted — they have switched their own alerts off
              </span>
            )}
          </div>
        )}

        {!(rows === null && loadError) && (
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search staff"
          style={{ width: "100%", boxSizing: "border-box", marginBottom: 14, padding: "11px 13px", borderRadius: 11, border: `1px solid ${DIVIDER}`, background: CARD, color: "#fff", fontSize: 14, fontFamily: "inherit", outline: "none" }}
        />
        )}

        {rows === null && loadError ? (
          // NOT an empty list. "No staff accounts match that" over a failed
          // read is the screen asserting something it does not know.
          <div style={{ color: AMBER, fontSize: 13, lineHeight: 1.6, padding: "26px 4px" }}>
            The staff list could not be read, so there is nothing to show here —
            this is not an empty roster.
            <button onClick={load} disabled={loading} style={{ display: "block", marginTop: 12, background: "transparent", border: 0, color: BLUE, fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: "pointer", padding: 0 }}>
              Try again
            </button>
          </div>
        ) : rows === null ? (
          <div style={{ color: TEXT_2, fontSize: 13, padding: "26px 4px" }}>Loading staff accounts…</div>
        ) : filtered.length === 0 ? (
          <div style={{ color: TEXT_2, fontSize: 13, padding: "26px 4px" }}>No staff accounts match that.</div>
        ) : (
          <div style={{ borderRadius: 14, overflow: "hidden", background: CARD, border: `1px solid ${DIVIDER}` }}>
            {filtered.map((row, i) => (
              <StaffRow
                key={row.uid}
                row={row}
                last={i === filtered.length - 1}
                busy={!!saving[row.uid]}
                locked={!!assignError}
                saved={savedAt[row.uid] && Date.now() - savedAt[row.uid] < 2200}
                groups={groups}
                registry={registry}
                onToggle={(hub) => toggleHub(row.uid, hub)}
              />
            ))}
          </div>
        )}

        <p style={{ fontSize: 11.5, lineHeight: 1.6, color: "rgba(233,238,255,.34)", margin: "18px 2px 0" }}>
          “No device” means that person’s browser has never been given permission
          to show alerts, so nothing can reach them yet — assigning them stores
          the decision but sends nothing until they open the app and switch
          “New order alerts” on at the bottom of their home screen.
          {" "}“Muted” is different: their device works and they have switched
          those alerts off themselves. Only they can switch them back on. You
          cannot mute anybody from here, and nobody can assign themselves a hub
          from there.
        </p>
      </div>
    </div>
  );
}
/*@lifted core2: hubInSections (PushAssignmentsCard.engine.jsx)*/

function StaffRow({ row, last, busy, saved, locked, groups, registry, onToggle }) {/*@lifted useAlertRowEngine (PushAssignmentsCard.engine.jsx)*/
  const {
    bits, sections, scopeText,
  } = useAlertRowEngine({ row, last, busy, saved, locked, groups, registry, onToggle });/*@back*/

  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 12, padding: "12px 14px",
      borderBottom: last ? "none" : `1px solid ${DIVIDER}`,
      opacity: busy ? 0.55 : 1, transition: "opacity .15s",
    }}>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span style={{ display: "block", fontSize: 14, fontWeight: 650, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {row.name}
          {saved && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: GREEN }}>Saved ✓</span>}
        </span>
        <span style={{ display: "block", fontSize: 11.5, color: TEXT_2, marginTop: 2 }}>
          {bits.join(" · ")}
          {" · "}
          {/* THREE STATES, NOT TWO. `null` is "the read did not come back",
              which is a different claim from "this person has no device" —
              flagging an assignment as undeliverable on a failed read would
              send Junid chasing a phone that is working fine. */}
          <span style={{ color: row.devices === null ? TEXT_2 : (row.devices > 0 ? GREEN : (row.hubs.length ? AMBER : TEXT_2)), fontWeight: row.devices > 0 ? 600 : 700 }}>
            {row.devices === null
              ? "device unknown"
              : row.devices > 0
                ? `${row.devices} device${row.devices > 1 ? "s" : ""}`
                : "no device"}
          </span>
          {/* THREE STATES AGAIN, and printed only when there is something to
              say. `false` — a successful read of somebody who has not muted
              themselves — is the ordinary case for almost every row and adding
              "not muted" to all of them would bury the handful that matter.
              `null` IS printed, because "I could not look" must never be shown
              as "they have not". */}
          {row.muted === true && (
            <>
              {" · "}
              <span style={{ color: AMBER, fontWeight: 700 }}>muted</span>
            </>
          )}
          {row.muted === null && (
            <>
              {" · "}
              <span style={{ color: TEXT_2, fontWeight: 700 }}>mute unknown</span>
            </>
          )}
          {/* WHY SOME SWITCHES ARE GREYED: this account is scoped to one
              section, and another section's hub cannot be switched on for it. */}
          {scopeText && (
            <>
              {" · "}
              <span data-section-scope="">{scopeText}</span>
            </>
          )}
        </span>
      </span>

      {/* ONE SWITCH PER HUB, UNDER ITS SECTION. The section caption is drawn
          only when there is more than one group to tell apart. */}
      <span style={{ display: "flex", flexDirection: "column", gap: 6, flex: "0 1 auto", alignItems: "flex-end" }}>
        {groups.map((group) => (
          <span key={group.section} data-hub-group={group.section} style={{ display: "flex", gap: 7, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
            {groups.length > 1 && (
              <span style={{ fontSize: 10.5, fontWeight: 700, color: TEXT_2, letterSpacing: ".04em", textTransform: "uppercase" }}>{group.name}</span>
            )}
            {group.hubs.map(({ id: hub, label }) => {
              const on = row.hubs.includes(hub);
              // Outside this account's section: cannot be switched ON. Still
              // tappable while it is on, so an old assignment can be cleared.
              const outside = !on && !hubInSections(registry, sections, hub);
              const off = locked || outside;
              return (
                <button
                  key={hub}
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`${label} alerts for ${row.name}`}
                  title={outside ? `${row.name} is not in ${group.name}` : undefined}
                  disabled={busy || off}
                  onClick={() => onToggle(hub)}
                  style={{
                    minWidth: 62, padding: "8px 10px", borderRadius: 10, cursor: busy ? "wait" : (off ? "not-allowed" : "pointer"),
                    opacity: off ? 0.45 : 1,
                    fontFamily: "inherit", fontSize: 12.5, fontWeight: 700,
                    color: on ? "#fff" : "rgba(233,238,255,.45)",
                    background: on ? "rgba(74,127,255,.3)" : "rgba(255,255,255,.045)",
                    border: `1px solid ${on ? "rgba(74,127,255,.62)" : "rgba(255,255,255,.1)"}`,
                    transition: "background .15s, border-color .15s, color .15s",
                  }}>
                  {label}
                </button>
              );
            })}
          </span>
        ))}
      </span>
    </div>
  );
}
