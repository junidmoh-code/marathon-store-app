// ─── SIGNING IN (S145-REDESIGN) ──────────────────────────────────────────────
// The same two ways in as today, through the same calls: username and 4-digit PIN
// (components/Login.jsx), and the owner's Google account at #admin (App.jsx,
// AdminSignInScreen). Only the drawing is new.
import React, { useRef, useState } from "react";
import { signInWithEmailAndPassword, signInWithPopup, signOut } from "firebase/auth";
import { auth, googleProvider } from "../../firebase";
import OnScreenKeyboard, { isTouchOnlyDevice } from "../../components/OnScreenKeyboard";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";
import { toAuthPassword, usernameToEmail } from "../../utils/auth-utils";
import { Button } from "../kit";

const Frame = ({ title, text, children, below }) => (
  <div className="nx-app nx-signin"><div className="nx-signin__in"><div className="nx-signin__top"><img src="/apple-touch-icon.png" alt="" width="64" height="64" /><h1 className="nx-t-lt" style={{ margin: 0 }}>{title}</h1><p className="nx-t-sub nx-l2" style={{ margin: 0 }}>{text}</p></div>{children}</div>{below}</div>
);
export function SignIn() {
  const [username, setUsername] = useState(""), [pin, setPin] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const [osk] = useState(isTouchOnlyDevice), [field, setField] = useState("username"); const pinRef = useRef(null);
  const can = !busy && username.trim().length > 0 && pin.length === 4;
  const submit = async (e) => {
    e?.preventDefault(); if (!can) return; setBusy(true); setError(null);
    try { await signInWithEmailAndPassword(auth, usernameToEmail(username), toAuthPassword(pin)); }
    catch (err) {
      if (err.code === "auth/too-many-requests") setError("Too many attempts. Try again in a few minutes.");
      else if (["auth/wrong-password", "auth/user-not-found", "auth/invalid-credential", "auth/invalid-email"].includes(err.code)) setError("Wrong username or PIN.");
      else setError(err.message || String(err));
    } finally { setBusy(false); }
  };
  const inPin = field === "pin"; const digits = (v) => v.replace(/\D/g, "").slice(0, 4);
  return (
    <Frame title="Marathon" text="Sign in with your username and 4-digit PIN." below={osk && <div className="nx-signin__kb"><OnScreenKeyboard layout={inPin ? "numeric" : "text"} accent="#E8730A" submitLabel={inPin ? (busy ? "…" : "Sign in") : "Next"} canSubmit={inPin ? can : username.trim().length > 0}
      onKey={(ch) => (inPin ? setPin((p) => digits(p + ch)) : setUsername((u) => u + ch))} onBackspace={() => (inPin ? setPin((p) => p.slice(0, -1)) : setUsername((u) => u.slice(0, -1)))} onSubmit={() => { if (inPin) submit(); else { setField("pin"); pinRef.current?.focus(); } }} /></div>}>
      <form onSubmit={submit} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14 }}>
        <div className="nx-form">
          <label className="nx-field"><span>Username</span><input value={username} autoFocus autoComplete="username" autoCapitalize="none" autoCorrect="off" inputMode={osk ? "none" : undefined} onChange={(e) => setUsername(e.target.value)} onFocus={() => setField("username")} /></label>
          <label className="nx-field"><span>PIN</span><input ref={pinRef} value={pin} type="password" pattern="[0-9]*" maxLength={4} autoComplete="current-password" inputMode={osk ? "none" : "numeric"} style={{ letterSpacing: ".3em" }} onChange={(e) => setPin(digits(e.target.value))} onFocus={() => setField("pin")} /></label>
        </div>
        <div role="alert" className="nx-t-sub nx-red" style={{ minHeight: 20 }}>{error}</div>
        <Button type="submit" busy={busy} disabled={!can}>Sign In</Button>
        <Button kind="plain" onClick={() => { window.location.hash = "#admin"; }}>Owner: Sign In with Google</Button>
      </form>
    </Frame>
  );
}
export function OwnerSignIn({ onCancel }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(null);
  const go = async () => {
    setBusy(true); setError(null);
    try {
      const r = await signInWithPopup(auth, googleProvider);
      if (!isSuperAdminEmail(r.user.email)) { const wrong = r.user.email; await signOut(auth); setError(`Wrong account: ${wrong}. Sign in with an admin Google account.`); return; }
      window.location.hash = "";
    } catch (err) {
      if (err.code === "auth/popup-closed-by-user") return;
      setError(err.code === "auth/operation-not-allowed" ? "Google Sign-In is not enabled in Firebase Console." : err.message || String(err));
    } finally { setBusy(false); }
  };
  return <Frame title="Owner Sign In" text="Use an admin Google account."><Button busy={busy} onClick={go}>Sign In with Google</Button><div role="alert" className="nx-t-sub nx-red" style={{ minHeight: 20 }}>{error}</div><Button kind="plain" onClick={onCancel}>Cancel</Button></Frame>;
}
