// ─── AUTH GATE ────────────────────────────────────────────────────────────────
// Wraps the app, decides which surface to show:
//   1. hash === "#tv"     → calls renderTv() which mounts the TV display. Anon
//                           sign-in is kicked off so RTDB reads work. Bypasses
//                           everything else.
//   2. hash === "#admin"
//      AND unauthenticated → renders children with a stub PermissionsContext
//                           so AppInner can mount its <AdminSignInScreen /> and
//                           drive the Google popup. Without this bypass the
//                           staff Login form would show instead and Junid
//                           would have no way to reach the super-admin path
//                           from a fresh device.
//   3. otherwise + no user (or anonymous from a prior TV visit) → Login.
//   4. otherwise + signed-in real user → fetches /users/{uid} permissions,
//                           provides PermissionsContext to children.
//   5. …UNLESS that login needs a device code (/users/{uid}/deviceCodeRequired)
//                           and this device is not enrolled, or its enrolment
//                           was revoked → the code screen INSTEAD of the app
//                           (src/device/EnrolmentGate.jsx, src/device/enrolment.js).
//                           PAUSED since 2026-10-13: while DEVICE_GATES_ENABLED
//                           is false (src/device/deviceGatesSwitch.js) no device
//                           is ever shown the code screen.
//
// hasPermission(name) returns true for the super-admin email regardless of
// /users/{uid} contents, so Junid's existing Google sign-in path keeps working.

import { useEffect, useState } from "react";
import { onAuthStateChanged, onIdTokenChanged, signInAnonymously, signInWithCustomToken, signOut } from "firebase/auth";
import { onValue, ref, set } from "firebase/database";
import { httpsCallable } from "../utils/callable.js";
import { auth, database, functions } from "../firebase";
import { PermissionsContext } from "./PermissionsContext";
import { isSuperAdmin as isSuperAdminEmail } from "../config/superAdmins";
import { revokeBeforeSignOut } from "../push/registerPush";
import { effectiveStoreIds } from "../utils/stores";
import Login from "./Login";
import { packerRedirectUrl } from "../utils/packerRedirect";
import EnrolmentGate from "../device/EnrolmentGate";
import {
  deviceGateVerdict, deviceTypeHint, identityFrom, isLiveEnrolment, knownRequired, readSessionClaims,
  rememberRequired, setDeviceIdentity, writeLastSeen, LAST_SEEN_EVERY_MS,
} from "../device/enrolment";
import { serverNowMs } from "../utils/serverTime";
import { adoptDeviceId, getDeviceId } from "../device/deviceId";
import { tellPhoneWhoIsIn } from "../device/phoneUnlock.js";
import ActiveStoreLayer from "./ActiveStoreLayer";
import { resumeCopies } from "../offline/resumeCopy";
import { setSavedShowing } from "../offline/resumeFreshness";
import { auditSignOut, bindActiveStore, resetActiveStore, setActiveStoreLogger, signOutFailed } from "../utils/activeStore";

// The two calls the code screen makes. Module-level so the screen's props are
// stable across renders.
const enrolDeviceCall = httpsCallable(functions, "enrolDevice");
const enrolWithCode = async (code) => (await enrolDeviceCall({
  code,
  deviceId: getDeviceId(),
  deviceType: deviceTypeHint(),
  userAgent: typeof navigator === "undefined" ? null : String(navigator.userAgent || "").slice(0, 200),
})).data;
// One reload after enrolling: while this device was unenrolled the rules
// refused its reads, and a refused listener (the offline mirror's, for one)
// never retries. enrolDevice has already written the gate entry, so the
// reloaded app opens straight in.
const signInWithDeviceToken = async (token) => {
  await signInWithCustomToken(auth, token);
  try { window.location.reload(); } catch { /* no reload (tests) — AuthGate still opens the app */ }
};

// Every store switch is written to /store_switch_log by the server (who, from,
// to, device, server time) — the client never writes the audit path itself.
const logStoreSwitchCall = httpsCallable(functions, "logStoreSwitch");
setActiveStoreLogger((entry) => logStoreSwitchCall(entry));

const FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";

function LoadingScreen({ label = "Loading…" }) {
  return (
    <div style={{ minHeight:"100vh", background:"#000",
                  display:"flex", alignItems:"center", justifyContent:"center",
                  color:"#555", fontFamily:FONT, fontSize:14 }}>
      {label}
    </div>
  );
}

// Push registration is torn down BEFORE the sign-out, while this user is
// still authenticated — the only moment the database accepts it, since the
// rules scope every write on those paths to auth.uid. These tablets are
// shared: without this, the next person to sign in inherits a live token row
// belonging to the last one, and starts receiving their alerts.
//
// Awaited, but never allowed to block: a failure logs and the sign-out
// proceeds regardless. Someone tapping Sign out must always sign out.
const signOutOf = (user) =>
  revokeBeforeSignOut(user && !user.isAnonymous ? user.uid : null)
    .catch(() => {})
    // Away from home → the return is audited while still signed in (≤3 s).
    // The active shop itself is cleared only once sign-out has happened
    // (the effect above sees no user); a failed sign-out keeps it working.
    .then(() => Promise.race([auditSignOut(), new Promise((r) => setTimeout(r, 3000))]))
    .catch(() => {})
    .then(() => signOut(auth).catch((err) => { signOutFailed(); throw err; }))
    .catch((err) => console.warn("signOut failed:", err));

export default function AuthGate({ children, renderTv }) {
  const [hash,         setHash]         = useState(window.location.hash);
  const [authReady,    setAuthReady]    = useState(false);
  const [user,         setUser]         = useState(null);
  const [permRecord,   setPermRecord]   = useState(null);
  const [permLoaded,   setPermLoaded]   = useState(false);
  // Which account the loaded record belongs to — so the active shop is never
  // bound to a new sign-in with the PREVIOUS (signed-out, null) record.
  const [permUid,      setPermUid]      = useState(null);
  // Phase 15: a transient /users/{uid} read failure leaves permRecord null,
  // which effectiveStoreIds would treat as "legacy = all-access". For a scoped
  // user that would silently over-grant store access until the read recovers.
  // Track the error so we can fail CLOSED (no stores) on read failure instead.
  const [permReadError, setPermReadError] = useState(false);
  const [tvAuthReady,  setTvAuthReady]  = useState(false);
  // The record on screen is the SAVED copy, not yet the live answer. While it
  // is, nothing that changes state or routes acts on it (Sonnet review, #1019):
  // the active shop is not bound, the packer redirect does not fire, and a
  // record that asks for a device code waits for the live answer.
  const [permSaved,    setPermSaved]    = useState(false);

  // Track hash changes for the #tv bypass
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Track Firebase auth state
  useEffect(() => {
    const off = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return () => off();
  }, []);

  // In the phone apps the Face ID / fingerprint lock belongs to one account, and a refused unlock ends here, at the
  // normal sign-in (src/device/phoneUnlock.js). In a browser this does nothing.
  useEffect(() => {
    if (authReady) tellPhoneWhoIsIn(user && !user.isAnonymous ? user.uid : null, () => signOutOf(user));
  }, [authReady, user]);

  // The device claims on this session's token. onIdTokenChanged, NOT
  // onAuthStateChanged: signing in with the enrolment token keeps the same
  // uid, and onAuthStateChanged only fires when the uid changes.
  // undefined = still reading (the gate waits rather than flash the code
  // screen at an enrolled device).
  const [claims, setClaims] = useState(undefined);
  useEffect(() => {
    let seq = 0;
    const off = onIdTokenChanged(auth, (u) => {
      const mine = ++seq;
      if (!u || u.isAnonymous) { setClaims(null); return; }
      readSessionClaims(u).then((c) => { if (mine === seq) setClaims(c); });
    });
    return () => off();
  }, []);

  // Who is holding this device, for the stamps every order and stock write
  // carries (src/device/deviceStamp.js). An enrolled device's id is the one
  // its token names; the browser's own id is brought into line with it so the
  // quarantine, the mirror telemetry and the stamps all name one device.
  useEffect(() => {
    if (claims?.deviceId) adoptDeviceId(claims.deviceId);
    setDeviceIdentity({ claims, permRecord, user });
  }, [claims, permRecord, user]);

  // Last seen, for Junid's device list (src/device/enrolment.js explains why
  // serverNowMs and why a failure is ignored).
  const liveDeviceId = isLiveEnrolment(permRecord, claims) ? claims.deviceId : null;
  useEffect(() => {
    if (!liveDeviceId) return undefined;
    const write = (path, v) => set(ref(database, path), v);
    const beat = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      writeLastSeen({ deviceId: liveDeviceId, write, nowMs: serverNowMs() });
    };
    beat();
    const t = setInterval(beat, LAST_SEEN_EVERY_MS);
    return () => clearInterval(t);
  }, [liveDeviceId]);

  // On #tv, ensure we have a signed-in user (anon is fine) BEFORE rendering
  // the TV display — otherwise useOrders subscribes with a null auth and the
  // first read fails. If auth.currentUser already exists (warm start), flip
  // tvAuthReady immediately; otherwise wait for the anon sign-in to settle.
  // .catch() also flips the flag so we don't hang if anon fails — the TV
  // will then render with whatever state it has (useOrders just returns []).
  const isTv = hash === "#tv";
  useEffect(() => {
    if (!isTv) return;
    if (auth.currentUser) {
      setTvAuthReady(true);
      return;
    }
    signInAnonymously(auth)
      .then(() => setTvAuthReady(true))
      .catch((err) => {
        console.warn("anonymous sign-in failed:", err);
        setTvAuthReady(true);
      });
  }, [isTv]);

  // Subscribe to /users/{uid} for real (non-anonymous) users.
  //
  // ── A COLD START PAINTS FROM THE SAVED RECORD (Junid, 27 Nov 2026) ─────────
  // A phone that threw the page away while it was in the background used to
  // come back to "Loading…" until this read answered over a fresh socket —
  // the loading state Junid saw on Source. The last LIVE answer for this same
  // uid is kept in the mirror's database (src/offline/resumeCopy.js), and the
  // app opens on it at once with the "Updating…" marker up; the live answer
  // replaces it the moment it lands. Never another person's record, never a
  // missing one (no record would read as all-access), and nothing that writes
  // trusts the UI: every write is checked by the database's own rules.
  useEffect(() => {
    if (!user || user.isAnonymous) {
      setPermRecord(null);
      setPermUid(null);      // a sign-out forgets whose record it was: the SAME account signing back in waits too
      setPermLoaded(true);
      return;
    }
    setPermLoaded(false);
    setPermUid(null);
    const uid = user.uid;
    const savedKey = `users/${uid}`;
    const copies = resumeCopies();
    let liveArrived = false;
    let cancelled = false;
    const adoptSaved = (saved) => {
      if (cancelled || liveArrived || !saved || !saved.value || typeof saved.value !== "object") return;
      setPermReadError(false);
      setPermRecord(saved.value);
      setPermUid(uid);
      setPermSaved(true);
      setPermLoaded(true);
      setSavedShowing(savedKey, true);
    };
    const peeked = copies.peek(uid, savedKey);
    if (peeked) adoptSaved(peeked);
    else copies.load(uid, savedKey).then(adoptSaved, () => {});
    const r = ref(database, `users/${uid}`);
    const off = onValue(
      r,
      (snap) => {
        liveArrived = true;
        const val = snap.val() || null;
        setPermReadError(false);
        setPermRecord(val);
        setPermUid(uid);
        rememberRequired(uid, val?.deviceCodeRequired === true);
        setPermSaved(false);
        setPermLoaded(true);
        setSavedShowing(savedKey, false);
        if (val && typeof val === "object") copies.save(uid, savedKey, val);
        else copies.forget(uid, savedKey);
      },
      (err)  => {
        liveArrived = true;
        setPermSaved(false);
        setSavedShowing(savedKey, false);
        copies.forget(uid, savedKey);   // a refused read must not be painted again on the next cold start
        console.warn("permissions read failed:", err); setPermReadError(true); setPermRecord(null); setPermUid(uid); setPermLoaded(true);
      }
    );
    return () => { cancelled = true; setSavedShowing(savedKey, false); off(); };
  }, [user]);

  // The active shop (src/utils/activeStore.js): home = /users/{uid}/destShop.
  // Bound only once the record has loaded, so a pinned user never starts
  // "away" for a frame. A different sign-in (lastSignInTime) starts at home.
  const realUid = user && !user.isAnonymous ? user.uid : null;
  const homeShop = permRecord?.destShop || null;
  const switchName = permRecord?.displayName || permRecord?.username || user?.email?.split("@")[0] || null;
  const signInStamp = user?.metadata?.lastSignInTime || null;
  useEffect(() => {
    if (!authReady) return;                      // never wipe the saved choice before auth settles
    if (!realUid) { resetActiveStore(); return; }
    if (!permLoaded || permReadError || permUid !== realUid || permSaved) return;
    bindActiveStore({ uid: realUid, homeShop, name: switchName, signIn: signInStamp, deviceId: getDeviceId() });
  }, [authReady, realUid, homeShop, switchName, signInStamp, permLoaded, permReadError, permUid, permSaved]);

  // TV bypass: hand off entirely to the caller's renderTv — but only once
  // tvAuthReady is true, so the TV's data hooks always see a valid auth.
  if (isTv) {
    if (!tvAuthReady) return <LoadingScreen />;
    return renderTv ? renderTv() : null;
  }

  if (!authReady) return <LoadingScreen />;

  // #admin bypass for unauthenticated visitors. AppInner sees wantAdmin &&
  // !isSuperAdmin and renders <AdminSignInScreen />. Once signInWithPopup
  // resolves, onAuthStateChanged fires, user becomes Junid's real account,
  // and AuthGate re-renders down the normal authenticated path below.
  const isAdmin = hash === "#admin";
  if (isAdmin && (!user || user.isAnonymous)) {
    return (
      <PermissionsContext.Provider
        value={{
          user:          user || null,
          permRecord:    null,
          isSuperAdmin:  false,
          permissions:   [],
          storeIds:      [],
          hasPermission: () => false,
          signOut:       () => signOut(auth).catch((err) => console.warn("signOut failed:", err)),
        }}>
        {children}
      </PermissionsContext.Provider>
    );
  }

  if (!user || user.isAnonymous) return <Login />;
  // ── NEVER A RENDER WITH ANOTHER ACCOUNT'S (OR NO) RECORD (TV board, 28 Nov 2026) ──
  // permLoaded is left TRUE by the signed-out branch above, so the first render
  // after a sign-in or a restored session used to reach the app with the user
  // set and permRecord still null — "no destShop", i.e. an unscoped account.
  // That one render opened a whole-node /orders listen; for a shop-pinned
  // account the rules refuse it, the shared-read hold kept it open past the
  // unmount, and the SDK, serving the board's own destShop query from that
  // pending whole-node view, cancelled both when the refusal came back: the
  // store TV sat on 0 in every column. Nothing renders until the record (saved
  // or live, or a read error) belongs to THIS uid.
  if (!permLoaded || permUid !== user.uid) return <LoadingScreen />;

  const isSuperAdmin  = isSuperAdminEmail(user.email);
  // A login that needs a device code: the code screen and nothing else until
  // this device is enrolled — and again the moment it is revoked, because the
  // gate entry lives on the /users record subscribed just above.
  // A saved record that asks for a device code never opens the gate by
  // itself: wait for the live one.
  const gate = (permSaved && permRecord?.deviceCodeRequired === true) ? "loading" : deviceGateVerdict({
    permRecord, claims, isSuperAdmin, readError: permReadError, knownRequired: knownRequired(user.uid),
  });
  if (gate === "loading") return <LoadingScreen />;
  if (gate === "code") return <EnrolmentGate enrol={enrolWithCode} signIn={signInWithDeviceToken} />;
  // The online packer works in the POS, never here (Junid, 20 Nov 2026; src/utils/packerRedirect.js).
  const toPos = permSaved ? null : packerRedirectUrl(permRecord, isSuperAdmin);
  if (toPos) {
    if (typeof window !== "undefined") window.location.replace(toPos);
    return <div style={{ padding: 24, fontSize: 18 }}>Opening the POS for website orders… <a href={toPos}>Tap here if it doesn't open.</a></div>;
  }
  const permissions   = Array.isArray(permRecord?.permissions) ? permRecord.permissions : [];
  // Fail closed for scoped users on a read error (super-admin still bypasses).
  const storeIds      = permReadError ? effectiveStoreIds({ storeIds: [] }, isSuperAdmin)
                                      : effectiveStoreIds(permRecord, isSuperAdmin);
  const hasPermission = (p) => isSuperAdmin || permissions.includes(p);
  const doSignOut     = () => signOutOf(user);

  return (
    <PermissionsContext.Provider
      value={{ user, permRecord, isSuperAdmin, permissions, storeIds, hasPermission, signOut: doSignOut,
               deviceIdentity: identityFrom({ claims, permRecord, user }),
               // The record on screen is the saved copy / the live read failed:
               // App holds reads whose SCOPE comes from the record (the orders feed).
               permSaved, permReadError }}>
      <ActiveStoreLayer>{children}</ActiveStoreLayer>
    </PermissionsContext.Provider>
  );
}
