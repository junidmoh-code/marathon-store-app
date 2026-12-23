// ─── ENGINE of PushAssignmentsCard.jsx ───
// Moved out of PushAssignmentsCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// usePushAssignmentsEngine: who is alerted for which hub: the reads and the one write
// useAlertRowEngine: the line under one person's name
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { get, ref, update } from "firebase/database";
import { database } from "../firebase";
import { serverNowMs } from "../utils/serverTime";
import { readByKeyPages } from "./pagedRead";
import { partitionRoster } from "./staffRoster";
import { isMuted, pushMuteFlagPath } from "./pushMute";
import { PUSH_ASSIGNMENTS_PATH, pushHubsFor, pushHubLabel, assignedHubs, assignmentUpdates, isLegalKey } from "./pushAssignments";
import { hubSectionOf, PUSH_SHOPS } from "./pushHubs";
import { useNetwork } from "../utils/useNetwork";
import { accountSections, sectionRecord, sectionName } from "../components/sectionAccess";

/*@lift core1*/

// ── THE HUBS, GROUPED BY SECTION ─────────────────────────────────────────────
// Every hub in the network registry, under the section it belongs to. Section 2
// first, so Hub 1 and Hub 2 sit where they always have; Section 1 (Hub 3, the
// Concrete Stockroom) follows.
//   [{ section, name, hubs: [{ id, label }] }]
export function hubGroups(registry) {
  const out = [];
  for (const hub of pushHubsFor(registry)) {
    const section = hubSectionOf(registry, hub);
    let g = out.find((x) => x.section === section);
    if (!g) { g = { section, name: sectionName(registry, section), hubs: [] }; out.push(g); }
    g.hubs.push({ id: hub, label: pushHubLabel(registry, hub) });
  }
  out.sort((a, b) => b.section - a.section);
  // The shops whose staff pick website orders (Junid, 14 Nov 2026): one more group, "Website picks". Only the order
  // agent's 2-hour nudge reads these; store orders still fan out to hubs only.
  out.push({ section: "shops", name: "Website picks (shops)", hubs: PUSH_SHOPS.map((id) => ({ id, label: pushHubLabel(registry, id) })) });
  return out;
}
/** Every id an assignment may name on this card: the registry's hubs, then the website-pick shops. */
export const cardHubsFor = (registry) => [...pushHubsFor(registry), ...PUSH_SHOPS.filter((h) => !pushHubsFor(registry).includes(h))];/*@end core1*/
/*@lift core2*/

/** May this account be alerted about this hub at all? A hub with no section
 *  (none today) is open to everyone. */
function hubInSections(registry, sections, hub) {
  // A website-pick shop belongs to its own section (Pine and Concrete to Section 1, PE and Trophy to Section 2).
  const s = PUSH_SHOPS.includes(hub) ? (registry?.locations?.[hub]?.section ?? null) : hubSectionOf(registry, hub);
  return s === null || (sections || []).includes(s);
}/*@end core2*/

export {
  hubInSections,
};

export function usePushAssignmentsEngine({ onExit }) {/*@lift usePushAssignmentsEngine*/
  const [rows, setRows] = useState(null);       // null = still loading
  // ── TWO ERROR CHANNELS, NOT ONE STRING ───────────────────────────────────
  // A single shared message meant any successful save cleared it — so row A's
  // refusal was erased the moment row B saved, and the reason A had rolled back
  // was gone while A's switch sat off with no explanation. Rows save
  // concurrently (only the saving row is disabled), so this is reachable by two
  // ordinary taps (found by the second-opinion reviewer on PR #573).
  //
  // A failure is therefore remembered PER ROW and cleared only by THAT row's
  // own success. The load failure is its own channel because it is a different
  // fact about a different thing, and a row save must never be able to erase
  // "the staff list could not be read".
  const [loadError, setLoadError] = useState(null);
  // Assignments and device counts fail SEPARATELY from the roster and mean
  // separate things — see the header. `null` is "fine", a string is the reason.
  const [assignError, setAssignError] = useState(null);
  const [tokensError, setTokensError] = useState(null);
  // ── A FOURTH FACT, AND A FOURTH CHANNEL ──────────────────────────────────
  // Whether somebody has MUTED themselves fails separately from whether they
  // have a device, and means something different: "no device" is a browser
  // that was never given permission, "muted" is a person who was and switched
  // it off. Sharing a banner between them would report one as the other.
  const [mutesError, setMutesError] = useState(null);
  // ONE FLAG PER FACT. These were briefly a single `truncated` boolean fed by
  // both reads, which meant a truncated ASSIGNMENTS read raised the ROSTER's
  // banner — telling Junid a staff account might be missing when every one of
  // them was present and only the decisions were partial. Two different
  // sentences about two different nodes need two different flags.
  const [rosterTruncated, setRosterTruncated] = useState(false);
  const [hiddenPos, setHiddenPos] = useState(0);   // till logins left off the list
  const [failedUids, setFailedUids] = useState({});   // uid → true while its last save was refused
  const [saving, setSaving] = useState({});     // uid → true while a write is in flight
  const [savedAt, setSavedAt] = useState({});   // uid → ms, drives the "Saved ✓" pulse
  const [search, setSearch] = useState("");

  // ── ONLY THE NEWEST LOAD MAY WRITE STATE ─────────────────────────────────
  // `load` awaits several times before it calls setRows, and it can be running
  // twice at once: React StrictMode double-invokes mount effects (src/main.jsx
  // wraps the app in one), and "Try again" calls it directly. Two overlapping
  // runs both finish with a plain setRows, so the one that RESOLVES last wins
  // regardless of which STARTED last — an older run can therefore replace a
  // newer render, including reverting a hub the admin has just switched on and
  // whose write already landed. No warning would appear, because from the
  // screen's point of view nothing failed.
  //
  // Every run takes a ticket. A run whose ticket is stale writes nothing.
  const loadGen = useRef(0);
  const [loading, setLoading] = useState(false);

  // ── THE HUB LIST IS THE REGISTRY'S ───────────────────────────────────────
  // Read once here and handed to everything below: which switches a row has,
  // which hubs a record is read for, and which hubs a save writes and CLEARS.
  // Until /network answers this is the built-in registry, which already holds
  // every hub there is today.
  const { registry } = useNetwork();
  const groups = useMemo(() => hubGroups(registry), [registry]);
  const allHubs = useMemo(() => cardHubsFor(registry), [registry]);
  // The load reads each record FOR this list, so it runs again if the list
  // itself changes (a hub added on the Network card) — keyed on the ids, not on
  // the registry object, so an unrelated registry edit reloads nothing.
  const hubKey = allHubs.join("|");

  const load = useCallback(async () => {
    const gen = ++loadGen.current;
    const live = () => loadGen.current === gen;
    setLoading(true);
    setLoadError(null); setAssignError(null); setTokensError(null); setMutesError(null); setRosterTruncated(false); setHiddenPos(0);

    // The two node reads are independent, so neither waits on the other and
    // neither can reject the other. allSettled, not all: that IS the bug.
    const [usersRes, assignRes] = await Promise.allSettled([
      readByKeyPages(ref(database, "users")),
      readByKeyPages(ref(database, PUSH_ASSIGNMENTS_PATH)),
    ]);

    // ── THE ROSTER IS THE SCREEN ───────────────────────────────────────────
    // Without it there is nothing to show, and `rows` deliberately stays null
    // so the render puts up the "could not read" state rather than the "no
    // staff accounts match that" empty state. Those are different sentences
    // about different worlds.
    if (!live()) return;
    if (usersRes.status !== "fulfilled") {
      const e = usersRes.reason;
      console.error("[push] could not load the staff roster:", e);
      setLoadError(e && e.message ? e.message : "Could not load staff accounts.");
      setRows(null);
      setLoading(false);
      return;
    }
    const users = usersRes.value.data;
    if (!usersRes.value.complete) setRosterTruncated(true);

    let assignments = Object.create(null);
    // ── A PARTIAL ASSIGNMENT READ IS AN UNKNOWN ONE ────────────────────────
    // Truncation of the ROSTER is merely a short list, and the banner says so.
    // Truncation of the ASSIGNMENTS is different in kind: a uid whose record
    // fell past the boundary is absent from what we read, `assignedHubs`
    // returns [] for it, and the row renders "not assigned" for somebody who
    // is. Tapping that row writes BOTH hubs and clears the real assignment we
    // never saw. That is the same unknown baseline as an outright refusal, so
    // it takes the same answer: say so, and lock the switches.
    let assignOk = false;
    if (assignRes.status === "fulfilled" && assignRes.value.complete) {
      assignments = assignRes.value.data;
      assignOk = true;
    } else if (assignRes.status === "fulfilled") {
      setAssignError("There are more assignments than this screen reads in one go, so what is already set cannot be shown in full.");
    } else {
      const e = assignRes.reason;
      console.error("[push] could not load assignments:", e);
      setAssignError(e && e.message ? e.message : "Could not read who is assigned.");
    }

    // ── WHO IS ON THE LIST ─────────────────────────────────────────────────
    // Two exclusions, both positive identifications, and neither is a filter on
    // a missing field: a uid that cannot be an RTDB path segment, and a POS
    // till login. The till logins are COUNTED on screen. The illegal-key one is
    // not, because a Firebase uid is always a legal key — it can only be
    // reached by a hand-written record, and a count of it would be a line of
    // interface nobody will ever see. Everything else is shown, however sparse.
    const candidates = Object.entries(users)
      // A uid that could not be a path segment cannot be assigned, and must
      // not be offered as if it could — the save would throw at the SDK.
      .filter(([uid]) => isLegalKey(uid))
      .map(([uid, rec]) => ({
        uid,
        record: rec,
        hubs: assignOk ? assignedHubs(assignments[uid], hubKey.split("|")) : [],
      }));
    const { visible, hiddenPosOnly } = partitionRoster(candidates);
    setHiddenPos(hiddenPosOnly);

    const list = visible
      .map(({ uid, record: rec, hubs }) => ({
        uid,
        name: String((rec && rec.displayName) || (rec && rec.username) || uid),
        email: (rec && rec.email) || null,
        // Shown, never consulted. They are on the row so Junid can tell one
        // Sipho from another — NOT because either one implies an
        // assignment. See src/push/pushAssignments.js.
        stockRole: (rec && rec.stockRole) || null,
        destShop: (rec && rec.destShop) || null,
        // What scopes this account to a section (User Management): its
        // sections map, allSections, and its shop lock. NOT an assignment
        // either — it only decides which hubs CAN be switched on: the fan-out
        // never sends a section's alerts to an account outside it. Kept as the
        // three fields and resolved against the registry when the row is drawn.
        scope: sectionRecord(rec),
        // null = not known yet / could not be read. NOT the same as 0.
        devices: null,
        // null = not known yet / could not be read. NOT the same as false.
        // "I could not look" and "they have not muted themselves" are
        // different sentences and the row prints them differently.
        muted: null,
        hubs,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    // The list is usable now. Devices are an enrichment and must never hold it
    // up or take it down.
    setRows(list);

    // ── DEVICES: ONE BOUNDED READ PER ROW ──────────────────────────────────
    // Bounded by the roster, in small batches so 35 rows do not open 35
    // sockets at once. Every one is settled: a refusal leaves that row's count
    // at null, which the row renders as "device unknown".
    const counts = Object.create(null);   // a uid may be "__proto__"; see pagedRead.js
    // ── AND WHETHER THEY HAVE SILENCED THEMSELVES ──────────────────────────
    // An assignment can now fail to arrive for a SECOND reason, and it is a
    // reason nobody but that person can see: they switched their own alerts
    // off. That is legitimate and it is theirs to choose — but an assignment
    // being ignored at the other end must be VISIBLE to the person who made
    // it, or it is exactly the silent non-delivery the device column exists
    // for, wearing a different hat.
    //
    // One bounded read per row at the LEAF (push_mutes/{uid}/muted), the same
    // shape and the same rule idiom as the token read beside it. Nothing above
    // $uid is read and no whole node is fetched.
    const mutes = Object.create(null);
    let anyRefused = false;
    // A captured FLAG, not the truthiness of what was captured: a rejection
    // whose reason is undefined would leave `firstRefusal` falsy for ever and
    // let a later batch's refusal quietly take its place.
    let firstRefusal = null;
    let refusalCaptured = false;
    // The mute read fails SEPARATELY. Its own flag and its own captured
    // refusal, for the same reason the roster and assignment failures have
    // theirs: a shared flag would raise the token banner for a mute refusal
    // and send Junid to the wrong rule.
    let muteRefused = false;
    let firstMuteRefusal = null;
    let muteRefusalCaptured = false;
    const BATCH = 8;
    for (let i = 0; i < list.length; i += BATCH) {
      if (!live()) return;
      const slice = list.slice(i, i + BATCH);
      // Both reads for a slice go together — 8 rows, 16 tiny reads — rather
      // than walking the list twice.
      const [settled, muteSettled] = await Promise.all([
        Promise.allSettled(slice.map((r) => get(ref(database, `push_tokens/${r.uid}`)))),
        Promise.allSettled(slice.map((r) => get(ref(database, pushMuteFlagPath(r.uid))))),
      ]);
      settled.forEach((res, j) => {
        if (res.status !== "fulfilled") {
          anyRefused = true;
          if (!refusalCaptured) { firstRefusal = res.reason; refusalCaptured = true; }
          return;
        }
        const v = res.value.val();
        counts[slice[j].uid] = v && typeof v === "object"
          ? Object.values(v).filter((d) => d && typeof d.token === "string").length
          : 0;
      });
      muteSettled.forEach((res, j) => {
        if (res.status !== "fulfilled") {
          muteRefused = true;
          if (!muteRefusalCaptured) { firstMuteRefusal = res.reason; muteRefusalCaptured = true; }
          return;
        }
        // isMuted, not a bare truthiness test: only a real boolean true is a
        // mute, exactly as the fan-out reads it (src/push/pushMute.js). A
        // successful read of an ABSENT leaf is a real answer — false — not an
        // unknown, because absence is the audible default for everybody.
        mutes[slice[j].uid] = isMuted(res.value.val());
      });
    }
    if (!live()) return;
    if (anyRefused) {
      console.error("[push] device counts unavailable — see PUSH-TOKENS-ADMIN-READ-RULE.md", firstRefusal);
      // NAMES THE LIKELY CAUSE, DOES NOT DIAGNOSE ONE. The refusal is not
      // inspected for a code, so a dropped connection reaches here too. Once
      // the rule IS published, a banner that flatly said "the rule is not
      // published yet" would send Junid to the console to fix something that
      // is already correct.
      setTokensError(firstRefusal && firstRefusal.message
        ? `The read was refused: ${firstRefusal.message}. If this is the first time, the per-uid rule below has not been published yet.`
        : "The read did not come back. If this is the first time, the per-uid rule below has not been published yet.");
    }
    if (muteRefused) {
      console.error("[push] mute states unavailable — see PUSH-MUTE-RULE-DEPLOY.md", firstMuteRefusal);
      setMutesError(firstMuteRefusal && firstMuteRefusal.message
        ? `The read was refused: ${firstMuteRefusal.message}. If this is the first time, the /push_mutes rule has not been published yet.`
        : "The read did not come back. If this is the first time, the /push_mutes rule has not been published yet.");
    }
    // Only `devices` and `muted` are touched. A hub the admin switched during
    // these awaits — or one that was rolled back by a refused write — survives
    // untouched.
    setRows((prev) => (prev === null ? prev
      : prev.map((r) => {
        const next = { ...r };
        if (r.uid in counts) next.devices = counts[r.uid];
        if (r.uid in mutes) next.muted = mutes[r.uid];
        return next;
      })));
    setLoading(false);
  }, [hubKey]);

  useEffect(() => { load(); }, [load]);

  const toggleHub = useCallback(async (uid, hub) => {
    // NO WRITE FROM AN UNKNOWN BASELINE. assignmentUpdates always writes BOTH
    // hubs — setting one and nulling the other is what stops a person moved
    // off Hub 2 from still hearing about it. If the read of /push_assignments
    // failed, every row's `hubs` is [] because we do not know, not because it
    // is empty, so a single tap would silently clear the other hub's real
    // assignment. The switches are disabled for this reason; the guard is here
    // as well because a disabled attribute is not enforcement.
    if (assignError) return;
    const row = (rows || []).find((r) => r.uid === uid);
    if (!row || saving[uid]) return;
    // A hub in a section this account is not scoped to can be switched OFF
    // (an assignment made before the account was scoped) but never ON: the
    // fan-out would not deliver it, and a switch that is on and silent is the
    // one state this screen exists to prevent. The switch is disabled too.
    if (!row.hubs.includes(hub) && !hubInSections(registry, accountSections(registry, row.scope), hub)) return;
    const next = row.hubs.includes(hub) ? row.hubs.filter((h) => h !== hub) : [...row.hubs, hub];

    // Optimistic, then reconciled — the same feel as User Management. A failed
    // write puts the row BACK rather than leaving a tick that persisted
    // nothing: an assignment that looks made and was not is the one outcome
    // this screen must never produce.
    setRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, hubs: next } : r)));
    setSaving((s) => ({ ...s, [uid]: true }));
    try {
      await update(ref(database), assignmentUpdates(uid, next, serverNowMs(), allHubs));
      setSavedAt((s) => ({ ...s, [uid]: Date.now() }));
      // CLEARED ON SUCCESS, AND ONLY FOR THIS ROW. Leaving a warning up after a
      // save that DID land is the same lie as a tick that persisted nothing,
      // pointing the other way: Junid re-taps an assignment already stored, or
      // concludes the rules are unpublished when they are not. Clearing it for
      // EVERY row would be the opposite lie — see the note on failedUids.
      setFailedUids((f) => { if (!f[uid]) return f; const n = { ...f }; delete n[uid]; return n; });
    } catch (e) {
      console.error("[push] assignment save failed:", e);
      setRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, hubs: row.hubs } : r)));
      setFailedUids((f) => ({ ...f, [uid]: true }));
    } finally {
      setSaving((s) => ({ ...s, [uid]: false }));
    }
  }, [rows, saving, assignError, registry, allHubs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || !rows) return rows || [];
    return rows.filter((r) =>
      r.name.toLowerCase().includes(q) || String(r.email || "").toLowerCase().includes(q));
  }, [rows, search]);

  // Named, so the banner points at the rows that actually failed instead of
  // saying "something did not save" over a screen of successful ones.
  const failedNames = (rows || []).filter((r) => failedUids[r.uid]).map((r) => r.name);
  // Both are counts of KNOWN facts. `assignedCount` is not computed at all
  // when the assignment read failed — rendering 0 there would be the read's
  // failure dressed up as an answer — and `undeliverable` counts only rows
  // whose device count actually came back (0, not null).
  const assignedCount = assignError ? null : (rows || []).filter((r) => r.hubs.length > 0).length;
  const undeliverable = (rows || []).filter((r) => r.hubs.length > 0 && r.devices === 0).length;
  // A KNOWN mute (`=== true`, never a truthy null), on somebody who is actually
  // assigned. An assignment nobody is hearing is the point of the line; a mute
  // on an unassigned row is just a person who has switched off something they
  // were never going to get, and counting it would inflate a warning into
  // noise.
  const silenced = (rows || []).filter((r) => r.hubs.length > 0 && r.muted === true).length;/*@end usePushAssignmentsEngine*/
  return {
    rows, setRows, loadError, setLoadError, assignError, setAssignError, tokensError, setTokensError, mutesError, setMutesError, rosterTruncated,
    setRosterTruncated, hiddenPos, setHiddenPos, failedUids, setFailedUids, saving, setSaving, savedAt, setSavedAt, search, setSearch, loadGen, loading,
    setLoading, registry, groups, allHubs, hubKey, load, toggleHub, filtered, failedNames, assignedCount, undeliverable, silenced,
  };
}

export function useAlertRowEngine({ row, last, busy, saved, locked, groups, registry, onToggle }) {/*@lift useAlertRowEngine*/
  // The sub-line is IDENTITY, not a rule: it exists so two people with similar
  // names are distinguishable. "No stock role" and "no shop" are printed rather
  // than hidden precisely because those accounts are the ones that used to be
  // invisible here.
  const bits = [
    row.stockRole ? `${row.stockRole}` : "no stock role",
    row.destShop ? row.destShop : "no shop",
  ];
  // Said only for an account that is scoped: "both sections" on every other
  // row would bury the handful it matters for.
  const sections = accountSections(registry, row.scope);
  const scopeText = sections.length === 2 ? null
    : sections.length ? `${sectionName(registry, sections[0])} only` : "no section";/*@end useAlertRowEngine*/
  return {
    bits, sections, scopeText,
  };
}
